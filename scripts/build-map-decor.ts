// Decor libraries of the published game: those of the map editor (public/dev-models/decor, see prepare-map-lab.mjs),
// reduced to the pieces each map uses (placed objects, scattered vegetation, rim forest, see
// packages/client/src/mapAssets.ts), one folder per map in public/models/decor/ (arena/, training/): the tutorial
// downloads only its own pieces. Outside the repository, published by npm run deploy-assets.
// Usage: npx tsx scripts/build-map-decor.ts   (after prepare-map-lab.mjs; run again when a map changes pieces)
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import { MATCH_MAP, SKIRMISH_MAP, TRAINING_MAP } from "../packages/shared/src/index";
import { mapDecorAssets, mapDecorFolder, mapDecorLibraries } from "../packages/client/src/mapAssets";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(ROOT, "packages/client/public/dev-models/decor");
const OUT = path.join(ROOT, "packages/client/public/models/decor");

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

async function main() {
  let before = 0;
  let after = 0;
  for (const map of [MATCH_MAP, TRAINING_MAP, SKIRMISH_MAP]) {
    const folder = mapDecorFolder(map);
    const assets = mapDecorAssets(map);
    await mkdir(path.join(OUT, folder), { recursive: true });
    for (const { pack, file } of mapDecorLibraries(map)) {
      const doc = await io.read(path.join(SOURCE, file));
      // Each piece is a node named after it, a direct child of the scene (see prepare-map-lab.mjs, wrapScene).
      const scene = doc.getRoot().listScenes()[0];
      let kept = 0;
      for (const node of scene.listChildren()) {
        if (assets.has(`${pack}/${node.getName()}`)) kept++;
        else node.dispose();
      }
      await doc.transform(prune());
      const target = path.join(OUT, folder, file);
      await io.write(target, doc);
      const size = { from: (await stat(path.join(SOURCE, file))).size, to: (await stat(target)).size };
      before += size.from;
      after += size.to;
      console.log(`${`${folder}/${file}`.padEnd(26)} ${String(kept).padStart(4)} piece(s)  ${(size.from / 1e6).toFixed(1)} -> ${(size.to / 1e6).toFixed(1)} MB`);
    }
  }
  console.log(`Total: ${(before / 1e6).toFixed(1)} -> ${(after / 1e6).toFixed(1)} MB`);
}

void main();
