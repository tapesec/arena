// Bots of the 3v3 format (SkirmishRoom), decided 2026-12-19: the same decision by scores as the bots of the 8v8
// (BotBrain.choose: each possible action gets a note, the best one that can be done is done), with other notes. The
// strategy is simpler: wipe out the other team and keep one's own alive. Every bot reads the same team reading
// (skirmishReading.ts): the enemy the team strikes together, the ally in danger, and how much the team should press on
// rather than save (offense). Each note exists only if the ability behind it is on the bot's bar: a Guardian without
// Protective Leap cannot save an ally from afar and leans to the attack, a Priest without Light Step stands further
// back. Levels (see SkirmishBotLevel): the opponents of a newcomer are clumsier.
import { MELEE_RANGE, getAbility, guardZoneOf, hasLineOfSight, spellRange } from "@arena/shared";
import type { CombatSystem } from "../CombatSystem";
import type { PlayerRuntime } from "../PlayerRuntime";
import { BotBrain, isMelee } from "./BotBrain";
import type { Pathfinder } from "./Pathfinder";
import type { TeamReading } from "./skirmishReading";

// How well a bot plays. errors multiplies its reaction delays, hesitations and wrong targets (BotBrain.errors); focus
// is how often it strikes the team's target rather than the nearest enemy; care weighs its notes for saving an ally.
export interface SkirmishBotLevel {
  errors: number;
  focus: number;
  care: number;
}

export const SKIRMISH_BOT_LEVELS = {
  normal: { errors: 1, focus: 1, care: 1 },
  // Opponents of a newcomer: slower to react, often on the wrong target, late to save their own.
  easy: { errors: 2.5, focus: 0.4, care: 0.6 },
} satisfies Record<string, SkirmishBotLevel>;

// Shrinking zone of the round (see SkirmishRoom.updateShrink): a bot keeps this far inside its edge (meters).
const SHRINK_MARGIN = 3;
// Allies further than this from the bot (meters), with no enemy near: it rejoins them.
const REGROUP_DISTANCE = 12;
// Guardian: Protective Leap is worth it from this far (meters; closer, it walks).
const LEAP_MIN = 6;
// Distances from which the Guardian charges (m).
const CHARGE_REACH = { min: getAbility("charge")?.minRange ?? 10, max: getAbility("charge")?.range ?? 30 };
// Priest: distance kept from the enemies (meters), reach to heal and the distance it closes to when out of it.
const PRIEST_MIN_DISTANCE = 12;
const HEAL_REACH = 28;
const HEAL_APPROACH = 22;
// Priest: a melee enemy this close (meters), or a blow just taken, makes it step away.
const PRIEST_DANGER_RADIUS = 5;
// Priest: reach of Holy Shockwave around it (meters).
const SHOCKWAVE_RADIUS = getAbility("holyShockwave")?.radius ?? 5;
// Guardian: the zone of its Guard around it (meters), and how long after a melee blow an ally counts as struck
// (seconds).
const GUARD_RADIUS = guardZoneOf(getAbility("guard"))?.radius ?? 8;
const STRUCK_FOR = 1.5;
// Priest: an ally dying in less than this (seconds) is the one to heal first; one dying later can wait for Smite's
// fervour (the next heal then needs no cast).
const HEAL_URGENT = 5;
const HEAL_SOON = 12;

export function createSkirmishBrain(player: PlayerRuntime, combat: CombatSystem, pathfinder: Pathfinder): SkirmishBot {
  return player.classDef.id === "pretre" ? new SkirmishPretre(player, combat, pathfinder) : new SkirmishGardien(player, combat, pathfinder);
}

export abstract class SkirmishBot extends BotBrain {
  // Set by the room before each decision.
  reading: TeamReading | null = null;
  // Radius of the shrinking zone (0: none yet).
  shrinkRadius = 0;
  protected level: SkirmishBotLevel = SKIRMISH_BOT_LEVELS.normal;
  // Whether this bot strikes the team's target for this round (drawn per round from its level).
  private followsFocus = true;

  setLevel(level: SkirmishBotLevel) {
    this.level = level;
    this.errors = level.errors;
  }

  // A new round: everyone in the pens, nothing to do until the fight.
  protected prepare() {
    this.stop();
    this.followsFocus = Math.random() < this.level.focus;
    // Each round, the enemies are noticed afresh when the gates rise (reaction delay of its level).
    this.forgetNoticed();
  }

  protected think() {
    this.decide(false);
  }

  protected thinkUrgent() {
    this.decide(true);
  }

