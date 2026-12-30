import assert from "node:assert/strict";
import { it } from "node:test";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { AUTO_SHOT_RELEASE, autoShotFlight } from "@arena/shared";
import { BeadFx, glanceOff, glancePoint } from "./beadFx";
import type { SpellLight } from "./spellLights";

it("a bead that glances off falls, touches the ground once its fall is over, hops without a break and breaks as it lands again", () => {
  const floor = 0.12;
  const glance = glanceOff(new Vector3(0, 1.2, 0), new Vector3(3, 3.6, 1), floor);
  const { lands, breaks } = glance;
  const y = (t: number) => glancePoint(glance, t, new Vector3()).y;
  assert.equal(y(0), 1.2);
  assert.ok(Math.abs(y(lands - 1e-4) - floor) < 0.01 && Math.abs(y(lands + 1e-4) - floor) < 0.01);
  for (let t = 0; t < breaks; t += 0.01) assert.ok(y(t) >= floor - 1e-9);
  assert.ok(y((lands + breaks) / 2) > floor + 0.1);
  assert.ok(Math.abs(y(breaks) - floor) < 1e-6 && breaks < 1);
});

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
  run(0.02 + autoShotFlight(12) / 2);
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
