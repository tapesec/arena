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
  "attack", "batSwarm", "bite", "bloodMoon", "fireElementals", "firebolt", "frostNova", "guard", "heal", "holyShockwave",
  "iceWall", "lacerate", "lightStep", "parasol", "powerStrike", "shieldBash", "smite", "soar", "spellAttack", "sunstroke", "thrust",
];
// Painted four to a picture (two by two, a white line between them), cut here (null: a painting not kept).
const SHEETS = "icones-2026-12-30";
const ON_SHEETS = {
  "planche-gardien": [null, "batteringRam", "rift", "idol"],
  "planche-pretre": ["divineShield", "lightPillar", "faithCall", "renew"],
  "planche-arcaniste": ["frostbolt", null, "bubble", "toad"],
  "planche-lame-crepuscule": ["stalk", "bloodPact", "openWound", "bloodCall"],
  "planche-lame-aube": ["thrownParasol", "backlight", "plantedParasol", "daybreak"],
  "planche-fronde": [null, "slingAttack", "glassBead", null],
  "planche-tireur-aube": [null, "standingMirror", "passage", "highNoon"],
  "planche-tireur-crepuscule": ["buckshot", "contract", "grapple", "smokeBomb"],
  "planche-batisseur": ["pillar", null, "thrownPickaxe", "dynamite"],
  "planche-necromancien": ["net", "golem", "blight", "dread"],
  "planche-batisseur-2": ["ballista", "heavyBlow", "minecart", "cigarPuff"],
  "planche-necromancien-2": ["tremor", "baleBolt", "consumption", "raiseDead"],
  "planche-tireur-aube-2": ["baleLink", "vanish", "stunBead", "veilLeap"],
  "planche-tireur-3": ["ricochet", "sandTornado", "poisonBolt", "handsUp"],
  "planche-tireur-crepuscule-2": ["gunButt", "wolfTrap", "thievingRaven", "specterTouch"],
  "planche-riposte": [null, "riposte", null, null],
  "planche-retouches": [null, "charge", "mirrorImage", null],
};
// Painted alone, with room added all round (share of its size).
const ALONE = { crossbowAttack: ["arbalete-carreau-reel", 0.05], tunnel: ["tunnel", 0] };
const ICON_SIZE = 168;
// Too dark once small.
const BRIGHTER = { mirrorImage: 1.5, riposte: 1.3 };
// Room added above and on both sides (pixels of the sheet), for the hexagon of the lobby.
const ROOM = { riposte: 60 };

const LOBBY = { dawn: "fond-aube", dusk: "fond-crepuscule", nacre: "nacre", obsidian: "obsidian" };

for (const folder of ["faces", "fighters", "abilities", "lobby", "home"]) mkdirSync(path.join(TO, folder), { recursive: true });
for (const [classId, { face, size: sizes }] of Object.entries(FIGHTERS)) {
  for (const [camp, at] of face.entries()) {
    // (A class of one camp only.)
    if (!at) continue;
    const [x, y] = at;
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
for (const id of ABILITIES) copyFileSync(path.join(FROM, `i-${id}.webp`), path.join(TO, "abilities", `${id}.webp`));
for (const [id, [name, share]] of Object.entries(ALONE)) {
  const picture = path.join(FROM, SHEETS, `${name}.png`);
  const room = Math.round((await sharp(picture).metadata()).width * share);
  const framed = await sharp(picture).extend({ top: room, bottom: room, left: room, right: room, extendWith: "copy" }).toBuffer();
  await sharp(framed).resize(ICON_SIZE).webp({ quality: 86 }).toFile(path.join(TO, "abilities", `${id}.webp`));
}
for (const [sheet, ids] of Object.entries(ON_SHEETS)) {
  const picture = path.join(FROM, SHEETS, `${sheet}.png`);
  const { width } = await sharp(picture).metadata();
  // (Past the white line and the soft edge along it.)
  const margin = Math.round(width / 85);
  const size = width / 2 - 2 * margin;
  for (const [i, id] of ids.entries()) {
    if (!id) continue;
    const room = ROOM[id] ?? 0;
    const framed = await sharp(picture)
      .extract({ left: (i % 2) * (width / 2) + margin, top: Math.floor(i / 2) * (width / 2) + margin, width: size, height: size })
      .extend({ top: room, left: room / 2, right: room / 2, extendWith: "copy" })
      .toBuffer();
    await sharp(framed)
      .resize(ICON_SIZE)
      .modulate({ brightness: BRIGHTER[id] ?? 1 })
      .webp({ quality: 86 })
      .toFile(path.join(TO, "abilities", `${id}.webp`));
  }
}
