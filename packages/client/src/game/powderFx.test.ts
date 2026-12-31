import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { AUTO_SHOT_RELEASE, autoShotFlight } from "@arena/shared";
import { BILLOWS, billowTexture, drawBillows } from "./billows";
import { BODY_CENTER } from "./codeVisuals";
import { PowderFx, QuarrelFx } from "./powderFx";

function stage() {
  const scene = new Scene(new NullEngine());
  new FreeCamera("camera", new Vector3(0, 10, -10), scene);
  const quarrels = new QuarrelFx(scene, new PowderFx(scene, billowTexture(scene)));
  const target = new TransformNode("target", scene);
  target.position.set(0, 0, 12);
  const shown = () => scene.meshes.filter((mesh) => mesh.name === "quarrel" && mesh.isEnabled());
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-6; t += 0.01) quarrels.update(0.01);
  };
  return { quarrels, target, shown, run };
}
const nose = () => new Vector3(0, BODY_CENTER, 0);

describe("The bolt of the crossbow", () => {
  it("leaves at the release, lands with the damage, stays planted in who it hit, then goes", () => {
    const { quarrels, target, shown, run } = stage();
    quarrels.shoot(nose, target);
    run(AUTO_SHOT_RELEASE - 0.02);
    assert.equal(shown().length, 0);
    run(0.02 + autoShotFlight(12) / 2);
    assert.equal(shown().length, 1);
    assert.equal(shown()[0].parent, null);
    run(autoShotFlight(12) / 2 + 0.03);
    target.position.x = 5;
    run(0.01);
    assert.ok(Math.abs(shown()[0].position.x - 5) < 0.05);
    run(1.4);
    assert.equal(shown().length, 0);
  });

  it("is stopped where an umbrella caught it, and goes with a target that leaves", () => {
    const { quarrels, target, shown, run } = stage();
    quarrels.shoot(nose, target, "knave");
    quarrels.stop("knave", target, new Vector3(0, 1, 6));
    run(AUTO_SHOT_RELEASE + autoShotFlight(12) + 0.05);
    assert.ok(Vector3.Distance(shown()[0].position, new Vector3(0, 1, 6)) < 0.05);
    quarrels.shoot(nose, target);
    run(AUTO_SHOT_RELEASE + 0.05);
    target.dispose();
    run(0.02);
    assert.equal(shown().length, 0);
  });

  it("stopped in the air, is planted there at once", () => {
    const { quarrels, target, shown, run } = stage();
    quarrels.shoot(nose, target, "knave");
    run(AUTO_SHOT_RELEASE + autoShotFlight(12) / 2);
    quarrels.stop("knave", target, new Vector3(0, 1, 6));
    run(0.02);
    assert.ok(Vector3.Distance(shown()[0].position, new Vector3(0, 1, 6)) < 0.05);
  });

  it("keeps its material when a character that carries one leaves, and drops from who falls", () => {
    const { quarrels, target, shown, run } = stage();
    const next = target.clone("next", null)!;
    quarrels.shoot(nose, target);
    run(AUTO_SHOT_RELEASE + autoShotFlight(12) + 0.05);
    // (As PlayerVisual does.)
    target.dispose(false, true);
    quarrels.shoot(nose, next);
    run(AUTO_SHOT_RELEASE + autoShotFlight(12) + 0.05);
    assert.ok(shown()[0].material);
    quarrels.drop(next);
    run(0.25);
    assert.equal(shown().length, 0);
  });
});

describe("The pictures of the smoke", () => {
  it("fill their middle and never touch their edges, or one would show in the next", () => {
    const side = 32;
    const data = drawBillows(side);
    const alpha = (x: number, y: number) => data[(y * side * BILLOWS + x) * 4 + 3];
    for (let tile = 0; tile < BILLOWS; tile++) {
      assert.equal(alpha(tile * side + side / 2, side / 2), 255);
      for (let i = 0; i < side; i++) for (const [x, y] of [[0, i], [side - 1, i], [i, 0], [i, side - 1]]) assert.ok(alpha(tile * side + x, y) < 26, `${tile} ${x} ${y}`);
    }
  });
});
