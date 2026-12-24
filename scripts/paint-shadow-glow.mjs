// The light of the people of shadow (Dusk): what is painted in the light color of the class on the model (eyes, hair,
// rims) glows by itself, through an emissive map made from the model's own texture. No lamp, no cost.
// Usage: node scripts/paint-shadow-glow.mjs <in>.glb <out>.glb <hue from> <hue to> [from=0.55] [full=0.8] [gain=0.8]
//   hues in degrees (violet: 250 320); from, full: brightness (0-1) where the glow starts and is whole; almost white
//   texels of that hue (the eyes) always glow.
//   white=<0-1>: the light is white (Guardian), of whatever hue but less colorful than this (0.25).
// Seen from above, the game's camera, a light under a brim or in a hood does not show: these paint more of it, by place on
// the model (meters, on the aligned model):
//   brim=<height>:<share>[:<slope>]  the outer edge of a round brim, above that height, from that share of its radius;
//                            slope: how much higher the brim is per meter forward (tilted, it dips at the back);
//   band=<low>:<high>        a ring all around, between two heights;
//   tip=<x>:<height>         what is beyond x (negative: on the character's right) and above that height;
//   color=<hex>              its color (default c98aff).
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";
import { eachTexel } from "./texels.mjs";

const [input, output, low, high, ...options] = process.argv.slice(2);
if (!input || !output || !high) throw new Error("Usage: node scripts/paint-shadow-glow.mjs <in>.glb <out>.glb <hue from> <hue to> [from=] [full=] [gain=]");
const set = { from: 0.55, full: 0.8, gain: 0.8 };
const place = {};
let white = 0;
let color = [0xc9, 0x8a, 0xff];
for (const o of options) {
  const [name, value] = o.split("=");
  if (["brim", "band", "tip"].includes(name)) {
    place[name] = (value ?? "").split(":").map(Number);
    if (!(place[name].length === 2 || (name === "brim" && place[name].length === 3)) || place[name].some(Number.isNaN)) throw new Error(`Two numbers expected: ${name}=<a>:<b>`);
    continue;
  }
  if (name === "color") {
    if (!/^[0-9a-f]{6}$/i.test(value ?? "")) throw new Error("color=<rrggbb>, without #");
    color = [0, 2, 4].map((k) => parseInt(value.slice(k, k + 2), 16));
    continue;
  }
  if (name === "white") {
    white = Number(value);
    if (!(white > 0 && white <= 1)) throw new Error("white=<0-1>");
    continue;
  }
  if (!(name in set) || !value || Number.isNaN(Number(value))) throw new Error(`Unknown option: ${o}`);
  set[name] = Number(value);
}
const step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const hueOf = (r, g, b, max, min) => {
  if (max === min) return -1;
  const d = max - min;
  const h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return (h * 60 + 360) % 360;
};

// From the first hue up to the second, through 0 when the first is the greater (red: 340 20).
const [first, last] = [Number(low), Number(high)];
if (Number.isNaN(first) || Number.isNaN(last)) throw new Error("Hues in degrees expected");
const inRange = (hue) => hue >= 0 && (first <= last ? hue >= first && hue <= last : hue >= first || hue <= last);

// Spreads the colors around the faces' patches: the filtering and the halving below would else mix in what lies outside.
const SPREAD = 6;
function spread(images, covered, width, height) {
  for (let pass = 0; pass < SPREAD; pass++) {
    const added = [];
    for (let o = 0; o < covered.length; o++) {
      if (covered[o]) continue;
      const x = o % width;
      const from = [x > 0 && covered[o - 1] ? o - 1 : -1, x < width - 1 && covered[o + 1] ? o + 1 : -1, o >= width && covered[o - width] ? o - width : -1, o < width * (height - 1) && covered[o + width] ? o + width : -1].filter((q) => q >= 0);
      if (!from.length) continue;
      for (const image of images) for (let k = 0; k < 3; k++) image[o * 3 + k] = from.reduce((sum, q) => sum + image[q * 3 + k], 0) / from.length;
      added.push(o);
    }
    for (const o of added) covered[o] = 1;
  }
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);

