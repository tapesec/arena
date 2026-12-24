import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { IAnimationKey } from "@babylonjs/core/Animations/animationKey";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { clipTiming, editAnglesAt, isLoopingClip, type ClipEdit } from "./animationEdits";

// Ways of moving of one full Tripo model, made from the class's clips when the character is created (decided on
// 2026-12-22 for the Dawn Guardian, a walking windmill tower: its body must stay a tower).
export interface ModelMotion {
  // At rest and on the move (idle, walks, runs), the body (pelvis to head) holds still, upright and facing forward
  // (the turns of the model at rest), the pelvis at the height of the clip's first frame: only the arms and legs move.
  rigidTorso: boolean;
  // Runs as a quick trot rather than long strides (as Candellum's hero): the swing of the legs scaled down
  // (legScale, 1: as the clip) and the steps quickened (cadence, 1: as the clip) for the same speed on the ground.
  // arms: the arms of the clip's own run, made for an upright body (else they keep the clip's rotations, meant for a
  // chest that leans and turns, and the elbows rise to the shoulders). The upper arm swings from where it hangs at rest
  // (lift: 0 there, 1 as high as in the clip), swing being how much of the clip's movement is kept; the elbows stay
  // bent as in the clip. tuck brings the upper arms closer to the body (degrees).
  // hop (with rigidTorso): a small jump at each step, its height in meters (the model 1.7 m tall): the whole body leaves
  // the ground between two footfalls, and the pelvis comes down until the lower foot touches it.
  trot?: { legScale: number; cadence: number; arms?: ArmSwing; hop?: number };
  // On the move (walks and runs), the still body rocks from one side to the other, once each way per stride (two
  // steps): its tilt on each side (degrees), from the bottom of the spine (the legs keep their steps). Negative: it
  // leans the other way at each step.
  sway?: number;
  // Auto-attack as a turning tower (decided on 2026-12-22): only the bottom of the spine turns about the vertical, and
  // only the sword arm strikes; the legs and the shield arm keep the rest pose (the idle's first frame), the body
  // above stays upright. The turn (degrees): back by windUp while the arm rises, forward by strike at the blow (when
  // the sword hand moves fastest in the clip), back to rest at the end. Positive: towards the sword arm first.
  // armClip: the clip the sword arm takes its blow from instead of the class's (the whole strike then lasts as that
  // clip, quickened by speed).
  towerStrike?: TowerStrike;
  // A heavy march (decided on 2026-12-22 for the Dusk Guardian's brazier, an armored knight carrying a fire): on the
  // move (walks and runs), the body follows the clip but brought towards its upright rest pose (torso: 1 as the clip,
  // 0 upright and still), the
  // pelvis sinks more at each step (bob: its rise and fall scaled), and the body leans forward from the bottom of the
  // spine (lean, degrees). The strides and their cadence stay the clip's.
  heavy?: { torso: number; bob: number; lean: number };
  // Glides over the ground instead of running or walking (decided on 2026-12-23 for the Dusk Arcanist's lighthouse, after
  // its trot looked silly twice): lifted (height, meters), the whole body still and leaning the way it goes (lean,
  // degrees; half at a walk), rising and falling slowly (bob, meters), the legs trailing behind (trail, degrees). Its
  // changes of pose are eased (see easeBones).
  glide?: { height: number; lean: number; bob: number; trail: number };
  // Auto-attack played from another clip of the libraries, whole body (decided on 2026-12-22 for the brazier: a heavy
  // overhead hammer blow instead of the tower's still turn), sped up or slowed down by speed. Not with towerStrike.
  attackClip?: { clip: string; speed?: number };
  // Rides (decided on 2026-12-24 for the Dawn Priest on its donkey, see mount.ts): at rest whatever its gait, the mount
  // does the moving, and in every clip the hips and legs stay as the model sits: only the body above them plays.
  rides?: boolean;
}

export interface ArmSwing {
  swing: number;
  lift: number;
  tuck: number;
}

export interface TowerStrike {
  windUp: number;
  strike: number;
  armClip?: string;
  speed?: number;
}

// The Dawn Guardian's ways of moving (the Tripo model and the one in rigid pieces).
const TOWER_MOTION: ModelMotion = {
  rigidTorso: true,
  trot: { legScale: 0.5, cadence: 1.7 },
  sway: 6,
  towerStrike: { windUp: 15, strike: 45, armClip: "Sword_Attack", speed: 1.4 },
};

// By full model (key of CUSTOM_MODELS).
export const MODEL_MOTIONS: Record<string, ModelMotion> = {
  Nuee_Pretre: { rigidTorso: false, rides: true },
  Gardien_Aube: TOWER_MOTION,
  Gardien_Aube_Pieces: TOWER_MOTION,
  // The Dusk Guardian's brazier: the tower's strike, but it marches heavily (the trot of the tower looked silly on it).
  Gardien_Braise: { rigidTorso: false, heavy: { torso: 0.45, bob: 1.3, lean: 7 }, attackClip: { clip: "Sword_Heavy_B", speed: 0.85 } },
  // The Dusk Arcanist's lighthouse: a stiff tower on thin legs, it looked silly running (leaning like a human, then in
  // the windmill's trot): a mage, it glides. It keeps the class's attacks.
  Arcaniste_Phare: { rigidTorso: true, glide: { height: 0.2, lean: 13, bob: 0.035, trail: 16 } },
  // The Dusk Priest's ember jar (2026-12-23): a round body on short legs, it hops along (on trial; its first gait, a
  // waddle: legScale 0.55, cadence 1.8, no hop, sway 8).
  Pretre_Bocal: { rigidTorso: true, trot: { legScale: 0.7, cadence: 1.25, arms: { swing: 0.5, lift: 0.1, tuck: 0 }, hop: 0.16 }, sway: 5 },
};

