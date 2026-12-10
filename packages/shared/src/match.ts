import type { Position } from "./movement";
import { ARENA, ARENA_MAP } from "./arenaMap";
import { PLAYER_RADIUS } from "./constants";

// Déroulement d'une partie :
// - classSelect : salle d'attente. Les équipes sont complétées par des bots, qui cèdent leur place aux joueurs qui
//   arrivent ; chacun choisit sa classe et voit celles de ses coéquipiers, pas celles des adversaires
// - loading : chacun finit de charger le jeu (modèles, sons) ; la partie continue quand tout le monde a fini, ou au
//   bout de LOADING_DURATION secondes
// - preparation : les équipes se préparent dans leur zone de départ (buffs, plan)
// - fighting : combat, sans réapparition
// - ended : une équipe a été entièrement éliminée
export type MatchPhase = "classSelect" | "loading" | "preparation" | "fighting" | "ended";

// Nombre de joueurs dans une partie (2 équipes de 8, complétées par des bots).
export const MATCH_SIZE = 16;

// La salle d'attente dure au plus LOBBY_DURATION secondes ; quand elle est pleine (plus aucun bot), la partie part
// FULL_LOBBY_COUNTDOWN secondes plus tard, pour laisser le dernier arrivé choisir sa classe.
export const LOBBY_DURATION = 60;
export const FULL_LOBBY_COUNTDOWN = 30;
// A player alone in the lobby waits at most SOLO_LOBBY_DURATION seconds (decided 2026-12-10): bots fill the teams anyway,
// and a newcomer should reach the fight quickly. When another human joins, the countdown never drops below this, so
// they still have time to pick a class.
export const SOLO_LOBBY_DURATION = 10;
export const PREPARATION_DURATION = 15;
// Attente maximale du chargement. Un joueur qui n'a pas fini continue de charger pendant la préparation ; s'il n'a
// toujours pas fini quand le combat commence, un bot prend sa place.
export const LOADING_DURATION = 60;
// Annonce de la finale (Lever du jour, Tombée de la nuit, Éclipse ; décidé le 2026-12-06) : le combat s'arrête pour
// tout le monde pendant ce temps (secondes), le temps de lire l'annonce en plein écran.
export const FINAL_PAUSE = 4;
// Équipe des boss neutres (le Kraken) : ennemis des deux camps, hors des comptes des équipes 0 et 1.
export const BOSS_TEAM = 2;
// Identifiant du Kraken dans l'état de la partie.
export const BOSS_ID = "kraken";
// Son arrivée (décidée le 2026-12-08, remplace la comète) : le combat s'arrête pour tout le monde, le temps d'un encadré,
// puis la caméra file vers l'étang, l'eau s'agite et verdit, une colonne d'eau jaillit, il sort de l'eau, la caméra
// reste un moment sur lui (watch) puis revient. Durée de chaque temps (s), dans l'ordre ; la pause dure leur somme
// (BOSS_INTRO_SECONDS).
export const BOSS_INTRO = { banner: 5, toPond: 1.5, stir: 1.6, rise: 1.6, watch: 2, back: 1.2 } as const;
export const BOSS_INTRO_SECONDS = BOSS_INTRO.banner + BOSS_INTRO.toPond + BOSS_INTRO.stir + BOSS_INTRO.rise + BOSS_INTRO.watch + BOSS_INTRO.back;
// Ses salves de Jet des abysses (voir server/src/bots/BossBrain.ts ; l'éditeur les rejoue à l'identique) : bolts de
// poison par salve (une tentacule fouette pour chacun) et écart entre eux (s).
export const BOLTS_PER_VOLLEY = 3;
export const BOLT_GAP = 0.6;

// Messages du serveur sur le Kraken. Son arrivée (« bossIntro ») : sa place.
export interface BossIntroEvent {
  x: number;
  z: number;
}
// Sa défaite (« bossSlain ») : le camp qui l'a achevé, qui reçoit sa faveur.
export interface BossSlainEvent {
  team: number;
}
// Son Fracas des abysses (« krakenSpout ») : colonnes d'eau annoncées (phase « warn », avec le préavis en secondes) puis
// jaillies (phase « erupt », avec les joueurs projetés).
export interface SpoutEvent {
  phase: "warn" | "erupt";
  spots: { x: number; z: number }[];
  seconds?: number;
  hit?: string[];
}

// Lien d'invitation (voir ArenaRoom.onAuth) : l'équipe de celui qui invite n'a plus de bot à remplacer.
export const TEAM_FULL_ERROR = "team-full";

// Distance à laquelle un personnage voit les ennemis (si rien ne bloque la vue).
export const VISION_RANGE = 35;

export interface StartZone {
  x: number;
  z: number;
  radius: number;
}

// Zones de départ des deux équipes : celles de la carte (posées dans l'éditeur).
export const START_ZONES: StartZone[] = ARENA_MAP.starts.slice(0, 2).map(({ x, z, radius }) => ({ x, z, radius }));
if (START_ZONES.length < 2) throw new Error("carte du jeu : il faut deux zones de départ");

// Camp (0 : l'Aube, les héros ; 1 : le Crépuscule, les monstres) d'une équipe : tiré au sort à chaque partie (campSwap).
export function campOfTeam(team: number, campSwap: boolean): number {
  return campSwap ? 1 - team : team;
}

// Zone de départ d'une équipe : celle de la rive de son camp (la première zone de la carte est sur la rive de l'Aube).
export function startZoneOf(team: number, campSwap: boolean): StartZone {
  return START_ZONES[campOfTeam(team, campSwap)];
}

// Orientation d'un personnage à son apparition (début de partie, réapparition) : tourné vers le centre de l'arène.
// La caméra fixe se place dans son dos (voir Game.updateCamera).
export function startFacingOf(team: number, campSwap: boolean): number {
  const zone = startZoneOf(team, campSwap);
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
