import assert from "node:assert/strict";
import { test } from "node:test";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { HAIR_SWAYS, mountHairSway } from "./hairSway";

// A head with hair hanging to its side. fps: images per second.
function bearer(fps: number, flutter = HAIR_SWAYS.Ombre_Lame.flutter) {
  const engine = new NullEngine();
  let delta = 1000 / fps;
  engine.getDeltaTime = () => delta;
  const scene = new Scene(engine);
  new FreeCamera("camera", new Vector3(0, 1, -5), scene);
  const body = new TransformNode("body", scene);
  const nodes = new Map<string, TransformNode>();
  const add = (name: string, parent: TransformNode, x: number, y: number) => {
    const node = new TransformNode(name, scene);
    node.parent = parent;
    node.position.set(x, y, 0);
    nodes.set(name, node);
    return node;
  };
  let bone = add("hair_1", add("Head", body, 0, 1.6), -0.2, 0.2);
  for (const name of ["hair_2", "hair_3", "hair_4", "hair_end"]) bone = add(name, bone, -0.05, -0.15);
  const tip = () => nodes.get("hair_end")!.computeWorldMatrix(true).getTranslation().subtract(body.position);
  const rest = tip();
  mountHairSway(scene, { ...HAIR_SWAYS.Ombre_Lame, breeze: 0, flutter }, nodes, body);
  // Seconds at this speed, forward.
  const run = (seconds: number, speed: number) => {
    for (let i = 0; i < seconds * fps; i++) {
      body.position.z += speed / fps;
      scene.render();
      const lengths = ["hair_2", "hair_3", "hair_4", "hair_end"].map((n) => Vector3.Distance(nodes.get(n)!.getAbsolutePosition(), (nodes.get(n)!.parent as TransformNode).getAbsolutePosition()));
      assert.ok(lengths.every((l) => Math.abs(l - Math.hypot(0.05, 0.15)) < 0.02), String(lengths));
    }
  };
  const frame = (ms: number, speed: number) => {
    delta = ms;
    body.position.z += (speed * ms) / 1000;
    scene.render();
  };
  return { body, tip, rest, run, frame };
}

for (const fps of [30, 60, 144]) {
  test(`the ponytail streams behind a run and comes back (${fps} images a second)`, () => {
    const { tip, rest, run } = bearer(fps);
    run(1, 0);
    assert.ok(Vector3.Distance(tip(), rest) < 0.02, `at rest ${tip()} ${rest}`);
    run(1.5, 5.5);
    assert.ok(tip().z < -0.3, `running ${tip()}`);
    run(4.5, 0);
    assert.ok(Vector3.Distance(tip(), rest) < 0.03, `stopped ${tip()} ${rest}`);
  });
}

test("a teleport does not throw it", () => {
  const { body, tip, rest, run } = bearer(60);
  run(1, 0);
  body.position.z += 30;
  run(1 / 60, 0);
  assert.ok(Vector3.Distance(tip(), rest) < 0.02, `${tip()} ${rest}`);
});

test("it does not shake in a steady run, whatever the timing of the images", () => {
  for (const timings of [[16.6, 16.7, 16.7], [11.1], [6.9, 7], [4.1, 4.2], [15.7, 17.7, 16.2]]) {
    const { tip, frame } = bearer(60, 0);
    for (let i = 0; i < 400; i++) frame(timings[i % timings.length], 5.5);
    let last = tip();
    for (let i = 0; i < 60; i++) {
      frame(timings[i % timings.length], 5.5);
      const moved = Vector3.Distance(tip(), last);
      assert.ok(moved < 0.012, `${timings}: ${moved}`);
      last = tip();
    }
  }
});
