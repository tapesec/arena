// Makes a part of a finished, painted weapon a mesh of its own, with its own material, so that the game can light it alone
// (the sun hanging from the Cloud Priest's crook). What is taken: the faces whose middle is within a ball, of a warm
// bright color when "gold" is given (the wood around it stays).
//
// Usage: node scripts/split-part.mjs <in>.glb <out>.glb <name> <x> <y> <z> <radius> [gold]
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import sharp from "sharp";

const [input, output, name, ...rest] = process.argv.slice(2);
const [x, y, z, radius] = rest.slice(0, 4).map(Number);
if (!output || !name || !(radius > 0)) throw new Error("Usage: split-part.mjs <in> <out> <name> <x> <y> <z> <radius> [gold]");
const gold = rest[4] === "gold";
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const node = doc.getRoot().listNodes().find((n) => n.getMesh());
if (doc.getRoot().listNodes().some((n) => n.getName() === name)) throw new Error(`${name} is already there`);
const primitive = node.getMesh().listPrimitives()[0];
const position = primitive.getAttribute("POSITION"), uv = primitive.getAttribute("TEXCOORD_0"), index = primitive.getIndices().getArray();
const { data, info } = await sharp(Buffer.from(primitive.getMaterial().getBaseColorTexture().getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const taken = [], left = [];
for (let t = 0; t < index.length; t += 3) {
  const face = [index[t], index[t + 1], index[t + 2]];
  const middle = [0, 1, 2].map((k) => face.reduce((sum, v) => sum + position.getElement(v, [])[k], 0) / 3);
  let is = Math.hypot(middle[0] - x, middle[1] - y, middle[2] - z) < radius;
  if (is && gold) {
    const at = [0, 1].map((k) => face.reduce((sum, v) => sum + uv.getElement(v, [])[k], 0) / 3);
    const o = (Math.min(info.height - 1, Math.floor(at[1] * info.height)) * info.width + Math.min(info.width - 1, Math.floor(at[0] * info.width))) * 3;
    is = data[o] > 150 && data[o] - data[o + 2] > 70;
  }
  (is ? taken : left).push(...face);
}
if (!taken.length) throw new Error("no face there");
const buffer = doc.getRoot().listBuffers()[0];
const indices = (list) => doc.createAccessor().setType("SCALAR").setArray(new Uint32Array(list)).setBuffer(buffer);
// (Its own points: the part must not keep the whole weapon's.)
const points = [...new Set(taken)];
const renumber = new Map(points.map((v, i) => [v, i]));
const part = doc.createPrimitive().setMaterial(primitive.getMaterial().clone().setName(name)).setIndices(indices(taken.map((v) => renumber.get(v))));
for (const semantic of primitive.listSemantics()) {
  const from = primitive.getAttribute(semantic);
  const Type = from.getArray().constructor;
  const to = new Type(points.length * from.getElementSize());
  points.forEach((v, i) => to.set(from.getArray().subarray(v * from.getElementSize(), (v + 1) * from.getElementSize()), i * from.getElementSize()));
  part.setAttribute(semantic, doc.createAccessor().setType(from.getType()).setNormalized(from.getNormalized()).setArray(to).setBuffer(buffer));
}
primitive.setIndices(indices(left));
node.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(part)));
const low = [9, 9, 9], high = [-9, -9, -9];
for (const v of points) position.getElement(v, []).forEach((value, k) => ((low[k] = Math.min(low[k], value)), (high[k] = Math.max(high[k], value))));
await doc.transform(prune());
await io.write(output, doc);
console.log(`${name}: ${taken.length / 3} faces of ${index.length / 3}, from ${low.map((v) => v.toFixed(3))} to ${high.map((v) => v.toFixed(3))}`);
