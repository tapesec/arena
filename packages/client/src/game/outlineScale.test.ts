import assert from "node:assert/strict";
import { test } from "node:test";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Scene } from "@babylonjs/core/scene";
import { outline } from "./characterAssets";

test("the line of a mesh under the pointer while it has shrunk to nothing is that of its own size", () => {
  const scene = new Scene(new NullEngine());
  const halo = CreateSphere("halo", {}, scene);
  halo.scaling.setAll(1.2);
  outline([halo]);
  const worn = halo.outlineWidth;
  // Its bearer is dead, and the pointer goes over the body, then away.
  halo.scaling.setAll(0.01);
  outline([halo], Color3.White(), 0.03);
  outline([halo]);
  assert.equal(halo.outlineWidth, worn);
  assert.ok(worn > 0.01 && worn < 0.02);
});
