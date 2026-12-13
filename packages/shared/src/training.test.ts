import assert from "node:assert/strict";
import { test } from "node:test";
import { hasClearPath, isInsideObstacle } from "./arena";
import { TRAINING_MAP, withMap } from "./arenaMap";
import { startFacingOf, startZoneOf } from "./match";
import { forwardOf } from "./movement";
import { moveWaypoints } from "./training";

test("move step circles: ahead, back to the left, then the spawn point, all reachable on the tutorial map", () => {
  withMap(TRAINING_MAP, () => {
    const start = startZoneOf(0, false);
    const facing = startFacingOf(0, false);
    const [first, second, back] = moveWaypoints(start, facing);
    // As seen from behind the spawn facing (the camera): along (forward) and across (positive to the right).
    const ahead = forwardOf(facing);
    const along = (p: { x: number; z: number }) => ahead.x * (p.x - start.x) + ahead.z * (p.z - start.z);
    const across = (p: { x: number; z: number }) => ahead.z * (p.x - start.x) - ahead.x * (p.z - start.z);
    assert.ok(along(first) > 3 && Math.abs(across(first)) < 0.01, "first circle straight ahead");
    assert.ok(along(second) < along(first) && across(second) < -2, "second circle back and to the left");
    assert.deepEqual(back, { x: start.x, z: start.z });
    for (const spot of [first, second]) assert.equal(isInsideObstacle(spot, 0.5), false);
    // Clear of Brakk, who waits at the centre (TrainingRoom places him at 0, 0).
    for (const spot of [first, second]) assert.ok(Math.hypot(spot.x, spot.z) >= 3, "away from Brakk");
    assert.ok(hasClearPath(start, first, 0.4) && hasClearPath(first, second, 0.4) && hasClearPath(second, back, 0.4), "walkable between the circles");
  });
});
