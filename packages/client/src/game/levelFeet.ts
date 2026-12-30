import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { IAnimationKey } from "@babylonjs/core/Animations/animationKey";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

// Our full models came out with their feet rolled outwards, the sole off the ground on the inner side (seen in the lobby
// on 2026-12-27), and most with their toes up (seen on 2026-12-30): their legs were brought together to fit our skeleton,
// and the feet went with them. Each foot is turned back, in every clip. By full model (key of CUSTOM_MODELS), degrees
// measured on the soles of the model at rest: [left, right] roll, then [left, right] pitch (how far up the toes are).
// lift: meters the body goes up, as toes brought down about the ankle would go into the ground.
// Models aligned since then (scripts/align-tripo-skeleton.mjs) keep their soles flat: they need nothing here.
export const FOOT_TURNS: Record<string, { roll: readonly [left: number, right: number]; pitch?: readonly [left: number, right: number]; lift?: number }> = {
  Nuee_Gardien: { roll: [18, 18] },
  Ombre_Gardien: { roll: [19, 18], pitch: [4, 4], lift: 0.035 },
  Ombre_Pretre_Lune: { roll: [7, 7] },
  Nuee_Arcaniste: { roll: [12, 12], pitch: [25, 25], lift: 0.03 },
  Ombre_Arcaniste_Chapeau: { roll: [9.5, 10], pitch: [16, 16], lift: 0.02 },
  // The two Blades stand in a sword stance that tips the feet forwards by itself: 6 degrees less than their soles, so that
  // they are flat in it. (Kasa on high heels: the tip of the heel level with the ball of the foot.)
  Aube_Lame: { roll: [20, 22], pitch: [22, 22], lift: 0.03 },
  Ombre_Lame: { roll: [11, 9], pitch: [16, 13], lift: 0.035 },
  // (Flat already, a little low.)
  Aube_Tireur: { roll: [0, 0], lift: 0.03 },
};

// The tracks already made, by source (shared by the characters of a same model).
const made = new WeakMap<Animation, Animation>();

const atRest = (node: TransformNode) => (node.rotationQuaternion ?? Quaternion.FromEulerVector(node.rotation)).clone();

// Rebuilds the clips in place in animations. The character is at rest (no clip has played yet).
export function levelFeet(scene: Scene, animations: Map<string, AnimationGroup>, bones: ReadonlyMap<string, TransformNode>, model: string) {
  const wrong = FOOT_TURNS[model];
  if (!wrong) return;
  const turns = new Map<unknown, Quaternion>();
  ["foot_l", "foot_r"].forEach((name, i) => {
    const foot = bones.get(name);
    if (!foot) return;
    // Its turn in the model. (Not the node above the bones: an imported glTF is mirrored there.)
    let rest = Quaternion.Identity();
    for (let node: TransformNode | null = foot; node && node.name !== "__root__"; node = node.parent as TransformNode | null) rest = atRest(node).multiply(rest);
    // About the way it faces (+z), its left being +x: seen in its own frame.
    const roll = Quaternion.RotationAxis(new Vector3(0, 0, 1), ((i ? -1 : 1) * wrong.roll[i] * Math.PI) / 180);
    // Then the toes down, about its left.
    const pitch = Quaternion.RotationAxis(new Vector3(1, 0, 0), ((wrong.pitch?.[i] ?? 0) * Math.PI) / 180);
    turns.set(foot, Quaternion.Inverse(rest).multiply(pitch).multiply(roll).multiply(rest));
  });
  // The way up, for the hips: in the frame of the bone they hang from.
  const hips = bones.get("pelvis");
  let above = Quaternion.Identity();
  for (let node = hips?.parent as TransformNode | null | undefined; node && node.name !== "__root__"; node = node.parent as TransformNode | null) above = atRest(node).multiply(above);
  const lift = hips && wrong.lift ? new Vector3(0, wrong.lift, 0).applyRotationQuaternion(Quaternion.Inverse(above)) : undefined;
  for (const [name, source] of animations) {
    const next = new AnimationGroup(source.name, scene);
    for (const { animation, target } of source.targetedAnimations) {
      const turn = animation.targetProperty === "rotationQuaternion" ? turns.get(target) : undefined;
      const up = target === hips && animation.targetProperty === "position" ? lift : undefined;
      next.addTargetedAnimation(turn ? turned(animation, turn) : up ? lifted(animation, up) : animation, target);
    }
    source.stop();
    source.dispose();
    animations.set(name, next);
  }
}

function turned(animation: Animation, turn: Quaternion): Animation {
  let copy = made.get(animation);
  if (!copy) {
    copy = new Animation(animation.name, animation.targetProperty, animation.framePerSecond, animation.dataType, animation.loopMode);
    copy.setKeys(
      animation.getKeys().map((key) => {
        const next: IAnimationKey = { ...key, value: (key.value as Quaternion).multiply(turn) };
        if (key.inTangent) next.inTangent = (key.inTangent as Quaternion).multiply(turn);
        if (key.outTangent) next.outTangent = (key.outTangent as Quaternion).multiply(turn);
        return next;
      }),
    );
    made.set(animation, copy);
  }
  return copy;
}

function lifted(animation: Animation, by: Vector3): Animation {
  let copy = made.get(animation);
  if (!copy) {
    copy = new Animation(animation.name, animation.targetProperty, animation.framePerSecond, animation.dataType, animation.loopMode);
    copy.setKeys(animation.getKeys().map((key) => ({ ...key, value: (key.value as Vector3).add(by) })));
    made.set(animation, copy);
  }
  return copy;
}
