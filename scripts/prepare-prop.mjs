// Last step of an object made with Tripo Studio (the Guardian's idols), after decode-meshopt.mjs and paint-light.mjs: turns
// its front from +x (Tripo) to +z (the game), and gives it a little light of its own, to stay readable on the night side.
// turn: degrees more about the vertical, for a model whose face looks aside (positive: towards its right).
// Usage: node scripts/prepare-prop.mjs <painted>.glb <out>.glb [glow=0.3] [turn=0]
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";

const [source, out, ...options] = process.argv.slice(2);
if (!source || !out) throw new Error("usage: prepare-prop.mjs <painted>.glb <out>.glb [glow=0.3] [turn=0]");
const glow = Number(options.find((option) => option.startsWith("glow="))?.slice(5) ?? 0.3);
const turn = Number(options.find((option) => option.startsWith("turn="))?.slice(5) ?? 0);
const half = ((-turn - 90) * Math.PI) / 360;
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(source);
const scene = doc.getRoot().listScenes()[0];
const turned = doc.createNode("prop").setRotation([0, Math.sin(half), 0, Math.cos(half)]);
for (const node of scene.listChildren()) turned.addChild(node);
scene.addChild(turned);
for (const material of doc.getRoot().listMaterials()) {
  material.setEmissiveTexture(material.getBaseColorTexture()).setEmissiveFactor([glow, glow, glow]);
}
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(out, doc);
console.log("ready", out);
