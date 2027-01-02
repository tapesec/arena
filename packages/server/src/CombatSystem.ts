import {
  ARMOR_BREAK_BONUS,
  BLOOD_MOON_LEECH,
  CHARGE_MAX_DURATION,
  CHARGE_PAW,
  chargeRun,
  boltTime,
  CRIT_CHANCE,
  CRIT_MULTIPLIER,
  DOT_INTERVAL,
  EVASION_CHANCE,
  GANGRENE_HEAL_FACTOR,
  HOT_INTERVAL,
  CONTROL_RESPITE,
  CONTROL_STEPS,
  INTERCEPT_RANGE,
  MOVE_SPEED,
  PLAYER_RADIUS,
  ARENA,
  RAMPART_RADIUS,
  REACTIVE_WINDOW,
  NO_INPUT,
  SHIELD_BLOCK_CHANCE,
  SONG_RANGE,
  SONG_SPEED_CALM,
  TAUNT_DAMAGE_FACTOR,
  TAUNT_HALT_DURATION,
  AUTO_SHOT_RELEASE,
  autoShotFlight,
  COMBO_WINDOW,
  barAbilities,
  disarmDrop,
  guardConeOf,
  guardZoneOf,
  flightBack,
  strikesBack,
  parasolOf,
  umbrellaFacing,
  GLINTS_MAX,
  GLINT_DURATION,
  PUNISH_WINDOW,
  angleToTarget,
  inGuardCone,
  directionToInput,
  knockbackArc,
  leapArc,
  pullProgress,
  reachesWeapons,
  chainStep,
  distance,
  facingTowards,
  getAbility,
  hasLineOfSight,
  spellRange,
  isFacing,
  movesBody,
  moveDirection,
  quickenable,
  isInMeleeRange,
  isMagic,
  isOffensive,
  stepMovement,
  simulateMovement,
  attackHeld,
  lockReleased,
  holdBehindWalls,
  iceWallLine,
  riftLine,
  keepAhead,
  wallCenter,
  type GroundAim,
  pushOutOfWalls,
  stopAtBodies,
  waysOut,
  touchesWall,
  type WallLine,
  type AbilityDef,
  type AbilityEffect,
  type AbilityUsedEvent,
  type CombatEvent,
  type CooldownEvent,
  type CrowdControl,
  type EffectKind,
  type GameErrorCode,
  type GameErrorMessage,
  type InterruptEvent,
  type InterruptReason,
  type KillEvent,
  type KillFeat,
  type MoveInput,
  type Position,
  COMBAT_RULES,
  castPushback,
  leavesImage,
  needsFreeFeet,
  MIRROR_DOUBLE_TAP,
  TOAD,
  distanceToStretch,
  flyUmbrella,
  shelterEntry,
  forwardOf,
  umbrellaReach,
  type ShelterZone,
  type UmbrellaFlight,
  type UmbrellaThrown,
  chargesLeft, storeReadyAt,
  smokeBetween,
  type SmokeCloud,
  canSee,
  aimReachOf,
  fallenLine,
  hasClearPath,
  holdOffBodies,
  NET_FOOT,
  netOf,
  netPart,
  netPlace,
  netTapped,
  type NetWay,
  pushedByNet,
  pillarOf,
  digs,
  tunnelExit,
  trapOf, tunnelOf,
  wallBlocks,
  wallHolds,
  type WallKind,
  dynamiteOf,
  fellsPillars,
  MARKSMAN_SHOT_SPEED,
  MELEE_RANGE,
  MIRROR_RADIUS,
  normalizeAngle,
  type Body,
  AFFLICTIONS,
  SALTS_FREE,
  SHOP,
  crowdReaches,
  crowdSeat,
  type CrowdThrow,
} from "@arena/shared";
import { initVitals, isGolem, isIdol, isImage, isMirror, isPlanted, type ActiveEffect, type ForcedMove, type PlayerRuntime, type RepeatedControl } from "./PlayerRuntime";
import { addEffect, removeEffect } from "./combat/effectStore";
import { IdolPaths } from "./combat/idolPaths";
import { affectedBy, areEnemies, areaCenter, bleedOf, contractOf, pickTarget, untouchable, validateTarget } from "./combat/targeting";
import { comboError, dexterityFactor, hastenCooldowns, isSong, powerFactor, splitHealShares, stopsSong, withFalloff } from "./combat/rules";

// The umbrella a Dawn Blade planted: what it shelters, for which team, until when (game time).
export interface Shelter extends ShelterZone {
  id: number;
  team: number;
  plantedAt: number;
  until: number;
}

// A cloud of smoke of a Nightrunner: whose team, from when to when (game time).
export interface Smoke extends SmokeCloud {
  id: number;
  team: number;
  raisedAt: number;
  until: number;
}

// Dynamite laid by a Builder: it blows when he sets it off, or when its time is up (game time).
export interface Dynamite extends Position {
  id: number;
  casterId: string;
  team: number;
  laidAt: number;
  until: number;
}

// A trap of a Nightrunner, ready from armedAt (game time), until someone walks on it.
export interface Trap extends Position {
  id: number;
  casterId: string;
  team: number;
  armedAt: number;
  effect: Extract<AbilityEffect, { type: "trap" }>;
}

// A tornado of a Mirage: the way she threw it, the one it takes now (radians) and until when; when it hurts each enemy
// again (game time).
export interface Tornado extends Position {
  id: number;
  casterId: string;
  team: number;
  way: number;
  angle: number;
  turnsAt: number;
  until: number;
  hurts: Map<string, number>;
  effect: Extract<AbilityEffect, { type: "tornado" }>;
}

// A banana peel thrown by the crowd: for whom, whoever walks on it slips.
export interface Peel extends Position {
  id: number;
  throwerId: string;
  team: number;
}

// The one she threw: whom it has struck on its way out, or on its way back, and who gave her a Glint.
interface ThrownUmbrella {
  casterId: string;
  abilityId: string;
  effect: Extract<AbilityEffect, { type: "boomerang" }>;
  flight: UmbrellaFlight;
  struck: Set<string>;
  caught: Set<string>;
  // Changed into a toad by its own spell sent back: a blow would free it.
  spared?: string;
}

interface Way {
  leaves: number;
  abilityId: string;
  from?: Position;
  at: Position | null;
}

// Ce dont le système de combat a besoin pour communiquer avec les clients.
export interface CombatOutput {
  // À tous les joueurs.
  broadcast(type: string, message: unknown): void;
  sendTo(playerId: string, type: string, message: unknown): void;
  // The ice walls standing changed (one raised or gone): the room shows them to the clients.
  walls?(walls: readonly IceWall[]): void;
  // The umbrellas planted changed.
  shelters?(shelters: readonly Shelter[]): void;
  // The clouds of smoke changed.
  smokes?(smokes: readonly Smoke[]): void;
  // The sticks of dynamite laid changed.
  dynamites?(dynamites: readonly Dynamite[]): void;
  // The traps laid, or the tornadoes, changed.
  traps?(traps: readonly Trap[]): void;
  tornadoes?(tornadoes: readonly Tornado[]): void;
  // The banana peels on the sand changed.
  peels?(peels: readonly Peel[]): void;
  // The Builder sets up his ballista there; the Necromancer raises someone dead: units.
  ballista?(caster: PlayerRuntime, at: Position, effect: Extract<AbilityEffect, { type: "ballista" }>): void;
  specter?(caster: PlayerRuntime, dead: PlayerRuntime, effect: Extract<AbilityEffect, { type: "specter" }>): void;
  // The Necromancer raises her golem.
  golem?(caster: PlayerRuntime, target: PlayerRuntime): void;
  // A summon ability resolved (Fire Elementals): the room brings the units in (see combat/Summons.ts). Without it,
  // nothing comes.
  summon?(caster: PlayerRuntime, target: PlayerRuntime, effect: Extract<AbilityEffect, { type: "summon" }>): void;
  // The Guardian plants its idol: a unit too.
  idol?(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "idol" }>, abilityId: string): void;
  // The Arcanist leaves its image: another.
  mirror?(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "mirror" }>): void;
  // The Mirage stands a mirror there.
  placeMirror?(caster: PlayerRuntime, at: Position, effect: Extract<AbilityEffect, { type: "placeMirror" }>): void;
}

// An ice wall standing, a rift open (the Guardian's, crossed the same way: by nobody on foot), a pillar of the Builder or a
// net of the Necromancer (see WallKind): its line on the ground, until when (game time), who raised it. The line of a net moves
// on: the same object, changed in place.
export interface IceWall {
  kind: WallKind;
  team: number;
  id: number;
  line: WallLine;
  raisedAt: number;
  until: number;
  casterId: string;
  // A pillar about to fall; the shadow of one, or one lying: which it is, or was.
  falling?: boolean;
  pillarId?: number;
  // A net: the way it walks (radians, like facing), at what speed (m/s), and the width under which it falls (m).
  walk?: { angle: number; speed: number; least: number };
  // A pillar standing: when it starts to fall, and which way (radians).
  falls?: { at: number; angle: number };
  // A pillar raised at the right moment, standing or lying: it does not count among his two.
  extra?: boolean;
  // It stopped a Charge, and its author has its cooldown back.
  refunded?: boolean;
}

// Immunité associée à chaque type de contrôle.
const IMMUNITY_EFFECTS: Record<RepeatedControl, EffectKind> = { mez: "immuneMez", stun: "immuneStun", root: "immuneRoot", disarm: "immuneDisarm", entranced: "immuneEntranced", pacified: "immunePacified", feared: "immuneFeared" };
// The Toad and the mez wear off together (decided on 2026-12-29).
const repeated = (cc: CrowdControl): RepeatedControl => (cc === "toad" ? "mez" : cc);

// Effets posés par un joueur sur d'autres, qui disparaissent à sa mort ou à son départ.
const LINKED_EFFECTS: EffectKind[] = ["buffHp", "buffStrength", "buffDexterity", "intercept", "taunted", "entranced", "contract", "baleLink", "heldUp", "raven"];
// What does nothing to an idol, nor to an image (a bleed or a burn destroys this one at its first tick).
const IDOL_IGNORES = new Set<AbilityEffect["type"]>(["dot", "bleed", "silence", "debuff", "oblivion", "nearSight", "heal", "hot", "cc", "snare", "taunt", "cleanse", "buff", "status", "absorb", "blind", "pacify", "rescue", "disarm", "intercept", "fear", "interrupt", "wither", "link", "holdUp", "raven"]);
// A wall may be raised this much further than its reach (m): the player aims from where its own screen shows it, a
// little ahead of the server.
const AIM_SLACK = 1;
// Cone in front of a Guardian under Protective Leap: melee hits on the allies standing in it are blocked.
// Hastened cooldowns (Second Wind) are told to the player at most this often (seconds).
const COOLDOWN_RESYNC = 0.5;
const GUARD_CONE = guardConeOf(getAbility("protectiveLeap")) ?? { angle: 90, length: 5 };
const PARASOL_ANGLE = parasolOf(getAbility("parasol"))?.angle ?? 150;
const GUARD_ZONE = guardZoneOf(getAbility("guard")) ?? { radius: 8, duration: 5 };
// A forced movement is stopped by an obstacle when the character covers less than this share of a step along its line.
const FORCED_BLOCKED_SHARE = 0.85;

// Distance à laquelle la Charge s'arrête devant sa cible (bien à portée de mêlée).
export const CHARGE_STOP_DISTANCE = 1.5;

// Contrôles que le Cri de ralliement retire quand ils viennent d'un sort.
const MAGIC_CONTROLS: EffectKind[] = ["mez", "stun", "root", "toad", "snare", "oblivion", "blinded", "pacified", "feared"];

// Effets de mobilité dont la Ballade rythmée protège (et qu'elle retire).
const MOBILITY_EFFECTS: EffectKind[] = ["root", "snare"];

// Identifiant des dégâts du resserrement (hors de la zone de jeu) dans les événements de combat et les éliminations.
const ZONE_DAMAGE_ID = "zone";
// Two kills by the same fighter within this long (s) make a double kill.
const DOUBLE_KILL_SECONDS = 10;

// What the projectiles of a volley share: they give one Glint in all to who parries them, and set a cast back only once.
interface Volley {
  glinted: boolean;
  pushed: boolean;
}

// The Builder's works, gone with him: nothing of the kind outlives its author (the ice and the rifts do).
const WORKS: readonly WallKind[] = ["pillar", "fallen", "shadow", "net"];
// Raised this close to her (m), a net takes whoever stands between them.
const NET_CLOSE = 2;

// Out of a wall: how much room there must be (m), looked for by steps this long; how far around when no way out of the wall
// itself will do.
const ROOM = { reach: 3, step: 0.4, around: [1.5, 2.25, 3, 4], ways: 16 };

// The ways out given, then the places around.
function* waysAround(from: Position, ways: readonly Position[]): Generator<Position> {
  yield* ways;
  for (const far of ROOM.around) {
    for (let i = 0; i < ROOM.ways; i++) {
      const way = forwardOf((i * 2 * Math.PI) / ROOM.ways);
      yield { x: from.x + way.x * far, z: from.z + way.z * far };
    }
  }
}

// One can walk a few meters away from there: it is not a nook closed by these walls.
function hasRoom(at: Position, walls: readonly WallLine[]): boolean {
  const seen = new Set(["0 0"]);
  const left: [number, number][] = [[0, 0]];
  const there = (i: number, j: number) => ({ x: at.x + i * ROOM.step, z: at.z + j * ROOM.step });
  for (let next = left.pop(); next; next = left.pop()) {
    const [i, j] = next;
    if (Math.hypot(i, j) * ROOM.step >= ROOM.reach) return true;
    const from = there(i, j);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = `${i + di} ${j + dj}`;
      if (seen.has(key)) continue;
      const to = there(i + di, j + dj);
      if (!hasClearPath(from, to, PLAYER_RADIUS) || walls.some((wall) => wallBlocks(from, to, wall, PLAYER_RADIUS))) continue;
      seen.add(key);
      left.push([i + di, j + dj]);
    }
  }
  return false;
}
// One of the dynamite's pillars this close to it (m, from its side) has it at its foot: it then falls away from the Builder.
const AT_FOOT = 1;
const PILLAR = pillarOf(getAbility("pillar"))!;
// The ride stops by itself after this long (s), whatever the arena. Thrown aside by it: how high (m), for how long (s).
const CART = { longest: 8, height: 1.2, airTime: 0.5 };
// What the tornado does comes this often (s), and holds a little longer. It keeps a way this long (s).
const TORNADO = { beat: 0.5, holds: 0.7, keeps: 0.6, body: 0.5 };
const WITHER = getAbility("consumption")?.effects.find((e): e is Extract<AbilityEffect, { type: "wither" }> => e.type === "wither");
const BALE_LINK = getAbility("baleLink")?.effects.find((e): e is Extract<AbilityEffect, { type: "link" }> => e.type === "link");
const HOLD_UP = getAbility("handsUp")?.effects.find((e): e is Extract<AbilityEffect, { type: "holdUp" }> => e.type === "holdUp");
// Fleeing: how long a way is kept (s), how far it must be clear (m), and what is tried, from straight away from the caster.
const FLIGHT = { keep: 0.4, clear: 2.5 };
const FLIGHT_WAYS = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.6, -2.6, Math.PI];

export const middleOf = (line: WallLine): Position => ({ x: (line.x1 + line.x2) / 2, z: (line.z1 + line.z2) / 2 });

// Damage an ability deals at once to this target, before any bonus: not its bleeds and burns.
function directDamage(caster: PlayerRuntime, target: PlayerRuntime, ability: AbilityDef, center: PlayerRuntime): number {
  let total = 0;
  for (const given of ability.effects) {
    const effect = withFalloff(given, ability, center, target, caster);
    if (effect.type === "damage") total += effect.amount;
    else if (effect.type === "strikes") total += effect.amount * effect.count;
    else if (effect.type === "drinkBleeds") total += effect.amount * (bleedOf(caster, target)?.value ?? 0);
    else if (effect.type === "spendGlints") total += effect.amount * (caster.getEffect("glint")?.value ?? 0);
  }
  return total;
}

// Share of a heal it really takes (Gangrene, Open Wound: they do not add up).
const healingTaken = (player: PlayerRuntime) => (player.has("gangrene") || player.has("openWound") || player.has("venom") ? GANGRENE_HEAL_FACTOR : 1);
// Round a target, where the Stalk may come out (radians from its back), the best first.
const AMBUSH_SIDES = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.5, -2.5, Math.PI];

// Toutes les règles de combat. La salle Colyseus ne fait que lui transmettre les commandes.
// Comment une attaque de mêlée a été évitée (null : elle porte).
type Avoidance = "evaded" | "parried" | "blocked" | "immune" | "missed" | null;

// How much further than its range a blow with a run-up (Battering Ram) still lands (m): its target walked away meanwhile.
const SWING_REACH = 2.5;

export class CombatSystem {
  readonly players = new Map<string, PlayerRuntime>();
  // Global cooldown (s) started by every ability (see CombatRules.globalCooldown); tests may set it.
  globalCooldown = COMBAT_RULES.globalCooldown;
  // Positions des joueurs au début du tic en cours.
  private tickStart = new Map<string, Position>();
  // Limite de déplacement optionnelle (zone de départ pendant la préparation).
  confine: ((player: PlayerRuntime, pos: Position) => Position) | null = null;
  // Temps écoulé depuis le début de la partie, en secondes.
  private time = 0;
  // Ice walls standing, and their lines (what movement is held behind).
  private iceWalls: IceWall[] = [];
  private wallLines: WallLine[] = [];
  // Those that rise above the ground: the Battering Ram throws into them; it throws over a rift, as elementals fly.
  private iceLines: WallLine[] = [];
  // The pillars standing: they cut the sight.
  private sightLines: WallLine[] = [];
  // What holds each team: the nets of the other one on top of the walls (the same list when there are none).
  private teamLines: WallLine[][] = [this.wallLines, this.wallLines];
  private wallSeq = 0;

  get walls(): readonly WallLine[] {
    return this.wallLines;
  }

  // The nets that walk against this fighter.
  netsAgainst(player: PlayerRuntime): IceWall[] {
    return this.iceWalls.filter((w) => w.kind === "net" && w.walk && this.netTakes(player, w.team));
  }

  // Everything raised, shadows and nets too.
  get raised(): readonly IceWall[] {
    return this.iceWalls;
  }

  get standingWalls(): readonly WallLine[] {
    return this.iceLines;
  }

  // What this character is held behind.
  wallsFor(player: PlayerRuntime): readonly WallLine[] {
    return this.teamLines[player.state.team] ?? this.wallLines;
  }

  // Nothing cuts the sight between them: neither the decor nor a pillar standing.
  sees(from: Position, to: Position): boolean {
    return canSee(from, to, this.sightLines);
  }

  private sight = (from: Position, to: Position) => this.sees(from, to);

  // What stands in this character's way, round: the enemy golems, and every mirror. but: the one it runs at, if any.
  bodiesAgainst(player: PlayerRuntime, but?: PlayerRuntime): Body[] {
    if (!this.bodies.length) return [];
    return this.bodies
      .filter((unit) => unit.alive && unit !== but && unit !== player && (isMirror(unit) || (!isGolem(player) && this.areEnemies(unit, player))))
      .map((unit) => (isMirror(unit) ? { x: unit.state.x, z: unit.state.z, radius: MIRROR_RADIUS } : unit.state));
  }

  get now(): number {
    return this.time;
  }

  // Abilities used whose effects are still to come (AbilityDef.release: a thrown weapon in the air).
  // targetId null: no target to wait for (a zone), run gets the caster twice. bolt: a spell flying to its target.
  // shot: a basic bolt on its way, or what the umbrellas send back.
  // way: a projectile that really flies: when it leaves, and where it is by now (from the first moment it is in the air).
  private pending: { at: number; bolt?: boolean; shot?: boolean; way?: Way; casterId: string; targetId: string | null; run: (caster: PlayerRuntime, target: PlayerRuntime) => void }[] = [];

  // The Dawn Blade's umbrellas away from her: planted in the ground, and in the air.
  private shelters: Shelter[] = [];
  private shelterSeq = 0;
  private thrown: ThrownUmbrella[] = [];

  private dynamites: Dynamite[] = [];
  private dynamiteSeq = 0;
  // The golems walking about and the mirrors, listed at each tick.
  private bodies: PlayerRuntime[] = [];

  private traps: Trap[] = [];
  private trapSeq = 0;
  private tornadoes: Tornado[] = [];
  private tornadoSeq = 0;

  private peels: Peel[] = [];
  private peelSeq = 0;

  private smokes: Smoke[] = [];
  private smokeSeq = 0;

  // The way of those the Guardian's idol holds.
  private idolPaths = new IdolPaths();

  constructor(
    private out: CombatOutput,
    private random: () => number = Math.random,
  ) {}

  add(player: PlayerRuntime) {
    this.players.set(player.id, player);
  }

  remove(id: string) {
    const player = this.players.get(id);
    if (!player) return;
    this.removeLinkedEffects(player);
    this.dropWorks(player);
    this.idolPaths.forget(id);
    this.players.delete(id);
  }

  // --- Commandes des joueurs ---

  // seq : numéro de la commande envoyée par le client (prédiction de son déplacement) ; absent pour les bots.
  setInput(id: string, input: MoveInput, seq?: number) {
    const player = this.players.get(id);
    if (!player) return;
    player.input = input;
    // Se déplacer lâche le suivi dès la commande reçue, pas au tic suivant : un appui bref, lâché avant ce tic, serait
    // perdu, et le suivi ramènerait le personnage vers sa cible alors qu'il s'en est écarté à l'écran.
    if (player.state.lock && lockReleased(input, true, [])) player.state.lock = "";
    if (seq !== undefined) {
      player.state.inputSeq = seq;
      player.state.inputTime = 0;
    }
  }

  setTarget(id: string, targetId: string | null) {
    const player = this.players.get(id);
    if (!player) return;
    const next = targetId && targetId !== id && this.players.has(targetId) ? targetId : null;
    if (next === player.targetId) return;
    // Another target lets go of the one followed (see stickToEnemy). Chosen in the middle of the attack, the attack goes on
    // with it: it is followed in turn. Not the one picked after a death: nobody asked to run there.
    const goesOn = player.state.attacking && player.state.lock === "stick" && !!this.players.get(player.targetId ?? "")?.alive;
    player.state.lock = "";
    player.targetId = next;
    if (goesOn) this.stickToEnemy(player);
  }

  // Suivi automatique de la cible (stick, décidé le 2026-12-05, à la place de la touche C et du bouton « suivre ») :
  // activer l'attaque ou lancer une technique de mêlée contre un ennemi fait courir vers lui et le garder à portée,
  // en lui faisant face. Il s'arrête quand on avance, recule ou pivote, quand on change de cible, quand on meurt, quand
  // on est contrôlé, quand la cible disparaît (voir updateLock) ou quand on lance un sort à incantation. Il ne reprend
  // pas tout seul : il faut relancer une technique de mêlée ou réactiver l'attaque. Rooté, on suit quand même : le
  // personnage fait face à la cible et avance dès que le root le permet. Pas pour les bots : ils se placent eux-mêmes
  // (voir BotBrain), et le suivi les tirerait vers leur cible chaque fois qu'ils s'arrêtent.
  // Pas pendant une incantation (le suivi la couperait), ni vers une Lame en nuée (aucun coup ne l'atteint,
  // voir untouchable).
  private stickToEnemy(player: PlayerRuntime) {
    // A caster shoots from where it stands (ranged basic attack): it does not run to its target.
    if (player.state.isBot || player.state.castAbility || player.classDef.autoAttack.range) return;
    const target = player.targetId ? this.players.get(player.targetId) : undefined;
    if (!target?.alive || !this.areEnemies(player, target) || player.incapacitated || untouchable(player, target)) return;
    player.state.lock = "stick";
  }

  // The attack key or button: always "strike", never "stop", however many times it is pressed (2027-01-02; it was a switch
  // before, and a press too many cut everything). Pressed again once the following was let go, it takes it up again, but not
  // on the move: it would be let go at once. What stops it: see updateAutoAttack.
  attack(id: string) {
    const player = this.players.get(id);
    if (!player?.alive) return;
    if (player.state.attacking && (player.state.lock || lockReleased(player.input, true, player.effects))) return;
    if (!player.state.attacking) {
      player.state.attacking = true;
      // (Out of sight, the attack waits: that is not acting yet.)
      if (!player.has("vanished")) this.noteAction(player);
    }
    if (player.targetId) this.turnTowardsEnemy(player, player.targetId);
    this.stickToEnemy(player);
  }

  // For the bots: no key does it. Drops the technique waiting, the combo and the following too.
  stopAttack(id: string) {
    const player = this.players.get(id);
    if (!player?.alive) return;
    player.state.attacking = false;
    player.state.lock = "";
    player.state.queuedAbility = "";
    this.clearCombo(player);
  }

  // Se tourner tout seul vers l'ennemi visé (décidé le 2026-11-19, pour les débutants) : en lançant une compétence
  // contre lui ou en activant l'attaque, le personnage qui ne lui fait pas face pivote une fois vers lui, comme un /face
  // automatique. Pas de verrou : il peut se détourner ensuite. Pas sous mez ni stun (rooté, il peut pivoter).
  // steer: false for a press queued during the global cooldown, which goes off later: the player's controls are no
  // longer the ones of the press.
  private turnTowardsEnemy(player: PlayerRuntime, targetId: string, steer = true) {
    const target = this.players.get(targetId);
    if (!target?.alive || !this.areEnemies(player, target) || player.incapacitated || target.has("vanished")) return;
    if (isFacing(player.state, target.state)) return;
    player.state.facing = facingTowards(player.state, target.state);
    // Clic droit tenu : la commande impose l'orientation de la souris à chaque tic ; elle suit la rotation jusqu'à la
    // prochaine commande (le client tourne aussi sa caméra vers la cible avant d'envoyer la compétence).
    if (steer && player.input.steer) player.input = { ...player.input, yaw: player.state.facing };
  }

