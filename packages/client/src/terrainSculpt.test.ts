import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HeightGrid, MAX_HEIGHT, RAISE_SPEED } from "./terrainSculpt";
import { unionRect } from "./groundPaint";

const flat = (size: number) => new HeightGrid(size, new Float32Array((size + 1) * (size + 1)));
// Hauteur au point de grille le plus proche de (x, z).
const at = (grid: HeightGrid, x: number, z: number) => grid.heightAt(Math.round(x + grid.half), Math.round(z + grid.half));

describe("Modelage du relief", () => {
  it("monter élève le centre au rythme voulu, rien hors du rayon", () => {
    const grid = flat(20);
    grid.sculpt(0, 0, { mode: "raise", radius: 3, hardness: 1, strength: 1 }, 0.5);
    assert.ok(Math.abs(at(grid, 0, 0) - RAISE_SPEED * 0.5) < 1e-5);
    assert.equal(at(grid, 4, 0), 0);
  });

  it("creuser abaisse, et la hauteur reste bornée", () => {
    const grid = flat(20);
    grid.sculpt(0, 0, { mode: "lower", radius: 2, hardness: 1, strength: 1 }, 0.2);
    assert.ok(at(grid, 0, 0) < 0);
    for (let i = 0; i < 100; i++) grid.sculpt(0, 0, { mode: "raise", radius: 2, hardness: 1, strength: 1 }, 1);
    assert.equal(at(grid, 0, 0), MAX_HEIGHT);
  });

  it("aplanir ramène vers la hauteur visée", () => {
    const grid = flat(20);
    grid.sculpt(0, 0, { mode: "raise", radius: 5, hardness: 0.2, strength: 1 }, 1);
    for (let i = 0; i < 30; i++) grid.sculpt(0, 0, { mode: "flatten", radius: 5, hardness: 1, strength: 1 }, 0.1, 1.5);
    for (const [x, z] of [[0, 0], [2, 1], [-3, 2]]) assert.ok(Math.abs(at(grid, x, z) - 1.5) < 0.01, `${x}, ${z}`);
  });

  it("adoucir réduit une marche", () => {
    const grid = flat(20);
    for (let iz = 0; iz <= 20; iz++) for (let ix = 10; ix <= 20; ix++) grid.heights[iz * 21 + ix] = 4;
    const before = Math.abs(at(grid, 0, 0) - at(grid, -1, 0));
    for (let i = 0; i < 10; i++) grid.sculpt(0, 0, { mode: "smooth", radius: 4, hardness: 1, strength: 1 }, 0.1);
    assert.ok(Math.abs(at(grid, 0, 0) - at(grid, -1, 0)) < before / 2);
  });

  it("une copie du rectangle rétablit le relief (annulation)", () => {
    const grid = flat(20);
    const start = grid.heights.slice();
    const rect = unionRect(
      grid.sculpt(-2, 0, { mode: "raise", radius: 3, hardness: 0.5, strength: 1 }, 0.3),
      grid.sculpt(9.8, 9.8, { mode: "lower", radius: 3, hardness: 0.5, strength: 1 }, 0.3),
    )!;
    const before = grid.snapshot(rect, start);
    const after = grid.snapshot(rect);
    grid.restore(rect, before);
    assert.deepEqual(grid.heights, start);
    grid.restore(rect, after);
    assert.ok(at(grid, -2, 0) > 0);
  });
});
