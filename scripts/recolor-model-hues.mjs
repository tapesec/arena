// Recolors parts of a model's base color texture (a full Tripo model: one material) picked by their hue, keeping their
// shading: a rule turns every pixel whose hue lies in from..to (degrees) into its color, darker or lighter as the pixel
// was against the average of its rule. Grays (metal) and the other hues (leather, lantern) stay as they are.
// Usage: node scripts/recolor-model-hues.mjs <in.glb> <out.glb> <from>-<to>=<#rrggbb> [more rules...] [glow]
// Always from the original colors: run on its own output, it would pick the new ones too.
// glow (after the rules): its own light (emissive map) follows, each texel as strong as it was; what shines brightly (eyes) is left alone.
// A blue and violet tunic in purples:
//   node scripts/recolor-model-hues.mjs in.glb out.glb "170-226=#704468" "226-310=#481f42"
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";

const [input, output, ...words] = process.argv.slice(2);
const glows = words.includes("glow");
const ruleTexts = words.filter((word) => word !== "glow");
const rules = ruleTexts.map((text) => {
  const match = /^(\d+)-(\d+)=#([0-9a-f]{6})$/i.exec(text);
  if (!match || Number(match[1]) >= Number(match[2]) || Number(match[2]) > 360) throw new Error(`Bad rule: ${text}`);
  return { from: Number(match[1]), to: Number(match[2]), color: [0, 2, 4].map((k) => parseInt(match[3].slice(k, k + 2), 16)) };
});
if (!input || !output || !rules.length) throw new Error('Usage: node scripts/recolor-model-hues.mjs <in.glb> <out.glb> "<from>-<to>=<#rrggbb>" ...');

// How colored a pixel must be (max - min, 0 to 255): left alone under the first, fully recolored from the second.
const GRAY = 7;
const COLORED = 12;

function hueOf(r, g, b, max, chroma) {
  const h = max === r ? ((g - b) / chroma) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
  return (h * 60 + 360) % 360;
}
// From this brightness of its own light, a texel is an eye or the like (0 to 255).
const SHINES = 110;
const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(input);
const done = new Set();
const found = new Set();
for (const material of doc.getRoot().listMaterials()) {
  const texture = material.getBaseColorTexture();
  if (!texture || done.has(texture)) continue;
  done.add(texture);
  const format = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpeg" }[texture.getMimeType()];
  if (!format) throw new Error(`Unsupported texture type: ${texture.getMimeType()}`);
  const { data, info } = await sharp(Buffer.from(texture.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const light = glows ? material.getEmissiveTexture() : null;
  const pixels = { raw: { width: info.width, height: info.height, channels: 3 } };
  const own = light && (await sharp(Buffer.from(light.getImage())).removeAlpha().resize(info.width, info.height, { fit: "fill" }).raw().toBuffer());
  const picked = new Int8Array(info.width * info.height).fill(-1);
  const sums = rules.map(() => ({ light: 0, count: 0 }));
  for (let p = 0, i = 0; p < picked.length; p++, i += 4) {
    if (own && luma(own[p * 3], own[p * 3 + 1], own[p * 3 + 2]) > SHINES) continue;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const max = Math.max(r, g, b);
    const chroma = max - Math.min(r, g, b);
    if (chroma <= GRAY) continue;
    const hue = hueOf(r, g, b, max, chroma);
    const rule = rules.findIndex((one) => hue >= one.from && hue < one.to);
    if (rule < 0) continue;
    picked[p] = rule;
    if (chroma < COLORED) continue;
    sums[rule].light += luma(r, g, b);
    sums[rule].count++;
  }
  for (let p = 0, i = 0; p < picked.length; p++, i += 4) {
    if (picked[p] < 0 || !sums[picked[p]].count) continue;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const share = Math.min(1, (Math.max(r, g, b) - Math.min(r, g, b) - GRAY) / (COLORED - GRAY));
    const { light, count } = sums[picked[p]];
    const shade = luma(r, g, b) / (light / count);
    rules[picked[p]].color.forEach((c, k) => {
      data[i + k] = Math.round(data[i + k] * (1 - share) + Math.min(255, c * shade) * share);
    });
    if (!own) continue;
    const { color } = rules[picked[p]];
    const strength = luma(own[p * 3], own[p * 3 + 1], own[p * 3 + 2]) / luma(...color);
    color.forEach((c, k) => (own[p * 3 + k] = Math.round(own[p * 3 + k] * (1 - share) + Math.min(255, c * strength) * share)));
  }
  const image = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .toFormat(format, format === "png" ? {} : { quality: 90 })
    .toBuffer();
  texture.setImage(new Uint8Array(image));
  if (own) {
    const { width } = await sharp(Buffer.from(light.getImage())).metadata();
    light.setMimeType("image/webp").setImage(new Uint8Array(await sharp(own, pixels).resize(width).webp({ quality: 88 }).toBuffer()));
  }
  sums.forEach(({ count }, k) => count && found.add(k));
  sums.forEach(({ count }, k) => console.log(`${ruleTexts[k]}: ${((100 * count) / picked.length).toFixed(1)}% of the texture`));
}
rules.forEach((_, k) => {
  if (!found.has(k)) throw new Error(`Rule ${ruleTexts[k]} matches nothing: nothing written`);
});
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(output, doc);
console.log(`Written: ${output}`);
