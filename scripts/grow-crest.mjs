// Grows what stands on top of a character's head (a crest, a topknot), without touching the skull under it: seen from
// above, the game's camera, hair modeled at its real size is too small.
// Usage: node scripts/grow-crest.mjs <aligned>.glb <out>.glb <from height> <full height> <up> <across>
//   from, full (meters, on the aligned model): where the growth starts and is whole; the skull must end about there.
//   up, across: factors on the height above <from>, and on the width and depth around the middle of the crest.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";

const [input, output, ...numbers] = process.argv.slice(2);
const [from, full, up, across] = numbers.map(Number);
if (!output || numbers.length !== 4 || [from, full, up, across].some((v) => !(v > 0)) || full <= from)
  throw new Error("Usage: node scripts/grow-crest.mjs <aligned>.glb <out>.glb <from height> <full height> <up> <across>");

const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(input);
const positions = [...new Set(doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).map((p) => p.getAttribute("POSITION")))];
const box = [Infinity, -Infinity, Infinity, -Infinity];
const above = [];
for (const accessor of positions)
  for (let i = 0; i < accessor.getCount(); i++) {
    const p = accessor.getElement(i, []);
    if (p[1] <= from) continue;
    above.push([accessor, i, p]);
    box[0] = Math.min(box[0], p[0]); box[1] = Math.max(box[1], p[0]);
    box[2] = Math.min(box[2], p[2]); box[3] = Math.max(box[3], p[2]);
  }
if (!above.length) throw new Error(`Nothing above ${from} m`);
const middle = [(box[0] + box[1]) / 2, (box[2] + box[3]) / 2];
let top = 0;
for (const [accessor, i, [x, y, z]] of above) {
  const t = Math.min(1, (y - from) / (full - from));
  const k = t * t * (3 - 2 * t);
  const wide = 1 + (across - 1) * k;
  const moved = [middle[0] + (x - middle[0]) * wide, from + (y - from) * (1 + (up - 1) * k), middle[1] + (z - middle[1]) * wide];
  top = Math.max(top, moved[1]);
  accessor.setElement(i, moved);
}
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(output, doc);
console.log(`${above.length} points above ${from} m, top at ${top.toFixed(2)} m`);
