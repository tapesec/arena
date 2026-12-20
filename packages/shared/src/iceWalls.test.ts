import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { holdBehindWalls, wallDetour, type WallLine } from "./iceWalls";

// A wall along x from 0 to 10, 0.8 m thick, at z = 0.
const WALL: WallLine = { x1: 0, z1: 0, x2: 10, z2: 0, half: 0.4 };

describe("ice walls", () => {
  it("hold a walker on its side, sliding along it", () => {
    const held = holdBehindWalls({ x: 5, z: -1 }, { x: 5.5, z: 0.5 }, [WALL], 0.5);
    assert.ok(Math.abs(held.z + 0.9) < 1e-9 && Math.abs(held.x - 5.5) < 1e-9);
  });

  it("send a walker round the nearer end, on its side", () => {
    const detour = wallDetour({ x: 2, z: -3 }, { x: 3, z: 4 }, [WALL], 0.5);
    assert.ok(detour && detour.x < 0 && detour.z < 0, JSON.stringify(detour));
    const far = wallDetour({ x: 8, z: 3 }, { x: 9, z: -4 }, [WALL], 0.5);
    assert.ok(far && far.x > 10 && far.z > 0, JSON.stringify(far));
  });

  it("leave a walker alone when no wall is in the way", () => {
    assert.equal(wallDetour({ x: 2, z: -3 }, { x: 8, z: -1 }, [WALL], 0.5), null);
    assert.equal(wallDetour({ x: -3, z: -3 }, { x: -3, z: 3 }, [WALL], 0.5), null);
  });
});
