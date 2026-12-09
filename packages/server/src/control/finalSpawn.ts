import type { Position, StartZone } from "@arena/shared";

// Réapparition en finale (décidée le 2026-12-09) : la zone de jeu se resserre vers le centre de la carte, et la zone de
// départ d'un camp finit dehors (un mort y revenait pour mourir de la zone en rentrant). Quand sa place de départ est
// hors de la zone sûre, le mort revient plutôt :
//   - au pied d'une zone que son camp tient et qui est dans la zone sûre, la plus éloignée du centre ;
//   - à défaut, au pied de la zone la plus proche de la zone sûre (du centre), quel que soit son propriétaire.
// La zone sûre est comptée avec une marge : elle continue de se resserrer pendant que le joueur revient.
// Retourne la zone où le faire réapparaître (null : sa zone de départ convient).

// Marge (m) prise sur le rayon de la zone sûre.
export const FINAL_SPAWN_MARGIN = 6;

export interface FinalSpawnInput {
  // Zone de départ du camp, rayon de la zone sûre (centre de la carte), stèles des zones et leur propriétaire (camp,
  // -1 : personne), camp du mort, rayon autour de la stèle où le placer.
  start: StartZone;
  safeRadius: number;
  steles: readonly Position[];
  owners: readonly number[];
  camp: number;
  spawnRadius: number;
}

export function finalSpawnZone({ start, safeRadius, steles, owners, camp, spawnRadius }: FinalSpawnInput): StartZone | null {
  const limit = safeRadius - FINAL_SPAWN_MARGIN;
  const inside = (p: Position, radius: number) => Math.hypot(p.x, p.z) + radius <= limit;
  if (inside(start, start.radius)) return null;
  if (!steles.length) return null;
  const fromCenter = (p: Position) => Math.hypot(p.x, p.z);
  const held = steles.filter((stele, index) => owners[index] === camp && inside(stele, spawnRadius));
  const stele = held.length
    ? held.reduce((a, b) => (fromCenter(b) > fromCenter(a) ? b : a))
    : steles.reduce((a, b) => (fromCenter(b) < fromCenter(a) ? b : a));
  return { x: stele.x, z: stele.z, radius: spawnRadius };
}
