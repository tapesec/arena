import assert from "node:assert/strict";
import { test } from "node:test";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Scene } from "@babylonjs/core/scene";
import { rehearse, rehearseMaterial } from "./rehearsal";

function stage() {
  const scene = new Scene(new NullEngine());
  new FreeCamera("eye", new Vector3(0, 1, -5), scene);
  return { scene, pause: async () => {
    // (The shaders are fetched aside: a moment for them.)
    await new Promise((resolve) => setTimeout(resolve, 2));
    scene.render();
  } };
}

test("every spell is drawn then put away, even after one that fails", async (t) => {
  const warned = t.mock.method(console, "warn", () => undefined);
  const { scene, pause } = stage();
  let drawn = 0;
  const spell = () => {
    const rehearsal = rehearseMaterial(scene, new StandardMaterial("spell", scene));
    (rehearsal.meshes[0] as Mesh).onBeforeDrawObservable.add(() => void drawn++);
    return rehearsal;
  };
  const broken = () => {
    throw new Error("no such spell");
  };
  await rehearse(scene, [spell, broken, spell], () => false, pause);
  assert.equal(warned.mock.callCount(), 1);
  assert.ok(drawn >= 4, `${drawn} drawn`);
  assert.equal(scene.meshes.length, 0);
  assert.ok(!scene.materials.some((material) => material.name === "spell"));
});

test("a game left during the rehearsal stops it", async () => {
  const { scene, pause } = stage();
  let started = 0;
  await rehearse(scene, [() => (started++, { meshes: [], done: () => undefined }), () => (started++, { meshes: [], done: () => undefined })], () => started === 1, pause);
  assert.equal(started, 1);
});
