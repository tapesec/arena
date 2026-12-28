// Ce que le jeu charge pour afficher une carte : les pièces de décor qu'elle utilise (objets posés),
// les bibliothèques qui les contiennent, et les textures de sa peinture du sol. Sert au jeu
// (bibliothèques réduites à publier, voir scripts/build-map-decor.ts) et à la liste des fichiers publiés
// (productionAssets.ts).
import type { GameMap } from "@arena/shared";
import catalogJson from "./mapCatalog.json";
import { GROUND_PAINT_TEXTURES } from "./game/groundPaintMaterial";

const CATALOG = catalogJson as { libraries: { pack: string; file: string }[] };

// Pièces (« pack/Nom ») affichées pour cette carte.
export function mapDecorAssets(map: GameMap): Set<string> {
  const assets = new Set<string>();
  for (const object of map.objects) assets.add(object.asset);
  return assets;
}

// Bibliothèques de décor (fichiers .glb du catalogue) qui contiennent ces pièces.
export function mapDecorLibraries(map: GameMap): { pack: string; file: string }[] {
  const packs = new Set([...mapDecorAssets(map)].map((asset) => asset.split("/")[0]));
  return CATALOG.libraries.filter((library) => packs.has(library.pack));
}

// Folder of the arena's reduced decor libraries in public/models/decor (built by scripts/build-map-decor.ts).
export const MAP_DECOR_FOLDER = "arena3v3";

// Path (in public/) of one of the arena's decor libraries in the published game.
export function mapDecorPath(file: string): string {
  return `models/decor/${MAP_DECOR_FOLDER}/${file}`;
}

// Textures de la peinture du sol (dans public/models/ground/).
export function mapGroundTextures(map: GameMap): string[] {
  return map.paint.layers.map((layer) => GROUND_PAINT_TEXTURES[layer]?.file).filter((file): file is string => !!file);
}
