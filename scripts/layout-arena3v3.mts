// First layout of the 3v3 sky arena (packages/shared/src/maps/arene3v3.json): the map at its size, sand inside the
// arena, and the structure pieces of scripts/build-arena-kit.py placed all the way round, in mirror on both halves
// (pale stone on the side of Dawn, tinted to dark slate on the side of Dusk).
// It REPLACES the map file: run it only to start the layout again, never on a map retouched in the editor. The map
// has no game geometry (MapPlay) until it is saved from the editor.
// Usage: npx tsx scripts/layout-arena3v3.mts
import { readFileSync, writeFileSync } from "node:fs";
import { encodeBase64, encodeHeights, encodePaintWeights, formatGameMap, GROUND_PAINT_LAYERS, GROUND_PAINT_RESOLUTION, NO_WATER, paintSide } from "../packages/shared/src/gameMap";
import type { GameMap, MapCollision, MapObject } from "../packages/shared/src/gameMap";

const FILE = "packages/shared/src/maps/arene3v3.json";
const SIZE = 56;
// Sizes of the pieces: keep in step with scripts/build-arena-kit.py.
const TRACK = 12;
const SEATS = 12.4;
const OUTER = 16;
const OUTER_END = 16.6;
const STRAIGHT = 2.5;
const SEGMENT = 15;
// The arena is a stadium along z: two half circles centered at z = ±STRAIGHT, joined by straight sides.
// The pillars stand taller than the outer wall.
const PILLAR_SCALE = 1.3;
const DUSK_TINT = "#756c9e";
const LAYERS = ["flat-grass", "flat-grass-dark", "flat-path", "flat-earth", "flat-paving", "flat-stone", "flat-sand", "flat-water"];

const catalog = JSON.parse(readFileSync("packages/client/src/mapCatalog.json", "utf8")) as { items: { id: string; collision: MapCollision }[] };
const round = (value: number) => Math.round(value * 1000) / 1000;
const objects: MapObject[] = [];

// A piece whose inner edge stands at (x, z), looking outwards along this angle (degrees from north, towards east).
function place(name: string, x: number, z: number, outwards: number, scale = 1) {
  // The pillars bear the emblem of their half: the sun to the north (Dawn), the moon to the south (Dusk).
  if (name === "Pilier") name = z > 0 ? "Pilier_Aube" : "Pilier_Crepuscule";
  // So do the gates.
  if (name.startsWith("Porte_Piste")) name += z > 0 ? "_Aube" : "_Crepuscule";
  const asset = `arena-kit/${name}`;
  const item = catalog.items.find((entry) => entry.id === asset);
  if (!item) throw new Error(`unknown piece: ${asset}`);
  const object: MapObject = { id: `a${objects.length + 1}`, asset, x: round(x), y: 0, z: round(z), ry: round(((outwards + 180) * Math.PI) / 180), scale, collision: item.collision };
  // The half of Dusk (second start, south).
  if (z < 0 && !name.startsWith("Auvent")) object.tint = DUSK_TINT;
  objects.push(object);
}

// A piece on a half circle (north: 1, south: -1), at this radius and angle from the axis of the arena.
function onEnd(name: string, end: 1 | -1, radius: number, angle: number, scale = 1) {
  const outwards = end === 1 ? angle : angle + 180;
  const radians = (outwards * Math.PI) / 180;
  place(name, Math.sin(radians) * radius, end * STRAIGHT + Math.cos(radians) * radius, outwards, scale);
}

