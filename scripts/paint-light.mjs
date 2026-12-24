// Paints light into a character's texture, as Riot does for League of Legends (Tripo's textures are soft and flat):
// the hollows darker and colder, the edges lighter, what faces the sky lighter than what faces the ground, and the whole
// lighter from the feet up to the head, where the eye must go. The game's own lighting still applies on top.
// What glows (the texels of the emissive map) is left as it is. Run it last, on the model ready for the game.
// Usage: node scripts/paint-light.mjs <in>.glb <out>.glb [texture=<glb>] [size=1024] [hollow=0.85] [edge=1.4] [sky=0.4] [feet=0.6] [head=1.4] [detail=2.2] [gain=1] [vertex]
//   texture: a file with the same unwrap (a Tripo export) whose sharper color map is painted instead of the model's;
//   hollow, edge, sky, detail: strengths (0: none); feet, head: brightness at the bottom and at the top; gain: overall (1: as bright on the whole as before);
//   vertex: for the models colored from a palette (flat colors, no unwrap of their own):
//   the light goes into the colors of their vertices, which multiply the palette's.
import { readFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTTextureWebP } from "@gltf-transform/extensions";
import sharp from "sharp";
import { eachTexel } from "./texels.mjs";

const [input, output, ...options] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: node scripts/paint-light.mjs <in>.glb <out>.glb [texture=<glb>] [size=] [hollow=] [edge=] [sky=] [feet=] [head=] [detail=] [gain=] [vertex]");
const set = { size: 1024, hollow: 0.85, edge: 1.4, sky: 0.4, feet: 0.6, head: 1.4, detail: 2.2, gain: 1 };
let from;
let vertex = false;
for (const o of options) {
  if (o === "vertex") {
    vertex = true;
    continue;
  }
  const [name, value] = [o.slice(0, o.indexOf("=")), o.slice(o.indexOf("=") + 1)];
  if (name === "texture") from = value;
  else if (name in set && value && Number(value) >= 0) set[name] = Number(value);
  else throw new Error(`Unknown option: ${o}`);
}

