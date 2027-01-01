import type { Animation } from "@babylonjs/core/Animations/animation";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { refreshWorld } from "./bones";
import { SLING_THROW, VOLLEY, braced, buttBlow, drawnFrom, heldUp, quickDraw, readSweep, slingSnap, slingWhirl, slowWhirl, sweepPose, toWorld, turnInWorld, wandFlick, type Sweep } from "./slingThrow";
import type { Scene } from "@babylonjs/core/scene";
import { AUTO_SHOT_RELEASE, normalizeAngle } from "@arena/shared";

// Ranged basic attack of the casters (decided on 2026-12-20): the free hand (the left one, the staff is in the right)
// throws a bolt with the gesture of Spell_Simple_Shoot, over whatever the body plays (the run goes on). A target off to
// the side or behind turns the torso towards it, up to a quarter turn, and the arm aims the rest; then the run resumes.
// Laid over the animation after it is computed, like armSpread.ts.

export const SHOT_CLIP = "Spell_Simple_Shoot";
// Moment of the clip (s) when the hand goes forward: played at AUTO_SHOT_RELEASE into the gesture, when the bolt leaves.
const CLIP_RELEASE = 0.3;
// How long the gesture goes on after it (s), and its fades in and out.
const FOLLOW_THROUGH = 0.35;
const FADE_IN = 0.12;
const FADE_OUT = 0.2;
// A sweep: it goes on for as long as its last key, and its fades.
const SWEEP_IN = 0.07;
const SWEEP_OUT = 0.24;
// How far the arm of a sweep goes round towards the target, which the chest cannot face (radians from the facing).
const SWEEP_REACH = (5 * Math.PI) / 6;
// How far the chest may turn in all, towards the target and by the sweep (radians).
const CHEST_REACH = (100 * Math.PI) / 180;
// Turn of the torso towards the target, at most a quarter turn, shared along the spine; the arm aims the rest, up to
// MAX_AIM.
const MAX_TWIST = Math.PI / 2;
const MAX_AIM = Math.PI / 3;
const TWIST: [string, number][] = [
  ["spine_01", 0.25],
  ["spine_02", 0.35],
  ["spine_03", 0.4],
];
const AIM_BONE = "upperarm";
// How much of the clip's pose each part takes: the whole throwing arm, half the torso and head (the run keeps its sway).
const ARM_ROOT = "clavicle";
const TORSO = ["spine_01", "spine_02", "spine_03", "neck_01", "head"];
const TORSO_SHARE = 0.5;

// Slow motion of the gesture (the tuning page's preview: 0.25 plays it 4 times slower); 1 in the game.
let timeScale = 1;
export function setShotTimeScale(scale: number) {
  timeScale = scale;
}

interface Track {
  bone: TransformNode;
  animation: Animation;
  share: number;
}

// Where a bone is now, in the world.
export function liveBonePosition(bone: TransformNode): Vector3 {
  refreshWorld(bone);
  return bone.getAbsolutePosition().clone();
}

// One way to shoot: its clip and the moment the shot leaves in it (s), the hand that shoots, and how long after the order
// (s): a bolt leaves at AUTO_SHOT_RELEASE; what hits at once has to be there at once.
export interface ShotDef {
  clip: string;
  side: "l" | "r";
  release: number;
  after: number;
  // The arm and the chest follow this instead of the clip, which keeps the fingers.
  sweep?: Sweep;
  // The gun of that hand hangs at the belt but between these two moments (s).
  drawn?: readonly [number, number];
  // The other hand holds the barrel (see mountGuns).
  bothHands?: boolean;
  // The sling follows its way at once: it turns too fast to trail behind.
  whirls?: boolean;
}
const flies = (side: "l" | "r", clip = SHOT_CLIP, release = CLIP_RELEASE): ShotDef => ({ clip, side, release, after: AUTO_SHOT_RELEASE });

const SLINGS: ShotDef = { ...flies("r", "OverhandThrow", 0.33), sweep: SLING_THROW };

// A bead at each turn (beadFx.ts).
const VOLLEYS: ShotDef = { ...SLINGS, after: VOLLEY.release, sweep: slingWhirl(), whirls: true };

const draws = (after: number): ShotDef => ({ ...flies("l"), after, sweep: quickDraw(after), drawn: drawnFrom(after) });

