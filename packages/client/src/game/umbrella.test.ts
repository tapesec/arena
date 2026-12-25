import assert from "node:assert/strict";
import { test } from "node:test";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";
import { Umbrella } from "./umbrella";

// Just enough of a canvas for the picture on the paper.
const pen: object = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
(globalThis as Record<string, unknown>).OffscreenCanvas = class {
  constructor(public width: number, public height: number) {}
  getContext() { return pen; }
};

test("umbrellas share one picture, and the last one takes it away", () => {
  const scene = new Scene(new NullEngine());
  const own = () => [scene.textures, scene.materials, scene.meshes].map((all) => all.filter((one) => /umbrella|^[ab]-/.test(one.name)).length);
  const pair = [new Umbrella(scene, "a"), new Umbrella(scene, "b")];
  // One picture; one material for the frames, one for the papers.
  assert.deepEqual(own(), [1, 2, 4]);
  pair[0].dispose();
  pair[0].dispose();
  assert.deepEqual(own(), [1, 2, 2]);
  pair[1].dispose();
  assert.deepEqual(own(), [0, 0, 0]);
});
