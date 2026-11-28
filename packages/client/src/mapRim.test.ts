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
};

test("la couronne prolonge le bord puis remonte en collines", () => {
  assert.equal(nearestEdge(10, 0, HALF).d, 0);
  assert.ok(Math.abs(rimHeight(HALF + 0.5, 0, HALF, edge, 1) - 1) < 0.2, "au bord : la hauteur du bord");
  assert.ok(rimHeight(HALF + RIM_WIDTH - 2, 30, HALF, edge, 1) > 4, "au fond : des collines");
});

test("là où la rivière sort, la couronne reste basse et sans arbres", () => {
  assert.equal(rimHeight(0, -HALF - 20, HALF, edge, 1), 1);
  const props = rimProps(HALF, edge, 3);
  assert.ok(props.length > 100);
  assert.ok(!props.some((p) => p.z < -HALF && Math.abs(p.x) < 4), "rien dans le lit de la rivière");
});

test("la forêt suit la rive du bord le plus proche", () => {
  const props = rimProps(HALF, edge, 3);
  const east = props.filter((p) => p.x > HALF + 5 && Math.abs(p.z) < 40);
  const west = props.filter((p) => p.x < -HALF - 5 && Math.abs(p.z) < 40);
  assert.ok(east.length && east.every((p) => !p.asset.includes("Oak") && !p.asset.includes("Maple")));
  assert.ok(west.length && west.every((p) => !p.asset.includes("Dead") && !p.asset.includes("Gnarled")));
  assert.deepEqual(rimProps(HALF, edge, 3), props);
});
