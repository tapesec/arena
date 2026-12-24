// Ce que le jeu charge pour afficher une carte : les pièces de décor qu'elle utilise (objets posés, végétation dispersée,
// forêt de la couronne), les bibliothèques qui les contiennent, et les textures de sa peinture du sol. Sert au jeu
// (bibliothèques réduites à publier, voir scripts/build-map-decor.ts) et à la liste des fichiers publiés
// (productionAssets.ts).
import { SKIRMISH_MAP, TRAINING_MAP, type GameMap } from "@arena/shared";
import catalogJson from "./mapCatalog.json";
import { GROUND_PAINT_TEXTURES } from "./game/groundPaintMaterial";
import { rimAssets } from "./mapRim";
import { zoneCounterparts } from "./zonePlants";

const CATALOG = catalogJson as { libraries: { pack: string; file: string }[] };

// Pièces (« pack/Nom ») affichées pour cette carte.
export function mapDecorAssets(map: GameMap): Set<string> {
  const assets = new Set<string>();
  for (const object of map.objects) assets.add(object.asset);
  for (const rule of map.scatter ?? []) for (const asset of rule.assets) assets.add(asset);
  for (const asset of rimAssets()) assets.add(asset);
  // Contrôle de zones : les plantes de l'autre camp, qui remplacent celles d'une zone prise.
  for (const asset of zoneCounterparts(map)) assets.add(asset);
  return assets;
}

// Bibliothèques de décor (fichiers .glb du catalogue) qui contiennent ces pièces.
export function mapDecorLibraries(map: GameMap): { pack: string; file: string }[] {
  const packs = new Set([...mapDecorAssets(map)].map((asset) => asset.split("/")[0]));
  return CATALOG.libraries.filter((library) => packs.has(library.pack));
}

// Folder of a map's reduced decor libraries in public/models/decor (built by scripts/build-map-decor.ts): one per
// map, so the tutorial downloads only its own pieces, not the arena's. Matched by name, since the map shown may be a
// copy of the shared one.
export function mapDecorFolder(map: GameMap): string {
  return map.name === TRAINING_MAP.name ? "training" : map.name === SKIRMISH_MAP.name ? "arena3v3" : "arena";
}

// Path (in public/) of one of a map's decor libraries in the published game.
export function mapDecorPath(map: GameMap, file: string): string {
  return `models/decor/${mapDecorFolder(map)}/${file}`;
}

// Textures de la peinture du sol (dans public/models/ground/).
export function mapGroundTextures(map: GameMap): string[] {
  return map.paint.layers.map((layer) => GROUND_PAINT_TEXTURES[layer]?.file).filter((file): file is string => !!file);
}
