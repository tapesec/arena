// The old Priest's beard and his robe are one surface: the triangles between them stretch when his head comes up and his
// beard sways (see cloud-hair-bones.mjs), and the dark of the fold painted there spread in black streaks over his chest
// (2027-01-01). Paints that fold in the cream of the robe; the shape and the bones do not change.
//
// Usage: node scripts/pale-beard-creases.mjs <in>.glb <out>.glb   (a model that has its cloud bones)
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";

// Share of the beard's bones that changes within a triangle for it to stretch; the light (0 to 255) under which it is a fold.
const STRETCHES = 0.2;
const DARK = 185;
const CREAM = [226, 216, 200];

const [input, output] = process.argv.slice(2);
if (!output) throw new Error("Usage: pale-beard-creases.mjs <in> <out>");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ sharp });
const doc = await io.read(input);
const body = doc.getRoot().listNodes().find((n) => n.getMesh() && n.getSkin());
const names = body.getSkin().listJoints().map((joint) => joint.getName());
if (!names.includes("cloud_1")) throw new Error("This model has no cloud bones");
const prim = body.getMesh().listPrimitives()[0];
const [uv, weights, joints] = ["TEXCOORD_0", "WEIGHTS_0", "JOINTS_0"].map((s) => prim.getAttribute(s));
const index = prim.getIndices().getArray();
const held = Array.from({ length: uv.getCount() }, (_, i) => joints.getElement(i, []).reduce((sum, j, k) => sum + (/^cloud_|^neck|^head$/i.test(names[j]) ? weights.getElement(i, [])[k] : 0), 0));
const texture = prim.getMaterial().getBaseColorTexture();
const { data, info } = await sharp(Buffer.from(texture.getImage())).raw().toBuffer({ resolveWithObject: true });
const painted = new Set();
for (let t = 0; t < index.length; t += 3) {
  const corners = [index[t], index[t + 1], index[t + 2]];
  const shares = corners.map((i) => held[i]);
  if (Math.max(...shares) - Math.min(...shares) < STRETCHES) continue;
  const [a, b, c] = corners.map((i) => uv.getElement(i, []).map((v, k) => v * [info.width, info.height][k]));
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  if (Math.abs(area) < 1e-9) continue;
  // (A little over its edges: the smaller sizes of the texture mix neighbours.)
  const over = -2 / Math.sqrt(Math.abs(area));
  const box = [0, 1].map((k) => [Math.max(0, Math.floor(Math.min(a[k], b[k], c[k]) - 2)), Math.min([info.width, info.height][k], Math.ceil(Math.max(a[k], b[k], c[k]) + 2))]);
  for (let y = box[1][0]; y < box[1][1]; y++)
    for (let x = box[0][0]; x < box[0][1]; x++) {
      const w1 = ((x + 0.5 - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y + 0.5 - a[1])) / area;
      const w2 = ((b[0] - a[0]) * (y + 0.5 - a[1]) - (x + 0.5 - a[0]) * (b[1] - a[1])) / area;
      if (w1 >= over && w2 >= over && w1 + w2 <= 1 - over) painted.add(y * info.width + x);
    }
}
let count = 0;
for (const at of painted) {
  const k = at * info.channels;
  const [r, g, b] = [data[k], data[k + 1], data[k + 2]];
  const light = 0.3 * r + 0.59 * g + 0.11 * b;
  // (Not the gold of the stole, unless it is in the dark of the fold too.)
  if (light >= DARK || (r - b > 70 && light > 110)) continue;
  const share = Math.min(1, (DARK - light) / 40);
  CREAM.forEach((v, c) => (data[k + c] = Math.round(data[k + c] + (v - data[k + c]) * share)));
  count++;
}
const image = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
const webp = texture.getMimeType() === "image/webp";
texture.setImage(await (webp ? image.webp({ quality: 92 }) : image.png()).toBuffer());
await io.write(output, doc);
console.log(`${count} points of ${info.width}x${info.height} painted, of ${painted.size} looked at`);
