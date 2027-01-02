import { NO_INPUT, emptyStats, isIncapacitated, movesBody, type AbilityEffect, type ClassDef, type CrowdControl, type EffectKind, type ForcedMoveKind, type GroundAim, type MoveInput, type Position } from "@arena/shared";
import type { EffectState, PlayerState } from "./state";

export interface ActiveEffect {
  kind: EffectKind;
  // Durée restante en secondes (Infinity pour un effet permanent).
  remaining: number;
  // Durée totale, au moment de l'application ou du dernier rafraîchissement.
  duration: number;
  // Joueur à l'origine de l'effet (Prêtre pour un buff, Gardien pour une garde…).
  sourceId: string;
  // Valeur propre à l'effet, par exemple le pourcentage de ralentissement.
  value: number;
  // Posé par un sort magique : le Cri de ralliement le retire et en protège.
  magic: boolean;
  // Dégâts ou soin sur la durée (Brûlure, Renouveau) : compétence d'origine, tics déjà faits et nombre total, dégâts
  // ou soin ; value = montant par tic.
  // amount: what a tick deals, when value says something else (the number of bleeds).
  ticks?: { abilityId: string; done: number; total: number; kind: "damage" | "heal"; amount?: number };
  // Copie synchronisée vers les clients.
  view: EffectState;
}

// Movement imposed by the server (thrown back, hauled in by a chain, leaping): the character follows a straight line
// at the pace given by progress, whatever its input.
export interface ForcedMove {
  kind: ForcedMoveKind;
  // Top of the bell the character draws in the air (meters; 0: it stays on the ground).
  height: number;
  // Flat unit vector of the movement.
  direction: { x: number; z: number };
  elapsed: number;
  duration: number;
  // Meters covered along the direction after elapsed seconds, and those already asked of the character.
  progress: (elapsed: number) => number;
  travelled: number;
  // Who caused it and with which ability.
  sourceId: string;
  abilityId: string;
  // Knockback: seconds of stun when an obstacle stops the flight (0: none).
  wallStun: number;
  // Called when the movement ends by itself (a leap lands).
  onEnd?: () => void;
}

// The Guardian's idol, a unit that counts blows instead of life (see CombatSystem.entrance).
export const isIdol = (unit: PlayerRuntime) => unit.state.classId === "idol";
// The image an Arcanist left (Mirror Image).
export const isImage = (unit: PlayerRuntime) => unit.state.classId === "mirrorImage";
// A mirror stood by the Mirage.
export const isMirror = (unit: PlayerRuntime) => unit.state.classId === "mirror";
// The golem of a Necromancer: unlike the others, it lives and is fought like a character.
export const isGolem = (unit: PlayerRuntime) => unit.state.classId === "golem";
// The ballista of a Builder: it is set up there, but loses life like a fighter.
export const isBallista = (unit: PlayerRuntime) => unit.state.classId === "ballista";
// They stay where they are: nothing moves, heals, controls or guards them.
export const isPlanted = (unit: PlayerRuntime) => isIdol(unit) || isImage(unit) || isMirror(unit) || isBallista(unit);

// The controls that wear off as they are repeated.
export type RepeatedControl = Exclude<CrowdControl, "toad"> | "disarm" | "entranced" | "pacified" | "feared";

// Starting life of a player, from its class (abilities cost nothing: only cooldowns pace them).
export function initVitals(state: PlayerState, classDef: ClassDef) {
  state.hp = state.maxHp = classDef.maxHp;
}

// Tout ce que le serveur sait d'un joueur, y compris ce qui n'est jamais envoyé aux clients.
export class PlayerRuntime {
  // A summoned unit (the Arcanist's fire elementals): who summoned it. It is not a player: not counted among the
  // standing, not announced when it dies, its damage counts for its summoner.
  owner: string | null = null;
  input: MoveInput = NO_INPUT;
  targetId: string | null = null;
  // Temps restant avant le prochain coup d'attaque automatique.
  swingTimer = 0;
  // Cible verrouillée au début de l'incantation.
  castTargetId: string | null = null;
  // When the current cast began (game time).
  castStartedAt = -Infinity;
  // Incantation protégée par Concentration : ni les dégâts ni le Silence ne l'interrompent.
  castProtected = false;
  // Hits taken during the current cast, each setting it back a little less (see castPushback).
  castPushbacks = 0;
  // Le combo se perd si la technique suivante ne part pas avant cet instant (temps de la partie, voir COMBO_WINDOW).
  comboExpiresAt = 0;
  // End of the global cooldown (game time, seconds): no other ability before it (see CombatSystem.globalCooldown).
  globalReadyAt = 0;
  // Ability pressed during the global cooldown, used as soon as it ends (the last press wins).
  queuedAfterGlobal = "";
  // The aim of an aimed ability pressed during the global cooldown, and that of the last aimed ability used (what its
  // effects follow at their release, see AbilityDef.aimed).
  queuedAim: GroundAim | null = null;
  aim: GroundAim | null = null;
  // Cible visée à l'appui de la technique en attente (state.queuedAbility) : en changer l'abandonne.
  queuedTargetId: string | null = null;
  // Dernière fois (temps de la partie) où il a été touché ou a agi : le Chant de vitesse ne l'accélère qu'après
  // SONG_SPEED_CALM secondes de calme.
  lastEngagedAt = -Infinity;
  // Instant (temps de la partie, en secondes) où chaque compétence redevient disponible.
  cooldowns = new Map<string, number>();
  // When the cooldowns hastened by Second Wind were last told to the player (see CombatSystem.resyncCooldowns).
  cooldownsSentAt = -Infinity;
  // Its cooldowns were hastened by Second Wind at the last tick.
  cooldownsHastened = false;

