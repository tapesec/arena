import {
  SHOP,
  ARENA_SIZE,
  COMBAT_RULES,
  GOLEM,
  MELEE_RANGE,
  NO_INPUT,
  MOVE_SPEED,
  normalizeAngle,
  PLAYER_RADIUS,
  type GroundAim,
  directionToInput,
  distance,
  getAbility,
  hasClearPath,
  isInsideObstacle,
  isOffensive,
  outOfNet,
  quickenable,
  type ClassId,
  type MatchPhase,
  type MoveInput,
  type Position,
  type WallLine,
} from "@arena/shared";
import type { CombatSystem, IceWall } from "../CombatSystem";
import type { PlayerRuntime } from "../PlayerRuntime";
import type { Pathfinder } from "./Pathfinder";
import { onTheRun, pursuitPoint } from "./pursuit";
import { untouchable } from "../combat/targeting";

// Ce qu'un bot sait de la partie.
export interface BotWorld {
  phase: MatchPhase;
  players: Map<string, PlayerRuntime>;
}

export const CASTER_CLASSES: ClassId[] = ["arcaniste", "pretre", "barde", "necromancien"];
const MELEE_CLASSES: ClassId[] = ["lame", "gardien", "batisseur"];
// Combattant au contact, ou lanceur de sorts.
export const isMelee = (p: PlayerRuntime): boolean => MELEE_CLASSES.includes(p.classDef.id);
export const isCaster = (p: PlayerRuntime): boolean => CASTER_CLASSES.includes(p.classDef.id);
// Strikes from afar: the casters, and the Marksman.
export const isRanged = (p: PlayerRuntime): boolean => isCaster(p) || p.classDef.id === "tireur";

// Fréquence des décisions (le déplacement, lui, est ajusté à chaque tick).
const THINK_INTERVAL = 0.25;
// However clumsy a bot (errors above 1), it still thinks some of the time and picks the right target some of the time
// (at errors 1, the editor's own values, capped as before).
const HESITATION_MAX = 0.75;
export const WRONG_TARGET_MAX = 0.6;
function errorChance(base: number, errors: number, cap: number): number {
  return Math.min(errors > 1 ? cap : 0.9, base * errors);
}
// Pursuit (see pursuit.ts): a target moving faster than this (m/s) is on the run; closer than PURSUIT_MIN_GAP (m),
// the bot simply closes in; other melee allies chasing it count when within PURSUIT_TEAM_RANGE (m) of it.
const PURSUIT_MIN_SPEED = 2;
const PURSUIT_MIN_GAP = 4;
const PURSUIT_TEAM_RANGE = 18;
// Smoothing of the speeds read from positions (share of the new reading).
const MOTION_SMOOTHING = 0.5;
// Pursuit: another melee ally must be this much closer to the target (m) to take over the chase (no swapping of roles
// between two chasers side by side).
const CHASER_MARGIN = 2;
// Recalcul régulier du chemin, la destination pouvant bouger (cible en mouvement).
const REPATH_INTERVAL = 1;
const NO_WALLS: readonly WallLine[] = [];
// Distance à partir de laquelle un point de passage est considéré comme atteint.
const WAYPOINT_REACHED = 0.6;
// Temps sans avancer avant de considérer le bot comme bloqué et de recalculer son chemin.
const STUCK_TIME = 1;
// Distance parcourue à chaque décision de fuite.
const FLEE_DISTANCE = 8;
// Distance aux bords de l'arène en dessous de laquelle on évite de fuir.
const EDGE_MARGIN = 10;
// Fuite : distance au reste du groupe (m) au-delà de laquelle le fuyard est attiré vers lui.
const FLEE_REGROUP_DISTANCE = 12;
// Angles essayés (en degrés) si la direction de fuite idéale est bloquée.
const FLEE_ANGLES = [0, 30, -30, 60, -60, 90, -90, 120, -120];

