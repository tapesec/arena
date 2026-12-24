import assert from "node:assert/strict";
import { test } from "node:test";
import { LEGS, gallopShare, mountPose, strideRate } from "./mountGait";

test("a mount that stands keeps its legs straight", () => {
  const pose = mountPose(0.37, 0, 0);
  for (const leg of LEGS) for (const angle of Object.values(pose.legs[leg])) assert.ok(Math.abs(angle) < 1e-9);
  assert.ok(Math.abs(pose.lift) < 1e-9);
});

test("the legs move without a jump all along a stride, and from one stride to the next", () => {
  for (const gallop of [0, 0.5, 1]) {
    let before = mountPose(0, 1, gallop);
    for (let i = 1; i <= 400; i++) {
      const pose = mountPose(i / 200, 1, gallop);
      for (const leg of LEGS) for (const part of ["thigh", "shin", "hoof"] as const) assert.ok(Math.abs(pose.legs[leg][part] - before.legs[leg][part]) < 0.06, `${leg} ${part} ${i} ${gallop}`);
      before = pose;
    }
  }
});

test("at a walk at least two hooves are on the ground at any time", () => {
  for (let i = 0; i < 100; i++) {
    const { legs } = mountPose(i / 100, 1, 0);
    assert.ok(LEGS.filter((leg) => legs[leg].shin === 0).length >= 2);
  }
});

test("it walks slowly, gallops fast, and backs up", () => {
  assert.equal(gallopShare(1), 0);
  assert.equal(gallopShare(5), 1);
  assert.ok(strideRate(5) > strideRate(1));
  assert.ok(strideRate(-1) < 0);
});
