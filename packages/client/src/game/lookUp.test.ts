import assert from "node:assert/strict";
import { test } from "node:test";
import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { loweredForLookUp, lookUp } from "./lookUp";

// A small skeleton facing +z (its bones turned any way, as real ones), under a mirrored root or not.
function character(mirrored: boolean) {
  const scene = new Scene(new NullEngine());
  const root = new TransformNode("root", scene);
  root.scaling.z = mirrored ? -1 : 1;
  const bones = new Map<string, TransformNode>();
  const bone = (name: string, parent: TransformNode, at: [number, number, number], turn: [number, number, number]) => {
    const node = new TransformNode(name, scene);
    node.parent = parent;
    node.position.set(...at);
    node.rotationQuaternion = Quaternion.FromEulerAngles(...turn);
    bones.set(name, node);
    return node;
  };
  const chest = bone("spine_03", root, [0, 1.3, 0], [0.4, 0.9, -0.3]);
  bone("Head", chest, [0, 0.3, 0], [1, 0.2, 0.5]);
  // As on the real models: other bones between the chest and the arms, some moved by the clip, some not.
  const upper = bone("spine_05", bone("spine_04", chest, [0, 0.1, 0], [0.2, -0.1, 0.3]), [0, 0.1, 0], [-0.3, 0.2, 0.1]);
  bone("upperarm_l", bone("clavicle_l", upper, [0.1, 0.2, 0], [0.1, 0.7, 1.2]), [0.1, 0, 0], [0.8, -0.4, 0.2]);
  const foot = bone("foot_r", root, [0.1, 0.1, 0], [0, 0, 0]);
  bone("ball_r", foot, [0, -0.05, mirrored ? -0.15 : 0.15], [0, 0, 0]);
  const group = new AnimationGroup("Idle", scene);
  for (const name of ["spine_03", "clavicle_l", "upperarm_l"]) {
    const track = new Animation(name, "rotationQuaternion", 30, Animation.ANIMATIONTYPE_QUATERNION);
    const value = bones.get(name)!.rotationQuaternion!;
    track.setKeys([{ frame: 0, value: value.clone() }, { frame: 30, value: value.clone() }]);
    group.addTargetedAnimation(track, bones.get(name));
  }
  return { scene, bones, animations: new Map([["Idle", group]]) };
}

for (const mirrored of [false, true]) {
  test(`the face and the chest turn up, the arms do not turn (${mirrored ? "mirrored" : "plain"} root)`, () => {
    const { scene, bones, animations } = character(mirrored);
    const names = ["spine_03", "Head", "upperarm_l"];
    const world = (name: string) => {
      const chain: TransformNode[] = [];
      for (let n: TransformNode | null = bones.get(name)!; n; n = n.parent as TransformNode | null) chain.unshift(n);
      for (const n of chain) n.computeWorldMatrix(true);
      return bones.get(name)!.getWorldMatrix().clone();
    };
    const before = new Map(names.map((name) => [name, world(name)]));
    const source = animations.get("Idle")!;
    lookUp(scene, animations, bones, new Set(["Idle", "absent"]), { chest: 6, head: 14 });
    const made = animations.get("Idle")!;
    assert.notEqual(made, source);
    for (const { animation, target } of made.targetedAnimations) (target as TransformNode).rotationQuaternion = animation.getKeys()[0].value;
    // Where the front goes: what pointed forward now points up by so many degrees.
    for (const [name, degrees] of [["spine_03", 6], ["Head", 20], ["upperarm_l", 0]] as const) {
      const own = Vector3.TransformNormal(new Vector3(0, 0, 1), before.get(name)!.clone().invert());
      const now = Vector3.TransformNormal(own, world(name));
      const pitch = (Math.atan2(now.y, now.z) * 180) / Math.PI;
      assert.ok(Math.abs(pitch - degrees) < 0.01 && Math.abs(now.x) < 1e-4, `${name}: ${pitch}`);
    }
    scene.getEngine().dispose();
  });
}

test("a look lowered for the head that turns up points where it did", () => {
  const [, y, z] = loweredForLookUp([0, 0, 1], { chest: 6, head: 14 });
  assert.ok(Math.abs((Math.atan2(y, z) * 180) / Math.PI + 20) < 1e-9);
});

test("a rider's chest and head turn aside too, in every clip, and its arms go with the chest", () => {
  const { scene, bones, animations } = character(false);
  const world = (name: string) => {
    const chain: TransformNode[] = [];
    for (let n: TransformNode | null = bones.get(name)!; n; n = n.parent as TransformNode | null) chain.unshift(n);
    for (const n of chain) n.computeWorldMatrix(true);
    return bones.get(name)!.getWorldMatrix().clone();
  };
  const names = ["spine_03", "Head", "upperarm_l"];
  const before = new Map(names.map((name) => [name, world(name)]));
  lookUp(scene, animations, bones, new Set(), { chest: 0, head: 0, chestTurn: 10, headTurn: 25, always: true });
  for (const { animation, target } of animations.get("Idle")!.targetedAnimations) (target as TransformNode).rotationQuaternion = animation.getKeys()[0].value;
  for (const [name, degrees] of [["spine_03", 10], ["Head", 35], ["upperarm_l", 10]] as const) {
    const own = Vector3.TransformNormal(new Vector3(0, 0, 1), before.get(name)!.clone().invert());
    const front = Vector3.TransformNormal(own, world(name));
    // To its right.
    assert.ok(Math.abs((Math.atan2(front.x, front.z) * 180) / Math.PI - degrees) < 0.1, `${name}: ${front}`);
  }
});
