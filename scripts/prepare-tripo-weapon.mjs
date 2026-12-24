// Turns a Tripo Studio export of a held prop (meshopt GLB) into a weapon of the appearance editor, held the way the game
// holds weapons (scripts/prepare-appearance-lab.mjs, the "Twilight Rift" pack): blade or head up the model's +Y, grip
// at the origin, real size in meters. Glowing embers in the texture (saturated orange) become an emissive map, so
// they glow like the ember watchers' heads; for a staff, the
// saturated blue-violet of its crystal.
//
// Usage: node scripts/prepare-tripo-weapon.mjs <tripo export>.glb <out>.glb <hammer|shield|staff|ladle> [size in meters] [flip] [stretch=A:B:F]... [grip=G] [depth=D]
//   hammer: the longest axis becomes +Y, the head (the wider end) up, the whole length = size (default 0.95), the grip
//           at 18% of the length from the bottom of the haft (or at grip=G; stretch works too, as for a staff).
//   shield: the thinnest axis becomes Z, the face looking along -Z (as the Hearthfold shields), the width = size
//           (default 0.75), centred on the origin, its back at the origin. depth: its thickness in meters (Tripo makes
//           them too thick; default: as generated).
//   staff:  as the hammer, the whole length = size (default 1.58, as the game's staffs). stretch: the part of the shaft
//           from A to B (0 bottom, 1 top, as generated) made F times as long, for a longer shaft under the same head;
//           grip: where it is held (0 to 1, as generated, default 0.4).
//   ladle:  the haft (not the longest axis: it leaves the bowl at an angle) becomes +Y, the bowl up it, its opening
//           turned towards +Z; the whole length = size, the grip as a staff's. Prints the bowl's middle.
//   haft (staff, hammer): the haft itself upright, when a lopsided head makes the whole lean.
//   noglow: nothing glows (gold passes for embers).
//   turning=H: what is above that height (0 to 1, once made) becomes a part of its own, named "turning", its origin on
//           the haft's axis: the game turns it (see TURNING_HEADS in wornLights.ts).
// Dusk Priest's ladle: ladle 0.95 grip=0.3
// Dusk Arcanist's staff: staff 1.58 stretch=0.14:0.31:1.9 stretch=0.485:0.55:1.6 grip=0.4
import { readFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, flatten } from "@gltf-transform/functions";
import sharp from "sharp";

const [source, out, kind, ...rest] = process.argv.slice(2);
// "flip": the shield's face the other way (its side is read from the sign of a nearly flat axis: check it in the editor).
const flip = rest.includes("flip");
const upright = rest.includes("haft");
const noglow = rest.includes("noglow");
const turning = Number(rest.find((a) => a.startsWith("turning="))?.slice(8) ?? 0);
const sizeArg = rest.find((a) => /^[\d.]+$/.test(a));
const stretches = rest.filter((a) => a.startsWith("stretch=")).map((a) => a.slice(8).split(":").map(Number));
const grip = Number(rest.find((a) => a.startsWith("grip="))?.slice(5) ?? (kind === "staff" ? 0.4 : kind === "ladle" ? 0.3 : 0.18));
const depthArg = rest.find((a) => a.startsWith("depth="));
const depth = depthArg && Number(depthArg.slice(6));
if (depthArg && !(depth > 0)) throw new Error("depth is in meters, above 0");
if (depthArg && kind !== "shield") throw new Error("depth is for a shield");
const unknown = rest.find((a) => !["flip", "haft", "noglow"].includes(a) && a !== sizeArg && a !== depthArg && !/^(stretch=[\d.]+:[\d.]+:[\d.]+|(grip|turning)=[\d.]+)$/.test(a));
if (unknown) throw new Error(`unknown option: ${unknown}`);
const size = Number(sizeArg ?? ({ hammer: 0.95, shield: 0.75, staff: 1.58, ladle: 0.95 })[kind]);
if (!(size > 0)) throw new Error(`size: ${sizeArg}`);
if (stretches.some(([a, b, f]) => !(a >= 0 && a < b && b <= 1 && f > 0))) throw new Error("stretch=A:B:F needs 0 <= A < B <= 1 and F > 0");
if (!(grip >= 0 && grip <= 1)) throw new Error("grip is from 0 to 1");
if (kind === "shield" && rest.some((a) => /^(stretch|grip)=/.test(a))) throw new Error("stretch and grip are not for a shield");
if (!source || !out || !["hammer", "shield", "staff", "ladle"].includes(kind)) {
  throw new Error("usage: node scripts/prepare-tripo-weapon.mjs <in>.glb <out>.glb <hammer|shield|staff|ladle> [size] [flip] [stretch=A:B:F]... [grip=G] [depth=D]");
}

