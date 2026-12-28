import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodePaintWeights, encodePaintWeights, GROUND_PAINT_LAYERS, GROUND_PAINT_RESOLUTION } from "@arena/shared";
import { GroundPaintGrid } from "./groundPaint";

const LAYERS = ["a", "b", "c", "d", "e", "f", "g", "h"];

describe("Peinture du sol", () => {
  it("lue du fichier de carte : le poids de chaque couche à sa place", async () => {
    const size = 10;
    const side = size * GROUND_PAINT_RESOLUTION;
    const planes = new Uint8Array(side * side * GROUND_PAINT_LAYERS);
    // Une seule case, en (3.1, -1.9) : 200 de la couche 5, 55 de la couche 2.
    const cell = Math.floor((-1.9 + 5) * GROUND_PAINT_RESOLUTION) * side + Math.floor((3.1 + 5) * GROUND_PAINT_RESOLUTION);
    planes[5 * side * side + cell] = 200;
    planes[2 * side * side + cell] = 55;
    const grid = await GroundPaintGrid.fromMap(size, { layers: LAYERS, data: await encodePaintWeights(planes) });
    assert.equal(grid.weightSum(3.1, -1.9, [5]), 200);
    assert.equal(grid.weightSum(3.1, -1.9, [2, 5]), 255);
    assert.equal(grid.weightSum(3.1, -1.9, [1, 6]), 0);
    // Ni la case voisine, ni la case en miroir, ni hors de la carte.
    assert.equal(grid.weightSum(3.4, -1.9, [2, 5]), 0);
    assert.equal(grid.weightSum(-1.9, 3.1, [2, 5]), 0);
    assert.equal(grid.weightSum(20, 0, [2, 5]), 0);
  });

  it("compression : carte peu peinte légère, longueur vérifiée", async () => {
    const planes = new Uint8Array(100_000);
    planes.fill(255, 0, 40_000);
    planes[50_000] = 7;
    const data = await encodePaintWeights(planes);
    assert.ok(data.length < 400, `${data.length} caractères`);
    assert.deepEqual(await decodePaintWeights(data, planes.length), planes);
    await assert.rejects(decodePaintWeights(data, planes.length + 1));
  });
});