const TORSO = new Set(["pelvis", "spine_01", "spine_02", "spine_03", "spine_04", "spine_05", "neck_01", "neck_02", "Head"]);
const ARMS = /^(clavicle|upperarm|lowerarm|hand)_[lr]$/;
const LEGS = new Set(["thigh_l", "thigh_r", "calf_l", "calf_r", "foot_l", "foot_r", "ball_l", "ball_r"]);
// What a rider sits with.
const SEATED = new Set(["root", "pelvis", ...LEGS]);
// Runs (not the walks, already short steps): the jogs, the sprint (also the Charge's stance) and the pacified run.
const RUNS = /Jog|Sprint|Run/;

// Rebuilds the relaxed clips (idle and gaits, see relaxedAnimations) of the character in place in animations, the
// character at rest (no clip has played yet). The clips are new (the originals' animations are shared with the other
// characters, never changed).
export function applyModelMotion(
  scene: Scene,
  motion: ModelMotion,
  animations: Map<string, AnimationGroup>,
  relaxed: ReadonlySet<string>,
  idle: string,
  attacks: readonly string[] = [],
): string[] {
  if (motion.rides) {
    for (const name of relaxed) if (name !== idle) playedAs(scene, animations, name, idle);
    slumped(scene, animations);
    for (const group of animations.values()) {
      for (const { animation, target } of [...group.targetedAnimations]) if (SEATED.has((target as { name?: string } | null)?.name ?? "")) group.removeTargetedAnimation(animation);
    }
  }
  if (motion.attackClip) for (const name of attacks) replaceClip(scene, animations, name, motion.attackClip.clip, motion.attackClip.speed ?? 1);
  // The strikes first: they read the idle as the class made it (its first frame is the same once rebuilt).
  const struck = motion.towerStrike ? attacks.filter((name) => towerStrike(scene, animations, name, idle, motion.towerStrike!)) : [];
  for (const name of relaxed) {
    const group = animations.get(name);
    if (!group) continue;
    if (motion.glide && name !== idle) {
      const made = glided(scene, group, animations.get(idle), motion.glide, RUNS.test(name));
      if (made) {
        group.stop();
        group.dispose();
        animations.set(name, made);
        continue;
      }
    }
    const trot = RUNS.test(name) ? motion.trot : undefined;
    const heavy = motion.heavy && name !== idle ? heavyFrame(group, motion.heavy.lean) : null;
    if (!motion.rigidTorso && !trot && !heavy) continue;
    const cadence = trot?.cadence ?? 1;
    const sway = motion.rigidTorso && motion.sway && name !== idle ? swayAxis(group) : null;
    const arms = motion.rigidTorso ? trot?.arms : undefined;
    const hops = motion.rigidTorso && trot?.hop ? hopped(group, trot.legScale, trot.hop) : null;
    const made = new AnimationGroup(group.name, scene);
    for (const { animation, target } of group.targetedAnimations) {
      if (!target) continue;
      const bone = (target as { name?: string }).name ?? "";
      const keys = animation.getKeys();
      let next: IAnimationKey[];
      const rest = animation.targetProperty === "rotationQuaternion" ? (target as { rotationQuaternion?: Quaternion | null }).rotationQuaternion : null;
      if (sway && bone === SWAY_BONE && rest && keys.length) next = swayed(keys, rest, sway, motion.sway!);
      else if (hops && bone === "pelvis" && animation.targetProperty === "position") next = hops;
      else if (motion.rigidTorso && TORSO.has(bone) && keys.length) next = held(keys, rest ?? keys[0].value);
      // (Not the pelvis: it carries the legs, whose feet would slide.)
      else if (heavy && TORSO.has(bone) && bone !== "pelvis" && animation.dataType === Animation.ANIMATIONTYPE_QUATERNION && keys.length) {
        // Brought towards the body upright at rest (the clip's own lean, summed over the spine, toppled it).
        const upright = (rest ?? keys[0].value) as Quaternion;
        next = keys.map((key) => ({ frame: key.frame, value: Quaternion.Slerp(upright, key.value as Quaternion, motion.heavy!.torso) }));
        if (bone === SWAY_BONE && heavy.lean) next = next.map((key) => ({ frame: key.frame, value: (key.value as Quaternion).multiply(heavy.lean!) }));
      } else if (heavy && bone === "pelvis" && animation.targetProperty === "position" && heavy.up && keys.length) next = bobbed(keys, heavy.up, motion.heavy!.bob);
      else if (arms && ARMS.test(bone) && animation.dataType === Animation.ANIMATIONTYPE_QUATERNION && keys.length) {
        const hanging = animations.get(idle);
        if (bone.startsWith("clavicle")) next = held(keys, rotationAt(hanging, target as TransformNode));
        else if (bone.startsWith("upperarm")) next = swungArm(group, hanging, target as TransformNode, keys, arms);
        else next = narrowed(keys, arms.swing);
      } else if (trot && LEGS.has(bone) && animation.dataType === Animation.ANIMATIONTYPE_QUATERNION) next = narrowed(keys, trot.legScale);
      else next = keys.map((key) => ({ ...key, value: copy(key.value) }));
      const copyAnimation = new Animation(animation.name, animation.targetProperty, animation.framePerSecond, animation.dataType, animation.loopMode);
      // Quickened: the frames come closer, the tangents (per frame) steepen as much.
      copyAnimation.setKeys(
        next.map((key) => ({
          ...key,
          frame: key.frame / cadence,
          inTangent: key.inTangent === undefined ? undefined : scaled(key.inTangent, cadence),
          outTangent: key.outTangent === undefined ? undefined : scaled(key.outTangent, cadence),
        })),
      );
      made.addTargetedAnimation(copyAnimation, target);
    }
    group.stop();
    group.dispose();
    animations.set(name, made);
  }
  return struck;
}

