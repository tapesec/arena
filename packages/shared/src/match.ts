import type { Position } from "./movement";
import { ARENA, START_ZONES, type StartZone } from "./arenaMap";
import { PLAYER_RADIUS } from "./constants";

// Déroulement d'une partie :
// - classSelect : salle d'attente. Les équipes sont complétées par des bots, qui cèdent leur place aux joueurs qui
//   arrivent ; chacun choisit sa classe et voit celles de ses coéquipiers, pas celles des adversaires
// - loading : chacun finit de charger le jeu (modèles, sons) ; la partie continue quand tout le monde a fini, ou au
//   bout de LOADING_DURATION secondes
// - preparation : les équipes attendent dans leur zone de départ que la manche commence
// - fighting : combat, sans réapparition
// - ended : une équipe a gagné la partie
export type MatchPhase = "classSelect" | "loading" | "preparation" | "fighting" | "ended";

// Attente maximale du chargement. Un joueur qui n'a pas fini continue de charger pendant la préparation ; s'il n'a
// toujours pas fini quand le combat commence, un bot prend sa place.
export const LOADING_DURATION = 60;

// Zones de départ des deux équipes : celles de la carte (posées dans l'éditeur, voir arenaMap.ts).
export { START_ZONES, type StartZone } from "./arenaMap";

// Zone de départ d'une équipe (0 : l'Aube, 1 : le Crépuscule).
export function startZoneOf(team: number): StartZone {
  return START_ZONES[team];
}

// Facing of a character when it appears (start of a round): towards the centre of the arena.
export function startFacingOf(team: number): number {
  const zone = startZoneOf(team);
  return Math.atan2(-zone.x, -zone.z);
}

// Garde une position à l'intérieur d'une zone de départ (pendant la préparation).
export function confineToZone(pos: Position, zone: StartZone): Position {
  const dx = pos.x - zone.x;
  const dz = pos.z - zone.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= zone.radius) return pos;
  return { x: zone.x + (dx / dist) * zone.radius, z: zone.z + (dz / dist) * zone.radius };
}

// Positions de départ réparties en cercle dans la zone.
// Un point dans un décor (une statue au centre de la zone) est décalé le long du cercle, puis vers l'extérieur.
export function spawnPosition(zone: StartZone, index: number, count: number): Position {
  const angle = (index / Math.max(1, count)) * Math.PI * 2;
  for (const scale of [0.5, 0.65, 0.8, 0.35]) {
    for (const shift of [0, 0.15, -0.15, 0.3, -0.3]) {
      const radius = zone.radius * scale;
      const p = { x: zone.x + Math.cos(angle + shift) * radius, z: zone.z + Math.sin(angle + shift) * radius };
      if (!ARENA.blocked(p, PLAYER_RADIUS)) return p;
    }
  }
  return { x: zone.x + Math.cos(angle) * zone.radius * 0.5, z: zone.z + Math.sin(angle) * zone.radius * 0.5 };
}
