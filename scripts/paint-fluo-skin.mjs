// Turns the skin of a painted model fluorescent (Tolla and the Nightrunner, Dusk): its texels are recolored from a deep green in
// the hollows to a yellow-green that burns on the edges, and shine by themselves in the same colors, so that no light of the arena
// (orange at dusk) can dull them. Run it last, after paint-light.mjs, on its output (kept: never on a file already fluorescent).
// Usage: node scripts/paint-fluo-skin.mjs <in>.glb <out>.glb <hue from> <hue to> [least=0.16] [gain=0.5] [curve=1.9] [above=<m>] [eye=<x>:<y>:<z>:<radius>]…
//   hues in degrees; least: saturation under which a texel is not skin (teeth, hair); gain: strength of its own light;
//   curve: above 1, more of the skin stays in the deeper greens, and its shape shows;
//   above: only over that height; eye: a place on the model (m): burning pale yellow, in a dark socket, else lost on such a skin.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";
import { eachTexel } from "./texels.mjs";

const [input, output, from, to, ...options] = process.argv.slice(2);
if (!input || !output || !from || !to) throw new Error("Usage: node scripts/paint-fluo-skin.mjs <in>.glb <out>.glb <hue from> <hue to> [least=] [gain=] [curve=] [above=] [eye=]");
const set = { least: 0.16, gain: 0.5, curve: 1.9, above: -Infinity };
const eyes = [];
for (const o of options) {
  const [name, value] = o.split("=");
  if (name === "eye") {
    eyes.push(value.split(":").map(Number));
    if (eyes.at(-1).length !== 4 || eyes.at(-1).some(Number.isNaN)) throw new Error("eye=<x>:<y>:<z>:<radius>");
    continue;
  }
  if (!(name in set) || !value || Number.isNaN(Number(value))) throw new Error(`Unknown option: ${o}`);
  set[name] = Number(value);
}
const [low, high] = [Number(from), Number(to)];

