import type { Animation } from "@babylonjs/core/Animations/animation";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { refreshWorld } from "./bones";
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
}
const flies = (side: "l" | "r", clip = SHOT_CLIP, release = CLIP_RELEASE): ShotDef => ({ clip, side, release, after: AUTO_SHOT_RELEASE });

// The models that shoot in their own way: they do it over their run, their abilities too (the Marksmen, 2026-12-30: all of
// theirs are instant and used on the move). By full model (key of CUSTOM_MODELS).
export const MODEL_SHOTS: Record<string, { basic: ShotDef; abilities: Record<string, ShotDef> }> = {
  Aube_Tireur: {
    basic: flies("r", "OverhandThrow", 0.33),
    abilities: { glassBead: flies("r", "OverhandThrow", 0.33), standingMirror: { ...flies("l"), after: 0.12 }, highNoon: { ...flies("l", "Mixamo_Cast_1H", 0.6), after: 0.15 } },
  },
  Ombre_Tireur: {
    basic: flies("l"),
    abilities: {
      buckshot: { clip: "Punch_Cross", side: "r", release: 0.35, after: 0.08 },
      contract: { ...flies("l"), after: 0.12 },
      grapple: { clip: "Punch_Cross", side: "r", release: 0.35, after: 0.08 },
      smokeBomb: { clip: "OverhandThrow", side: "r", release: 0.33, after: 0.2 },
    },
  },
};
// Every clip a model shoots with, for the class it belongs to.
export const shotClips = (models: readonly string[]) => [...new Set(models.flatMap((model) => (MODEL_SHOTS[model] ? [MODEL_SHOTS[model].basic, ...Object.values(MODEL_SHOTS[model].abilities)].map((def) => def.clip) : [])))];

// The gestures of a model, made ready. Null for the ones whose clip is missing.
export interface Shots {
  basic: ShotGesture | null;
  abilities: ReadonlyMap<string, ShotGesture>;
  dispose(): void;
}
export function createShots(scene: Scene, root: TransformNode, bones: Map<string, TransformNode>, clips: ReadonlyMap<string, AnimationGroup>, model: string, side: "l" | "r" = "l", chestAside = 0): Shots {
  const own = MODEL_SHOTS[model];
  const all = new Set<ShotGesture>();
  const make = (def: ShotDef) => createShotGesture(scene, root, bones, clips.get(def.clip), def.side, chestAside, def, all);
  const basic = make(own?.basic ?? flies(side));
  const abilities = new Map(Object.entries(own?.abilities ?? {}).flatMap(([id, def]) => {
    const gesture = make(def);
    return gesture ? [[id, gesture] as const] : [];
  }));
  return {
    basic,
    abilities,
    // (The last one made first: each gives back the pose it found.)
    dispose: () => [basic, ...abilities.values()].reverse().forEach((gesture) => gesture?.dispose()),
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
  // Another one of hers starts: this one makes way.
  leave(): void;
  dispose(): void;
}

// root: the character's node (its rotation.y is its facing). side: the hand that throws (a left-handed character's clip
// is turned round, see mirrorClips.ts). chestAside: how far its chest is turned from its facing already
// (radians, to its right: a rider sits aside). others: the gestures of the same body, that make way for it (their turns of the
// torso would add up). Null without the clip or the bones it needs.
export function createShotGesture(scene: Scene, root: TransformNode, bones: Map<string, TransformNode>, clip: AnimationGroup | undefined, side: "l" | "r" = "l", chestAside = 0, { release, after }: Pick<ShotDef, "release" | "after"> = flies(side), others?: Set<ShotGesture>): ShotGesture | null {
  const length = after + FOLLOW_THROUGH;
  const fadeIn = Math.min(FADE_IN, after);
  const armRoot = bones.get(`${ARM_ROOT}_${side}`);
  if (!clip || !armRoot) return null;
  const arm = new Set<TransformNode>([armRoot, ...armRoot.getDescendants(false).filter((node): node is TransformNode => [...bones.values()].includes(node as TransformNode))]);
  const torso = new Set(TORSO.map((name) => bones.get(name)).filter((bone): bone is TransformNode => !!bone));
  const tracks: Track[] = [];
  for (const { animation, target } of clip.targetedAnimations) {
    if (animation.targetProperty !== "rotationQuaternion") continue;
    const bone = target as TransformNode;
    const share = arm.has(bone) ? 1 : torso.has(bone) ? TORSO_SHARE : 0;
    if (share > 0) tracks.push({ bone, animation, share });
  }
  const twist = TWIST.map(([name, share]) => ({ bone: bones.get(name), share })).filter((t): t is { bone: TransformNode; share: number } => !!t.bone);
  const aimBone = bones.get(`${AIM_BONE}_${side}`) ?? null;
  const touched = [...new Set([...tracks.map((t) => t.bone), ...twist.map((t) => t.bone), ...(aimBone ? [aimBone] : [])])];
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
    const time = (performance.now() / 1000 - startedAt) * timeScale;
    if (time < 0 || time >= length) return;
    const weight = Math.min(1, time / fadeIn, (length - time) / FADE_OUT, 1 - ((performance.now() / 1000 - leftAt) * timeScale) / FADE_IN);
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
    const point = aim?.();
    if (!point) return;
    const from = root.getAbsolutePosition();
    const bearing = Math.atan2(point.x - from.x, point.z - from.z);
    const angle = normalizeAngle(bearing - root.rotation.y - chestAside);
    const torsoTurn = Math.max(-MAX_TWIST, Math.min(MAX_TWIST, angle));
    for (const { bone, share } of twist) turn(bone, torsoTurn * share * weight);
    const rest = Math.max(-MAX_AIM, Math.min(MAX_AIM, angle - torsoTurn));
    if (aimBone && rest !== 0) turn(aimBone, rest * weight);
  });

  const gesture: ShotGesture = {
    hand: bones.get(`hand_${side}`) ?? null,
    side,
    length,
    play(next) {
      others?.forEach((other) => other !== gesture && other.leave());
      aim = next;
      startedAt = performance.now() / 1000;
      leftAt = Infinity;
    },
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