// How much each place is painted (0-1).
function painter(points) {
  const zones = [];
  if (place.brim) {
    const [height, share, slope = 0] = place.brim;
    const above = (p) => p[1] > height + slope * p[2];
    const over = points.filter(above);
    const side = (k) => over.reduce((m, p) => [Math.min(m[0], p[k]), Math.max(m[1], p[k])], [Infinity, -Infinity]);
    const [x, z] = [side(0), side(2)];
    const away = (p) => Math.hypot((p[0] - (x[0] + x[1]) / 2) / ((x[1] - x[0]) / 2), (p[2] - (z[0] + z[1]) / 2) / ((z[1] - z[0]) / 2));
    zones.push((p) => (above(p) ? step(share - 0.02, share + 0.02, away(p)) : 0));
  }
  if (place.band) zones.push((p) => step(place.band[0] - 0.006, place.band[0] + 0.006, p[1]) * (1 - step(place.band[1] - 0.006, place.band[1] + 0.006, p[1])));
  if (place.tip) zones.push((p) => (p[1] > place.tip[1] ? step(-0.012, 0.012, (p[0] - place.tip[0]) * Math.sign(place.tip[0])) : 0));
  return (p) => zones.reduce((m, zone) => Math.max(m, zone(p)), 0);
}

for (const material of doc.getRoot().listMaterials()) {
  const texture = material.getBaseColorTexture();
  if (!texture) continue;
  const { data, info } = await sharp(Buffer.from(texture.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const glow = Buffer.alloc(data.length);
  let lit = 0;
  const painted = new Float32Array(info.width * info.height);
  const covered = new Uint8Array(info.width * info.height);
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      if (primitive.getMaterial() !== material) continue;
      const [at, uv] = ["POSITION", "TEXCOORD_0"].map((name) => primitive.getAttribute(name));
      const points = Array.from({ length: at.getCount() }, (_, v) => at.getElement(v, []));
      const share = painter(points);
      const indices = primitive.getIndices().getArray();
      for (let i = 0; i < indices.length; i += 3) {
        const face = [indices[i], indices[i + 1], indices[i + 2]];
        const [a, b, c] = face.map((v) => points[v]);
        eachTexel(face.map((v) => uv.getElement(v, [])), info.width, info.height, 0.1, (o, s, t, u) => {
          if (Math.min(s, t, u) >= 0) covered[o] = 1;
          painted[o] = Math.max(painted[o], share([0, 1, 2].map((k) => a[k] * s + b[k] * t + c[k] * u)));
        });
      }
    }
  }
  for (let i = 0; i < data.length; i += 3) {
    const paint = painted[i / 3];
    if (paint > 0) {
      for (let k = 0; k < 3; k++) {
        data[i + k] += (color[k] - data[i + k]) * paint;
        glow[i + k] = color[k] * paint * set.gain;
      }
      lit++;
      if (paint > 0.5) continue;
    }
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const max = Math.max(r, g, b), min = Math.min(r, g, b), hue = hueOf(r, g, b, max, min);
    if (white ? max - min > white * max : !inRange(hue)) continue;
    const share = step(set.from, set.full, max / 255) * set.gain;
    if (share > 0.05) lit++;
    [r, g, b].forEach((v, k) => (glow[i + k] = Math.max(glow[i + k], v * share)));
  }
  spread([data, glow], covered, info.width, info.height);
  if (Object.keys(place).length) {
    const type = texture.getMimeType().split("/")[1];
    texture.setImage(new Uint8Array(await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).toFormat(type, type === "png" ? {} : { quality: 92 }).toBuffer()));
  }
  // Half the size of the color map is enough for soft patches of light.
  const image = await sharp(glow, { raw: { width: info.width, height: info.height, channels: 3 } }).resize(Math.min(512, info.width)).webp({ quality: 88 }).toBuffer();
  material.setEmissiveTexture(doc.createTexture("shadow-glow").setMimeType("image/webp").setImage(new Uint8Array(image))).setEmissiveFactor([1, 1, 1]);
  material.getEmissiveTextureInfo().setTexCoord(material.getBaseColorTextureInfo().getTexCoord());
  console.log(`${material.getName()}: ${((100 * lit) / (info.width * info.height)).toFixed(1)} % of the texture glows`);
}
await io.write(output, doc);
