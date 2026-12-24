import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { Quaternion } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

// The hands of a character that holds something, in every clip (decided on 2026-12-24): the clips are made for empty
// hands, and many of them open the fingers, or bend the wrist through the shield strapped to the arm.

const FINGER = /^(thumb|index|middle|ring|pinky)_/;
// The clips that bend the wrist of the shield so far that the forearm comes out at its front: there it keeps the bend
// it has at rest.
const BENT = new Set(["Spell_Simple_Shoot", "Mixamo_Waving", "Sword_UpperCut", "Mixamo_Taunt_Chest_Thump", "Mixamo_Sword_Shield_Attack", "Roll"]);

export type Side = "l" | "r";

// fists: the hands closed on a weapon that stays in them. shield: the arm that carries one. free: the clips where the
// hands are empty (its weapons hidden). Changes the clips in place in animations (their other tracks are shared).
export function holdItems(scene: Scene, animations: Map<string, AnimationGroup>, idle: string, fists: ReadonlySet<Side>, shield: Side | null, free: ReadonlySet<string>) {
  const resting = animations.get(idle);
  if (!resting || (!fists.size && !shield)) return;
  const still = new Map<TransformNode, Quaternion>();
  for (const { animation, target } of resting.targetedAnimations) {
    const bone = target as TransformNode;
    if (animation.targetProperty === "rotationQuaternion") still.set(bone, (animation.evaluate(resting.from) as Quaternion).clone());
  }
  const closed = [...still.keys()].filter((bone) => FINGER.test(bone.name) && fists.has(bone.name.slice(-1) as Side));
  const wrist = [...still.keys()].filter((bone) => bone.name === `hand_${shield}`);
  for (const [name, source] of [...animations]) {
    if (name === idle || free.has(name) || source.to <= source.from) continue;
    const held = new Set([...closed, ...(BENT.has(name) ? wrist : [])]);
    if (!held.size) continue;
    const next = new AnimationGroup(source.name, scene);
    for (const { animation, target } of source.targetedAnimations) if (animation.targetProperty !== "rotationQuaternion" || !held.has(target as TransformNode)) next.addTargetedAnimation(animation, target);
    const like = source.targetedAnimations[0].animation;
    for (const bone of held) {
      const track = new Animation(`${bone.name}-held`, "rotationQuaternion", like.framePerSecond, Animation.ANIMATIONTYPE_QUATERNION, like.loopMode);
      track.setKeys([source.from, source.to].map((frame) => ({ frame, value: still.get(bone)!.clone() })));
      next.addTargetedAnimation(track, bone);
    }
    source.stop();
    source.dispose();
    animations.set(name, next);
  }
}
