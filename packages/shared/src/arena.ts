import type { Position } from "./movement";
import { ARENA } from "./arenaMap";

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
