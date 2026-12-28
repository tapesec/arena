import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PLAYER_RADIUS, START_ZONES, directionToInput, hasClearPath, inputToDirection, isInsideObstacle, spawnPosition, wallBlocks, type Position } from "@arena/shared";
import { Pathfinder } from "./Pathfinder";

const pathfinder = new Pathfinder();

// Chaque tronçon du chemin doit être praticable par un personnage.
function assertWalkable(from: Position, path: Position[]) {
  let previous = from;
  for (const point of path) {
    assert.ok(hasClearPath(previous, point, PLAYER_RADIUS), `tronçon bloqué vers (${point.x}, ${point.z})`);
    previous = point;
  }
}

describe("Recherche de chemin", () => {
  // Sur la carte du jeu : l'arène, ses murs et les deux enclos de départ.

  it("va tout droit quand rien ne bloque", () => {
    const from = { x: -4, z: 0 };
    const to = { x: 4, z: 3 };
    assert.ok(hasClearPath(from, to, PLAYER_RADIUS + 0.3));
    assert.deepEqual(pathfinder.findPath(from, to), [to]);
  });

  it("contourne un mur de l'arène", () => {
    // Du fond de l'enclos de l'Aube au bord de la piste, à côté de sa porte : le mur de la piste est entre les deux.
    const from = { x: START_ZONES[0].x, z: START_ZONES[0].z };
    const to = { x: 9, z: 15 };
    assert.ok(!isInsideObstacle(from, 0.5) && !isInsideObstacle(to, 0.5));
    assert.ok(!hasClearPath(from, to, PLAYER_RADIUS));
    const path = pathfinder.findPath(from, to)!;
    assert.ok(path && path.length >= 2);
    assertWalkable(from, path);
    assert.deepEqual(path.at(-1), to);
  });

  it("relie les deux zones de départ", () => {
    const from = spawnPosition(START_ZONES[0], 0, 3);
    const to = spawnPosition(START_ZONES[1], 0, 3);
    const path = pathfinder.findPath(from, to)!;
    assert.ok(path, "aucun chemin trouvé");
    assertWalkable(from, path);
  });

  it("goes round an ice wall, from anywhere along it", () => {
    const at = { x: 0, z: 0 };
    const wall = { x1: at.x - 5, z1: at.z, x2: at.x + 5, z2: at.z, half: 0.4 };
    for (const x of [-5.4, -3, 0, 2, 5.4]) {
      const from = { x: at.x + x, z: at.z - 0.9 };
      const to = { x: at.x + x, z: at.z + 1.5 };
      assert.ok(hasClearPath(from, to, PLAYER_RADIUS + 0.3));
      const path = pathfinder.findPath(from, to, [wall])!;
      assert.ok(path && path.length >= 2);
      let previous: Position = from;
      for (const point of path) {
        assert.ok(!wallBlocks(previous, point, wall, PLAYER_RADIUS), JSON.stringify(point));
        previous = point;
      }
      assert.deepEqual(path.at(-1), to);
      assert.deepEqual(pathfinder.findPath(from, to), [to]);
    }
  });
});

describe("Conversion direction → commande", () => {
  it("oriente le personnage dans la direction voulue et le fait avancer", () => {
    const input = directionToInput({ x: 1, z: 0 });
    assert.ok(input.up && input.steer);
    assert.ok(Math.abs(input.yaw! - Math.PI / 2) < 1e-9);
  });

  it("la caméra libre du spectateur suit l'orientation de la caméra", () => {
    // Caméra tournée (yaw = 0) : "haut" de l'écran = +z, "droite" = +x.
    const up = inputToDirection({ up: true, down: false, left: false, right: false, yaw: 0 });
    const right = inputToDirection({ up: false, down: false, left: false, right: true, yaw: 0 });
    assert.ok(Math.abs(up.x) < 1e-9 && Math.abs(up.z - 1) < 1e-9);
    assert.ok(Math.abs(right.x - 1) < 1e-9 && Math.abs(right.z) < 1e-9);
  });
});
