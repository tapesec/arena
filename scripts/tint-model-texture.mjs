// Recolors the base color texture of a model (a full Tripo model: one material) towards a hue, keeping its shading:
// sharp's tint keeps the lightness of each pixel and gives it the hue of the color (the original colors are lost,
// strongest in the mid tones), after the lightness factor.
// Usage: node scripts/tint-model-texture.mjs <in.glb> <out.glb> <#rrggbb> [lightness factor, 1 by default]
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";

const [input, output, color, lightness = "1"] = process.argv.slice(2);
if (!input || !output || !/^#[0-9a-f]{6}$/i.test(color ?? "")) throw new Error("Usage: node scripts/tint-model-texture.mjs <in.glb> <out.glb> <#rrggbb> [lightness]");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const done = new Set();
for (const material of doc.getRoot().listMaterials()) {
  const texture = material.getBaseColorTexture();
  if (!texture || done.has(texture)) continue;
  done.add(texture);
  const format = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpeg" }[texture.getMimeType()];
  if (!format) throw new Error(`Unsupported texture type: ${texture.getMimeType()}`);
  const image = await sharp(Buffer.from(texture.getImage()))
    .modulate({ brightness: Number(lightness) })
    .tint(color)
    // A quality would make sharp write a palette PNG (banding on the shading).
    .toFormat(format, format === "png" ? {} : { quality: 90 })
    .toBuffer();
  texture.setImage(new Uint8Array(image));
}
await io.write(output, doc);
console.log(`${output}: ${done.size} texture(s) tinted ${color}`);
