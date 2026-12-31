// Tips the Nightrunner's hat back on his aligned model (scripts/align-tripo-skeleton.mjs), so that its brim frees his eyes:
// Tripo set it right on them. The hat is told from the green face by its color, and turns in one piece about the back of
// the head; the forehead stretches up to it, and is painted as skin. Before any other painting (light, contrast).
// Usage: node scripts/tilt-nightrunner-hat.mjs <aligned>.glb <out>.glb [degrees=14]
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";
import { eachTexel } from "./texels.mjs";

const [input, output, option = "degrees=14"] = process.argv.slice(2);
const degrees = Number(/^degrees=(.+)$/.exec(option)?.[1]);
if (!output || !degrees) throw new Error("Usage: node scripts/tilt-nightrunner-hat.mjs <aligned>.glb <out>.glb [degrees=14]");
const BRIM = 1.83; // nothing of the hat is lower (m)
const PIVOT = [1.848, -0.026]; // up, front (m)
const SKIN = [84, 150, 108];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const [primitive, ...others] = doc.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives());
if (others.length) throw new Error("One mesh expected");
const [at, normal, uv] = ["POSITION", "NORMAL", "TEXCOORD_0"].map((name) => primitive.getAttribute(name));
const indices = primitive.getIndices().getArray();
const texture = primitive.getMaterial().getBaseColorTexture();
const { data, info } = await sharp(Buffer.from(texture.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });

// The vertices of a same place (texture seams) go together: their color is the mean of theirs.
const places = new Map();
const placeOf = Array.from({ length: at.getCount() }, (_, v) => {
  const point = at.getElement(v, []);
  const key = point.map((x) => Math.round(x * 1e4)).join();
  if (!places.has(key)) places.set(key, { y: point[1], sum: [0, 0, 0] });
  const place = places.get(key);
  const [x, y] = uv.getElement(v, []).map((c, k) => Math.min([info.width, info.height][k] - 1, Math.floor((c - Math.floor(c)) * [info.width, info.height][k])));
  for (let k = 0; k < 3; k++) place.sum[k] += data[(y * info.width + x) * 3 + k];
  return place;
});
for (const place of places.values()) {
  const [r, g, b] = place.sum;
  place.hat = place.y > BRIM && !(g > r * 1.15 && g > b * 1.08);
}
const angle = (degrees * Math.PI) / 180;
const turn = (up, front) => [up * Math.cos(angle) + front * Math.sin(angle), front * Math.cos(angle) - up * Math.sin(angle)];
let moved = 0;
placeOf.forEach((place, v) => {
  if (!place.hat) return;
  const [x, y, z] = at.getElement(v, []);
  const [up, front] = turn(y - PIVOT[0], z - PIVOT[1]);
  at.setElement(v, [x, PIVOT[0] + up, PIVOT[1] + front]);
  const [nx, ny, nz] = normal.getElement(v, []);
  normal.setElement(v, [nx, ...turn(ny, nz)]);
  moved++;
});
// The forehead: the faces between the two, skin up to the hat.
for (let i = 0; i < indices.length; i += 3) {
  const face = [0, 1, 2].map((k) => indices[i + k]);
  const skin = face.map((v) => (placeOf[v].hat ? 0 : 1));
  const count = skin.reduce((a, b) => a + b);
  if (count === 0 || count === 3 || !face.some((v) => at.getElement(v, [])[2] > PIVOT[1])) continue;
  eachTexel(face.map((v) => uv.getElement(v, [])), info.width, info.height, 0.1, (o, ...share) => {
    const [r, g, b] = [0, 1, 2].map((k) => data[o * 3 + k]);
    if (Math.min(r, g, b) > 150) return; // the eyes
    const near = share.reduce((sum, s, k) => sum + s * skin[k], 0);
    const tone = 0.55 + 0.45 * Math.min(1, Math.max(0, near)); // darker under the brim
    SKIN.forEach((c, k) => (data[o * 3 + k] = c * tone));
  });
}
const type = texture.getMimeType().split("/")[1];
texture.setImage(new Uint8Array(await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).toFormat(type, type === "png" ? {} : { quality: 95 }).toBuffer()));
await io.write(output, doc);
console.log({ moved, places: [...places.values()].filter((place) => place.hat).length });
