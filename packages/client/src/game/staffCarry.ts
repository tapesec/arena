import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { IAnimationKey } from "@babylonjs/core/Animations/animationKey";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { CAST_LOOP } from "./CharacterAnimator";

// How a character carries a staff taller than itself (decided on 2026-12-23 for the Shadow Arcanist): the clips let the
// hand hang along the coat, where a long staff goes through the body whatever the turn of the wrist. In the relaxed
// clips (rest, walks, runs), the arm that holds it is posed instead: the hand at a set place beside the body, the staff in a set
// direction. The arm no longer swings, it follows the rise and fall of the chest. (The basic attack is
// thrown by the free hand, over these clips: see shotGesture.ts.)
type Triple = readonly [number, number, number];
interface CarryPose {
  // Where the wrist is, from the ground under the character, and where the staff's top points: to its right, up,
  // forward. In meters of the model. A hand set further than the arm reaches goes as far as it can that way.
  hand: Triple;
  staff: Triple;
}
// On the back during a spell: its tilt from upright (radians), how far below and behind the chest bone its middle is
// (meters).
export interface StowPlace {
  tilt: number;
  down: number;
  back: number;
}
export interface StaffCarry {
  // The hand that holds it (the right one unless told); its poses are then read towards that side.
  side?: "l" | "r";
  // The staff's direction in the hand's own frame, towards its top (see its place in appearances.json).
  axis: Triple;
  rest: CarryPose;
  moving: CarryPose;
  // On some moves the right leg and the coat come where the staff's foot would be: stepping to the left or back left,
  // and ahead to the right (the other clips were measured clear of it).
  left: CarryPose;
  right: CarryPose;
  // The spells: on the back, or still in hand, planted while the other arm casts.
  stow?: StowPlace;
  casting?: CarryPose;
  // Held as at rest when hit, stunned or dead too (a rider: the clips of someone standing would lay it across the mount).
  steady?: boolean;
  // How much of its shoulder's sway the hand goes with on the move (0 to 1; none unless told). Pinned beside a
  // stout body that rolls as it runs, it stretched the arm and threw the elbow from front to back: out of joint.
  follow?: number;
}

// Planted beside it, out of the hat's brim; on the move, off the ground and leaning forward.
const TALL_STAFF: StaffCarry = {
  axis: [0, 0, 1],
  rest: { hand: [0.5, 1.08, 0.34], staff: [0.08, 1, 0.02] },
  moving: { hand: [0.62, 1.28, 0.3], staff: [-0.14, 1, 0.2] },
  left: { hand: [0.68, 1.34, 0.45], staff: [-0.12, 1, -0.4] },
  right: { hand: [0.72, 1.36, 0.2], staff: [-0.2, 1, 0.3] },
  // Across the back, under the brim of the hat.
  stow: { tilt: (52 * Math.PI) / 180, down: 0.3, back: 0.26 },
};

// By full model (key of CUSTOM_MODELS).
export const STAFF_CARRIES: Record<string, StaffCarry> = {
  Ombre_Arcaniste_Chapeau: TALL_STAFF,
  // A planetarium that turns at its top, as wide as her hair is high: further out, leaning away from it.
  Nuee_Arcaniste: {
    axis: [0, 0, 1],
    rest: { hand: [0.56, 1.1, 0.26], staff: [0.34, 1, 0] },
    moving: { hand: [0.74, 1.26, 0.26], staff: [0.17, 1, 0.1] },
    left: { hand: [0.74, 1.32, 0.4], staff: [0.22, 1, -0.3] },
    right: { hand: [0.82, 1.34, 0.2], staff: [0.22, 1, 0.2] },
    // Across the back, the planets beside the shoulder, clear of the hair.
    stow: { tilt: (64 * Math.PI) / 180, down: 0.06, back: 0.36 },
  },
  // Rides a donkey, turned to its left (see turn in mount.ts; these are read the way its hips face): the crook upright on
  // the donkey's right, clear of its side; its foot out on the move, when the donkey turns towards it.
  Nuee_Pretre: {
    axis: [0, 0, 1],
    rest: { hand: [0.66, 0.88, 0.04], staff: [0.1, 1, -0.02] },
    moving: { hand: [0.72, 0.96, 0], staff: [-0.2, 1, 0.1] },
    left: { hand: [0.72, 0.96, 0], staff: [-0.2, 1, 0.1] },
    right: { hand: [0.72, 0.96, 0], staff: [-0.2, 1, 0.1] },
    // Brandished: its other arm hangs in most of the spells' clips.
    casting: { hand: [0.62, 1.2, 0.12], staff: [0.12, 1, 0.1] },
    steady: true,
  },
  // A stout body and short arms, its crook in the left hand; never on its back, which carries a moon.
  Ombre_Pretre_Lune: {
    side: "l",
    axis: [0, 0, 1],
    rest: { hand: [0.68, 0.98, 0.3], staff: [0.05, 1, 0.02] },
    moving: { hand: [0.68, 1.06, 0.34], staff: [-0.05, 1, 0.16] },
    left: { hand: [0.72, 1.16, 0.4], staff: [-0.16, 1, -0.4] },
    right: { hand: [0.76, 1.12, 0.24], staff: [0, 1, 0.2] },
    follow: 0.85,
    casting: { hand: [0.86, 1.06, 0.18], staff: [0, 1, 0.06] },
  },
};

