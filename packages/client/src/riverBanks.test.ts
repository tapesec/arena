import assert from "node:assert/strict";
import { test } from "node:test";
import { GROUND_PAINT_RESOLUTION } from "@arena/shared";
import { BANK } from "./bankLighting";
import { GroundPaintGrid } from "./groundPaint";
import { bankProps, paintBanks, shoreDistance, waterCells } from "./riverBanks";

const LAYERS = ["flat-grass", "flat-grass-dark", "flat-path", "flat-earth", "flat-paving", "flat-stone", "flat-sand", "flat-water"];

// Carte de 20 m : une rivière de 4 m (x de 8 à 12 m depuis le bord ouest), l'Aube à l'ouest, le Crépuscule à l'est.
function setup() {
  const grid = new GroundPaintGrid(20, LAYERS);
  const side = grid.side;
  const banks = new Uint8Array(side * side);
  for (let c = 0; c < side * side; c++) {
    const x = (c % side) / GROUND_PAINT_RESOLUTION;
    const wet = x >= 8 && x < 12;
    if (wet) {
      grid.mix[1][c * 4 + 3] = 255;
      grid.mix[0][c * 4] = 0;
    }
    banks[c] = wet ? BANK.water : x < 8 ? BANK.aube : BANK.crepuscule;
  }
  return { grid, banks, side };
}

test("distance au bord : positive sur la terre, négative dans l'eau", () => {
  const { grid, side } = setup();
  const d = shoreDistance(waterCells(grid), side);
  const at = (xm: number) => d[10 * GROUND_PAINT_RESOLUTION * side + Math.floor(xm * GROUND_PAINT_RESOLUTION)];
  assert.ok(Math.abs(at(7) - 1) < 0.01, `terre à 1 m : ${at(7)}`);
  assert.ok(at(10) < -1.5, `milieu de l'eau : ${at(10)}`);
});

test("la berge se peint en sable à l'Aube et en terre au Crépuscule, pas loin de l'eau", () => {
  const { grid, banks, side } = setup();
  const d = shoreDistance(waterCells(grid), side);
  assert.ok(paintBanks(grid, banks, d, 1.5, 3));
  const row = 10 * GROUND_PAINT_RESOLUTION * side;
  const weight = (xm: number, layer: number) => grid.mix[layer >> 2][(row + Math.floor(xm * GROUND_PAINT_RESOLUTION)) * 4 + (layer & 3)];
  assert.ok(weight(7.6, 6) > 200, "sable au bord de l'Aube");
  assert.ok(weight(12.4, 3) > 200, "terre au bord du Crépuscule");
  assert.ok(weight(2, 0) > 250, "l'herbe loin de l'eau reste");
  assert.ok(weight(10, 7) > 250, "l'eau reste");
});

test("chaque berge a ses décors, sur l'eau ou au bord", () => {
  const { grid, banks, side } = setup();
  const d = shoreDistance(waterCells(grid), side);
  const props = bankProps(banks, d, side, 20, 11, () => true);
  const west = props.filter((p) => p.x < 0);
  const east = props.filter((p) => p.x > 0);
  assert.ok(west.length > 0 && east.length > 0, `${west.length} / ${east.length}`);
  assert.ok(west.every((p) => !p.shade), "rien d'assombri à l'Aube");
  assert.ok(props.filter((p) => p.floats).every((p) => p.x > -2 && p.x < 2), "les nénuphars sont sur l'eau");
  // Reproductible.
  assert.deepEqual(bankProps(banks, d, side, 20, 11, () => true), props);
});
