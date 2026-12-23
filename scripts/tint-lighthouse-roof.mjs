// The roof of the Dusk Arcanist's lighthouse: gray, it was most of what is seen of it from above. In the violet of its
// stripes, its shading kept.
// Usage: node scripts/tint-lighthouse-roof.mjs <in>.glb <out>.glb   (after recolor-model-hues.mjs)
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";
import { eachTexel } from "./texels.mjs";

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: node scripts/tint-lighthouse-roof.mjs <in>.glb <out>.glb");
const ROOF = [150, 74, 158];
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(input);
const primitive = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const [P, UV] = ["POSITION", "TEXCOORD_0"].map((name) => primitive.getAttribute(name));
const top = Math.max(...Array.from({ length: P.getCount() }, (_, v) => P.getElement(v, [])[1]));
// Its eaves: this far under the tip (meters).
const from = top - (Number(process.env.ROOF) || 0.27);
const texture = primitive.getMaterial().getBaseColorTexture();
const { data, info } = await sharp(Buffer.from(texture.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const indices = primitive.getIndices().getArray();
const roof = new Set();
for (let i = 0; i < indices.length; i += 3) {
  const face = [indices[i], indices[i + 1], indices[i + 2]];
  if (face.some((v) => P.getElement(v, [])[1] < from)) continue;
  eachTexel(face.map((v) => UV.getElement(v, [])), info.width, info.height, 0.15, (o) => roof.add(o));
}
const luma = (i) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
const mean = [...roof].reduce((s, o) => s + luma(o * 4), 0) / roof.size;
for (const o of roof) {
  const shade = luma(o * 4) / mean;
  ROOF.forEach((v, k) => (data[o * 4 + k] = Math.min(255, Math.round(v * shade))));
}
console.log(`tip at ${top.toFixed(2)} m, ${roof.size} texels`);
const format = texture.getMimeType().split("/")[1];
texture.setImage(new Uint8Array(await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).toFormat(format, format === "png" ? {} : { quality: 92 }).toBuffer()));
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(output, doc);
