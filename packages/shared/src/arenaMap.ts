// Les cartes du jeu, composées dans l'éditeur : l'arène des parties (maps/arene.json) et l'arène d'entraînement du
// tutoriel (maps/entrainement.json), avec la géométrie de jeu de la carte en vigueur (relief, décors qui bloquent, pont,
// eau, zones de départ), partagée par le serveur et le client.
import arene from "./maps/arene.json";
import entrainement from "./maps/entrainement.json";
import arene3v3 from "./maps/arene3v3.json";
import { encodeBase64, encodeHeights, type GameMap, type MapBox } from "./gameMap";
import { MapGeometry } from "./mapGeometry";

export const MATCH_MAP = arene as unknown as GameMap;
export const TRAINING_MAP = entrainement as unknown as GameMap;
// The gladiator arena of the 3v3 format (see skirmish.ts).
export const SKIRMISH_MAP = arene3v3 as unknown as GameMap;

export interface StartZone {
  x: number;
  z: number;
  radius: number;
}

// Carte en vigueur, sa géométrie, son côté (m, centre en (0, 0)) et les zones de départ des deux équipes (liaisons
// vivantes : useMap les remplace pour tous les modules qui les importent).
export let ARENA_MAP = MATCH_MAP;
export let ARENA = new MapGeometry(ARENA_MAP);
export let ARENA_SIZE = ARENA_MAP.size;
export let START_ZONES = startZones(ARENA_MAP);

function startZones(map: GameMap): StartZone[] {
  const zones = map.starts.slice(0, 2).map(({ x, z, radius }) => ({ x, z, radius }));
  if (zones.length < 2) throw new Error(`carte ${map.name} : il faut deux zones de départ`);
  return zones;
}

// Changer de carte en vigueur : le client avant d'entrer dans le tutoriel ou une partie, le serveur le temps de faire
// tourner la salle du tutoriel (withMap). La géométrie de chaque carte n'est calculée qu'une fois.
const geometries = new Map<GameMap, MapGeometry>([[MATCH_MAP, ARENA]]);
export function useMap(map: GameMap) {
  if (map === ARENA_MAP) return;
  let geometry = geometries.get(map);
  if (!geometry) geometries.set(map, (geometry = new MapGeometry(map)));
  ARENA_MAP = map;
  ARENA = geometry;
  ARENA_SIZE = map.size;
  START_ZONES = startZones(map);
}

// The published client starts with a light copy of the 8v8 map, without its ground, relief and decor (see lightMatchMap in
// packages/client/vite.config.ts): this fills it in once the whole map has been downloaded. The object stays the same.
export function completeMatchMap(map: GameMap) {
  Object.assign(MATCH_MAP, map);
  const geometry = new MapGeometry(MATCH_MAP);
  geometries.set(MATCH_MAP, geometry);
  if (ARENA_MAP === MATCH_MAP) ARENA = geometry;
}

// Exécute fn sur cette carte, puis revient à la précédente. Le serveur n'a qu'une carte en vigueur pour toutes ses
// salles : la salle du tutoriel l'emprunte le temps de chacun de ses appels (sans attente : rien d'autre ne tourne
// entre-temps), les parties gardent la leur.
export function withMap<T>(map: GameMap, fn: () => T): T {
  const previous = ARENA_MAP;
  useMap(map);
  try {
    return fn();
  } finally {
    useMap(previous);
  }
}

// Tests : jouer sur une autre géométrie (une carte plate et vide pour les règles de combat, par exemple). Garder la même
// taille que la carte du jeu : ARENA_SIZE et START_ZONES restent ceux de la carte en vigueur.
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
