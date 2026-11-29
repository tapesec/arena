import type { GameMap } from "@arena/shared";

// Plantes de chaque camp (contrôle de zones) : dans une zone tenue par l'Aube, les plantes mortes du Crépuscule
// laissent place à des arbres et des fleurs ; dans une zone du Crépuscule, l'inverse. Module sans 3D : la publication
// des décors (scripts/build-map-decor.ts) y lit les plantes à garder.
const LIVE_TREE = /\/(Tree_(Birch|Poplar|Oak|Maple|Pine|Spruce)|Palm_Tree)/;
const LIVE_LOW = /\/(Bush_(Round|Berry|Flowering)|Flower_(Daisy|Poppy|Tulip|Bluebell|Lavender)|Fern_|Grass_Tall)/;
const DEAD_TREE = /\/(Tree_Dead|Tree_Gnarled)/;
const DEAD_LOW = /\/(Bush_Thorn_Dead|Mushroom_Glow|Mushroom_Cluster)/;
const LIVE_TREES = ["hf-nature/Tree_Birch_01", "hf-nature/Tree_Poplar_01", "hf-nature/Tree_Oak_01", "hf-nature/Tree_Maple_01"];
const LIVE_LOWS = ["hf-nature/Bush_Flowering_01", "hf-nature/Flower_Daisy_01", "hf-nature/Flower_Poppy_01", "hf-nature/Bush_Round_01"];
const DEAD_TREES = ["hf-nature/Tree_Dead_01", "hf-nature/Tree_Dead_02", "hf-temple/Tree_Gnarled_Crooked_01", "hf-temple/Tree_Gnarled_Weeping_01"];
const DEAD_LOWS = ["hf-temple/Bush_Thorn_Dead_01", "hf-dungeon/Mushroom_Glow_01", "hf-nature/Mushroom_Cluster_01"];

// Plante de l'autre camp à mettre à la place de « asset » dans une zone tenue par « owner » (null : on garde la sienne).
// Le choix dans la liste dépend de l'objet (toujours le même pour un objet donné).
export function zoneCounterpart(asset: string, owner: 0 | 1, id: string): string | null {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (Math.imul(hash, 31) + id.charCodeAt(i)) | 0;
  const pick = (list: string[]) => list[Math.abs(hash) % list.length];
  if (owner === 1 && LIVE_TREE.test(asset)) return pick(DEAD_TREES);
  if (owner === 1 && LIVE_LOW.test(asset)) return pick(DEAD_LOWS);
  if (owner === 0 && DEAD_TREE.test(asset)) return pick(LIVE_TREES);
  if (owner === 0 && DEAD_LOW.test(asset)) return pick(LIVE_LOWS);
  return null;
}


// Toutes les plantes qui peuvent remplacer un objet de la carte, quel que soit le camp qui tient sa zone.
export function zoneCounterparts(map: GameMap): Set<string> {
  const assets = new Set<string>();
  for (const object of map.objects) {
    for (const owner of [0, 1] as const) {
      const target = zoneCounterpart(object.asset, owner, object.id);
      if (target) assets.add(target);
    }
  }
  return assets;
}