// The models that shoot in their own way: they do it over their run, their abilities too (the Marksmen, 2026-12-30: all of
// theirs are instant and used on the move). casts: while the ability is cast. By full model (key of CUSTOM_MODELS).
export const MODEL_SHOTS: Record<string, { basic: ShotDef; abilities: Record<string, ShotDef>; casts?: Record<string, ShotDef> }> = {
  Aube_Tireur: {
    basic: SLINGS,
    abilities: { glassBead: VOLLEYS, standingMirror: { ...flies("l"), after: 0.12 }, highNoon: { ...flies("l", "Mixamo_Cast_1H", 0.6), after: 0.15 },
      ricochet: { ...VOLLEYS, after: VOLLEY.release },
      stunBead: { ...SLINGS, after: 0.1, sweep: slingSnap(0.1) },
      vanish: { ...flies("l", "Mixamo_Cast_1H", 0.6), after: 0.15 },
      sandTornado: { ...flies("l", "Mixamo_Cast_1H", 0.6), after: 0.1 },
    },
    casts: { stunBead: { ...SLINGS, sweep: slowWhirl() } },
  },
  Ombre_Tireur: {
    basic: draws(AUTO_SHOT_RELEASE),
    abilities: {
      buckshot: { clip: "Punch_Cross", side: "r", release: 0.35, after: 0.08, sweep: braced(0.08), bothHands: true },
      contract: draws(0.12),
      grapple: { clip: "Punch_Cross", side: "r", release: 0.35, after: 0.08 },
      poisonBolt: draws(AUTO_SHOT_RELEASE),
      handsUp: { clip: "Punch_Cross", side: "r", release: 0.35, after: 0.12, sweep: heldUp(0.12), bothHands: true },
      handsUpShot: { clip: "Punch_Cross", side: "r", release: 0.35, after: 0.02, sweep: braced(0.02), bothHands: true },
      gunButt: { clip: "Punch_Cross", side: "r", release: 0.35, after: 0.1, sweep: buttBlow(0.1), bothHands: true },
      wolfTrap: { clip: "OverhandThrow", side: "l", release: 0.33, after: 0.12 },
      thievingRaven: { clip: "OverhandThrow", side: "l", release: 0.33, after: 0.2 },
      smokeBomb: { clip: "OverhandThrow", side: "r", release: 0.33, after: 0.2 },
    },
  },
  // (Tolla's bolts leave her wand, her other hand holds her book.)
  Ombre_Necromancien: { basic: { ...flies("r"), sweep: wandFlick(AUTO_SHOT_RELEASE) }, abilities: {} },
};
// Every clip a model shoots with, for the class it belongs to.
export const shotClips = (models: readonly string[]) => [...new Set(models.flatMap((model) => (MODEL_SHOTS[model] ? [MODEL_SHOTS[model].basic, ...Object.values(MODEL_SHOTS[model].abilities), ...Object.values(MODEL_SHOTS[model].casts ?? {})].map((def) => def.clip) : [])))];

// The gestures of a model, made ready. Null for the ones whose clip is missing.
export interface Shots {
  basic: ShotGesture | null;
  abilities: ReadonlyMap<string, ShotGesture>;
  casts: ReadonlyMap<string, ShotGesture>;
  // Cut short: the body falls, or is stunned.
  leave(): void;
  dispose(): void;
}
export function createShots(scene: Scene, root: TransformNode, bones: Map<string, TransformNode>, clips: ReadonlyMap<string, AnimationGroup>, model: string, side: "l" | "r" = "l", chestAside = 0): Shots {
  const own = MODEL_SHOTS[model];
  const all = new Set<ShotGesture>();
  const make = (def: ShotDef) => createShotGesture(scene, root, bones, clips.get(def.clip), def.side, chestAside, def, all);
  const basic = make(own?.basic ?? flies(side));
  const madeOf = (defs: Record<string, ShotDef> = {}) => new Map(Object.entries(defs).flatMap(([id, def]) => {
    const gesture = make(def);
    return gesture ? [[id, gesture] as const] : [];
  }));
  const abilities = madeOf(own?.abilities);
  const casts = madeOf(own?.casts);
  return {
    basic,
    abilities,
    casts,
    leave: () => all.forEach((gesture) => gesture.leave()),
    // (The last one made first: each gives back the pose it found.)
    dispose: () => [basic, ...abilities.values(), ...casts.values()].reverse().forEach((gesture) => gesture?.dispose()),
  };
}

export interface ShotGesture {
  // Starts the gesture; aim gives, each frame, the point aimed at (world), or null when the target is gone.
  play(aim: () => Vector3 | null): void;
  // The hand that throws: where the bolt leaves from.
  readonly hand: TransformNode | null;
  readonly side: "l" | "r";
  // Its length (s).
  readonly length: number;
  // When the shot leaves (s).
  readonly after: number;
  // Where what it throws with points now (world), for a gesture that says so; null once it is over.
  whip?(): Vector3 | null;
  readonly drawn?: readonly [number, number];
  readonly bothHands?: boolean;
  readonly whirls?: boolean;
  // Another one of hers starts: this one makes way.
  leave(): void;
  dispose(): void;
}

