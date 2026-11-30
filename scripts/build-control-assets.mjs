// Assets du mode « contrôle de zones » : les trois stèles (neutre, Aube, Crépuscule) et les insignes des drapeaux des
// deux camps, générés avec Tripo AI (tripo-out/, à côté du dépôt), copiés dans packages/client/public/models/control/
// (hors du dépôt, publiés par npm run deploy-assets).
// Usage : node scripts/build-control-assets.mjs
import { copyFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TRIPO = path.resolve(ROOT, "../tripo-out");
const OUT = path.join(ROOT, "packages/client/public/models/control");

const MODELS = {
  "stele-neutre.glb": "stele-neutre/modele/model.glb",
  "stele-aube.glb": "stele-aube/modele/model.glb",
  // Croissant creusé dans la pierre (relief de l'anneau aplani dans Blender).
  "stele-crepuscule.glb": "stele-crepuscule/modele/model-creuse.glb",
};
const INSIGNIA = {
  "insigne-aube.webp": "insigne-aube/generated_image.png",
  // Reprise de la bannière du pont (lune ronde au sourire, corne en croissant).
  "insigne-crepuscule.webp": "insigne-crepuscule/v2/generated_image.png",
};

await mkdir(OUT, { recursive: true });
for (const [name, source] of Object.entries(MODELS)) {
  await copyFile(path.join(TRIPO, source), path.join(OUT, name));
  console.log(`${name.padEnd(24)} ${((await stat(path.join(OUT, name))).size / 1e6).toFixed(2)} Mo`);
}
for (const [name, source] of Object.entries(INSIGNIA)) {
  await sharp(path.join(TRIPO, source)).resize(512, 768, { fit: "fill" }).webp({ quality: 88 }).toFile(path.join(OUT, name));
  console.log(`${name.padEnd(24)} ${((await stat(path.join(OUT, name))).size / 1e3).toFixed(0)} ko`);
}
