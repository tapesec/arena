import type { Animation } from "@babylonjs/core/Animations/animation";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { AUTO_SHOT_RELEASE, normalizeAngle } from "@arena/shared";

// Ranged basic attack of the casters (decided on 2026-12-20): the free hand (the left one, the staff is in the right)
// throws a bolt with the gesture of Spell_Simple_Shoot, over whatever the body plays (the run goes on). A target off to
// the side or behind turns the torso towards it, up to a quarter turn, and the arm aims the rest; then the run resumes.
// Laid over the animation after it is computed, like armSpread.ts.

export const SHOT_CLIP = "Spell_Simple_Shoot";
// Moment of the clip (s) when the hand goes forward: played at AUTO_SHOT_RELEASE into the gesture, when the bolt leaves.
const CLIP_RELEASE = 0.3;
// Length of the gesture (s), and of its fades in and out.
export const SHOT_LENGTH = AUTO_SHOT_RELEASE + 0.35;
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

// World matrix of a bone as posed now: the skeleton's nodes are only brought up to date when asked, from the top of
// their chain (a node alone would use its parents' old matrices, the pose they had when loaded).
export function refreshChain(node: TransformNode) {
  const chain: TransformNode[] = [];
  for (let at: TransformNode | null = node; at; at = at.parent as TransformNode | null) chain.push(at);
  for (let i = chain.length - 1; i >= 0; i--) chain[i].computeWorldMatrix(true);
}

// Where a bone is now, in the world.
export function liveBonePosition(bone: TransformNode): Vector3 {
  refreshChain(bone);
  return bone.getAbsolutePosition().clone();
}

export interface ShotGesture {
  // Starts the gesture; aim gives, each frame, the point aimed at (world), or null when the target is gone.
  play(aim: () => Vector3 | null): void;
  // The hand that throws: where the bolt leaves from.
  readonly hand: TransformNode | null;
  dispose(): void;
}

// root: the character's node (its rotation.y is its facing). side: the hand that throws (a left-handed character's clip
// is turned round, see mirrorClips.ts). chestAside: how far its chest is turned from its facing already
// (radians, to its right: a rider sits aside). Null without the clip or the bones it needs.
export function createShotGesture(scene: Scene, root: TransformNode, bones: Map<string, TransformNode>, clip: AnimationGroup | undefined, side: "l" | "r" = "l", chestAside = 0): ShotGesture | null {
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
      refreshChain(parent);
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
  const after = scene.onAfterAnimationsObservable.add(() => {
    const time = (performance.now() / 1000 - startedAt) * timeScale;
    if (time < 0 || time >= SHOT_LENGTH) return;
    const weight = Math.min(1, time / FADE_IN, (SHOT_LENGTH - time) / FADE_OUT);
    for (const bone of touched) base.get(bone)!.copyFrom(bone.rotationQuaternion!);
    written = true;

    // The clip's pose, its release on the bolt's.
    const frame = Math.min(lastFrame, Math.max(firstFrame, firstFrame + (time - AUTO_SHOT_RELEASE + CLIP_RELEASE) * fps));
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

  return {
    hand: bones.get(`hand_${side}`) ?? null,
    play(next) {
      aim = next;
      startedAt = performance.now() / 1000;
    },
    dispose() {
      scene.onBeforeAnimationsObservable.remove(before);
      scene.onAfterAnimationsObservable.remove(after);
      if (written) for (const bone of touched) bone.rotationQuaternion!.copyFrom(base.get(bone)!);
    },
  };
}
