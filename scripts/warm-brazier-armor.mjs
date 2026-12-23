// The brazier's armor (Dusk Guardian, Gardien_Braise), one flat dark gray, was a blot under its flames seen from above:
// the fire above it now lights it. What faces up and stands near the basket turns warm bronze, fading down to a colder,
// slightly bluer iron at the feet; the few near-white facets of its legs (left by Tripo) go back to iron.
// Usage: node scripts/warm-brazier-armor.mjs <in>.glb <out>.glb   (places below are in meters)
// <in>: the rigged and retargeted model, brasero-tripo/Gardien_Braise.glb (on the _aligned one, nothing is stretched yet
// and the shards stay).
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";
import { eachTexel } from "./texels.mjs";

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: node scripts/warm-brazier-armor.mjs <in>.glb <out>.glb");
const WARM = [1.95, 1.3, 0.82], COLD = [0.92, 1, 1.16];
// Heights between which the firelight grows; the basket itself (above) keeps its colors.
const FIRE = [0.75, 1.32], BASKET = 1.42, LEGS = 0.62, IRON = 105;

const step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(input);
const primitive = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const texture = primitive.getMaterial().getBaseColorTexture();
const { data, info } = await sharp(Buffer.from(texture.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width, height } = info;
const [P, UV] = ["POSITION", "TEXCOORD_0"].map((name) => primitive.getAttribute(name));
const indices = primitive.getIndices().getArray();
const done = new Uint8Array(width * height);
// Inside the faces first, then a border around them (the filtering of the texture reads it).
for (const margin of [0, 0.2]) {
  for (let i = 0; i < indices.length; i += 3) {
    const face = [indices[i], indices[i + 1], indices[i + 2]];
    const [p, q, r] = face.map((v) => P.getElement(v, []));
    const u = q.map((v, k) => v - p[k]), w = r.map((v, k) => v - p[k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const up = n[1] / (Math.hypot(...n) || 1);
    eachTexel(face.map((v) => UV.getElement(v, [])), width, height, margin, (o, s, t, rest) => {
      if (done[o]) return;
      done[o] = 1;
      const h = s * p[1] + t * q[1] + rest * r[1];
      const j = o * 4, light = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
      // The embers and the eyes: left alone.
      if (h > BASKET || data[j] - data[j + 2] > 70) return;
      const dim = h < LEGS && light > IRON ? IRON / light : 1;
      const warm = step(FIRE[0], FIRE[1], h) * (0.3 + 0.7 * step(-0.2, 0.7, up));
      for (let k = 0; k < 3; k++) data[j + k] = Math.min(255, Math.round(data[j + k] * dim * (COLD[k] + (WARM[k] - COLD[k]) * warm)));
    });
  }
}
// A few faces of its skirt hang from both the chest and a shin (Tripo's rig): stretched into pale shards at each step.
const names = doc.getRoot().listSkins()[0].listJoints().map((joint) => joint.getName());
const [J, W] = ["JOINTS_0", "WEIGHTS_0"].map((name) => primitive.getAttribute(name));
const boneOf = (v) => { const w = W.getElement(v, []); return names[J.getElement(v, [])[w.indexOf(Math.max(...w))]]; };
const kept = [];
for (let i = 0; i < indices.length; i += 3) {
  const bones = [0, 1, 2].map((k) => boneOf(indices[i + k]));
  if (bones.some((b) => /^spine/.test(b)) && bones.some((b) => /^(calf|foot)/.test(b))) continue;
  kept.push(indices[i], indices[i + 1], indices[i + 2]);
}
console.log(`${(indices.length - kept.length) / 3} stretched faces removed`);
primitive.getIndices().setArray(new indices.constructor(kept));
const format = texture.getMimeType().split("/")[1];
texture.setImage(new Uint8Array(await sharp(data, { raw: { width, height, channels: 4 } }).toFormat(format, format === "png" ? {} : { quality: 92 }).toBuffer()));
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(output, doc);
