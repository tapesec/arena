// Play geometry of a map without opening the editor: rewrites the boxes of the decors that block (MapPlay.boxes), as
// the editor does when it saves (see MapStage.playData), from the objects of the map and the catalogue. The tops of the
// walkable decors (MapPlay.walk) need their 3D shapes: they are left as the editor wrote them.
// Usage: npx tsx scripts/map-play.mts <map>   (a file of packages/shared/src/maps, without .json)
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatGameMap, type GameMap } from "../packages/shared/src/index";
import { decorBoxes, type CollisionPart } from "../packages/client/src/mapWalk";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const name = process.argv[2];
if (!name) throw new Error("usage: npx tsx scripts/map-play.mts <map>");
const file = path.join(ROOT, "packages/shared/src/maps", `${name}.json`);
const map = JSON.parse(readFileSync(file, "utf8")) as GameMap;
const catalog = JSON.parse(readFileSync(path.join(ROOT, "packages/client/src/mapCatalog.json"), "utf8")) as {
  items: { id: string; min: number[]; max: number[]; parts?: CollisionPart[] }[];
};
const items = new Map(catalog.items.map((item) => [item.id, item]));
const round = (v: number) => Math.round(v * 1000) / 1000;
const boxes = map.objects
  .filter((object) => !object.walkable)
  .flatMap((object) => decorBoxes(object, (asset) => items.get(asset)))
  .map((box) => ({ ...box, x: round(box.x), z: round(box.z), ry: round(box.ry), minX: round(box.minX), maxX: round(box.maxX), minZ: round(box.minZ), maxZ: round(box.maxZ), bottom: round(box.bottom), top: round(box.top) }));
map.play = { boxes, walk: map.play?.walk ?? [] };
writeFileSync(file, formatGameMap(map));
console.log(`${name}: ${boxes.length} boxes`);
