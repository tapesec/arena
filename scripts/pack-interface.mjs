// Pictures of the 3v3 interface, from those painted for the mockups (maquettes/sources/w3) to public/pictures, out of
// git: faces/ (head of each character, square, for the round portraits of the fight), fighters/ (the whole character)
// and abilities/ (painted icons). Then npm run deploy-assets publishes them.
//
//   node scripts/pack-interface.mjs
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FROM = path.join(ROOT, "maquettes/sources/w3");
const TO = path.join(ROOT, "packages/client/public/pictures");
const FACE_SIZE = 256;

// Middle of the face in the picture and width of the square around it, for each camp (0: Dawn, 1: Dusk).
const FACES = {
  gardien: [[487, 420, 440], [565, 320, 430]],
  pretre: [[574, 290, 430], [544, 420, 470]],
  arcaniste: [[540, 370, 380], [580, 355, 380]],
  lame: [[558, 400, 330], [560, 450, 360]],
};
const ABILITIES = [
  "attack", "batSwarm", "bite", "bloodMoon", "charge", "fireElementals", "firebolt", "frostNova", "guard", "heal", "holyShockwave",
  "iceWall", "lacerate", "lightStep", "parasol", "powerStrike", "shieldBash", "smite", "soar", "sunstroke", "thrust",
];

for (const folder of ["faces", "fighters", "abilities"]) mkdirSync(path.join(TO, folder), { recursive: true });
for (const [classId, camps] of Object.entries(FACES)) {
  for (const [camp, [x, y, size]] of camps.entries()) {
    const picture = path.join(FROM, `${classId[0]}${camp}.webp`);
    copyFileSync(picture, path.join(TO, "fighters", `${classId}-${camp}.webp`));
    await sharp(picture)
      .extract({ left: x - size / 2, top: y - size / 2, width: size, height: size })
      .resize(FACE_SIZE)
      .webp({ quality: 84 })
      .toFile(path.join(TO, "faces", `${classId}-${camp}.webp`));
  }
}
for (const id of ABILITIES) copyFileSync(path.join(FROM, `i-${id}.webp`), path.join(TO, "abilities", `${id}.webp`));
