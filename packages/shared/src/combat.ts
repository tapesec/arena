import type { Position } from "./movement";

// Nature of an ability (see AbilityDef.nature): magic (spells: silence, Oblivion, Rally Cry) or physical (weapons,
// techniques, feats). Abilities cost nothing since 2026-12-20: only the cooldowns pace them.
export type AbilityNature = "magic" | "physical";

// Distance maximale entre les centres de deux personnages pour frapper au corps à corps.
export const MELEE_RANGE = 3;
// Ranged basic attack of the casters (autoAttack.range, decided on 2026-12-20): a bolt leaves the free hand
// AUTO_SHOT_RELEASE seconds into the gesture, and flies to its target at AUTO_SHOT_SPEED m/s (the damage waits): slow
// enough to be seen, 0.4 s at 12 m, 0.8 s at 25 m. The bolts of the spells fly at the same pace, unless they have their own (AbilityDef.bolt).
export const AUTO_SHOT_RELEASE = 0.3;
export const AUTO_SHOT_SPEED = 30;
// What the Marksmen shoot is faster (the designer, 2026-12-30): beads, bolts and the rays of the mirrors.
export const MARKSMAN_SHOT_SPEED = 50;
const AUTO_SHOT_MIN_FLIGHT = 0.1;
// Seconds of flight of a bolt thrown from this distance (m).
export function autoShotFlight(distance: number, speed = AUTO_SHOT_SPEED): number {
  return Math.max(AUTO_SHOT_MIN_FLIGHT, distance / speed);
}
// Seconds of flight of a spell's projectile that is only shown: the server resolves the spell when it leaves (not the
// spells with a bolt, see AbilityDef.bolt).
export const SPELL_FLIGHT = 0.3;
// Combo : la technique suivante d'un enchaînement doit partir dans les COMBO_WINDOW secondes qui suivent la précédente.
export const COMBO_WINDOW = 3;

// Distance à laquelle le suivi automatique garde sa cible : bien à portée de mêlée.
export const STICK_DISTANCE = 2;

export const SPELL_RANGE = 30;

// Portée maximale de sélection d'une cible avec Tab.
export const TAB_TARGET_RANGE = 40;

// --- Règles de combat (valeurs du GDD, provisoires) ---

// Controls (stun, root, mez), decided on 2026-12-27: each one of a kind on the same target, whoever casts it, holds half
// as long as the one before. After CONTROL_STEPS of them the target is immune to that kind for CONTROL_RESPITE seconds
// (from the end of the last one), then it starts over; it also does after as long without any. The same number counts
// both.
export const CONTROL_STEPS = 3;
export const CONTROL_RESPITE = 15;

// Changed into a toad (the Arcanist's spell): it wanders at this share of the run speed, never further than stray meters
// from where it was changed, and gets back this share of its life each second. back: seconds it takes to go back to its
// caster, sent back by the Dawn Blade's umbrellas (decided on 2026-12-30).
export const TOAD = { speed: 0.4, stray: 3, regen: 0.05, back: 0.25 };
// The Necromancer's golem: no enemy walks closer to its middle than its radius and their own (m); it stops this far from its
// target (m), so that whoever it corners always has a way out along the walls.
export const GOLEM = { radius: 0.8, stop: 2 };
// The Mirage's mirrors stand in everyone's way, hers too (2027-01-01): one goes round them.
export const MIRROR_RADIUS = 0.45;
// Mirror Image, Dynamite, Golem: a second press this soon (s) after the first is a double tap, not a wish to use it again.
export const MIRROR_DOUBLE_TAP = 0.4;

