import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeBase64, encodeHeights, MAP_ZONE, WALK_NONE, WALK_RESOLUTION, type GameMap, type MapBox } from "./gameMap";
import { MapGeometry, STEP_UP } from "./mapGeometry";

// Carte de 20 m, sol plat à 0 ; une rivière (x de -1 à 1) peinte en eau, un pont qui la franchit à z de -2 à 2 (tablier à
// 0.5 m, parapets à 1.5 m sur ses bords z = ±2), un mur qui bloque tout en x = 6 (boîte de 4 m de long, 3 m de haut),
// une haie qui ne bloque que le passage en x = -6, et un drapeau qui ne bloque que la vue en z = 6.
function testMap(): GameMap {
  const size = 20;
  const side = size + 1;
  const zones = new Uint8Array(side * side);
  for (let iz = 0; iz < side; iz++) for (let ix = 0; ix < side; ix++) if (Math.abs(ix - 10) <= 1) zones[iz * side + ix] = MAP_ZONE.water;
  // Pont : de x = -3 à 3, z = -2 à 2.
  const width = 6 * WALK_RESOLUTION;
  const depth = 4 * WALK_RESOLUTION;
  const deck = new Int16Array(width * depth);
  for (let j = 0; j < depth; j++)
    for (let i = 0; i < width; i++) {
      const parapet = j === 0 || j === depth - 1;
      deck[j * width + i] = parapet ? 150 : 50;
    }
  const box = (x: number, z: number, hx: number, hz: number, top: number, move: boolean, sight: boolean): MapBox => ({
    x,
    z,
    ry: 0,
    minX: -hx,
    maxX: hx,
    minZ: -hz,
    maxZ: hz,
    bottom: 0,
    top,
    move,
    sight,
  });
  return {
    version: 2,
    name: "test",
    size,
    waterLevel: -10,
    heights: encodeHeights(new Float32Array(side * side)),
    paint: { layers: ["flat-grass"], data: "" },
    zones: encodeBase64(zones),
    starts: [
      { x: -8, z: -8, radius: 2, name: "A" },
      { x: 8, z: 8, radius: 2, name: "B" },
    ],
    play: {
      boxes: [box(6, 0, 0.3, 2, 3, true, true), box(-6, 0, 0.3, 2, 1.2, true, false), box(0, 6, 0.2, 0.2, 4, false, true)],
      walk: [{ x: -3, z: -2, width, depth, heights: encodeBase64(new Uint8Array(deck.buffer)) }],
    },
    objects: [],
  };
}

const geo = new MapGeometry(testMap());

test("sol : le relief, ou le tablier du pont", () => {
  assert.equal(geo.ground(5, 5), 0);
  assert.equal(geo.ground(0, 0), 0.5);
  assert.equal(geo.walkTop(5, 5), null);
});

test("eau : dans la rivière, pas sur le pont", () => {
  assert.equal(geo.water(0, 6), true);
  assert.equal(geo.water(0, 0), false);
  assert.equal(geo.water(5, 6), false);
});

test("un mur arrête le passage, une haie aussi, un drapeau non", () => {
  const stopped = geo.move({ x: 4, z: 0 }, { x: 8, z: 0 }, 0.5);
  assert.ok(stopped.x <= 6 - 0.3 - 0.5 + 1e-6, `devant le mur : ${stopped.x}`);
  const hedge = geo.move({ x: -4, z: 0 }, { x: -8, z: 0 }, 0.5);
  assert.ok(hedge.x >= -6 + 0.3 + 0.5 - 1e-6);
  const flag = geo.move({ x: 0, z: 4 }, { x: 0, z: 8 }, 0.1);
  assert.ok(Math.abs(flag.z - 8) < 0.5, `le drapeau ne gêne pas : ${flag.z}`);
});

test("on monte sur le pont par son bout, pas par-dessus le parapet", () => {
  // Le long du pont (x), sur le tablier : on passe.
  const along = geo.move({ x: -5, z: 0 }, { x: 5, z: 0 }, 0.3);
  assert.ok(along.x > 4.9, `traversée : ${along.x}`);
  // Depuis la rivière vers le pont (z) : le parapet (1.5 m) est trop haut.
  const across = geo.move({ x: 0, z: 4 }, { x: 0, z: 0 }, 0.3);
  assert.ok(across.z > 2 - 0.01, `arrêté par le parapet : ${across.z}`);
  assert.ok(1.5 - 0 > STEP_UP);
});

test("ligne de vue : coupée par le mur et le drapeau, pas par la haie basse", () => {
  assert.equal(geo.hasLineOfSight({ x: 3, z: 0 }, { x: 9, z: 0 }), false);
  assert.equal(geo.hasLineOfSight({ x: -3, z: 0.5 }, { x: -9, z: 0.5 }), true);
  assert.equal(geo.hasLineOfSight({ x: 0, z: 3 }, { x: 0, z: 9 }), false);
  assert.equal(geo.hasLineOfSight({ x: 3, z: -6 }, { x: 9, z: -6 }), true);
});

test("chemin dégagé et cases bloquées (bots)", () => {
  assert.equal(geo.clearPath({ x: 3, z: 0 }, { x: 9, z: 0 }, 0.5), false);
  assert.equal(geo.clearPath({ x: 3, z: -6 }, { x: 9, z: -6 }, 0.5), true);
  assert.equal(geo.blocked({ x: 6, z: 0 }, 0.5), true);
  assert.equal(geo.blocked({ x: 6, z: 5 }, 0.5), false);
  assert.equal(geo.clearPath({ x: 0, z: 4 }, { x: 0, z: 0 }, 0.3), false, "parapet");
});

test("la carte garde les personnages", () => {
  const out = geo.move({ x: 9, z: -8 }, { x: 15, z: -8 }, 0.5);
  assert.ok(out.x <= 9.5 + 1e-9);
  assert.equal(WALK_NONE, -32768);
});