// Touch-ups of the model with, for each tower strike (attacks: those rebuilt, as applyModelMotion returns them), those of the idle on the bones the strike holds at the idle's
// first frame (legs, shield arm): the touch-ups apply after the strike is built, which read the idle without them.
// A touch-up of the strike itself on such a bone wins.
export function withStrikeHolds(
  motion: ModelMotion,
  edits: Record<string, ClipEdit> | undefined,
  animations: ReadonlyMap<string, AnimationGroup>,
  idle: string,
  attacks: readonly string[],
): Record<string, ClipEdit> | undefined {
  const idleEdit = edits?.[idle];
  const group = animations.get(idle);
  if (!motion.towerStrike || !idleEdit || !group) return edits;
  const { length } = clipTiming(group);
  const merged = { ...edits };
  for (const attack of attacks) {
    const bones = { ...(merged[attack]?.bones ?? {}) };
    for (const [bone, keys] of Object.entries(idleEdit.bones)) {
      if (!keys.length || bones[bone]?.length || !(LEGS.has(bone) || SHIELD_ARM.test(bone))) continue;
      bones[bone] = [{ t: 0, r: editAnglesAt([...keys].sort((a, b) => a.t - b.t), 0, length, isLoopingClip(idle)) }];
    }
    merged[attack] = { bones };
  }
  return merged;
}

// The shield arm (left), its twist bones and fingers.
const SHIELD_ARM = /^(clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)(_.*)?_l$/;
// The bone the tower turns from, above the hips (the feet stay planted).
const TURN_BONE = "spine_01";
const STRIKE_SAMPLES_PER_SECOND = 30;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the animated properties of a node
type Animated = any;

// The attack clip name rebuilt as the strike of a turning tower (see ModelMotion.towerStrike).
function towerStrike(scene: Scene, animations: Map<string, AnimationGroup>, name: string, idleName: string, turn: TowerStrike): boolean {
  const attack = animations.get(name);
  // The blow of the sword arm (a classic cut, decided on 2026-12-22: high on the right, down across to the middle).
  const group = (turn.armClip && animations.get(turn.armClip)) || attack;
  const idle = animations.get(idleName);
  if (!attack || !group || !idle || group === idle) return false;
  const speed = turn.speed ?? 1;
  const track = (g: AnimationGroup, bone: string, property: string) =>
    g.targetedAnimations.find((t) => (t.target as { name?: string } | null)?.name === bone && t.animation.targetProperty === property);
  const turnTrack = track(group, TURN_BONE, "rotationQuaternion");
  const turnNode = turnTrack?.target as TransformNode | undefined;
  const left = track(group, "clavicle_l", "rotationQuaternion")?.target as TransformNode | undefined;
  const right = track(group, "clavicle_r", "rotationQuaternion")?.target as TransformNode | undefined;
  const hand = track(group, "hand_r", "rotationQuaternion")?.target as TransformNode | undefined;
  const parent = turnNode?.parent as TransformNode | null | undefined;
  if (!turnTrack || !turnNode || !left || !right || !hand || !parent) return false;

  // The moment of the blow: when the sword hand moves fastest in the clip (the bones put back at rest afterwards).
  const targets = new Set(group.targetedAnimations.map((t) => t.target as Animated));
  const saved = [...targets].map((node) => ({ node, rotation: node.rotationQuaternion?.clone(), position: node.position?.clone(), scaling: node.scaling?.clone() }));
  const worldOf = (node: TransformNode) => {
    const chain: TransformNode[] = [];
    for (let n: TransformNode | null = node; n; n = n.parent as TransformNode | null) chain.unshift(n);
    for (const n of chain) n.computeWorldMatrix(true);
    return node.getAbsolutePosition().clone();
  };
  // The line of the shoulders at rest, flat: gives the sense of a turn towards the sword arm.
  const restLine = worldOf(left).subtract(worldOf(right));
  restLine.y = 0;
  restLine.normalize();
  const from = group.from;
  const to = group.to;
  const fps = turnTrack.animation.framePerSecond;
  const count = Math.max(2, Math.round(((to - from) / fps) * STRIKE_SAMPLES_PER_SECOND));
  const frames: number[] = [];
  let blow = 0.5;
  let fastest = -1;
  let previous: Vector3 | null = null;
  for (let i = 0; i <= count; i++) {
    const frame = from + ((to - from) * i) / count;
    for (const { animation, target } of group.targetedAnimations) (target as Animated)[animation.targetProperty] = animation.evaluate(frame);
    const position = worldOf(hand);
    if (previous) {
      const speed = Vector3.Distance(position, previous);
      if (speed > fastest) {
        fastest = speed;
        blow = (i - 0.5) / count;
      }
    }
    previous = position;
    frames.push(frame);
  }
  for (const { node, rotation, position, scaling } of saved) {
    if (rotation) node.rotationQuaternion = rotation;
    if (position) node.position = position;
    if (scaling) node.scaling = scaling;
  }
  // The sense of a turn about the vertical that brings the sword arm (right) back: the line of the shoulders (left
  // minus right) turned so, its left end comes forward... measured rather than assumed (the model is mirrored).
  const right0 = worldOf(right);
  const center = worldOf(left).add(right0).scale(0.5);
  const probe = Vector3.TransformCoordinates(right0.subtract(center), Matrix.RotationAxis(Vector3.Up(), 0.3));
  // Forward: from the heel to the toes.
  const foot = track(group, "foot_r", "rotationQuaternion")?.target as TransformNode | undefined;
  const toes = track(group, "ball_r", "rotationQuaternion")?.target as TransformNode | undefined;
  const forward = foot && toes ? worldOf(toes).subtract(worldOf(foot)) : Vector3.Cross(Vector3.Up(), restLine);
  forward.y = 0;
  // Babylon's turn by +0.3 moves the right shoulder along forward or against it; the wind-up takes it backwards.
  const sign = Vector3.Dot(probe.subtract(right0.subtract(center)), forward) > 0 ? -1 : 1;

  // The turning bone at rest, turned about the vertical (through itself) in the world: its local rotation for each.
  for (const n of [parent, turnNode]) n.computeWorldMatrix(true);
  const world = turnNode.getWorldMatrix().clone();
  const parentInverse = Matrix.Invert(parent.getWorldMatrix());
  const turned = (angle: number) => {
    const local = world.multiply(Matrix.RotationAxis(Vector3.Up(), sign * angle)).multiply(parentInverse);
    const rotation = new Quaternion();
    local.decompose(undefined, rotation);
    return rotation;
  };
  // The curve: rest, back by windUp at 70 % of the way to the blow, forward by strike just after it, rest at the end;
  // eased between these points.
  const DEG = Math.PI / 180;
  const points: [number, number][] = [
    [0, 0],
    [blow * 0.7, turn.windUp * DEG],
    [Math.min(0.95, blow + 0.08), -turn.strike * DEG],
    [1, 0],
  ];
  const curve = (u: number) => {
    let k = 0;
    while (k < points.length - 2 && u > points[k + 1][0]) k++;
    const [u0, a0] = points[k];
    const [u1, a1] = points[k + 1];
    const v = u1 > u0 ? Math.min(1, Math.max(0, (u - u0) / (u1 - u0))) : 1;
    return a0 + (a1 - a0) * v * v * (3 - 2 * v);
  };
  const turnKeys: IAnimationKey[] = frames.map((frame, i) => ({ frame, value: turned(curve(i / count)) }));

  const made = new AnimationGroup(name, scene);
  for (const { animation, target } of group.targetedAnimations) {
    if (!target) continue;
    const bone = (target as { name?: string }).name ?? "";
    const keys = animation.getKeys();
    let next: IAnimationKey[];
    if (!keys.length) continue;
    if (target === turnNode && animation.targetProperty === "rotationQuaternion") next = turnKeys;
    else if (TORSO.has(bone) && animation.targetProperty === "rotationQuaternion") next = held(keys, (target as Animated).rotationQuaternion ?? keys[0].value);
    else if (TORSO.has(bone) || LEGS.has(bone) || SHIELD_ARM.test(bone) || bone === "root") {
      // The rest pose: the idle's first frame (the pelvis at its height).
      const still = track(idle, bone, animation.targetProperty);
      next = held(keys, still ? still.animation.evaluate(idle.from) : keys[0].value);
    } else next = keys.map((key) => ({ ...key, value: copy(key.value) }));
    const copyAnimation = new Animation(animation.name, animation.targetProperty, animation.framePerSecond, animation.dataType, animation.loopMode);
    // Quickened: the frames come closer, the tangents (per frame) steepen as much.
    copyAnimation.setKeys(
      next.map((key) => ({
        ...key,
        frame: group.from + (key.frame - group.from) / speed,
        inTangent: key.inTangent === undefined ? undefined : scaled(key.inTangent, speed),
        outTangent: key.outTangent === undefined ? undefined : scaled(key.outTangent, speed),
      })),
    );
    made.addTargetedAnimation(copyAnimation, target);
  }
  // The class's attack is replaced (the arm's source clip stays as it is: other clips may use it).
  attack.stop();
  attack.dispose();
  animations.set(name, made);
  return true;
}

