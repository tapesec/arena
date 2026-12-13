import assert from "node:assert/strict";
import { test } from "node:test";
import { hasClearPath, isInsideObstacle } from "./arena";
import { TRAINING_MAP, withMap } from "./arenaMap";
import { startFacingOf, startZoneOf } from "./match";
import { forwardOf } from "./movement";
import { moveWaypoints } from "./training";

test("move step circles: left, right, then the spawn point, all reachable on the tutorial map", () => {
  withMap(TRAINING_MAP, () => {
    const start = startZoneOf(0, false);
    const facing = startFacingOf(0, false);
    const [left, right, back] = moveWaypoints(start, facing);
    // Left and right as seen from behind the spawn facing (the camera): the cross product's sign says which side.
    const ahead = forwardOf(facing);
    const side = (p: { x: number; z: number }) => ahead.z * (p.x - start.x) - ahead.x * (p.z - start.z);
    assert.ok(side(left) < 0, "first circle on the left");
    assert.ok(side(right) > 0, "second circle on the right");
    assert.deepEqual(back, { x: start.x, z: start.z });
    for (const spot of [left, right]) assert.equal(isInsideObstacle(spot, 0.5), false);
    assert.ok(hasClearPath(start, left, 0.4) && hasClearPath(left, right, 0.4), "walkable between the circles");
  });
});
