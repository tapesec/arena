// Paints the head of the Guardian of Dawn (Nuee_Gardien.glb), which Tripo left almost flat: locks drawn in the hair and
// the beard, eyebrows darker than them, larger eyes, a softer nose. Everything is painted by place on the model, so the
// seams of the unwrap do not show. Run last, on the finished model, never twice on the same file (keep the one before).
// Usage: node scripts/paint-guardian-face.mjs <in>.glb <unpainted>.glb <out>.glb
//   unpainted: the model before paint-light.mjs (same unwrap): its flat colors tell the hair from the gold trims.
import { readFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";
import { eachTexel } from "./texels.mjs";

const [input, unpainted, output] = process.argv.slice(2);
if (!output) throw new Error("Usage: node scripts/paint-guardian-face.mjs <in>.glb <unpainted>.glb <out>.glb");
const decoderSource = readFileSync(new URL("../node_modules/@babylonjs/core/assets/meshopt/meshopt_decoder.js", import.meta.url), "utf8");
const MeshoptDecoder = new Function(`${decoderSource}; return MeshoptDecoder;`)();
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(input);
const materialOf = (d) => d.getRoot().listMaterials().find((m) => m.getBaseColorTexture());
const material = materialOf(doc);
const map = material.getBaseColorTexture();
const { data, info } = await sharp(Buffer.from(map.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width, height } = info;
const flat = await sharp(Buffer.from(materialOf(await io.read(unpainted)).getBaseColorTexture().getImage())).resize(width, height, { fit: "fill" }).removeAlpha().raw().toBuffer();

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

// Smooth noise in space, 0 to 1.
const hash = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const noise = (x, y, z) => {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [a, b, c] = [x - i, y - j, z - k].map((t) => t * t * (3 - 2 * t));
  let sum = 0;
  for (let d = 0; d < 8; d++) sum += hash(i + (d & 1), j + ((d >> 1) & 1), k + (d >> 2)) * (d & 1 ? a : 1 - a) * (d & 2 ? b : 1 - b) * (d & 4 ? c : 1 - c);
  return sum;
};

// Which way the hair grows at a place: the moustache outwards, the beard fanning down, the hair up and over the head.
const moustache = ([x, y, z]) => step(0.27, 0.31, z) * step(1.5, 1.535, y) * step(1.63, 1.6, y) * step(0.2, 0.17, Math.abs(x));
const beard = ([, y, z]) => step(1.72, 1.6, y) * step(0, 0.08, z);
// Each growth has two coordinates that stay the same along a hair: noise over them draws locks, waved by a slower one.
// Where the hair would cross the surface instead of lying on it, the locks would show as spots: they fade.
const HEAD = [1.85, -0.02], CHIN = [1.95, 0.12];
const locks = (p, n) => {
  const [x, y, z] = p;
  const wave = (s, f) => noise(x * f + s, y * f, z * f) - 0.5;
  const bent = [wave(0, 7) * 0.1 + wave(9, 18) * 0.03, wave(40, 7) * 0.1 + wave(49, 18) * 0.03];
  const growths = [
    // Over the head, front to back.
    [1, [x + bent[0], Math.hypot(y - HEAD[0], z - HEAD[1]) + bent[1]], unit([0, z - HEAD[1], HEAD[0] - y])],
    // The beard, a fan from above the chin.
    [beard(p), [((x + bent[0] * 0.6) / (CHIN[0] - y)) * 0.42, ((z - CHIN[1] + bent[1] * 0.6) / (CHIN[0] - y)) * 0.42], unit([x, y - CHIN[0], z - CHIN[1]])],
    // The moustache, outwards.
    [moustache(p), [(y + Math.abs(x) * 0.25 + bent[0] * 0.12) * 1.6, z * 0.7], unit([Math.sign(x), -0.25, -0.5])],
  ];
  let value = 0;
  for (const [share, [u, v], along] of growths) {
    const across = Math.abs(along[0] * n[0] + along[1] * n[1] + along[2] * n[2]);
    const drawn = (noise(u / 0.032 + 50, v / 0.032 + 50, 0) - 0.5) * 0.6 + (noise(u / 0.011 + 90, v / 0.011 + 90, 5) - 0.5) * 0.7;
    value = value + (drawn * step(0.85, 0.5, across) - value) * share;
  }
  // (Fainter over the head, which is seen from above and large: the face comes first.)
  return clamp(0.5 + value * (0.6 + 0.4 * Math.max(beard(p), moustache(p))));
};

// The eyes, drawn from the front: x -0.2 to 0.2, y 1.52 to 1.75 on the model.
const [LEFT, TOP, SCALE] = [-0.2, 1.75, 4000];
const LIDS = "M-165 -8 C-110 -40 -20 -44 50 -34 C110 -24 150 0 176 26 C120 58 40 70 -40 60 C-100 50 -145 24 -165 -8Z";
const hairs = Array.from({ length: 26 }, (_, i) => { const x = -188 + i * 15, y = -128 - (i / 25) * 44 + (i > 19 ? (i - 19) * 9 : 0); return `<path d="M${x} ${y + 44 - (i % 3) * 8} q14 -34 ${34 + (i % 4) * 5} -${50 + (i % 5) * 6}" stroke="${["#4a2410", "#a5652c", "#6b3818"][i % 3]}" stroke-width="9" fill="none" stroke-linecap="round"/>`; }).join("");
// (Drawn for the eye on the right of the picture, its inner corner on the left; the other is its mirror.)
const eye = (side) => `<g transform="translate(${(side * 0.098 - LEFT) * SCALE} ${(TOP - 1.648) * SCALE}) scale(${side} 1)">
  <path d="M-196 -66 C-206 -110 -200 -150 -186 -172 C-90 -178 20 -206 96 -226 C150 -212 190 -170 214 -112 C150 -128 60 -112 -20 -92 C-90 -76 -150 -64 -196 -66Z" fill="#7a421c"/>${hairs}
  <path d="${LIDS}" fill="#fbeee0"/><clipPath id="c${side}"><path d="${LIDS}"/></clipPath>
  <g clip-path="url(#c${side})"><circle cx="-6" cy="6" r="56" fill="#1d3f6e"/><circle cx="-6" cy="18" r="40" fill="#4a86c0"/><circle cx="-6" cy="6" r="27" fill="#0d1420"/>
  <path d="M-190 -60H200V10C100 -26 -60 -30 -190 -4Z" fill="#6b3a2c" opacity=".4"/></g>
  <circle cx="${-6 - side * 18}" cy="-10" r="14" fill="#fff"/>
  <path d="M-178 -10 C-112 -48 -20 -54 54 -42 C116 -32 158 -6 192 30" fill="none" stroke="#35170e" stroke-width="26" stroke-linecap="round"/>
  <path d="M-110 48 C-50 74 50 80 124 52" fill="none" stroke="#a24a3a" stroke-width="10" stroke-linecap="round" opacity=".6"/></g>`;
const W = 1600, H = 920;
const drawing = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${eye(-1)}${eye(1)}</svg>`)).ensureAlpha().blur(1.5).raw().toBuffer();

const DEEP = [206, 138, 52], GOLD = [248, 192, 86], PALE = [255, 222, 130];
const SKIN = [246, 176, 138];
const out = Buffer.from(data);
const covered = new Uint8Array(width * height);
const painted = [];
for (const mesh of doc.getRoot().listMeshes()) for (const primitive of mesh.listPrimitives()) {
  if (primitive.getMaterial() !== material) continue;
  const [at, uv, normal] = ["POSITION", "TEXCOORD_0", "NORMAL"].map((name) => primitive.getAttribute(name));
  const indices = primitive.getIndices().getArray();
  for (let i = 0; i < indices.length; i += 3) {
    const face = [indices[i], indices[i + 1], indices[i + 2]];
    const p = face.map((v) => at.getElement(v, []));
    if (Math.max(...p.map((q) => q[1])) < 1.05 || Math.min(...p.map((q) => Math.abs(q[0]))) > 0.52) continue;
    const spots = face.map((v) => uv.getElement(v, []));
    const base = [0, 1].map((k) => Math.floor(Math.min(...spots.map((c) => c[k])) + 1e-6));
    const n = face.map((v) => normal.getElement(v, []));
    eachTexel(spots.map((c) => [c[0] - base[0], c[1] - base[1]]), width, height, 0.1, (o, s, t, r) => {
      const inside = Math.min(s, t, r) >= 0;
      if (covered[o] && !inside) return;
      if (inside) covered[o] = 1;
      const place = [0, 1, 2].map((k) => p[0][k] * s + p[1][k] * t + p[2][k] * r);
      const outwards = unit([0, 1, 2].map((k) => n[0][k] * s + n[1][k] * t + n[2][k] * r));
      const color = paint(place, outwards, o);
      if (color) { color.forEach((v, k) => (out[o * 3 + k] = Math.round(clamp(v, 0, 255)))); painted.push(o); }
      else data.copy(out, o * 3, o * 3, o * 3 + 3);
    });
  }
}

function paint(p, n, o) {
  const [x, y, z] = p;
  const facing = n[2];
  const was = [...data.subarray(o * 3, o * 3 + 3)], raw = [...flat.subarray(o * 3, o * 3 + 3)];
  const light = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  // Yellow and bright in the flat colors: hair (the skin is pinker, the trims are darker).
  const yellow = step(58, 84, raw[1] - raw[2]) * step(68, 48, raw[0] - raw[1]) * step(212, 232, raw[0]) * (z > -0.05 && y < 1.56 ? step(0.38, 0.31, Math.abs(x)) : 1);
  const front = z > 0.15 && Math.abs(x) < 0.19 && y > 1.53 && y < 1.76;
  let color = was;
  if (yellow > 0) {
    // The light painted before, without its green shadows.
    const shade = clamp(light(was) / light(raw), 0.35, 1.15);
    const brow = front && y > 1.655 && y < 1.722 && Math.abs(x) < 0.158 && facing > 0;
    let hair;
    if (brow) hair = [122, 66, 28];
    else {
      const v = locks(p, n);
      hair = v < 0.5 ? mix(DEEP, GOLD, step(0.2, 0.5, v)) : mix(GOLD, PALE, step(0.52, 0.78, v));
      // The moustache lighter than the beard under it, the beard darker towards its roots.
      hair = mix(hair, PALE, moustache(p) * 0.3);
      hair = mix(hair, DEEP, 0.4 * beard(p) * (1 - moustache(p)) * step(0.24, 0.1, Math.abs(x)) * step(1.43, 1.52, y));
    }
    hair = hair.map((c, k) => c * (1 - (1 - shade) * [0.75, 0.95, 1.1][k]));
    color = mix(was, hair, yellow);
  }
  if (front) {
    // The red of the nose and cheeks, half of the way back to the skin.
    const red = step(75, 115, raw[0] - raw[1]) * (1 - yellow);
    color = mix(color, SKIN.map((c) => (c * light(was)) / 190), red * 0.5);
    if (facing > 0.1) {
      const [u, v] = [Math.round((x - LEFT) * SCALE), Math.round((TOP - y) * SCALE)];
      // The small eyes painted before, under the new ones.
      const spot = Math.hypot((Math.abs(x) - 0.098) / 0.05, (y - 1.648) / 0.021);
      if (spot < 1.25 && !(yellow > 0.5)) color = mix(color, [226, 146, 116], step(1.25, 0.95, spot));
      if (u >= 0 && u < W && v >= 0 && v < H) {
        const d = (v * W + u) * 4;
        color = mix(color, [...drawing.subarray(d, d + 3)], drawing[d + 3] / 255);
      }
    }
  }
  return color;
}
const image = await sharp(out, { raw: { width, height, channels: 3 } }).webp({ quality: 90 }).toBuffer();
map.setMimeType("image/webp").setImage(new Uint8Array(image));
await io.write(output, doc);
console.log(`${output}: ${painted.length} texels, texture ${width} (${Math.round(image.length / 1024)} KB)`);