// Gardien
export const SHIELD_BLOCK_CHANCE = 0.3;
export const INTERCEPT_RANGE = 4;
// Charge (reworked on 2026-12-29, so that it can be answered): the Guardian first paws the ground on the spot
// (CHARGE_PAW seconds), then speeds up to CHARGE_SPEED m/s in CHARGE_RAMP seconds. About 0.7 s in all from 10 m, 1 s from
// 20 m, 1.2 s from 30 m. Given up after CHARGE_MAX_DURATION (target out of reach, obstacle).
export const CHARGE_PAW = 0.4;
export const CHARGE_RAMP = 0.2;
export const CHARGE_SPEED = 40;
export const CHARGE_MAX_DURATION = 3;
// Meters run this long (s) after the start of a Charge, without a slow.
export function chargeRun(elapsed: number): number {
  const running = Math.max(0, elapsed - CHARGE_PAW);
  const ramp = Math.min(running, CHARGE_RAMP);
  return (CHARGE_SPEED * ramp * ramp) / (2 * CHARGE_RAMP) + CHARGE_SPEED * (running - ramp);
}
// Provocation : dégâts infligés par la cible à tout autre que le Gardien, et arrêt net au moment de la provocation.
export const TAUNT_DAMAGE_FACTOR = 0.5;
export const TAUNT_HALT_DURATION = 0.5;

// Ralentissement de tous les snares.
export const SNARE_SLOW = 0.4;

// Arcaniste : portée des sorts restante sous Near sight (réduite de 75 %), intervalle entre deux tics d'un dot.
export const NEAR_SIGHT_FACTOR = 0.25;
export const DOT_INTERVAL = 1;

// Prêtre
export const HP_BUFF_AMOUNT = 200;
// Buff de puissance : +15 % de dégâts (mêlée et sorts, tics compris) et de soins.
export const STRENGTH_BUFF_BONUS = 0.15;
// Soin sur la durée (Renouveau) : un tic de soin toutes les HOT_INTERVAL secondes.
export const HOT_INTERVAL = 1;

// Barde : portée des chants, vitesse du Chant de vitesse (et de la Ballade rythmée), recharges hâtées sous le
// Chant de second souffle, durées multipliées par le Buff dextérité (intervalle d'attaque, incantation).
export const SONG_RANGE = 30;
export const SONG_SPEED_MULTIPLIER = 2;
// Chant de vitesse : un bénéficiaire touché (attaque ou effet hostile, même évité) ou qui agit (hors déplacement et
// chants) le perd, et ne le retrouve qu'après ce temps sans être touché ni agir (secondes).
export const SONG_SPEED_CALM = 5;
export const BALLAD_SPEED_MULTIPLIER = 2;
// Song of Second Wind: the cooldowns of the allies in reach run this much faster (0.3: 30 % faster).
export const SECOND_WIND_COOLDOWN_SPEED = 0.3;
export const DEXTERITY_FACTOR = 0.85;
// Sprint de la Lame : vitesse doublée (ne se cumule pas avec le chant ni la Ballade du Barde : le plus fort compte).
export const SPRINT_SPEED_MULTIPLIER = 2;
// The Dusk Blade: run speed as bats and under the Blood Moon (the strongest of the speed bonuses counts), and share of
// her damage the Blood Moon heals her for.
export const BAT_SWARM_SPEED = 1.6;
export const BLOOD_MOON_SPEED = 1.2;
export const BLOOD_MOON_LEECH = 0.5;
// The Dawn Blade: Glints she can hold and how long they last (each new one renews them all), and how long after its last
// blow or spell a target is still caught in the act.
export const GLINTS_MAX = 3;
export const GLINT_DURATION = 12;
export const PUNISH_WINDOW = 1;
// Gangrène : soins reçus multipliés par ce facteur.
export const GANGRENE_HEAL_FACTOR = 0.5;
// Brise armure : dégâts de mêlée reçus augmentés de ce bonus.
export const ARMOR_BREAK_BONUS = 0.25;

// Lame
export const EVASION_CHANCE = 0.75;

// Coups critiques de mêlée.
export const CRIT_CHANCE = 0.1;
export const CRIT_MULTIPLIER = 1.5;

export function distance(a: Position, b: Position): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function isInMeleeRange(a: Position, b: Position): boolean {
  return distance(a, b) <= MELEE_RANGE;
}

// Demi-angle du cône de vision devant le personnage : 90° donne un cône de 180°.
export const FACING_HALF_ANGLE = Math.PI / 2;

// Orientation vers une position, dans la même convention que le champ "facing" du serveur.
export function facingTowards(from: Position, to: Position): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

