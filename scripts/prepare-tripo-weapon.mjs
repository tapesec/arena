// Turns a Tripo Studio export of a held prop (meshopt GLB) into a weapon of the appearance editor, held the way the game
// holds weapons (scripts/prepare-appearance-lab.mjs, the "Twilight Rift" pack): blade or head up the model's +Y, grip
// at the origin, real size in meters. Glowing embers in the texture (saturated orange) become an emissive map, so
// they glow like the ember watchers' heads.
//
// Usage: node scripts/prepare-tripo-weapon.mjs <tripo export>.glb <out>.glb <hammer|shield> [size in meters] [flip]
//   hammer: the longest axis becomes +Y, the head (the wider end) up, the whole length = size (default 0.95), the grip
//           at 18% of the length from the bottom of the haft.
//   shield: the thinnest axis becomes Z, the face looking along -Z (as the Hearthfold shields), the width = size
//           (default 0.75), centred on the origin, its back at the origin.
import { readFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, flatten } from "@gltf-transform/functions";
import sharp from "sharp";

const [source, out, kind, ...rest] = process.argv.slice(2);
// "flip": the shield's face the other way (its side is read from the sign of a nearly flat axis: check it in the editor).
const flip = rest.includes("flip");
const sizeArg = rest.find((a) => a !== "flip");
if (!source || !out || !["hammer", "shield"].includes(kind)) {
  throw new Error("usage: node scripts/prepare-tripo-weapon.mjs <in>.glb <out>.glb <hammer|shield> [size]");
}
const size = Number(sizeArg ?? (kind === "hammer" ? 0.95 : 0.75));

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
if (kind === "hammer") {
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
  Z = norm([0, 0, 1].map((v, k) => v - Y[2] * Y[k]));
  X = norm(cross(Y, Z));
} else {
  // Tripo models the face towards +Z; our shields (as the Hearthfold ones) show it along -Z.
  Z = dot(axes[2], [0, 0, 1]) >= 0 ? axes[2].map((v) => -v) : axes[2];
  if (flip) Z = Z.map((v) => -v);
  const up = [0, 1, 0];
  Y = norm(up.map((v, k) => v - dot(up, Z) * Z[k]));
  X = norm(cross(Y, Z));
}
const local = (p) => [dot(p, X), dot(p, Y), dot(p, Z)];
const placed = points.map(local);
const min = [0, 1, 2].map((k) => Math.min(...placed.map((p) => p[k])));
const max = [0, 1, 2].map((k) => Math.max(...placed.map((p) => p[k])));
let scale, offset;
if (kind === "hammer") {
  scale = size / (max[1] - min[1]);
  // The haft's axis: the middle of the points in the lower 40% of the length.
  const haft = placed.filter((p) => p[1] < min[1] + 0.4 * (max[1] - min[1]));
  const cx = haft.reduce((s, p) => s + p[0], 0) / haft.length;
  const cz = haft.reduce((s, p) => s + p[2], 0) / haft.length;
  offset = [-cx, -(min[1] + 0.18 * (max[1] - min[1])), -cz];
} else {
  scale = size / Math.max(max[0] - min[0], max[1] - min[1]);
  offset = [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -max[2]];
}
const finalPoint = (p) => local(p).map((v, k) => (v + offset[k]) * scale);

// Bake: new positions and normals in each primitive (once, even if a mesh is shared), every node back to identity.
const baked = new Set();
for (const node of meshNodes) {
  const m = node.getWorldMatrix();
  for (const prim of node.getMesh().listPrimitives()) {
    if (baked.has(prim)) continue;
    baked.add(prim);
    const pos = prim.getAttribute("POSITION");
    for (let i = 0; i < pos.getCount(); i++) pos.setElement(i, finalPoint(transform(m, pos.getElement(i, []))));
    const normal = prim.getAttribute("NORMAL");
    if (normal) for (let i = 0; i < normal.getCount(); i++) normal.setElement(i, norm(local(rotate(m, normal.getElement(i, [])))));
  }
}
for (const node of root.listNodes()) {
  node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
}

// Embers: the saturated orange of the base colour, kept as the emissive map (black elsewhere).
for (const material of root.listMaterials()) {
  material.setDoubleSided(true);
  const texture = material.getBaseColorTexture();
  if (!texture) continue;
  const { data, info } = await sharp(Buffer.from(texture.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const glow = Buffer.alloc(info.width * info.height * 3);
  let lit = 0;
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const ember = r > 150 && r - b > 100 && g < 0.85 * r && b < 0.45 * r;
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
const sizeOut = [0, 1, 2].map((k) => ((max[k] - min[k]) * scale).toFixed(2));
console.log(`${kind} ${out}: ${sizeOut.join(" x ")} m (x y z)`);
