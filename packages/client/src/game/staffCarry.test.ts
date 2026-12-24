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
function character(mirrored: boolean, holding: "r" | "l" = "r") {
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
  const aside = holding === "l" ? -right : right;
  bone(`hand_${holding}`, bone(`lowerarm_${holding}`, bone(`upperarm_${holding}`, chest, [0.2 * aside, 0.2, 0], [0.4, 0.9, -0.3]), [0, 0.35, 0], [0.5, 0.2, 0.1]), [0, 0.35, 0], [0.3, 1, 0.2]);
  for (const [side, x] of [["r", right], ["l", -right]] as const) {
    bone(`thigh_${side}`, root, [0.1 * x, 0.9, 0]);
    bone(`ball_${side}`, bone(`foot_${side}`, root, [0.1 * x, 0.1, 0]), [0, -0.05, 0.15]);
  }
  const animations = new Map<string, AnimationGroup>();
  for (const name of ["Idle", "Run", "Spell_Test"]) {
    const group = new AnimationGroup(name, scene);
    for (const [target, turn] of [[`upperarm_${holding}`, 1.2], ["spine_03", 0.3]] as const) {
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

test("a staff in the left hand is held on that side, and stays there during the spells", () => {
  const { scene, root, bones, animations } = character(false, "l");
  const carry = STAFF_CARRIES.Ombre_Pretre_Lune;
  assert.equal(carry.side, "l");
  carryStaff(scene, animations, bones, root, new Set(["Idle", "Run"]), "Idle", "test left", carry);
  for (const [name, pose] of [["Idle", carry.rest], ["Run", carry.moving], ["Spell_Test", carry.casting!]] as const) {
    for (const { animation, target } of animations.get(name)!.targetedAnimations) (target as TransformNode).rotationQuaternion = (animation.evaluate(0) as Quaternion).clone();
    for (const n of ["spine_03", "upperarm_l", "lowerarm_l", "hand_l"]) bones.get(n)!.computeWorldMatrix(true);
    const hand = bones.get("hand_l")!;
    // To the left of a character facing +z: -x.
    const wanted = new Vector3(-pose.staff[0], pose.staff[1], pose.staff[2]).normalize();
    const staff = Vector3.TransformNormal(Vector3.FromArray(carry.axis), hand.getWorldMatrix()).normalize();
    assert.ok(Vector3.Distance(staff, wanted) < 1e-3, `${name}: the staff points ${staff} instead of ${wanted}`);
    assert.ok(hand.getAbsolutePosition().x < root.position.x - 0.3, `${name}: the hand is on the left`);
  }
});

test("a staff put on the back for the spells leaves their clips alone", () => {
  const { scene, root, bones, animations } = character(false);
  const before = animations.get("Spell_Test");
  carryStaff(scene, animations, bones, root, new Set(["Idle", "Run"]), "Idle", "test stowed", STAFF_CARRIES.Nuee_Arcaniste);
  assert.equal(animations.get("Spell_Test"), before);
});

test("an arm that goes with its shoulder bends the same way, whatever way the character faces when it is made", () => {
  // Where the elbow and the hand are along a run whose chest twists, seen by the character.
  const run = (facing: number) => {
    const { scene, root, bones, animations } = character(false, "l");
    root.rotation.y = facing;
    const chest = bones.get("spine_03")!;
    const other = new TransformNode("upperarm_r", scene);
    other.parent = chest;
    other.position.set(0.2, 0.2, 0);
    bones.set("upperarm_r", other);
    const track = new Animation("twist", "rotationQuaternion", 30, Animation.ANIMATIONTYPE_QUATERNION);
    track.setKeys([0, 0.35, -0.35, 0].map((turn, i) => ({ frame: i * 10, value: Quaternion.FromEulerAngles(0, turn, 0) })));
    const group = new AnimationGroup("Run", scene);
    group.addTargetedAnimation(track, chest);
    animations.set("Run", group);
    carryStaff(scene, animations, bones, root, new Set(["Run"]), "Idle", `test facing ${facing}`, STAFF_CARRIES.Ombre_Pretre_Lune);
    const inverse = root.computeWorldMatrix(true).clone().invert();
    return [0, 5, 10, 15, 20, 25, 30].flatMap((frame) => {
      for (const { animation, target } of animations.get("Run")!.targetedAnimations) (target as TransformNode).rotationQuaternion = (animation.evaluate(frame) as Quaternion).clone();
      for (const n of ["spine_03", "upperarm_l", "lowerarm_l", "hand_l"]) bones.get(n)!.computeWorldMatrix(true);
      return ["lowerarm_l", "hand_l"].map((n) => Vector3.TransformCoordinates(bones.get(n)!.getAbsolutePosition(), inverse));
    });
  };
  const front = run(0);
  for (const facing of [Math.PI / 2, Math.PI, -Math.PI / 2]) run(facing).forEach((at, i) => assert.ok(Vector3.Distance(at, front[i]) < 2e-3, `facing ${facing}, point ${i}: ${at} instead of ${front[i]}`));
});

test("the hand that holds the staff stays closed through the spells, the other one opens as in the clip", () => {
  const { scene, root, bones, animations } = character(false, "l");
  const [closed, open] = [Quaternion.FromEulerAngles(0, 0, 1.3), Quaternion.FromEulerAngles(0, 0, 0.1)];
  const fingers = ["l", "r"].map((side) => {
    const finger = new TransformNode(`index_02_${side}`, scene);
    finger.parent = bones.get(`hand_${side}`) ?? root;
    finger.rotationQuaternion = Quaternion.Identity();
    bones.set(finger.name, finger);
    return finger;
  });
  const clip = (name: string, value: Quaternion) => {
    const group = new AnimationGroup(name, scene);
    for (const finger of fingers) {
      const track = new Animation("finger", "rotationQuaternion", 30, Animation.ANIMATIONTYPE_QUATERNION);
      track.setKeys([0, 30].map((frame) => ({ frame, value: value.clone() })));
      group.addTargetedAnimation(track, finger);
    }
    animations.set(name, group);
  };
  clip("Idle", closed);
  clip("Spell_Test", open);
  clip("Spell_Simple_Idle_Loop", open);
  carryStaff(scene, animations, bones, root, new Set(["Idle"]), "Idle", "test fist", STAFF_CARRIES.Ombre_Pretre_Lune);
  for (const [finger, value] of [[fingers[0], closed], [fingers[1], open]] as const) {
    const tracks = animations.get("Spell_Test")!.targetedAnimations.filter((t) => t.target === finger);
    assert.equal(tracks.length, 1);
    for (const frame of [0, 15, 30]) assert.ok(Math.abs(Quaternion.Dot(tracks[0].animation.evaluate(frame) as Quaternion, value)) > 0.9999);
  }
  // At rest, the free hand is neither clenched nor flat.
  const still = (finger: TransformNode) => (animations.get("Idle")!.targetedAnimations.find((t) => t.target === finger)!.animation.evaluate(0) as Quaternion).toEulerAngles().z;
  assert.ok(Math.abs(still(fingers[0]) - 1.3) < 1e-3);
  assert.ok(still(fingers[1]) > 0.3 && still(fingers[1]) < 1, `${still(fingers[1])}`);
});
