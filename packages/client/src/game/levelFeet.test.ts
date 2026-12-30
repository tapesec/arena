import assert from "node:assert/strict";
import { test } from "node:test";
import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { FOOT_TURNS, levelFeet } from "./levelFeet";

const rad = (degrees: number) => (degrees * Math.PI) / 180;

// Feet whose soles came out rolled outwards and toes up, by the angles of the table: flat again once levelled. This
// covers the way they are turned, not the angles themselves, which are measured on the models.
for (const [model, { roll, pitch = [0, 0], lift = 0 }] of Object.entries(FOOT_TURNS)) {
  test(`the soles of ${model} are flat on the ground`, () => {
    const scene = new Scene(new NullEngine());
    const root = new TransformNode("__root__", scene);
    root.scaling.z = -1;
    const bones = new Map<string, TransformNode>();
    const group = new AnimationGroup("Idle", scene);
    ["foot_l", "foot_r"].forEach((name, i) => {
      const leg = new TransformNode(`leg${i}`, scene);
      leg.parent = root;
      leg.rotationQuaternion = Quaternion.FromEulerAngles(0.4, -0.8, 1.1);
      const foot = new TransformNode(name, scene);
      foot.parent = leg;
      foot.rotationQuaternion = Quaternion.FromEulerAngles(-0.2, 0.5, 0.3);
      bones.set(name, foot);
      const track = new Animation(name, "rotationQuaternion", 30, Animation.ANIMATIONTYPE_QUATERNION);
      track.setKeys([0, 30].map((frame) => ({ frame, value: foot.rotationQuaternion!.clone() })));
      group.addTargetedAnimation(track, foot);
    });
    // The hips, under a bone turned as ours (z up).
    const above = new TransformNode("root", scene);
    above.parent = root;
    above.rotationQuaternion = Quaternion.FromEulerAngles(-Math.PI / 2, 0.3, 0);
    const hips = new TransformNode("pelvis", scene);
    hips.parent = above;
    bones.set("pelvis", hips);
    const moves = new Animation("pelvis", "position", 30, Animation.ANIMATIONTYPE_VECTOR3);
    moves.setKeys([0, 30].map((frame) => ({ frame, value: new Vector3(0.1, 0.2, 0.9) })));
    group.addTargetedAnimation(moves, hips);
    const animations = new Map([["Idle", group]]);
    levelFeet(scene, animations, bones, model);
    const tracks = animations.get("Idle")!.targetedAnimations;
    const raised = (tracks[2].animation.getKeys()[0].value as Vector3).subtract(new Vector3(0.1, 0.2, 0.9)).applyRotationQuaternion(above.rotationQuaternion);
    assert.ok(Vector3.Distance(raised, new Vector3(0, lift, 0)) < 1e-6, `hips: ${raised}`);
    tracks.slice(0, 2).forEach(({ animation, target }, i) => {
      const side = i ? -1 : 1;
      const leg = ((target as TransformNode).parent as TransformNode).rotationQuaternion!;
      const rest = leg.multiply((target as TransformNode).rotationQuaternion!);
      const now = leg.multiply(animation.getKeys()[0].value as Quaternion);
      // What faces down under the foot, before: tipped the way the model came out.
      const tipped = Quaternion.RotationAxis(new Vector3(0, 0, 1), rad(-side * roll[i])).multiply(Quaternion.RotationAxis(new Vector3(1, 0, 0), rad(-pitch[i])));
      const down = Vector3.Down().applyRotationQuaternion(tipped);
      const after = down.applyRotationQuaternion(now.multiply(Quaternion.Inverse(rest)));
      assert.ok(after.y < -0.9999, `foot ${i}: ${after}`);
    });
  });
}
