import assert from "node:assert/strict";
import { test } from "node:test";
import { hasClearPath, hasLineOfSight, isInsideObstacle, resolveObstacleCollisions } from "./arena";
import { SKIRMISH_MAP, START_ZONES, testArenaMap, useArena } from "./arenaMap";
import { ARENA_SIZE } from "./constants";

test("la carte du jeu est l'arène du 3v3, avec sa géométrie de jeu (enregistrée par l'éditeur)", () => {
  assert.equal(ARENA_SIZE, SKIRMISH_MAP.size);
  assert.equal(START_ZONES.length, 2);
  // Le mur de la piste ferme l'enclos, sauf devant sa porte.
  const [pen] = START_ZONES;
  assert.equal(hasClearPath(pen, { x: 9, z: 15 }, 0.5), false);
  assert.equal(hasClearPath({ x: -8, z: 0 }, { x: 8, z: 0 }, 0.5), true);
});

test("un décor qui bloque coupe le passage et la ligne de vue, et repousse qui s'y trouve", () => {
  useArena(testArenaMap({ boxes: [{ x: 10, z: 5, ry: 0, minX: -2, maxX: 2, minZ: -6, maxZ: 6, bottom: 0, top: 5, move: true, sight: true }] }));
  const west = { x: 0, z: 5 };
  const east = { x: 20, z: 5 };
  assert.equal(isInsideObstacle({ x: 10, z: 5 }, 0), true);
  assert.equal(hasClearPath(west, east, 0.5), false);
  assert.equal(hasLineOfSight(west, east), false);
  const pushed = resolveObstacleCollisions({ x: 11, z: 5 }, 0.5);
  assert.ok(pushed.x >= 12.5 - 1e-6, `repoussé hors du décor : ${pushed.x}`);
  // À côté, rien ne gêne.
  assert.equal(hasLineOfSight({ x: 0, z: 15 }, { x: 20, z: 15 }), true);
});
