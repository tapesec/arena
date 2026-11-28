import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GroundPaintGrid } from "./groundPaint";
import { paintPath, pathProps, polylineDistance } from "./pathTrace";

const LAYERS = ["flat-grass", "flat-grass-dark", "flat-path", "flat-earth", "flat-paving", "flat-stone", "flat-sand", "flat-water"];
const line = [{ x: -15, z: 0 }, { x: 15, z: 0 }];

describe("Tracé de chemin", () => {
  it("distance à une ligne brisée", () => {
    assert.equal(polylineDistance(line, 0, 3), 3);
    assert.equal(polylineDistance(line, 18, 4), 5);
    assert.equal(polylineDistance([{ x: 0, z: 0 }, { x: 0, z: 10 }, { x: 10, z: 10 }], 5, 7), 3);
  });

  it("Aube : pavés au milieu, l'herbe intacte loin du chemin, poids toujours à 255", () => {
    const grid = new GroundPaintGrid(40, LAYERS);
    assert.ok(paintPath(grid, line, "aube", 4, 1));
    assert.ok(grid.weightsAt(0.1, 0.1)[4] > 200, "pavés au centre");
    assert.deepEqual(grid.weightsAt(0.1, 8), [255, 0, 0, 0, 0, 0, 0, 0]);
    for (const [x, z] of [[0, 2.2], [3, -2.6], [-7, 3.1]]) assert.equal(grid.weightsAt(x, z).reduce((a, b) => a + b, 0), 255);
  });

  it("Crépuscule : dalles et trous de terre, l'eau n'est pas recouverte", () => {
    const grid = new GroundPaintGrid(40, LAYERS);
    // Une rivière (eau) en travers du chemin.
    grid.dab(0, 0, { layer: 7, radius: 2, hardness: 1, strength: 1 });
    paintPath(grid, line, "crepuscule", 4, 2);
    assert.equal(grid.weightsAt(0.1, 0.1)[7], 255, "l'eau reste");
    let stone = 0;
    let earth = 0;
    for (let x = -14; x <= 14; x += 0.5) {
      const w = grid.weightsAt(x, 0.3);
      if (w[5] > 127) stone++;
      if (w[3] > 127) earth++;
    }
    assert.ok(stone > 10 && earth > 0, `${stone} dalles, ${earth} trous`);
  });

  it("décors : de chaque côté, hors du chemin, reproductibles", () => {
    const props = pathProps(line, "aube", 4, 7);
    assert.deepEqual(pathProps(line, "aube", 4, 7), props);
    assert.ok(props.length >= 3 && props.length <= 9, `${props.length} décors`);
    for (const p of props) assert.ok(Math.abs(p.z) >= 2.9 && Math.abs(p.z) <= 4.2, `${p.asset} à ${p.z}`);
    assert.ok(props.some((p) => p.z > 0) && props.some((p) => p.z < 0));
    // Coude serré : aucun décor sur le chemin.
    const bend = [{ x: -10, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 20 }, { x: -8, z: 2 }];
    for (const p of pathProps(bend, "crepuscule", 4, 3, 0.5)) assert.ok(polylineDistance(bend, p.x, p.z) >= 2.8, `${p.asset} sur le chemin`);
    // Plus d'espace, moins de décors.
    assert.ok(pathProps(line, "crepuscule", 4, 7, 2.5).length < pathProps(line, "crepuscule", 4, 7, 1).length);
  });
});
