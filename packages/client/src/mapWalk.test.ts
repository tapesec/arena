import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MapObject } from "@arena/shared";
import { pushOut, walkObstacles, WALK_RADIUS } from "./mapWalk";

// Mur de 4 m de long (x), 0,4 m d'épaisseur (z), 3 m de haut, centré sur son ancre au sol.
const WALL = { min: [-2, 0, -0.2], max: [2, 3, 0.2] };
const wall = (over: Partial<MapObject> = {}): MapObject => ({ id: "w", asset: "wall", x: 0, y: 0, z: 0, ry: 0, scale: 1, collision: "move", ...over });
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

describe("Mode jeu : collisions des décors", () => {
  it("un mur repousse le personnage à son rayon", () => {
    const obstacles = walkObstacles([wall()], () => WALL);
    const pos = pushOut({ x: 0.5, z: 0.4 }, 0, obstacles);
    assert.ok(near(pos.z, 0.2 + WALK_RADIUS) && near(pos.x, 0.5), JSON.stringify(pos));
  });

  it("un mur tourné et agrandi repousse dans son propre repère", () => {
    // Tourné d'un quart de tour : il s'étend sur z ; agrandi deux fois : 0,8 m d'épaisseur.
    const obstacles = walkObstacles([wall({ x: 10, ry: Math.PI / 2, scale: 2 })], () => WALL);
    const pos = pushOut({ x: 10.6, z: 3 }, 0, obstacles);
    assert.ok(near(pos.x, 10.4 + WALK_RADIUS) && near(pos.z, 3), JSON.stringify(pos));
    // Au-delà du bout du mur (4 m × 2 / 2 = 4 m), rien ne gêne.
    assert.deepEqual(pushOut({ x: 10, z: 5 }, 0, obstacles), { x: 10, z: 5 });
  });

  it("seuls les décors qui bloquent le passage comptent, sauf les praticables", () => {
    const objects = [
      wall({ id: "a", collision: "none" }),
      wall({ id: "b", collision: "sight" }),
      wall({ id: "c", collision: "both", x: 20 }),
      wall({ id: "d", collision: "move", walkable: true }),
    ];
    const obstacles = walkObstacles(objects, () => WALL);
    assert.equal(obstacles.length, 1);
    assert.equal(obstacles[0].x, 20);
  });

  it("un décor au-dessus de la tête ou sous les pieds ne gêne pas", () => {
    const obstacles = walkObstacles([wall({ y: 2 }), wall({ x: 30, y: -3 })], () => WALL);
    assert.deepEqual(pushOut({ x: 0, z: 0 }, 0, obstacles), { x: 0, z: 0 });
    assert.deepEqual(pushOut({ x: 30, z: 0 }, 0.5, obstacles), { x: 30, z: 0 });
  });

  it("centre dans la boîte : sortie par le côté le plus proche", () => {
    const obstacles = walkObstacles([wall()], () => WALL);
    const pos = pushOut({ x: 1.9, z: 0.05 }, 0, obstacles);
    assert.ok(near(pos.x, 2 + WALK_RADIUS), JSON.stringify(pos));
  });
});

