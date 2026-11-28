import assert from "node:assert/strict";
import { test } from "node:test";
import { digRiverBed, MAX_DEPTH, riverField } from "./riverWater";

// Carte de 20 m : une rivière de 7 m de large (x de 7 à 13) qui la traverse du nord au sud, sol plat à 0.
const SIDE = 21;
const flat = () => new Float32Array(SIDE * SIDE);
const inRiver = (ix: number) => ix >= 7 && ix <= 13;

test("la profondeur va des chevilles au bord aux genoux au milieu", () => {
  const field = riverField(flat(), SIDE, (ix) => inRiver(ix));
  const at = (ix: number) => field.depth[10 * SIDE + ix];
  assert.equal(at(5), 0);
  assert.ok(Math.abs(at(7) - 0.12) < 1e-6, `bord : ${at(7)}`);
  assert.ok(Math.abs(at(10) - MAX_DEPTH) < 1e-6, `milieu : ${at(10)}`);
  assert.ok(at(8) > at(7) && at(9) >= at(8));
});

test("la surface prolonge le sol des berges", () => {
  const heights = flat();
  for (let i = 0; i < heights.length; i++) heights[i] = 1.2;
  const field = riverField(heights, SIDE, (ix) => inRiver(ix));
  assert.ok(Math.abs(field.surface[10 * SIDE + 10] - 1.2) < 1e-4);
});

test("creuser le lit abaisse l'eau, pas la terre, et ne creuse pas deux fois", () => {
  const heights = flat();
  const field = riverField(heights, SIDE, (ix) => inRiver(ix));
  assert.ok(digRiverBed(heights, field) > 0);
  assert.equal(heights[10 * SIDE + 5], 0);
  assert.ok(Math.abs(heights[10 * SIDE + 10] + MAX_DEPTH) < 1e-6);
  // Recalculé sur le sol creusé : la surface reste celle des berges, rien de plus à creuser.
  const again = riverField(heights, SIDE, (ix) => inRiver(ix));
  assert.ok(Math.abs(again.surface[10 * SIDE + 10]) < 1e-4);
  assert.equal(digRiverBed(heights, again), 0);
});

test("chaque point d'eau connaît la terre la plus proche (pour sa rive)", () => {
  const field = riverField(flat(), SIDE, (ix) => inRiver(ix));
  const left = field.nearestLand[10 * SIDE + 8] % SIDE;
  const right = field.nearestLand[10 * SIDE + 12] % SIDE;
  assert.ok(left < 7, `gauche : ${left}`);
  assert.ok(right > 13, `droite : ${right}`);
});
