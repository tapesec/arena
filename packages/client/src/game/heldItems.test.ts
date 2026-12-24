import assert from "node:assert/strict";
import { test } from "node:test";
import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Quaternion } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { holdItems } from "./heldItems";

const turn = (x: number) => Quaternion.FromEulerAngles(x, 0, 0);

function setup() {
  const scene = new Scene(new NullEngine());
  const bones = ["hand_l", "hand_r", "index_01_l", "index_01_r"].map((name) => new TransformNode(name, scene));
  const animations = new Map<string, AnimationGroup>();
  const clip = (name: string, x: number) => {
    const group = new AnimationGroup(name, scene);
    for (const bone of bones) {
      const animation = new Animation(bone.name, "rotationQuaternion", 30, Animation.ANIMATIONTYPE_QUATERNION);
      animation.setKeys([{ frame: 0, value: turn(x) }, { frame: 30, value: turn(x) }]);
      group.addTargetedAnimation(animation, bone);
    }
    animations.set(name, group);
  };
  clip("Idle", 1);
  for (const name of ["OverhandThrow", "Sword_UpperCut", "Guitar"]) clip(name, 0.2);
  const angle = (name: string, bone: string) => {
    const tracks = animations.get(name)!.targetedAnimations.filter((t) => (t.target as TransformNode).name === bone);
    assert.equal(tracks.length, 1);
    return +(tracks[0].animation.evaluate(15) as Quaternion).toEulerAngles().x.toFixed(3);
  };
  return { scene, animations, angle };
}

test("the hand that holds a weapon stays closed as at rest, the other one keeps its clip", () => {
  const { scene, animations, angle } = setup();
  holdItems(scene, animations, "Idle", new Set(["r"]), "l", new Set(["Guitar"]));
  assert.equal(angle("OverhandThrow", "index_01_r"), 1);
  assert.equal(angle("OverhandThrow", "index_01_l"), 0.2);
  assert.equal(angle("OverhandThrow", "hand_r"), 0.2);
  // Its weapons hidden, it plays with both hands.
  assert.equal(angle("Guitar", "index_01_r"), 0.2);
});

test("the wrist of the shield keeps its bend at rest, only in the clips that push it through", () => {
  const { scene, animations, angle } = setup();
  holdItems(scene, animations, "Idle", new Set(["r"]), "l", new Set());
  assert.equal(angle("Sword_UpperCut", "hand_l"), 1);
  assert.equal(angle("OverhandThrow", "hand_l"), 0.2);
});