// The bone the body rocks from: above the hips, so that the legs are not carried sideways (their feet would slide).
const SWAY_BONE = "spine_01";

// The axis of the sway, in the rocking bone's own frame: the character's forward (across the line of the hips), at
// rest.
function swayAxis(group: AnimationGroup): Vector3 | null {
  const node = (name: string) => group.targetedAnimations.find((t) => (t.target as { name?: string } | null)?.name === name)?.target as TransformNode | undefined;
  const spine = node(SWAY_BONE);
  const left = node("thigh_l");
  const right = node("thigh_r");
  if (!spine || !left || !right) return null;
  for (const n of [spine, left, right]) n.computeWorldMatrix(true);
  const across = left.getAbsolutePosition().subtract(right.getAbsolutePosition());
  const forward = Vector3.Cross(across, Vector3.Up());
  if (forward.lengthSquared() < 1e-8) return null;
  return Vector3.TransformNormal(forward, Matrix.Invert(spine.getWorldMatrix())).normalize();
}

// Seconds of a glide's loop, and its keys.
const GLIDE_LOOP = 2.4;
const GLIDE_KEYS = 24;
// The bones whose poses are eased.
export const GLIDING_BONES = ["pelvis", "thigh_l", "thigh_r", "calf_l", "calf_r", "foot_l", "foot_r"];

const worldAt = (node: TransformNode) => {
  const chain: TransformNode[] = [];
  for (let n: TransformNode | null = node; n; n = n.parent as TransformNode | null) chain.unshift(n);
  for (const n of chain) n.computeWorldMatrix(true);
  return node.getAbsolutePosition().clone();
};

// The rotation of a bone at rest turned by degrees so that probe, below it, goes towards a direction of the world
// (the model may be mirrored: the way round is measured).
function leaned(bone: TransformNode, probe: TransformNode, towards: Vector3, degrees: number): Quaternion {
  const rest = bone.rotationQuaternion!.clone();
  const start = worldAt(probe);
  const arm = start.subtract(worldAt(bone));
  const axis = Vector3.TransformNormal(Vector3.Cross(arm, towards), Matrix.Invert(bone.getWorldMatrix())).normalize();
  const turns = [1, -1].map((sign) => rest.multiply(Quaternion.RotationAxis(axis, (sign * degrees * Math.PI) / 180)));
  const [a, b] = turns.map((turn) => {
    bone.rotationQuaternion = turn;
    return Vector3.Dot(worldAt(probe).subtract(start), towards);
  });
  bone.rotationQuaternion = rest;
  worldAt(probe);
  return a > b ? turns[0] : turns[1];
}

