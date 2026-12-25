// Finishes the blade of a sword made by Tripo (prepare-tripo-weapon.mjs, staff, haft): Tripo makes it as thick as it is
// wide, and turned any way. Its flat goes in the plane of the game's swords (guard and edge along x), the outside of its
// curve towards +x (the knuckles), and it is thinned.
//
// Usage: node scripts/flatten-blade.mjs <in>.glb <out>.glb from=<meters above the grip where the blade starts> thick=<meters>
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";

const [input, output, ...options] = process.argv.slice(2);
const option = (name) => Number(options.find((o) => o.startsWith(`${name}=`))?.slice(name.length + 1));
const from = option("from"), thick = option("thick");
if (!output || Number.isNaN(from) || !(thick > 0)) throw new Error("Usage: flatten-blade.mjs <in> <out> from=<m> thick=<m>");

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
const all = (name) => prims.flatMap((p) => Array.from({ length: p.getAttribute(name).getCount() }, (_, i) => p.getAttribute(name).getElement(i, [])));
const blade = all("POSITION").filter((p) => p[1] > from);
const mean = (list, k) => list.reduce((s, p) => s + p[k], 0) / list.length;
// The direction the blade is bent in: from its foot to its tip.
const top = Math.max(...blade.map((p) => p[1]));
const part = (a, b) => blade.filter((p) => p[1] >= from + a * (top - from) && p[1] <= from + b * (top - from));
const bend = [0, 2].map((k) => mean(part(0.9, 1), k) - mean(part(0, 0.15), k));
const length = Math.hypot(...bend);
const [bx, bz] = bend.map((v) => v / length);
// That direction becomes -x.
const turn = ([x, y, z]) => [-(x * bx + z * bz), y, -(-x * bz + z * bx)];
const flat = blade.map(turn).map((p) => p[2]).sort((a, b) => a - b);
const width = flat.at(-1) - flat[0], middle = (flat.at(-1) + flat[0]) / 2;
const eased = (y) => { const t = Math.min(1, Math.max(0, (y - from) / 0.03 + 1)); return t * t * (3 - 2 * t); };
for (const prim of prims) {
  const position = prim.getAttribute("POSITION"), normal = prim.getAttribute("NORMAL");
  for (let i = 0; i < position.getCount(); i++) {
    const p = turn(position.getElement(i, []));
    const e = eased(p[1]), f = 1 + (thick / width - 1) * e;
    position.setElement(i, [p[0], p[1], middle * (1 - e) * (1 - f) + p[2] * f]);
    if (!normal) continue;
    const n = turn(normal.getElement(i, []));
    n[2] /= f;
    const l = Math.hypot(...n) || 1;
    normal.setElement(i, n.map((v) => v / l));
  }
}
await io.write(output, doc);
console.log(`blade ${(width * 100).toFixed(1)} -> ${(thick * 100).toFixed(1)} cm thick, bent ${(length * 100).toFixed(0)} cm over ${((top - from) * 100).toFixed(0)} cm`);
