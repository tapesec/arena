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
  const facing = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.x - from.x, to.z - from.z);
  const holds = (from: { x: number; z: number }, at: { x: number; z: number }, enemy: { x: number; z: number }, ally: { x: number; z: number }) => {
    const end = walk(enemy, ally, [iceWallLine(at, facing(from, at), WALL)]);
    assert.ok(Math.hypot(end.x - ally.x, end.z - ally.z) > 1, "the enemy walking straight is held behind the wall");
  };

  it("raises it between a melee enemy and the ally it runs at, which then holds it", () => {
    // Arcanist a little behind the ally, a Guardian coming at the ally from 10 m north of it.
    const from = { x: 6, z: -3 };
    const ally = { x: 8, z: 0 };
    const enemy = { x: 8, z: 10 };
    const cut = wallCut(from, enemy, ally);
    assert.ok(cut, "a wall from there cuts the way");
    holds(from, cut.at, enemy, ally);
  });

  it("raises it before itself, ahead of the enemy running at it", () => {
    const self = { x: 0, z: 0 };
    const enemy = { x: 0, z: 8 };
    const cut = wallCut(self, enemy, self);
    assert.ok(cut);
    assert.ok(enemy.z - cut.at.z >= 3 && cut.at.z >= WALL.reach.min, `at ${cut.at.z}`);
    holds(self, cut.at, enemy, self);
  });

  it("does not raise it along the path, nor when the way is out of its reach or already closed", () => {
    // Seen from the side, the wall would stand along the way.
    assert.equal(wallCut({ x: -8, z: 5 }, { x: 0, z: 10 }, { x: 0, z: 0 }), undefined);
    // Too far from the Arcanist.
    assert.equal(wallCut({ x: 0, z: 0 }, { x: 30, z: 10 }, { x: 30, z: 0 }), undefined);
    // Already at the ally: nothing left to cut.
    assert.equal(wallCut({ x: 0, z: 0 }, { x: 6, z: 1 }, { x: 6, z: 0 }), undefined);
  });

  it("finds the spot behind the ally from which the wall cuts the way", () => {
    const from = { x: -7, z: 6 };
    const ally = { x: 0, z: 0 };
    const enemy = { x: 0, z: 12 };
    assert.equal(wallCut(from, enemy, ally), undefined);
    const spot = wallSpot(enemy, ally)!;
    const cut = wallCut(spot, enemy, ally);
    assert.ok(cut);
    holds(spot, cut.at, enemy, ally);
    // The enemy on its heels: no wall can rise ahead of it, so nowhere to go.
    assert.equal(wallSpot({ x: 0, z: 3.5 }, ally), undefined);
  });
});
