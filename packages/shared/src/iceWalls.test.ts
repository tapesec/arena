import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GOLEM } from "./combat";
import { PLAYER_RADIUS } from "./constants";
import { holdBehindWalls, readAim, stopAtBodies, wallBlocks, type WallLine } from "./iceWalls";

// A wall along x from 0 to 10, 0.8 m thick, at z = 0.
const WALL: WallLine = { x1: 0, z1: 0, x2: 10, z2: 0, half: 0.4 };

describe("ice walls", () => {
  it("hold a walker on its side, sliding along it", () => {
    const held = holdBehindWalls({ x: 5, z: -1 }, { x: 5.5, z: 0.5 }, [WALL], 0.5);
    assert.ok(Math.abs(held.z + 0.9) < 1e-9 && Math.abs(held.x - 5.5) < 1e-9);
  });

  it("hold a walker still against an end, whatever the rounding", () => {
    for (const off of [-1e-6, -1e-9, 0, 1e-9, 1e-6])
      for (const across of [-0.6, -0.1, 0, 0.3, 0.8]) {
        const start = holdBehindWalls({ x: -0.5 + off, z: across }, { x: -0.2, z: across }, [WALL], 0.5);
        assert.ok(Math.hypot(start.x + 0.5, start.z - across) < 1e-5, JSON.stringify({ off, across, start }));
        const end = holdBehindWalls({ x: 10.5 + off, z: across }, { x: 10.2, z: across }, [WALL], 0.5);
        assert.ok(Math.hypot(end.x - 10.5, end.z - across) < 1e-5, JSON.stringify({ off, across, end }));
      }
  });

  it("are in the way or not", () => {
    assert.equal(wallBlocks({ x: 2, z: -3 }, { x: 3, z: 4 }, WALL, 0.5), true);
    assert.equal(wallBlocks({ x: 2, z: -3 }, { x: 8, z: -1 }, WALL, 0.5), false);
    assert.equal(wallBlocks({ x: -3, z: -3 }, { x: -3, z: 3 }, WALL, 0.5), false);
    // Held against it, going along it.
    assert.equal(wallBlocks({ x: 2, z: -0.9 }, { x: 8, z: -0.9 }, WALL, 0.5), false);
  });
});

describe("readAim", () => {
  it("keeps only finite numbers from the message", () => {
    assert.equal(readAim(null), null);
    assert.equal(readAim({ aim: "1" }), null);
    assert.equal(readAim({ aim: Infinity, at: { x: 0, z: 0 } }), null);
    assert.deepEqual(readAim({ aim: 1, at: { x: NaN, z: 0 } }), { angle: 1, at: null });
    assert.deepEqual(readAim({ aim: 1, at: { x: 2, z: 3, y: 9 } }), { angle: 1, at: { x: 2, z: 3 } });
  });
});

describe("a Charge and the golems", () => {
  it("stops before the one in its way, even when a step would jump over it", () => {
    const golem = { x: 0, z: 1.5 };
    for (const x of [0, 0.5, 1]) {
      const end = stopAtBodies({ x, z: -0.2 }, { x, z: 3 }, [golem]);
      assert.ok(end.z < golem.z && Math.hypot(end.x - golem.x, end.z - golem.z) > GOLEM.radius + PLAYER_RADIUS - 1e-6, `from ${x}: ${end.z}`);
    }
  });

  it("goes past those beside it or behind it", () => {
    const to = { x: 0, z: 2 };
    assert.equal(stopAtBodies({ x: 0, z: 0 }, to, [{ x: 3, z: 1 }, { x: 0, z: -1 }]), to);
  });
});
