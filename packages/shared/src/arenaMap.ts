// La carte du jeu : celle de l'éditeur (maps/arene.json), et sa géométrie de jeu (relief, décors qui bloquent, pont, eau,
// zones de départ) partagée par le serveur et le client.
import arene from "./maps/arene.json";
import type { GameMap } from "./gameMap";
import { MapGeometry } from "./mapGeometry";

export const ARENA_MAP = arene as unknown as GameMap;
export const ARENA = new MapGeometry(ARENA_MAP);
