import assert from "node:assert/strict";
import { test } from "node:test";
import { PICK_LANDS, PICK_SWING_LENGTH, along, mixed, pickPose } from "./pickSwing";

const times = Array.from({ length: Math.floor(PICK_SWING_LENGTH * 200) }, (_, i) => i / 200);

test("one circle: low behind him, up over him, then down ahead of him", () => {
  assert.ok(pickPose(0.13)!.haft > 190);
  // Never back from there to the blow.
  for (let t = 0.14, last = Infinity; t <= PICK_LANDS + 0.05; t += 0.01) {
    const { haft } = pickPose(t)!;
    assert.ok(haft < last);
    last = haft;
  }
  assert.ok(pickPose(PICK_LANDS)!.haft < 0);
  // At arm's length over his head as it stands.
  const over = times.find((t) => t > 0.14 && pickPose(t)!.haft <= 90)!;
  assert.ok(pickPose(over)!.hands > 35);
});

test("his hands are wide apart until it is over him, and together as it lands; then he folds over it", () => {
  assert.ok(pickPose(0.25)!.slide > 0.6);
  assert.ok(pickPose(PICK_LANDS)!.slide < 0.25);
  const lean = times.map((t) => pickPose(t)!.lean);
  const deepest = times[lean.indexOf(Math.max(...lean))];
  assert.ok(Math.max(...lean) > 60 && deepest > PICK_LANDS);
});

test("his legs: onto the back one as it goes back, then the one ahead steps in and is down as it lands", () => {
  assert.ok(pickPose(0.14)!.shift < -0.1 && pickPose(PICK_LANDS)!.shift > 0.1);
  assert.ok(pickPose(0.31)!.lift > 0.1);
  const lands = pickPose(PICK_LANDS)!;
  assert.ok(lands.lift < 0.001 && lands.step > 0.25);
  // Never slid along the ground.
  for (const t of times.slice(1)) {
    const [last, now] = [pickPose(t - 0.005)!, pickPose(t)!];
    if (last.lift < 1e-4 && now.lift < 1e-4) assert.ok(Math.abs(now.step - last.step) < 1e-3, `${t}`);
  }
});

test("the blow begins and ends as he carries the pickaxe", () => {
  for (const pose of [pickPose(0)!, pickPose(PICK_SWING_LENGTH - 0.001)!]) for (const part of ["share", "lean", "coil", "drop", "shift", "sway", "twist", "step", "lift", "heel"] as const) assert.ok(Math.abs(pose[part]) < 0.01);
  assert.equal(pickPose(PICK_SWING_LENGTH), null);
  assert.equal(pickPose(-1), null);
  assert.equal(pickPose(Infinity), null);
});

test("a track goes through its points without going past them", () => {
  const track = [[0, 0], [1, 10], [2, 10], [3, -5]] as const;
  for (const [t, v] of track) assert.ok(Math.abs(along(track, t) - v) < 1e-9);
  for (let t = 0; t <= 3; t += 0.05) assert.ok(along(track, t) <= 10 + 1e-9 && along(track, t) >= -5 - 1e-9);
});

test("a blow struck on top of another goes on from where he was", () => {
  const [last, next] = [pickPose(0.75)!, pickPose(0.01)!];
  assert.equal(mixed(last, next, 0).lean, last.lean);
  assert.ok(Math.abs(mixed(last, next, 1).haft - next.haft) < 1e-9);
  assert.ok(mixed(last, next, 0.5).lift > 0.05, "the foot is lifted back");
  // (Down and back behind him, not over his head.)
  const half = mixed(last, next, 0.5).haft;
  assert.ok(half > next.haft && half < next.haft + 90, `${half}`);
});
