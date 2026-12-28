// Pictures of the 3v3 interface, from their sources (on the designer's computer, ~/devProject/tripo-out/interface-3v3) to
// public/pictures, out of git: faces/ (head of each character, square, for the round portraits of the fight), fighters/ (the whole character),
// abilities/ (painted icons), lobby/ (backdrops and materials) and home/ (the film and its poster). Then npm run deploy-assets publishes them.
//
//   node scripts/pack-interface.mjs
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FROM = path.join(homedir(), "devProject/tripo-out/interface-3v3");
const TO = path.join(ROOT, "packages/client/public/pictures");
const FACE_SIZE = 256;

// Where the face is in each picture, for each camp (0: Dawn, 1: Dusk).
const FIGHTERS = JSON.parse(readFileSync(path.join(ROOT, "packages/client/src/hud/lobby/fighters.json"), "utf8"));
const ABILITIES = [
  "attack", "batSwarm", "bite", "bloodMoon", "charge", "fireElementals", "firebolt", "frostNova", "guard", "heal", "holyShockwave",
  "iceWall", "lacerate", "lightStep", "parasol", "powerStrike", "shieldBash", "smite", "soar", "spellAttack", "sunstroke", "thrust",
];

const LOBBY = { dawn: "fond-aube", dusk: "fond-crepuscule", nacre: "nacre", obsidian: "obsidian" };

for (const folder of ["faces", "fighters", "abilities", "lobby", "home"]) mkdirSync(path.join(TO, folder), { recursive: true });
for (const [classId, { face, size: sizes }] of Object.entries(FIGHTERS)) {
  for (const [camp, [x, y]] of face.entries()) {
    const size = sizes[camp];
    const picture = path.join(FROM, `${classId[0]}${camp}.webp`);
    copyFileSync(picture, path.join(TO, "fighters", `${classId}-${camp}.webp`));
    await sharp(picture)
      .extract({ left: x - size / 2, top: y - size / 2, width: size, height: size })
      .resize(FACE_SIZE)
      .webp({ quality: 84 })
      .toFile(path.join(TO, "faces", `${classId}-${camp}.webp`));
  }
}
for (const [name, picture] of Object.entries(LOBBY)) copyFileSync(path.join(FROM, `${picture}.webp`), path.join(TO, "lobby", `${name}.webp`));
copyFileSync(path.join(FROM, "accueil-affiche.webp"), path.join(TO, "home/fight.webp"));
copyFileSync(path.join(FROM, "accueil-combat.mp4"), path.join(TO, "home/fight.mp4"));
for (const id of ABILITIES) copyFileSync(path.join(FROM, `i-${id}.webp`), path.join(TO, "abilities", `${id}.webp`));
