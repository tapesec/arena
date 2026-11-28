import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ARENA_MAP, terrainHeight, testArenaMap, useArena, VISION_RANGE, type MapBox } from "@arena/shared";
import { computeTeamVisibility, type VisibilityUnit } from "./visibility";

const unit = (id: string, team: number, x: number, z: number, alive = true): VisibilityUnit => ({ id, team, x, z, alive });

// Carte de test : plate, une maison de 8 × 8 m (3 m de haut) en (14, 14), un muret bas (0.8 m) en x = -10, et une
// colline de 4 m en (30, -30).
const box = (x: number, z: number, hx: number, hz: number, top: number): MapBox => ({
  x,
  z,
  ry: 0,
  minX: -hx,
  maxX: hx,
  minZ: -hz,
  maxZ: hz,
  bottom: 0,
  top,
  move: true,
  sight: true,
});
const hill = (x: number, z: number) => Math.max(0, 4 - Math.hypot(x - 30, z - 30 * -1) / 3);
useArena(testArenaMap({ height: hill, boxes: [box(14, 14, 4, 4, 3), box(-10, 0, 0.3, 5, 0.8)] }));

describe("Brouillard de guerre", () => {
  it("une équipe voit toujours ses membres, même éloignés", () => {
    const seen = computeTeamVisibility([unit("a", 0, -40, -40), unit("b", 0, 40, 40)]);
    assert.deepEqual([...seen.get(0)!].sort(), ["a", "b"]);
  });

  it("un ennemi est vu à portée de vue, pas au-delà", () => {
    const seen = computeTeamVisibility([unit("a", 0, -40, 40), unit("near", 1, -40 + VISION_RANGE - 1, 40), unit("far", 1, -40 + VISION_RANGE + 1, 40)]);
    assert.ok(seen.get(0)!.has("near"));
    assert.ok(!seen.get(0)!.has("far"));
  });

  it("une maison entre les deux bloque la vue, un muret bas non", () => {
    const behindHouse = computeTeamVisibility([unit("a", 0, 8, 14), unit("e", 1, 20, 14)]);
    assert.ok(!behindHouse.get(0)!.has("e"));
    const overWall = computeTeamVisibility([unit("a", 0, -14, 0), unit("e", 1, -6, 0)]);
    assert.ok(overWall.get(0)!.has("e"));
  });

  it("un allié mort ne fournit plus de vision", () => {
    const seen = computeTeamVisibility([unit("mort", 0, 5, 0, false), unit("vivant", 0, -40, -40), unit("e", 1, 5, 5)]);
    assert.ok(!seen.get(0)!.has("e"));
  });
});

describe("Relief", () => {
  it("une colline cache un ennemi placé derrière, pas depuis son sommet", () => {
    assert.ok(terrainHeight(30, -30) > 3.9);
    const hidden = computeTeamVisibility([unit("a", 0, 30, -48), unit("e", 1, 30, -12)]);
    assert.ok(!hidden.get(0)!.has("e"));
    const fromTop = computeTeamVisibility([unit("a", 0, 30, -30), unit("e", 1, 30, -12)]);
    assert.ok(fromTop.get(0)!.has("e"));
  });

  it("le sol de la carte du jeu est celui de l'éditeur", () => {
    assert.equal(ARENA_MAP.size, 150);
  });
});