const decoderSource = readFileSync(new URL("../node_modules/@babylonjs/core/assets/meshopt/meshopt_decoder.js", import.meta.url), "utf8");
const MeshoptDecoder = new Function(`${decoderSource}; return MeshoptDecoder;`)();
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, sharp });
const doc = await io.read(source);
for (const ext of doc.getRoot().listExtensionsUsed()) if (ext.extensionName === "EXT_meshopt_compression") ext.dispose();
await doc.transform(dequantize(), flatten());

// Every mesh node with its world matrix, then the positions in world space.
const root = doc.getRoot();
const meshNodes = root.listNodes().filter((n) => n.getMesh());
const transform = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];
const rotate = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]];
const points = [];
for (const node of meshNodes) {
  const m = node.getWorldMatrix();
  for (const prim of node.getMesh().listPrimitives()) {
    const pos = prim.getAttribute("POSITION");
    for (let i = 0; i < pos.getCount(); i++) points.push(transform(m, pos.getElement(i, [])));
  }
}

// Principal axes (covariance, eigenvectors by power iteration with deflation).
const mean = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
const cov = [0, 1, 2].map((a) => [0, 1, 2].map((b) => points.reduce((s, p) => s + (p[a] - mean[a]) * (p[b] - mean[b]), 0) / points.length));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => a.map((v) => v / Math.hypot(...a));
const axes = [];
let matrix = cov.map((row) => [...row]);
for (let k = 0; k < 2; k++) {
  let v = norm([1, 0.7, 0.3].map((x, i) => x + i * 0.1));
  for (let it = 0; it < 200; it++) v = norm([0, 1, 2].map((r) => dot(matrix[r], v)));
  const lambda = dot(v, [0, 1, 2].map((r) => dot(matrix[r], v)));
  axes.push(v);
  matrix = matrix.map((row, r) => row.map((x, c) => x - lambda * v[r] * v[c]));
}
axes.push(norm(cross(axes[0], axes[1])));