// Angle (en radians, entre 0 et π) entre le regard de l'observateur et la direction de la cible.
export function angleToTarget(observer: Position & { facing: number }, target: Position): number {
  const dx = target.x - observer.x;
  const dz = target.z - observer.z;
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return 0;
  const dot = (Math.sin(observer.facing) * dx + Math.cos(observer.facing) * dz) / length;
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}

// Vrai si la cible se trouve dans le cône de vision de l'observateur.
export function isFacing(observer: Position & { facing: number }, target: Position): boolean {
  return angleToTarget(observer, target) <= FACING_HALF_ANGLE + 1e-6;
}

export type RelativePosition = "front" | "side" | "back";

// Où se trouve l'attaquant par rapport à la cible : devant (±60°), de côté, ou dans le dos (±60° arrière).
export function positionRelativeTo(target: Position & { facing: number }, attacker: Position): RelativePosition {
  const angle = angleToTarget(target, attacker);
  if (angle < Math.PI / 3) return "front";
  if (angle > (2 * Math.PI) / 3) return "back";
  return "side";
}

// Événement diffusé à tous les clients pour les textes flottants, les sons et les effets.
// abilityId vaut "auto" pour l'attaque automatique.
export type CombatEventKind =
  | "damage"
  | "heal"
  | "blocked" // bloqué par le bouclier ou par la garde d'un Gardien (detail = id du bloqueur)
  | "evaded"
  | "parried" // a blow or a spell stopped by the Dawn Blade's umbrellas (amount = the damage they send back, if any)
  | "sheltered" // a projectile lost at the edge of a planted umbrella (target = whom it was meant for)
  | "absorbed" // absorbé par la bulle de l'Arcaniste
  | "intercepted" // un Gardien prend le coup à la place de sa cible (detail = id de la cible d'origine)
  | "missed" // a weapon hit that misses (the attacker is blinded)
  | "reflected" // a spell sent back to its caster (source = the Guardian who reflects, target = the caster)
  | "cc" // contrôle appliqué (detail = type)
  | "immune" // cible immunisée (detail = type de contrôle, "magic" ou "melee")
  | "wellTimed" // the source used its ability at the right moment, against the target (see AbilityDef.timely; detail = what it broke, "cast" or "charge"; none: it dodged)
  | "taunt" // provocation d'un Gardien
  | "cleanse"
  | "resurrect"
  | "buff" // detail = type de buff
  | "debuff"; // effet néfaste qui n'est pas un contrôle (detail = type, ex. "nearSight")

export interface CombatEvent {
  kind: CombatEventKind;
  sourceId: string;
  targetId: string;
  abilityId: string;
  amount?: number;
  crit?: boolean;
  killed?: boolean;
  // A basic attack that the gloves of the shop made strike double.
  double?: boolean;
  // Tic d'un dégât sur la durée (Brûlure, poison) : pas un coup.
  dot?: boolean;
  // Dégâts de mêlée (attaque automatique, technique, Coup de pied, Charge) : la lueur du coup reçu indique leur côté.
  melee?: boolean;
  detail?: string;
}

// Élimination, annoncée à tous les joueurs (annonce au centre de l'écran et
// fil des éliminations, décidés le 2026-11-21). abilityId : la compétence qui a achevé ("auto" pour l'attaque
// automatique).
// What makes a death a big moment, said by the announcers in the place of the usual line: the first death of the match;
// two by the same fighter in a few seconds; the last of a team, by who has already felled another of them in the round; a
// round won by the only fighter left in the arena.
export type KillFeat = "firstBlood" | "double" | "wipe" | "lastStanding";

export interface KillEvent {
  victimName: string;
  victimTeam: number;
  // Classe de la victime : son icône sur le sceau de l'annonce.
  victimClass: string;
  killerName: string;
  // Absent when nobody killed them (the shrinking zone).
  killerClass?: string;
  killerTeam: number;
  abilityId: string;
  // Whose moment it is: the killer, except for the last one standing.
  feat?: { kind: KillFeat; classId: string; team: number };
}

// Bilan d'un joueur pendant la partie (récap de l'écran de fin) : éliminations (coup fatal), dégâts infligés aux
// ennemis (points de vie réellement perdus), soins (points de vie réellement rendus) et contrôles posés (mez, stun, root).
// damageTaken: life really lost, whatever took it (the shrinking zone too); healingReceived: life really given back, by
// anyone, oneself included.
export interface PlayerStats {
  kills: number;
  damage: number;
  healing: number;
  controls: number;
  damageTaken: number;
  healingReceived: number;
}

