import assert from "node:assert/strict";
import { it } from "node:test";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { AUTO_SHOT_RELEASE, MARKSMAN_SHOT_SPEED, autoShotFlight, boltTime, getAbility } from "@arena/shared";
import { BeadFx } from "./beadFx";
import { VOLLEY, VOLLEY_ENDS } from "./slingThrow";
import type { SpellLight } from "./spellLights";

it("a bead leaves at the release, breaks at once where it is stopped, and leaves nothing on screen", () => {
  const scene = new Scene(new NullEngine());
  new FreeCamera("camera", new Vector3(0, 10, -10), scene);
  const target = new TransformNode("target", scene);
  target.position.z = 12;
  const beads = new BeadFx(scene, () => 0);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-6; t += 0.01) beads.update(0.01);
  };
  const lights = () => {
    const out: SpellLight[] = [];
    beads.lights(out);
    return out;
  };
  const visible = () => scene.meshes.some((mesh) => mesh.name === "fx-glass-bead" && mesh.isVisible);
  beads.shoot(() => new Vector3(0, 1, 0), target, "zahra");
  run(AUTO_SHOT_RELEASE - 0.02);
  assert.equal(lights().length, 0);
  run(0.02 + autoShotFlight(12, MARKSMAN_SHOT_SPEED) / 2);
  assert.ok(visible());
  beads.stop("zahra", target, new Vector3(0, 1, 6));
  run(0.01);
  // (The flash of the shock, there.)
  assert.deepEqual(lights().map(({ z }) => z), [6]);
  run(2);
  assert.ok(!visible());
  beads.shoot(() => new Vector3(0, 1, 0), target);
  run(AUTO_SHOT_RELEASE + 0.05);
  target.dispose();
  run(0.02);
  assert.ok(!visible());
});

it("a volley sends its beads one after the other, the first landing with the damage, all of them stopped where the first was", () => {
  const scene = new Scene(new NullEngine());
  new FreeCamera("camera", new Vector3(0, 10, -10), scene);
  const target = new TransformNode("target", scene);
  target.position.z = 15;
  const beads = new BeadFx(scene, () => 0);
  // When something breaks, and where.
  const breaks = (seconds: number) => {
    const seen: { at: number; z: number }[] = [];
    for (let i = 1, before = 0; i * 0.01 < seconds; i++) {
      beads.update(0.01);
      const out: SpellLight[] = [];
      beads.lights(out);
      const flashes = out.filter((light) => light.radius < 3);
      if (flashes.length > before) seen.push({ at: i * 0.01, z: flashes[flashes.length - 1].z });
      before = flashes.length;
    }
    return seen;
  };
  beads.volley(() => new Vector3(0, 1, 0), target, "zahra");
  const landed = breaks(2);
  assert.equal(landed.length, VOLLEY.aside.length);
  assert.ok(Math.abs(landed[0].at - boltTime(getAbility("glassBead")!.bolt!, 15)) < 0.03, `${landed[0].at}`);
  beads.volley(() => new Vector3(0, 1, 0), target, "zahra");
  beads.stop("zahra", target, new Vector3(0, 1, 6));
  const stopped = breaks(2);
  assert.equal(stopped.length, VOLLEY.aside.length);
  assert.ok(stopped.every(({ z }) => Math.abs(z - 6) < 0.3), JSON.stringify(stopped));
  // Stopped with its three beads in the air: none goes back.
  target.position.z = 25;
  beads.volley(() => new Vector3(0, 1, 0), target, "zahra");
  const flying = () => {
    const out: SpellLight[] = [];
    beads.lights(out);
    return out.filter((light) => light.radius > 3).map(({ z }) => z);
  };
  for (let t = 0; t < VOLLEY_ENDS + 0.02; t += 0.01) beads.update(0.01);
  const before = flying();
  assert.equal(before.length, 3);
  beads.stop("zahra", target, new Vector3(0, 1, 11));
  beads.update(0.01);
  const after = flying();
  // (The first one is broken.)
  before.slice(1).forEach((z, i) => assert.ok(after[i] > z && after[i] < z + 1, `${before} / ${after}`));
  // She falls before they leave: they do not.
  beads.clear();
  beads.volley(() => null, target, "zahra");
  assert.equal(breaks(2).length, 0);
});
