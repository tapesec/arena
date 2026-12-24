import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { Scene } from "@babylonjs/core/scene";

// The clips of a character that rides (decided on 2026-12-24 for the Dawn Priest on its donkey, see mount.ts): at rest
// whatever its gait, the mount does the moving, and in every clip the hips and legs stay as the model sits: only the
// body above them plays.
const SEATED = new Set(["root", "pelvis", "thigh_l", "thigh_r", "calf_l", "calf_r", "foot_l", "foot_r", "ball_l", "ball_r"]);

// Changes the clips of the character in place in animations (relaxed: its idle and gaits, see relaxedAnimations). The
// clips are new: the tracks are shared with the other characters, never changed.
export function rideClips(scene: Scene, animations: Map<string, AnimationGroup>, relaxed: ReadonlySet<string>, idle: string) {
  for (const name of relaxed) if (name !== idle) playedAs(scene, animations, name, idle);
  slumped(scene, animations);
  for (const group of animations.values()) {
    for (const { animation, target } of [...group.targetedAnimations]) if (SEATED.has((target as { name?: string } | null)?.name ?? "")) group.removeTargetedAnimation(animation);
  }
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- key values: numbers, vectors, quaternions, colors
function copy(value: any): any {
  return value && typeof value.clone === "function" ? value.clone() : value;
}