// A gait rebuilt as a glide (see ModelMotion.glide), the character at rest.
function glided(scene: Scene, group: AnimationGroup, idle: AnimationGroup | undefined, glide: NonNullable<ModelMotion["glide"]>, run: boolean): AnimationGroup | null {
  const node = (name: string) => group.targetedAnimations.find((t) => (t.target as { name?: string } | null)?.name === name)?.target as TransformNode | undefined;
  const [pelvis, head, foot, toes, left, right] = ["pelvis", "Head", "foot_r", "ball_r", "thigh_l", "thigh_r"].map(node);
  const parent = pelvis?.parent as TransformNode | null | undefined;
  if (!pelvis?.rotationQuaternion || !parent || !head || !foot || !toes || !left || !right) return null;
  const flat = (v: Vector3) => new Vector3(v.x, 0, v.z).normalize();
  const forward = flat(worldAt(toes).subtract(worldAt(foot)));
  const aside = flat(worldAt(right).subtract(worldAt(left)));
  // The way it goes, by the clip's name.
  const ahead = /Bwd/.test(group.name) ? -1 : /_(R|L|Right|Left)_Loop$/.test(group.name) && !/Fwd/.test(group.name) ? 0 : 1;
  const across = /_(R|Right)_Loop$/.test(group.name) ? 1 : /_(L|Left)_Loop$/.test(group.name) ? -1 : 0;
  const way = forward.scale(ahead).add(aside.scale(across)).normalize();
  const back = way.scale(-1);
  const share = run ? 1 : 0.5;
  const poses = new Map<string, [Quaternion, Quaternion]>();
  poses.set("pelvis", [leaned(pelvis, head, way, glide.lean * share), leaned(pelvis, head, way, glide.lean * share + 2)]);
  for (const side of ["l", "r"]) {
    const [thigh, calf, ankle, ball] = ["thigh", "calf", "foot", "ball"].map((name) => node(`${name}_${side}`));
    if (!thigh?.rotationQuaternion || !calf?.rotationQuaternion || !ankle?.rotationQuaternion || !ball) continue;
    // One leg more bent than the other: a figure, not a statue.
    const more = side === "l" ? 1 : 0.45;
    poses.set(thigh.name, [leaned(thigh, ankle, back, glide.trail * share * more), leaned(thigh, ankle, back, (glide.trail * more + 5) * share)]);
    poses.set(calf.name, [leaned(calf, ankle, forward.scale(-1), glide.trail * 1.6 * share * more), leaned(calf, ankle, forward.scale(-1), (glide.trail * 1.6 * more + 6) * share)]);
    poses.set(ankle.name, [leaned(ankle, ball, Vector3.Down(), 32 * share), leaned(ankle, ball, Vector3.Down(), 38 * share)]);
  }
  const up = Vector3.TransformNormal(Vector3.Up(), Matrix.Invert(parent.getWorldMatrix()));
  const made = new AnimationGroup(group.name, scene);
  for (const { animation, target } of group.targetedAnimations) {
    if (!target) continue;
    const bone = target as TransformNode;
    const last = GLIDE_LOOP * animation.framePerSecond;
    const at = (value: (wave: number) => unknown): IAnimationKey[] =>
      Array.from({ length: GLIDE_KEYS + 1 }, (_, i) => ({ frame: (last * i) / GLIDE_KEYS, value: value(Math.sin((i / GLIDE_KEYS) * Math.PI * 2)) }));
    const still = (value: unknown): IAnimationKey[] => [{ frame: 0, value: copy(value) }, { frame: last, value: copy(value) }];
    const inIdle = idle?.targetedAnimations.find((t) => t.target === target && t.animation.targetProperty === animation.targetProperty);
    const standing = inIdle ? inIdle.animation.evaluate(idle!.from) : animation.getKeys()[0]?.value;
    if (standing === undefined) continue;
    const pose = animation.targetProperty === "rotationQuaternion" ? poses.get(bone.name) : undefined;
    const keys = pose
      ? at((wave) => Quaternion.Slerp(pose[0], pose[1], 0.5 + wave / 2))
      : bone.name === "pelvis" && animation.targetProperty === "position"
        ? at((wave) => (standing as Vector3).add(up.scale(glide.height + glide.bob * wave)))
        : still(TORSO.has(bone.name) && animation.targetProperty === "rotationQuaternion" ? (bone.rotationQuaternion ?? standing) : standing);
    const next = new Animation(animation.name, animation.targetProperty, animation.framePerSecond, animation.dataType, animation.loopMode);
    next.setKeys(keys);
    made.addTargetedAnimation(next, target);
  }
  return made;
}

// How fast the eased bones follow (per second).
const EASE = 11;

// Lets some bones follow what the clips give with a little delay, instead of jumping from one clip's pose to the next's
// (clips follow one another without blending). Returns what removes it.
export function easeBones(scene: Scene, bones: TransformNode[]): () => void {
  for (const bone of bones) bone.rotationQuaternion ??= Quaternion.FromEulerVector(bone.rotation);
  const eased = bones.map((bone) => ({
    bone,
    // What the clip gives, and what was put in its place.
    given: { position: bone.position.clone(), rotation: bone.rotationQuaternion!.clone() },
    shown: { position: bone.position.clone(), rotation: bone.rotationQuaternion!.clone() },
  }));
  const observer = scene.onAfterAnimationsObservable.add(() => {
    const k = 1 - Math.exp((-EASE * scene.getEngine().getDeltaTime()) / 1000);
    for (const { bone, given, shown } of eased) {
      // Untouched since: the clip is over or held, and still gives the same.
      if (!bone.position.equals(shown.position)) given.position.copyFrom(bone.position);
      if (!bone.rotationQuaternion!.equals(shown.rotation)) given.rotation.copyFrom(bone.rotationQuaternion!);
      Vector3.LerpToRef(shown.position, given.position, k, shown.position);
      Quaternion.SlerpToRef(shown.rotation, given.rotation, k, shown.rotation);
      bone.position.copyFrom(shown.position);
      bone.rotationQuaternion!.copyFrom(shown.rotation);
    }
  });
  return () => scene.onAfterAnimationsObservable.remove(observer);
}