// By brightness of the skin as painted (share of its brightest): the color, and how much it shines.
const RAMP = [
  { at: 0, color: [4, 46, 22], shine: 0.1 },
  { at: 0.35, color: [20, 118, 34], shine: 0.45 },
  { at: 0.65, color: [62, 198, 44], shine: 0.85 },
  { at: 0.88, color: [118, 228, 58], shine: 1 },
  { at: 1, color: [184, 240, 116], shine: 1 },
];
function fluo(value) {
  const i = Math.max(1, RAMP.findIndex(({ at }) => at >= value));
  const [a, b] = [RAMP[i - 1], RAMP[i]];
  const t = (value - a.at) / (b.at - a.at);
  return { color: a.color.map((v, k) => v + (b.color[k] - v) * t), shine: a.shine + (b.shine - a.shine) * t };
}
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
// How much a color is skin (0-1): soft edges in hue and in saturation.
function skin(r, g, b) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d || max < 12) return 0;
  const hue = ((max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60 + 360) % 360;
  return smooth(low - 8, low, hue) * (1 - smooth(high, high + 8, hue)) * smooth(set.least, set.least + 0.08, d / max);
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const raw = (image, size) => {
  const picture = sharp(Buffer.from(image)).removeAlpha();
  return (size ? picture.resize(size.width, size.height, { fit: "fill" }) : picture).raw().toBuffer({ resolveWithObject: true });
};
for (const material of doc.getRoot().listMaterials()) {
  const [base, own] = [material.getBaseColorTexture(), material.getEmissiveTexture()];
  if (!base) continue;
  const { data, info } = await raw(base.getImage());
  const { width, height } = info;
  const glow = own ? (await raw(own.getImage(), info)).data : Buffer.alloc(data.length);
  // Which texels are high enough.
  const allowed = new Uint8Array(width * height).fill(set.above === -Infinity ? 1 : 0);
  if (set.above !== -Infinity)
    for (const mesh of doc.getRoot().listMeshes())
      for (const primitive of mesh.listPrimitives()) {
        if (primitive.getMaterial() !== material) continue;
        const [at, uv] = ["POSITION", "TEXCOORD_0"].map((name) => primitive.getAttribute(name));
        const indices = primitive.getIndices().getArray();
        for (let i = 0; i < indices.length; i += 3) {
          const face = [indices[i], indices[i + 1], indices[i + 2]];
          const [a, b, c] = face.map((v) => at.getElement(v, [])[1]);
          eachTexel(face.map((v) => uv.getElement(v, [])), width, height, 0.1, (o, s, t, u) => {
            if (a * s + b * t + c * u > set.above) allowed[o] = 1;
          });
        }
      }
  const shares = new Float32Array(width * height);
  const lights = [];
  const light = (i) => 0.3 * data[i] + 0.6 * data[i + 1] + 0.1 * data[i + 2];
  for (let o = 0; o < shares.length; o++) {
    if (!allowed[o]) continue;
    shares[o] = skin(data[o * 3], data[o * 3 + 1], data[o * 3 + 2]);
    if (shares[o] > 0.5) lights.push(light(o * 3));
  }
  if (!lights.length) throw new Error(`${material.getName()}: no skin of these hues`);
  lights.sort((a, b) => a - b);
  const [dark, bright] = [lights[Math.floor(lights.length * 0.03)], lights[Math.floor(lights.length * 0.97)]];
  for (let o = 0; o < shares.length; o++) {
    const share = shares[o];
    if (!share) continue;
    const { color, shine } = fluo(Math.min(1, Math.max(0, (light(o * 3) - dark) / Math.max(1, bright - dark))) ** set.curve);
    for (let k = 0; k < 3; k++) {
      const i = o * 3 + k;
      data[i] += (color[k] - data[i]) * share;
      // (What shone more already, her eyes, keeps its light.)
      glow[i] += (Math.max(glow[i] > 150 ? glow[i] : 0, color[k] * shine * set.gain) - glow[i]) * share;
    }
  }
  // Her eyes, by place.
  if (eyes.length)
    for (const mesh of doc.getRoot().listMeshes())
      for (const primitive of mesh.listPrimitives()) {
        if (primitive.getMaterial() !== material) continue;
        const [at, uv] = ["POSITION", "TEXCOORD_0"].map((name) => primitive.getAttribute(name));
        const indices = primitive.getIndices().getArray();
        for (let i = 0; i < indices.length; i += 3) {
          const face = [indices[i], indices[i + 1], indices[i + 2]];
          const [a, b, c] = face.map((v) => at.getElement(v, []));
          if (!eyes.some((eye) => Math.hypot(...a.map((v, k) => v - eye[k])) < 0.12)) continue;
          eachTexel(face.map((v) => uv.getElement(v, [])), width, height, 0.1, (o, s, t, u) => {
            const p = [0, 1, 2].map((k) => a[k] * s + b[k] * t + c[k] * u);
            for (const [x, y, z, radius] of eyes) {
              // (Wider than high.)
              const d = Math.hypot((p[0] - x) / 1.25, (p[1] - y) / 0.85, (p[2] - z) / 2) / radius;
              if (d > 1.9) continue;
              const socket = 0.85 * (1 - smooth(1.25, 1.9, d)), fire = 1 - smooth(0.8, 1.1, d);
              for (let k = 0; k < 3; k++) {
                const j = o * 3 + k;
                data[j] += ([6, 30, 18][k] - data[j]) * socket;
                glow[j] *= 1 - socket;
                data[j] += ([255, 246, 170][k] - data[j]) * fire;
                glow[j] += ([255, 240, 140][k] - glow[j]) * fire;
              }
            }
          });
        }
      }
  const pixels = { raw: { width, height, channels: 3 } };
  const type = base.getMimeType().split("/")[1];
  base.setImage(new Uint8Array(await sharp(data, pixels).toFormat(type, type === "png" ? {} : { quality: 92 }).toBuffer()));
  const lit = own ?? doc.createTexture("skin-glow");
  lit.setMimeType("image/webp").setImage(new Uint8Array(await sharp(glow, pixels).resize(eyes.length ? width : Math.min(512, width)).webp({ quality: 88 }).toBuffer()));
  material.setEmissiveTexture(lit).setEmissiveFactor([1, 1, 1]);
  material.getEmissiveTextureInfo().setTexCoord(material.getBaseColorTextureInfo().getTexCoord());
  console.log(`${material.getName()}: ${((100 * lights.length) / shares.length).toFixed(1)} % of the texture is fluorescent`);
  if (process.env.SHOW) await sharp(data, pixels).resize(700).toFile(process.env.SHOW);
}
await io.write(output, doc);
