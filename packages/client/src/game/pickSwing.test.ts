import assert from "node:assert/strict";
import { test } from "node:test";
import { PICK_LANDS, PICK_SWING_LENGTH, along, pickPose } from "./pickSwing";

const times = Array.from({ length: Math.floor(PICK_SWING_LENGTH * 200) }, (_, i) => i / 200);

test("the pickaxe goes up behind his head, then comes down ahead of him", () => {
  assert.ok(Math.max(...times.map((t) => pickPose(t)!.haft)) > 140);
  assert.ok(pickPose(PICK_LANDS + 0.06)!.haft < 0);
  // Only down from its top to the blow.
  for (let t = 0.29, last = Infinity; t < PICK_LANDS; t += 0.01) {
    const { haft } = pickPose(t)!;
    assert.ok(haft < last);
    last = haft;
  }
});

test("his body goes first, then his hands, then the head of the pickaxe", () => {
  const top = (part: "lean" | "hands" | "haft", least = false) => {
    const values = times.map((t) => pickPose(t)![part]);
    return times[values.indexOf(least ? Math.min(...values) : Math.max(...values))];
  };
  assert.ok(top("lean", true) < top("hands"));
  assert.ok(top("hands") < top("haft"));
});

test("the blow begins and ends as he carries the pickaxe", () => {
  for (const pose of [pickPose(0)!, pickPose(PICK_SWING_LENGTH - 0.001)!]) for (const part of ["share", "lean", "coil", "drop", "shift"] as const) assert.ok(Math.abs(pose[part]) < 0.01);
  assert.equal(pickPose(PICK_SWING_LENGTH), null);
  assert.equal(pickPose(-1), null);
  assert.equal(pickPose(Infinity), null);
});

test("a track goes through its points without going past them", () => {
  const track = [[0, 0], [1, 10], [2, 10], [3, -5]] as const;
  for (const [t, v] of track) assert.ok(Math.abs(along(track, t) - v) < 1e-9);
  for (let t = 0; t <= 3; t += 0.05) assert.ok(along(track, t) <= 10 + 1e-9 && along(track, t) >= -5 - 1e-9);
});
