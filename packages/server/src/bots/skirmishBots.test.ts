import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PLAYER_RADIUS, getAbility, holdBehindWalls, iceWallLine, iceWallOf } from "@arena/shared";
import { wallCut, wallSpot } from "./skirmishBots";

const WALL = iceWallOf(getAbility("iceWall"))!;

// Walks straight from `from` to `to` in small steps, held by the walls: where it ends.
function walk(from: { x: number; z: number }, to: { x: number; z: number }, walls: ReturnType<typeof iceWallLine>[]) {
  let at = { ...from };
  for (let i = 0; i < 200; i++) {
    const dx = to.x - at.x;
    const dz = to.z - at.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) break;
    const step = Math.min(0.2, d);
    at = holdBehindWalls(at, { x: at.x + (dx / d) * step, z: at.z + (dz / d) * step }, walls, PLAYER_RADIUS);
  }
  return at;
}

describe("3v3 Arcanist bot: Ice Wall across the way of the melee", () => {
  it("raises it across the path from a melee enemy to the ally it runs at, which then holds it", () => {
    // Arcanist 5 m west of the ally, a Guardian coming at the ally from 10 m north of it.
    const from = { x: 3, z: 0 };
    const ally = { x: 8, z: 0 };
    const enemy = { x: 8, z: 10 };
    const cut = wallCut(from, enemy, ally);
    assert.ok(cut, "a wall from there cuts the way");
    const wall = iceWallLine(from, cut.aim, WALL);
    const end = walk(enemy, ally, [wall]);
    assert.ok(Math.hypot(end.x - ally.x, end.z - ally.z) > 3, "the enemy walking straight is held behind the wall");
  });

  it("does not raise it along the path, nor when the way is out of its reach or already closed", () => {
    // The enemy comes along the line of the wall: a wall there would not cut its way.
    assert.equal(wallCut({ x: 0, z: 0 }, { x: 0, z: 14 }, { x: 0, z: 2 }), undefined);
    // Too far from the Arcanist for a 10 m wall.
    assert.equal(wallCut({ x: 0, z: 0 }, { x: 30, z: 10 }, { x: 30, z: 0 }), undefined);
    // Already at the ally: nothing left to cut.
    assert.equal(wallCut({ x: 0, z: 0 }, { x: 6, z: 1 }, { x: 6, z: 0 }), undefined);
  });

  it("finds the spot beside the way from which the wall cuts it, on its own side", () => {
    // Arcanist behind the ally (no wall from there cuts the way): it steps aside, then the wall holds the enemy.
    const from = { x: -3, z: -2 };
    const ally = { x: 0, z: 0 };
    const enemy = { x: 0, z: 12 };
    assert.equal(wallCut(from, enemy, ally), undefined);
    const spot = wallSpot(from, enemy, ally)!;
    assert.ok(spot.x < 0, "on the Arcanist's side of the way");
    const cut = wallCut(spot, enemy, ally);
    assert.ok(cut);
    const end = walk(enemy, ally, [iceWallLine(spot, cut.aim, WALL)]);
    assert.ok(Math.hypot(end.x - ally.x, end.z - ally.z) > 3);
  });
});
