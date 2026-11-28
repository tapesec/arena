import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodePaintWeights, encodePaintWeights } from "@arena/shared";
import { GroundPaintGrid, unionRect } from "./groundPaint";

const LAYERS = ["grass", "grass-dark", "dirt", "earth", "paving", "flagstone", "rock", "water"];
const sum = (weights: number[]) => weights.reduce((a, b) => a + b, 0);

describe("Peinture du sol", () => {
  it("une carte neuve est toute de la première couche", () => {
    const grid = new GroundPaintGrid(10, LAYERS);
    assert.deepEqual(grid.weightsAt(0, 0), [255, 0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(grid.weightsAt(-4.9, 4.9), [255, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("un pinceau dur à pleine force remplace la couche au centre, pas au-delà du rayon", () => {
    const grid = new GroundPaintGrid(10, LAYERS);
    grid.dab(0, 0, { layer: 5, radius: 1, hardness: 1, strength: 1 });
    assert.deepEqual(grid.weightsAt(0.1, 0.1), [0, 0, 0, 0, 0, 255, 0, 0]);
    assert.deepEqual(grid.weightsAt(1.6, 0), [255, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("un pinceau doux mélange, et la somme des poids reste 255", () => {
    const grid = new GroundPaintGrid(10, LAYERS);
    grid.dab(0, 0, { layer: 2, radius: 2, hardness: 0, strength: 0.5 });
    grid.dab(0.5, 0, { layer: 6, radius: 2, hardness: 0.3, strength: 0.7 });
    for (const [x, z] of [[0, 0], [1, 0.5], [-1.5, 0.2], [0.4, -1.2]]) {
      const weights = grid.weightsAt(x, z);
      assert.equal(sum(weights), 255, `somme en ${x}, ${z}`);
    }
    const middle = grid.weightsAt(0.1, 0.1);
    assert.ok(middle[2] > 0 && middle[6] > 0 && middle[0] > 0, "trois couches mêlées au centre");
  });

  it("le bord de la carte borne le pinceau", () => {
    const grid = new GroundPaintGrid(10, LAYERS);
    const rect = grid.dab(4.9, -4.9, { layer: 1, radius: 3, hardness: 1, strength: 1 });
    assert.deepEqual(rect && { x1: rect.x1, z0: rect.z0 }, { x1: grid.side, z0: 0 });
    assert.equal(grid.dab(20, 20, { layer: 1, radius: 1, hardness: 1, strength: 1 }), null);
  });

  it("une copie du rectangle rétablit les poids (annulation)", () => {
    const grid = new GroundPaintGrid(10, LAYERS);
    const start = grid.copyMix();
    const rect = unionRect(grid.dab(0, 0, { layer: 3, radius: 1.5, hardness: 0.5, strength: 1 }), grid.dab(1, 1, { layer: 4, radius: 1, hardness: 1, strength: 1 }))!;
    const before = grid.snapshot(rect, start);
    const after = grid.snapshot(rect);
    grid.restore(rect, before);
    assert.deepEqual(grid.mix, start);
    grid.restore(rect, after);
    assert.deepEqual(grid.weightsAt(1.1, 1.1), [0, 0, 0, 0, 255, 0, 0, 0]);
  });

  it("aller-retour par le fichier de carte", async () => {
    const grid = new GroundPaintGrid(12, LAYERS);
    grid.dab(-2, 3, { layer: 7, radius: 2.5, hardness: 0.2, strength: 0.8 });
    grid.dab(1, -1, { layer: 4, radius: 1, hardness: 1, strength: 1 });
    const saved = await grid.toMap();
    assert.deepEqual(saved.layers, LAYERS);
    assert.deepEqual((await GroundPaintGrid.fromMap(12, saved)).mix, grid.mix);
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

  it("distance aux sols nus : 0 dessus, en mètres autour", () => {
    const grid = new GroundPaintGrid(10, LAYERS);
    // Une bande de pavés (couche 4) de x = -1 à 1 : rien n'y pousse pour une végétation de la couche 0.
    grid.dab(0, 0, { layer: 4, radius: 1, hardness: 1, strength: 1 });
    const dist = grid.bareDistance([0]);
    assert.equal(dist[grid.cellAt(0.1, 0.1)], 0);
    const at3 = dist[grid.cellAt(3.1, 0.1)];
    assert.ok(Math.abs(at3 - 2) < 0.3, `${at3}`);
    assert.ok(dist[grid.cellAt(4.5, 4.5)] > dist[grid.cellAt(2, 0)]);
  });

  it("une force basse répétée finit par effacer les autres couches", () => {
    const grid = new GroundPaintGrid(10, LAYERS);
    for (let i = 0; i < 200; i++) grid.dab(0, 0, { layer: 2, radius: 1, hardness: 1, strength: 0.1 });
    assert.deepEqual(grid.weightsAt(0.1, 0.1), [0, 0, 255, 0, 0, 0, 0, 0]);
  });
});
