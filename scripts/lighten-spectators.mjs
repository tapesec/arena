// Lightens the models of the crowd of the arena (Spectateur_*.glb): seen from afar and many at once, they need far
// fewer triangles and a smaller texture than a character one plays. In place; a model already light is left as it is.
// Usage: node scripts/lighten-spectators.mjs <model.glb>...
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune, simplify, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const TRIANGLES = 3000;
const TEXTURE = 512;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;
const count = (doc) =>
  doc.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives()).reduce((sum, primitive) => sum + (primitive.getIndices()?.getCount() ?? primitive.getAttribute("POSITION").getCount()) / 3, 0);

for (const file of process.argv.slice(2)) {
  // Only the crowd: a character one plays keeps its detail.
  if (!/(^|\/)Spectateur_[^/]*\.glb$/.test(file)) {
    console.log(`${file}: not a spectator, left as it is`);
    continue;
  }
  const doc = await io.read(file);
  const before = count(doc);
  const large = doc.getRoot().listTextures().some((texture) => Math.max(...(texture.getSize() ?? [0])) > TEXTURE);
  if (before <= TRIANGLES * 1.15 && !large) {
    console.log(`${file}: already light (${before} triangles)`);
    continue;
  }
  if (before > TRIANGLES * 1.15) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: TRIANGLES / before, error: 0.02, lockBorder: false }));
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: "webp", resize: [TEXTURE, TEXTURE], quality: 85 }), prune());
  await io.write(file, doc);
  console.log(`${file}: ${before} -> ${count(doc)} triangles`);
}