export const emptyStats = (): PlayerStats => ({ kills: 0, damage: 0, healing: 0, controls: 0, damageTaken: 0, healingReceived: 0 });

// What was done between two readings of the same stats (a round of the 3v3 format).
export function statsSince(now: PlayerStats, before: PlayerStats): PlayerStats {
  const since = emptyStats();
  for (const key of Object.keys(since) as (keyof PlayerStats)[]) since[key] = now[key] - before[key];
  return since;
}

// Héros de la partie : le joueur de l'équipe gagnante qui a le plus de points (décidé le 2026-11-22). Une élimination
// vaut 1000 points, un point de dégâts ou de soin 1 point, un contrôle 150 points. À égalité, le plus d'éliminations
// puis le plus de dégâts ; personne n'est héros sans aucun point.
export const HERO_POINTS = { kill: 1000, damage: 1, healing: 1, control: 150 };

export function heroScore(stats: PlayerStats): number {
  return (
    stats.kills * HERO_POINTS.kill + stats.damage * HERO_POINTS.damage + stats.healing * HERO_POINTS.healing + stats.controls * HERO_POINTS.control
  );
}

// Récap envoyé à tous à la fin de la partie.
export interface MatchSummaryPlayer extends PlayerStats {
  id: string;
  name: string;
  team: number;
  classId: string;
  alive: boolean;
  // A quitté la partie pendant la préparation ou le combat (ses stats restent dans le récap).
  left?: boolean;
}

export interface MatchSummary {
  // Durée du combat, en secondes (sans la préparation) ; null si la partie a fini avant le combat.
  seconds: number | null;
  players: MatchSummaryPlayer[];
  // 3v3 format: the winner of each round, in order (a team, or ROUND_DRAW).
  rounds?: number[];
}

// The one with the most points, null if nobody has any.
export function bestPlayer(players: (PlayerStats & { id: string })[]): string | null {
  const [best] = players
    .filter((p) => heroScore(p) > 0)
    .sort((a, b) => heroScore(b) - heroScore(a) || b.kills - a.kills || b.damage - a.damage);
  return best?.id ?? null;
}

export type InterruptReason = "move" | "silence" | "cc" | "taunt";

// Pushback (decided 2026-12-19): a hit no longer interrupts a cast, it sets its bar back. The first hit sets it back
// CAST_PUSHBACK seconds, each next one of the same cast a little less (CAST_PUSHBACK_DECAY), never under
// CAST_PUSHBACK_MIN: there is no limit to the number of hits, but the cast always moves on between them.
export const CAST_PUSHBACK = 0.5;
export const CAST_PUSHBACK_DECAY = 0.7;
export const CAST_PUSHBACK_MIN = 0.1;

// How far the n-th hit of a cast (from 0) sets it back, in seconds.
export function castPushback(hits: number): number {
  return Math.max(CAST_PUSHBACK_MIN, CAST_PUSHBACK * CAST_PUSHBACK_DECAY ** hits);
}

export interface InterruptEvent {
  casterId: string;
  abilityId: string;
  reason: InterruptReason;
}

// Diffusé quand une compétence est utilisée (fin d'incantation ou compétence instantanée),
// pour que les clients puissent afficher son effet visuel.
export interface AbilityUsedEvent {
  casterId: string;
  abilityId: string;
  targetId: string;
  // A basic attack from afar that will strike double (the gloves of the shop).
  double?: boolean;
}

// Envoyé uniquement au joueur concerné quand une compétence entre en recharge.
export interface CooldownEvent {
  abilityId: string;
  // Seconds left (the whole cooldown when it starts).
  duration: number;
  // A running cooldown moved (hastened by Second Wind): its end changes, not its full length.
  resync?: boolean;
  // An ability with charges (AbilityDef.charges): how many are left, and the seconds until the next comes back.
  charges?: { left: number; next: number };
  // A shared cooldown (the global cooldown), not the ability's own one.
  shared?: boolean;
}