  protected abstract decide(urgentOnly: boolean): void;

  // --- Reading of the team ---

  protected player_(id: string | null | undefined): PlayerRuntime | undefined {
    const p = id ? this.world.players.get(id) : undefined;
    return p?.alive ? p : undefined;
  }

  // The enemy to strike: the team's target, or for a bot that does not follow it (clumsy), the nearest.
  protected target(): PlayerRuntime | undefined {
    const focus = this.player_(this.reading?.focus);
    if (focus && this.followsFocus && this.enemies().includes(focus)) return focus;
    return this.nearest(this.enemies()) ?? focus;
  }

  // The ally in danger (not oneself), and how pressing it is (0 to 1).
  protected danger(): { ally: PlayerRuntime; urgency: number } | undefined {
    const ally = this.player_(this.reading?.danger);
    if (!ally) return undefined;
    const time = this.reading?.deathTime.get(ally.id) ?? Infinity;
    return { ally, urgency: Math.max(0, Math.min(1, 1 - time / 10)) * this.level.care };
  }

  protected get offense(): number {
    return this.reading?.offense ?? 1;
  }

  // Outside the zone that closes in, or about to be: back towards the centre.
  protected outsideZone(): boolean {
    if (this.shrinkRadius <= 0) return false;
    return Math.hypot(this.self.state.x, this.self.state.z) > this.shrinkRadius - SHRINK_MARGIN;
  }

  protected backInside(): boolean {
    this.moveTo({ x: 0, z: 0 }, Math.max(1, this.shrinkRadius - SHRINK_MARGIN * 2));
    return true;
  }

  // Far from the rest of the team, no enemy around: back to it.
  protected strayed(): PlayerRuntime | undefined {
    const others = this.otherAllies();
    if (others.length === 0 || this.enemies().some((e) => this.distanceTo(e) < REGROUP_DISTANCE)) return undefined;
    const nearest = this.nearest(others);
    return nearest && this.distanceTo(nearest) > REGROUP_DISTANCE ? nearest : undefined;
  }

  // No enemy to strike in sight: towards the team's target, else the nearest enemy, else the centre.
  protected advance() {
    const enemy = this.player_(this.reading?.focus) ?? this.nearest([...this.world.players.values()].filter((p) => p.alive && p.state.team !== this.self.state.team));
    this.moveTo(enemy ? enemy.state : { x: 0, z: 0 }, enemy ? MELEE_RANGE - 1 : 2);
  }
}

// --- Guardian: the front line. Strikes the team's target, stuns whoever is killing an ally, leaps to the ally in
// danger, cuts the enemy's heals. ---

class SkirmishGardien extends SkirmishBot {
  protected decide(urgentOnly: boolean) {
    const enemies = this.enemies();
    const offense = this.offense;
    const target = this.target();
    const danger = this.danger();
    const saving = danger && danger.ally !== this.self ? danger : undefined;
    // Whoever strikes the ally in danger, the nearest of them.
    const attackers = (this.reading?.dangerAttackers ?? []).map((id) => this.player_(id)).filter((p): p is PlayerRuntime => !!p && enemies.includes(p));
    const attacker = saving ? this.nearest(attackers) : undefined;
    // An enemy casting a heal within a few steps: Shield Bash cuts it.
    const healer = this.player_(this.reading?.healing);
    const cut = healer && this.canBash(healer) && this.distanceTo(healer) <= MELEE_RANGE + 2 ? healer : undefined;
    const care = saving ? saving.urgency : 0;
    const stray = this.strayed();
    // Guard (a zone around the Guardian): raised as soon as an ally within it is struck in the melee, the more allies
    // and the more pressing, the better.
    const struck = this.canGuard() ? this.otherAllies().filter((a) => this.combat.now - a.lastMeleeHitAt < STRUCK_FOR && this.distanceTo(a) <= GUARD_RADIUS) : [];
    this.choose(
      [
        this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
        cut && { name: "coupe un soin", score: 82, urgent: true, act: () => this.bash(cut) },
        struck.length > 0 && { name: "garde les alliés frappés", score: 70 + 10 * struck.length + 15 * care, act: () => this.tryUse("guard") },
        // Saving an ally: the more pressing, the more it passes before the attack.
        attacker && this.canBash(attacker) && { name: "assomme qui tue un allié", score: 50 + 40 * care, act: () => this.bash(attacker) },
        // Charge: from afar, straight into whoever strikes the ally in danger, or onto the team's target (it closes the
        // distance and stuns).
        attacker && this.canCharge(attacker) && { name: "charge qui tue un allié", score: 48 + 42 * care, act: () => this.charge(attacker) },
        target && this.canCharge(target) && { name: "charge la cible commune", score: 50 + 40 * offense, act: () => this.charge(target) },
        saving && this.has("protectiveLeap") && this.isReady("protectiveLeap") && this.distanceTo(saving.ally) >= LEAP_MIN && { name: "bondit vers l'allié en danger", score: 45 + 45 * care, act: () => this.useAside("protectiveLeap", saving.ally) },
        attacker && { name: "frappe qui tue un allié", score: 40 + 40 * care, act: () => this.fight(attacker) },
        // Pressing on: the team's target, all the more as the team has the upper hand.
        target && { name: "attaque la cible commune", score: 45 + 40 * offense, act: () => this.fight(target) },
        stray && { name: "rejoint son équipe", score: 20, act: () => this.moveTo(stray.state, 4) },
        { name: "avance", score: 10, act: () => this.advance() },
      ],
      urgentOnly,
    );
  }

