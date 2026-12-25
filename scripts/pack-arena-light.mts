// Second half of scripts/bake-arena-light.py (run it first): packs its raw picture into the game's sources.
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { arenaLightKey } from "../packages/client/src/game/arenaLight";
import { SKIRMISH_MAP } from "../packages/shared/src/index";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../packages/client/src/game");
const raw = readFileSync(path.join(tmpdir(), "arena-light.raw"));
// (Same size as in the Blender script. Lossless: each channel is a light of its own, which lossy color would mix.)
const { size } = await sharp(raw, { raw: { width: 320, height: 448, channels: 3 } }).webp({ lossless: true }).toFile(path.join(OUT, "arenaLight.webp"));
writeFileSync(path.join(OUT, "arenaLight.json"), `${JSON.stringify({ key: arenaLightKey(SKIRMISH_MAP) })}\n`);
console.log(`arenaLight.webp: ${Math.round(size / 1024)} KB`);
