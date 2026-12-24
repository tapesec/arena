import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { interceptPoint, onTheRun, predictPosition, pursuitPoint } from "./pursuit";

describe("Pursuit of a target on the run", () => {
  it("meets a slower target ahead of it, where both arrive together", () => {
    // Target 10 m east, running north at 3 m/s; runner at 6 m/s.
    const meet = interceptPoint({ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 0, z: 3 }, 6);
    const time = meet.z / 3;
    // Found by steps of 0.1 s: the runner is there first, by less than a step.
    assert.ok(Math.hypot(meet.x, meet.z) <= 6 * time && Math.hypot(meet.x, meet.z) > 6 * (time - 0.1));
    assert.equal(meet.x, 10);
    assert.ok(meet.z > 0);
  });

  it("aims ahead of a target it cannot catch, no further than a few seconds", () => {
    const meet = interceptPoint({ x: 0, z: 0 }, { x: 0, z: 20 }, { x: 0, z: 8 }, 6);
    assert.ok(meet.z > 20 && meet.z <= 20 + 8 * 3 + 1e-6);
  });

  it("gives each chaser its part: straight at it, its way cut, or a little ahead", () => {
    const from = { x: 0, z: 0 };
    const at = { x: 10, z: 0 };
    const velocity = { x: 0, z: 4 };
    assert.deepEqual(pursuitPoint(from, at, velocity, 6, "chaser"), at);
    const cut = pursuitPoint(from, at, velocity, 6, "cutter");
    const alone = pursuitPoint(from, at, velocity, 6, "alone");
    assert.ok(cut.z > alone.z && alone.z > at.z);
  });

  it("follows a turning target on its circle, and cuts across it", () => {
    // Running at 6 m/s on a circle of radius 12 around the origin (counterclockwise), from (12, 0).
    const velocity = { x: 0, z: 6 };
    const turn = 0.5;
    const later = predictPosition({ x: 12, z: 0 }, velocity, turn, 2);
    assert.ok(Math.abs(Math.hypot(later.x, later.z) - 12) < 1e-6);
    // A runner as fast, at the centre, meets it on the circle; a straight prediction would put it outside.
    const meet = interceptPoint({ x: 0, z: 0 }, { x: 12, z: 0 }, velocity, 6, turn);
    assert.ok(Math.abs(Math.hypot(meet.x, meet.z) - 12) < 0.01);
  });

  it("tells a target on the run from one standing or coming", () => {
    const from = { x: 0, z: 0 };
    const at = { x: 10, z: 0 };
    assert.ok(onTheRun(from, at, { x: 4, z: 0 }, 2));
    assert.ok(onTheRun(from, at, { x: 0, z: 4 }, 2), "across its way");
    assert.ok(!onTheRun(from, at, { x: -4, z: 0 }, 2), "coming");
    assert.ok(!onTheRun(from, at, { x: 1, z: 0 }, 2), "standing");
  });
});