  // Tourne le personnage vers sa cible sans le déplacer (équivalent du /face de DAoC).
  faceTarget(id: string) {
    const player = this.players.get(id);
    const target = player?.targetId ? this.players.get(player.targetId) : undefined;
    if (player?.alive && !player.incapacitated && target && !(target.has("vanished") && this.areEnemies(player, target))) {
      player.state.facing = facingTowards(player.state, target.state);
    }
  }

  // Vrai si la compétence peut être utilisée maintenant sur la cible actuelle (utilisé par les bots).
  // ignoreMovement : vérifier comme si le lanceur était immobile (il s'arrêtera juste avant d'incanter).
  canUse(casterId: string, abilityId: string, ignoreMovement = false): boolean {
    const caster = this.players.get(casterId);
    const ability = getAbility(abilityId);
    if (!caster?.alive || !ability || ability.draft || !caster.classDef.abilities.includes(abilityId)) return false;
    const image = this.imageOf(caster, ability);
    if (image) return !this.returnRefusal(caster);
    const command = this.commandRefusal(caster, ability);
    if (command !== undefined) return !command;
    // Ce que l'appui lancerait vraiment (étape suivante d'un enchaînement, voir chainedAbility).
    const used = this.chainedAbility(caster, ability);
    if (used.melee && this.time < caster.globalReadyAt) return false;
    if (this.checkCanUse(caster, used, ignoreMovement)) return false;
    if (fellsPillars(used) && this.pillarToStrike(caster, used)) return true;
    const targetId = pickTarget(this.players, caster, used);
    return !!targetId && !this.refusal(caster, used, targetId) && !comboError(used, caster.state.comboAbility, caster.state.comboTarget, targetId);
  }

  // fromQueue: pressed during the global cooldown, going off at its end.
  // aim: what the player aims an aimed ability at (see AbilityDef.aimed).
  useAbility(casterId: string, abilityId: string, fromQueue = false, aim: GroundAim | null = null) {
    const caster = this.players.get(casterId);
    const pressed = getAbility(abilityId);
    // A draft has no rules yet (see AbilityDef.draft): refused even if a class lists it.
    if (!caster?.alive || !pressed || pressed.draft || !caster.classDef.abilities.includes(abilityId)) return;
    const image = this.imageOf(caster, pressed);
    if (image) {
      if (!this.returnRefusal(caster) && this.springHoldUp(caster)) return;
      return this.returnToImage(caster, image);
    }
    const command = this.commandRefusal(caster, pressed);
    if (command !== undefined) {
      if (!command && this.springHoldUp(caster)) return;
      return this.command(caster, pressed);
    }
    const ability = this.chainedAbility(caster, pressed);

    // Suivre sa cible (voir stickToEnemy), c'est bouger : pas d'incantation tant que le suivi fait avancer. Mais lancer
    // un sort à incantation lâche le suivi (décidé le 2026-11-21) : si seul le suivi le faisait bouger, ce mouvement ne
    // bloque pas le sort ; le suivi n'est lâché qu'au démarrage réel de l'incantation (un sort refusé, hors de portée
    // par exemple, le laisse en place).
    caster.queuedAfterGlobal = "";
    const onlyStickMoves = caster.state.lock === "stick" && !movesBody(caster.input);
    const error = this.checkCanUse(caster, ability, onlyStickMoves, true);
    // A melee technique still recharging (decided 2026-12-20): kept like one waiting for contact, the character sticks
    // to the enemy and strikes with its weapon meanwhile; the technique goes off when it is ready (fireQueuedTechnique
    // checks everything again then).
    const recharging = error === "cooldown" && ability.melee;
    if (error && !recharging) return this.sendError(caster, error);
    // Pressed during the global cooldown, with nothing else in the way: kept, and used as soon as it ends rather than
    // refused (the last press wins).
    if (this.waitsForGlobal(caster, ability)) {
      caster.queuedAfterGlobal = pressed.id;
      caster.queuedAim = aim;
      return;
    }

    // No enemy at hand but a pillar: the blow is for it.
    if (fellsPillars(ability) && this.strikePillar(caster, ability)) return;

    const targetId = pickTarget(this.players, caster, ability);
    if (!targetId) return this.sendError(caster, "noTarget");
    if (ability.target === "enemy") this.turnTowardsEnemy(caster, targetId, !fromQueue);
    // A cone goes towards the enemy it targets, if it is within reach of it.
    const faced = ability.cone && caster.targetId ? this.players.get(caster.targetId) : undefined;
    if (faced?.alive && this.areEnemies(caster, faced) && distance(caster.state, faced.state) <= ability.radius! + PLAYER_RADIUS) this.turnTowardsEnemy(caster, faced.id, !fromQueue);

    // Technique de mêlée : elle part aussitôt (voir fireQueuedTechnique) ; sinon elle attend le contact (le suivi
    // automatique y mène) ou la fin de la recharge commune. Ses conditions (position) sont vérifiées au
    // moment où elle part. L'attaque automatique s'active avec elle.
    if (ability.melee) {
      const target = this.players.get(targetId);
      if (!target?.alive) return this.sendError(caster, "targetDead");
      if (!this.areEnemies(caster, target)) return this.sendError(caster, "notHostile");
      const combo = comboError(ability, caster.state.comboAbility, caster.state.comboTarget, targetId);
      if (combo) return this.sendError(caster, combo, ability.after);
      this.noteAction(caster);
      // La case appuyée est gardée : l'étape de l'enchaînement est choisie au moment où la technique part (si le
      // combo expire entre-temps, c'est la première technique qui part).
      caster.state.queuedAbility = pressed.id;
      caster.queuedTargetId = targetId;
      caster.state.attacking = true;
      this.stickToEnemy(caster);
      this.fireQueuedTechnique(caster);
      this.updateAutoAttack(caster, 0);
      return;
    }

    const targetError = this.refusal(caster, ability, targetId);
    if (targetError) return this.sendError(caster, targetError);
    if (!this.netFits(caster, ability, aim)) return this.sendError(caster, "noRoom");
    if (!this.tunnelLeads(caster, ability, aim)) return this.sendError(caster, "noExit");
    if (this.springHoldUp(caster)) return;
    this.unveil(caster);
    // Ballade rythmée : agir (autre chose que se déplacer) la fait perdre ; couper son chant ne compte pas.
    // Chant de vitesse : lancer ou couper un chant ne compte pas comme une action.
    if (!stopsSong(caster, ability)) this.endBallad(caster);
    if (!isSong(ability)) caster.lastEngagedAt = this.time;
    // An ability cast on an enemy turns the auto attack on with it (2027-01-02), as a melee technique does; but from where one
    // stands: a fighter casting from afar does not run to its target. (The bots decide for themselves.)
    const struck = this.players.get(targetId);
    if (!caster.state.isBot && struck && this.areEnemies(caster, struck)) caster.state.attacking = true;

    // Smite: the spell that follows is instant.
    const quickened = quickenable(ability) ? caster.getEffect("quickened") : undefined;
    if (quickened) removeEffect(caster, quickened);
    if (!stopsSong(caster, ability)) this.startGlobalCooldown(caster);
    // An aimed ability: the caster turns that way, and its effects follow that aim even if it turns or walks on.
    if (ability.aimed) {
      caster.aim = this.settleAim(caster, ability, aim);
      caster.state.facing = caster.aim.angle;
    }
    if (ability.castTime === 0 || quickened) {
      this.resolveAbility(caster, ability, targetId, !!quickened);
      return;
    }
    // L'incantation lâche le suivi : sinon, la cible qui s'éloigne ferait avancer le lanceur et l'interromprait.
    if (caster.state.lock === "stick") caster.state.lock = "";
    // Concentration protège la prochaine incantation, puis disparaît.
    const concentration = caster.getEffect("concentration");
    caster.castProtected = !!concentration;
    if (concentration) removeEffect(caster, concentration);

    caster.state.castAbility = ability.id;
    caster.state.castElapsed = 0;
    caster.state.castSeq = (caster.state.castSeq + 1) % 65536;
    caster.castStartedAt = this.time;
    caster.castPushbacks = 0;
    // Buff dextérité : incantation plus rapide.
    caster.state.castDuration = ability.castTime * dexterityFactor(caster);
    caster.castTargetId = targetId;
    caster.state.castTarget = targetId ?? "";
  }

  // --- Simulation ---

  tick(dt: number) {
    this.time += dt;
    this.topplePillars();
    this.expireWalls();
    if (this.smokes.some((s) => s.until <= this.time)) this.keepSmokes(this.smokes.filter((s) => s.until > this.time));
    if (this.shelters.some((s) => s.until <= this.time)) this.keepShelters(this.shelters.filter((s) => s.until > this.time));
    this.burnDynamites();
    const alive = [...this.players.values()].filter((p) => p.alive);
    this.bodies = alive.filter((p) => isGolem(p) || isMirror(p));
    for (const p of alive) this.updateEffectTimers(p, dt);
    for (const p of alive) this.updateDerivedEffects(p);
    for (const p of alive) this.updateDroppedWeapons(p);
    for (const p of alive) if (p.state.blockOpen && !this.blockOpens(p)) p.state.blockOpen = 0;
    // Le suivi vise la cible là où elle était au début du tic, quel que soit l'ordre des déplacements : le client
    // prédit son propre déplacement de la même façon.
    this.tickStart = new Map(alive.map((p) => [p.id, { x: p.state.x, z: p.state.z }]));
    // Presses kept during the global cooldown go off at its end, before anyone moves.
    for (const p of alive) {
      if (!p.alive || !p.queuedAfterGlobal || this.time < p.globalReadyAt) continue;
      const queued = p.queuedAfterGlobal;
      p.queuedAfterGlobal = "";
      // A press from before a death is forgotten (the cooldown it waited for ended long ago).
      if (this.time - p.globalReadyAt <= 0.2) this.useAbility(p.id, queued, true, p.queuedAim);
    }
    for (const p of alive) {
      this.updateMovement(p, dt);
      const hastened = hastenCooldowns(p, this.time, dt);
      // Second Wind over: one last resync, so that the bar ends exactly where the server does.
      if (hastened || p.cooldownsHastened) this.resyncCooldowns(p, !hastened);
      p.cooldownsHastened = hastened;
    }
    this.updateNets(dt);
    this.updateTraps();
    this.updatePeels();
    this.updateTornadoes(dt);
    for (const p of alive) if (p.alive) this.updateSwarm(p);
    this.stopProjectiles();
    this.updateThrown(dt);
    this.resolvePending();
    // Les actions sont résolues après tous les déplacements, sur des positions à jour.
    for (const p of alive) {
      if (!p.alive) continue;
      this.updateCast(p, dt);
      this.updateAutoAttack(p, dt);
    }
  }

  // Déplacements seuls, le temps du combat arrêté (effets, recharges, incantations et coups figés) : entre deux
  // manches, où les joueurs peuvent marcher sans que rien d'autre ne change.
  tickMovement(dt: number) {
    const alive = [...this.players.values()].filter((p) => p.alive);
    this.bodies = alive.filter((p) => isGolem(p) || isMirror(p));
    this.tickStart = new Map(alive.map((p) => [p.id, { x: p.state.x, z: p.state.z }]));
    for (const p of alive) this.updateMovement(p, dt);
  }

  private updateMovement(player: PlayerRuntime, dt: number) {
    // (Planted in the ground.)
    if (isPlanted(player)) return;
    if (player.toad && (player.forced || !player.has("toad"))) player.toad = null;
    const state = player.state;
    player.stickMoving = false;
    // Temps passé sous la dernière commande reçue : le client en déduit ce qu'il lui reste à rejouer (prédiction).
    // Pas pour les bots, qui n'envoient pas de commandes numérotées (inutile de synchroniser ce champ à chaque tic).
    if (state.inputSeq > 0) state.inputTime += dt;
    // Thrown, hauled or leaping: the movement goes on whatever its state (a stunned target still flies).
    if (player.forced) return this.updateForced(player, dt);
    if (player.charge) return this.updateCharge(player, dt);
    this.updateLock(player);
    if (player.has("toad") && !player.has("stun")) return this.hopAbout(player, dt);
    if (player.has("entranced")) return this.walkToIdol(player, dt);
    if (player.has("feared") && !player.has("stun") && !player.has("mez") && !player.has("rampart")) return this.runAway(player, dt);
    // (Digging: he stays there, whatever his keys ask.)
    if (player.incapacitated || digs(state.castAbility)) return;

    // Même calcul que la prédiction du client (voir simulateMovement). Pivoter n'interrompt pas l'incantation.
    const target = state.lock && player.targetId ? this.players.get(player.targetId) : undefined;
    const confine = this.confine;
    const next = simulateMovement(state, player.input, dt, {
      effects: player.effects,
      lock: state.lock,
      target: target ? (this.tickStart.get(target.id) ?? target.state) : null,
      confine: confine ? (pos) => confine(player, pos) : null,
      // (An elemental flies over a rift.)
      walls: player.owner && !isGolem(player) ? this.iceLines : this.wallsFor(player),
      bodies: this.bodiesAgainst(player),
    });
    state.facing = next.facing;
    player.stickMoving = next.stickMoving;
    if (next.x === state.x && next.z === state.z) return;

    state.x = next.x;
    state.z = next.z;
    // Comme dans DAoC, bouger interrompt l'incantation.
    if (state.castAbility) this.interrupt(player, "move");
  }

  // --- The Arcanist's Mirror Image and Toad ---

  // The image to go back to, if this ability leaves one and it still stands.
  private imageOf(caster: PlayerRuntime, ability: AbilityDef): PlayerRuntime | undefined {
    if (!leavesImage(ability)) return undefined;
    for (const unit of this.players.values()) if (unit.alive && unit.owner === caster.id && isImage(unit)) return unit;
    return undefined;
  }

  private returnRefusal(caster: PlayerRuntime): GameErrorCode | null {
    if (caster.incapacitated || caster.forced) return "incapacitated";
    // Like Light Step.
    if (caster.has("root")) return "rooted";
    if (caster.has("silenced")) return "silenced";
    return caster.has("pacified") ? "pacified" : null;
  }

  // The second press: at once, whatever recharges, and without starting the global cooldown (an escape cannot wait).
  private returnToImage(caster: PlayerRuntime, image: PlayerRuntime) {
    if (this.time - caster.lastImageAt < MIRROR_DOUBLE_TAP) return;
    const refusal = this.returnRefusal(caster);
    if (refusal) return this.sendError(caster, refusal);
    if (caster.state.castAbility) this.interrupt(caster, "move");
    this.noteAction(caster);
    // (Left in the start pen, whose gate has come down since: it comes back before it.)
    const { x, z } = this.confine ? this.confine(caster, { x: image.state.x, z: image.state.z }) : image.state;
    const { facing } = image.state;
    Object.assign(caster.state, { x, z, facing, lock: "" });
    // (Held right click imposes the mouse's orientation every tick.)
    if (caster.input.steer) caster.state.facing = caster.input.yaw ?? facing;
    this.leaveWalls(caster);
    const back: AbilityUsedEvent = { casterId: caster.id, abilityId: "mirrorReturn", targetId: caster.id };
    this.out.broadcast("ability", back);
    this.fell(image.id);
  }

  // Changed into a toad: it hops here and there around where it was, slowly (a snare changes nothing to it, a root does).
  private hopAbout(player: PlayerRuntime, dt: number) {
    const { state } = player;
    const toad = (player.toad ??= { home: { x: state.x, z: state.z }, to: { x: state.x, z: state.z }, until: -Infinity });
    if (this.time >= toad.until || distance(state, toad.to) < 0.2) {
      const angle = this.random() * Math.PI * 2;
      const reach = Math.sqrt(this.random()) * TOAD.stray;
      toad.to = { x: toad.home.x + Math.sin(angle) * reach, z: toad.home.z + Math.cos(angle) * reach };
      toad.until = this.time + 1.4;
    }
    const pace = { kind: "snare", value: 1 - TOAD.speed, remaining: 1, duration: 1 };
    const confine = this.confine;
    const next = simulateMovement(state, directionToInput({ x: toad.to.x - state.x, z: toad.to.z - state.z }), dt, {
      effects: [pace, ...player.effects.filter((e) => e.kind === "root" || e.kind === "halted")],
      lock: "",
      target: null,
      confine: confine ? (pos) => confine(player, pos) : null,
      walls: this.wallsFor(player),
    });
    Object.assign(state, { x: next.x, z: next.z, facing: next.facing });
  }

  // What a second as a toad gives it back.
  private regrow(player: PlayerRuntime) {
    const { state } = player;
    const share = TOAD.regen * healingTaken(player);
    const amount = Math.min(Math.round(state.maxHp * share), state.maxHp - state.hp);
    if (amount <= 0) return;
    state.hp += amount;
    player.stats.healingReceived += amount;
    this.emit({ kind: "heal", sourceId: player.id, targetId: player.id, abilityId: "toad", amount });
  }

  // --- The Guardian's idol ---

  // An enemy falls under the idol's spell; false when it does not (immune, scattered into bats).
  entrance(idol: PlayerRuntime, target: PlayerRuntime, duration: number, abilityId: string): boolean {
    const caster = this.players.get(idol.owner ?? "") ?? idol;
    if (untouchable(caster, target)) return false;
    if (target.has("immuneEntranced")) {
      this.emit({ kind: "immune", sourceId: caster.id, targetId: target.id, abilityId, detail: "entranced" });
      return false;
    }
    target.lastEngagedAt = this.time;
    addEffect(target, "entranced", this.wornDuration(target, "entranced", duration, target.getEffect("entranced")?.remaining, idol.id), idol.id);
    caster.stats.controls++;
    if (target.charge) this.stopCharge(target);
    if (target.state.castAbility) this.interrupt(target, "cc");
    for (const held of ["parasol", "rampart"] as const) {
      const effect = target.getEffect(held);
      if (effect) removeEffect(target, effect);
    }
    target.state.song = "";
    target.state.queuedAbility = "";
    target.queuedAfterGlobal = "";
    target.state.lock = "";
    this.emit({ kind: "cc", sourceId: caster.id, targetId: target.id, abilityId, detail: "entranced" });
    return true;
  }

  // The idol that holds this player, if nothing else keeps it from going to it.
  private idolOf(player: PlayerRuntime): PlayerRuntime | undefined {
    if (player.has("mez") || player.has("stun") || player.has("toad")) return undefined;
    const idol = this.players.get(player.getEffect("entranced")?.sourceId ?? "");
    return idol?.alive ? idol : undefined;
  }

  // A fighter with a weapon walks up to it; a caster only as far as it takes to shoot it.
  private walkToIdol(player: PlayerRuntime, dt: number) {
    const idol = this.idolOf(player);
    if (!idol) return;
    const state = player.state;
    const range = player.classDef.autoAttack.range;
    const there = range ? distance(state, idol.state) <= range && this.sees(state, idol.state) : isInMeleeRange(state, idol.state) && this.sees(state, idol.state);
    const confine = this.confine;
    // Round what stands in the way, if there is a way.
    const way = there ? null : this.idolPaths.next(player, idol, this.wallsFor(player), this.time, this.sight);
    const next = simulateMovement(state, way ? directionToInput({ x: way.x - state.x, z: way.z - state.z }) : NO_INPUT, dt, {
      effects: player.effects,
      lock: way ? "" : there ? "look" : "stick",
      target: idol.state,
      confine: confine ? (pos) => confine(player, pos) : null,
      walls: this.wallsFor(player),
    });
    state.facing = next.facing;
    state.x = next.x;
    state.z = next.z;
  }

  private strikeIdol(player: PlayerRuntime) {
    const idol = this.idolOf(player);
    if (!idol || player.forced || player.swingTimer > 0 || player.has("disarmed") || player.has("weaponAway") || player.has("pacified")) return;
    const { range, interval, damage } = player.classDef.autoAttack;
    if (range ? distance(player.state, idol.state) > range : !isInMeleeRange(player.state, idol.state)) return;
    // (Through smoke too: it is drawn to the idol, it does not aim.)
    if (!this.sees(player.state, idol.state)) return;
    player.swingTimer = interval * dexterityFactor(player);
    this.noteAction(player);
    if (range) this.shoot(player, idol, damage);
    else this.dealDamage(player, idol, damage, "auto", { melee: true });
  }

  // Any blow takes one hit off it, whatever its strength; a bleed does nothing to it.
  private hitIdol(source: PlayerRuntime, idol: PlayerRuntime, abilityId: string, melee: boolean, avoidanceDone: boolean) {
    if (!this.areEnemies(source, idol)) return;
    // (Blinded, a weapon misses it too.)
    if (melee && !avoidanceDone && this.avoidMelee(source, idol, abilityId, 0)) return;
    idol.state.hp -= 1;
    const killed = idol.state.hp <= 0;
    this.emit({ kind: "damage", sourceId: source.id, targetId: idol.id, abilityId, amount: 1, crit: false, killed, ...(melee && { melee }) });
    if (killed) this.handleDeath(idol);
  }

  // A unit whose time is up falls at once; those it held are free.
  fell(id: string) {
    const unit = this.players.get(id);
    if (!unit?.alive) return;
    unit.state.hp = 0;
    this.handleDeath(unit);
  }

  // Lâche le suivi quand il n'a plus lieu d'être.
  private updateLock(player: PlayerRuntime) {
    const state = player.state;
    if (!state.lock) return;
    const target = player.targetId ? this.players.get(player.targetId) : undefined;
    // (The Mirage out of sight: nobody runs after her.)
    const followed = !!target?.alive && !(target.has("vanished") && this.areEnemies(player, target));
    if (lockReleased(player.input, followed, player.effects)) state.lock = "";
  }

  // The spells flying to this player (not the basic bolts), and in how long they arrive: what a player sees coming.
  incoming(id: string): { from: PlayerRuntime; time: number }[] {
    const coming: { from: PlayerRuntime; time: number }[] = [];
    for (const { at, bolt, casterId, targetId } of this.pending) {
      const from = bolt && targetId === id ? this.players.get(casterId) : undefined;
      if (from) coming.push({ from, time: at - this.time });
    }
    return coming;
  }

  private updateCast(caster: PlayerRuntime, dt: number) {
    const state = caster.state;
    if (!state.castAbility) return;
    state.castElapsed = Math.min(state.castDuration, state.castElapsed + dt);
    if (state.castElapsed < state.castDuration) return;

    const ability = getAbility(state.castAbility)!;
    const targetId = caster.castTargetId!;
    if (caster.has("heldUp")) {
      this.springHoldUp(caster);
      return;
    }
    this.endCast(caster);
    // La fin d'une incantation est une action, même si le sort ne part pas (Chant de vitesse).
    caster.lastEngagedAt = this.time;

    // Les conditions sont revérifiées à la fin : la cible a pu s'éloigner ou se cacher.
    const error = this.refusal(caster, ability, targetId);
    if (error) {
      if (error === "scattered") {
        // (Out of range, out of sight or turned away, it would have failed anyway: nothing dodged.)
        const bats = this.players.get(targetId)!;
        if (distance(caster.state, bats.state) <= spellRange(ability, caster.has("nearSight")) && this.sees(caster.state, bats.state) && isFacing(caster.state, bats.state) && !this.hidden(caster, bats)) this.dodge(bats, caster);
      }
      if (error === "noLineOfSight") this.rewardCover(caster, targetId);
      return this.sendError(caster, error);
    }
    // Un sort commencé avant la Ballade rythmée la fait perdre en partant.
    this.noteAction(caster);
    this.resolveAbility(caster, ability, targetId);
  }

  private updateAutoAttack(attacker: PlayerRuntime, dt: number) {
    // Le délai entre deux coups s'écoule même hors portée : le premier coup part dès le contact.
    attacker.swingTimer = Math.max(0, attacker.swingTimer - dt);
    if (attacker.state.comboAbility && this.time > attacker.comboExpiresAt) this.clearCombo(attacker);
    if (attacker.has("entranced")) return this.strikeIdol(attacker);
    // Disarmed, or carried by a forced movement: no weapon hit meanwhile (the attack resumes afterwards).
    if (!attacker.state.attacking || attacker.incapacitated || attacker.forced || attacker.has("disarmed") || attacker.has("pacified")) return;

    const target = attacker.targetId ? this.players.get(attacker.targetId) : undefined;
    if (!target?.alive || !this.areEnemies(attacker, target)) {
      attacker.state.attacking = false;
      return;
    }
    // (Out of sight for a moment: the attack waits, and whatever technique was to go with it.)
    if (target.has("vanished")) return;
    this.fireQueuedTechnique(attacker);
    // La technique a pu achever la cible. Pendant une incantation, les mains sont prises.
    // Behind her open umbrellas, the Dawn Blade does not strike.
    if (!target.alive || attacker.swingTimer > 0 || attacker.has("parasol") || attacker.has("weaponAway") || attacker.state.castAbility) return;
    if (!attacker.state.isBot && attackHeld(attacker.effects, target.effects)) return;
    const range = attacker.classDef.autoAttack.range;
    if (range) {
      // A bolt, thrown in any direction, also on the run (the body turns towards the target, see the client). Like a
      // weapon hit, it wakes a mezzed target and frees a rooted one.
      if (distance(attacker.state, target.state) > range || !this.sees(attacker.state, target.state) || this.hidden(attacker, target)) return;
    } else {
      if (!isInMeleeRange(attacker.state, target.state) || !this.sees(attacker.state, target.state)) return;
      if (!isFacing(attacker.state, target.state)) return;
    }
    // Lame en nuée : le coup ne partirait pas ; le joueur est prévenu une fois par coup.
    if (untouchable(attacker, target)) {
      attacker.swingTimer = attacker.classDef.autoAttack.interval;
      // From afar, the bolt just waits (a message every 2 s would be noise).
      if (!range) this.sendError(attacker, "scattered");
      return;
    }

    if (this.springHoldUp(attacker)) return;
    // Buff dextérité : coups d'arme plus rapprochés.
    const interval = attacker.classDef.autoAttack.interval * dexterityFactor(attacker);
    attacker.swingTimer = interval;
    this.noteAction(attacker);
    attacker.lastStrikeAt = this.time;
    const double = this.strikesDouble(attacker);
    const damage = attacker.classDef.autoAttack.damage * (double ? 2 : 1);
    if (range) return this.shoot(attacker, target, damage, double);
    this.dealDamage(attacker, target, damage, "auto", { melee: true, double });
  }

