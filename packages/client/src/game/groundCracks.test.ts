import assert from "node:assert/strict";
import { test } from "node:test";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Scene } from "@babylonjs/core/scene";
import { GroundCracks } from "./groundCracks";
import { SawTrail } from "./sawTrail";

test("the wake of the thrown umbrella is as long on a slow machine as on a fast one", () => {
  const scene = new Scene(new NullEngine());
  const lengths = [144, 60, 20].map((rate) => {
    const trail = new SawTrail(scene, 1.7);
    for (let t = 0; t < 0.6; t += 1 / rate) trail.move(new Vector3(0, 1, t * 18));
    const { length } = trail;
    trail.dispose();
    return length;
  });
  assert.ok(Math.max(...lengths) - Math.min(...lengths) < 0.3, lengths.join(" "));
  assert.equal(scene.meshes.length, 0);
});

test("the cracks of the ground fade once what made them is gone, and only then", () => {
  const scene = new Scene(new NullEngine());
  const cracks = new GroundCracks(scene, 3, 4, 1.2, 6, () => 0);
  assert.equal(cracks.update(30), true);
  cracks.leave();
  assert.equal(cracks.update(0.3), true);
  assert.equal(cracks.update(0.4), false);
  cracks.dispose();
  assert.equal(scene.meshes.length + scene.materials.length, 0);
});
