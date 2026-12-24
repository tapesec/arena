import assert from "node:assert/strict";
import { test } from "node:test";
import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { mirrorClips } from "./mirrorClips";

// A symmetrical skeleton: the bones of each side placed across from the other's, but turned their own way.
function character() {
  const scene = new Scene(new NullEngine());
  const bones = new Map<string, TransformNode>();
  // Where each bone is and how it is turned, in the character's space; its place under its parent follows.
  const add = (name: string, parent: string | null, at: Vector3, turn: Quaternion) => {
    const node = new TransformNode(name, scene);
    node.parent = parent ? bones.get(parent)! : null;
    node.computeWorldMatrix(true);
    const under = node.parent as TransformNode | null;
    under?.computeWorldMatrix(true);
    node.position = under ? Vector3.TransformCoordinates(at, under.getWorldMatrix().clone().invert()) : at.clone();
    node.rotationQuaternion = under ? Quaternion.Inverse(under.absoluteRotationQuaternion).multiply(turn) : turn;
    node.computeWorldMatrix(true);
    bones.set(name, node);
  };
  const turn = (x: number, y: number, z: number) => Quaternion.FromEulerAngles(x, y, z);
  add("pelvis", null, new Vector3(0, 1, 0), turn(0.2, 0, 0));
  add("spine_03", "pelvis", new Vector3(0, 1.4, 0.05), turn(-0.1, 0, 0));
  for (const [side, x] of [["l", -1], ["r", 1]] as const) {
    add(`thigh_${side}`, "pelvis", new Vector3(0.1 * x, 0.9, 0), turn(0.3, 0.2 * x, 1));
    add(`upperarm_${side}`, "spine_03", new Vector3(0.2 * x, 1.45, 0), turn(0.4, x, side === "l" ? 0.6 : 2));
    add(`hand_${side}`, `upperarm_${side}`, new Vector3(0.6 * x, 1.2, 0.1), turn(1, 0.3, side === "l" ? 0.1 : -1));
  }
  return { scene, bones };
}

test("the gesture of a hand becomes the other's, seen in a mirror", () => {
  const { scene, bones } = character();
  const group = new AnimationGroup("Spell_Throw", scene);
  const track = (name: string, by: Quaternion) => {
    const from = bones.get(name)!.rotationQuaternion!.clone();
    const animation = new Animation(name, "rotationQuaternion", 30, Animation.ANIMATIONTYPE_QUATERNION);
    animation.setKeys([{ frame: 0, value: from }, { frame: 30, value: from.multiply(by) }]);
    group.addTargetedAnimation(animation, bones.get(name));
  };
  track("upperarm_l", Quaternion.FromEulerAngles(0.7, 0.4, -0.2));
  track("spine_03", Quaternion.FromEulerAngles(0.1, 0.5, 0.2));
  const moves = new Animation("pelvis", "position", 30, Animation.ANIMATIONTYPE_VECTOR3);
  moves.setKeys([{ frame: 0, value: new Vector3(0, 1, 0) }, { frame: 30, value: new Vector3(0.2, 0.9, 0.3) }]);
  group.addTargetedAnimation(moves, bones.get("pelvis"));
  const rest = [...bones.values()].map((bone) => bone.rotationQuaternion!.clone());

  const places = (clip: AnimationGroup, frame: number) => {
    [...bones.values()].forEach((bone, i) => (bone.rotationQuaternion = rest[i].clone()));
    bones.get("pelvis")!.position.set(0, 1, 0);
    for (const { animation, target } of clip.targetedAnimations) (target as Record<string, unknown>)[animation.targetProperty] = (animation.evaluate(frame) as Vector3).clone();
    for (const bone of bones.values()) bone.computeWorldMatrix(true);
    return Object.fromEntries([...bones].map(([name, bone]) => [name, bone.getAbsolutePosition().clone()]));
  };
  const before = [0, 15, 30].map((frame) => places(group, frame));
  places(group, 0);
  const animations = new Map([["Spell_Throw", group]]);
  mirrorClips(scene, animations, bones, "test");
  assert.notEqual(animations.get("Spell_Throw"), group);
  [0, 15, 30].forEach((frame, i) => {
    const now = places(animations.get("Spell_Throw")!, frame);
    for (const [one, other] of [["hand_l", "hand_r"], ["hand_r", "hand_l"], ["thigh_l", "thigh_r"], ["spine_03", "spine_03"], ["pelvis", "pelvis"]]) {
      const wanted = before[i][other].clone();
      wanted.x *= -1;
      assert.ok(Vector3.Distance(now[one], wanted) < 2e-3, `${one} at ${frame}: ${now[one]} instead of ${wanted}`);
    }
  });
});
