import assert from "node:assert/strict";
import { test } from "node:test";
import { BIG_HIT, CameraShake, shakeOf } from "./cameraShake";

const run = (shake: CameraShake, seconds: number) => {
  let peak = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    shake.update(1 / 60);
    peak = Math.max(peak, Math.hypot(shake.offset.x, shake.offset.y));
  }
  return peak;
};

test("shake: only the big hits, stronger when received", () => {
  assert.equal(shakeOf(BIG_HIT - 1, true), 0);
  assert.equal(shakeOf(250, false), 0);
  assert.ok(shakeOf(250, false, true) > 0);
  assert.ok(shakeOf(300, true) > shakeOf(300, false));
  assert.ok(shakeOf(BIG_HIT, true) > shakeOf(5000, false));
  assert.ok(shakeOf(400, true) > shakeOf(BIG_HIT, true));
  assert.equal(shakeOf(5000, true), 0.012);
});

test("shake: moves, never past its size, then rests exactly in place", () => {
  const shake = new CameraShake();
  assert.equal(run(shake, 0.2), 0);
  shake.hit(0.008, 1);
  const peak = run(shake, 0.4);
  assert.ok(peak > 0.003 && peak <= 0.008);
  assert.deepEqual(shake.offset, { x: 0, y: 0 });
});

test("shake: a burst does not restart it, a stronger hit does", () => {
  const shake = new CameraShake();
  shake.hit(0.004, 0);
  run(shake, 0.37);
  shake.hit(0.004, 0);
  assert.equal(run(shake, 0.05), 0);
  shake.hit(0.008, 0);
  assert.ok(run(shake, 0.1) > 0);
});