let X, Y, Z;
if (kind !== "shield") {
  Y = axes[0];
  // The head is the end whose points spread most across the haft.
  const along = points.map((p) => dot(p, Y));
  const [lo, hi] = [Math.min(...along), Math.max(...along)];
  const spread = (from, to) => {
    const ring = points.filter((p, i) => along[i] >= from && along[i] <= to);
    const c = [0, 1, 2].map((k) => ring.reduce((s, p) => s + p[k], 0) / ring.length);
    return ring.reduce((s, p) => s + Math.hypot(...p.map((v, k) => v - c[k] - dot(p.map((w, j) => w - c[j]), Y) * Y[k])), 0) / ring.length;
  };
  const band = (hi - lo) * 0.2;
  if (spread(lo, lo + band) > spread(hi - band, hi)) Y = Y.map((v) => -v);
  // Keep the turn about the haft as Tripo modelled it: the source +Z, made perpendicular to the haft.
  let side = [0, 0, 1];
  if (kind === "ladle" || upright) {
    // The haft alone: the line through the middles of two slices of it, away from the bowl.
    const at = points.map((p) => dot(p, Y));
    const [low, high] = [Math.min(...at), Math.max(...at)];
    const middle = (from, to) => {
      const slice = points.filter((_, i) => at[i] >= low + from * (high - low) && at[i] <= low + to * (high - low));
      return [0, 1, 2].map((k) => slice.reduce((s, p) => s + p[k], 0) / slice.length);
    };
    const [a, b] = [middle(0.12, 0.25), middle(0.4, 0.55)];
    Y = norm(b.map((v, k) => v - a[k]));
    // Tripo keeps it as in the picture: the bowl open towards the sky.
    if (kind === "ladle") side = [0, 1, 0];
  }
  Z = norm(side.map((v, k) => v - dot(side, Y) * Y[k]));
  X = norm(cross(Y, Z));
} else {
  // Tripo models the face towards +Z; our shields (as the Hearthfold ones) show it along -Z.
  Z = dot(axes[2], [0, 0, 1]) >= 0 ? axes[2].map((v) => -v) : axes[2];
  if (flip) Z = Z.map((v) => -v);
  const up = [0, 1, 0];
  Y = norm(up.map((v, k) => v - dot(up, Z) * Z[k]));
  X = norm(cross(Y, Z));
}
const turned = (p) => [dot(p, X), dot(p, Y), dot(p, Z)];
// The stretched parts of a staff's shaft push up all that is above them.
const heights = points.map((p) => dot(p, Y));
const [bottom, top] = [Math.min(...heights), Math.max(...heights)];
const stretched = (y) => y + stretches.reduce((s, [a, b, f]) => s + (f - 1) * Math.min(Math.max(y - (bottom + a * (top - bottom)), 0), (b - a) * (top - bottom)), 0);
// How much the shaft is stretched at a height: its normals lean away from Y by as much.
const stretchAt = (y) => stretches.reduce((f, [a, b, by]) => (y > bottom + a * (top - bottom) && y < bottom + b * (top - bottom) ? f * by : f), 1);
const local = (p) => {
  const [x, y, z] = turned(p);
  return [x, stretched(y), z];
};
const placed = points.map(local);
const min = [0, 1, 2].map((k) => Math.min(...placed.map((p) => p[k])));
const max = [0, 1, 2].map((k) => Math.max(...placed.map((p) => p[k])));
let scale, offset;
if (kind !== "shield") {
  scale = size / (max[1] - min[1]);
  // The haft's axis: the middle of the points in the lower 40% of the length.
  const haft = placed.filter((p) => p[1] < min[1] + 0.4 * (max[1] - min[1]));
  const cx = haft.reduce((s, p) => s + p[0], 0) / haft.length;
  const cz = haft.reduce((s, p) => s + p[2], 0) / haft.length;
  offset = [-cx, -stretched(bottom + grip * (top - bottom)), -cz];
} else {
  scale = size / Math.max(max[0] - min[0], max[1] - min[1]);
  offset = [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -max[2]];
}
// A shield made thinner: squeezed along Z (its normals lean towards Z by as much).
const flat = depth ? depth / ((max[2] - min[2]) * scale) : 1;
const finalPoint = (p) => local(p).map((v, k) => (v + offset[k]) * scale * (k === 2 ? flat : 1));

// Bake: new positions and normals in each primitive (once, even if a mesh is shared), every node back to identity.
const baked = new Set();
for (const node of meshNodes) {
  const m = node.getWorldMatrix();
  for (const prim of node.getMesh().listPrimitives()) {
    if (baked.has(prim)) continue;
    baked.add(prim);
    const pos = prim.getAttribute("POSITION");
    const normal = prim.getAttribute("NORMAL");
    for (let i = 0; i < pos.getCount(); i++) {
      const point = transform(m, pos.getElement(i, []));
      pos.setElement(i, finalPoint(point));
      if (!normal) continue;
      const [x, y, z] = turned(rotate(m, normal.getElement(i, [])));
      normal.setElement(i, norm([x, y / stretchAt(dot(point, Y)), z / flat]));
    }
  }
}
for (const node of root.listNodes()) {
  node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
}

