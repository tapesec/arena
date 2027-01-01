import assert from "node:assert/strict";
import { test } from "node:test";
import { flipPose, flipTurn } from "./somersault";

test("the somersault goes round exactly once, always the same way, upright as she leaves and as she lands", () => {
  assert.equal(flipTurn(0), 0);
  assert.ok(Math.abs(flipTurn(1) - 2 * Math.PI) < 1e-9);
  for (let at = 0; at < 1; at += 0.01) assert.ok(flipTurn(at + 0.01) >= flipTurn(at));
});

test("she is curled up while upside down, her legs under her again before the ground", () => {
  assert.ok(Math.abs(flipTurn(0.5) - Math.PI) < 1e-6);
  const curled = flipPose(0.5);
  assert.ok(curled.thigh.y > 0 && curled.curl > 30);
  const landing = flipPose(1);
  assert.ok(landing.thigh.y < -0.7 && landing.calf.y < -0.7);
  assert.ok(flipPose(5).curl > 0);
});
