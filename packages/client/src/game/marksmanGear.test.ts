import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { mountGuns, mountSling } from "./marksmanGear";

const FRAME = 1 / 60;

// A body turned a quarter, something in each hand; run() moves it and gives what is measured on each image.
function bearer() {
  const engine = new NullEngine();
  engine.getDeltaTime = () => FRAME * 1000;
  const scene = new Scene(engine);
  new FreeCamera("camera", new Vector3(0, 1, -5), scene);
  const body = new TransformNode("body", scene);
  body.rotation.y = Math.PI / 2;
  // (Imported models are mirrored.)
  const model = new TransformNode("__root__", scene);
  model.parent = body;
  model.scaling.z = -1;
  const holder = (side: "l" | "r") => {
    const hand = new TransformNode(`hand_${side}`, scene);
    hand.parent = model;
    hand.position.set(side === "l" ? -0.4 : 0.4, 1, 0);
    hand.rotation.set(0.4, 0.3, -0.7);
    const node = new TransformNode(`holder-${side}`, scene);
    node.parent = hand;
    return node;
  };
  const holders = { l: holder("l"), r: holder("r") };
  const run = <T>(seconds: number, speed: number, measure: () => T): T[] =>
    Array.from({ length: Math.round(seconds / FRAME) }, () => {
      body.position.x += speed * FRAME;
      scene.render();
      return measure();
    });
  return { scene, body, holders, run };
}

// Which way a node's +y goes, in the world.
const wayOf = (node: TransformNode) => Vector3.TransformNormal(Vector3.UpReadOnly, refreshWorld(node)).normalize();

function slinger() {
  const { scene, body, holders, run } = bearer();
  const hand = holders.r.parent as TransformNode;
  const swing = new TransformNode("swing", scene);
  swing.parent = holders.r;
  swing.position.y = 0.12;
  const sling = mountSling(scene, holders.r, body)!;
  // How far from hanging straight down (degrees).
  const off = () => (Math.acos(Math.max(-1, Math.min(1, -wayOf(swing).y))) * 180) / Math.PI;
  // How low its far end is, above her feet (m): without a mesh, the glass is taken as 0.35 m to its middle.
  const end = () => refreshWorld(swing).getTranslation().y + (wayOf(swing).y * 0.35) / 0.85;
  return { sling, off, run, hand, end };
}

describe("the sling of the Mirage", () => {
  it("hangs still while she stands", () => {
    const { sling, off, run } = slinger();
    run(3, 0, off);
    assert.ok(Math.max(...run(0.5, 0, off)) < 3);
    assert.equal(sling.state, "hangs");
  });

  it("hangs still though her breath sways her hand", () => {
    const { off, run, hand } = slinger();
    let time = 0;
    const breathes = () => {
      time += FRAME;
      hand.position.x = 0.4 + 0.025 * Math.sin(time * 5);
      return off();
    };
    run(3, 0, breathes);
    assert.ok(Math.max(...run(2, 0, breathes)) < 2.5);
  });

  it("lies on the ground when she falls, not through it", () => {
    const { sling, run, hand, end } = slinger();
    run(1, 0, () => 0);
    sling.setLit?.(false);
    hand.position.y = 0.1;
    run(0.5, 0, () => 0);
    assert.ok(Math.min(...run(1, 0, end)) > 0);
  });

  it("whirls for as long as she moves, more than two turns a second", () => {
    const { sling, off, run } = slinger();
    run(1, 5.5, off);
    const turning = run(2, 5.5, off);
    assert.equal(sling.state, "whirls");
    const tops = turning.filter((v, i) => i > 0 && i < turning.length - 1 && v > turning[i - 1] && v >= turning[i + 1]).length;
    assert.ok(tops >= 4, `${tops} turns in two seconds`);
  });

  it("swings a little when she stops, less and less, then is still", () => {
    const { sling, off, run } = slinger();
    run(2, 5.5, off);
    run(0.8, 0, off);
    assert.equal(sling.state, "hangs");
    const swinging = Math.max(...run(0.6, 0, off));
    const later = Math.max(...run(0.6, 0, off));
    assert.ok(swinging > 8 && swinging < 80, `swings by ${swinging.toFixed(0)} degrees`);
    assert.ok(later < swinging, `${later.toFixed(0)} after ${swinging.toFixed(0)}`);
    run(1.5, 0, off);
    assert.ok(Math.max(...run(0.5, 0, off)) < 4);
  });

  it("whirls while she throws, even standing", () => {
    const { sling, off, run } = slinger();
    run(1, 0, off);
    sling.throws(0.6);
    run(0.3, 0, off);
    assert.equal(sling.state, "whirls");
    run(2, 0, off);
    assert.equal(sling.state, "hangs");
  });

  it("does not whirl because she is somewhere else at once (Passage)", () => {
    const { sling, off, run } = slinger();
    run(1, 0, off);
    run(FRAME, 12 / FRAME, off);
    run(0.1, 0, off);
    assert.equal(sling.state, "hangs");
  });
});

describe("the guns of the Nightrunner", () => {
  it("point where he shoots, then ahead again", () => {
    const { scene, body, holders, run } = bearer();
    const guns = mountGuns(scene, holders, body);
    const ahead = () => Vector3.TransformNormal(wayOf(holders.r), Matrix.Invert(refreshWorld(body)));
    run(1, 0, () => 0);
    assert.ok(ahead().z > 0.9);
    // To his right, then to his left: the same hand.
    for (const side of [1, -1]) {
      const target = Vector3.TransformCoordinates(new Vector3(9 * side, 1, 0), refreshWorld(body));
      guns.point("r", () => target, 1);
      run(0.5, 0, () => 0);
      assert.ok(ahead().x * side > 0.9, `${side}: ${ahead().x}`);
      run(1.5, 0, () => 0);
      assert.ok(ahead().z > 0.9);
    }
  });
});