// Erreur humaine : les bots ne sont pas des machines parfaites. Modifiable (les tests la coupent).
// Réglée dans l'éditeur (onglet Mode de jeu, « Imperfections des bots »).
export const HUMAN_ERRORS = {
  enabled: true,
  // Délai (en secondes) avant de remarquer un ennemi qui vient d'apparaître.
  // Lus dans les règles à chaque usage : la simulation peut les changer après le chargement.
  get reactionMin() {
    return Math.min(COMBAT_RULES.botReactionMin, COMBAT_RULES.botReactionMax);
  },
  get reactionMax() {
    return Math.max(COMBAT_RULES.botReactionMin, COMBAT_RULES.botReactionMax);
  },
  // Probabilité de laisser passer une décision : hésitation, distraction. Retarde tout,
  // y compris les soins, la fuite et les interruptions.
  get hesitation() {
    return COMBAT_RULES.botHesitation / 100;
  },
  // Probabilité, en choisissant une nouvelle cible, de prendre un ennemi au hasard plutôt que le meilleur.
  get wrongTarget() {
    return COMBAT_RULES.botWrongTarget / 100;
  },
};

// Décision par scores (décidée le 2026-12-08, voir skirmishBots.ts) : une action possible, sa note (0 à
// 100) et ce qu'elle fait. act retourne faux si elle n'a rien pu faire (sort pas prêt, acculé…) : la suivante est
// alors essayée. urgent : une hésitation ne la retarde pas (soin vital, fuite).
export interface Choice {
  name: string;
  score: number;
  urgent?: boolean;
  act: () => boolean | void;
}

// How far ahead of an enemy net a bot starts to go round it (m).
const NET_MINDED = 7;

// Base commune des bots : perception, utilisation des compétences et déplacements.
// Chaque classe définit son comportement dans think() (voir skirmishBots.ts).
// Un bot joue avec les mêmes commandes qu'un joueur : il ne fait que choisir quoi envoyer.
export abstract class BotBrain {
  protected world!: BotWorld;
  private destination: Position | null = null;
  private stopDistance = 0;
  private path: Position[] = [];
  // La dernière recherche n'a trouvé aucun chemin.
  private pathMissing = false;
  // The ice walls the path was worked out with.
  private pathWalls: readonly WallLine[] | null = null;
  private repathTimer = 0;
  // Décalage aléatoire pour que les bots ne réfléchissent pas tous au même moment.
  private thinkTimer = Math.random() * THINK_INTERVAL;
  private lastInput: MoveInput = NO_INPUT;
  private lastPosition: Position | null = null;
  private stuckTime = 0;
  // Instant (temps de la partie) à partir duquel chaque ennemi est remarqué.
  private noticedAt = new Map<string, number>();
  // How error-prone this bot is, against the rules of the game (1): reaction delays, hesitations and wrong targets are
  // multiplied by it (the 3v3 format makes the opponents of a newcomer clumsier, see SkirmishRoom).
  errors = 1;
  // How slowly it thinks (multiplies the time between its decisions; 1: every THINK_INTERVAL), and the chance that its
  // urgent decisions (interrupting, saving an ally, fleeing) still go through when it hesitates (1: always). Both lowered
  // for the clumsy opponents of the 3v3 format (SkirmishBotLevel).
  pace = 1;
  reflexes = 1;
  // Misjudgement of its scored decisions (0: none): each score is shifted at random by up to this many points, so a
  // clumsy bot sometimes picks a worse action (3v3 format, SkirmishBotLevel.misjudge).
  judgement = 0;

  constructor(
    readonly player: PlayerRuntime,
    protected combat: CombatSystem,
    private pathfinder: Pathfinder,
  ) {}

