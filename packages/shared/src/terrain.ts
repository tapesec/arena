import { ARENA } from "./arenaMap";

// Relief de l'arène : celui de la carte de l'éditeur, avec le dessus des décors praticables (marches, estrade). Partagé
// entre le serveur (ligne de vue) et le client (affichage, hauteur des personnages et des marques au sol).

// Sol en (x, z) : le relief, ou le dessus d'un décor praticable (bord de la carte au-delà).
export function terrainHeight(x: number, z: number): number {
  return ARENA.ground(x, z);
}
