import assert from "node:assert/strict";
import { test } from "node:test";
import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { STAFF_CARRIES, carryStaff } from "./staffCarry";

const SIZE = 1.2;

// A small skeleton facing +z (mirrored: -z), its bones turned any way, away from the middle of the world.
function character(mirrored: boolean) {
  const scene = new Scene(new NullEngine());
  const root = new TransformNode("root", scene);
  root.position.set(3, 0.5, -2);
  root.scaling.set(SIZE, SIZE, mirrored ? -SIZE : SIZE);
  const bones = new Map<string, TransformNode>();
  const bone = (name: string, parent: TransformNode, at: [number, number, number], turn: [number, number, number] = [0, 0, 0]) => {
    const node = new TransformNode(name, scene);
    node.parent = parent;
    node.position.set(...at);
    node.rotationQuaternion = Quaternion.FromEulerAngles(...turn);
    bones.set(name, node);
    return node;
  };
  const right = mirrored ? -1 : 1;
  const chest = bone("spine_03", root, [0, 1.3, 0]);
  bone("hand_r", bone("lowerarm_r", bone("upperarm_r", chest, [0.2 * right, 0.2, 0], [0.4, 0.9, -0.3]), [0, 0.35, 0], [0.5, 0.2, 0.1]), [0, 0.35, 0], [0.3, 1, 0.2]);
  for (const [side, x] of [["r", right], ["l", -right]] as const) {
    bone(`thigh_${side}`, root, [0.1 * x, 0.9, 0]);
    bone(`ball_${side}`, bone(`foot_${side}`, root, [0.1 * x, 0.1, 0]), [0, -0.05, 0.15]);
  }
  const animations = new Map<string, AnimationGroup>();
  for (const name of ["Idle", "Run"]) {
    const group = new AnimationGroup(name, scene);
    for (const [target, turn] of [["upperarm_r", 1.2], ["spine_03", 0.3]] as const) {
      const track = new Animation(target, "rotationQuaternion", 30, Animation.ANIMATIONTYPE_QUATERNION);
      const value = bones.get(target)!.rotationQuaternion!;
      track.setKeys([{ frame: 0, value: value.clone() }, { frame: 15, value: value.multiply(Quaternion.FromEulerAngles(turn, 0, 0)) }, { frame: 30, value: value.clone() }]);
      group.addTargetedAnimation(track, bones.get(target));
    }
    animations.set(name, group);
  }
  return { scene, root, bones, animations, right };
}

for (const mirrored of [false, true]) {
  test(`the hand and the staff are where the pose says, all along the clip (${mirrored ? "mirrored" : "plain"} root)`, () => {
    const { scene, root, bones, animations } = character(mirrored);
    const carry = STAFF_CARRIES.Ombre_Arcaniste_Chapeau;
    const rest = [...bones.values()].map((bone) => bone.rotationQuaternion!.clone());
    carryStaff(scene, animations, bones, root, new Set(["Idle", "Run", "absent"]), "Idle", `test ${mirrored}`, carry);
    assert.ok([...bones.values()].every((bone, i) => bone.rotationQuaternion!.equalsWithEpsilon(rest[i], 1e-9)), "the character is left at rest");
    const front = mirrored ? -1 : 1;
    // To the right of a character facing +z, +x; facing -z, -x.
    for (const [name, frame, pose] of [["Idle", 0, carry.rest], ["Idle", 15, carry.rest], ["Run", 15, carry.moving]] as const) {
      for (const { animation, target } of animations.get(name)!.targetedAnimations) (target as TransformNode).rotationQuaternion = (animation.evaluate(frame) as Quaternion).clone();
      const hand = bones.get("hand_r")!;
      for (const n of ["spine_03", "upperarm_r", "lowerarm_r", "hand_r"]) bones.get(n)!.computeWorldMatrix(true);
      const staff = Vector3.TransformNormal(Vector3.FromArray(carry.axis), hand.getWorldMatrix()).normalize();
      const wanted = new Vector3(pose.staff[0] * front, pose.staff[1], pose.staff[2] * front).normalize();
      assert.ok(Vector3.Distance(staff, wanted) < 1e-3, `${name} ${frame}: the staff points ${staff} instead of ${wanted}`);
      // Within the arm's reach (0.7 m here), the wrist is there; else as near as it goes.
      const at = root.position.add(new Vector3(pose.hand[0] * front, pose.hand[1], pose.hand[2] * front).scale(SIZE));
      const shoulder = bones.get("upperarm_r")!.getAbsolutePosition();
      const short = Math.max(0, Vector3.Distance(at, shoulder) - 0.7 * 0.98 * SIZE);
      assert.ok(Math.abs(Vector3.Distance(hand.getAbsolutePosition(), at) - short) < 1e-3, `${name} ${frame}: the hand is ${hand.getAbsolutePosition()} instead of ${at}`);
    }
  });
}
