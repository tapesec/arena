import type { Position } from "./movement";
import { ARENA } from "./arenaMap";

// Ancienne arène (village procédural de 100 m), encore habillée par le client tant que la carte de l'éditeur n'y est pas
// affichée ; sans effet sur les règles.
// Nature d'un obstacle : elle dit au client comment l'habiller.
export type ObstacleKind = "house" | "stall" | "crates" | "wall" | "shed" | "fence";

// Obstacle rectangulaire aligné sur les axes, vu de dessus.
export interface Obstacle {
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  kind: ObstacleKind;
}

// Place pavée au centre du hameau, dégagée : rien n'y cache la vue, hormis deux étals sur ses bords.
export const PLAZA = { x: 0, z: 0, radius: 14 };

// Carte symétrique par rotation de 180° autour du centre : (x, z) ↔ (-x, -z), pour qu'aucune équipe
// ne soit avantagée. Première équipe en (-36, -36), seconde en (36, 36).
//  - au centre, un hameau : six maisons fermées autour de la place. Par moitié de carte, une large entrée,
//    un coin ouvert et une ruelle étroite ; la grande maison cache la place à qui arrive de son départ ;
//  - sur les approches, des piles de caisses qui coupent les lignes de vue ;
//  - sur les flancs, des murets pour contourner à couvert, et des cabanes ;
//  - deux grandes zones ouvertes, en (37, 10) et (-37, -10), où un groupe est exposé ;
//  - peu de couvert près des zones de départ.
const half = (o: Obstacle): Obstacle[] => [o, { ...o, x: -o.x, z: -o.z }];

export const OBSTACLES: Obstacle[] = [
  // Hameau : grandes maisons face aux départs (8 × 8 m), maisons moyennes (8 × 6 m) et petites (6 × 8 m).
  ...half({ x: 14, z: 14, halfWidth: 4, halfDepth: 4, kind: "house" }),
  ...half({ x: -6, z: 16, halfWidth: 4, halfDepth: 3, kind: "house" }),
  ...half({ x: 16, z: 3, halfWidth: 3, halfDepth: 4, kind: "house" }),
  // Étals de marché devant les petites maisons, au bord de la place.
  ...half({ x: 10, z: 3, halfWidth: 0.5, halfDepth: 0.9, kind: "stall" }),
  // Caisses et chariots sur les approches.
  ...half({ x: 22, z: 22, halfWidth: 1, halfDepth: 1, kind: "crates" }),
  ...half({ x: 18, z: -8, halfWidth: 1, halfDepth: 1, kind: "crates" }),
  // Flancs : murets et cabanes.
  ...half({ x: 24, z: -26, halfWidth: 0.4, halfDepth: 5, kind: "wall" }),
  ...half({ x: 8, z: -30, halfWidth: 4, halfDepth: 0.4, kind: "wall" }),
  ...half({ x: 36, z: -14, halfWidth: 2, halfDepth: 2, kind: "shed" }),
  // Un seul abri près de chaque zone de départ.
  ...half({ x: 22, z: 34, halfWidth: 4, halfDepth: 0.4, kind: "fence" }),
];

// Règles de l'arène, sur la carte de l'éditeur (voir arenaMap.ts et mapGeometry.ts).

// Repousse un cercle (un personnage) hors des décors qui arrêtent le passage.
export function resolveObstacleCollisions(pos: Position, radius: number): Position {
  return ARENA.pushOut(pos, ARENA.ground(pos.x, pos.z), radius);
}

// Ligne de vue : ni décor qui coupe la vue (plus haut que les yeux) ni relief entre les deux.
export function hasLineOfSight(a: Position, b: Position): boolean {
  return ARENA.hasLineOfSight(a, b);
}

// Vrai si un personnage de rayon "margin" peut aller de a à b en ligne droite sans toucher d'obstacle (ni marche trop
// haute).
export function hasClearPath(a: Position, b: Position, margin: number): boolean {
  return ARENA.clearPath(a, b, margin);
}

// Vrai si la position est dans un décor qui arrête le passage, élargi de "margin".
export function isInsideObstacle(pos: Position, margin: number): boolean {
  return ARENA.blocked(pos, margin);
}
