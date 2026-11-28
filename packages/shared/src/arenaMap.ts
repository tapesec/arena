// La carte du jeu : celle de l'éditeur (maps/arene.json), et sa géométrie de jeu (relief, décors qui bloquent, pont, eau,
// zones de départ) partagée par le serveur et le client.
import arene from "./maps/arene.json";
import { encodeBase64, encodeHeights, type GameMap, type MapBox } from "./gameMap";
import { MapGeometry } from "./mapGeometry";

export const ARENA_MAP = arene as unknown as GameMap;
// Géométrie en vigueur (liaison vivante : useArena la remplace pour tous les modules qui l'importent).
export let ARENA = new MapGeometry(ARENA_MAP);

// Tests : jouer sur une autre carte (une carte plate et vide pour les règles de combat, par exemple). Garder la même
// taille que la carte du jeu : ARENA_SIZE et START_ZONES sont fixés au chargement.
export function useArena(map: GameMap) {
  ARENA = new MapGeometry(map);
}

// Carte de test de la taille de celle du jeu : sol plat à 0 (ou « height »), sans eau, avec ces boîtes de décors.
export function testArenaMap(options: { height?: (x: number, z: number) => number; boxes?: MapBox[] } = {}): GameMap {
  const size = ARENA_MAP.size;
  const side = size + 1;
  const heights = new Float32Array(side * side);
  if (options.height) for (let iz = 0; iz < side; iz++) for (let ix = 0; ix < side; ix++) heights[iz * side + ix] = options.height(ix - size / 2, iz - size / 2);
  return {
    ...ARENA_MAP,
    heights: encodeHeights(heights),
    zones: encodeBase64(new Uint8Array(side * side)),
    play: { boxes: options.boxes ?? [], walk: [] },
    objects: [],
  };
}