  // Guard is on the bar and ready, and not already up (from this Guardian).
  private canGuard(): boolean {
    return this.has("guard") && this.isReady("guard") && !this.self.has("guardZone");
  }

  // Charge is on the bar and ready, the enemy within its reach (not too close), and not out of reach of melee
  // (Rampart: neither damage nor stun).
  private canCharge(enemy: PlayerRuntime): boolean {
    if (!this.has("charge") || !this.isReady("charge") || enemy.has("meleeImmune")) return false;
    const distance = this.distanceTo(enemy);
    return distance >= CHARGE_REACH.min && distance <= CHARGE_REACH.max;
  }

  private charge(enemy: PlayerRuntime): boolean {
    return this.tryUse("charge", enemy);
  }

  // Shield Bash is on the bar, ready, affordable, and the enemy can be stunned.
  private canBash(enemy: PlayerRuntime): boolean {
    return this.has("shieldBash") && this.isReady("shieldBash") && !enemy.has("stun") && !enemy.has("immuneStun");
  }

  // Into contact, then Shield Bash.
  private bash(enemy: PlayerRuntime): boolean {
    this.meleeAttack(enemy);
    if (this.distanceTo(enemy) <= MELEE_RANGE) this.tryUse("shieldBash", enemy);
    return true;
  }

  // In contact: the weapon, and Power Strike whenever it is ready.
  private fight(enemy: PlayerRuntime): boolean {
    this.meleeAttack(enemy);
    if (this.distanceTo(enemy) > MELEE_RANGE || this.self.state.queuedAbility) return true;
    this.tryUse("powerStrike", enemy);
    return true;
  }
}

// --- Priest: keeps the team alive. Heals the ally who will die first, smites the team's target when nobody needs it
// (the fervour of Smite makes the next heal instant: worth it before a heal is needed), steps out of the melee. ---