const SAMPLES_PER_SECOND = 20;
// Where the elbow goes: outwards, down and back.
const ELBOW: Triple = [0.7, -0.6, -0.5];
const LEFTWARDS = /^(Jog_Left|Jog_Bwd_L|Walk_Bwd_L)_/;
const RIGHTWARDS = /^((Jog|Walk)_Fwd_R|Walk_R)_/;
// The same moves for a staff held in the left hand.
const LEFTWARDS_L = /^(Jog_Right|Jog_Bwd_R|Walk_Bwd_R)_/;
const RIGHTWARDS_L = /^((Jog|Walk)_Fwd_L|Walk_L)_/;
// The spells' clips, for a staff that stays in hand.
const SPELLS = /^(Spell_|Mixamo_Cast|Mixamo_Idle_03)/;
// The other clips of a class's spells, which only a rider needs to hold it through.
const OTHER_SPELLS = /^(Mixamo_|KI_Magic)/;
// Hit, stunned, dead.
const STRUCK = /^(Hit_|Death01$|Sword_Block$|Idle_No_Loop$|Zombie_Idle_Loop$)/;
// The free hand at rest: this far (0 to 1) from the clenched fist of the clips to the open hand of that one.
const OPEN_HAND = CAST_LOOP;
const OPEN = 0.6;
// What closes on the staff: the spells' clips open the hand.
const FINGER = /^(thumb|index|middle|ring|pinky)_/;
const ARM = ["upperarm", "lowerarm", "hand"] as const;

const placeOf = (node: TransformNode) => refreshWorld(node).getTranslation();

// Turns a bone by the shortest way so that a direction of its own frame points towards one of the world.
export function pointBone(bone: TransformNode, own: Vector3, towards: Vector3) {
  const wanted = Vector3.TransformNormal(towards, Matrix.Invert(refreshWorld(bone))).normalize();
  const turn = Quaternion.FromUnitVectorsToRef(own.normalizeToNew(), wanted, new Quaternion());
  bone.rotationQuaternion = bone.rotationQuaternion!.multiply(turn).normalize();
}

// An arm to a point of the world, the elbow towards pole.
export function reach([upper, lower, hand]: TransformNode[], to: Vector3, pole: Vector3) {
  const shoulder = refreshWorld(upper).getTranslation();
  const elbow = refreshWorld(lower).getTranslation();
  const [a, b] = [Vector3.Distance(shoulder, elbow), Vector3.Distance(elbow, refreshWorld(hand).getTranslation())];
  const way = to.subtract(shoulder);
  const length = Math.max(Math.abs(a - b) + 1e-3, Math.min(way.length(), (a + b) * 0.985));
  way.normalize();
  const along = (a * a - b * b + length * length) / (2 * length);
  const out = pole.subtract(way.scale(Vector3.Dot(pole, way))).normalize();
  const bend = shoulder.add(way.scale(along)).addInPlace(out.scaleInPlace(Math.sqrt(Math.max(0, a * a - along * along))));
  pointBone(upper, lower.position, bend.subtract(shoulder));
  pointBone(lower, hand.position, shoulder.add(way.scale(length)).subtractInPlace(refreshWorld(lower).getTranslation()));
}

// The arm's tracks already made, by model and by first track of the clip (shared by the characters of a model): working them
// out takes a while.
const made = new WeakMap<Animation, Map<string, Animation[]>>();

