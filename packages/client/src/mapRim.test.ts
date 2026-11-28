import assert from "node:assert/strict";
import { test } from "node:test";
import { BANK } from "./bankLighting";
import { nearestEdge, RIM_WIDTH, rimHeight, rimProps, type RimEdge } from "./mapRim";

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

test("la forêt suit la rive du bord le plus proche", () => {
  const props = rimProps(HALF, edge, 3);
  const east = props.filter((p) => p.x > HALF + 5 && Math.abs(p.z) < 40);
  const west = props.filter((p) => p.x < -HALF - 5 && Math.abs(p.z) < 40);
  assert.ok(east.length && east.every((p) => !p.asset.includes("Oak") && !p.asset.includes("Maple")));
  assert.ok(west.length && west.every((p) => !p.asset.includes("Dead") && !p.asset.includes("Gnarled")));
  assert.deepEqual(rimProps(HALF, edge, 3), props);
});
