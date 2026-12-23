// The ember jar (Dusk Priest) in the colors of a will-o'-the-wisp: what glows on it (its emissive map) goes from amber
// to green, its shading kept; on the body, the amber of the glass that does not glow, and the pink human hands, which
// become dark leather gloves, too.
// Usage: node scripts/tint-ember-jar.mjs <in>.glb <out>.glb   (on the output of paint-ember-jar.mjs, or the ladle)
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";
import { eachTexel } from "./texels.mjs";

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: node scripts/tint-ember-jar.mjs <in>.glb <out>.glb");
// Dark, middle and pale tones of the wisp, by brightness.
const WISP = [[8, 52, 48], [38, 170, 112], [214, 255, 214]];
const GLOVE = [74, 62, 84];

const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
const wisp = (light) => (light < 0.55 ? mix(WISP[0], WISP[1], light / 0.55) : mix(WISP[1], WISP[2], (light - 0.55) / 0.45));
const step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const luma = (r, g, b) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;

const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(input);
const root = doc.getRoot();
const read = async (texture) => sharp(Buffer.from(texture.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const write = async (texture, { data, info }) => {
  const format = texture.getMimeType().split("/")[1];
  texture.setImage(new Uint8Array(await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).toFormat(format, format === "png" ? {} : { quality: 92 }).toBuffer()));
};
for (const material of root.listMaterials()) {
  const colorTexture = material.getBaseColorTexture(), glowTexture = material.getEmissiveTexture();
  if (!colorTexture || !glowTexture) continue;
  const color = await read(colorTexture), glow = await read(glowTexture);
  const { width, height } = color.info;
  // The texels of the hands.
  const hands = new Uint8Array(width * height);
  // Those of the jar's neck, from the scarf to the lip (meters, see paint-ember-jar.mjs): its glass glows too little.
  const neck = new Uint8Array(width * height);
  for (const node of root.listNodes()) {
    if (!node.getMesh() || !node.getSkin()) continue;
    const names = node.getSkin().listJoints().map((j) => j.getName());
    for (const primitive of node.getMesh().listPrimitives()) {
      const [uv, joints, weights] = ["TEXCOORD_0", "JOINTS_0", "WEIGHTS_0"].map((name) => primitive.getAttribute(name));
      const onHand = (v) => joints.getElement(v, []).reduce((s, j, k) => s + (/^(hand|thumb|index|middle|ring|pinky)_/.test(names[j]) ? weights.getElement(v, [])[k] : 0), 0) > 0.5;
      const indices = primitive.getIndices().getArray();
      for (let i = 0; i < indices.length; i += 3) {
        const face = [indices[i], indices[i + 1], indices[i + 2]];
        const hand = face.every(onHand);
        const heights = face.map((v) => primitive.getAttribute("POSITION").getElement(v, [])[1]);
        if (!hand && !(Math.min(...heights) > 1.3 && Math.max(...heights) < 1.7)) continue;
        const marked = hand ? hands : neck;
        eachTexel(face.map((v) => uv.getElement(v, [])), width, height, 0.15, (o) => (marked[o] = 1));
      }
    }
  }
  const onGlow = (q) => {
    const x = Math.floor(((q % width) / width) * glow.info.width), y = Math.floor((Math.floor(q / width) / height) * glow.info.height);
    const i = (y * glow.info.width + x) * 4;
    return luma(glow.data[i], glow.data[i + 1], glow.data[i + 2]);
  };
  let skin = 0;
  for (let q = 0, i = 0; q < width * height; q++, i += 4) {
    const [r, g, b] = [color.data[i], color.data[i + 1], color.data[i + 2]];
    const max = Math.max(r, g, b), saturation = max ? (max - Math.min(r, g, b)) / max : 0;
    const light = luma(r, g, b);
    let to, share;
    if (hands[q]) {
      to = GLOVE.map((v) => Math.min(255, (v * light) / 0.5));
      share = r > b && light > 0.2 ? 1 : 0;
      skin += share;
    } else {
      to = wisp(light);
      // Amber: strongly orange, more than the leather and the rope.
      // (On the neck: whatever is redder than blue, its eyes and dark face included.)
      share = Math.max(neck[q] && r > b ? step(0.12, 0.3, saturation) : 0, step(0.03, 0.1, onGlow(q)), r > g && g > b ? step(0.62, 0.74, saturation) * step(0.3, 0.42, light) : 0);
    }
    [r, g, b].forEach((v, k) => (color.data[i + k] = Math.round(v + (to[k] - v) * share)));
  }
  for (let i = 0; i < glow.data.length; i += 4) {
    const light = luma(glow.data[i], glow.data[i + 1], glow.data[i + 2]);
    const to = wisp(light).map((v) => v * Math.min(1, light * 2.2));
    to.forEach((v, k) => (glow.data[i + k] = Math.round(v)));
  }
  await write(colorTexture, color);
  await write(glowTexture, glow);
  console.log(`${material.getName()}: ${skin} texels of hands`);
}
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(output, doc);
