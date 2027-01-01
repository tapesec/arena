import assert from "node:assert/strict";
import { test } from "node:test";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { FUSE_POINTS, burningAt } from "./fuse";

test("the fuse burns evenly, from its free end to the sticks as the time runs out", () => {
  const last = FUSE_POINTS[FUSE_POINTS.length - 1];
  assert.ok(Vector3.Distance(burningAt(0, 5).at, last) < 1e-6);
  assert.ok(Vector3.Distance(burningAt(5, 5).at, FUSE_POINTS[0]) < 1e-6);
  assert.ok(Math.abs(burningAt(2.5, 5).ring - (FUSE_POINTS.length - 1) / 2) < 1e-9);
  // Past its time, or without any: at the sticks.
  assert.equal(burningAt(9, 5).ring, 0);
  assert.equal(burningAt(0, 0).ring, 0);
});

test("the fuse is long, above the ground, without a break", () => {
  let length = 0;
  for (let i = 1; i < FUSE_POINTS.length; i++) {
    const step = Vector3.Distance(FUSE_POINTS[i - 1], FUSE_POINTS[i]);
    assert.ok(step < 0.05);
    length += step;
  }
  assert.ok(length > 2, `${length} m`);
  assert.ok(FUSE_POINTS.every((p) => p.y > 0.3));
});