class SkirmishPretre extends SkirmishBot {
  protected decide(urgentOnly: boolean) {
    const self = this.self;
    // A spell under way goes to its end (moving would cut it).
    if (this.isCasting) return;
    const enemies = this.enemies();
    const recentlyHit = this.combat.now - self.lastMeleeHitAt < 1.5;
    const threats = enemies.filter((e) => isMelee(e) && (this.distanceTo(e) <= PRIEST_DANGER_RADIUS || (recentlyHit && e.id === self.lastMeleeAttackerId)));
    const danger = this.danger();
    const deathTime = danger ? (this.reading?.deathTime.get(danger.ally.id) ?? Infinity) : Infinity;
    const hurt = this.mostHurt();
    const target = this.target();
    const quickened = self.has("quickened");
    const offense = this.offense;
    // Smite now so that the coming heal needs no cast: an ally will need one soon, but not yet.
    const prepares = !!danger && deathTime > HEAL_URGENT && deathTime < HEAL_SOON && !quickened;
    const closest = this.nearest(enemies);
    const stray = this.strayed();
    // Holy Shockwave: the melee stuck to the Priest, or an enemy casting within its reach.
    const shockwave = this.has("holyShockwave") && this.isReady("holyShockwave");
    const pressed = shockwave && threats.some((e) => this.distanceTo(e) <= SHOCKWAVE_RADIUS);
    const caster = shockwave && enemies.some((e) => e.state.castAbility !== "" && this.distanceTo(e) <= SHOCKWAVE_RADIUS);
    this.choose(
      [
        this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
        // Pushed away rather than fled: the Priest keeps its place, Light Step kept for when the wave is spent.
        pressed && { name: "repousse la mêlée d'une Onde", score: 90, urgent: true, act: () => this.tryUse("holyShockwave") },
        caster && { name: "interrompt d'une Onde", score: 80, urgent: true, act: () => this.tryUse("holyShockwave") },
        // Struck in the melee: out of it in one step if Light Step is on the bar, its halo left to the allies.
        // Only a threat at hand: one just thrown back by the Shockwave still counts as a threat for a moment.
        threats.some((e) => this.distanceTo(e) <= PRIEST_DANGER_RADIUS && !e.forced) && this.has("lightStep") && this.isReady("lightStep") && !self.immobilized && { name: "s'échappe d'un Pas de lumière", score: 88, urgent: true, act: () => this.fleeNow(threats) && this.tryUse("lightStep") },
        // A hit only sets a heal back (it no longer cuts it): an ally close to death is healed under the blows, the
        // Priest steps away otherwise.
        threats.length > 0 && { name: "fuit la mêlée", score: 60 + 20 * (1 - this.hpRatio(self)), urgent: true, act: () => this.flee(threats) },
        // The ally who will die first, before anything else when it is close.
        danger && { name: "soigne l'allié en danger", score: 55 + 40 * danger.urgency, urgent: deathTime < HEAL_URGENT, act: () => this.heal(danger.ally) },
        hurt && { name: "soigne un blessé", score: 30 + 40 * (1 - this.hpRatio(hurt)), act: () => this.heal(hurt) },
        target && prepares && this.canSmite() && { name: "châtie pour soigner vite", score: 60, act: () => this.smite(target) },
        target && this.canSmite() && { name: "châtie la cible commune", score: 25 + 40 * offense, act: () => this.smite(target) },
        closest && this.distanceTo(closest) < PRIEST_MIN_DISTANCE && { name: "garde ses distances", score: 22, act: () => this.flee([closest]) },
        stray && { name: "rejoint son équipe", score: 20, act: () => this.moveTo(stray.state, 6) },
        { name: "suit son équipe", score: 10, act: () => this.keepBehind() },
      ],
      urgentOnly,
    );
  }

  // The ally (oneself included) missing the most life, under 80 %.
  private mostHurt(): PlayerRuntime | undefined {
    return this.allies()
      .filter((a) => this.hpRatio(a) < 0.8)
      .sort((a, b) => this.hpRatio(a) - this.hpRatio(b))[0];
  }

  private canSmite(): boolean {
    return this.has("smite") && this.isReady("smite");
  }

  // Heals an ally, coming closer when it is out of reach or out of sight.
  private heal(ally: PlayerRuntime): boolean {
    if (!this.has("heal")) return false;
    const self = this.self;
    if (this.distanceTo(ally) > HEAL_REACH) {
      this.moveTo(ally.state, HEAL_APPROACH);
      return true;
    }
    if (ally !== self && !hasLineOfSight(self.state, ally.state)) {
      this.moveTo(ally.state, 1);
      return true;
    }
    this.stop();
    return this.tryUse("heal", ally);
  }

  // Smites an enemy, coming closer when it is out of reach or out of sight.
  private smite(enemy: PlayerRuntime): boolean {
    const reach = spellRange(getAbility("smite")!, false) - 1;
    if (this.distanceTo(enemy) > reach) {
      this.moveTo(enemy.state, reach - 2);
      return true;
    }
    // Hidden by an obstacle: closer until it is in sight (stopping at reach would stand still behind the pillar).
    if (!hasLineOfSight(this.self.state, enemy.state)) {
      this.moveTo(enemy.state, 1);
      return true;
    }
    this.stop();
    return this.tryUse("smite", enemy);
  }

  // Behind the melee of its team, out of reach of the enemy's.
  private keepBehind(): boolean {
    const front = this.nearest(this.otherAllies().filter((a) => isMelee(a)));
    const enemy = this.nearest(this.enemies());
    if (front && enemy) {
      // A few meters behind the front, on the side away from the enemy.
      const dx = front.state.x - enemy.state.x;
      const dz = front.state.z - enemy.state.z;
      const d = Math.hypot(dx, dz) || 1;
      this.moveTo({ x: front.state.x + (dx / d) * 6, z: front.state.z + (dz / d) * 6 }, 2);
      return true;
    }
    if (front) {
      this.moveTo(front.state, 5);
      return true;
    }
    this.advance();
    return true;
  }
}