  // Compétence rechargée à l'instant now.
  isReady(abilityId: string, now: number): boolean {
    return (this.cooldowns.get(abilityId) ?? 0) <= now;
  }

  // The jewel bought in the shop ("": none; see shared/shop.ts), and the basic attacks since the gloves last struck double.
  jewel = "";
  gloveHits = 0;
  effects: ActiveEffect[] = [];
  // Controls taken lately, by kind: how many, and until when (game time) they count (see CombatSystem.applyControl).
  controls: Partial<Record<RepeatedControl, { count: number; until: number }>> = {};
  // Dernier coup de mêlée reçu (temps de la partie) et son auteur : sert aux bots pour fuir ou protéger.
  lastMeleeHitAt = -Infinity;
  lastMeleeAttackerId: string | null = null;
  // Le stick fait avancer le personnage vers sa cible pendant ce tick.
  stickMoving = false;
  // When it last struck or used an ability, whatever it is (the Dawn Blade punishes it).
  lastStrikeAt = -Infinity;
  // Scattered into bats (the Dusk Blade): the enemies already made to bleed on the way, those who bled for a blow it let
  // through (see CombatSystem.dodge), and how it does.
  swarm: { bled: Set<string>; dodged: Set<string>; effect: Extract<AbilityEffect, { type: "batSwarm" }>; abilityId: string } | null = null;
  // Charge en cours : cible, début (temps de la partie), temps écoulé, temps passé bloqué, dégâts et stun à l'arrivée ;
  // lured: its target traded places with a mirror (Passage), it now runs at the mirror.
  charge: { targetId: string; startedAt: number; elapsed: number; stuck: number; damage: number; stun: number; lured?: boolean } | null = null;
  // Forced movement in progress (see ForcedMove), null: none.
  forced: ForcedMove | null = null;
  // Riding his minecart: how it does, whom it has struck on its way, since when (its cast included), and whether it cut a
  // cast: its crash will not stun him.
  cart: { effect: Extract<AbilityEffect, { type: "minecart" }>; struck: Set<string>; startedAt: number; steady: boolean } | null = null;
  // Last time (game time) a hit was blocked by its shield or its guard cone: opens the reactive techniques (Riposte).
  lastBlockAt = -Infinity;
  // Disarmed: where its weapons lie, and how close it has to come to take them back.
  droppedWeapons: (Position & { pickupRadius: number }) | null = null;
  // When it last left its image (game time, see CombatSystem.returnToImage).
  lastImageAt = -Infinity;
  // Changed into a toad: where it was, and where it hops to until when (game time).
  toad: { home: Position; to: Position; until: number } | null = null;
  // When it last raised its golem or laid its dynamite (game time, see CombatSystem.command).
  lastLaidAt = -Infinity;
  // Frightened: the way it runs (radians, like facing), kept until when (game time).
  flight: { angle: number; until: number } | null = null;
  // Bilan de la partie (récap de l'écran de fin).
  stats = emptyStats();

  constructor(
    readonly id: string,
    readonly state: PlayerState,
    readonly classDef: ClassDef,
  ) {}

  get alive(): boolean {
    return this.state.hp > 0;
  }

  getEffect(kind: EffectKind): ActiveEffect | undefined {
    return this.effects.find((e) => e.kind === kind);
  }

  has(kind: EffectKind): boolean {
    return this.effects.some((e) => e.kind === kind);
  }

  // Mez, stun, ou Rempart (le Gardien se fige) : ne peut plus agir du tout.
  get incapacitated(): boolean {
    return isIncapacitated(this.effects);
  }

  // Mez, stun, ou root (qui ne laisse que lentement reprendre de la vitesse).
  get immobilized(): boolean {
    return this.incapacitated || this.has("root");
  }

  // Le personnage se déplace (pivoter sur place ne compte pas) : interdit d'incanter.
  get isMoving(): boolean {
    return movesBody(this.input) || this.stickMoving;
  }
}