// The part that turns: its faces taken out of the whole, around the haft's axis.
if (turning) {
  for (const node of meshNodes) {
    for (const prim of [...node.getMesh().listPrimitives()]) {
      const pos = prim.getAttribute("POSITION");
      const all = Array.from({ length: pos.getCount() }, (_, i) => pos.getElement(i, [])[1]);
      const [low, high] = [Math.min(...all), Math.max(...all)];
      const from = low + turning * (high - low);
      const index = prim.getIndices().getArray();
      const [still, moving] = [[], []];
      for (let i = 0; i < index.length; i += 3) (Math.min(all[index[i]], all[index[i + 1]], all[index[i + 2]]) >= from ? moving : still).push(index[i], index[i + 1], index[i + 2]);
      const own = new Map([...new Set(moving)].map((v, i) => [v, i]));
      const part = doc.createPrimitive().setMaterial(prim.getMaterial());
      const buffer = root.listBuffers()[0];
      for (const name of prim.listSemantics()) {
        const source = prim.getAttribute(name);
        const array = new Float32Array(own.size * source.getElementSize());
        for (const [v, i] of own) {
          const value = source.getElement(v, []);
          if (name === "POSITION") value[1] -= from;
          array.set(value, i * source.getElementSize());
        }
        part.setAttribute(name, doc.createAccessor().setType(source.getType()).setArray(array).setBuffer(buffer));
      }
      part.setIndices(doc.createAccessor().setType("SCALAR").setArray(new Uint32Array(moving.map((v) => own.get(v)))).setBuffer(buffer));
      prim.setIndices(doc.createAccessor().setType("SCALAR").setArray(new Uint32Array(still)).setBuffer(buffer));
      const head = doc.createNode("turning").setMesh(doc.createMesh("turning").addPrimitive(part)).setTranslation([0, from, 0]);
      root.listScenes()[0].addChild(head);
      console.log(`turning: ${moving.length / 3} faces of ${index.length / 3}, from ${from.toFixed(3)} m above the grip`);
    }
  }
}

// Embers: the saturated orange of the base colour, kept as the emissive map (black elsewhere).
for (const material of root.listMaterials()) {
  material.setDoubleSided(true);
  if (noglow) continue;
  const texture = material.getBaseColorTexture();
  if (!texture) continue;
  const { data, info } = await sharp(Buffer.from(texture.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const glow = Buffer.alloc(info.width * info.height * 3);
  let lit = 0;
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const ember = kind === "staff" ? b > 150 && b - r > 25 && b - g > 12 : r > 150 && r - b > 100 && g < 0.85 * r && b < 0.45 * r;
    if (!ember) continue;
    glow[j] = r;
    glow[j + 1] = g;
    glow[j + 2] = b;
    lit++;
  }
  const png = await sharp(glow, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
  const emissive = doc.createTexture("embers").setImage(new Uint8Array(png)).setMimeType("image/png");
  material.setEmissiveTexture(emissive).setEmissiveFactor([1, 1, 1]);
  const info2 = material.getBaseColorTextureInfo();
  if (info2) material.getEmissiveTextureInfo().setTexCoord(info2.getTexCoord());
  console.log(`${material.getName()}: ${((100 * lit) / (info.width * info.height)).toFixed(1)}% of the texture glows`);
}

await io.write(out, doc);
const sizeOut = [0, 1, 2].map((k) => ((max[k] - min[k]) * scale * (k === 2 ? flat : 1)).toFixed(2));
if (kind === "ladle") {
  const bowl = placed.filter((p) => p[1] > max[1] - 0.3 * (max[1] - min[1])).map((p) => p.map((v, k) => (v + offset[k]) * scale));
  const mid = [0, 1, 2].map((k) => (Math.min(...bowl.map((p) => p[k])) + Math.max(...bowl.map((p) => p[k]))) / 2);
  console.log(`bowl around ${mid.map((v) => v.toFixed(3)).join(" ")}, up to ${Math.max(...bowl.map((p) => p[2])).toFixed(3)} on its open side`);
}
console.log(`${kind} ${out}: ${sizeOut.join(" x ")} m (x y z)`);