  // Ranged basic attack: the gesture starts now (shown to everyone), the bolt hits at the end of its flight. Neither
  // dodged nor blocked (not a melee hit); lost if the caster or the target died meanwhile.
  private shoot(attacker: PlayerRuntime, target: PlayerRuntime, damage: number, double = false) {
    const shot: AbilityUsedEvent = { casterId: attacker.id, abilityId: "auto", targetId: target.id, ...(double && { double }) };
    this.out.broadcast("ability", shot);
    const blinded = attacker.has("blinded");
    this.pending.push({
      at: this.time + AUTO_SHOT_RELEASE + autoShotFlight(distance(attacker.state, target.state), attacker.classDef.autoAttack.speed),
      shot: true,
      way: { leaves: this.time + AUTO_SHOT_RELEASE, abilityId: "auto", at: null },
      casterId: attacker.id,
      targetId: target.id,
      // Lost on a target gone behind cover during the flight. Blinded when it leaves: it misses, like a weapon hit.
      run: (caster, hit) => {
        if (!this.sees(caster.state, hit.state)) return;
        if (untouchable(caster, hit)) return this.dodge(hit, caster);
        if (blinded) {
          // A miss still counts as a fight on the target (as a blinded weapon hit does: the Speed Song waits for calm).
          hit.lastEngagedAt = this.time;
          return this.emit({ kind: "missed", sourceId: caster.id, targetId: hit.id, abilityId: "auto" });
        }
        if (this.parried(caster, hit, "auto", damage)) return;
        this.dealDamage(caster, hit, damage, "auto", { double });
      },
    });
  }

  // Chaînes sur un bouton : la case d'une technique lance l'étape suivante de son enchaînement quand la précédente
  // vient de porter sur la cible actuelle (voir chainStep), sinon la technique elle-même.
  private chainedAbility(caster: PlayerRuntime, pressed: AbilityDef): AbilityDef {
    const combo = caster.state.comboTarget === caster.targetId && this.time <= caster.comboExpiresAt ? caster.state.comboAbility : "";
    return getAbility(chainStep(caster.classDef.abilities, pressed.id, combo)) ?? pressed;
  }

  // Technique en attente : elle part dès que la recharge commune est finie et que la cible est à portée, en vue et
  // en face (le suivi automatique y conduit), en plus des coups d'arme. Si ses conditions ne sont pas remplies à ce
  // moment-là (position, combo), elle est abandonnée et le joueur prévenu.
  private fireQueuedTechnique(caster: PlayerRuntime) {
    const pressed = caster.state.queuedAbility ? getAbility(caster.state.queuedAbility) : undefined;
    if (!pressed) return;
    const target = caster.targetId ? this.players.get(caster.targetId) : undefined;
    // Changer de cible abandonne la technique : elle visait la cible de l'appui.
    if (!target?.alive || !this.areEnemies(caster, target) || caster.targetId !== caster.queuedTargetId) {
      caster.state.queuedAbility = "";
      return;
    }
    if (this.time < caster.globalReadyAt || caster.incapacitated || caster.charge || caster.forced) return;
    const queued = this.chainedAbility(caster, pressed);
    if (distance(caster.state, target.state) > queued.range || !this.sees(caster.state, target.state) || !isFacing(caster.state, target.state) || this.hidden(caster, target)) return;
    // Still recharging: it waits, stuck to the enemy.
    if (!caster.isReady(queued.id, this.time)) return;
    caster.state.queuedAbility = "";
    // Lame en nuée : aucun coup ne l'atteint.
    if (untouchable(caster, target)) return this.sendError(caster, "scattered");
    const error =
      this.checkCanUse(caster, queued, true) ??
      this.refusal(caster, queued, target.id) ??
      comboError(queued, caster.state.comboAbility, caster.state.comboTarget, target.id);
    if (error) return this.sendError(caster, error, error === "combo" ? queued.after : undefined);
    if (this.springHoldUp(caster)) return;
    this.noteAction(caster);
    this.clearCombo(caster);
    this.startGlobalCooldown(caster);
    if (this.resolveAbility(caster, queued, target.id)) {
      caster.state.comboAbility = queued.id;
      caster.state.comboTarget = target.id;
      caster.comboExpiresAt = this.time + COMBO_WINDOW;
    }
  }

  // Global cooldown: started by every ability (when its cast starts, or when it goes off).
  private startGlobalCooldown(player: PlayerRuntime) {
    player.globalReadyAt = Math.max(player.globalReadyAt, this.time + this.globalCooldown);
    // The basic attack shares it: an ability pushes the next weapon hit or bolt back.
    player.swingTimer = Math.max(player.swingTimer, this.globalCooldown);
    this.sendSharedCooldowns(player);
  }

  // The global cooldown, shown on the buttons whose own cooldown ends sooner.
  private sendSharedCooldowns(player: PlayerRuntime) {
    for (const id of barAbilities(player.classDef)) {
      const shared = player.globalReadyAt;
      if (shared <= this.time || (player.cooldowns.get(id) ?? 0) >= shared) continue;
      const event: CooldownEvent = { abilityId: id, duration: shared - this.time, shared: true };
      this.out.sendTo(player.id, "cooldown", event);
    }
  }

  // --- Compétences ---

  // The global cooldown holds this ability back (a technique is queued meanwhile, see fireQueuedTechnique; stopping a
  // song does not wait).
  private waitsForGlobal(caster: PlayerRuntime, ability: AbilityDef): boolean {
    return !ability.melee && this.time < caster.globalReadyAt && !stopsSong(caster, ability);
  }

  // ignoreGlobal: the global cooldown is left out (the press then waits for it, see useAbility); the ability's own
  // cooldown only has to end by then.
  private checkCanUse(caster: PlayerRuntime, ability: AbilityDef, ignoreMovement = false, ignoreGlobal = false): GameErrorCode | null {
    if (caster.incapacitated || caster.forced) return "incapacitated";
    if (caster.charge) return "charging";
    if ((ability.melee || ability.weapon) && caster.has("disarmed")) return "disarmed";
    if ((ability.melee || ability.weapon) && caster.has("weaponAway")) return "weaponAway";
    if (ability.reactive === "block" && !this.blockOpens(caster)) return "needBlock";
    if (needsFreeFeet(ability) && caster.has("root")) return "rooted";
    if (caster.state.castAbility) return "alreadyCasting";
    if (ability.needsGlint && !caster.has("glint")) return "needGlint";
    if (ability.needsMirror && !this.mirrorsOf(caster).length) return "needMirror";
    const trapped = trapOf(ability) ? this.trapRefusal(caster, ability, ignoreGlobal && this.waitsForGlobal(caster, ability) ? caster.globalReadyAt : this.time) : null;
    if (trapped) return trapped;
    if (caster.has("silenced") && isMagic(ability)) return "silenced";
    // Before the cooldown: a melee technique still recharging is kept (see useAbility), never while pacified.
    if (caster.has("pacified")) return "pacified";
    const waits = this.waitsForGlobal(caster, ability);
    if (!caster.isReady(ability.id, ignoreGlobal && waits ? caster.globalReadyAt : this.time)) return "cooldown";
    if (waits && !ignoreGlobal) return "cooldown";
    const instant = ability.castTime === 0 || (quickenable(ability) && caster.has("quickened"));
    if (!instant && caster.isMoving && !ignoreMovement && !digs(ability.id)) return "castWhileMoving";
    return null;
  }

  // Agir (attaquer, lancer une compétence ; pas se déplacer) : la Ballade rythmée se perd, et le Chant de vitesse
  // attend SONG_SPEED_CALM secondes de calme.
  private noteAction(player: PlayerRuntime) {
    this.endBallad(player);
    this.unveil(player);
    player.lastEngagedAt = this.time;
  }

  // Ballade rythmée : elle se perd dès qu'on agit (attaquer, lancer une compétence) ; se déplacer ne compte pas.
  private endBallad(player: PlayerRuntime) {
    const ballad = player.getEffect("ballad");
    if (ballad) removeEffect(player, ballad);
  }

  // A block opens the reactive techniques for REACTIVE_WINDOW seconds; the client lights their slot meanwhile (a new
  // number at each block: its countdown starts again).
  private noteBlock(player: PlayerRuntime) {
    player.lastBlockAt = this.time;
    player.state.blockOpen = (player.state.blockOpen % 255) + 1;
  }

  private blockOpens(player: PlayerRuntime): boolean {
    return this.time - player.lastBlockAt <= REACTIVE_WINDOW;
  }

  private closeBlock(player: PlayerRuntime) {
    player.lastBlockAt = -Infinity;
    player.state.blockOpen = 0;
  }

  private clearCombo(player: PlayerRuntime) {
    player.state.comboAbility = "";
    player.state.comboTarget = "";
  }

  // Retourne vrai si une attaque de mêlée a porté sur sa cible (ni évitée ni interceptée) : elle ouvre un combo.
  // quickened: cast at once thanks to the fervour of Smite (it then gives none back).
  private resolveAbility(caster: PlayerRuntime, ability: AbilityDef, targetId: string, quickened = false): boolean {
    // (That of a lasting ability starts when what it brought is over: see endLasting; that of a trap, as it snaps.)
    if (ability.cooldown > 0 && !ability.lasting && !trapOf(ability)) {
      const target = ability.preyCooldown !== undefined ? this.players.get(targetId) : undefined;
      this.startCooldown(caster, ability.id, target && contractOf(caster, target) ? ability.preyCooldown! : ability.cooldown);
    }
    // Oubli : le premier sort fini pendant l'effet n'a aucun effet (recharge lancée) et le consomme.
    // Couper son chant n'est pas un sort lancé.
    const oblivion = isMagic(ability) && !stopsSong(caster, ability) ? caster.getEffect("oblivion") : undefined;
    if (oblivion) {
      removeEffect(caster, oblivion);
      return false;
    }
    const used: AbilityUsedEvent = { casterId: caster.id, abilityId: ability.id, targetId };
    this.out.broadcast("ability", used);
    caster.lastStrikeAt = this.time;
    // Acting closes the umbrellas.
    const parasol = caster.getEffect("parasol");
    if (parasol) removeEffect(caster, parasol);
    // The gesture starts now, its effects come at its end (a thrown weapon).
    // A reactive technique spends the block that opened it.
    if (ability.reactive) this.closeBlock(caster);
    if (ability.release) {
      // Lost if, when the weapon leaves, the caster cannot throw it (controlled, disarmed) or the target cannot be
      // hit (scattered into bats, out of sight). The range is not checked again: the throw was aimed at the start.
      this.pending.push({
        at: this.time + ability.release,
        casterId: caster.id,
        targetId,
        run: (thrower, target) => {
          if (thrower.incapacitated || thrower.has("pacified") || (ability.weapon && thrower.has("disarmed"))) return;
          if (target !== thrower && (untouchable(thrower, target) || !this.sees(thrower.state, target.state))) return;
          // (Thrown or hauled itself during its run-up.)
          if (ability.meleeStrike && thrower.forced) return;
          // A blow with a run-up reaches a little further than it started from, not someone who blinked away.
          if (ability.meleeStrike && distance(thrower.state, target.state) > ability.range + SWING_REACH) return;
          this.applyAbility(thrower, ability, targetId);
        },
      });
      return false;
    }
    // A spell that flies: it does what it does when it arrives.
    const aimed = ability.bolt ? this.players.get(targetId) : undefined;
    if (ability.bolt && aimed && aimed !== caster) {
      this.fireMirrors(caster, ability, aimed);
      const { count, every } = ability.bolt.volley ?? { count: 1, every: 0 };
      const volley: Volley = { glinted: false, pushed: false };
      // It comes back as it went, whatever became of the throw.
      if (ability.throwsWeapon) addEffect(caster, "weaponAway", 2 * boltTime(ability.bolt, distance(caster.state, aimed.state)) - ability.bolt.release, caster.id);
      for (let i = 0; i < count; i++) {
        this.pending.push({
          at: this.time + i * every + boltTime(ability.bolt, distance(caster.state, aimed.state)),
          bolt: true,
          way: { leaves: this.time + i * every + ability.bolt.release, abilityId: ability.id, at: null },
          casterId: caster.id,
          targetId,
          run: (thrower, target) => {
            // Lost on a target gone behind cover during the flight.
            if (!this.sees(thrower.state, target.state)) return;
            if (untouchable(thrower, target)) return this.dodge(target, thrower);
            this.applyAbility(thrower, ability, targetId, quickened, volley);
          },
        });
      }
      return false;
    }
    return this.applyAbility(caster, ability, targetId, quickened);
  }

  // Effects still to come (AbilityDef.release, the flight of a hook), once their time has come. With a target,
  // nothing happens if the caster died meanwhile, and a target that died or left is not hit; an effect on a zone
  // (no target) still happens.
  private resolvePending() {
    if (!this.pending.length) return;
    const due = this.pending.filter((p) => p.at <= this.time);
    if (!due.length) return;
    this.pending = this.pending.filter((p) => p.at > this.time);
    for (const { casterId, targetId, run } of due) {
      const caster = this.players.get(casterId);
      if (!caster) continue;
      // A zone already placed bursts even if its caster died meanwhile.
      if (targetId === null) run(caster, caster);
      else if (caster.alive && this.players.get(targetId)?.alive) run(caster, this.players.get(targetId)!);
    }
  }

  // Applies the effects of an ability to everyone it reaches. True if a melee attack landed on its target.
  private applyAbility(caster: PlayerRuntime, ability: AbilityDef, targetId: string, quickened = false, volley?: Volley): boolean {
    // Pillar of Light: nobody is touched yet; the zone, where the target stands now, bursts after a delay on the
    // enemies still in it.
    const eruption = ability.effects.find((e): e is Extract<AbilityEffect, { type: "eruption" }> => e.type === "eruption");
    if (eruption) {
      const aimed = this.players.get(targetId);
      const center = { x: aimed?.state.x ?? caster.state.x, z: aimed?.state.z ?? caster.state.z };
      this.pending.push({
        at: this.time + eruption.delay,
        casterId: caster.id,
        targetId: null,
        run: (priest) => {
          for (const victim of [...this.players.values()]) {
            if (!victim.alive || !this.areEnemies(priest, victim) || untouchable(priest, victim)) continue;
            if (distance(center, victim.state) > (ability.radius ?? 0)) continue;
            victim.lastEngagedAt = this.time;
            this.dealDamage(priest, victim, eruption.damage, ability.id);
            if (!victim.alive) continue;
            this.startForced(victim, {
              kind: "toss",
              height: eruption.height,
              direction: { x: 0, z: 1 },
              duration: eruption.airTime,
              progress: () => 0,
              sourceId: priest.id,
              abilityId: ability.id,
              wallStun: 0,
            });
          }
        },
      });
      return false;
    }
    // What the ability gives its caster does not depend on what happens to its targets (killed, spell reflected).
    for (const effect of ability.effects) {
      // A Smite cast at once by its own fervour gives none back: no endless instant Smites.
      if (effect.type === "quicken" && !quickened) addEffect(caster, "quickened", effect.duration, caster.id);
      if (effect.type === "lifeCost") this.payLife(caster, effect.amount, ability.id);
    }
    const center = areaCenter(this.players, caster, ability, targetId);
    const affected = affectedBy(this.players, caster, ability, targetId, this.sight);
    const relay = ability.effects.find((effect) => effect.type === "pillarRelay");
    if (relay) affected.push(...this.nearPillars(caster, relay.radius).filter((p) => !affected.includes(p)));
    const split = ability.effects.find((effect) => effect.type === "splitHeal");
    const shares = split ? splitHealShares(caster, split.amount, affected) : undefined;
    // Technique de mêlée ou coup instantané (Coup de pied) : un coup d'arme, qui peut être évité.
    const meleeAttack = !!ability.melee || !!ability.meleeStrike;
    let landed = false;
    // Whom it caught at the right moment (see AbilityDef.timely).
    let caught: PlayerRuntime | undefined;
    const offensive = isOffensive(ability);
    // A Charge is stopped when it arrives (see its impact); summoned creatures are not thrown at her: only their blows are
    // stopped. The Stalk does nothing to its target.
    const parriable = offensive && !meleeAttack && !ability.effects.some((effect) => effect.type === "charge" || effect.type === "summon" || effect.type === "ambush" || effect.type === "golem" || effect.type === "net");
    for (const reached of affected) {
      let target = reached;
      // Pris pour cible par une attaque ou un effet hostile, même évité : le Chant de vitesse attend le calme.
      if (offensive) target.lastEngagedAt = this.time;
      // The Dawn Blade's umbrellas stop whatever comes from the front or the back, zones included (blows: see avoidMelee).
      if (parriable && this.parried(caster, target, ability.id, directDamage(caster, target, ability, center), { glint: !volley?.glinted })) {
        if (volley) volley.glinted = true;
        continue;
      }
      // Spell Reflect: a spell aimed at the Guardian (not a zone) goes back to its caster, damage and negative
      // effects included; the Guardian is then its source.
      if (offensive && isMagic(ability) && !ability.radius && target !== caster && target.has("spellReflect") && this.areEnemies(caster, target)) {
        this.emit({ kind: "reflected", sourceId: target.id, targetId: caster.id, abilityId: ability.id });
        caster.lastEngagedAt = this.time;
        for (const effect of ability.effects) {
          if (!caster.alive) break;
          this.applyEffect(target, ability, caster, effect);
        }
        continue;
      }
      if (meleeAttack) {
        // Attaque spéciale de mêlée : un Gardien qui intercepte la prend en entier à la place de sa cible (dégâts et
        // effets : silence, poison, affaiblissements…). Puis l'évitement est tranché une fois, avant ses effets :
        // esquivée, bloquée au bouclier ou absorbée par une bulle, elle s'arrête en entier.
        const struck = this.redirectToInterceptor(caster, target, ability.id);
        const intercepted = struck !== target;
        target = struck;
        if (untouchable(caster, target)) continue;
        if (this.meleeAvoidance(caster, target, ability.id, directDamage(caster, target, ability, center))) continue;
        // Un coup intercepté n'ouvre pas de combo : il n'a pas porté sur sa cible.
        if (!intercepted) landed = true;
      }
      const busy = ability.timely?.against === "cast" ? !!target.state.castAbility : !!target.charge;
      for (const effect of ability.effects) {
        // Les effets suivants ne s'appliquent pas à une cible tuée par le premier.
        if (!target.alive && effect.type !== "resurrect" && effect.type !== "specter") break;
        this.applyEffect(caster, ability, target, withFalloff(effect, ability, center, target, caster), meleeAttack, shares, volley);
      }
      // (It must really be stopped: neither the Charge of an enemy immune to roots, nor the cast of one immune to stuns.)
      const stopped = ability.timely?.against === "cast" ? !target.state.castAbility : !target.charge;
      if (ability.timely && busy && offensive && stopped) caught ??= target;
    }
    if (caught) this.rewardTiming(caster, ability, caught);
    return landed;
  }

  // The ability came at the right moment: what it gives more (see AbilityDef.timely).
  // refunds: the cooldown running is the one of the use that did it.
  private rewardTiming(caster: PlayerRuntime, ability: AbilityDef, caught: PlayerRuntime, refunds = true) {
    const { cooldown, quicken, steady } = ability.timely!;
    if (cooldown !== undefined && refunds) {
      const readyAt = (caster.cooldowns.get(ability.id) ?? 0) - ability.cooldown * (1 - cooldown);
      caster.cooldowns.set(ability.id, readyAt);
      const event: CooldownEvent = { abilityId: ability.id, duration: Math.max(0, readyAt - this.time), resync: true };
      this.out.sendTo(caster.id, "cooldown", event);
    }
    if (quicken) addEffect(caster, "quickened", quicken, caster.id);
    if (steady && caster.cart) caster.cart.steady = true;
    this.emit({ kind: "wellTimed", sourceId: caster.id, targetId: caught.id, abilityId: ability.id, detail: ability.timely!.against });
  }

  // A bolt, a spell or a Charge went through the Dusk Blade scattered into bats: its author bleeds, once a swarm.
  private dodge(blade: PlayerRuntime, author: PlayerRuntime) {
    const swarm = blade.has("batSwarm") ? blade.swarm : null;
    if (!swarm || !author.alive || swarm.dodged.has(author.id) || untouchable(blade, author)) return;
    swarm.dodged.add(author.id);
    author.lastEngagedAt = this.time;
    this.bleed(blade, author, swarm.effect.bleed, swarm.abilityId);
    // (Not for each elemental: three of them would ring three times at once.)
    if (!author.owner) this.emit({ kind: "wellTimed", sourceId: blade.id, targetId: author.id, abilityId: swarm.abilityId });
  }

  // Un Gardien intercepte le coup : il le prend à la place de sa cible, et l'interception est consommée. Renvoie celui
  // qui reçoit le coup (la cible elle-même sans interception).
  private redirectToInterceptor(source: PlayerRuntime, target: PlayerRuntime, abilityId: string): PlayerRuntime {
    const interceptor = this.interceptorOf(target);
    // Un Gardien que le coup ne peut pas atteindre (voir untouchable) ne l'intercepte pas : le
    // coup touche sa cible, l'Interception reste en place (sinon le coup se perdait, personne ne le prenait).
    if (!interceptor || untouchable(source, interceptor)) return target;
    removeEffect(target, target.getEffect("intercept")!);
    this.emit({ kind: "intercepted", sourceId: source.id, targetId: interceptor.id, abilityId, detail: target.id });
    interceptor.lastEngagedAt = this.time;
    return interceptor;
  }

  // Gardien qui intercepte le prochain coup visant la cible, s'il est vivant et assez proche.
  private interceptorOf(target: PlayerRuntime): PlayerRuntime | undefined {
    const intercept = target.getEffect("intercept");
    const interceptor = intercept ? this.players.get(intercept.sourceId) : undefined;
    return intercept && interceptor?.alive && distance(interceptor.state, target.state) <= INTERCEPT_RANGE
      ? interceptor
      : undefined;
  }

  // Évitement d'une attaque spéciale de mêlée (cible déjà remplacée par son intercepteur), avant ses effets.
  private meleeAvoidance(source: PlayerRuntime, target: PlayerRuntime, abilityId: string, amount: number): Avoidance {
    target.lastMeleeHitAt = this.time;
    target.lastMeleeAttackerId = source.id;
    return this.avoidMelee(source, target, abilityId, amount);
  }

  // Stopped by the open umbrellas of the target, if the source stands in front of it or behind it, not on a side: it gains a Glint, and the damage
  // (amount, before any bonus) goes back to the source, at the end of its flight for a projectile, one after the other for strikes.
  // from: where the blow comes from, when it is not from its author (the Mirage's mirrors); glint: false when it gives none.
  private parried(source: PlayerRuntime, target: PlayerRuntime, abilityId: string, amount: number, { from = source.state as Position, glint = true } = {}): boolean {
    if (!target.has("parasol") || target.incapacitated || !this.areEnemies(source, target) || untouchable(source, target)) return false;
    if (!umbrellaFacing(angleToTarget(target.state, from), PARASOL_ANGLE)) return false;
    target.lastEngagedAt = this.time;
    this.emit({ kind: "parried", sourceId: source.id, targetId: target.id, abilityId, ...(amount > 0 && { amount }) });
    if (glint) this.gainGlint(target);
    if (amount > 0) {
      const flight = flightBack(abilityId, !!source.classDef.autoAttack.range, distance(source.state, target.state));
      const strikes = strikesBack(getAbility(abilityId), amount);
      const count = strikes?.count ?? 1;
      for (let i = 0; i < count; i++) {
        this.pending.push({
          // Never within the blow itself: its author could die in the middle of it.
          at: this.time + (strikes ? (i + 1) * strikes.interval : (flight ?? 0)),
          shot: true,
          casterId: target.id,
          targetId: source.id,
          run: (blade, author) => {
            // Like any bolt, lost on a target gone behind cover.
            if (flight !== null && !this.sees(blade.state, author.state)) return;
            this.dealDamage(blade, author, amount / count, "parasol");
          },
        });
      }
    }
    for (const effect of getAbility(abilityId)?.effects ?? []) {
      if (effect.type !== "cc" || effect.cc !== "toad") continue;
      // The Metamorphosis, alone of all controls, goes back to its caster. It holds its fire meanwhile, and its bolts
      // still in the air are lost: sent back too, they would free it at once.
      source.swingTimer = Math.max(source.swingTimer, TOAD.back + 0.1);
      this.pending.push({
        at: this.time + TOAD.back,
        casterId: target.id,
        targetId: source.id,
        run: (blade, author) => {
          this.applyControl(blade, author, effect.cc, effect.duration, abilityId, { magic: true, sentBack: true });
          if (!author.has(effect.cc)) return;
          for (const umbrella of this.thrown) if (umbrella.casterId === blade.id) umbrella.spared = author.id;
          const between = [blade.id, author.id];
          this.pending = this.pending.filter((p) => !(p.shot && between.includes(p.casterId) && p.targetId !== null && between.includes(p.targetId)));
          // (A bot's next blow would free it at once; a player's holds itself back, see attackHeld.)
          if (blade.state.isBot && blade.targetId === author.id) blade.state.attacking = false;
        },
      });
    }
    return true;
  }

