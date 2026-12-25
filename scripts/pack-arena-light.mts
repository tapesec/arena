// Second half of scripts/bake-arena-light.py and scripts/paint-arena-floor.py: packs the raw pictures they left, one or
// both, into the game's sources.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { arenaLightKey } from "../packages/client/src/game/arenaLight";
import { SKIRMISH_MAP } from "../packages/shared/src/index";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../packages/client/src/game");
const LIGHT = path.join(tmpdir(), "arena-light.raw");
const FLOOR = path.join(tmpdir(), "arena-floor.raw");
if (!existsSync(LIGHT) && !existsSync(FLOOR)) throw new Error("nothing to pack: run one of the two Blender scripts first");

// (Same sizes as in the Blender scripts.)
if (existsSync(LIGHT)) {
  // Lossless: each channel is a light of its own, which lossy color would mix.
  const { size } = await sharp(readFileSync(LIGHT), { raw: { width: 320, height: 448, channels: 3 } }).webp({ lossless: true }).toFile(path.join(OUT, "arenaLight.webp"));
  writeFileSync(path.join(OUT, "arenaLight.json"), `${JSON.stringify({ key: arenaLightKey(SKIRMISH_MAP) })}\n`);
  rmSync(LIGHT);
  console.log(`arenaLight.webp: ${Math.round(size / 1024)} KB`);
}
if (existsSync(FLOOR)) {
  const { size } = await sharp(readFileSync(FLOOR), { raw: { width: 2688, height: 3762, channels: 3 } }).resize(1792, 2508).webp({ quality: 88, smartSubsample: true }).toFile(path.join(OUT, "arenaFloor.webp"));
  rmSync(FLOOR);
  console.log(`arenaFloor.webp: ${Math.round(size / 1024)} KB`);
}