// root: the character's node (its rotation.y is its facing). side: the hand that throws (a left-handed character's clip
// is turned round, see mirrorClips.ts). chestAside: how far its chest is turned from its facing already
// (radians, to its right: a rider sits aside). others: the gestures of the same body, that make way for it (their turns of the
// torso would add up). Null without the clip or the bones it needs.
export function createShotGesture(scene: Scene, root: TransformNode, bones: Map<string, TransformNode>, clip: AnimationGroup | undefined, side: "l" | "r" = "l", chestAside = 0, { release, after, sweep, drawn, bothHands, whirls }: Pick<ShotDef, "release" | "after" | "sweep" | "drawn" | "bothHands" | "whirls"> = flies(side), others?: Set<ShotGesture>): ShotGesture | null {
  const length = sweep ? sweep[sweep.length - 1].at + SWEEP_OUT / 2 : after + FOLLOW_THROUGH;
  const fadeIn = sweep ? SWEEP_IN : Math.min(FADE_IN, after);
  const fadeOut = sweep ? SWEEP_OUT : FADE_OUT;
  const armRoot = bones.get(`${ARM_ROOT}_${side}`);
  if (!clip || !armRoot) return null;
  const arm = new Set<TransformNode>([armRoot, ...armRoot.getDescendants(false).filter((node): node is TransformNode => [...bones.values()].includes(node as TransformNode))]);
  const torso = new Set(TORSO.map((name) => bones.get(name)).filter((bone): bone is TransformNode => !!bone));
  const tracks: Track[] = [];
  for (const { animation, target } of clip.targetedAnimations) {
    if (animation.targetProperty !== "rotationQuaternion") continue;
    const bone = target as TransformNode;
    const share = arm.has(bone) ? 1 : torso.has(bone) && !sweep ? TORSO_SHARE : 0;
    if (share > 0) tracks.push({ bone, animation, share });
  }
  const twist = TWIST.map(([name, share]) => ({ bone: bones.get(name), share })).filter((t): t is { bone: TransformNode; share: number } => !!t.bone);
  const aimBone = bones.get(`${AIM_BONE}_${side}`) ?? null;
  const foreBone = bones.get(`lowerarm_${side}`) ?? null;
  const neck = bones.get("neck_01") ?? null;
  const touched = [...new Set([...(sweep && neck ? [neck] : []), ...(sweep && foreBone ? [foreBone] : []), ...tracks.map((t) => t.bone), ...twist.map((t) => t.bone), ...(aimBone ? [aimBone] : [])])];
  for (const bone of touched) bone.rotationQuaternion ??= Quaternion.FromEulerVector(bone.rotation);
  // Rotation of each touched bone as the animation left it, put back before the next animation step (a bone without
  // a track in the next clip would keep the gesture otherwise).
  const base = new Map(touched.map((bone) => [bone, bone.rotationQuaternion!.clone()]));
  let written = false;
  const fps = tracks[0]?.animation.framePerSecond ?? 30;
  const firstFrame = clip.from;
  const lastFrame = clip.to;

  let startedAt = -Infinity;
  let leftAt = Infinity;
  let aim: (() => Vector3 | null) | null = null;
  let lastBearing: number | null = null;

  const sampled = new Quaternion();
  const axis = new Vector3();
  const inverse = new Matrix();
  const delta = new Quaternion();

  // Turns a bone about the world's vertical, in its parent's frame (a mirrored frame turns the other way).
  const turn = (bone: TransformNode, angle: number) => {
    const parent = bone.parent as TransformNode | null;
    let sign = 1;
    if (parent) {
      // Its parent's frame as posed now (turned already when it is a bone of the spine turned before it).
      refreshWorld(parent);
      const world = parent.getWorldMatrix();
      if (world.determinant() < 0) sign = -1;
      world.invertToRef(inverse);
      Vector3.TransformNormalToRef(Vector3.UpReadOnly, inverse, axis);
    } else axis.copyFrom(Vector3.UpReadOnly);
    if (axis.lengthSquared() < 1e-8) return;
    Quaternion.RotationAxisToRef(axis.normalize(), sign * angle, delta);
    delta.multiplyToRef(bone.rotationQuaternion!, bone.rotationQuaternion!);
  };

  // The sweep: the chest, then the arm straight where it says.
  const pose = sweepPose();
  const whip = new Vector3();
  const now = new Vector3();
  const about = (bone: TransformNode, by: Vector3, angle: number) => {
    const parent = bone.parent as TransformNode;
    refreshWorld(parent);
    const world = parent.getWorldMatrix();
    world.invertToRef(inverse);
    turnInWorld(by, angle, world, inverse, delta).multiplyToRef(bone.rotationQuaternion!, bone.rotationQuaternion!);
  };
  const point = (bone: TransformNode, next: TransformNode, wanted: Vector3, weight: number) => {
    refreshWorld(next);
    next.getAbsolutePosition().subtractToRef(bone.getAbsolutePosition(), now);
    now.normalize();
    const angle = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(now, wanted))));
    if (angle > 1e-3) about(bone, Vector3.Cross(now, wanted), angle * weight);
  };
  // chest: its turn towards the target already made.
  const lay = (bearing: number, chest: number, weight: number) => {
    const hand = bones.get(`hand_${side}`);
    if (!aimBone || !foreBone || !hand) return;
    const out = side === "r" ? 1 : -1;
    const sideways = new Vector3(Math.cos(bearing), 0, -Math.sin(bearing));
    const wound = Math.max(-CHEST_REACH, Math.min(CHEST_REACH, chest + out * pose.turn)) - chest;
    for (const { bone, share } of twist) {
      turn(bone, wound * share * weight);
      about(bone, sideways, pose.lean * share * weight);
    }
    // Her eyes stay on the target.
    if (neck) turn(neck, -0.8 * wound * weight);
    point(aimBone, foreBone, toWorld(pose.upper, bearing, out), weight);
    point(foreBone, hand, toWorld(pose.fore, bearing, out), weight);
    toWorld(pose.sling, bearing, out);
    whip.copyFrom(pose.sling);
  };
  let whips = false;

  // Put back first (before armSpread's own restore, which runs after: the arm then gets the animation's pose, without
  // the spread counted twice in a crossfade).
  const before = scene.onBeforeAnimationsObservable.add(
    () => {
      if (!written) return;
      for (const bone of touched) bone.rotationQuaternion!.copyFrom(base.get(bone)!);
      written = false;
    },
    undefined,
    true,
  );
  const laid = scene.onAfterAnimationsObservable.add(() => {
    whips = false;
    const time = (performance.now() / 1000 - startedAt) * timeScale;
    if (time < 0 || time >= length) return;
    const weight = Math.min(1, time / fadeIn, (length - time) / fadeOut, 1 - ((performance.now() / 1000 - leftAt) * timeScale) / FADE_IN);
    if (weight <= 0) return;
    for (const bone of touched) base.get(bone)!.copyFrom(bone.rotationQuaternion!);
    written = true;

    // The clip's pose, its release on the bolt's.
    const frame = Math.min(lastFrame, Math.max(firstFrame, firstFrame + (time - after + release) * fps));
    for (const { bone, animation, share } of tracks) {
      const value = animation.evaluate(frame) as Quaternion;
      sampled.copyFrom(value);
      Quaternion.SlerpToRef(bone.rotationQuaternion!, sampled, weight * share, bone.rotationQuaternion!);
    }

    // Towards the target: angle between the facing and the target, about the vertical (0 ahead, positive to the right).
    const target = aim?.();
    if (!target && !sweep) return;
    const from = root.getAbsolutePosition();
    // (A sweep goes on the same way once its target is gone.)
    if (target) lastBearing = Math.atan2(target.x - from.x, target.z - from.z);
    const bearing = lastBearing ?? root.rotation.y + chestAside;
    const angle = normalizeAngle(bearing - root.rotation.y - chestAside);
    const away = sweep ? 1 - readSweep(sweep, time, pose).home : 1;
    const torsoTurn = Math.max(-MAX_TWIST, Math.min(MAX_TWIST, angle)) * away;
    for (const { bone, share } of twist) turn(bone, torsoTurn * share * weight);
    if (sweep) {
      lay(root.rotation.y + chestAside + Math.max(-SWEEP_REACH, Math.min(SWEEP_REACH, angle)) * away, torsoTurn, weight);
      whips = weight > 0.5 || time < after;
      return;
    }
    const rest = Math.max(-MAX_AIM, Math.min(MAX_AIM, angle - torsoTurn));
    if (aimBone && rest !== 0) turn(aimBone, rest * weight);
  });

  const gesture: ShotGesture = {
    hand: bones.get(`hand_${side}`) ?? null,
    side,
    length,
    after,
    play(next) {
      others?.forEach((other) => other !== gesture && other.leave());
      aim = next;
      lastBearing = null;
      startedAt = performance.now() / 1000;
      leftAt = Infinity;
    },
    ...(sweep && { whip: () => (whips ? whip : null) }),
    ...(drawn && { drawn }),
    ...(bothHands && { bothHands }),
    ...(whirls && { whirls }),
    leave() {
      leftAt = Math.min(leftAt, performance.now() / 1000);
    },
    dispose() {
      scene.onBeforeAnimationsObservable.remove(before);
      scene.onAfterAnimationsObservable.remove(laid);
      if (written) for (const bone of touched) bone.rotationQuaternion!.copyFrom(base.get(bone)!);
    },
  };
  others?.add(gesture);
  return gesture;
}
