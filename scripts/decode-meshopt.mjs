// Rewrites a meshopt-compressed GLB (Tripo Studio exports) without compression or quantization (the game reads
// normals and weights as floats), for align-tripo-skeleton.mjs.
// Usage: node scripts/decode-meshopt.mjs <in>.glb <out>.glb
import { readFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize } from "@gltf-transform/functions";
const src = readFileSync(new URL("../node_modules/@babylonjs/core/assets/meshopt/meshopt_decoder.js", import.meta.url), "utf8");
const MeshoptDecoder = new Function(`${src}; return MeshoptDecoder;`)();
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(process.argv[2]);
for (const ext of doc.getRoot().listExtensionsUsed()) if (ext.extensionName === "EXT_meshopt_compression") ext.dispose();
await doc.transform(dequantize());
for (const material of doc.getRoot().listMaterials()) material.setDoubleSided(true);
await io.write(process.argv[3], doc);
console.log("decoded", process.argv[3]);