  // It casts, or has just struck or used an ability.
  private caughtActing(target: PlayerRuntime): boolean {
    return !!target.state.castAbility || this.time - target.lastStrikeAt <= PUNISH_WINDOW;
  }

  // --- The Dawn Blade's umbrellas away from her hands (see shared/umbrellas.ts) ---

  private throwUmbrella(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "boomerang" }>, abilityId: string) {
    const from = { x: caster.state.x, z: caster.state.z };
    const angle = caster.aim?.angle ?? caster.state.facing;
    const reach = umbrellaReach(from, angle, effect.length, (at) => this.sees(from, at));
    const flight: UmbrellaFlight = { ...from, angle, left: reach, back: false };
    this.thrown.push({ casterId: caster.id, abilityId, effect, flight, struck: new Set(), caught: new Set() });
    const message: UmbrellaThrown = { casterId: caster.id, ...from, angle, reach };
    this.out.broadcast("umbrella", message);
  }

  // It strikes once each enemy on its way out, and once on its way back. Neither dodged nor blocked, like a bolt; it is
  // gone if she dies.
  private updateThrown(dt: number) {
    if (!this.thrown.length) return;
    const flying = this.thrown;
    this.thrown = [];
    for (const umbrella of flying) {
      const caster = this.players.get(umbrella.casterId);
      if (!caster?.alive) continue;
      const { flight, effect, struck } = umbrella;
      const from = { x: flight.x, z: flight.z };
      const wasBack = flight.back;
      const home = flyUmbrella(flight, effect.speed * dt, caster.state);
      for (const enemy of [...this.players.values()]) {
        if (!enemy.alive || !this.areEnemies(caster, enemy) || struck.has(enemy.id) || umbrella.spared === enemy.id) continue;
        if (distanceToStretch(enemy.state, from, flight) > effect.radius || !this.sees(flight, enemy.state)) continue;
        struck.add(enemy.id);
        if (untouchable(caster, enemy)) {
          this.dodge(enemy, caster);
          continue;
        }
        enemy.lastEngagedAt = this.time;
        // (Not for each creature summoned: three elementals in a row would fill her Glints at once.)
        if (!enemy.owner && !umbrella.caught.has(enemy.id) && this.caughtActing(enemy)) {
          umbrella.caught.add(enemy.id);
          this.gainGlint(caster);
        }
        this.dealDamage(caster, enemy, effect.amount, umbrella.abilityId);
      }
      // It has just turned back: everyone on its way can be struck again.
      if (flight.back && !wasBack) struck.clear();
      if (!home) this.thrown.push(umbrella);
    }
  }

  private keepShelters(shelters: Shelter[]) {
    this.shelters = shelters;
    this.out.shelters?.(shelters);
  }

  get planted(): readonly Shelter[] {
    return this.shelters;
  }

  // The bolts in the air move on; those that run into the shelter of an enemy umbrella from outside are lost there.
  private stopProjectiles() {
    for (const entry of [...this.pending]) {
      const { way, casterId, targetId, at } = entry;
      if (!way || this.time < way.leaves || targetId === null) continue;
      const caster = this.players.get(casterId);
      const target = this.players.get(targetId);
      if (!caster || !target) continue;
      way.from ??= { x: caster.state.x, z: caster.state.z };
      const before = way.at ?? way.from;
      const share = at > way.leaves ? Math.min(1, (this.time - way.leaves) / (at - way.leaves)) : 1;
      const now = { x: way.from.x + (target.state.x - way.from.x) * share, z: way.from.z + (target.state.z - way.from.z) * share };
      way.at = now;
      if (!this.shelters.some((s) => s.team !== caster.state.team && shelterEntry(before, now, s) !== null)) continue;
      this.pending = this.pending.filter((p) => p !== entry);
      // (Lost anyway, had either of them died.)
      if (caster.alive && target.alive) this.emit({ kind: "sheltered", sourceId: casterId, targetId, abilityId: way.abilityId });
    }
  }

  // --- The Mirage's mirrors (Marksman of the Dawn): units planted by the room (see combat/Summons.ts) ---

  mirrorsOf(caster: PlayerRuntime): PlayerRuntime[] {
    return [...this.players.values()].filter((unit) => unit.alive && unit.owner === caster.id && isMirror(unit));
  }

  // Someone charges at this mirror, thinking of her (Passage): it stands until they get there.
  lures(mirror: PlayerRuntime): boolean {
    return [...this.players.values()].some((p) => p.charge?.lured && p.charge.targetId === mirror.id);
  }

  // Where she aims, or against the first wall on the way: she must be able to stand there (Passage).
  private standMirror(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "placeMirror" }>) {
    const from = { x: caster.state.x, z: caster.state.z };
    const to = caster.aim?.at ?? wallCenter(from, { angle: caster.state.facing, at: null }, effect.reach);
    const angle = facingTowards(from, to);
    const reach = umbrellaReach(from, angle, distance(from, to), (at) => this.sees(from, at));
    const way = forwardOf(angle);
    let spot = ARENA.move(from, { x: from.x + way.x * reach, z: from.z + way.z * reach }, PLAYER_RADIUS);
    if (this.wallsFor(caster).length) spot = ARENA.move(spot, pushOutOfWalls(spot, this.wallsFor(caster), PLAYER_RADIUS), PLAYER_RADIUS);
    if (this.confine) spot = this.confine(caster, spot);
    this.out.placeMirror?.(caster, spot, effect);
  }

  // As her bead leaves, those near enough to its target and that see it shoot too, each from where it stands.
  private fireMirrors(caster: PlayerRuntime, ability: AbilityDef, target: PlayerRuntime) {
    const shot = ability.effects.find((e): e is Extract<AbilityEffect, { type: "mirrorShot" }> => e.type === "mirrorShot");
    if (!shot || !ability.bolt) return;
    for (const mirror of this.mirrorsOf(caster)) {
      if (distance(mirror.state, target.state) > shot.reach || !this.sees(mirror.state, target.state)) continue;
      if (smokeBetween(mirror.state, target.state, this.smokes) && !contractOf(caster, target)) continue;
      const ray: AbilityUsedEvent = { casterId: mirror.id, abilityId: "mirrorRay", targetId: target.id };
      this.out.broadcast("ability", ray);
      this.pending.push({
        at: this.time + boltTime(ability.bolt, distance(mirror.state, target.state)),
        way: { leaves: this.time + ability.bolt.release, abilityId: ability.id, from: { x: mirror.state.x, z: mirror.state.z }, at: null },
        // (Lost if the mirror is broken meanwhile. Its damage counts for her, like that of any unit.)
        casterId: mirror.id,
        targetId: target.id,
        run: (source, hit) => {
          if (!this.sees(source.state, hit.state) || untouchable(source, hit)) return;
          // The light sent back breaks the mirror; no Glint for each: the bead gives hers already.
          if (this.parried(source, hit, ability.id, shot.amount, { glint: false })) return;
          this.dealDamage(source, hit, shot.amount, ability.id);
        },
      });
    }
  }

  private swapMirror(caster: PlayerRuntime) {
    const { aim, state } = caster;
    // With a point, the nearest to it; with only a direction, the farthest from her.
    const point = aim?.at;
    const [mirror] = this.mirrorsOf(caster).sort((a, b) => (point ? distance(a.state, point) - distance(b.state, point) : distance(b.state, state) - distance(a.state, state)));
    if (!mirror) return;
    const from = { x: state.x, z: state.z };
    // (Stood in the start pen, whose gate has come down since: she comes out before it.)
    const to = this.confine ? this.confine(caster, { x: mirror.state.x, z: mirror.state.z }) : { x: mirror.state.x, z: mirror.state.z };
    Object.assign(state, { ...to, lock: "" });
    Object.assign(mirror.state, from);
    this.leaveWalls(caster);
    // Who was charging at her ends on the mirror, which bursts in its face.
    for (const enemy of this.players.values()) if (enemy.charge?.targetId === caster.id) Object.assign(enemy.charge, { targetId: mirror.id, lured: true });
  }

  private burstMirrors(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "burstMirrors" }>, abilityId: string) {
    const glinted = new Set<string>();
    for (const mirror of this.mirrorsOf(caster)) this.burstMirror(caster, mirror, effect, abilityId, glinted);
  }

  private burstMirror(caster: PlayerRuntime, mirror: PlayerRuntime, effect: Extract<AbilityEffect, { type: "burstMirrors" }>, abilityId: string, glinted = new Set<string>()) {
    const at = { x: mirror.state.x, z: mirror.state.z };
    const burst: AbilityUsedEvent = { casterId: mirror.id, abilityId: "mirrorBurst", targetId: mirror.id };
    this.out.broadcast("ability", burst);
    this.fell(mirror.id);
    for (const enemy of [...this.players.values()]) {
      if (!enemy.alive || !this.areEnemies(caster, enemy) || untouchable(caster, enemy)) continue;
      if (distance(at, enemy.state) > effect.radius || !this.sees(at, enemy.state)) continue;
      enemy.lastEngagedAt = this.time;
      // Stopped by the umbrellas turned towards the mirror; one Glint at most for the lot.
      if (this.parried(caster, enemy, abilityId, effect.amount, { from: at, glint: !glinted.has(enemy.id) })) {
        glinted.add(enemy.id);
        continue;
      }
      this.dealDamage(caster, enemy, effect.amount, abilityId);
      if (enemy.alive && !isPlanted(enemy) && !this.resistsMagic(caster, enemy, abilityId)) this.applySnare(caster, enemy, effect.slow, effect.duration, abilityId, true);
    }
  }

  // --- The Nightrunner's Contract and smoke (Marksman of the Dusk) ---

  private signContract(caster: PlayerRuntime, prey: PlayerRuntime, duration: number, abilityId: string) {
    // One prey at a time: the one before pays now (it may be the same).
    for (const player of [...this.players.values()]) {
      const running = contractOf(caster, player);
      if (running) this.payContract(player, running);
    }
    if (!prey.alive) return;
    addEffect(prey, "contract", duration, caster.id, { perSource: true });
    this.emit({ kind: "debuff", sourceId: caster.id, targetId: prey.id, abilityId, detail: "contract" });
  }

  // What the team of a Nightrunner takes from his prey, its summoned units included, adds up.
  private addToContracts(source: PlayerRuntime, prey: PlayerRuntime, lost: number, abilityId: string) {
    const share = getAbility("contract")?.effects.find((e) => e.type === "contract")?.share ?? 0;
    // (What a Contract costs does not feed another.)
    if (lost <= 0 || abilityId === "contract") return;
    for (const effect of prey.effects) {
      const hunter = effect.kind === "contract" ? this.players.get(effect.sourceId) : undefined;
      if (!hunter || this.areEnemies(hunter, source)) continue;
      effect.value += lost * share;
      effect.view.value = effect.value;
    }
  }

  private payContract(prey: PlayerRuntime, contract: ActiveEffect) {
    removeEffect(prey, contract);
    const hunter = this.players.get(contract.sourceId);
    const due = Math.round(contract.value);
    // Not a blow: nobody takes it in the place of the prey, and it sets no cast back.
    if (hunter && due > 0) this.dealDamage(hunter, prey, due, "contract", { dot: true });
  }

  private keepSmokes(smokes: Smoke[]) {
    this.smokes = smokes;
    this.out.smokes?.(smokes);
  }

  get clouds(): readonly Smoke[] {
    return this.smokes;
  }

  // The smoke keeps one from aiming at the other. A Nightrunner always sees his prey, and anyone their allies (the
  // designer, 2026-12-30: heals go through).
  hidden(from: PlayerRuntime, to: PlayerRuntime): boolean {
    if (from.state.team === to.state.team) return false;
    return to.has("vanished") || (this.smokes.length > 0 && smokeBetween(from.state, to.state, this.smokes) && !contractOf(from, to));
  }

  // Why the ability cannot go off on this target, if it cannot.
  private refusal(caster: PlayerRuntime, ability: AbilityDef, targetId: string): GameErrorCode | null {
    const refused = validateTarget(this.players, caster, ability, targetId, this.sight);
    const target = this.players.get(targetId);
    if (refused || !target || !this.hidden(caster, target)) return refused;
    return target.has("vanished") ? "vanished" : "smoke";
  }

  // One more Glint, up to GLINTS_MAX: they all last their whole time again.
  private gainGlint(blade: PlayerRuntime) {
    const count = Math.min(GLINTS_MAX, (blade.getEffect("glint")?.value ?? 0) + 1);
    addEffect(blade, "glint", GLINT_DURATION, blade.id, { value: count });
  }

  // One more bleed of the source on the target: the duration of all of them starts again, without losing the part of a
  // second already run towards the next tick.
  private bleed(source: PlayerRuntime, target: PlayerRuntime, bleed: { amount: number; duration: number; stacks: number }, abilityId: string) {
    if (!target.alive) return;
    const running = bleedOf(source, target);
    const count = Math.min(bleed.stacks, (running?.value ?? 0) + 1);
    const begun = running?.ticks ? Math.max(0, Math.min(DOT_INTERVAL - 1e-3, running.duration - running.remaining - running.ticks.done * DOT_INTERVAL)) : 0;
    const total = Math.round(bleed.duration / DOT_INTERVAL);
    const effect = addEffect(target, "bleeding", bleed.duration, source.id, { value: count, perSource: true });
    effect.remaining -= begun;
    effect.ticks = { abilityId, done: 0, total, kind: "damage", amount: (bleed.amount / total) * count };
    this.emit({ kind: "debuff", sourceId: source.id, targetId: target.id, abilityId, detail: "bleeding" });
  }

  // What an ability costs in life: not a blow (no shield takes it, nothing is broken by it), and never the last point.
  private payLife(caster: PlayerRuntime, amount: number, abilityId: string) {
    const paid = Math.min(amount, caster.state.hp - 1);
    if (paid <= 0) return;
    caster.state.hp -= paid;
    this.emit({ kind: "damage", sourceId: caster.id, targetId: caster.id, abilityId, amount: paid, crit: false, killed: false, dot: true });
  }

  // The Stalk: right behind its prey, or as near to its back as the place allows (a wall, an ice wall, a rift).
  private comeOutBehind(caster: PlayerRuntime, target: PlayerRuntime, behind: number) {
    const { state } = caster;
    let best: Position | undefined;
    for (const side of AMBUSH_SIDES) {
      const angle = target.state.facing + Math.PI + side;
      const spot = { x: target.state.x + Math.sin(angle) * behind, z: target.state.z + Math.cos(angle) * behind };
      let next: Position = ARENA.move(target.state, spot, PLAYER_RADIUS);
      if (this.wallsFor(caster).length) next = holdBehindWalls(target.state, next, this.wallsFor(caster), PLAYER_RADIUS);
      if (this.confine) next = this.confine(caster, next);
      if (!best || distance(next, target.state) > distance(best, target.state) + 0.1) best = next;
      // (Room enough there.)
      if (distance(best, target.state) >= behind * 0.8) break;
    }
    state.x = best!.x;
    state.z = best!.z;
    state.lock = "";
    this.leaveWalls(caster);
    if (distance(state, target.state) > 1e-6) state.facing = facingTowards(state, target.state);
    // Held right click imposes the mouse's orientation every tick: it follows (see turnTowardsEnemy).
    if (caster.input.steer) caster.input = { ...caster.input, yaw: state.facing };
    // There to strike.
    state.attacking = true;
    this.stickToEnemy(caster);
  }

  // Scattered into bats: each enemy on the way bleeds, once. Not a blow: neither dodged nor blocked.
  private updateSwarm(player: PlayerRuntime) {
    const swarm = player.swarm;
    if (!swarm) return;
    if (!player.has("batSwarm")) {
      player.swarm = null;
      // Whole again above an ice wall: down beside it.
      this.leaveWalls(player);
      return;
    }
    for (const enemy of this.players.values()) {
      if (!enemy.alive || !this.areEnemies(player, enemy) || swarm.bled.has(enemy.id)) continue;
      if (distance(player.state, enemy.state) > swarm.effect.radius || untouchable(player, enemy) || !this.sees(player.state, enemy.state)) continue;
      swarm.bled.add(enemy.id);
      enemy.lastEngagedAt = this.time;
      this.bleed(player, enemy, swarm.effect.bleed, swarm.abilityId);
    }
  }

  private applyEffect(
    caster: PlayerRuntime,
    ability: AbilityDef,
    target: PlayerRuntime,
    effect: AbilityEffect,
    avoidanceDone = false,
    // Parts du Soin de groupe, par joueur (voir splitHealShares).
    shares?: Map<string, number>,
    volley?: Volley,
  ) {
    // Nothing holds on an idol: only the blows count.
    if (isPlanted(target) && IDOL_IGNORES.has(effect.type) && (isIdol(target) || (effect.type !== "dot" && effect.type !== "bleed"))) return;
    const magic = isMagic(ability);
    switch (effect.type) {
      case "damage":
        this.dealDamage(caster, target, effect.amount, ability.id, { melee: !!ability.melee || !!ability.meleeStrike, avoidanceDone, volley });
        break;
      case "dot": {
        // Relancer la Brûlure (ou le Poison) la fait repartir de zéro.
        const ticks = Math.round(effect.duration / DOT_INTERVAL);
        const dot = addEffect(target, effect.effect ?? "burning", effect.duration, caster.id, { value: effect.amount / ticks });
        dot.ticks = { abilityId: ability.id, done: 0, total: ticks, kind: "damage" };
        if (effect.effect) this.emit({ kind: "debuff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: effect.effect });
        break;
      }
      case "bleed":
        this.bleed(caster, target, effect, ability.id);
        break;
      case "lifeCost":
        // Paid once, in applyAbility.
        break;
      case "ambush":
        this.comeOutBehind(caster, target, effect.behind);
        break;
      case "drinkBleeds": {
        const bleed = bleedOf(caster, target);
        if (!bleed) break;
        const count = bleed.value;
        removeEffect(target, bleed);
        this.dealDamage(caster, target, effect.amount * count, ability.id, { melee: true, avoidanceDone });
        if (caster.alive) this.restoreHp(caster, caster, effect.heal * count, ability.id);
        break;
      }
      case "batSwarm":
        // Out of what holds her; nothing else until she is whole again (the global cooldown lasts as long: what is
        // pressed at the end waits for it).
        for (const active of [...caster.effects]) if (MOBILITY_EFFECTS.includes(active.kind)) removeEffect(caster, active);
        addEffect(caster, "batSwarm", effect.duration, caster.id);
        caster.swarm = { bled: new Set(), dodged: new Set(), effect, abilityId: ability.id };
        caster.globalReadyAt = Math.max(caster.globalReadyAt, this.time + effect.duration);
        caster.swingTimer = Math.max(caster.swingTimer, effect.duration);
        this.sendSharedCooldowns(caster);
        break;
      case "silence":
        // Contrôle physique quand il vient d'une compétence physique (Coup de pied) : le Cri de ralliement n'en
        // protège pas. Ni immunité ensuite, ni cassé par les dégâts ; relancé, il repart de sa durée.
        if (magic && this.resistsMagic(caster, target, ability.id)) break;
        addEffect(target, "silenced", effect.duration, caster.id, { magic });
        // Le chant du Barde se tait : il ne peut pas le relancer tant que dure le silence (c'est une compétence magique).
        target.state.song = "";
        if (target.state.castAbility && !target.castProtected) this.interrupt(target, "silence");
        this.emit({ kind: "cc", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "silenced" });
        break;
      case "debuff":
        addEffect(target, effect.debuff, effect.duration, caster.id);
        this.emit({ kind: "debuff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: effect.debuff });
        break;
      case "oblivion":
        // Contrôle magique (le Cri de ralliement en protège et le retire). Il n'interrompt pas : une incantation en
        // cours qui se termine pendant l'effet est le sort oublié. Relancé, il repart de sa durée.
        if (magic && this.resistsMagic(caster, target, ability.id)) break;
        addEffect(target, "oblivion", effect.duration, caster.id, { magic });
        this.emit({ kind: "cc", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "oblivion" });
        break;
      case "ballad":
        // Tous les alliés vivants, quelle que soit leur distance : root et snares retirés, puis immunité.
        for (const ally of this.players.values()) {
          if (!ally.alive || this.areEnemies(caster, ally)) continue;
          for (const active of [...ally.effects]) {
            if (MOBILITY_EFFECTS.includes(active.kind)) removeEffect(ally, active);
          }
          addEffect(ally, "ballad", effect.duration, caster.id);
          this.emit({ kind: "buff", sourceId: caster.id, targetId: ally.id, abilityId: ability.id, detail: "ballad" });
        }
        break;
      case "nearSight":
        // Pas un contrôle magique : le Cri de ralliement ne l'empêche ni ne le retire.
        addEffect(target, "nearSight", effect.duration, caster.id);
        this.emit({ kind: "debuff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "nearSight" });
        break;
      case "punish":
        // Caught in the act.
        if (this.caughtActing(target)) this.gainGlint(caster);
        break;
      case "boomerang":
        this.throwUmbrella(caster, effect, ability.id);
        break;
      case "shelter": {
        // (A step before her, so that she does not hide it; closer if a wall is in the way.)
        const from = { x: caster.state.x, z: caster.state.z };
        const way = forwardOf(caster.state.facing);
        const ahead = umbrellaReach(from, caster.state.facing, effect.ahead, (at) => this.sees(from, at));
        this.keepShelters([...this.shelters, { id: ++this.shelterSeq, x: from.x + way.x * ahead, z: from.z + way.z * ahead, radius: effect.radius, team: caster.state.team, plantedAt: this.time, until: this.time + effect.duration }]);
        break;
      }
      case "placeMirror":
        this.standMirror(caster, effect);
        break;
      case "mirrorShot":
        // They shot as the bead left (see fireMirrors).
        break;
      case "swapMirror":
        this.swapMirror(caster);
        break;
      case "burstMirrors":
        this.burstMirrors(caster, effect, ability.id);
        break;
      case "contract":
        this.signContract(caster, target, effect.duration, ability.id);
        break;
      case "smoke":
        this.keepSmokes([...this.smokes, { id: ++this.smokeSeq, x: caster.state.x, z: caster.state.z, radius: effect.radius, team: caster.state.team, raisedAt: this.time, until: this.time + effect.duration }]);
        break;
      case "healGlints": {
        const glints = caster.getEffect("glint");
        if (!glints) break;
        removeEffect(caster, glints);
        this.restoreHp(caster, caster, effect.amount * glints.value, ability.id);
        break;
      }
      case "parasol": {
        // Straight at the enemy she targets, if any: they shelter less than what counts as facing (see turnTowardsEnemy).
        const enemy = caster.targetId ? this.players.get(caster.targetId) : undefined;
        if (enemy?.alive && this.areEnemies(caster, enemy) && distance(caster.state, enemy.state) > 1e-6) {
          caster.state.facing = facingTowards(caster.state, enemy.state);
          if (caster.input.steer) caster.input = { ...caster.input, yaw: caster.state.facing };
        }
        // A technique still waiting would close them at once.
        caster.state.queuedAbility = "";
        addEffect(caster, "parasol", effect.duration, caster.id);
        this.emit({ kind: "buff", sourceId: caster.id, targetId: caster.id, abilityId: ability.id, detail: "parasol" });
        break;
      }
      case "spendGlints": {
        const glints = caster.getEffect("glint");
        if (!glints) break;
        const count = glints.value;
        removeEffect(caster, glints);
        this.dealDamage(caster, target, effect.amount * count, ability.id, { melee: true, avoidanceDone });
        if (count >= GLINTS_MAX && target.alive) this.applyEffect(caster, ability, target, { type: "blind", duration: effect.blind });
        break;
      }
      case "landingSnare": {
        const slow = () => {
          if (!caster.alive) return;
          for (const enemy of this.players.values()) {
            if (!enemy.alive || !this.areEnemies(caster, enemy) || untouchable(caster, enemy)) continue;
            if (distance(caster.state, enemy.state) > effect.radius || !this.sees(caster.state, enemy.state)) continue;
            enemy.lastEngagedAt = this.time;
            this.applySnare(caster, enemy, effect.slow, effect.duration, ability.id);
          }
        };
        if (caster.forced?.kind === "leap") caster.forced.onEnd = slow;
        else slow();
        break;
      }
      case "heal":
        this.heal(caster, target, effect.amount, ability.id);
        break;
      case "splitHeal":
        // Part du soin réparti entre toutes les cibles ; le buff de puissance y est déjà compté.
        this.restoreHp(caster, target, shares?.get(target.id) ?? 0, ability.id);
        break;
      case "hot": {
        // Relancé par le même lanceur, il repart de zéro ; ceux de lanceurs différents se cumulent.
        const ticks = Math.round(effect.duration / HOT_INTERVAL);
        const renew = addEffect(target, "renew", effect.duration, caster.id, { value: effect.amount / ticks, perSource: true });
        renew.ticks = { abilityId: ability.id, done: 0, total: ticks, kind: "heal" };
        this.emit({ kind: "buff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "renew" });
        break;
      }
      case "cc":
        this.applyControl(caster, target, effect.cc, effect.duration, ability.id, { magic });
        // A bot mezzing its own target cuts its attack: the next weapon hit or bolt would wake it up at once (a player's holds
        // itself back, see attackHeld). Not a mez sent back by Spell Reflect: the Guardian did not cast it.
        if (caster.state.isBot && (effect.cc === "mez" || effect.cc === "toad") && caster.classDef.abilities.includes(ability.id) && caster.targetId === target.id && target.has(effect.cc)) {
          caster.state.attacking = false;
        }
        break;
      case "snare":
        if (magic && this.resistsMagic(caster, target, ability.id)) break;
        this.applySnare(caster, target, effect.slow, effect.duration, ability.id, magic);
        break;
      case "charge":
        this.startCharge(caster, target, effect.damage, effect.stun);
        break;
      case "taunt":
        this.applyTaunt(caster, target, effect.duration, ability.id);
        break;
      case "rallyCry":
        // Retire les contrôles magiques déjà en place, puis protège des suivants.
        for (const active of [...target.effects]) {
          if (active.magic && MAGIC_CONTROLS.includes(active.kind)) removeEffect(target, active);
        }
        addEffect(target, "magicImmune", effect.duration, caster.id);
        break;
      case "rampart":
        addEffect(caster, "rampart", effect.duration, caster.id);
        caster.state.attacking = false;
        caster.state.queuedAbility = "";
        caster.state.lock = "";
        break;
      case "cleanse": {
        // Le Réveil retire le mez, pas le stun.
        const control = target.getEffect("mez");
        if (control) removeEffect(target, control);
        this.emit({ kind: "cleanse", sourceId: caster.id, targetId: target.id, abilityId: ability.id });
        break;
      }
      case "resurrect":
        if (target.alive) break;
        target.state.hp = Math.round(target.state.maxHp * effect.hpRatio);
        // Les points de vie rendus par la résurrection comptent dans les soins du récap.
        caster.stats.healing += target.state.hp;
        target.stats.healingReceived += target.state.hp;
        this.emit({ kind: "resurrect", sourceId: caster.id, targetId: target.id, abilityId: ability.id });
        break;
      case "buff":
        addEffect(target, effect.buff, Infinity, caster.id);
        this.emit({ kind: "buff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: effect.buff });
        break;
      case "status":
        addEffect(target, effect.status, effect.duration, caster.id);
        break;
      case "iceWall":
        this.raiseWall(caster, effect);
        break;
      case "rift":
        this.openRift(caster, effect);
        break;
      case "pillar":
        this.raisePillar(caster, effect);
        break;
      case "tunnel":
        this.comeOut(caster, effect);
        break;
      case "dynamite":
        this.layDynamite(caster, effect);
        break;
      case "net":
        this.castNet(caster, effect);
        break;
      case "golem":
        caster.lastLaidAt = this.time;
        this.out.golem?.(caster, target);
        break;
      case "ballista": {
        const { at } = this.spotAimed(caster, effect.reach);
        this.out.ballista?.(caster, ARENA.move(caster.state, pushOutOfWalls(at, this.wallLines, PLAYER_RADIUS), PLAYER_RADIUS), effect);
        break;
      }
      case "fellPillar":
        this.fellAtHand(caster);
        break;
      case "minecart":
        this.rideCart(caster, effect, ability.id);
        break;
      case "pillarRelay":
        // See applyAbility.
        break;
      case "interrupt":
        if (target.state.castAbility && !target.castProtected) this.interrupt(target, "cc");
        break;
      case "wither": {
        const running = target.getEffect("withered");
        if (running) removeEffect(target, running);
        addEffect(target, "withered", effect.duration, caster.id, { magic });
        this.emit({ kind: "debuff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "withered" });
        break;
      }
      case "specter":
        if (!target.alive) this.out.specter?.(caster, target, effect);
        break;
      case "link":
        for (const p of this.players.values()) {
          const running = p.effects.find((e) => e.kind === "baleLink" && e.sourceId === caster.id);
          if (running) removeEffect(p, running);
        }
        addEffect(target, "baleLink", effect.duration, caster.id, { magic, perSource: true });
        this.emit({ kind: "debuff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "baleLink" });
        break;
      case "vanish":
        // A bot's next shot would show it at once (a player's holds itself back, see attackHeld).
        if (caster.state.isBot) caster.state.attacking = false;
        addEffect(caster, "vanished", effect.duration, caster.id);
        break;
      case "unsnare":
        for (const active of [...caster.effects]) if (active.kind === "snare") removeEffect(caster, active);
        break;
      case "backLeap": {
        const way = forwardOf(caster.state.facing);
        this.startForced(caster, {
          kind: "leap",
          height: effect.height,
          direction: { x: -way.x, z: -way.z },
          duration: effect.airTime,
          progress: (elapsed) => effect.distance * Math.min(1, elapsed / effect.airTime),
          sourceId: caster.id,
          abilityId: ability.id,
          wallStun: 0,
        });
        break;
      }
      case "ricochet":
        this.bounce(caster, target, effect, new Set([target.id]), ability.id);
        break;
      case "tornado":
        this.raiseTornado(caster, effect);
        break;
      case "holdUp":
        addEffect(target, "heldUp", effect.duration, caster.id);
        this.emit({ kind: "debuff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "heldUp" });
        break;
      case "trap":
        this.layTrap(caster, effect);
        break;
      case "raven": {
        const ticks = Math.round(effect.duration / DOT_INTERVAL);
        const raven = addEffect(target, "raven", effect.duration, caster.id, { value: effect.amount / ticks, perSource: true });
        raven.ticks = { abilityId: ability.id, done: 0, total: ticks, kind: "damage" };
        if (!this.ravenSteals(target, raven)) this.emit({ kind: "debuff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "raven" });
        break;
      }
      case "fear":
        this.frighten(caster, target, effect.duration, ability.id, magic);
        break;
      case "idol":
        this.out.idol?.(caster, effect, ability.id);
        break;
      case "mirror":
        caster.lastImageAt = this.time;
        this.out.mirror?.(caster, effect);
        break;
      case "summon":
        this.out.summon?.(caster, target, effect);
        break;
      case "guardZone":
        addEffect(caster, "guardZone", effect.duration, caster.id);
        this.emit({ kind: "buff", sourceId: caster.id, targetId: caster.id, abilityId: ability.id, detail: "guardZone" });
        break;
      case "knockback": {
        const wallStun = effect.wallStun;
        this.startForced(target, {
          kind: "knockback",
          height: effect.height,
          direction: this.directionBetween(caster, target, 1),
          duration: effect.airTime,
          progress: (elapsed) => knockbackArc(effect, elapsed).travelled,
          sourceId: caster.id,
          abilityId: ability.id,
          wallStun,
        });
        break;
      }
      case "pull": {
        // The haul starts when the hook bites, after its flight: up to stop meters from the caster, along the line
        // between them at that moment. A target scattered into bats meanwhile is left alone.
        this.pending.push({
          at: this.time + effect.flight,
          casterId: caster.id,
          targetId: target.id,
          run: (puller, caught) => {
            const length = Math.max(0, distance(puller.state, caught.state) - effect.stop);
            if (untouchable(puller, caught) || isPlanted(caught)) return;
            // (Already against the caster: nothing to haul, but its cast stops all the same.)
            if (length <= 0) {
              if (caught.state.castAbility) this.interrupt(caught, "cc");
              return;
            }
            this.startForced(caught, {
              kind: "pull",
              height: 0,
              direction: this.directionBetween(caught, puller, -1),
              duration: effect.duration,
              progress: (elapsed) => pullProgress(effect, elapsed) * length,
              sourceId: puller.id,
              abilityId: ability.id,
              wallStun: 0,
            });
          },
        });
        break;
      }
      case "leap": {
        // The caster jumps towards the ally and lands next to it, facing it.
        const gap = distance(caster.state, target.state);
        if (gap > 1e-6) {
          caster.state.facing = facingTowards(caster.state, target.state);
          // Held right click imposes the mouse's orientation every tick: it follows (see turnTowardsEnemy).
          if (caster.input.steer) caster.input = { ...caster.input, yaw: caster.state.facing };
        }
        this.startForced(caster, {
          kind: "leap",
          height: effect.height,
          direction: this.directionBetween(caster, target, 1),
          duration: effect.airTime,
          progress: (elapsed) => leapArc(effect, gap, elapsed).travelled,
          sourceId: caster.id,
          abilityId: ability.id,
          wallStun: 0,
        });
        break;
      }
      case "guardCone": {
        // The protection starts when the Guardian lands (at once without a leap).
        const protect = () => {
          if (!caster.alive) return;
          addEffect(caster, "guardCone", effect.duration, caster.id);
          this.emit({ kind: "buff", sourceId: caster.id, targetId: caster.id, abilityId: ability.id, detail: "guardCone" });
        };
        if (caster.forced?.kind === "leap") caster.forced.onEnd = protect;
        else protect();
        break;
      }
      case "strikes":
        this.dealDamage(caster, target, effect.amount, ability.id);
        // The next ones fall one after the other, as long as both are alive and the target can be hit.
        for (let i = 1; i < effect.count; i++) {
          this.pending.push({
            at: this.time + i * effect.interval,
            casterId: caster.id,
            targetId: target.id,
            run: (striker, struck) => {
              if (!untouchable(striker, struck) && !this.parried(striker, struck, ability.id, effect.amount)) this.dealDamage(striker, struck, effect.amount, ability.id);
            },
          });
        }
        break;
      case "quicken":
        // Given to the caster once, in applyAbility.
        break;
      case "absorb": {
        // value: what the shield can still absorb.
        const shield = effect.shield ?? "divineShield";
        // Two shields do not add up: the bigger one stays (decided on 2026-12-29).
        const other = target.effects.find((e) => (e.kind === "divineShield" || e.kind === "bubble") && e.kind !== shield);
        if (other && other.value > effect.amount) break;
        if (other) removeEffect(target, other);
        addEffect(target, shield, effect.duration, caster.id, { value: effect.amount });
        this.emit({ kind: "buff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: shield });
        break;
      }
      case "blind":
      case "pacify": {
        const kind = effect.type === "blind" ? "blinded" : "pacified";
        // Magic controls: Rally Cry protects from them.
        if (this.resistsMagic(caster, target, ability.id)) break;
        if (kind === "pacified" && target.has("immunePacified")) {
          this.emit({ kind: "immune", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: kind });
          break;
        }
        const held = kind === "pacified" ? this.wornDuration(target, kind, effect.duration, target.getEffect(kind)?.remaining, caster.id) : effect.duration;
        addEffect(target, kind, held, caster.id, { magic: true });
        caster.stats.controls++;
        if (kind === "pacified") {
          // Whatever was under way stops: cast, charge, song.
          if (target.state.castAbility) this.interrupt(target, "cc");
          if (target.charge) this.stopCharge(target);
          target.state.song = "";
          target.state.queuedAbility = "";
          target.queuedAfterGlobal = "";
        }
        this.emit({ kind: "cc", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: kind });
        break;
      }
      case "rescue": {
        // The ally flies to the caster in an arc and lands stop meters from it.
        const length = Math.max(0, distance(caster.state, target.state) - effect.stop);
        if (length <= 0) break;
        this.startForced(target, {
          kind: "rescue",
          height: effect.height,
          direction: this.directionBetween(target, caster, -1),
          duration: effect.airTime,
          progress: (elapsed) => length * Math.min(1, Math.max(0, elapsed / effect.airTime)),
          sourceId: caster.id,
          abilityId: ability.id,
          wallStun: 0,
        });
        break;
      }
      case "haloHeal": {
        // Around where the caster stands now (before a blink moves it), itself included. The halo stays there: it
        // heals whoever stands in it now, then at each interval until it fades, even if its caster died meanwhile.
        const center = { x: caster.state.x, z: caster.state.z };
        const pulse = (priest: PlayerRuntime) => {
          for (const ally of [...this.players.values()]) {
            if (!ally.alive || this.areEnemies(priest, ally) || distance(center, ally.state) > effect.radius) continue;
            this.heal(priest, ally, effect.amount, ability.id);
          }
        };
        pulse(caster);
        const pulses = Math.max(1, Math.round(effect.duration / effect.interval));
        for (let i = 1; i < pulses; i++) this.pending.push({ at: this.time + i * effect.interval, casterId: caster.id, targetId: null, run: pulse });
        break;
      }
      case "blink": {
        // The way its keys ask to go, else the way it moved this tick (stick), else the way it faces; obstacles on
        // the way hold it back.
        const from = this.tickStart.get(caster.id);
        const asked = movesBody(caster.input) ? moveDirection(caster.input, caster.state.facing) : { x: from ? caster.state.x - from.x : 0, z: from ? caster.state.z - from.z : 0 };
        const length = Math.hypot(asked.x, asked.z);
        const way = length > 1e-4 ? { x: asked.x / length, z: asked.z / length } : { x: Math.sin(caster.state.facing), z: Math.cos(caster.state.facing) };
        let next = ARENA.move(caster.state, { x: caster.state.x + way.x * effect.distance, z: caster.state.z + way.z * effect.distance }, PLAYER_RADIUS);
        if (this.confine) next = this.confine(caster, next);
        caster.state.x = next.x;
        caster.state.z = next.z;
        caster.state.lock = "";
        // A teleport goes through an ice wall, but does not end inside it.
        this.leaveWalls(caster);
        break;
      }
      case "disarm": {
        if (target.has("immuneDisarm")) {
          this.emit({ kind: "immune", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "disarmed" });
          break;
        }
        // value: how far the weapons fly, for the clients that draw them.
        addEffect(target, "disarmed", this.wornDuration(target, "disarm", effect.duration, target.getEffect("disarmed")?.remaining, caster.id), caster.id, { value: effect.distance });
        // Where the weapons can lie: an obstacle on their way stops them.
        const drop = ARENA.move(target.state, disarmDrop(caster.state, target.state, effect), PLAYER_RADIUS);
        target.droppedWeapons = { x: drop.x, z: drop.z, pickupRadius: effect.pickupRadius };
        target.state.weaponsX = drop.x;
        target.state.weaponsZ = drop.z;
        target.state.queuedAbility = "";
        this.emit({ kind: "cc", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "disarmed" });
        break;
      }
      case "intercept":
        addEffect(target, "intercept", effect.duration, caster.id);
        break;
      case "toggleSong":
        // Un seul chant à la fois : en lancer un autre remplace le premier.
        caster.state.song = caster.state.song === ability.id ? "" : ability.id;
        break;
    }
  }

  // --- Dégâts, soins, contrôles ---

  // avoidanceDone : pour une attaque spéciale de mêlée, l'évitement a déjà été tranché avant ses effets.
  // dot : tic d'un dégât sur la durée, qui n'est pas intercepté et n'interrompt pas l'incantation.
  private dealDamage(
    source: PlayerRuntime,
    target: PlayerRuntime,
    amount: number,
    abilityId: string,
    // melee : coup de mêlée (critique, évitement, Brise armure) ; avoidanceDone : évitement et interception déjà
    // tranchés (attaque spéciale, Charge) ; dot : tic d'un effet sur la durée.
    // linked: what the Bale Link passes on, as it is: neither increased nor passed on again.
    // double: what the gloves did, told with the damage.
    { melee = false, avoidanceDone = false, dot = false, linked = false, double = false, volley }: { melee?: boolean; avoidanceDone?: boolean; dot?: boolean; linked?: boolean; double?: boolean; volley?: Volley } = {},
  ) {
    if (!target.alive) return;
    // Lame en nuée : ni coup, ni trait, ni tic ne porte.
    if (untouchable(source, target)) return;
    if (isIdol(target)) return dot ? undefined : this.hitIdol(source, target, abilityId, melee, avoidanceDone);
    // Touché (coup, tic, même évité) : le Chant de vitesse attend le calme.
    target.lastEngagedAt = this.time;

    // Interception : le Gardien prend le coup s'il est assez proche (une attaque spéciale l'a déjà tranchée).
    if (!dot && !avoidanceDone) target = this.redirectToInterceptor(source, target, abilityId);
    // Le Gardien qui intercepte peut être, lui, hors d'atteinte.
    if (untouchable(source, target)) return;

    const plain = amount;
    if (!linked) amount = this.increasedDamage(source, target, amount, melee);
    let crit = false;
    if (melee) {
      target.lastMeleeHitAt = this.time;
      target.lastMeleeAttackerId = source.id;
      if (!avoidanceDone && this.avoidMelee(source, target, abilityId, plain)) return;
      crit = source.has("rage") || this.random() < CRIT_CHANCE;
      if (crit) amount *= CRIT_MULTIPLIER;
    } else if (source.has("arcanePower") && !linked) {
      // Puissance arcanique : tous les sorts de dégâts sont critiques, tics de la Brûlure compris.
      crit = true;
      amount *= CRIT_MULTIPLIER;
    }
    amount = Math.round(amount);

    // Bound by her Bale Link, an enemy takes its share of what strikes the Necromancer.
    const bound = linked || !BALE_LINK ? undefined : this.boundTo(target);
    if (bound && amount > 1) {
      const passed = Math.round(amount * BALE_LINK!.given);
      amount -= passed;
      this.dealDamage(target, bound, passed, "baleLink", { dot: true, linked: true });
    }

    // Divine Shield, Bubble: it takes the damage first, until it is used up. A hit it takes whole does nothing else.
    const shield = target.getEffect("divineShield") ?? target.getEffect("bubble");
    if (shield && amount > 0) {
      const absorbed = Math.min(amount, shield.value);
      amount -= absorbed;
      shield.value -= absorbed;
      shield.view.value = shield.value;
      const broken = shield.value <= 0;
      if (broken) removeEffect(target, shield);
      // detail: the shield holds ("shield", "bubble") or has just been used up ("shieldBroken", "bubbleBroken").
      const name = shield.kind === "bubble" ? "bubble" : "shield";
      this.emit({ kind: "absorbed", sourceId: source.id, targetId: target.id, abilityId, amount: absorbed, detail: broken ? `${name}Broken` : name, ...(double && amount <= 0 && { double }), ...(dot && { dot: true }) });
      if (amount <= 0) return;
    }

    const state = target.state;
    const hpBefore = state.hp;
    state.hp = Math.max(0, state.hp - amount);
    const killed = state.hp === 0;
    // What the one she bound loses costs her too.
    const binders = linked || !BALE_LINK ? [] : target.effects.filter((e) => e.kind === "baleLink").map((e) => e.sourceId);
    // Summoned units do not count in the statistics (damage, eliminations), but what they do counts for their summoner.
    const credited = (source.owner && this.players.get(source.owner)) || source;
    const enemy = source.state.team !== state.team && !target.owner;
    if (enemy) credited.stats.damage += hpBefore - state.hp;
    target.stats.damageTaken += hpBefore - state.hp;
    if (killed && enemy) credited.stats.kills++;
    if (enemy) this.addToContracts(source, target, hpBefore - state.hp, abilityId);
    this.emit({ kind: "damage", sourceId: source.id, targetId: target.id, abilityId, amount, crit, killed, ...(double && { double }), ...(dot && { dot: true }), ...(melee && { melee }) });

    for (const id of binders) {
      const binder = this.players.get(id);
      const share = Math.round((hpBefore - state.hp) * BALE_LINK!.taken);
      if (binder?.alive && share > 0) this.dealDamage(target, binder, share, "baleLink", { dot: true, linked: true });
    }

    // Blood Moon: half of what she really takes comes back to her.
    if (source !== target && source.alive && source.has("bloodMoon") && source.state.hp < source.state.maxHp && hpBefore > state.hp) {
      this.restoreHp(source, source, (hpBefore - state.hp) * BLOOD_MOON_LEECH, "bloodMoon");
    }

    if (killed) {
      this.handleDeath(target);
      // A summoned unit dies without an announcement.
      if (target.owner) return;
      const kill: KillEvent = {
        victimName: state.name,
        victimTeam: state.team,
        victimClass: state.classId,
        killerName: credited.state.name,
        killerClass: credited.state.classId,
        killerTeam: source.state.team,
        abilityId,
      };
      this.announceKill(kill, target, enemy ? credited : null);
      return;
    }
    // A hit sets the cast back (except under Concentration, or from a dot), and breaks mez, root and toad.
    if (state.castAbility && !digs(state.castAbility) && !target.castProtected && !dot && !volley?.pushed) {
      this.pushBack(target);
      if (volley) volley.pushed = true;
    }
    for (const kind of ["mez", "root", "toad"] as const) {
      const control = target.getEffect(kind);
      if (control) removeEffect(target, control);
    }
  }

  // Damage of a hit once the bonuses of its source and the weaknesses of its target are counted.
  private increasedDamage(source: PlayerRuntime, target: PlayerRuntime, amount: number, melee: boolean): number {
    // Buff de puissance : plus de dégâts, en mêlée comme avec les sorts (tics compris).
    amount *= powerFactor(source);
    // The jewels of the shop; what someone summoned strikes with theirs.
    if (((source.owner && this.players.get(source.owner)) || source).jewel === "talisman") amount *= 1 + SHOP.talisman;
    if (target.jewel === "armor") amount *= 1 - SHOP.armor;
    // Brise armure : la cible subit plus de dégâts de mêlée (attaques automatiques et techniques).
    if (melee && target.has("armorBroken")) amount *= 1 + ARMOR_BREAK_BONUS;

    // Provoqué : la cible d'un Gardien inflige moins de dégâts à tout autre que lui.
    const taunt = source.getEffect("taunted");
    if (taunt && taunt.sourceId !== target.id) amount *= TAUNT_DAMAGE_FACTOR;
    return amount;
  }

  // Esquive, bouclier puis garde. Retourne vrai si le coup est évité.
  // Un personnage neutralisé (mez, stun) n'esquive pas et ne bloque pas ; la Garde d'un autre
  // Gardien le protège toujours.
  // amount: its damage before any bonus, for what sends it back.
  private avoidMelee(source: PlayerRuntime, target: PlayerRuntime, abilityId: string, amount: number): Avoidance {
    const base = { sourceId: source.id, targetId: target.id, abilityId };
    // Blinded: the weapon hit misses, effects included.
    if (source.has("blinded")) {
      this.emit({ kind: "missed", ...base });
      return "missed";
    }
    // Nobody guards an idol, nor an image.
    if (isPlanted(target)) return null;
    // Rempart : aucune attaque de mêlée ne porte, effets compris.
    if (target.has("meleeImmune")) {
      this.emit({ kind: "immune", ...base, detail: "melee" });
      return "immune";
    }
    if (this.parried(source, target, abilityId, amount)) return "parried";
    const free = !target.incapacitated;
    if (free && target.has("evasion") && this.random() < EVASION_CHANCE) {
      this.emit({ kind: "evaded", ...base });
      return "evaded";
    }
    if (free && target.classDef.passives.includes("shieldBlock") && this.random() < SHIELD_BLOCK_CHANCE) {
      this.noteBlock(target);
      this.emit({ kind: "blocked", ...base, detail: target.id });
      return "blocked";
    }
    // Protective Leap: a Guardian blocks every melee hit on the allies standing in the cone in front of it.
    for (const protector of this.players.values()) {
      if (protector === target || !protector.has("guardCone") || !protector.alive || protector.incapacitated || this.areEnemies(protector, target)) continue;
      if (!inGuardCone(protector.state, GUARD_CONE, target.state)) continue;
      this.noteBlock(protector);
      this.emit({ kind: "blocked", ...base, detail: protector.id });
      return "blocked";
    }
    // Guard: a Guardian blocks every melee hit on the allies within its zone, moving or not (not on itself: its shield
    // has its own chance above).
    for (const guardian of this.players.values()) {
      if (guardian === target || !guardian.has("guardZone") || !guardian.alive || guardian.incapacitated || this.areEnemies(guardian, target)) continue;
      if (distance(guardian.state, target.state) > GUARD_ZONE.radius) continue;
      // Unlike the Protective Leap's cone, a Guard block does not open the Riposte (5 s of sure blocks would keep it
      // open the whole time).
      this.emit({ kind: "blocked", ...base, detail: guardian.id });
      return "blocked";
    }
    return null;
  }

  // Soin augmenté par le buff de puissance du lanceur.
  private heal(source: PlayerRuntime, target: PlayerRuntime, amount: number, abilityId: string) {
    this.restoreHp(source, target, amount * powerFactor(source), abilityId);
  }

  // Soin sans bonus, plafonné aux points de vie manquants. L'événement part même à 0 : pour le Soin de groupe, il
  // dit qui la zone a touché.
  // Gangrène : la cible reçoit moins de soins (toutes les sources, parts du Soin de groupe et tics compris).
  private restoreHp(source: PlayerRuntime, target: PlayerRuntime, amount: number, abilityId: string) {
    // (Its life is a number of hits: nobody mends it.)
    if (isPlanted(target)) return;
    amount *= healingTaken(target);
    const healed = Math.min(Math.round(amount), target.state.maxHp - target.state.hp);
    target.state.hp += healed;
    source.stats.healing += healed;
    target.stats.healingReceived += healed;
    this.emit({ kind: "heal", sourceId: source.id, targetId: target.id, abilityId, amount: healed });
  }

  // How long a control holds, after those of its kind the target has just had; counts it, and makes the target immune
  // after the last step. A shorter one never cuts short the one in place (remaining), but its grip is fresh: a root that
  // was fading stops again.
  private wornDuration(target: PlayerRuntime, control: RepeatedControl, duration: number, remaining = 0, sourceId: string): number {
    const past = target.controls[control];
    const count = past && this.time < past.until ? past.count : 0;
    const held = Math.max(duration / 2 ** count, remaining);
    const quiet = held + CONTROL_RESPITE;
    if (count + 1 < CONTROL_STEPS) target.controls[control] = { count: count + 1, until: this.time + quiet };
    else {
      delete target.controls[control];
      addEffect(target, IMMUNITY_EFFECTS[control], quiet, sourceId);
    }
    return held;
  }

  // magic: a control that comes from a spell (Rally Cry protects from it). Each one of a kind holds half as long as the
  // one before, then the target is immune for a while (see CONTROL_STEPS).
  private applyControl(
    source: PlayerRuntime,
    target: PlayerRuntime,
    cc: CrowdControl,
    duration: number,
    abilityId: string,
    // sentBack: its own spell, returned to it (the client shows the creature of its camp).
    options: { magic?: boolean; sentBack?: boolean } = {},
  ) {
    if (isPlanted(target)) return;
    if (options.magic && this.resistsMagic(source, target, abilityId)) return;
    if (cc === "root" && this.resistsMobility(source, target, abilityId)) return;
    const immunity = IMMUNITY_EFFECTS[repeated(cc)];
    if (target.has(immunity)) {
      this.emit({ kind: "immune", sourceId: source.id, targetId: target.id, abilityId, detail: cc });
      return;
    }
    addEffect(target, cc, this.wornDuration(target, repeated(cc), duration, target.getEffect(cc)?.remaining, source.id), source.id, { magic: options.magic, value: options.sentBack ? 1 : 0 });
    // (Not the crash of his own minecart, nor a teammate on a banana peel.)
    if (this.areEnemies(source, target)) source.stats.controls++;
    // The bolts of the players' auto attack already on their way would free it: lost (see attackHeld for the next ones).
    if (cc !== "stun") this.pending = this.pending.filter((p) => !(p.shot && p.way?.abilityId === "auto" && p.targetId === target.id && this.players.get(p.casterId)?.state.isBot === false));
    // Un Gardien mez ou stun perd son Rempart.
    const rampart = cc !== "root" ? target.getEffect("rampart") : undefined;
    if (rampart) removeEffect(target, rampart);
    if (target.charge) this.stopCharge(target);
    if (cc === "toad") {
      // What it was about to do is forgotten; the umbrellas fall from a toad's hands.
      target.state.queuedAbility = "";
      target.queuedAfterGlobal = "";
      const parasol = target.getEffect("parasol");
      if (parasol) removeEffect(target, parasol);
    }
    // Mez et stun interrompent toujours ; un root aussi (décidé le 2026-11-21), sauf sous Concentration.
    if (target.state.castAbility && (cc !== "root" || !target.castProtected)) this.interrupt(target, "cc");
    this.emit({ kind: "cc", sourceId: source.id, targetId: target.id, abilityId, detail: cc });
  }

  // 3v3 format, new round: everyone, dead or alive, starts again at this position as at the first second of the match
  // (life, resource, cooldowns, effects, whatever was going on).
  resetForRound(id: string, pos: Position, facing: number) {
    const player = this.players.get(id);
    if (!player) return;
    this.handleDeath(player);
    this.pending = this.pending.filter((entry) => entry.casterId !== id && entry.targetId !== id);
    this.thrown = this.thrown.filter((umbrella) => umbrella.casterId !== id);
    const state = player.state;
    initVitals(state, player.classDef);
    state.x = pos.x;
    state.z = pos.z;
    state.facing = facing;
    state.comboAbility = "";
    state.comboTarget = "";
    // The target is kept: the client still shows it and only sends it when it changes.
    player.swingTimer = 0;
    player.gloveHits = 0;
    player.cooldowns.clear();
    player.globalReadyAt = 0;
    player.queuedAfterGlobal = "";
    player.lastEngagedAt = -Infinity;
    player.lastMeleeHitAt = -Infinity;
    player.lastMeleeAttackerId = null;
    this.closeBlock(player);
    this.felled.delete(id);
    this.tickStart.set(id, { x: pos.x, z: pos.z });
  }

  // Dégâts du resserrement (hors de la zone de jeu) : ni tueur, ni évitement ; une mort est annoncée comme les autres.
  zoneDamage(id: string, amount: number) {
    const player = this.players.get(id);
    if (!player?.alive || amount <= 0) return;
    const state = player.state;
    const hpBefore = state.hp;
    state.hp = Math.max(0, state.hp - Math.round(amount));
    player.stats.damageTaken += hpBefore - state.hp;
    this.emit({ kind: "damage", sourceId: id, targetId: id, abilityId: ZONE_DAMAGE_ID, amount: Math.round(amount), crit: false, killed: state.hp === 0, dot: true });
    // (Any damage frees a toad: it could not walk back inside.)
    const toad = player.getEffect("toad");
    if (toad) removeEffect(player, toad);
    if (state.hp > 0) return;
    this.handleDeath(player);
    if (player.owner) return;
    const kill: KillEvent = { victimName: state.name, victimTeam: state.team, victimClass: state.classId, killerName: "", killerTeam: -1, abilityId: ZONE_DAMAGE_ID };
    this.announceKill(kill, player, null);
  }

  // When each fighter struck others down, in the round (seconds of the fight), and whether anyone fell in the match yet.
  private felled = new Map<string, number[]>();
  private bloodDrawn = false;

  // killer: null when nobody of the other team did it (the shrinking zone).
  private announceKill(kill: KillEvent, victim: PlayerRuntime, killer: PlayerRuntime | null) {
    const feat = this.featOf(victim, killer);
    this.out.broadcast("kill", feat ? { ...kill, feat } : kill);
  }

  private featOf(victim: PlayerRuntime, killer: PlayerRuntime | null): KillEvent["feat"] {
    const first = !this.bloodDrawn;
    this.bloodDrawn = true;
    const times = killer ? [...(this.felled.get(killer.id) ?? []), this.now] : [];
    if (killer) this.felled.set(killer.id, times);
    const of = (kind: KillFeat, hero: PlayerRuntime) => ({ kind, classId: hero.state.classId, team: hero.state.team });
    const standing = [...this.players.values()].filter((p) => p.alive && !p.owner);
    const teamDown = !standing.some((p) => p.state.team === victim.state.team);
    if (teamDown && standing.length === 1) return of("lastStanding", standing[0]);
    // (Nobody left: a draw, which nobody won.)
    if (!killer || !standing.length) return undefined;
    if (teamDown && times.length > 1) return of("wipe", killer);
    if (times.length > 1 && this.now - times[times.length - 2] <= DOUBLE_KILL_SECONDS) return of("double", killer);
    return first ? of("firstBlood", killer) : undefined;
  }

  private handleDeath(player: PlayerRuntime) {
    const state = player.state;
    player.flight = null;
    this.dropWorks(player);
    const owner = isGolem(player) ? this.players.get(player.owner ?? "") : undefined;
    if (owner) this.endLasting(owner, "golem");
    state.attacking = false;
    state.song = "";
    state.lock = "";
    player.input = NO_INPUT;
    state.queuedAbility = "";
    this.clearCombo(player);
    this.stopCharge(player);
    this.endForced(player);
    player.swarm = null;
    player.droppedWeapons = null;
    this.endCast(player);
    player.controls = {};
    for (const effect of [...player.effects]) removeEffect(player, effect);
    this.removeLinkedEffects(player);
  }

  // Retire les buffs, gardes et interceptions qu'un joueur avait posés sur les autres.
  private removeLinkedEffects(source: PlayerRuntime) {
    for (const p of this.players.values()) {
      for (const effect of [...p.effects]) {
        if (effect.sourceId === source.id && LINKED_EFFECTS.includes(effect.kind)) removeEffect(p, effect);
      }
    }
  }

  // --- Effets ---

  private updateEffectTimers(player: PlayerRuntime, dt: number) {
    for (const effect of [...player.effects]) {
      if (!Number.isFinite(effect.remaining)) continue;
      const second = Math.floor(effect.duration - effect.remaining + 1e-6);
      effect.remaining -= dt;
      if (effect.kind === "raven" && this.ravenSteals(player, effect)) continue;
      if (effect.kind === "withered") this.wither(player, effect);
      if (effect.kind === "baleLink" && !this.linkHolds(player, effect)) {
        removeEffect(player, effect);
        continue;
      }
      if (effect.ticks) this.updateTicks(player, effect);
      // (Freed, or killed, by a bleed at this very tick: nothing grows back.)
      if (!player.effects.includes(effect)) continue;
      if (effect.kind === "toad" && Math.floor(effect.duration - effect.remaining + 1e-6) > second) this.regrow(player);
      if (effect.remaining <= 0 || (effect.ticks && effect.ticks.done >= effect.ticks.total)) {
        if (effect.kind === "contract") this.payContract(player, effect);
        else removeEffect(player, effect);
      }
      else effect.view.remaining = effect.remaining;
    }
    this.shortenRespites(player);
  }

  // A control over before its time (a root broken by damage): what counts from its end counts from now.
  private shortenRespites(player: PlayerRuntime) {
    for (const cc of ["mez", "stun", "root", "entranced", "pacified", "feared"] as const) {
      if (player.has(cc) || (cc === "mez" && player.has("toad"))) continue;
      const past = player.controls[cc];
      if (past) past.until = Math.min(past.until, this.time + CONTROL_RESPITE);
      const immunity = player.getEffect(IMMUNITY_EFFECTS[cc]);
      if (immunity && immunity.remaining > CONTROL_RESPITE) {
        immunity.remaining = CONTROL_RESPITE;
        immunity.view.remaining = CONTROL_RESPITE;
      }
    }
  }

  // Dégâts ou soin sur la durée : un tic par intervalle écoulé, le dernier à la fin de l'effet.
  private updateTicks(player: PlayerRuntime, effect: ActiveEffect) {
    const ticks = effect.ticks!;
    const source = this.players.get(effect.sourceId);
    if (!source) return removeEffect(player, effect);
    const elapsed = effect.duration - effect.remaining;
    const interval = ticks.kind === "heal" ? HOT_INTERVAL : DOT_INTERVAL;
    while (ticks.done < ticks.total && elapsed >= (ticks.done + 1) * interval - 1e-6 && player.alive) {
      ticks.done++;
      if (ticks.kind === "heal") {
        // Un tic qui ne soigne rien (cible pleine) n'est pas annoncé : pas de « +0 » flottant ni de voix.
        if (player.state.hp < player.state.maxHp) this.heal(source, player, effect.value, ticks.abilityId);
      } else this.dealDamage(source, player, ticks.amount ?? effect.value, ticks.abilityId, { dot: true });
    }
  }

  // Effets qui dépendent de la situation : chants du Barde, Rempart du Gardien.
  private updateDerivedEffects(player: PlayerRuntime) {
    const allies = [...this.players.values()].filter((p) => p.alive && !this.areEnemies(p, player));
    const near = (p: PlayerRuntime, range: number) => distance(p.state, player.state) <= range;

    const singing = (song: string) => allies.some((p) => p.state.song === song && near(p, SONG_RANGE));
    // Chant de vitesse : seulement après SONG_SPEED_CALM secondes sans être touché ni agir.
    // Incanter est une action en cours : pas de bonus pendant l'incantation.
    this.setDerivedEffect(
      player,
      "speed",
      singing("speedSong") && !player.state.castAbility && this.time - player.lastEngagedAt >= SONG_SPEED_CALM,
    );
    this.setDerivedEffect(player, "secondWind", singing("secondWind"));
    // Rempart : le Gardien et ses alliés à RAMPART_RADIUS de lui, y compris ceux qui entrent dans la zone.
    this.setDerivedEffect(
      player,
      "meleeImmune",
      allies.some((p) => p.has("rampart") && near(p, RAMPART_RADIUS)),
    );
  }

  private setDerivedEffect(player: PlayerRuntime, kind: EffectKind, active: boolean) {
    const effect = player.getEffect(kind);
    if (active && !effect) addEffect(player, kind, Infinity, player.id);
    if (!active && effect) removeEffect(player, effect);
  }

  // Un effet déjà présent est rafraîchi plutôt que cumulé.
  // Un seul snare à la fois, et le plus puissant reste jusqu'à la fin de son effet : un snare plus faible est ignoré.
  // À puissance égale, on garde celui qui dure le plus longtemps.
  private applySnare(source: PlayerRuntime, target: PlayerRuntime, slow: number, duration: number, abilityId: string, magic = false) {
    if (this.resistsMobility(source, target, abilityId)) return;
    const current = target.getEffect("snare");
    if (current && (current.value > slow || (current.value === slow && current.remaining >= duration))) return;
    addEffect(target, "snare", duration, source.id, { value: slow, magic });
  }

  // Ballade rythmée : root et snares sont sans effet. Retourne vrai s'il est résisté.
  private resistsMobility(source: PlayerRuntime, target: PlayerRuntime, abilityId: string): boolean {
    if (!target.has("ballad")) return false;
    this.emit({ kind: "immune", sourceId: source.id, targetId: target.id, abilityId, detail: "mobility" });
    return true;
  }

  // Cri de ralliement : un contrôle magique est sans effet. Retourne vrai s'il est résisté.
  private resistsMagic(source: PlayerRuntime, target: PlayerRuntime, abilityId: string): boolean {
    if (!target.has("magicImmune")) return false;
    this.emit({ kind: "immune", sourceId: source.id, targetId: target.id, abilityId, detail: "magic" });
    return true;
  }

  // --- Forced movements (knockback, pull, leap) and disarm ---

  // Flat unit vector from a to b; when they stand on the same spot, a's front times fallback (1: forwards).
  private directionBetween(a: PlayerRuntime, b: PlayerRuntime, fallback: number): { x: number; z: number } {
    const dx = b.state.x - a.state.x;
    const dz = b.state.z - a.state.z;
    const gap = Math.hypot(dx, dz);
    if (gap > 1e-6) return { x: dx / gap, z: dz / gap };
    return { x: Math.sin(a.state.facing) * fallback, z: Math.cos(a.state.facing) * fallback };
  }

  // The character is carried from now on: its cast, its charge and its follow stop.
  private startForced(player: PlayerRuntime, move: Omit<ForcedMove, "elapsed" | "travelled">) {
    // (Planted in the ground; or in his minecart: nothing takes him out of it.)
    if (isPlanted(player) || player.cart) return;
    if (player.charge) this.stopCharge(player);
    if (player.state.castAbility) this.interrupt(player, "cc");
    // A leap cut short by another movement still counts as landed (its guard cone starts).
    const cut = player.forced;
    player.forced = null;
    cut?.onEnd?.();
    player.state.lock = "";
    player.state.queuedAbility = "";
    player.forced = { ...move, elapsed: 0, travelled: 0 };
    player.state.forced = move.kind;
    player.state.forcedHeight = move.height;
    player.state.forcedAirTime = move.duration;
  }

  // Walks a character to a point at its usual pace, whatever its keys ask (3v3: out of its pen before the gates come
  // down). An obstacle on the way ends the walk there.
  escort(id: string, to: Position) {
    const player = this.players.get(id);
    if (!player || !player.alive || player.forced || player.charge) return;
    const dx = to.x - player.state.x;
    const dz = to.z - player.state.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.1) return;
    this.startForced(player, {
      kind: "escort",
      height: 0,
      direction: { x: dx / distance, z: dz / distance },
      duration: distance / MOVE_SPEED,
      progress: (elapsed) => elapsed * MOVE_SPEED,
      sourceId: id,
      abilityId: "",
      wallStun: 0,
    });
    player.state.facing = Math.atan2(dx, dz);
  }

  private endForced(player: PlayerRuntime) {
    player.forced = null;
    player.cart = null;
    player.state.forced = "";
    // Thrown or leaping over an ice wall: whoever comes down inside one is let out by the nearest side.
    this.leaveWalls(player);
  }

  // --- Ice walls (the Arcanist's Ice Wall) ---

  // The aim kept for an aimed ability as it is used: straight ahead without one, and its point brought within reach
  // now (what the player was shown), not when the effect comes.
  private settleAim(caster: PlayerRuntime, ability: AbilityDef, aim: GroundAim | null): GroundAim {
    const settled = aim ?? { angle: caster.state.facing, at: null };
    const net = netOf(ability);
    if (net && !settled.at) {
      const taken = [...this.players.values()].filter((p) => this.netTakes(p, caster.state.team)).map((p) => p.state);
      const way = forwardOf(settled.angle);
      const far = netTapped(caster.state, settled.angle, net, taken);
      return { angle: settled.angle, at: { x: caster.state.x + way.x * far, z: caster.state.z + way.z * far } };
    }
    const reach = aimReachOf(ability);
    return reach ? { ...settled, at: wallCenter(caster.state, settled, reach, AIM_SLACK) } : settled;
  }

  private raiseWall(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "iceWall" }>) {
    const aim = caster.aim ?? { angle: caster.state.facing, at: null };
    const center = keepAhead(caster.state, aim.at ?? wallCenter(caster.state, aim, effect.reach), aim.angle, effect.reach.min);
    const line = iceWallLine(center, aim.angle, effect);
    this.addWall("ice", line, effect.duration, caster);
  }

  // The Guardian's rift: straight ahead from where it stands as its weapon comes down.
  private openRift(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "rift" }>) {
    const from = { x: caster.state.x, z: caster.state.z };
    const line = riftLine(from, caster.aim?.angle ?? caster.state.facing, effect, (at) => this.sees(from, at));
    this.addWall("rift", line, effect.duration, caster);
  }

  private addWall(kind: WallKind, line: WallLine, duration: number, caster: PlayerRuntime, more: Pick<IceWall, "pillarId" | "walk" | "falls" | "extra"> = {}) {
    const wall: IceWall = { kind, id: ++this.wallSeq, line, raisedAt: this.time, until: this.time + duration, casterId: caster.id, team: caster.state.team, ...more };
    this.iceWalls = [...this.iceWalls, wall];
    this.keepLines();
    // Who stood where it rises is let out (those in the air come down out of it when they land).
    const over = (p: PlayerRuntime) => (kind === "rift" || kind === "net") && !!p.owner && !isGolem(p);
    for (const p of this.players.values()) if (p.alive && !p.forced && !p.has("batSwarm") && !over(p) && wallHolds(wall, p.state.team) && touchesWall(p.state, line, PLAYER_RADIUS)) this.leaveWalls(p);
    // A stick of dynamite rolls out from under a pillar: in it, the stone would smother the blast.
    if ((kind === "pillar" || kind === "fallen") && this.dynamites.some((d) => touchesWall(d, line, NET_FOOT)))
      this.keepDynamites(this.dynamites.map((d) => (touchesWall(d, line, NET_FOOT) ? { ...d, ...this.besideWall(d, line) } : d)));
    this.out.walls?.(this.iceWalls);
  }

  // (Not against the decor either, when another way is free.)
  private besideWall(at: Position, line: WallLine): Position {
    const spots = waysOut(at, [line], NET_FOOT).map((way) => ARENA.move(at, way, NET_FOOT));
    return spots.find((spot) => !this.wallLines.some((wall) => touchesWall(spot, wall, NET_FOOT))) ?? spots[0] ?? at;
  }

  private keepLines() {
    const lines = (keep: (wall: IceWall) => boolean) => this.iceWalls.filter(keep).map((w) => w.line);
    this.wallLines = lines((w) => w.kind !== "shadow" && w.kind !== "net");
    this.iceLines = lines((w) => w.kind === "ice" || w.kind === "pillar" || w.kind === "fallen");
    this.sightLines = lines((w) => w.kind === "pillar");
    this.teamLines = [0, 1].map((team) => (this.iceWalls.some((w) => w.kind === "net" && w.team !== team) ? lines((w) => wallHolds(w, team)) : this.wallLines));
  }

  private expireWalls() {
    if (!this.iceWalls.length || this.iceWalls.every((w) => w.until > this.time)) return;
    for (const shadow of this.iceWalls.filter((w) => w.kind === "shadow" && w.until <= this.time)) this.fall(shadow);
    this.iceWalls = this.iceWalls.filter((w) => w.until > this.time);
    this.keepLines();
    this.out.walls?.(this.iceWalls);
  }

  // Every wall comes down (end of a round), and every umbrella away from its Blade; the smoke clears, the dynamite is gone.
  clearWalls() {
    if (this.dynamites.length) this.keepDynamites([]);
    if (this.traps.length) this.keepTraps([]);
    if (this.tornadoes.length) this.keepTornadoes([]);
    if (this.smokes.length) this.keepSmokes([]);
    this.thrown = [];
    if (this.shelters.length) this.keepShelters([]);
    if (!this.iceWalls.length) return;
    this.iceWalls = [];
    this.keepLines();
    this.out.walls?.(this.iceWalls);
  }

  // --- The Builder (Dawn, 2026-12-30): his pillars, standing then lying, and his dynamite ---

  // As far as the first wall on the way to where he aims (over what the fighters raised: he lays things behind it too).
  private spotAimed(caster: PlayerRuntime, reach: { min: number; max: number; usual: number }): { at: Position; angle: number } {
    const from = { x: caster.state.x, z: caster.state.z };
    const to = caster.aim?.at ?? wallCenter(from, { angle: caster.aim?.angle ?? caster.state.facing, at: null }, reach);
    const angle = distance(from, to) > 1e-6 ? facingTowards(from, to) : caster.state.facing;
    const length = umbrellaReach(from, angle, distance(from, to), (at) => hasLineOfSight(from, at));
    const way = forwardOf(angle);
    return { at: { x: from.x + way.x * length, z: from.z + way.z * length }, angle };
  }

  private raisePillar(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "pillar" }>) {
    const { at, angle } = this.spotAimed(caster, effect.reach);
    // One too many, standing, falling or lying: one lying goes first, else the oldest, its fall with it.
    const his = (kind: WallKind) => this.iceWalls.filter((w) => w.kind === kind && w.casterId === caster.id);
    // (Not the one raised at the right moment: thanks to it, three at once.)
    const raised = [...his("fallen"), ...his("pillar")].filter((w) => !w.extra);
    const gone = new Set(raised.slice(0, Math.max(0, raised.length - effect.count + 1)).map((w) => w.id));
    if (gone.size) this.iceWalls = this.iceWalls.filter((w) => !gone.has(w.id) && !(w.kind === "shadow" && gone.has(w.pillarId!)));
    // (Away from him, when he did not say which way.)
    const falls = { at: this.time + effect.stands, angle: caster.aim?.fall ?? angle };
    // (It outlives its fall, which takes it away: see fall.)
    this.addWall("pillar", iceWallLine(at, angle, { length: effect.width, thickness: effect.width }), effect.stands + effect.delay + 1, caster, { falls });
  }

  // Their time standing is over: they start to fall the way he chose.
  private topplePillars() {
    for (const pillar of this.iceWalls.filter((w) => w.falls && !w.falling && w.falls.at <= this.time)) {
      const builder = this.players.get(pillar.casterId);
      if (builder) this.topplePillar(builder, pillar, pillar.falls!.angle);
    }
  }

  // Its shadow first, then it falls (see expireWalls); it stands until then.
  private topplePillar(caster: PlayerRuntime, pillar: IceWall, angle: number) {
    const foot = middleOf(pillar.line);
    const line = fallenLine(foot, angle, { width: pillar.line.half * 2, length: PILLAR.length }, (at) => hasLineOfSight(foot, at));
    pillar.falling = true;
    pillar.until = Math.max(pillar.until, this.time + PILLAR.delay + 1);
    this.addWall("shadow", line, PILLAR.delay, caster, { pillarId: pillar.id });
  }

  // Like the Pillar of Light, its mark on the ground is what one answers: neither dodged, blocked nor parried.
  private fall(shadow: IceWall) {
    const pillar = this.iceWalls.find((w) => w.id === shadow.pillarId);
    const caster = this.players.get(shadow.casterId);
    if (!pillar || !caster?.alive) return;
    this.iceWalls = this.iceWalls.filter((w) => w !== pillar && w !== shadow);
    const under = [...this.players.values()].filter((p) => p.alive && this.areEnemies(caster, p) && !untouchable(caster, p) && touchesWall(p.state, shadow.line, PLAYER_RADIUS));
    this.addWall("fallen", shadow.line, PILLAR.lies, this.players.get(pillar.casterId) ?? caster, { pillarId: pillar.id, extra: pillar.extra });
    for (const enemy of under) {
      enemy.lastEngagedAt = this.time;
      this.dealDamage(caster, enemy, PILLAR.damage, "pillar");
      if (enemy.alive) this.applyControl(caster, enemy, "stun", PILLAR.stun, "pillar");
    }
  }

  // The spell of an enemy failed, its target out of sight: thanks to a pillar raised during its cast?
  private rewardCover(caster: PlayerRuntime, targetId: string) {
    const target = this.players.get(targetId);
    if (!target || !hasLineOfSight(caster.state, target.state)) return;
    const cover = this.iceWalls.find((w) => w.kind === "pillar" && w.team !== caster.state.team && w.raisedAt >= caster.castStartedAt && wallBlocks(caster.state, target.state, w.line, 0));
    const builder = this.players.get(cover?.casterId ?? "");
    if (builder && cover) this.rewardPillar(builder, cover, caster, "cast");
  }

  // His pillar broke a cast or a Charge at the right moment: it no longer counts among his two, so he can have three at
  // once, never more (one at a time is spared).
  private rewardPillar(builder: PlayerRuntime, pillar: IceWall, caught: PlayerRuntime, broken: "cast" | "charge") {
    if (!builder.alive) return;
    for (const w of this.iceWalls) if (w.casterId === builder.id && w.extra) w.extra = false;
    pillar.extra = true;
    this.emit({ kind: "wellTimed", sourceId: builder.id, targetId: caught.id, abilityId: "pillar", detail: broken });
  }

  // Aimed there, his tunnel would come out somewhere (else it is refused, and nothing is spent).
  tunnelLeads(caster: PlayerRuntime, ability: AbilityDef, aim: GroundAim | null): boolean {
    const tunnel = tunnelOf(ability);
    return !tunnel || !!this.wayOut(caster, this.settleAim(caster, ability, aim).at!, tunnel.reach.min);
  }

  // Where his tunnel comes out when he aims there: never where the gates or the pens would push him from.
  wayOut(caster: PlayerRuntime, aimed: Position, least: number): Position | null {
    const { confine } = this;
    return tunnelExit(caster.state, aimed, least, confine && ((at) => confine(caster, at)));
  }

  // Dug out: he is there at once, out of what stands there.
  private comeOut(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "tunnel" }>) {
    const exit = caster.aim?.at && this.wayOut(caster, caster.aim.at, effect.reach.min);
    if (!exit) return;
    Object.assign(caster.state, { x: exit.x, z: exit.z, lock: "" });
    this.leaveWalls(caster);
  }

  private keepDynamites(dynamites: Dynamite[]) {
    this.dynamites = dynamites;
    this.out.dynamites?.(dynamites);
  }

  dynamiteOf(caster: PlayerRuntime): Dynamite | undefined {
    return this.dynamites.find((d) => d.casterId === caster.id);
  }

  private layDynamite(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "dynamite" }>) {
    const { at } = this.spotAimed(caster, effect.reach);
    // (At the foot of a pillar, not in it.)
    const spot = ARENA.move(caster.state, pushOutOfWalls(at, this.wallLines, NET_FOOT), NET_FOOT);
    caster.lastLaidAt = this.time;
    this.keepDynamites([...this.dynamites, { id: ++this.dynamiteSeq, casterId: caster.id, team: caster.state.team, x: spot.x, z: spot.z, laidAt: this.time, until: this.time + effect.duration }]);
  }

  // Their fuse has burnt: they blow by themselves.
  private burnDynamites() {
    for (const dynamite of this.dynamites.filter((d) => d.until <= this.time)) {
      // (Taken away meanwhile: a blast before it killed its author.)
      if (!this.dynamites.includes(dynamite)) continue;
      const builder = this.players.get(dynamite.casterId);
      const effect = dynamiteOf(getAbility("dynamite"));
      if (builder && effect) this.blowDynamite(builder, dynamite, effect);
      else this.keepDynamites(this.dynamites.filter((d) => d !== dynamite));
    }
  }

  private blowDynamite(caster: PlayerRuntime, dynamite: Dynamite, effect: Extract<AbilityEffect, { type: "dynamite" }>) {
    const at = { x: dynamite.x, z: dynamite.z };
    this.keepDynamites(this.dynamites.filter((d) => d !== dynamite));
    const blast: AbilityUsedEvent = { casterId: caster.id, abilityId: "dynamiteBlast", targetId: caster.id };
    this.out.broadcast("ability", blast);
    this.endLasting(caster, "dynamite");
    // (Whom a pillar shelters from the blast is seen before it falls.)
    const caught = [...this.players.values()].filter((p) => p.alive && this.areEnemies(caster, p) && !untouchable(caster, p) && distance(at, p.state) <= effect.radius && this.sees(at, p.state));
    for (const pillar of this.iceWalls.filter((w) => w.kind === "pillar" && !w.falling)) {
      const foot = middleOf(pillar.line);
      const gap = distance(at, foot);
      if (gap > effect.radius || !hasLineOfSight(at, foot)) continue;
      const from = gap - pillar.line.half <= AT_FOOT ? caster.state : at;
      this.topplePillar(caster, pillar, facingTowards(from, foot));
    }
    for (const enemy of caught) {
      enemy.lastEngagedAt = this.time;
      // Stopped by the umbrellas turned towards it, like a bursting mirror.
      if (this.parried(caster, enemy, "dynamite", effect.amount, { from: at })) continue;
      this.dealDamage(caster, enemy, effect.amount, "dynamite");
    }
  }

  // What dies with its author: his pillars, his dynamite, her net, his traps, her tornado. (The golem: see combat/Summons.ts.)
  private dropWorks(player: PlayerRuntime) {
    if (this.traps.some((t) => t.casterId === player.id)) this.keepTraps(this.traps.filter((t) => t.casterId !== player.id));
    if (this.tornadoes.some((t) => t.casterId === player.id)) this.keepTornadoes(this.tornadoes.filter((t) => t.casterId !== player.id));
    if (this.dynamites.some((d) => d.casterId === player.id)) this.keepDynamites(this.dynamites.filter((d) => d.casterId !== player.id));
    if (!this.iceWalls.some((w) => w.casterId === player.id && WORKS.includes(w.kind))) return;
    const left = this.iceWalls.filter((w) => w.casterId !== player.id || !WORKS.includes(w.kind));
    this.iceWalls = left.filter((w) => w.kind !== "shadow" || left.some((p) => p.id === w.pillarId));
    // (A pillar whose fall is called off stands again.)
    for (const w of this.iceWalls) if (w.falling) w.falling = this.iceWalls.some((shadow) => shadow.pillarId === w.id);
    this.keepLines();
    this.out.walls?.(this.iceWalls);
  }

  // --- Abilities that last (the Golem, the Dynamite): the second press commands what the first one brought ---

  // Why the second press is refused; null: it goes; undefined: there is nothing to command, it is a first press.
  private commandRefusal(caster: PlayerRuntime, ability: AbilityDef): GameErrorCode | null | undefined {
    if (!ability.lasting) return undefined;
    const golem = ability.id === "golem" ? this.golemOf(caster) : undefined;
    if (!golem && !(ability.id === "dynamite" && this.dynamiteOf(caster))) return undefined;
    if (caster.incapacitated || caster.forced) return "incapacitated";
    if (caster.has("pacified")) return "pacified";
    if (!golem) return null;
    if (caster.has("silenced")) return "silenced";
    const targetId = pickTarget(this.players, caster, ability);
    if (!targetId) return "noTarget";
    const refused = this.refusal(caster, ability, targetId);
    // (She points at it: no need to face it.)
    return refused === "notFacing" ? null : refused;
  }

  // At once, whatever recharges, without the global cooldown.
  private command(caster: PlayerRuntime, ability: AbilityDef) {
    if (this.time - caster.lastLaidAt < MIRROR_DOUBLE_TAP) return;
    const refusal = this.commandRefusal(caster, ability);
    if (refusal) return this.sendError(caster, refusal);
    this.noteAction(caster);
    const golem = this.golemOf(caster);
    if (ability.id === "golem" && golem && caster.targetId) {
      if (golem.targetId === caster.targetId) return;
      this.setTarget(golem.id, caster.targetId);
      // (Like any ability cast on an enemy, see useAbility.)
      if (!caster.state.isBot) caster.state.attacking = true;
      const sent: AbilityUsedEvent = { casterId: caster.id, abilityId: "golemSent", targetId: caster.targetId };
      return this.out.broadcast("ability", sent);
    }
    const dynamite = this.dynamiteOf(caster);
    const effect = ability.effects.find((e): e is Extract<AbilityEffect, { type: "dynamite" }> => e.type === "dynamite");
    if (!dynamite || !effect) return;
    caster.lastStrikeAt = this.time;
    this.blowDynamite(caster, dynamite, effect);
  }

  // What a lasting ability brought is over: it recharges from now.
  private endLasting(caster: PlayerRuntime, abilityId: string) {
    this.startCooldown(caster, abilityId, getAbility(abilityId)?.cooldown ?? 0);
  }

  // --- The Necromancer (Dusk, 2026-12-30): her net, her golem (see combat/Summons.ts), her Dread ---

  golemOf(caster: PlayerRuntime): PlayerRuntime | undefined {
    for (const unit of this.players.values()) if (unit.alive && unit.owner === caster.id && isGolem(unit)) return unit;
    return undefined;
  }

  // Half a skeleton can go straight from one point to the other.
  private readonly netWay: NetWay = (from, to) => hasClearPath(from, to, NET_FOOT) && !this.wallLines.some((wall) => wallBlocks(from, to, wall, NET_FOOT));

  // Aimed there, her net would have room to stand and to walk (else it is refused, and nothing is spent).
  netFits(caster: PlayerRuntime, ability: AbilityDef, aim: GroundAim | null): boolean {
    const net = netOf(ability);
    return !net || netPlace(caster.state, this.settleAim(caster, ability, aim), net, this.netWay).walks;
  }

  // Stretched where she aims, across her aim like an ice wall; it then walks straight on that way.
  private castNet(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "net" }>) {
    const from = { x: caster.state.x, z: caster.state.z };
    const aim = caster.aim ?? { angle: caster.state.facing, at: null };
    const { angle } = aim;
    const way = forwardOf(angle);
    const { line, ahead, least } = netPlace(from, aim, effect, this.netWay);
    // Raised right in front of her, it takes whoever is up against her: ahead of the net, not let out behind it.
    for (const enemy of this.players.values()) {
      if (!this.netTakes(enemy, caster.state.team)) continue;
      const gap = (enemy.state.x - from.x) * way.x + (enemy.state.z - from.z) * way.z;
      if (gap < 0) continue;
      const short = ahead <= NET_CLOSE ? Math.max(0, ahead - gap) : 0;
      const to = pushedByNet({ x: enemy.state.x + way.x * short, z: enemy.state.z + way.z * short }, line, angle, 0);
      if (to) this.pushTo(enemy, to);
    }
    this.addWall("net", line, effect.duration, caster, { walk: { angle, speed: effect.speed, least } });
  }

  // (Summoned creatures of the other camp fly over it, or are planted.)
  private netTakes(enemy: PlayerRuntime, team: number): boolean {
    return enemy.alive && enemy.state.team !== team && !enemy.forced && !enemy.has("batSwarm") && (!enemy.owner || isGolem(enemy));
  }

  // Pushed there, as far as the decor and the walls allow.
  private pushTo(player: PlayerRuntime, to: Position) {
    let next: Position = ARENA.move(player.state, holdBehindWalls(player.state, to, this.wallLines, PLAYER_RADIUS), PLAYER_RADIUS);
    if (this.confine) next = this.confine(player, next);
    player.state.x = next.x;
    player.state.z = next.z;
  }

  // The nets walk on, and push the enemies ahead of them. An end caught by the decor or by what the fighters raised lets go:
  // the skeletons close up on the widest part that can go on. Under half of its width, it falls. Whoever can be pushed no
  // further is left behind.
  private updateNets(dt: number) {
    const nets = this.iceWalls.filter((w) => w.kind === "net" && w.walk);
    if (!nets.length) return;
    const fallen = new Set<IceWall>();
    for (const net of nets) {
      const { angle, speed, least } = net.walk!;
      const step = speed * dt;
      const way = forwardOf(angle);
      const { line } = net;
      const part = netPart(line, angle, step, least, this.netWay);
      if (!part) {
        fallen.add(net);
        continue;
      }
      Object.assign(line, { x1: part.x1 + way.x * step, z1: part.z1 + way.z * step, x2: part.x2 + way.x * step, z2: part.z2 + way.z * step });
      for (const enemy of this.players.values()) {
        if (!this.netTakes(enemy, net.team)) continue;
        const to = pushedByNet(enemy.state, line, angle, step);
        if (!to) continue;
        this.pushTo(enemy, to);
        if (enemy.state.castAbility) this.interrupt(enemy, "move");
      }
    }
    if (fallen.size) {
      this.iceWalls = this.iceWalls.filter((w) => !fallen.has(w));
      this.keepLines();
    }
    this.out.walls?.(this.iceWalls);
  }

  // Dread: a control of its own, with its own count (see CONTROL_STEPS).
  private frighten(caster: PlayerRuntime, target: PlayerRuntime, duration: number, abilityId: string, magic: boolean) {
    if (magic && this.resistsMagic(caster, target, abilityId)) return;
    if (target.has("immuneFeared")) {
      this.emit({ kind: "immune", sourceId: caster.id, targetId: target.id, abilityId, detail: "feared" });
      return;
    }
    addEffect(target, "feared", this.wornDuration(target, "feared", duration, target.getEffect("feared")?.remaining, caster.id), caster.id, { magic });
    caster.stats.controls++;
    target.flight = null;
    if (target.charge) this.stopCharge(target);
    if (target.state.castAbility) this.interrupt(target, "cc");
    for (const held of ["parasol", "rampart"] as const) {
      const effect = target.getEffect(held);
      if (effect) removeEffect(target, effect);
    }
    target.state.song = "";
    target.state.queuedAbility = "";
    target.queuedAfterGlobal = "";
    target.state.lock = "";
    this.emit({ kind: "cc", sourceId: caster.id, targetId: target.id, abilityId, detail: "feared" });
  }

  // Away from who frightened it, at its own pace, by the first way that is clear.
  private runAway(player: PlayerRuntime, dt: number) {
    const { state } = player;
    const confine = this.confine;
    const walls = this.wallsFor(player);
    const bodies = this.bodiesAgainst(player);
    if (!player.flight || this.time >= player.flight.until) {
      const source = this.players.get(player.getEffect("feared")?.sourceId ?? "");
      const away = source && distance(source.state, state) > 1e-6 ? facingTowards(source.state, state) : state.facing;
      const open = (angle: number, length: number) => {
        const way = forwardOf(angle);
        const to = { x: state.x + way.x * length, z: state.z + way.z * length };
        const held = confine ? confine(player, to) : to;
        return hasClearPath(state, to, PLAYER_RADIUS) && distance(held, to) < 0.1 && !walls.some((wall) => wallBlocks(state, to, wall, PLAYER_RADIUS)) && distance(holdOffBodies(state, to, bodies), to) < 1e-3;
      };
      const side = FLIGHT_WAYS.find((turn) => open(away + turn, FLIGHT.clear)) ?? FLIGHT_WAYS.find((turn) => open(away + turn, FLIGHT.clear / 3)) ?? 0;
      player.flight = { angle: away + side, until: this.time + FLIGHT.keep };
    }
    const next = simulateMovement(state, directionToInput(forwardOf(player.flight.angle)), dt, { effects: player.effects, lock: "", target: null, confine: confine ? (pos) => confine(player, pos) : null, walls, bodies });
    Object.assign(state, { x: next.x, z: next.z, facing: next.facing });
  }

  private leaveWalls(player: PlayerRuntime) {
    const walls = this.wallsFor(player);
    if (!walls.length || isPlanted(player)) return;
    // Out through the decor (not into a pillar or off the map), and kept where the room allows (pens).
    const from = { x: player.state.x, z: player.state.z };
    if (!walls.some((wall) => touchesWall(from, wall, PLAYER_RADIUS))) return;
    const settle = (to: Position) => {
      const next = ARENA.move(from, to, PLAYER_RADIUS);
      return this.confine ? this.confine(player, next) : next;
    };
    // The nearest way out may lead against the decor, still in the wall, or into a nook it closes: then another way, or
    // the nearest place around with some room.
    const free = (at: Position) => !walls.some((wall) => touchesWall(at, wall, PLAYER_RADIUS));
    let out: Position | null = null;
    for (const way of waysAround(from, waysOut(from, walls, PLAYER_RADIUS))) {
      const next = settle(way);
      if (!free(next)) continue;
      out ??= next;
      if (!hasRoom(next, walls)) continue;
      out = next;
      break;
    }
    const next = out ?? settle(pushOutOfWalls(from, walls, PLAYER_RADIUS));
    player.state.x = next.x;
    player.state.z = next.z;
  }

  private updateForced(player: PlayerRuntime, dt: number) {
    if (player.cart) return this.rollCart(player, player.cart, dt);
    const move = player.forced!;
    const state = player.state;
    move.elapsed += dt;
    const step = move.progress(Math.min(move.elapsed, move.duration)) - move.travelled;
    let blocked = false;
    if (step > 1e-6) {
      let next = stepMovement(state, move.direction, dt, step / (MOVE_SPEED * dt));
      // (Every other flight goes over the ice walls; the Battering Ram throws into them.)
      if (move.wallStun > 0 && this.iceLines.length) next = holdBehindWalls(state, next, this.iceLines, PLAYER_RADIUS);
      if (this.confine) next = this.confine(player, next);
      // Progress along the line: sliding along a wall hit at an angle counts as stopped too.
      blocked = (next.x - state.x) * move.direction.x + (next.z - state.z) * move.direction.z < step * FORCED_BLOCKED_SHARE;
      state.x = next.x;
      state.z = next.z;
      move.travelled += step;
    }
    if (!blocked && move.elapsed < move.duration) return;
    this.endForced(player);
    // Thrown against a wall or a pillar: stunned. A movement cut short by an obstacle just ends there.
    if (blocked) {
      const source = this.players.get(move.sourceId);
      if (move.wallStun > 0 && source) this.applyControl(source, player, "stun", move.wallStun, move.abilityId);
      if (move.kind !== "leap" && move.kind !== "slip") return;
    }
    move.onEnd?.();
  }

  // Disarmed: the weapons lie where they fell; walking onto them ends the disarm (it ends by itself otherwise).
  private updateDroppedWeapons(player: PlayerRuntime) {
    const drop = player.droppedWeapons;
    if (!drop) return;
    const disarmed = player.getEffect("disarmed");
    if (disarmed && !player.forced && reachesWeapons(player.state, drop, drop)) removeEffect(player, disarmed);
    if (!player.has("disarmed")) player.droppedWeapons = null;
  }

  // --- Gardien : Charge et Provocation ---

  private startCharge(caster: PlayerRuntime, target: PlayerRuntime, damage: number, stun: number) {
    caster.charge = { targetId: target.id, startedAt: this.time, elapsed: 0, stuck: 0, damage, stun };
    caster.state.charging = true;
    caster.state.lock = "";
  }

  private stopCharge(player: PlayerRuntime) {
    player.charge = null;
    player.state.charging = false;
  }

  // Le Gardien piétine sur place (CHARGE_PAW), puis fonce droit sur sa cible. Il s'arrête s'il est contrôlé, si la cible
  // meurt, contre un mur de glace, ou s'il reste bloqué par un obstacle ; il frappe dès qu'il est à portée de mêlée.
  private updateCharge(player: PlayerRuntime, dt: number) {
    const charge = player.charge!;
    const state = player.state;
    const target = this.players.get(charge.targetId);
    if (!target?.alive || player.incapacitated || player.has("root")) return this.stopCharge(player);
    charge.elapsed += dt;
    state.facing = facingTowards(state, target.state);
    const snare = player.getEffect("snare");
    const direction = { x: target.state.x - state.x, z: target.state.z - state.z };
    // Le dernier pas s'arrête au contact, sans traverser la cible (à cette vitesse, un pas fait près de 2 m).
    const room = Math.max(0, Math.hypot(direction.x, direction.z) - CHARGE_STOP_DISTANCE);
    const stride = (chargeRun(charge.elapsed) - chargeRun(charge.elapsed - dt)) * (snare ? 1 - snare.value : 1);
    let next = stepMovement(state, direction, dt, Math.min(stride, room) / (MOVE_SPEED * dt));
    // An ice wall, a net or a pillar across its way stops the Charge there; one raised meanwhile, at the right moment.
    let wall: IceWall | undefined;
    for (const standing of this.iceWalls) {
      if (!wallHolds(standing, state.team)) continue;
      const held = holdBehindWalls(state, next, [standing.line], PLAYER_RADIUS);
      if (distance(held, next) > 1e-3) wall = standing;
      next = held;
    }
    // So does an enemy golem or a mirror in the way (not the one it charges).
    const past = stopAtBodies(state, next, this.bodiesAgainst(player, target));
    const barred = distance(past, next) > 1e-3;
    next = past;
    if (this.confine) next = this.confine(player, next);
    const moved = Math.hypot(next.x - state.x, next.z - state.z);
    state.x = next.x;
    state.z = next.z;

    if (distance(state, target.state) <= CHARGE_STOP_DISTANCE + 0.05) return this.chargeImpact(player, target, charge);
    if (wall || barred) {
      this.stopCharge(player);
      this.rewardBarrier(player, wall, charge.startedAt);
      return this.sendError(player, "chargeInterrupted");
    }
    charge.stuck = moved < 1e-3 && charge.elapsed > CHARGE_PAW + dt ? charge.stuck + dt : 0;
    if (charge.stuck > 0.25 || charge.elapsed > CHARGE_MAX_DURATION) {
      this.stopCharge(player);
      this.sendError(player, "chargeInterrupted");
    }
  }

  // Arrivée de la Charge : dégâts et stun, sans esquive ni blocage.
  // Seul le Rempart protège (aucune attaque de mêlée ne porte).
  private chargeImpact(player: PlayerRuntime, target: PlayerRuntime, charge: NonNullable<PlayerRuntime["charge"]>) {
    this.stopCharge(player);
    const impact: AbilityUsedEvent = { casterId: player.id, abilityId: "chargeImpact", targetId: target.id };
    this.out.broadcast("ability", impact);
    player.state.attacking = true;
    this.noteAction(player);
    target.lastEngagedAt = this.time;
    if (untouchable(player, target)) return this.dodge(target, player);
    const mirage = charge.lured ? this.players.get(target.owner ?? "") : undefined;
    const burst = getAbility("highNoon")?.effects.find((e): e is Extract<AbilityEffect, { type: "burstMirrors" }> => e.type === "burstMirrors");
    if (mirage && burst) {
      this.emit({ kind: "wellTimed", sourceId: mirage.id, targetId: player.id, abilityId: "passage" });
      return this.burstMirror(mirage, target, burst, "passage");
    }
    if (target.has("meleeImmune")) {
      this.emit({ kind: "immune", sourceId: player.id, targetId: target.id, abilityId: "charge", detail: "melee" });
      return;
    }
    if (this.parried(player, target, "charge", charge.damage)) return;
    this.dealDamage(player, target, charge.damage, "charge", { melee: true, avoidanceDone: true });
    if (target.alive && !untouchable(player, target)) this.applyControl(player, target, "stun", charge.stun, "charge");
  }

  // --- More for the Builder (2027-01-01): his ballista (combat/Summons.ts), his heavy blow, his minecart, his tremor ---

  private pillarsOf(team: number): IceWall[] {
    return this.iceWalls.filter((w) => w.kind === "pillar" && w.team === team);
  }

  // Those he can strike from there, the nearest first.
  pillarsAtHand(builder: PlayerRuntime): IceWall[] {
    const gap = (w: IceWall) => distance(builder.state, middleOf(w.line));
    return this.pillarsOf(builder.state.team)
      .filter((w) => !w.falling && gap(w) - w.line.half <= MELEE_RANGE)
      .sort((a, b) => gap(a) - gap(b));
  }

  // The way a pillar falls when he strikes it: away from him, or on the enemy he targets when it stands on that side.
  fellAngle(builder: PlayerRuntime, pillar: IceWall): number {
    const foot = middleOf(pillar.line);
    const push = facingTowards(builder.state, foot);
    const target = builder.targetId ? this.players.get(builder.targetId) : undefined;
    if (!target?.alive || !this.areEnemies(builder, target) || target.has("vanished")) return push;
    const towards = facingTowards(foot, target.state);
    return Math.abs(normalizeAngle(towards - push)) <= Math.PI / 2 ? towards : push;
  }

  // The nearest pillar before him comes down with the blow.
  private fellAtHand(builder: PlayerRuntime) {
    const way = forwardOf(builder.state.facing);
    const pillar = this.pillarsAtHand(builder).find((w) => {
      const foot = middleOf(w.line);
      return (foot.x - builder.state.x) * way.x + (foot.z - builder.state.z) * way.z > 0;
    });
    if (pillar) this.topplePillar(builder, pillar, this.fellAngle(builder, pillar));
  }

  // The blow goes to the nearest pillar when his target is not within its reach.
  private pillarToStrike(builder: PlayerRuntime, ability: AbilityDef): IceWall | undefined {
    const target = builder.targetId ? this.players.get(builder.targetId) : undefined;
    if (target?.alive && this.areEnemies(builder, target) && !target.has("vanished") && distance(builder.state, target.state) <= ability.range && this.sees(builder.state, target.state)) return undefined;
    return this.pillarsAtHand(builder)[0];
  }

  // True: the blow is dealt with.
  private strikePillar(builder: PlayerRuntime, ability: AbilityDef): boolean {
    const pillar = this.pillarToStrike(builder, ability);
    if (!pillar) return false;
    if (!builder.isReady(ability.id, this.time)) this.sendError(builder, "cooldown");
    else if (this.time < builder.globalReadyAt) builder.queuedAfterGlobal = ability.id;
    else if (!this.springHoldUp(builder)) {
      this.noteAction(builder);
      this.startGlobalCooldown(builder);
      this.startCooldown(builder, ability.id, ability.cooldown);
      builder.lastStrikeAt = this.time;
      builder.state.facing = facingTowards(builder.state, middleOf(pillar.line));
      const struck: AbilityUsedEvent = { casterId: builder.id, abilityId: ability.id, targetId: builder.id };
      this.out.broadcast("ability", struck);
      this.fellAtHand(builder);
    }
    return true;
  }

  // The enemies each of his team's pillars relays the tremor to (radius: from its stone).
  private nearPillars(builder: PlayerRuntime, radius: number): PlayerRuntime[] {
    const pillars = this.pillarsOf(builder.state.team);
    return [...this.players.values()].filter((p) => p.alive && this.areEnemies(builder, p) && !untouchable(builder, p) && pillars.some((w) => distance(middleOf(w.line), p.state) <= radius + w.line.half));
  }

  private rideCart(rider: PlayerRuntime, effect: Extract<AbilityEffect, { type: "minecart" }>, abilityId: string) {
    const angle = rider.aim?.angle ?? rider.state.facing;
    this.startForced(rider, { kind: "cart", height: 0, direction: forwardOf(angle), duration: CART.longest, progress: (elapsed) => elapsed * effect.speed, sourceId: rider.id, abilityId, wallStun: 0 });
    // (The cart is there as soon as he casts it.)
    rider.cart = { effect, struck: new Set(), startedAt: Math.max(rider.castStartedAt, this.time - 1), steady: false };
    rider.state.facing = angle;
  }

  // Straight on, whatever he suffers meanwhile, until something stops it.
  private rollCart(rider: PlayerRuntime, cart: NonNullable<PlayerRuntime["cart"]>, dt: number) {
    const move = rider.forced!;
    const { state } = rider;
    const { effect, struck } = cart;
    const from = { x: state.x, z: state.z };
    move.elapsed += dt;
    const step = effect.speed * dt;
    let next = stepMovement(state, move.direction, dt, step / (MOVE_SPEED * dt));
    let wall: IceWall | undefined;
    for (const standing of this.iceWalls) {
      if (!wallHolds(standing, state.team)) continue;
      const held = holdBehindWalls(state, next, [standing.line], PLAYER_RADIUS);
      if (distance(held, next) > 1e-3) wall = standing;
      next = held;
    }
    // (Through the enemies, their golem and their mirrors; not through the mirrors of his own team.)
    next = stopAtBodies(state, next, this.bodies.filter((unit) => unit.alive && isMirror(unit) && !this.areEnemies(unit, rider)).map(({ state: at }) => ({ x: at.x, z: at.z, radius: MIRROR_RADIUS })));
    if (this.confine) next = this.confine(rider, next);
    const ahead = (next.x - from.x) * move.direction.x + (next.z - from.z) * move.direction.z;
    Object.assign(state, { x: next.x, z: next.z });
    for (const enemy of [...this.players.values()]) {
      if (!enemy.alive || struck.has(enemy.id) || !this.areEnemies(rider, enemy)) continue;
      if (distanceToStretch(enemy.state, from, next) > effect.radius || !this.sees(next, enemy.state)) continue;
      // (Scattered into bats, she lets it through, like a Charge.)
      if (untouchable(rider, enemy)) {
        this.dodge(enemy, rider);
        continue;
      }
      struck.add(enemy.id);
      enemy.lastEngagedAt = this.time;
      if (this.parried(rider, enemy, move.abilityId, effect.damage)) continue;
      const casting = !!enemy.state.castAbility;
      this.dealDamage(rider, enemy, effect.damage, move.abilityId, { avoidanceDone: true });
      if (!enemy.alive) continue;
      // To the side it was on.
      const { x, z } = move.direction;
      const side = (enemy.state.x - from.x) * z - (enemy.state.z - from.z) * x >= 0 ? 1 : -1;
      const arc = { distance: effect.aside, height: CART.height, airTime: CART.airTime };
      this.startForced(enemy, { kind: "knockback", height: arc.height, direction: { x: z * side, z: -x * side }, duration: arc.airTime, progress: (elapsed) => knockbackArc(arc, elapsed).travelled, sourceId: rider.id, abilityId: move.abilityId, wallStun: 0 });
      if (casting && !enemy.state.castAbility && !cart.steady) this.rewardTiming(rider, getAbility(move.abilityId)!, enemy);
    }
    // (Her umbrellas may have sent him to his death.)
    if (rider.alive && (ahead < step * FORCED_BLOCKED_SHARE || move.elapsed >= move.duration)) {
      this.crashCart(rider, cart, move.abilityId);
      this.rewardBarrier(rider, wall, cart.startedAt);
    }
  }

  // What an enemy raised across the way of a Charge (or of a minecart) since it started stopped it: at the right moment.
  private rewardBarrier(stopped: PlayerRuntime, wall: IceWall | undefined, startedAt: number) {
    const raiser = this.players.get(wall?.casterId ?? "");
    if (!wall || !raiser || wall.raisedAt < startedAt || !this.areEnemies(raiser, stopped)) return;
    const abilityId = { ice: "iceWall", net: "net", rift: "rift" }[wall.kind as string];
    if (abilityId) {
      // (Once for each: stopping a second one, it would refund the next, already raised.)
      this.rewardTiming(raiser, getAbility(abilityId)!, stopped, !wall.refunded);
      wall.refunded = true;
    } else if (wall.kind === "pillar") this.rewardPillar(raiser, wall, stopped, "charge");
  }

  private crashCart(rider: PlayerRuntime, { effect: { impact }, steady }: NonNullable<PlayerRuntime["cart"]>, abilityId: string) {
    this.endForced(rider);
    const at = { x: rider.state.x, z: rider.state.z };
    const crash: AbilityUsedEvent = { casterId: rider.id, abilityId: "minecartCrash", targetId: rider.id };
    this.out.broadcast("ability", crash);
    for (const enemy of [...this.players.values()]) {
      if (!enemy.alive || !this.areEnemies(rider, enemy) || untouchable(rider, enemy) || distance(at, enemy.state) > impact.radius || !this.sees(at, enemy.state)) continue;
      enemy.lastEngagedAt = this.time;
      if (this.parried(rider, enemy, abilityId, impact.damage, { glint: false })) continue;
      this.dealDamage(rider, enemy, impact.damage, abilityId, { avoidanceDone: true });
      if (enemy.alive) this.applyControl(rider, enemy, "stun", impact.stun, abilityId);
    }
    if (!rider.alive) return;
    this.dealDamage(rider, rider, impact.damage, abilityId, { avoidanceDone: true });
    if (rider.alive && !steady) this.applyControl(rider, rider, "stun", impact.stun, abilityId);
  }

  // --- More for the Necromancer (2027-01-01): Consumption, the Bale Link (her specters: see combat/Summons.ts) ---

  // Its greatest life goes down second by second; its life never goes over it.
  private wither(player: PlayerRuntime, effect: ActiveEffect) {
    if (!WITHER) return;
    const elapsed = Math.min(WITHER.over, Math.floor(effect.duration - effect.remaining + 1e-6));
    const whole = player.state.maxHp + effect.value;
    const gone = Math.round((whole * WITHER.share * elapsed) / WITHER.over);
    if (gone === effect.value) return;
    effect.value = gone;
    effect.view.value = gone;
    player.state.maxHp = whole - gone;
    player.state.hp = Math.min(player.state.hp, player.state.maxHp);
  }

  private linkHolds(bound: PlayerRuntime, link: ActiveEffect): boolean {
    const source = this.players.get(link.sourceId);
    return !!source?.alive && !!BALE_LINK && distance(source.state, bound.state) <= BALE_LINK.reach;
  }

  private boundTo(source: PlayerRuntime): PlayerRuntime | undefined {
    for (const p of this.players.values()) if (p.alive && p.effects.some((e) => e.kind === "baleLink" && e.sourceId === source.id)) return p;
    return undefined;
  }

  // --- More for the Mirage (2027-01-01): her vanishing, her ricochet, her tornado ---

  private unveil(player: PlayerRuntime) {
    const veil = player.getEffect("vanished");
    if (veil) removeEffect(player, veil);
  }

  // On to the nearest enemy not struck yet, the fighters before what they summoned.
  private bounce(caster: PlayerRuntime, last: PlayerRuntime, effect: Extract<AbilityEffect, { type: "ricochet" }>, struck: Set<string>, abilityId: string) {
    const amount = effect.amounts[struck.size - 1];
    if (amount === undefined) return;
    const from = { x: last.state.x, z: last.state.z };
    const rank = (p: PlayerRuntime) => distance(from, p.state) + (p.owner ? effect.reach : 0);
    const [next] = [...this.players.values()]
      .filter((p) => p.alive && !struck.has(p.id) && this.areEnemies(caster, p) && !untouchable(caster, p) && !p.has("vanished") && distance(from, p.state) <= effect.reach && this.sees(from, p.state))
      .sort((a, b) => rank(a) - rank(b));
    if (!next) return;
    struck.add(next.id);
    const hop: AbilityUsedEvent = { casterId: last.id, abilityId: "ricochetBounce", targetId: next.id };
    this.out.broadcast("ability", hop);
    this.pending.push({
      at: this.time + autoShotFlight(distance(from, next.state), MARKSMAN_SHOT_SPEED),
      way: { leaves: this.time, abilityId, from, at: null },
      casterId: caster.id,
      targetId: next.id,
      run: (shooter, hit) => {
        if (!this.sees(from, hit.state) || untouchable(shooter, hit)) return;
        hit.lastEngagedAt = this.time;
        if (this.parried(shooter, hit, abilityId, amount, { from, glint: false })) return;
        this.bounce(shooter, hit, effect, struck, abilityId);
        this.dealDamage(shooter, hit, amount, abilityId);
      },
    });
  }

  private keepTornadoes(tornadoes: Tornado[]) {
    this.tornadoes = tornadoes;
    this.out.tornadoes?.(tornadoes);
  }

  get whirling(): readonly Tornado[] {
    return this.tornadoes;
  }

  private raiseTornado(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "tornado" }>) {
    const way = caster.aim?.angle ?? caster.state.facing;
    this.keepTornadoes([
      ...this.tornadoes,
      { id: ++this.tornadoSeq, casterId: caster.id, team: caster.state.team, x: caster.state.x, z: caster.state.z, way, angle: way, turnsAt: this.time + TORNADO.keeps, until: this.time + effect.duration, hurts: new Map(), effect },
    ]);
  }

  // They wander on, over what the fighters raised; the decor turns them away.
  private updateTornadoes(dt: number) {
    if (!this.tornadoes.length) return;
    const left = this.tornadoes.filter((t) => t.until > this.time);
    for (const tornado of left) {
      const { effect } = tornado;
      if (this.time >= tornado.turnsAt) {
        tornado.angle = tornado.way + (this.random() * 2 - 1) * effect.wander;
        tornado.turnsAt = this.time + TORNADO.keeps;
      }
      const way = forwardOf(tornado.angle);
      const step = effect.speed * dt;
      const next = ARENA.move(tornado, { x: tornado.x + way.x * step, z: tornado.z + way.z * step }, TORNADO.body);
      if (Math.hypot(next.x - tornado.x, next.z - tornado.z) < step / 2) {
        tornado.way = tornado.angle = tornado.angle + (this.random() < 0.5 ? 1 : -1) * (Math.PI / 2 + this.random() * (Math.PI / 4));
        tornado.turnsAt = this.time + TORNADO.keeps;
      }
      Object.assign(tornado, { x: next.x, z: next.z });
      const caster = this.players.get(tornado.casterId);
      if (!caster) continue;
      for (const enemy of [...this.players.values()]) {
        if (!enemy.alive || !this.areEnemies(caster, enemy) || untouchable(caster, enemy) || distance(tornado, enemy.state) > effect.radius) continue;
        if (this.time < (tornado.hurts.get(enemy.id) ?? 0) - 1e-6 || !hasLineOfSight(tornado, enemy.state)) continue;
        tornado.hurts.set(enemy.id, this.time + TORNADO.beat);
        enemy.lastEngagedAt = this.time;
        this.dealDamage(caster, enemy, effect.amount * TORNADO.beat, "sandTornado", { dot: true });
        if (!enemy.alive || isPlanted(enemy)) continue;
        this.applySnare(caster, enemy, effect.slow, TORNADO.holds, "sandTornado");
        const sight = enemy.getEffect("nearSight");
        if (!sight || sight.remaining < TORNADO.holds) addEffect(enemy, "nearSight", TORNADO.holds, caster.id);
      }
    }
    // (She may have died of her own sand sent back: hers are gone already.)
    this.keepTornadoes(left.filter((t) => this.tornadoes.includes(t)));
  }

  // --- More for the Nightrunner (2027-01-01): Hands Up, his traps, his raven ---

  // At gunpoint, it was about to act: the action is cut, and the shot goes off. True: it was.
  private springHoldUp(player: PlayerRuntime): boolean {
    const held = player.getEffect("heldUp");
    if (!held || !HOLD_UP) return false;
    removeEffect(player, held);
    const gunman = this.players.get(held.sourceId);
    if (!gunman?.alive) return false;
    if (player.state.castAbility) this.interrupt(player, "cc");
    player.state.queuedAbility = "";
    player.queuedAfterGlobal = "";
    player.swingTimer = Math.max(player.swingTimer, player.classDef.autoAttack.interval);
    this.startGlobalCooldown(player);
    this.unveil(player);
    const shot: AbilityUsedEvent = { casterId: gunman.id, abilityId: "handsUpShot", targetId: player.id };
    this.out.broadcast("ability", shot);
    this.dealDamage(gunman, player, HOLD_UP.amount, "handsUp");
    return true;
  }

  private keepTraps(traps: Trap[]) {
    this.traps = traps;
    this.out.traps?.(traps);
  }

  get laidTraps(): readonly Trap[] {
    return this.traps;
  }

  // by: when it is to be laid (pressed during the global cooldown, it waits for its end).
  trapRefusal(caster: PlayerRuntime, ability: AbilityDef, by = this.time): "trapsLaid" | "cooldown" | null {
    const laid = this.traps.filter((t) => t.casterId === caster.id).length;
    if (laid >= (trapOf(ability)?.count ?? Infinity)) return "trapsLaid";
    return storeReadyAt(ability, caster.cooldowns.get(ability.id) ?? -Infinity, laid) > by ? "cooldown" : null;
  }

  private layTrap(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "trap" }>) {
    const { at } = this.spotAimed(caster, effect.reach);
    const spot = ARENA.move(caster.state, pushOutOfWalls(at, this.wallLines, NET_FOOT), NET_FOOT);
    this.keepTraps([...this.traps, { id: ++this.trapSeq, casterId: caster.id, team: caster.state.team, x: spot.x, z: spot.z, armedAt: this.time + effect.arms, effect }]);
  }

  // The first enemy to walk on one: whoever flies over it, or is carried over it, does not.
  private updateTraps() {
    for (const trap of this.traps) {
      // (Gone meanwhile: its master fell as the one before snapped.)
      if (trap.armedAt > this.time || !this.traps.includes(trap)) continue;
      const caster = this.players.get(trap.casterId);
      const walks = (p: PlayerRuntime) => p.alive && p.state.team !== trap.team && !p.forced && !p.has("batSwarm") && !p.has("root") && (!p.owner || isGolem(p));
      // (Rooted, it walks on nothing: two side by side do not snap together, the second would free it from the first.)
      // (A Charge covers 2 m at once.)
      const caught = [...this.players.values()].find((p) => walks(p) && distanceToStretch(trap, this.tickStart.get(p.id) ?? p.state, p.state) <= trap.effect.radius);
      if (!caster || !caught) continue;
      this.keepTraps(this.traps.filter((t) => t !== trap));
      const snap: AbilityUsedEvent = { casterId: caster.id, abilityId: "wolfTrapSnap", targetId: caught.id };
      this.out.broadcast("ability", snap);
      this.startCooldown(caster, "wolfTrap", getAbility("wolfTrap")!.cooldown);
      caught.lastEngagedAt = this.time;
      // (First its teeth: a wound would free it.)
      this.dealDamage(caster, caught, trap.effect.damage, "wolfTrap");
      if (caught.alive) this.applyControl(caster, caught, "root", trap.effect.root, "wolfTrap");
    }
  }

  // --- The shop (see shared/shop.ts) ---

  // Gloves: one basic attack in a few strikes double.
  private strikesDouble(attacker: PlayerRuntime): boolean {
    if (attacker.jewel !== "gloves") return false;
    attacker.gloveHits = (attacker.gloveHits + 1) % SHOP.gloves;
    return attacker.gloveHits === 0;
  }

  // True if the potion was drunk; otherwise the player is told why it stays in their pocket.
  drink(id: string, item: string): boolean {
    const player = this.players.get(id);
    if (!player?.alive) return false;
    const refuse = (code: GameErrorCode) => {
      this.sendError(player, code);
      return false;
    };
    if (item === "salts") {
      const held = player.effects.filter((e) => SALTS_FREE.includes(e.kind));
      if (!held.length) return refuse("notHeld");
      for (const effect of held) removeEffect(player, effect);
      player.flight = null;
    } else {
      // (Only the salts are taken under a control.)
      if (player.incapacitated) return refuse("incapacitated");
      if (item === "antidote") {
        const ills = player.effects.filter((e) => AFFLICTIONS.includes(e.kind));
        if (!ills.length) return refuse("nothingToCure");
        for (const effect of ills) removeEffect(player, effect);
      } else if (item === "lifePotion") {
        if (player.state.hp >= player.state.maxHp) return refuse("fullLife");
        this.restoreHp(player, player, player.state.maxHp * SHOP.life, item);
      } else return false;
    }
    const used: AbilityUsedEvent = { casterId: id, abilityId: item, targetId: id };
    this.out.broadcast("ability", used);
    return true;
  }

  // Someone in the first row of this player's camp throws it there; they may be dead. True if it was thrown.
  throwFromCrowd(id: string, item: "stone" | "banana", at: Position): boolean {
    const player = this.players.get(id);
    if (!player) return false;
    const { team } = player.state;
    if (!crowdReaches(team, at) || ARENA.blocked(at, 0)) {
      this.sendError(player, "crowdReach");
      return false;
    }
    const to = { x: at.x, z: at.z };
    const { flight } = SHOP[item];
    const thrown: CrowdThrow = { item, team, playerId: id, from: crowdSeat(team, to), to, flight };
    this.out.broadcast("crowdThrow", thrown);
    if (item === "stone") this.stones = [...this.stones.filter((s) => s.lands > this.time), { team, to, lands: this.time + flight }];
    this.pending.push({
      at: this.time + flight,
      casterId: id,
      targetId: null,
      run: (thrower) => {
        if (item === "banana") return this.keepPeels([...this.peels, { id: ++this.peelSeq, throwerId: id, team, ...to }]);
        for (const enemy of this.players.values()) {
          if (!enemy.alive || !this.areEnemies(thrower, enemy) || untouchable(thrower, enemy)) continue;
          if (distance(enemy.state, to) <= SHOP.stone.radius) this.applyControl(thrower, enemy, "stun", SHOP.stone.stun, "stone");
        }
      },
    });
    return true;
  }

  // A stone of this team is on its way to this place.
  private stones: { team: number; to: Position; lands: number }[] = [];
  stoneComing(team: number, at: Position): boolean {
    return this.stones.some((s) => s.team === team && s.lands > this.time && distance(s.to, at) <= SHOP.stone.radius);
  }

  get peelsLaid(): readonly Peel[] {
    return this.peels;
  }

  private keepPeels(peels: Peel[]) {
    this.peels = peels;
    this.out.peels?.(peels);
  }

  // Whoever walks on one, of either camp, slides on the way they were going, then falls.
  private updatePeels() {
    for (const peel of this.peels) {
      const thrower = this.players.get(peel.throwerId);
      const from = (p: PlayerRuntime) => this.tickStart.get(p.id) ?? p.state;
      const walks = (p: PlayerRuntime) => p.alive && !p.forced && !p.has("batSwarm") && (!p.owner || isGolem(p)) && distance(from(p), p.state) > 1e-3;
      const caught = [...this.players.values()].find((p) => walks(p) && distanceToStretch(peel, from(p), p.state) <= SHOP.banana.radius);
      if (!caught) continue;
      this.keepPeels(this.peels.filter((p) => p !== peel));
      const start = from(caught);
      const gap = distance(start, caught.state);
      const { slide, slideTime, down } = SHOP.banana;
      const slip: AbilityUsedEvent = { casterId: peel.throwerId, abilityId: "bananaSlip", targetId: caught.id };
      this.out.broadcast("ability", slip);
      caught.lastEngagedAt = this.time;
      this.startForced(caught, {
        kind: "slip",
        height: 0,
        direction: { x: (caught.state.x - start.x) / gap, z: (caught.state.z - start.z) / gap },
        duration: slideTime,
        // (Slower and slower.)
        progress: (elapsed) => slide * (1 - (1 - elapsed / slideTime) ** 2),
        sourceId: peel.throwerId,
        abilityId: "banana",
        wallStun: 0,
        onEnd: () => {
          if (caught.alive) this.applyControl(thrower ?? caught, caught, "stun", down, "banana");
        },
      });
    }
  }

  // It finds a shield on its victim: off with it, back to its master. True: it is done.
  private ravenSteals(victim: PlayerRuntime, raven: ActiveEffect): boolean {
    const thief = this.players.get(raven.sourceId);
    const shield = victim.getEffect("divineShield") ?? victim.getEffect("bubble");
    if (!thief?.alive || !shield) return false;
    const kind = shield.kind as "divineShield" | "bubble";
    const { value, remaining } = shield;
    removeEffect(victim, shield);
    removeEffect(victim, raven);
    const theft: AbilityUsedEvent = { casterId: thief.id, abilityId: "ravenTheft", targetId: victim.id };
    this.out.broadcast("ability", theft);
    // (Two shields do not add up: the bigger one stays.)
    const own = thief.getEffect("divineShield") ?? thief.getEffect("bubble");
    if (own && own.value >= value) return true;
    if (own) removeEffect(thief, own);
    addEffect(thief, kind, remaining, thief.id, { value });
    this.emit({ kind: "buff", sourceId: thief.id, targetId: thief.id, abilityId: raven.ticks?.abilityId ?? "thievingRaven", detail: kind });
    return true;
  }

  // Provocation : la cible s'arrête net, son incantation est interrompue, son attaque s'arrête et elle se tourne vers
  // le Gardien ; pendant la durée, elle inflige moins de dégâts à tout autre que lui (voir dealDamage).
  private applyTaunt(caster: PlayerRuntime, target: PlayerRuntime, duration: number, abilityId: string) {
    addEffect(target, "taunted", duration, caster.id);
    addEffect(target, "halted", TAUNT_HALT_DURATION, caster.id);
    if (target.state.castAbility && !target.castProtected) this.interrupt(target, "taunt");
    target.state.attacking = false;
    target.state.queuedAbility = "";
    target.state.lock = "";
    target.state.facing = facingTowards(target.state, caster.state);
    this.emit({ kind: "taunt", sourceId: caster.id, targetId: target.id, abilityId });
  }

  // --- Utilitaires ---

  // Recharge d'une compétence, annoncée au joueur pour sa barre.
  private startCooldown(player: PlayerRuntime, abilityId: string, duration: number) {
    const ability = getAbility(abilityId);
    if (ability?.charges) {
      // One use less: the last to come back does so a cooldown later (see chargesLeft).
      const waiting = (ability.charges - 1) * duration;
      const whole = Math.max(this.time, (player.cooldowns.get(abilityId) ?? -Infinity) + waiting) + duration;
      const readyAt = whole - waiting;
      player.cooldowns.set(abilityId, readyAt);
      const left = chargesLeft(ability, readyAt, this.time);
      const charged: CooldownEvent = { abilityId, duration: Math.max(0, readyAt - this.time), charges: { left, next: whole - this.time - (ability.charges - left - 1) * duration } };
      return this.out.sendTo(player.id, "cooldown", charged);
    }
    player.cooldowns.set(abilityId, this.time + duration);
    const event: CooldownEvent = { abilityId, duration };
    this.out.sendTo(player.id, "cooldown", event);
  }

  // Cooldowns hastened (Second Wind): the bar of the player is told where they are now, at most every
  // COOLDOWN_RESYNC seconds.
  private resyncCooldowns(player: PlayerRuntime, force = false) {
    if (!force && this.time - player.cooldownsSentAt < COOLDOWN_RESYNC) return;
    player.cooldownsSentAt = this.time;
    for (const [abilityId, own] of player.cooldowns) {
      // The global cooldown is shown in the same dial.
      const readyAt = Math.max(own, player.globalReadyAt);
      if (readyAt <= this.time) continue;
      const event: CooldownEvent = { abilityId, duration: readyAt - this.time, resync: true };
      this.out.sendTo(player.id, "cooldown", event);
    }
  }

  // End of the match: nothing goes on. Casts, charges and songs stop (the state stays frozen afterwards: a cast left running
  // would keep its gesture and sounds restarting on the clients, its elapsed time no longer moving).
  stopActions() {
    for (const player of this.players.values()) {
      if (player.state.castAbility) this.endCast(player);
      if (player.charge) this.stopCharge(player);
      this.endForced(player);
      this.closeBlock(player);
      player.state.song = "";
      // (Effects no longer run out during the pause: the Blade would stay a flock of bats, the frightened would run on.)
      for (const effect of [...player.effects]) if (effect.kind === "batSwarm" || effect.kind === "parasol" || effect.kind === "feared" || effect.kind === "vanished" || effect.kind === "heldUp" || effect.kind === "raven" || effect.kind === "baleLink") removeEffect(player, effect);
      player.flight = null;
      player.swarm = null;
    }
    this.pending = [];
    this.thrown = [];
    this.keepPeels([]);
  }

  // The bar of the cast goes back, a little less at each hit of the same cast (see castPushback).
  private pushBack(caster: PlayerRuntime) {
    caster.state.castElapsed = Math.max(0, caster.state.castElapsed - castPushback(caster.castPushbacks));
    caster.castPushbacks++;
  }

  private interrupt(caster: PlayerRuntime, reason: InterruptReason) {
    const event: InterruptEvent = { casterId: caster.id, abilityId: caster.state.castAbility, reason };
    this.endCast(caster);
    this.out.broadcast("interrupt", event);
  }

  private endCast(caster: PlayerRuntime) {
    caster.state.castAbility = "";
    caster.state.castElapsed = 0;
    caster.state.castDuration = 0;
    caster.castTargetId = null;
    caster.state.castTarget = "";
    caster.castProtected = false;
    caster.castPushbacks = 0;
  }

  private areEnemies(a: PlayerRuntime, b: PlayerRuntime): boolean {
    return areEnemies(a, b);
  }

  private emit(event: CombatEvent) {
    this.out.broadcast("combat", event);
  }

  // Le client affiche le texte dans la langue du joueur ; abilityId : compétence citée (ouverture d'un combo).
  private sendError(player: PlayerRuntime, code: GameErrorCode, abilityId?: string) {
    const message: GameErrorMessage = abilityId ? { code, abilityId } : { code };
    this.out.sendTo(player.id, "error", message);
  }
}

