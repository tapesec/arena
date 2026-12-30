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

it("a bead leaves at the release, ends at once where it is stopped, and leaves nothing on screen", () => {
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
  beads.stop("zahra", target, new Vector3(0, 1, 6), false);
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

it("a volley sends its beads one after the other, each landing with its damage; an umbrella stops them one by one", () => {
  const scene = new Scene(new NullEngine());
  new FreeCamera("camera", new Vector3(0, 10, -10), scene);
  const target = new TransformNode("target", scene);
  target.position.z = 15;
  const beads = new BeadFx(scene, () => 0);
  const lights = () => {
    const out: SpellLight[] = [];
    beads.lights(out);
    return out;
  };
  // When something is struck, and where. (A flash has a smaller light than a bead.)
  const shocks = (seconds: number) => {
    const seen: { at: number; z: number }[] = [];
    for (let i = 1, before = 0; i * 0.01 < seconds; i++) {
      beads.update(0.01);
      const flashes = lights().filter((light) => light.radius < 3);
      if (flashes.length > before) seen.push({ at: i * 0.01, z: flashes[flashes.length - 1].z });
      before = flashes.length;
    }
    return seen;
  };
  assert.equal(VOLLEY.aside.length, VOLLEY.count);
  beads.volley(() => new Vector3(0, 1, 0), target, "zahra");
  const landed = shocks(2.5);
  assert.equal(landed.length, VOLLEY.count);
  landed.forEach(({ at }, i) => assert.ok(Math.abs(at - i * VOLLEY.every - boltTime(getAbility("glassBead")!.bolt!, 15)) < 0.04, `${at}`));
  assert.ok(!scene.meshes.some((mesh) => mesh.name === "fx-glass-bead" && mesh.isVisible));
  // The first one alone is stopped: the two others go on, none goes back.
  target.position.z = 25;
  beads.volley(() => new Vector3(0, 1, 0), target, "zahra");
  const flying = () => lights().filter((light) => light.radius > 3).map(({ z }) => z);
  for (let t = 0; t < VOLLEY_ENDS + 0.02; t += 0.01) beads.update(0.01);
  const before = flying();
  assert.equal(before.length, 3);
  beads.stop("zahra", target, new Vector3(0, 1, 11), true);
  beads.update(0.01);
  const after = flying();
  before.slice(1).forEach((z, i) => assert.ok(after[i] > z && after[i] < z + 1, `${before} / ${after}`));
  // (The flash of the first one still shows.)
  assert.equal(shocks(2).length, 3);
  // She falls before they leave: they do not.
  beads.clear();
  beads.volley(() => null, target, "zahra");
  assert.equal(shocks(2).length, 0);
});