const HOP_KEYS = 32;
// How much of each step is spent in the air.
const HOP_AIR = 0.75;

// The path of the pelvis in a hopping run (see ModelMotion.trot.hop), the character at rest, its body held and its legs
// swinging as they will (legScale). At each step a jump, highest when the clip's own run is (between two footfalls);
// on the ground, the pelvis as high as the lower foot needs to touch it.
function hopped(group: AnimationGroup, legScale: number, height: number): IAnimationKey[] | null {
  const pelvisTrack = group.targetedAnimations.find((t) => (t.target as { name?: string } | null)?.name === "pelvis" && t.animation.targetProperty === "position");
  const pelvis = pelvisTrack?.target as TransformNode | undefined;
  const parent = pelvis?.parent as TransformNode | null | undefined;
  const legs = group.targetedAnimations.filter((t) => LEGS.has((t.target as { name?: string } | null)?.name ?? "") && t.animation.dataType === Animation.ANIMATIONTYPE_QUATERNION);
  const feet = legs.map((t) => t.target as TransformNode).filter((n) => /^(foot|ball)_/.test(n.name));
  if (!pelvisTrack || !pelvis || !parent || !feet.length) return null;
  const heightOf = (node: TransformNode) => {
    const chain: TransformNode[] = [];
    for (let n: TransformNode | null = node; n; n = n.parent as TransformNode | null) chain.unshift(n);
    for (const n of chain) n.computeWorldMatrix(true);
    return node.getAbsolutePosition().y;
  };
  // Standing at rest: how high each foot's bones are when it is on the ground.
  const planted = feet.map(heightOf);
  const up = Vector3.TransformNormal(Vector3.Up(), Matrix.Invert(parent.getWorldMatrix()));

  const { from, to } = group;
  const clip = Array.from({ length: HOP_KEYS }, (_, i) => pelvisTrack.animation.evaluate(from + ((to - from) * i) / HOP_KEYS) as Vector3);
  // The clip's rise and fall, twice per stride: when it is highest.
  let cos = 0;
  let sin = 0;
  clip.forEach((position, i) => {
    const angle = (i / HOP_KEYS) * Math.PI * 4;
    const y = Vector3.Dot(position, up);
    cos += y * Math.cos(angle);
    sin += y * Math.sin(angle);
  });
  const highest = Math.atan2(sin, cos) / (Math.PI * 4);

  const base = (pelvisTrack.animation.getKeys()[0].value as Vector3).clone();
  const savedPosition = pelvis.position.clone();
  const savedRotations = legs.map((t) => (t.target as TransformNode).rotationQuaternion?.clone() ?? null);
  const swings = legs.map(({ animation }) => {
    const swing = new Animation(animation.name, animation.targetProperty, animation.framePerSecond, animation.dataType, animation.loopMode);
    swing.setKeys(narrowed(animation.getKeys(), legScale));
    return swing;
  });
  pelvis.position.copyFrom(base);
  const keys: IAnimationKey[] = [];
  for (let i = 0; i <= HOP_KEYS; i++) {
    const frame = from + ((to - from) * i) / HOP_KEYS;
    legs.forEach((t, k) => ((t.target as TransformNode).rotationQuaternion = (swings[k].evaluate(frame) as Quaternion).clone()));
    const lowest = Math.min(...feet.map((foot, k) => heightOf(foot) - planted[k]));
    // Within its step: 0 at the top of the jump, 1 or -1 at mid footfall.
    const step = (i / HOP_KEYS - highest) * 2;
    const x = ((step - Math.round(step)) * 2) / HOP_AIR;
    keys.push({ frame, value: base.add(up.scale(height * Math.max(0, 1 - x * x) - lowest)) });
  }
  pelvis.position.copyFrom(savedPosition);
  legs.forEach((t, k) => ((t.target as TransformNode).rotationQuaternion = savedRotations[k]));
  for (const foot of feet) heightOf(foot);
  return keys;
}

// Seconds the body takes to come down when a hop is cut short.
const LANDING = 0.16;

// Lets a hopping body fall when another clip takes over in the middle of a jump (a spell, a stop, a turn), instead of
// dropping it to the new clip's height within one frame: clips follow one another without blending. The gap between the two heights closes
// as a fall does, slow then fast. Returns what removes it.
export function softLanding(scene: Scene, pelvis: TransformNode, clips: Iterable<AnimationGroup>): () => void {
  const parent = pelvis.parent as TransformNode | null;
  parent?.computeWorldMatrix(true);
  const up = parent ? Vector3.TransformNormal(Vector3.Up(), Matrix.Invert(parent.getWorldMatrix())).normalize() : Vector3.Up();
  let switched = false;
  const plays = [...clips].map((clip) => {
    const observer = clip.onAnimationGroupPlayObservable.add(() => {
      switched = true;
    });
    return () => clip.onAnimationGroupPlayObservable.remove(observer);
  });
  // What the clip gives, and what was put in its place (they differ during a landing).
  const given = pelvis.position.clone();
  const shown = pelvis.position.clone();
  let gap = 0;
  let time = LANDING;
  const observer = scene.onAfterAnimationsObservable.add(() => {
    // Untouched since: the clip is over or held, and still gives the same.
    if (!pelvis.position.equals(shown)) given.copyFrom(pelvis.position);
    if (switched) {
      switched = false;
      gap = Vector3.Dot(shown, up) - Vector3.Dot(given, up);
      time = 0;
    } else time += scene.getEngine().getDeltaTime() / 1000;
    const u = Math.min(1, time / LANDING);
    pelvis.position.copyFrom(given);
    if (u < 1) pelvis.position.addInPlace(up.scale(gap * (1 - u * u)));
    shown.copyFrom(pelvis.position);
  });
  return () => {
    scene.onAfterAnimationsObservable.remove(observer);
    for (const remove of plays) remove();
  };
}