const decoderSource = readFileSync(new URL("../node_modules/@babylonjs/core/assets/meshopt/meshopt_decoder.js", import.meta.url), "utf8");
const MeshoptDecoder = new Function(`${decoderSource}; return MeshoptDecoder;`)();
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(input);
const withColor = (d) => d.getRoot().listMaterials().filter((m) => m.getBaseColorTexture());
const [material, ...others] = withColor(doc);
if (!material || others.length) throw new Error("One material with a color map expected");
const colors = from ? withColor(await io.read(from))[0]?.getBaseColorTexture() : material.getBaseColorTexture();
if (!colors) throw new Error(`No color map in ${from}`);
const { data, info } = await sharp(Buffer.from(colors.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width, height } = info;
const emissive = material.getEmissiveTexture();
const glow = emissive && (await sharp(Buffer.from(emissive.getImage())).resize(width, height, { fit: "fill" }).removeAlpha().raw().toBuffer());

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

// The surface, its vertices welded by place (the unwrap splits them).
const points = [], uvs = [], faces = [], parts = [], welded = new Map(), places = [], placeOf = [];
for (const mesh of doc.getRoot().listMeshes()) {
  for (const primitive of mesh.listPrimitives()) {
    if (primitive.getMaterial() !== material) continue;
    const [at, uv, start] = [primitive.getAttribute("POSITION"), primitive.getAttribute("TEXCOORD_0"), points.length];
    parts.push([primitive, start]);
    for (let v = 0; v < at.getCount(); v++) {
      const p = at.getElement(v, []);
      const key = p.map((x) => Math.round(x * 2000)).join();
      if (!welded.has(key)) { welded.set(key, places.length); places.push(p); }
      placeOf.push(welded.get(key));
      points.push(p);
      uvs.push(uv.getElement(v, []));
    }
    const indices = primitive.getIndices().getArray();
    for (let i = 0; i < indices.length; i += 3) faces.push([indices[i] + start, indices[i + 1] + start, indices[i + 2] + start]);
  }
}
const normals = places.map(() => [0, 0, 0]);
const near = places.map(() => new Set());
for (const face of faces) {
  const [a, b, c] = face.map((v) => placeOf[v]);
  const n = cross(sub(places[b], places[a]), sub(places[c], places[a]));
  for (const v of [a, b, c]) for (let k = 0; k < 3; k++) normals[v][k] += n[k];
  for (const [v, w] of [[a, b], [b, c], [c, a]]) { near[v].add(w); near[w].add(v); }
}
normals.forEach((n, v) => (normals[v] = unit(n)));

// How open each place is (1: in the open, 0: enclosed): rays towards the outside, against the faces within REACH.
const REACH = 0.35, RAYS = 40, CELL = 0.07;
const grid = new Map();
const cell = (p) => p.map((v) => Math.floor(v / CELL));
faces.forEach((face, f) => {
  const corners = face.map((v) => places[placeOf[v]]);
  const [lo, hi] = [Math.min, Math.max].map((m) => cell([0, 1, 2].map((k) => m(...corners.map((c) => c[k])))));
  for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
    const key = `${x},${y},${z}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(f);
  }
});
const triangles = faces.map((face) => { const [a, b, c] = face.map((v) => places[placeOf[v]]); return [a, sub(b, a), sub(c, a)]; });
function distance(origin, way) {
  let last = "";
  for (let t = 0; t < REACH; t += CELL / 2) {
    const key = cell(origin.map((v, k) => v + way[k] * t)).join();
    if (key === last) continue;
    last = key;
    let best = Infinity;
    for (const f of grid.get(key) ?? []) {
      const [a, e1, e2] = triangles[f];
      const h = cross(way, e2), d = dot(e1, h);
      if (Math.abs(d) < 1e-12) continue;
      const s = sub(origin, a), u = dot(s, h) / d;
      if (u < 0 || u > 1) continue;
      const q = cross(s, e1), v = dot(way, q) / d;
      if (v < 0 || u + v > 1) continue;
      const at = dot(e2, q) / d;
      if (at > 1e-4 && at < best) best = at;
    }
    if (best < REACH) return best;
  }
  return Infinity;
}
const sphere = Array.from({ length: RAYS }, (_, i) => { const y = 1 - (2 * i + 1) / RAYS, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
let open = places.map((p, v) => {
  const n = normals[v], origin = p.map((x, k) => x + n[k] * 0.004);
  let free = 0;
  for (const s of sphere) {
    const way = unit(s.map((x, k) => x + n[k] * 1.001));
    free += Math.min(1, distance(origin, way) / REACH);
  }
  return free / RAYS;
});
// How sharp the edge is there (positive: an edge, negative: a crease).
let ridge = places.map((p, v) => {
  let sum = 0;
  for (const w of near[v]) sum -= dot(normals[v], unit(sub(places[w], p)));
  return near[v].size ? sum / near[v].size : 0;
});
const soften = (values) => values.map((x, v) => { let s = x * 2, n = 2; for (const w of near[v]) { s += values[w]; n++; } return s / n; });
open = soften(open);
ridge = soften(ridge);

// The light of each place: what its color is multiplied by, and how much in a hollow it is.
const [low, high] = places.reduce(([a, b], p) => [Math.min(a, p[1]), Math.max(b, p[1])], [Infinity, -Infinity]);
const tones = places.map((p, v) => {
  const shut = clamp((0.85 - open[v]) / 0.6);
  const edge = clamp(ridge[v] * 2.2 - 0.12);
  const crease = clamp(-ridge[v] * 2.2 - 0.05);
  const h = clamp((p[1] - low) / ((high - low) * 0.85));
  const dark = clamp(shut + crease * 0.6) * set.hollow;
  return [(1 - dark) * (1 + edge * set.edge) * (1 + normals[v][1] * set.sky) * (set.feet + (set.head - set.feet) * h * h * (3 - 2 * h)), dark];
});
// The hollows turn to blue as they darken, never to black.
const COLD = [-0.12, -0.02, 0.22];
if (vertex) {
  const area = triangles.map(([, e1, e2]) => Math.hypot(...cross(e1, e2)) / 2);
  const total = area.reduce((a, b) => a + b, 0);
  const was = faces.reduce((sum, face, f) => sum + (area[f] * face.reduce((a, v) => a + tones[placeOf[v]][0], 0)) / 3, 0) / total;
  const gain = set.gain / was;
  for (const [primitive, start] of parts) {
    const light = new Float32Array(primitive.getAttribute("POSITION").getCount() * 3);
    for (let v = 0; v * 3 < light.length; v++) {
      const [tone, dark] = tones[placeOf[start + v]];
      // As in a texture, a light color comes close to white without burning out (the colors multiply in linear light).
      const texel = [0, 1].map((k) => Math.min([width, height][k] - 1, Math.floor((uvs[start + v][k] - Math.floor(uvs[start + v][k])) * [width, height][k])));
      const most = (Math.max(...data.subarray((texel[1] * width + texel[0]) * 3, (texel[1] * width + texel[0]) * 3 + 3)) / 255) ** 2.2;
      const by = tone * gain > 1 ? (tone * gain) / (1 + (tone * gain - 1) * most) : tone * gain;
      COLD.forEach((c, k) => (light[v * 3 + k] = by * (1 + dark * c)));
    }
    primitive.setAttribute("COLOR_0", doc.createAccessor().setType("VEC3").setArray(light).setBuffer(doc.getRoot().listBuffers()[0]));
  }
  await io.write(output, doc);
  console.log(`${output}: ${places.length} places painted on the vertices, as bright with a gain of ${gain.toFixed(2)}`);
  process.exit(0);
}

// Painted by place, over every face.
const covered = new Uint8Array(width * height);
const shade = new Float32Array(width * height).fill(1);
const cold = new Float32Array(width * height);
const island = new Int32Array(width * height).fill(-1);
const parent = points.map((_, i) => i);
const top = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
for (const [a, b, c] of faces) { parent[top(a)] = top(b); parent[top(b)] = top(c); }
for (const face of faces) {
  const values = face.map((v) => tones[placeOf[v]]);
  // Some unwraps go past the edges of the texture, which then repeats: painted in every tile they reach.
  const spots = face.map((v) => uvs[v]);
  const tiles = [0, 1].map((k) => [Math.floor(Math.min(...spots.map((c) => c[k])) + 1e-6), Math.ceil(Math.max(...spots.map((c) => c[k])) - 1e-6)]);
  for (let u = tiles[0][0]; u < Math.max(tiles[0][1], tiles[0][0] + 1); u++) for (let v = tiles[1][0]; v < Math.max(tiles[1][1], tiles[1][0] + 1); v++) eachTexel(spots.map((c) => [c[0] - u, c[1] - v]), width, height, 0.1, (o, s, t, r) => {
    const inside = Math.min(s, t, r) >= 0;
    if (!inside && covered[o]) return;
    if (inside) covered[o] = 1;
    shade[o] = values[0][0] * s + values[1][0] * t + values[2][0] * r;
    cold[o] = values[0][1] * s + values[1][1] * t + values[2][1] * r;
    island[o] = top(face[0]);
  });
}

// The details Tripo painted, drawn harder: each patch apart (its neighbours in the texture are elsewhere on the body).
const boxes = new Map();
for (let o = 0; o < island.length; o++) {
  if (island[o] < 0) continue;
  const [x, y] = [o % width, Math.floor(o / width)];
  const b = boxes.get(island[o]);
  if (!b) boxes.set(island[o], [x, y, x, y]);
  else { b[0] = Math.min(b[0], x); b[2] = Math.max(b[2], x); b[1] = Math.min(b[1], y); b[3] = Math.max(b[3], y); }
}
const light = new Float32Array(width * height);
for (let o = 0; o < light.length; o++) light[o] = 0.3 * data[o * 3] + 0.59 * data[o * 3 + 1] + 0.11 * data[o * 3 + 2];
const drawn = new Float32Array(width * height);
const unitPixel = width / 1024;
for (const [id, [x0, y0, x1, y1]] of boxes) {
  const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
  if (w < 4 || h < 4) continue;
  const own = new Uint8Array(w * h), lit = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y + y0) * width + x + x0;
    if (island[o] !== id) continue;
    own[y * w + x] = 255;
    lit[y * w + x] = light[o];
  }
  const raw = { raw: { width: w, height: h, channels: 1 } };
  const blur = (image, sigma) => sharp(image, raw).blur(sigma).extractChannel(0).raw().toBuffer();
  for (const [sigma, strength] of [[1.1 * unitPixel, 1.1], [6 * unitPixel, 0.55]]) {
    const [soft, share] = await Promise.all([blur(lit, sigma), blur(own, sigma)]);
    for (let i = 0; i < own.length; i++) {
      if (!own[i] || share[i] < 8) continue;
      const o = (Math.floor(i / w) + y0) * width + (i % w) + x0;
      drawn[o] += (light[o] - (soft[i] / share[i]) * 255) * strength;
    }
  }
}

// The new color of a texel.
const paint = (o, gain) => {
  const sharpened = clamp(1 + (set.detail * drawn[o]) / Math.max(24, light[o]), 0.5, 1.8);
  const by = shade[o] * sharpened * gain;
  // Lightened, a light color comes close to white without burning out, and keeps its hue.
  const most = Math.max(data[o * 3], data[o * 3 + 1], data[o * 3 + 2]) / 255;
  const factor = by > 1 ? by / (1 + (by - 1) * most) : by;
  return [0, 1, 2].map((k) => clamp(data[o * 3 + k] * factor * (1 + cold[o] * COLD[k]), 0, 255));
};
const shines = (o) => (glow ? clamp(Math.max(glow[o * 3], glow[o * 3 + 1], glow[o * 3 + 2]) / 60) : 0);
// As bright on the whole as it was: the brightness of each character is set in the editor.
let gain = 1;
for (let pass = 0; pass < 3; pass++) {
  let [was, is] = [0, 0];
  for (let o = 0; o < covered.length; o++) {
    if (!covered[o] || shines(o) > 0) continue;
    const [r, g, b] = paint(o, gain);
    was += light[o];
    is += 0.3 * r + 0.59 * g + 0.11 * b;
  }
  gain *= was / is || 1;
}
gain *= set.gain;
const out = Buffer.from(data);
for (let o = 0; o < island.length; o++) {
  if (island[o] < 0) continue;
  // Left as it is where it glows.
  const lit = shines(o);
  paint(o, gain).forEach((v, k) => (out[o * 3 + k] = Math.round(v + (data[o * 3 + k] - v) * lit)));
}
// The painted colors carried on around each patch: the filtering would else bring back the old ones along the seams.
let border = [];
for (let o = 0; o < covered.length; o++) if (covered[o]) border.push(o);
for (let pass = 0; pass < 8 * unitPixel; pass++) {
  const next = [];
  for (const o of border) {
    const x = o % width;
    for (const q of [x > 0 ? o - 1 : -1, x < width - 1 ? o + 1 : -1, o - width, o + width]) {
      if (q < 0 || q >= covered.length || covered[q]) continue;
      covered[q] = 1;
      out.copy(out, q * 3, o * 3, o * 3 + 3);
      next.push(q);
    }
  }
  border = next;
}
const image = await sharp(out, { raw: { width, height, channels: 3 } }).resize(set.size, set.size, { kernel: "lanczos3" }).webp({ quality: 90 }).toBuffer();
doc.createExtension(EXTTextureWebP).setRequired(true);
material.getBaseColorTexture().setMimeType("image/webp").setImage(new Uint8Array(image));
await io.write(output, doc);
const mean = (list) => (list.reduce((a, b) => a + b, 0) / list.length).toFixed(2);
console.log(`${output}: ${places.length} places, open ${mean(open)}, as bright with a gain of ${gain.toFixed(2)}, texture ${set.size} (${Math.round(image.length / 1024)} KB)`);