for (const end of [1, -1] as const) {
  // The two pieces in the axis give way to the starting pen.
  for (let angle = -90 + SEGMENT / 2; angle < 90; angle += SEGMENT) {
    if (Math.abs(angle) < SEGMENT) continue;
    onEnd("Mur_Piste_Courbe", end, TRACK, angle);
    onEnd("Gradin_Courbe", end, SEATS, angle);
    onEnd("Mur_Exterieur_Courbe", end, OUTER, angle);
  }
  // Tall arcades on the outer wall behind each camp: four arches on each side of the pen, centered between the
  // pillar beside the pen (at SEGMENT) and the one at the start of the long side (at 90 degrees).
  for (const side of [1, -1]) {
    const middle = (SEGMENT + 90) / 2;
    for (let i = 0; i < 4; i++) {
      const angle = side * (middle + (i - 1.5) * SEGMENT);
      onEnd("Arcade_Courbe", end, OUTER, angle);
      // An awning hangs from each arch, its cloth in the two colors of the camp in turn.
      const cloth = end === 1 ? ["Auvent_Blanc", "Auvent_Or"] : ["Auvent_Violet", "Auvent_Bleu"];
      onEnd(cloth[i % 2], end, OUTER, angle);
    }
  }
  onEnd("Enclos_Depart", end, TRACK, 0);
  // The portcullis and the gantry it is hauled up in: one group, and only the grille stops the passage (while down).
  // lift: GRILLE_LIFT and GRILLE_CAP of scripts/build-arena-kit.py.
  const group = end === 1 ? "grille-aube" : "grille-crepuscule";
  onEnd("Grille_Enclos", end, TRACK + 0.1, 0);
  Object.assign(objects[objects.length - 1], { group, lift: { height: 2.2, cap: 5.05 } });
  onEnd("Portique_Grille", end, TRACK + 0.1, 0);
  Object.assign(objects[objects.length - 1], { group, collision: "none", winch: 2 });
  for (const angle of [-SEGMENT, SEGMENT]) onEnd("Pilier", end, OUTER_END + 0.3, angle, PILLAR_SCALE);
  for (const angle of [-52.5, 52.5]) onEnd("Escalier_Gradin", end, SEATS, angle);
  // Straight sides: one piece of each kind per quarter.
  for (const side of [1, -1]) {
    const z = (end * STRAIGHT) / 2;
    // A gate under the seating in the middle of each long side: its two halves, the opening towards the middle.
    place(end * side === 1 ? "Porte_Piste_A" : "Porte_Piste_B", side * TRACK, z, side * 90);
    // Two straight pieces side by side: the second is the "_B" one, whose stones carry on from the first.
    const second = end * side === 1 ? "" : "_B";
    place(`Gradin_Droit${second}`, side * SEATS, z, side * 90);
    // And a gate to the outside through the outer wall, between the two tall pillars, in line with the first.
    place(end * side === 1 ? "Porte_Exterieure_A" : "Porte_Exterieure_B", side * OUTER, z, side * 90);
    place("Pilier", side * (OUTER_END + 0.3), end * STRAIGHT, side * 90, PILLAR_SCALE);
  }
}

// Ground: sand inside the arena, paving under the seating, stone around.
const cells = paintSide({ size: SIZE });
const planes = new Uint8Array(cells * cells * GROUND_PAINT_LAYERS);
for (let iz = 0; iz < cells; iz++) {
  for (let ix = 0; ix < cells; ix++) {
    const x = -SIZE / 2 + (ix + 0.5) / GROUND_PAINT_RESOLUTION;
    const z = -SIZE / 2 + (iz + 0.5) / GROUND_PAINT_RESOLUTION;
    // Distance to the axis of the stadium.
    const distance = Math.hypot(x, Math.max(0, Math.abs(z) - STRAIGHT));
    const layer = LAYERS.indexOf(distance < TRACK ? "flat-sand" : distance < OUTER_END ? "flat-paving" : "flat-stone");
    planes[layer * cells * cells + iz * cells + ix] = 255;
  }
}

const side = SIZE + 1;
// Starts in the pens, in mirror: the first (Dawn) to the north.
const start = STRAIGHT + (TRACK + OUTER) / 2;
const map: GameMap = {
  version: 2,
  name: "Arène 3v3",
  size: SIZE,
  skyArena: true,
  waterLevel: NO_WATER,
  heights: encodeHeights(new Float32Array(side * side)),
  paint: { layers: LAYERS, data: await encodePaintWeights(planes) },
  zones: encodeBase64(new Uint8Array(side * side)),
  starts: [
    { x: 0, z: start, radius: 1.8, name: "Enclos de l'Aube" },
    { x: 0, z: -start, radius: 1.8, name: "Enclos du Crépuscule" },
  ],
  play: { boxes: [], walk: [] },
  objects,
};
writeFileSync(FILE, formatGameMap(map));
console.log(`${FILE}: ${SIZE} m, ${objects.length} pieces`);
