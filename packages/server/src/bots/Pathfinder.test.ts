import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARENA_MAP, PLAYER_RADIUS, START_ZONES, directionToInput, hasClearPath, inputToDirection, isInsideObstacle, spawnPosition, wallBlocks, type Position } from "@arena/shared";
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
  // Sur la carte du jeu : le château de l'Aube, et les deux zones de départ (de part et d'autre de la rivière).
  const castle = ARENA_MAP.objects.find((o) => o.asset === "tripo/Chateau_Aube")!;

  it("va tout droit quand rien ne bloque", () => {
    const from = spawnPosition(START_ZONES[0], 0, 8);
    const to = spawnPosition(START_ZONES[0], 1, 8);
    assert.ok(hasClearPath(from, to, PLAYER_RADIUS + 0.3));
    assert.deepEqual(pathfinder.findPath(from, to), [to]);
  });

  it("contourne le château", () => {
    const from = { x: castle.x - 20, z: castle.z };
    const to = { x: castle.x + 20, z: castle.z };
    assert.ok(!isInsideObstacle(from, 0.5) && !isInsideObstacle(to, 0.5));
    const path = pathfinder.findPath(from, to)!;
    assert.ok(path && path.length >= 2);
    assertWalkable(from, path);
    assert.deepEqual(path.at(-1), to);
  });

  it("relie les deux zones de départ", () => {
    const from = spawnPosition(START_ZONES[0], 0, 8);
    const to = spawnPosition(START_ZONES[1], 0, 8);
    const path = pathfinder.findPath(from, to)!;
    assert.ok(path, "aucun chemin trouvé");
    assertWalkable(from, path);
  });

  it("goes round an ice wall, from anywhere along it", () => {
    const at = spawnPosition(START_ZONES[0], 0, 8);
    const wall = { x1: at.x - 5, z1: at.z, x2: at.x + 5, z2: at.z, half: 0.4 };
    for (const x of [-5.4, -3, 0, 2, 5.4]) {
      const from = { x: at.x + x, z: at.z - 0.9 };
      const to = { x: at.x + x, z: at.z + 1.5 };
      if (!hasClearPath(from, to, PLAYER_RADIUS + 0.3)) continue;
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
