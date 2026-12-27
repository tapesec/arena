import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { IAnimationKey } from "@babylonjs/core/Animations/animationKey";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

// Our full models came out with their feet rolled outwards, the sole off the ground on the inner side (seen in the lobby
// on 2026-12-27): their legs were brought together to fit our skeleton, and the feet went with them. Each foot is
// rolled back, in every clip. Degrees, [left, right], by full model (key of CUSTOM_MODELS): the lean of the sole in the
// model at rest, measured on its faces that look down.
export const FOOT_ROLLS: Record<string, readonly [left: number, right: number]> = {
  Nuee_Gardien: [18, 18],
  Ombre_Gardien: [19, 18],
  Ombre_Pretre_Lune: [7, 7],
  Nuee_Arcaniste: [12, 11],
  Ombre_Arcaniste_Chapeau: [9.5, 10],
  Aube_Lame: [20, 22],
  Ombre_Lame: [11, 9],
};

// The tracks already made, by source (shared by the characters of a same model).
const made = new WeakMap<Animation, Animation>();

const atRest = (node: TransformNode) => (node.rotationQuaternion ?? Quaternion.FromEulerVector(node.rotation)).clone();

// Rebuilds the clips in place in animations. The character is at rest (no clip has played yet).
export function levelFeet(scene: Scene, animations: Map<string, AnimationGroup>, bones: ReadonlyMap<string, TransformNode>, model: string) {
  const rolls = FOOT_ROLLS[model];
  if (!rolls) return;
  const turns = new Map<unknown, Quaternion>();
  ["foot_l", "foot_r"].forEach((name, i) => {
    const foot = bones.get(name);
    if (!foot) return;
    // Its turn in the model. (Not the node above the bones: an imported glTF is mirrored there.)
    let rest = Quaternion.Identity();
    for (let node: TransformNode | null = foot; node && node.name !== "__root__"; node = node.parent as TransformNode | null) rest = atRest(node).multiply(rest);
    // About the way it faces (+z), its left being +x: seen in its own frame.
    const roll = Quaternion.RotationAxis(new Vector3(0, 0, 1), ((i ? -1 : 1) * rolls[i] * Math.PI) / 180);
    turns.set(foot, Quaternion.Inverse(rest).multiply(roll).multiply(rest));
  });
  for (const [name, source] of animations) {
    const next = new AnimationGroup(source.name, scene);
    for (const { animation, target } of source.targetedAnimations) {
      const turn = animation.targetProperty === "rotationQuaternion" ? turns.get(target) : undefined;
      next.addTargetedAnimation(turn ? rolled(animation, turn) : animation, target);
    }
    source.stop();
    source.dispose();
    animations.set(name, next);
  }
}

function rolled(animation: Animation, turn: Quaternion): Animation {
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
