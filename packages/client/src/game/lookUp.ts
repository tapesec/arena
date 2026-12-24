import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { IAnimationKey } from "@babylonjs/core/Animations/animationKey";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

// The camera looks down on the characters: their faces hid under their hair and hats. As Riot's animators do for
// League of Legends (« angle everything slightly upwards like champion heads »), the chest and the head turn up a
// little, at rest and on the move (decided on 2026-12-23). The arms keep the angles of the clip (they turn back by as
// much as the chest): what the hands hold stays as it was set.
// Written once in the clips when the character is created: nothing to compute while playing.
export interface LookUp {
  // Degrees, each on top of what carries it: the head ends up turned by both.
  chest: number;
  head: number;
  // To its right, each on top of what carries it: a rider whose hips are turned aside looks back to where it goes. The
  // arms go with the chest.
  chestTurn?: number;
  headTurn?: number;
  // The share of the head's angles that its neck takes (none unless told): a beard hangs from it.
  neckShare?: number;
  // In every clip, not only at rest and on the move.
  always?: boolean;
}

export const LOOK_UP: LookUp = { chest: 6, head: 14 };

// By full model (key of CUSTOM_MODELS), for those that need another angle.
export const LOOK_UPS: Record<string, LookUp> = {
  // Seated across its donkey (see turn in mount.ts), an old face low over its beard.
  Nuee_Pretre: { chest: 6, head: 24, chestTurn: 20, headTurn: 16, neckShare: 0.55, always: true },
  // A tower in one piece, without a face: only its arms would move.
  Gardien_Aube: { chest: 0, head: 0 },
  Gardien_Aube_Pieces: { chest: 0, head: 0 },
};

// A direction of the head (in the model's own space at rest, facing +z), lowered by as much as the head will turn up: it
// then points where it was meant to (the beams out of the eyes).
export function loweredForLookUp([x, y, z]: readonly [number, number, number], { chest, head }: LookUp = LOOK_UP): [number, number, number] {
  const angle = ((chest + head) * Math.PI) / 180;
  return [x, y * Math.cos(angle) - z * Math.sin(angle), y * Math.sin(angle) + z * Math.cos(angle)];
}

const CHEST = "spine_03";
const NECK = "neck_01";
const HEAD = "Head";
const ARMS = ["upperarm_l", "upperarm_r"];

// The tracks already turned, by source (shared by the characters of a same model), then by turn.
const made = new WeakMap<Animation, Map<string, Animation>>();

// Rebuilds the relaxed clips in place in animations, the character at rest (no clip has played yet). Without the bones
// (or an angle), the clips stay as they are.
export function lookUp(
  scene: Scene,
  animations: Map<string, AnimationGroup>,
  bones: ReadonlyMap<string, TransformNode>,
  relaxed: ReadonlySet<string>,
  { chest, head, chestTurn = 0, headTurn = 0, neckShare = 0, always = false }: LookUp = LOOK_UP,
) {
  // The way it faces: both feet together (each one points a little outwards).
  const forward = new Vector3();
  for (const side of ["r", "l"]) {
    const [foot, toes] = [bones.get(`foot_${side}`), bones.get(`ball_${side}`)];
    if (foot && toes) forward.addInPlace(worldOf(toes).getTranslation().subtract(worldOf(foot).getTranslation()));
  }
  forward.y = 0;
  if (forward.lengthSquared() < 1e-8) return;
  // About this axis, the front goes up.
  const axis = Vector3.Cross(forward.normalize(), Vector3.UpReadOnly);

  // What turns each bone, in its own frame.
  const turns = new Map<TransformNode, Quaternion>();
  // The arms, each with the bones between the chest and it.
  const arms = new Map<TransformNode, TransformNode[]>();
  const chestBone = bones.get(CHEST);
  const headBone = bones.get(HEAD);
  // Turned aside about the vertical, then up about its own axis.
  const turnOf = (bone: TransformNode, aside: number, up: number) => turnAbout(Vector3.UpReadOnly, bone, aside).multiply(turnAbout(axis, bone, up));
  if (chestBone && (chest || chestTurn)) {
    turns.set(chestBone, turnOf(chestBone, chestTurn, chest));
    for (const name of ARMS) {
      const arm = bones.get(name);
      const between: TransformNode[] = [];
      let node = arm?.parent as TransformNode | null | undefined;
      for (; node && node !== chestBone; node = node.parent as TransformNode | null) between.unshift(node);
      if (arm && node) arms.set(arm, between);
    }
  }
  const neckBone = neckShare ? bones.get(NECK) : undefined;
  const own = neckBone ? 1 - neckShare : 1;
  if (neckBone) turns.set(neckBone, turnOf(neckBone, headTurn * neckShare, head * neckShare));
  if (headBone && (head || headTurn)) turns.set(headBone, turnOf(headBone, headTurn * own, head * own));
  if (!turns.size) return;
  const back = chestBone && chest && turns.has(chestBone) ? Quaternion.Inverse(turnAbout(axis, chestBone, chest)) : null;

  for (const name of always ? [...animations.keys()] : relaxed) {
    const source = animations.get(name);
    if (!source) continue;
    const next = new AnimationGroup(source.name, scene);
    const tracks = new Map<TransformNode, Animation>();
    for (const { animation, target } of source.targetedAnimations) if (animation.targetProperty === "rotationQuaternion") tracks.set(target as TransformNode, animation);
    for (const { animation, target } of source.targetedAnimations) {
      const bone = target as TransformNode;
      if (animation.targetProperty !== "rotationQuaternion" || !(turns.has(bone) || arms.has(bone))) next.addTargetedAnimation(animation, target);
    }
    // (A bone the clip does not move: held at rest, turned.)
    const trackOf = (bone: TransformNode) => tracks.get(bone) ?? still(bone, source);
    for (const [bone, turn] of turns) next.addTargetedAnimation(turned(trackOf(bone), turn), bone);
    if (back) {
      for (const [arm, between] of arms) next.addTargetedAnimation(kept(trackOf(arm), back, between.map((bone) => tracks.get(bone) ?? atRest(bone))), arm);
    }
    source.stop();
    source.dispose();
    animations.set(name, next);
  }
}

