import assert from "node:assert/strict";
import { test } from "node:test";
import { BANK } from "./bankLighting";
import { GROUND_PAINT_RESOLUTION } from "@arena/shared";
import { extendPaint, nearestEdge, RIM_WIDTH, rimHeight, rimPaintWeight, rimProps, type RimEdge } from "./mapRim";

const HALF = 75;
// Bord plat à 1 m ; la rivière sort au sud entre x = -5 et 5 ; l'est est au Crépuscule.
const edge: RimEdge = {
  height: () => 1,
  wet: (cx, cz) => (cz <= -HALF + 0.01 && Math.abs(cx) < 5 ? 1 : 0),
  bank: (cx) => (cx > 0 ? BANK.crepuscule : BANK.aube),
  // Un chemin sort au nord entre x = 20 et 24.
  path: (cx, cz) => (cz >= HALF - 0.01 && cx > 20 && cx < 24 ? { share: 1, layer: 4 } : { share: 0, layer: -1 }),
};

test("la couronne prolonge le bord puis remonte en collines", () => {
  assert.equal(nearestEdge(10, 0, HALF).d, 0);
  assert.ok(Math.abs(rimHeight(HALF + 0.5, 0, HALF, edge, 1) - 1) < 0.2, "au bord : la hauteur du bord");
  assert.ok(rimHeight(HALF + RIM_WIDTH - 2, 30, HALF, edge, 1) > 4, "au fond : des collines");
});

test("là où la rivière sort, la couronne reste basse et sans arbres, puis la rivière se perd entre les collines", () => {
  assert.equal(rimHeight(0, -HALF - 6, HALF, edge, 1), 1);
  assert.ok(rimHeight(0, -HALF - 36, HALF, edge, 1) > 3, "au fond, la colline referme le lit");
  const props = rimProps(HALF, edge, 3);
  assert.ok(props.length > 100);
  // Seuls les rochers de la limite, juste au-delà du bord ; aucun arbre dans le lit.
  assert.ok(!props.some((p) => p.z < -HALF - 3 && p.z > -HALF - 10 && Math.abs(p.x) < 4), "rien dans le lit de la rivière");
  assert.ok(!props.some((p) => p.z < -HALF && p.z > -HALF - 10 && Math.abs(p.x) < 4 && /Tree/.test(p.asset)), "aucun arbre dans le lit");
});

test("un chemin qui sort continue sans arbres, et des rochers marquent la limite dans l'eau", () => {
  const props = rimProps(HALF, edge, 3);
  assert.ok(!props.some((p) => p.z > HALF && p.z < HALF + 12 && p.x > 20.5 && p.x < 23.5), "le chemin reste dégagé");
  const rocks = props.filter((p) => p.z < -HALF && p.z > -HALF - 3 && Math.abs(p.x) < 5);
  assert.ok(rocks.length >= 3, `rochers au bord de l'eau : ${rocks.length}`);
});

test("la peinture du bord se prolonge dans la couronne puis s'efface vers le fond", () => {
  const layers = ["flat-grass", "flat-grass-dark", "flat-path", "flat-earth", "flat-paving", "flat-stone", "flat-sand", "flat-water"];
  const side = 2 * HALF * GROUND_PAINT_RESOLUTION;
  const mix: [Uint8Array, Uint8Array] = [new Uint8Array(side * side * 4), new Uint8Array(side * side * 4)];
  for (let c = 0; c < side * side; c++) {
    const x = (c % side) / GROUND_PAINT_RESOLUTION - HALF;
    const z = Math.floor(c / side) / GROUND_PAINT_RESOLUTION - HALF;
    // Pavés au nord (x de 20 à 24), eau au sud (|x| < 5), herbe ailleurs.
    if (z > HALF - 5 && x > 20 && x < 24) mix[1][c * 4] = 255;
    else if (z < -HALF + 5 && Math.abs(x) < 5) mix[1][c * 4 + 3] = 255;
    else mix[0][c * 4] = 255;
  }
  const paint = extendPaint(mix, 2 * HALF, layers, RIM_WIDTH, edge, 1);
  assert.equal(paint.size, 2 * HALF + 2 * RIM_WIDTH);
  assert.equal(rimPaintWeight(paint, 22, 10, [4]), 0, "dans la carte : la peinture d'origine (herbe)");
  assert.equal(rimPaintWeight(paint, 22, HALF - 1, [4]), 255);
  assert.ok(rimPaintWeight(paint, 22, HALF + 5, [4]) > 200, "le chemin continue");
  assert.equal(rimPaintWeight(paint, 22, HALF + 35, [4]), 0, "puis se perd");
  assert.ok(rimPaintWeight(paint, 0, -HALF - 4, [7]) > 200, "l'eau sort");
  assert.equal(rimPaintWeight(paint, 0, -HALF - 30, [7]), 0);
  assert.ok(rimPaintWeight(paint, HALF + 30, 0, [1]) > 200, "au loin au Crépuscule : herbe sombre");
  assert.equal(rimPaintWeight(paint, -HALF - 30, 0, [1]), 0, "à l'Aube : herbe");
});

test("la forêt suit la rive du bord le plus proche", () => {
  const props = rimProps(HALF, edge, 3);
  const east = props.filter((p) => p.x > HALF + 5 && Math.abs(p.z) < 40);
  const west = props.filter((p) => p.x < -HALF - 5 && Math.abs(p.z) < 40);
  assert.ok(east.length && east.every((p) => !p.asset.includes("Oak") && !p.asset.includes("Maple")));
  assert.ok(west.length && west.every((p) => !p.asset.includes("Dead") && !p.asset.includes("Gnarled")));
  assert.deepEqual(rimProps(HALF, edge, 3), props);
});
