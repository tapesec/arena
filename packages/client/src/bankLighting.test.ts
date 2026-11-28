import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BANK, bankAt, computeBanks } from "./bankLighting";
import { GroundPaintGrid } from "./groundPaint";

const LAYERS = ["flat-grass", "flat-grass-dark", "flat-path", "flat-earth", "flat-paving", "flat-stone", "flat-sand", "flat-water"];

describe("Rives", () => {
  it("une rivière peinte de bord à bord sépare l'Aube du Crépuscule", () => {
    const grid = new GroundPaintGrid(20, LAYERS);
    for (let z = -10; z <= 10; z += 0.5) grid.dab(0, z, { layer: 7, radius: 1.5, hardness: 1, strength: 1 });
    const banks = computeBanks(grid, { x: -6, z: 0 });
    assert.equal(bankAt(banks, 20, -6, 3), BANK.aube);
    assert.equal(bankAt(banks, 20, 6, -3), BANK.crepuscule);
    assert.equal(bankAt(banks, 20, 0, 0), BANK.water);
  });

  it("sans rivière, toute la terre est à l'Aube", () => {
    const banks = computeBanks(new GroundPaintGrid(10, LAYERS), { x: 0, z: 0 });
    assert.ok(banks.every((b) => b === BANK.aube));
  });
});
