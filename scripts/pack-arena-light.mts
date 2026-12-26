// Second half of scripts/bake-arena-light.py, scripts/paint-arena-floor.py, paint-arena-drapes.py, paint-arena-awnings.py,
// paint-arena-stone.py and paint-arena-carvings.py: packs the raw pictures they left, one or several, into the game's
// sources.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { arenaLightKey } from "../packages/client/src/game/arenaLight";
import { SKIRMISH_MAP } from "../packages/shared/src/index";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../packages/client/src/game");
// The pictures: out of git, published by npm run deploy-assets.
const PUBLISHED = path.resolve(OUT, "../../public/pictures/arena");
mkdirSync(PUBLISHED, { recursive: true });
const LIGHT = path.join(tmpdir(), "arena-light.raw");
const FLOOR = path.join(tmpdir(), "arena-floor.raw");
const DRAPES = path.join(tmpdir(), "arena-drapes.raw");
const AWNINGS = path.join(tmpdir(), "arena-awnings.raw");
// The others, with nothing particular to them: name in the game, size painted, size packed.
const PICTURES = [
  { from: "arena-stone", to: "arenaStone", painted: [2048, 1024], packed: [1536, 768] },
  { from: "arena-slab", to: "arenaSlab", painted: [512, 512], packed: [512, 512] },
  { from: "arena-carvings", to: "arenaCarvings", painted: [3072, 2048], packed: [1536, 1024] },
].map((picture) => ({ ...picture, file: path.join(tmpdir(), `${picture.from}.raw`) }));
if (![LIGHT, FLOOR, DRAPES, AWNINGS, ...PICTURES.map(({ file }) => file)].some((file) => existsSync(file))) throw new Error("nothing to pack: run one of the Blender scripts first");

// (Same sizes as in the Blender scripts.)
if (existsSync(LIGHT)) {
  // Lossless: each channel is a light of its own, which lossy color would mix.
  const { size } = await sharp(readFileSync(LIGHT), { raw: { width: 320, height: 448, channels: 3 } }).webp({ lossless: true }).toFile(path.join(PUBLISHED, "arenaLight.webp"));
  writeFileSync(path.join(OUT, "arenaLight.json"), `${JSON.stringify({ key: arenaLightKey(SKIRMISH_MAP) })}\n`);
  rmSync(LIGHT);
  console.log(`arenaLight.webp: ${Math.round(size / 1024)} KB`);
}
if (existsSync(FLOOR)) {
  const { size } = await sharp(readFileSync(FLOOR), { raw: { width: 2688, height: 3762, channels: 3 } }).resize(1792, 2508).webp({ quality: 88, smartSubsample: true }).toFile(path.join(PUBLISHED, "arenaFloor.webp"));
  rmSync(FLOOR);
  console.log(`arenaFloor.webp: ${Math.round(size / 1024)} KB`);
}
if (existsSync(DRAPES)) {
  // (exact: the color is kept where the cloth is cut out, or its edge would turn dark from afar.)
  const { size } = await sharp(readFileSync(DRAPES), { raw: { width: 3072, height: 1664, channels: 4 } }).resize(1536, 832).webp({ quality: 88, smartSubsample: true, exact: true }).toFile(path.join(PUBLISHED, "arenaDrapes.webp"));
  rmSync(DRAPES);
  console.log(`arenaDrapes.webp: ${Math.round(size / 1024)} KB`);
}
if (existsSync(AWNINGS)) {
  const { size } = await sharp(readFileSync(AWNINGS), { raw: { width: 2048, height: 2048, channels: 3 } }).resize(1024, 1024).webp({ quality: 86, smartSubsample: true }).toFile(path.join(PUBLISHED, "arenaAwnings.webp"));
  rmSync(AWNINGS);
  console.log(`arenaAwnings.webp: ${Math.round(size / 1024)} KB`);
}
for (const { file, to, painted, packed } of PICTURES) {
  if (!existsSync(file)) continue;
  const { size } = await sharp(readFileSync(file), { raw: { width: painted[0], height: painted[1], channels: 3 } }).resize(packed[0], packed[1]).webp({ quality: 86, smartSubsample: true }).toFile(path.join(PUBLISHED, `${to}.webp`));
  rmSync(file);
  console.log(`${to}.webp: ${Math.round(size / 1024)} KB`);
}