const SWAY_KEYS = 24;

// The rocking bone at rest, tilted about the axis by a sine over the clip (a stride).
function swayed(keys: IAnimationKey[], rest: Quaternion, axis: Vector3, degrees: number): IAnimationKey[] {
  const from = keys[0].frame;
  const to = keys[keys.length - 1].frame;
  const amplitude = (degrees * Math.PI) / 180;
  const out: IAnimationKey[] = [];
  for (let i = 0; i <= SWAY_KEYS; i++) {
    const u = i / SWAY_KEYS;
    // As TransformNode.rotate in its own space: the rest rotation, then the tilt.
    out.push({ frame: from + (to - from) * u, value: rest.multiply(Quaternion.RotationAxis(axis, amplitude * Math.sin(u * Math.PI * 2))) });
  }
  return out;
}

// What the heavy march needs of a clip, the character at rest: the lean (a turn of the rocking bone, in its own frame,
// that brings the head forward) and the vertical in the pelvis's parent frame.
function heavyFrame(group: AnimationGroup, degrees: number): { lean: Quaternion | null; up: Vector3 | null } {
  const node = (name: string) => group.targetedAnimations.find((t) => (t.target as { name?: string } | null)?.name === name)?.target as TransformNode | undefined;
  const pelvis = node("pelvis");
  const parent = pelvis?.parent as TransformNode | null | undefined;
  let up: Vector3 | null = null;
  if (parent) {
    parent.computeWorldMatrix(true);
    up = Vector3.TransformNormal(Vector3.Up(), Matrix.Invert(parent.getWorldMatrix())).normalize();
  }
  const spine = node(SWAY_BONE);
  const left = node("thigh_l");
  const right = node("thigh_r");
  const head = node("Head");
  const foot = node("foot_r");
  const toes = node("ball_r");
  if (!degrees || !spine?.rotationQuaternion || !left || !right || !head || !foot || !toes) return { lean: null, up };
  const world = (n: TransformNode) => {
    const chain: TransformNode[] = [];
    for (let k: TransformNode | null = n; k; k = k.parent as TransformNode | null) chain.unshift(k);
    for (const k of chain) k.computeWorldMatrix(true);
    return n.getAbsolutePosition().clone();
  };
  const across = world(left).subtract(world(right));
  const forward = world(toes).subtract(world(foot));
  forward.y = 0;
  world(spine);
  const axis = Vector3.TransformNormal(across, Matrix.Invert(spine.getWorldMatrix())).normalize();
  // Which way of turning brings the head forward: measured (the model may be mirrored).
  const rest = spine.rotationQuaternion.clone();
  const before = world(head);
  const tilt = Quaternion.RotationAxis(axis, (degrees * Math.PI) / 180);
  spine.rotationQuaternion = rest.multiply(tilt);
  const after = world(head);
  spine.rotationQuaternion = rest;
  world(head);
  const lean = Vector3.Dot(after.subtract(before), forward) >= 0 ? tilt : Quaternion.RotationAxis(axis, (-degrees * Math.PI) / 180);
  return { lean, up };
}

// The pelvis's rise and fall along up scaled about its mean height (the steps weigh more); the rest of its path kept.
// The legs ride on it: the feet rise and sink as much, so the scale stays small.
function bobbed(keys: IAnimationKey[], up: Vector3, scale: number): IAnimationKey[] {
  const heights = keys.map((key) => Vector3.Dot(key.value as Vector3, up));
  const mean = heights.reduce((a, b) => a + b, 0) / heights.length;
  return keys.map((key, i) => ({ ...key, value: (key.value as Vector3).add(up.scale((heights[i] - mean) * (scale - 1))), inTangent: undefined, outTangent: undefined }));
}

// Dead in the saddle: a rider folds over its mount's neck, as at the worst of a great blow, and stays so (the clip of
// someone falling flat would leave it sitting up, arms in the air).
const FOLDS = "Hit_Knockback";
const FOLDED = 0.15;
const FOLD_SECONDS = 0.7;
// The tracks already made, by track of the blow (shared by the characters of a model, as what is worked out from them).
const folds = new WeakMap<Animation, Animation>();
// The clip name plays the very tracks of source.
function playedAs(scene: Scene, animations: Map<string, AnimationGroup>, name: string, source: string) {
  const group = animations.get(source), replaced = animations.get(name);
  if (!group || !replaced) return;
  const made = new AnimationGroup(name, scene);
  for (const { animation, target } of group.targetedAnimations) if (target) made.addTargetedAnimation(animation, target);
  replaced.stop();
  replaced.dispose();
  animations.set(name, made);
}
function slumped(scene: Scene, animations: Map<string, AnimationGroup>) {
  const source = animations.get(FOLDS), replaced = animations.get("Death01");
  if (!source || !replaced) return;
  const made = new AnimationGroup("Death01", scene);
  const steps = 14;
  for (const { animation, target } of source.targetedAnimations) {
    if (!target) continue;
    let next = folds.get(animation);
    if (next) {
      made.addTargetedAnimation(next, target);
      continue;
    }
    folds.set(animation, (next = new Animation(animation.name, animation.targetProperty, animation.framePerSecond, animation.dataType, animation.loopMode)));
    next.setKeys(
      Array.from({ length: steps + 1 }, (_, i) => ({
        frame: (animation.framePerSecond * FOLD_SECONDS * i) / steps,
        value: copy(animation.evaluate(source.from + (source.to - source.from) * FOLDED * (i / steps))),
      })),
    );
    made.addTargetedAnimation(next, target);
  }
  replaced.stop();
  replaced.dispose();
  animations.set("Death01", made);
}