  update(dt: number, world: BotWorld) {
    if (!this.player.alive) {
      this.stop();
      this.thinkTimer -= dt;
      if (this.thinkTimer > 0) return;
      this.thinkTimer += THINK_INTERVAL * this.pace;
      this.world = world;
      this.updateNoticed();
      if (world.phase === "fighting" && !(HUMAN_ERRORS.enabled && Math.random() < errorChance(HUMAN_ERRORS.hesitation, this.errors, HESITATION_MAX))) this.thinkDead();
      return;
    }
    const rounding = !!this.netWay;
    this.lookForNets();
    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer += THINK_INTERVAL * this.pace;
      this.world = world;
      this.updateNoticed();
      this.trackMotion();
      if (world.phase === "preparation") this.prepare();
      else if (world.phase === "fighting") {
        // Hésitation : le bot continue ce qu'il faisait au lieu de réagir.
        if (!(HUMAN_ERRORS.enabled && Math.random() < errorChance(HUMAN_ERRORS.hesitation, this.errors, HESITATION_MAX))) this.think();
        // Hésitation : seules les urgences passent (décisions par scores), et pas toujours pour un bot maladroit, qui
        // est alors distrait jusqu'à sa prochaine décision (il lâche aussi son attaque automatique).
        else if (Math.random() < this.reflexes) this.thinkUrgent();
        else this.distract();
      } else this.stop();
    }
    // Every tick, not every decision: a teammate's fresh mez (or Ballad) must not be broken by the next bolt.
    if (this.world?.phase === "fighting") this.keepShooting();
    this.steer(dt);
    this.roundNets(rounding);
  }

  // Temps de réaction : un ennemi qui apparaît n'est pris en compte qu'après un court délai.
  private updateNoticed() {
    for (const id of this.noticedAt.keys()) {
      if (!this.world.players.has(id)) this.noticedAt.delete(id);
    }
    for (const id of this.world.players.keys()) {
      if (this.noticedAt.has(id)) continue;
      const delay = HUMAN_ERRORS.enabled
        ? (HUMAN_ERRORS.reactionMin + Math.random() * (HUMAN_ERRORS.reactionMax - HUMAN_ERRORS.reactionMin)) * this.errors
        : 0;
      this.noticedAt.set(id, this.combat.now + delay);
    }
  }

  // Every enemy will be noticed again after a reaction delay (3v3 format: a new round).
  protected forgetNoticed() {
    this.noticedAt.clear();
  }

  // Pendant la préparation, par défaut, on attend sans bouger.
  protected prepare() {
    this.stop();
  }

  // Pendant une hésitation : les urgences seulement.
  protected abstract thinkUrgent(): void;

  // Décision par scores : la mieux notée des actions possibles (note > 0), la suivante si elle n'a rien pu faire.
  // urgentOnly : pendant une hésitation, seulement les urgences.
  protected choose(choices: readonly (Choice | null | undefined | false | 0)[], urgentOnly = false) {
    const possible = choices.filter((c): c is Choice => !!c && c.score > 0 && (!urgentOnly || !!c.urgent));
    const judged = new Map(possible.map((c) => [c, c.score + (this.judgement > 0 ? (Math.random() * 2 - 1) * this.judgement : 0)]));
    possible.sort((a, b) => judged.get(b)! - judged.get(a)!);
    for (const choice of possible) {
      if (choice.act() !== false) return;
    }
  }

  protected abstract think(): void;
  // What it can still do once dead.
  protected thinkDead() {}

  // --- Perception ---

  protected get self(): PlayerRuntime {
    return this.player;
  }

  protected enemies(): PlayerRuntime[] {
    return [...this.world.players.values()].filter(
      (p) =>
        p.alive &&
        p.state.team !== this.player.state.team &&
        // Un ennemi qu'on ne peut pas toucher n'est pas une cible.
        !untouchable(this.player, p) &&
        !p.has("vanished") &&
        (this.noticedAt.get(p.id) ?? Infinity) <= this.combat.now,
    );
  }

  // Alliés vivants, soi-même compris.
  // (Not the units summoned by the team, the Arcanist's fire elementals: nobody guards or heals them.)
  protected allies(): PlayerRuntime[] {
    return [...this.world.players.values()].filter((p) => p.alive && !p.owner && p.state.team === this.player.state.team);
  }

  // Alliés vivants, sans soi-même.
  protected otherAllies(): PlayerRuntime[] {
    return this.allies().filter((p) => p !== this.player);
  }

  protected distanceTo(other: PlayerRuntime | Position): number {
    const pos = "state" in other ? other.state : other;
    return distance(this.player.state, pos);
  }

  protected nearest(players: PlayerRuntime[]): PlayerRuntime | undefined {
    let best: PlayerRuntime | undefined;
    let bestDistance = Infinity;
    for (const p of players) {
      const d = this.distanceTo(p);
      if (d < bestDistance) {
        bestDistance = d;
        best = p;
      }
    }
    return best;
  }

  protected get isCasting(): boolean {
    return this.player.state.castAbility !== "";
  }

  protected hpRatio(p: PlayerRuntime): number {
    return p.state.hp / p.state.maxHp;
  }

  // --- Actions ---

  // Tente d'utiliser une compétence (sur la cible donnée, ou sans cible). Retourne vrai si c'est parti.
  // aim: what an aimed ability is aimed at (the Ice Wall).
  protected tryUse(abilityId: string, target?: PlayerRuntime, aim: GroundAim | null = null): boolean {
    const ability = getAbility(abilityId);
    // Compétence absente de la barre (à débloquer) : rien à tenter, et la cible ne change pas.
    if (!ability || !this.player.classDef.abilities.includes(abilityId)) return false;
    // Global cooldown running: nothing would go off, and the target is kept.
    if (this.combat.now < this.player.globalReadyAt) return false;
    // On its way round a net: no cast, it would be cut at once.
    if (this.netWay && ability.castTime > 0 && !(quickenable(ability) && this.player.has("quickened"))) return false;
    if (target) this.combat.setTarget(this.player.id, target.id === this.player.id ? null : target.id);
    // Une compétence offensive exige de faire face à la cible.
    if (isOffensive(ability)) this.combat.faceTarget(this.player.id);
    if (!this.combat.canUse(this.player.id, abilityId, true)) return false;
    // Une incantation exige d'être immobile : on ne s'arrête que si elle va vraiment partir.
    if (ability.castTime > 0) this.stop();
    this.combat.useAbility(this.player.id, abilityId, false, aim);
    return true;
  }

  // Compétence instantanée lancée sur un autre que sa cible (Coup de pied, Garde, Provocation…) : le bot retrouve
  // ensuite sa cible, que la compétence soit partie ou non.
  protected useAside(abilityId: string, target: PlayerRuntime): boolean {
    const previous = this.player.targetId;
    const used = this.tryUse(abilityId, target);
    this.combat.setTarget(this.player.id, previous);
    return used;
  }

  // The ability is on this bot's bar (the 3v3 format reduces it to what the player has unlocked).
  protected has(abilityId: string): boolean {
    return this.player.classDef.abilities.includes(abilityId);
  }

  protected isReady(abilityId: string): boolean {
    return this.player.isReady(abilityId, this.combat.now);
  }

  // Caster: its ranged basic attack (a bolt, see ClassDef.autoAttack) stays on at the enemy it targets, wherever it
  // goes; it is cut on a mezzed target or a toad, which a bolt would free (as a player would), and not turned on under its
  // Rhythmic Ballad, which any action would end. The server holds it during casts and the global cooldown.
  // It keeps its weapon still (see SkirmishBot).
  protected holdsFire(): boolean {
    return false;
  }

  private keepShooting() {
    if (this.holdsFire()) {
      if (this.player.state.attacking) this.combat.stopAttack(this.player.id);
      return;
    }
    if (!this.player.classDef.autoAttack.range || this.distracted()) return;
    const target = this.player.targetId ? this.world.players.get(this.player.targetId) : undefined;
    const enemy = !!target?.alive && target.state.team !== this.player.state.team;
    // (The last enemy standing is struck even as a toad: see SkirmishBot.enemies.)
    const spared = target?.has("toad") && !this.enemies().includes(target);
    const wanted = enemy && !target!.has("mez") && !spared && !this.player.has("ballad");
    if (wanted && !this.player.state.attacking) this.combat.attack(this.player.id);
    else if (!wanted && enemy && this.player.state.attacking) this.combat.stopAttack(this.player.id);
  }

  // Distracted (a clumsy bot missing even an urgency): its auto-attack stops, as a player who lost the thread; a caster's
  // bolt resumes at its next decision, a melee swing only when it decides again to strike (a full decision).
  private distractedUntil = -Infinity;
  private distract() {
    this.distractedUntil = this.combat.now + THINK_INTERVAL * this.pace;
    if (this.player.state.attacking) this.combat.stopAttack(this.player.id);
  }
  private distracted() {
    return this.combat.now < this.distractedUntil;
  }

  // Rejoint la cible au corps à corps et active l'attaque automatique.
  protected meleeAttack(target: PlayerRuntime) {
    this.combat.setTarget(this.player.id, target.id);
    if (this.distanceTo(target) > MELEE_RANGE - 0.5) {
      const lead = this.pursuit(target);
      if (lead) this.moveTo(lead, 0.5);
      else this.moveTo(target.state, MELEE_RANGE - 1);
    } else {
      this.stop();
      this.combat.faceTarget(this.player.id);
    }
    if (!this.player.state.attacking) this.combat.attack(this.player.id);
  }

  // Speeds of the players, read from their positions from one decision to the next (as a player sees them
  // move: not from their keys).
  private motion = new Map<string, { x: number; z: number; at: number; vx: number; vz: number; turn: number }>();
  private trackMotion() {
    const now = this.combat.now;
    for (const p of this.world.players.values()) {
      if (!p.alive) {
        this.motion.delete(p.id);
        continue;
      }
      const last = this.motion.get(p.id);
      const dt = last ? now - last.at : 0;
      if (!last || dt > 1) {
        this.motion.set(p.id, { x: p.state.x, z: p.state.z, at: now, vx: 0, vz: 0, turn: 0 });
        continue;
      }
      if (dt < 0.1) continue;
      const vx = (p.state.x - last.x) / dt;
      const vz = (p.state.z - last.z) / dt;
      // A jump no runner makes (blink, leap, knockback, charge, back to the pen): read afresh from here, not smoothed in.
      if (Math.hypot(vx, vz) > MOVE_SPEED * 1.5) {
        this.motion.set(p.id, { x: p.state.x, z: p.state.z, at: now, vx: 0, vz: 0, turn: 0 });
        continue;
      }
      // Turn: how much its heading changed since the last reading (when it moved both times).
      const moving = Math.hypot(vx, vz) > 1 && Math.hypot(last.vx, last.vz) > 1;
      const turn = moving ? normalizeAngle(Math.atan2(vz, vx) - Math.atan2(last.vz, last.vx)) / dt : 0;
      this.motion.set(p.id, {
        x: p.state.x,
        z: p.state.z,
        at: now,
        vx: last.vx + (vx - last.vx) * MOTION_SMOOTHING,
        vz: last.vz + (vz - last.vz) * MOTION_SMOOTHING,
        turn: last.turn + (turn - last.turn) * MOTION_SMOOTHING,
      });
    }
  }

  // Where to run to catch a target on the run (see pursuit.ts): the melee ally nearest to it chases it, the others
  // cut its way; alone, a little ahead of it. None (null): the target stands, comes, or is close: straight at it.
  private pursuit(target: PlayerRuntime): Position | null {
    const seen = this.motion.get(target.id);
    if (!seen || this.distanceTo(target) < PURSUIT_MIN_GAP || this.player.immobilized) return null;
    const velocity = { x: seen.vx, z: seen.vz };
    const self = this.player.state;
    if (!onTheRun(self, target.state, velocity, PURSUIT_MIN_SPEED)) return null;
    const chasers = this.allies().filter(
      (a) => a.targetId === target.id && isMelee(a) && distance(a.state, target.state) <= PURSUIT_TEAM_RANGE,
    );
    // Beyond that range, the bot is no part of the chase yet: it closes in straight (every chaser sees the same group).
    if (distance(self, target.state) > PURSUIT_TEAM_RANGE) return null;
    if (!chasers.includes(this.player)) chasers.push(this.player);
    // The chaser: the nearest, unless within CHASER_MARGIN of another (then the first by id, so that both agree).
    const gap = (p: PlayerRuntime) => distance(p.state, target.state);
    const closest = Math.min(...chasers.map(gap));
    const chaser = chasers.filter((p) => gap(p) <= closest + CHASER_MARGIN).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    const role = chasers.length === 1 ? "alone" : chaser === this.player ? "chaser" : "cutter";
    if (role === "chaser") return null;
    const point = pursuitPoint(self, target.state, velocity, MOVE_SPEED, role, seen.turn);
    // A point behind a wall, a decor or the edge (a target running along it): a shorter lead, down to the target.
    for (const share of [1, 0.7, 0.45, 0.25]) {
      const lead = { x: target.state.x + (point.x - target.state.x) * share, z: target.state.z + (point.z - target.state.z) * share };
      if (!isInsideObstacle(lead, PLAYER_RADIUS) && this.pathfinder.walkable(lead)) return lead;
    }
    return null;
  }

  // S'éloigne des menaces, en se rapprochant si possible de ses alliés. Retourne faux si aucune direction n'est libre
  // (acculé contre un bord ou un obstacle).
  protected flee(threats: PlayerRuntime[]): boolean {
    // Rooté (ou contrôlé) : fuir ne mène nulle part, le bot agit sur place.
    if (this.player.immobilized) return false;
    const pos = this.player.state;
    let dx = 0;
    let dz = 0;
    for (const threat of threats) {
      const vx = pos.x - threat.state.x;
      const vz = pos.z - threat.state.z;
      const d = Math.max(0.5, Math.hypot(vx, vz));
      // Plus la menace est proche, plus elle pèse dans la direction de fuite.
      dx += vx / (d * d);
      dz += vz / (d * d);
    }
    let length = Math.hypot(dx, dz);
    if (length < 1e-6) return false;
    dx /= length;
    dz /= length;

    // Attirance vers le reste du groupe, qui pourra nous protéger.
    const others = this.otherAllies();
    if (others.length > 0) {
      const cx = others.reduce((sum, p) => sum + p.state.x, 0) / others.length;
      const cz = others.reduce((sum, p) => sum + p.state.z, 0) / others.length;
      const toGroup = Math.hypot(cx - pos.x, cz - pos.z);
      // Seulement une fois assez loin du groupe : attiré dès 4 m (ancien réglage),
      // un fuyard tournait autour d'un allié proche et revenait au contact de la mêlée.
      if (toGroup > FLEE_REGROUP_DISTANCE) {
        dx += ((cx - pos.x) / toGroup) * 0.8;
        dz += ((cz - pos.z) / toGroup) * 0.8;
        length = Math.hypot(dx, dz);
        if (length > 1e-6) {
          dx /= length;
          dz /= length;
        }
      }
    }

    // On essaie la direction idéale, puis des directions de plus en plus écartées, en évitant d'abord les bords de
    // l'arène où l'on finirait acculé ; si tout est refusé (combat près d'une zone de départ, proche du bord), on
    // accepte d'approcher du bord plutôt que de rester planté.
    for (const limit of [ARENA_SIZE / 2 - EDGE_MARGIN, ARENA_SIZE / 2 - 2]) {
      for (const degrees of FLEE_ANGLES) {
        const angle = (degrees * Math.PI) / 180;
        const rx = dx * Math.cos(angle) - dz * Math.sin(angle);
        const rz = dx * Math.sin(angle) + dz * Math.cos(angle);
        const point = { x: pos.x + rx * FLEE_DISTANCE, z: pos.z + rz * FLEE_DISTANCE };
        if (Math.abs(point.x) > limit || Math.abs(point.z) > limit) continue;
        if (isInsideObstacle(point, PLAYER_RADIUS + 0.3)) continue;
        this.moveTo(point, 0.5);
        return true;
      }
    }
    return false;
  }

  // Se rend à moins de stopDistance de la destination, en contournant les obstacles.
  protected moveTo(destination: Position, stopDistance: number) {
    const moved = !this.destination || distance(this.destination, destination) > 1.5;
    this.destination = { x: destination.x, z: destination.z };
    this.stopDistance = stopDistance;
    if (moved) this.repathTimer = 0;
  }

  protected stop() {
    this.destination = null;
    this.path = [];
    this.setInput(NO_INPUT);
  }

  // Flees and takes that heading at once, not at the end of the tick: what follows in the same decision (a teleport
  // the way the character moves) goes that way.
  protected fleeNow(threats: PlayerRuntime[]): boolean {
    if (!this.flee(threats)) return false;
    this.steer(0);
    return true;
  }

  private steer(dt: number) {
    if (!this.destination) return;
    const pos = this.player.state;
    if (distance(pos, this.destination) <= this.stopDistance) {
      this.stop();
      return;
    }

    this.repathTimer -= dt;
    // An ice wall raised or gone: another way. (Scattered into bats, a Blade goes over them.)
    const walls = this.player.has("batSwarm") ? NO_WALLS : this.combat.walls;
    if (walls !== this.pathWalls) {
      this.pathWalls = walls;
      // (Not all the bots in the same tick.)
      this.repathTimer = Math.min(this.repathTimer, Math.random() * 0.2);
    }
    // Sans chemin possible, on ne recherche pas à chaque tick (une recherche sans issue parcourt toute la grille) : on
    // avance tout droit et on réessaie au prochain recalcul.
    if (this.repathTimer <= 0 || (this.path.length === 0 && !this.pathMissing)) {
      const path = this.pathfinder.findPath(pos, this.destination, walls);
      this.path = path ?? [];
      this.pathMissing = !path;
      this.repathTimer = REPATH_INTERVAL;
    }
    // (Round the end of an ice wall, a waypoint is only reached once the way to the next one is clear.)
    while (
      this.path.length > 1 &&
      distance(pos, this.path[0]) < (this.pathfinder.pastWalls(pos, this.path[1], walls) ? WAYPOINT_REACHED : 0.15)
    )
      this.path.shift();

    const next = this.path[0] ?? this.destination;
    const dx = next.x - pos.x;
    const dz = next.z - pos.z;
    const length = Math.hypot(dx, dz);
    this.setInput(length > 1e-3 ? directionToInput(this.roundBodies({ x: dx / length, z: dz / length })) : NO_INPUT);
    this.detectStuck(dt);
  }

  // An enemy net coming: round its nearest end, whatever it was doing (it would be pushed away, and its cast cut). The way
  // is found before it decides anything, so that it does not start a cast only to cut it.
  private netWay: Position | null = null;
  private lookForNets() {
    const pos = this.player.state;
    const rounding = !!this.netWay;
    this.netWay = null;
    if (this.world?.phase !== "fighting" || this.player.immobilized) return;
    const clear = (to: Position, length: number) => {
      const at = { x: pos.x + to.x * length, z: pos.z + to.z * length };
      return this.safeAt(at) && this.pathfinder.pastWalls(pos, at, this.combat.walls) && hasClearPath(pos, at, PLAYER_RADIUS);
    };
    for (const net of this.combat.netsAgainst(this.player)) {
      if (!this.dodgesNet(net)) continue;
      // (Not one that falls before it gets there.)
      const { angle, speed } = net.walk!;
      const near = Math.min(NET_MINDED, speed * (net.until - this.combat.now) + net.line.half + PLAYER_RADIUS);
      this.netWay = outOfNet(pos, net.line, angle, near, rounding, clear);
      if (this.netWay) return;
    }
  }

  private roundNets(was: boolean) {
    // (Controlled or rooted since: nothing to round.)
    if (this.netWay && !this.player.immobilized) this.setInput(directionToInput(this.netWay));
    // (Standing until then: it stands again.)
    else if (was && !this.destination) this.setInput(NO_INPUT);
  }

  // Whether it may go there (3v3 format: inside the shrinking zone).
  protected safeAt(_at: Position): boolean {
    return true;
  }

  // Whether it sees this net coming in time.
  protected dodgesNet(_net: IceWall): boolean {
    return true;
  }

  // The banana peels it has seen.
  protected peels(): Position[] {
    return [];
  }

  // An enemy golem, or a mirror, right ahead: along its side rather than against it.
  // (A banana peel likewise.)
  private roundBodies(way: { x: number; z: number }): { x: number; z: number } {
    const pos = this.player.state;
    for (const body of [...this.combat.bodiesAgainst(this.player), ...this.peels().map(({ x, z }) => ({ x, z, radius: SHOP.banana.radius }))]) {
      const [x, z] = [body.x - pos.x, body.z - pos.z];
      const gap = Math.hypot(x, z);
      if (gap > (body.radius ?? GOLEM.radius) + PLAYER_RADIUS + 0.4 || gap < 1e-6 || (x * way.x + z * way.z) / gap < 0.2) continue;
      const side = z * way.x - x * way.z >= 0 ? 1 : -1;
      return { x: (side * z) / gap, z: (-side * x) / gap };
    }
    return way;
  }

  // Un bot qui n'avance plus alors qu'il essaie de bouger recalcule son chemin.
  private detectStuck(dt: number) {
    const pos = { x: this.player.state.x, z: this.player.state.z };
    const moving = this.lastInput !== NO_INPUT;
    if (moving && !this.player.immobilized && this.lastPosition && distance(pos, this.lastPosition) < 0.01) {
      this.stuckTime += dt;
      if (this.stuckTime > STUCK_TIME) {
        this.repathTimer = 0;
        this.stuckTime = 0;
      }
    } else {
      this.stuckTime = 0;
    }
    this.lastPosition = pos;
  }

  private setInput(input: MoveInput) {
    if (input === this.lastInput) return;
    this.lastInput = input;
    this.combat.setInput(this.player.id, input);
  }
}
