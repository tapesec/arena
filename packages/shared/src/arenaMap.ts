// La carte du jeu, composée dans l'éditeur : l'arène de gladiateurs du 3v3 (maps/arene3v3.json, voir skirmish.ts), avec sa
// géométrie de jeu (relief, décors qui bloquent, zones de départ), partagée par le serveur et le client.
import arene3v3 from "./maps/arene3v3.json";
import { encodeHeights, type GameMap, type MapBox } from "./gameMap";
import { MapGeometry } from "./mapGeometry";

export const SKIRMISH_MAP = arene3v3 as unknown as GameMap;

export interface StartZone {
  x: number;
  z: number;
  radius: number;
}

// Sa géométrie, son côté (m, centre en (0, 0)) et les zones de départ des deux équipes (liaisons vivantes : useArena les
// remplace, dans les tests, pour tous les modules qui les importent).
export let ARENA = new MapGeometry(SKIRMISH_MAP);
export let ARENA_SIZE = SKIRMISH_MAP.size;
export let START_ZONES = startZones(SKIRMISH_MAP);

function startZones(map: GameMap): StartZone[] {
  const zones = map.starts.slice(0, 2).map(({ x, z, radius }) => ({ x, z, radius }));
  if (zones.length < 2) throw new Error(`carte ${map.name} : il faut deux zones de départ`);
  return zones;
}

// Tests : jouer sur une autre carte (une carte plate et vide pour les règles de combat, par exemple).
export function useArena(map: GameMap) {
  ARENA = new MapGeometry(map);
  ARENA_SIZE = map.size;
  START_ZONES = startZones(map);
}

// Carte de test de 150 m : sol plat à 0 (ou « height »), avec ces boîtes de décors.
export function testArenaMap(options: { height?: (x: number, z: number) => number; boxes?: MapBox[] } = {}): GameMap {
  const size = 150;
  const side = size + 1;
  const heights = new Float32Array(side * side);
  if (options.height) for (let iz = 0; iz < side; iz++) for (let ix = 0; ix < side; ix++) heights[iz * side + ix] = options.height(ix - size / 2, iz - size / 2);
  return {
    ...SKIRMISH_MAP,
    size,
    heights: encodeHeights(heights),
    play: { boxes: options.boxes ?? [], walk: [] },
    objects: [],
  };
}
