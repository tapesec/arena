import { ARENA } from "./arenaMap";
import { SIGHT_EYE } from "./mapGeometry";

// Relief de l'arène : celui de la carte de l'éditeur, avec le dessus des décors praticables (pont, pontons). Partagé
// entre le serveur (ligne de vue) et le client (affichage, hauteur des personnages et des marques au sol).

// Zones ouvertes de l'ancienne arène (forêt du client, tant que la carte de l'éditeur n'y est pas affichée).
export const OPEN_AREAS = [
  { minX: 26, maxX: 48, minZ: -10, maxZ: 30 },
  { minX: -48, maxX: -26, minZ: -30, maxZ: 10 },
];

// Hauteur des yeux au-dessus du sol (lignes de vue).
export const EYE_HEIGHT = SIGHT_EYE;

// Sol en (x, z) : le relief, ou le dessus d'un décor praticable (bord de la carte au-delà).
export function terrainHeight(x: number, z: number): number {
  return ARENA.ground(x, z);
}
