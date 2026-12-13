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

// Réapparition par vagues en finale (décidée le 2026-12-10) : le camp qui réapparaît encore revient tout entier d'un
// coup, toutes les `period` secondes, au lieu d'un par un (ses morts revenaient seuls et se faisaient éliminer).
// La première vague part à l'heure où le mort qui attend depuis le plus longtemps serait revenu (son propre compteur) ;
// sans mort à ce moment, à l'heure du premier qui meurt.

// Heure de la vague à venir : celle déjà prévue, sinon l'heure de retour la plus proche des morts (null : aucun mort).
export function finalWave(planned: number | null, deadAt: readonly number[]): number | null {
  if (planned !== null) return planned;
  return deadAt.length ? Math.min(...deadAt) : null;
}

// Vague partie (son heure est venue) : la suivante, une période plus tard (plusieurs si la partie a sauté du temps).
export function afterFinalWave(wave: number, elapsed: number, period: number): number {
  let next = wave;
  while (next <= elapsed && period > 0) next += period;
  return next;
}

// Last wave of a wiped camp (decided 2026-12-13): a camp whose players are all dead when the other camp reaches the
// threshold would lose at once (it no longer respawns). It gets one last wave instead, all its dead together from its
// own start zone: when the one dead the longest would have come back (their own countdown), or earlier, before the
// shrinking safe zone leaves that start zone (with FINAL_SPAWN_MARGIN, as finalSpawnZone counts it).
export interface LastWaveInput {
  // Return times of its dead (seconds of fight), its start zone, and the shrink: start (seconds of fight), starting and
  // final radius, duration.
  deadAt: readonly number[];
  start: StartZone;
  shrinkStart: number;
  shrinkFrom: number;
  shrinkTo: number;
  shrinkSeconds: number;
}

export function lastWave({ deadAt, start, shrinkStart, shrinkFrom, shrinkTo, shrinkSeconds }: LastWaveInput): number | null {
  if (!deadAt.length) return null;
  // Radius the safe zone must keep for the start zone to stay inside it, and when the shrink gets there.
  const needed = Math.hypot(start.x, start.z) + start.radius + FINAL_SPAWN_MARGIN;
  const span = shrinkFrom - shrinkTo;
  const progress = span > 0 ? (shrinkFrom - needed) / span : 1;
  const deadline = shrinkStart + Math.max(0, Math.min(1, progress)) * shrinkSeconds;
  return Math.min(Math.min(...deadAt), deadline);
}