// Rebuilds the relaxed clips in place in animations, the character at rest (no clip has played yet).
export function carryStaff(
  scene: Scene,
  animations: Map<string, AnimationGroup>,
  bones: ReadonlyMap<string, TransformNode>,
  root: TransformNode,
  relaxed: ReadonlySet<string>,
  idle: string,
  model: string,
  carry = STAFF_CARRIES[model],
) {
  if (!carry) return;
  const holding = carry.side ?? "r";
  const [upper, lower, hand] = ARM.map((name) => bones.get(`${name}_${holding}`));
  const [chest, left, right] = ["spine_03", "thigh_l", "thigh_r"].map((name) => bones.get(name));
  if (!upper || !lower || !hand || !chest || !left || !right) return;
  const arm = [upper, lower, hand];
  // The fingers of that hand, closed as at rest in every clip where it holds the staff.
  const resting = animations.get(idle);
  const fist = new Map<TransformNode, Quaternion>();
  for (const { animation, target } of resting?.targetedAnimations ?? []) {
    const bone = target as TransformNode;
    if (animation.targetProperty === "rotationQuaternion" && FINGER.test(bone.name) && bone.name.endsWith(`_${holding}`)) fist.set(bone, (animation.evaluate(resting!.from) as Quaternion).clone());
  }
  // Those of the free hand, half open at rest and on the move (the clips clench it): closed as at rest, towards the
  // open hand of the spells.
  const opened = animations.get(OPEN_HAND);
  const eased = new Map<TransformNode, Quaternion>();
  for (const { animation, target } of opened && resting ? resting.targetedAnimations : []) {
    const bone = target as TransformNode;
    if (animation.targetProperty !== "rotationQuaternion" || !FINGER.test(bone.name) || !bone.name.endsWith(`_${holding === "l" ? "r" : "l"}`)) continue;
    const open = opened!.targetedAnimations.find((t) => t.target === bone && t.animation.targetProperty === "rotationQuaternion");
    if (open) eased.set(bone, Quaternion.Slerp(animation.evaluate(resting!.from) as Quaternion, open.animation.evaluate(opened!.from) as Quaternion, OPEN));
  }
  const fingers = [...fist.keys()];
  const [awayFrom, towards] = holding === "l" ? [LEFTWARDS_L, RIGHTWARDS_L] : [LEFTWARDS, RIGHTWARDS];

  // The character's own directions in the world, one meter of the model long.
  const forward = new Vector3();
  for (const side of ["r", "l"]) {
    const [foot, toes] = [bones.get(`foot_${side}`), bones.get(`ball_${side}`)];
    if (foot && toes) forward.addInPlace(placeOf(toes).subtract(placeOf(foot)));
  }
  forward.y = 0;
  if (forward.lengthSquared() < 1e-8) return;
  const size = Vector3.TransformNormal(Vector3.Right(), refreshWorld(hand)).length();
  forward.normalize().scaleInPlace(size);
  const aside = Vector3.Cross(Vector3.UpReadOnly, forward);
  // Towards the side that holds it.
  if (Vector3.Dot(aside, placeOf(right).subtract(placeOf(left))) < 0 !== (holding === "l")) aside.scaleInPlace(-1);
  const inWorld = ([x, y, z]: Triple) => aside.scale(x).addInPlace(forward.scale(z)).addInPlaceFromFloats(0, y * size, 0);
  // The way the shoulders face, square to the character.
  const across = holding === "l" ? aside.negate() : aside;
  const square = Math.atan2(across.x, across.z);
  const [leftArm, rightArm] = [bones.get("upperarm_l"), bones.get("upperarm_r")];
  const ground = refreshWorld(root).getTranslation();
  const axis = Vector3.FromArray(carry.axis);
  const casts = (name: string) => SPELLS.test(name) || (!!carry.steady && OTHER_SPELLS.test(name));
  const struck = (name: string) => !!carry.steady && STRUCK.test(name);

  const pose = (name: string, source: AnimationGroup, posing: TransformNode[]): Animation[] => {
    const tracks = source.targetedAnimations;
    const moved = [...new Set([...tracks.map((t) => t.target as TransformNode), ...arm])];
    const saved = moved.map((node) => ({ node, position: node.position.clone(), rotation: node.rotationQuaternion?.clone() ?? null, scaling: node.scaling.clone() }));
    for (const bone of arm) bone.rotationQuaternion ??= Quaternion.FromEulerVector(bone.rotation);
    const start = arm.map((bone) => bone.rotationQuaternion!.clone());
    const fps = tracks[0].animation.framePerSecond;
    const count = Math.max(2, Math.ceil(((source.to - source.from) / fps) * SAMPLES_PER_SECOND));
    const frames = Array.from({ length: count + 1 }, (_, i) => source.from + ((source.to - source.from) * i) / count);
    const setTo = (frame: number) => {
      // (The bones a clip does not move start again from rest.)
      arm.forEach((bone, k) => bone.rotationQuaternion!.copyFrom(start[k]));
      for (const { animation, target } of tracks) (target as Record<string, unknown>)[animation.targetProperty] = (animation.evaluate(frame) as Vector3 | Quaternion).clone();
    };
    const heights: number[] = [];
    const shoulders = frames.map((frame) => {
      setTo(frame);
      heights.push(placeOf(chest).y);
      return placeOf(upper);
    });
    const level = heights.reduce((sum, y) => sum + y, 0) / heights.length;
    const middle = shoulders.reduce((sum, at) => sum.addInPlace(at), new Vector3()).scaleInPlace(1 / shoulders.length);

    const { hand: at, staff } = casts(name) ? (carry.casting ?? carry.rest) : name === idle || struck(name) ? carry.rest : awayFrom.test(name) ? carry.left : towards.test(name) ? carry.right : carry.moving;

    const planted = name === idle || casts(name) || struck(name);
    const follow = planted ? 0 : (carry.follow ?? 0);
    const keys: IAnimationKey[][] = arm.map(() => []);
    frames.forEach((frame, i) => {
      setTo(frame);
      const wrist = ground.add(inWorld(at)).addInPlaceFromFloats(0, planted ? 0 : heights[i] - level, 0);
      const shoulder = placeOf(upper);
      const pole = inWorld(ELBOW);
      if (follow && leftArm && rightArm) {
        const sway = shoulder.subtract(middle);
        wrist.addInPlaceFromFloats(sway.x * follow, (sway.y - (heights[i] - level)) * follow, sway.z * follow);
        const line = placeOf(rightArm).subtract(placeOf(leftArm));
        const turn = Math.atan2(line.x, line.z) - square;
        pole.applyRotationQuaternionInPlace(Quaternion.RotationAxis(Vector3.UpReadOnly, follow * Math.atan2(Math.sin(turn), Math.cos(turn))));
      }
      const elbow = placeOf(lower);
      const [a, b] = [Vector3.Distance(shoulder, elbow), Vector3.Distance(elbow, placeOf(hand))];
      const way = wrist.subtract(shoulder);
      const reach = Math.min(way.length(), (a + b) * (follow ? 0.9 : 0.98));
      way.normalize();
      // The elbow, on the side it should bend to.
      const along = (a * a - b * b + reach * reach) / (2 * reach);
      const out = pole.subtract(way.scale(Vector3.Dot(pole, way))).normalize();
      const bend = shoulder.add(way.scale(along)).addInPlace(out.scaleInPlace(Math.sqrt(Math.max(0, a * a - along * along))));
      pointBone(upper, lower.position, bend.subtract(shoulder));
      pointBone(lower, hand.position, shoulder.add(way.scale(reach)).subtractInPlace(placeOf(lower)));
      pointBone(hand, axis, inWorld(staff));
      arm.forEach((bone, k) => {
        const value = bone.rotationQuaternion!.clone();
        const before = keys[k].at(-1)?.value as Quaternion | undefined;
        if (before && Quaternion.Dot(before, value) < 0) value.scaleInPlace(-1);
        keys[k].push({ frame, value });
      });
    });
    for (const { node, position, rotation, scaling } of saved) {
      node.position = position;
      node.rotationQuaternion = rotation;
      node.scaling = scaling;
    }
    // (Held still through the clip.)
    for (const bone of posing.slice(arm.length)) keys.push([source.from, source.to].map((frame) => ({ frame, value: (fist.get(bone) ?? eased.get(bone))!.clone() })));
    return posing.map((bone, k) => {
      const track = new Animation(`${bone.name}-carry`, "rotationQuaternion", fps, Animation.ANIMATIONTYPE_QUATERNION, tracks[0].animation.loopMode);
      track.setKeys(keys[k]);
      return track;
    });
  };

  const held = !carry.casting ? relaxed : new Set([...relaxed, ...[...animations.keys()].filter((name) => casts(name) || struck(name))]);
  for (const name of held) {
    const source = animations.get(name);
    if (!source || source.to <= source.from) continue;
    const tracks = source.targetedAnimations;
    let known = made.get(tracks[0].animation);
    if (!known) made.set(tracks[0].animation, (known = new Map()));
    const posing = [...arm, ...fingers, ...(relaxed.has(name) ? eased.keys() : [])];
    const key = `${model} ${name} ${posing.length}`;
    let posed = known.get(key);
    if (!posed) known.set(key, (posed = pose(name, source, posing)));

    const next = new AnimationGroup(source.name, scene);
    for (const { animation, target } of tracks) if (animation.targetProperty !== "rotationQuaternion" || !posing.includes(target as TransformNode)) next.addTargetedAnimation(animation, target);
    posing.forEach((bone, k) => next.addTargetedAnimation(posed[k], bone));
    source.stop();
    source.dispose();
    animations.set(name, next);
  }
}