// The clip name played as the clip source instead (a copy: the source may be played as itself elsewhere), its keys
// spread by 1 / speed from its start.
function replaceClip(scene: Scene, animations: Map<string, AnimationGroup>, name: string, source: string, speed: number) {
  const group = animations.get(source);
  const replaced = animations.get(name);
  if (!group || !replaced || group === replaced) return;
  const made = new AnimationGroup(name, scene);
  for (const { animation, target } of group.targetedAnimations) {
    if (!target) continue;
    const copyAnimation = new Animation(animation.name, animation.targetProperty, animation.framePerSecond, animation.dataType, animation.loopMode);
    copyAnimation.setKeys(
      animation.getKeys().map((key) => ({
        ...key,
        value: copy(key.value),
        frame: group.from + (key.frame - group.from) / speed,
        inTangent: key.inTangent === undefined ? undefined : scaled(key.inTangent, speed),
        outTangent: key.outTangent === undefined ? undefined : scaled(key.outTangent, speed),
      })),
    );
    made.addTargetedAnimation(copyAnimation, target);
  }
  replaced.stop();
  replaced.dispose();
  animations.set(name, made);
}

// One value all along the clip.
function held(keys: IAnimationKey[], value: unknown): IAnimationKey[] {
  return [
    { frame: keys[0].frame, value: copy(value) },
    { frame: keys[keys.length - 1].frame, value: copy(value) },
  ];
}

// The rotation of a bone in a clip (its first frame by default), or the bone's own without a track.
function rotationAt(group: AnimationGroup | undefined, node: TransformNode, frame = group?.from ?? 0): Quaternion {
  const track = group?.targetedAnimations.find((t) => t.target === node && t.animation.targetProperty === "rotationQuaternion");
  return (track?.animation.evaluate(frame) as Quaternion | undefined)?.clone() ?? node.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(node.rotation);
}

// The keys of an upper arm (see ModelMotion.trot.arms), its collarbone still. The swing is measured about the axes of the
// torso, where the clip's leaning, turning one carries the arm, then replayed from the hanging arm.
function swungArm(group: AnimationGroup, idle: AnimationGroup | undefined, arm: TransformNode, keys: IAnimationKey[], { swing, lift, tuck }: ArmSwing): IAnimationKey[] {
  const collarbone = arm.parent as TransformNode;
  // The torso bones above, from the pelvis down.
  const torso: TransformNode[] = [];
  for (let n = collarbone.parent as TransformNode | null; n && TORSO.has(n.name); n = n.parent as TransformNode | null) torso.unshift(n);
  const upright = Quaternion.Inverse(torso.reduce((sum, n) => sum.multiply(rotationAt(undefined, n)), Quaternion.Identity()));
  const inClip = keys.map((key) => [...torso, collarbone, arm].reduce((sum, n) => sum.multiply(rotationAt(group, n, key.frame)), upright));
  const mean = meanOf(inClip);
  const still = rotationAt(idle, collarbone);
  const base = tucked(group, arm, Quaternion.Slerp(still.multiply(rotationAt(idle, arm)), mean, lift), tuck);
  const fromMean = Quaternion.Inverse(mean);
  const toLocal = Quaternion.Inverse(still);
  return keys.map((key, i) => ({
    frame: key.frame,
    value: toLocal.multiply(Quaternion.Slerp(Quaternion.Identity(), inClip[i].multiply(fromMean), swing)).multiply(base),
  }));
}

// The rotation of an upper arm (in the space of the torso, its collarbone's parent) turned towards the body, about the
// torso's forward axis.
function tucked(group: AnimationGroup, arm: TransformNode, rotation: Quaternion, degrees: number): Quaternion {
  const torso = arm.parent?.parent as TransformNode | null | undefined;
  const other = group.targetedAnimations.find((t) => (t.target as { name?: string } | null)?.name === (arm.name.endsWith("_l") ? "upperarm_r" : "upperarm_l"))?.target as TransformNode | undefined;
  const elbow = arm.getChildTransformNodes(true).find((n) => n.name.startsWith("lowerarm") && !n.name.includes("twist"));
  if (!degrees || !torso || !other || !elbow) return rotation;
  for (const n of [torso, arm, other]) n.computeWorldMatrix(true);
  const outwards = arm.getAbsolutePosition().subtract(other.getAbsolutePosition());
  outwards.y = 0;
  const toTorso = Matrix.Invert(torso.getWorldMatrix());
  const out = Vector3.TransformNormal(outwards, toTorso).normalize();
  const forward = Vector3.TransformNormal(Vector3.Cross(outwards, Vector3.Up()), toTorso).normalize();
  // Of the two ways round, the one that brings the elbow in (the model may be mirrored).
  const turned = [1, -1].map((sign) => Quaternion.RotationAxis(forward, (sign * degrees * Math.PI) / 180).multiply(rotation));
  const [a, b] = turned.map((q) => Vector3.Dot(elbow.position.applyRotationQuaternion(q), out));
  return a < b ? turned[0] : turned[1];
}

// Each rotation brought towards the mean one of the clip: the same posture, a smaller swing.
function narrowed(keys: IAnimationKey[], scale: number): IAnimationKey[] {
  const mean = meanOf(keys.map((key) => key.value as Quaternion));
  return keys.map((key) => ({ frame: key.frame, value: Quaternion.Slerp(mean, key.value as Quaternion, scale) }));
}

function meanOf(rotations: Quaternion[]): Quaternion {
  const sum = new Quaternion(0, 0, 0, 0);
  for (const q of rotations) {
    const sign = Quaternion.Dot(q, rotations[0]) < 0 ? -1 : 1;
    sum.x += q.x * sign;
    sum.y += q.y * sign;
    sum.z += q.z * sign;
    sum.w += q.w * sign;
  }
  return sum.normalize();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tangents: numbers, vectors, quaternions
function scaled(tangent: any, factor: number): any {
  return typeof tangent === "number" ? tangent * factor : tangent.scale(factor);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- key values: numbers, vectors, quaternions, colors
function copy(value: any): any {
  return value && typeof value.clone === "function" ? value.clone() : value;
}