function worldOf(node: TransformNode): Matrix {
  const chain: TransformNode[] = [];
  for (let n: TransformNode | null = node; n; n = n.parent as TransformNode | null) chain.unshift(n);
  for (const n of chain) n.computeWorldMatrix(true);
  return node.getWorldMatrix();
}

// The turn about an axis of the world, in the bone's own frame at rest. A mirrored frame (imported glTF: root scaled by
// -1) reverses the way round.
function turnAbout(axis: Vector3, bone: TransformNode, degrees: number): Quaternion {
  const world = worldOf(bone);
  const own = Vector3.TransformNormal(axis, Matrix.Invert(world)).normalize();
  return Quaternion.RotationAxis(own, ((world.determinant() < 0 ? -1 : 1) * degrees * Math.PI) / 180);
}

const atRest = (bone: TransformNode) => bone.rotationQuaternion ?? Quaternion.FromEulerVector(bone.rotation);

function still(bone: TransformNode, clip: AnimationGroup): Animation {
  const track = new Animation(`${bone.name}-look`, "rotationQuaternion", 30, Animation.ANIMATIONTYPE_QUATERNION, Animation.ANIMATIONLOOPMODE_CYCLE);
  track.setKeys([clip.from, clip.to].map((frame) => ({ frame, value: atRest(bone).clone() })));
  return track;
}

// A copy of the track with other keys, made once for a same turn.
function copied(animation: Animation, turn: Quaternion, keys: () => IAnimationKey[]): Animation {
  const id = turn.asArray().map((v) => v.toFixed(5)).join();
  let known = made.get(animation);
  if (!known) made.set(animation, (known = new Map()));
  let copy = known.get(id);
  if (!copy) {
    copy = new Animation(animation.name, animation.targetProperty, animation.framePerSecond, animation.dataType, animation.loopMode);
    copy.setKeys(keys());
    known.set(id, copy);
  }
  return copy;
}

// The track with a turn after each of its rotations. The tangents turn as the values do (a product of quaternions is
// linear).
function turned(animation: Animation, turn: Quaternion): Animation {
  return copied(animation, turn, () =>
    animation.getKeys().map((key) => {
      const next: IAnimationKey = { ...key, value: (key.value as Quaternion).multiply(turn) };
      if (key.inTangent) next.inTangent = (key.inTangent as Quaternion).multiply(turn);
      if (key.outTangent) next.outTangent = (key.outTangent as Quaternion).multiply(turn);
      return next;
    }),
  );
}

// The track of an arm turned back by as much as the chest turned, through the bones between them as they are at that
// moment (their tracks, or their rotation when the clip does not move them): sampled at every moment one of them changes.
function kept(animation: Animation, back: Quaternion, between: (Animation | Quaternion)[]): Animation {
  return copied(animation, back, () => {
    const frames = new Set(animation.getKeys().map((key) => key.frame));
    for (const part of between) if (part instanceof Animation) for (const key of part.getKeys()) frames.add(key.frame);
    return [...frames].sort((a, b) => a - b).map((frame) => {
      const down = Quaternion.Identity();
      for (const part of between) down.multiplyInPlace(part instanceof Animation ? (part.evaluate(frame) as Quaternion) : part);
      return { frame, value: Quaternion.Inverse(down).multiply(back).multiply(down).multiply(animation.evaluate(frame) as Quaternion) };
    });
  });
}
