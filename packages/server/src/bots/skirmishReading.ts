// What a team of bots reads of a 3v3 fight (the format of SkirmishRoom), shared by its bots: two clocks rather than
// life bars. For each enemy, the time the team would need to kill it, from the damage it can deal there and then (who
// is in reach, what is on their bars, what they dealt lately), against the healing that enemy receives. For each ally,
// the time before it dies, from the damage it is taking against the healing it receives. The shortest of each tells
// whether the team should press on or save one of its own (offense), which enemy it strikes together (focus) and which
// ally is in danger.
//
// Pure module (no network, no combat system): the room records what happens in a CombatMeter and builds the reading;
// tested on its own (skirmishReading.test.ts).
import { getAbility, isMagic, type ClassDef } from "@arena/shared";

// Window over which damage and healing are measured (seconds): long enough to smooth out the swings of the weapons,
// short enough to follow a change of target.
const WINDOW = 4;

// Who did what to whom: damage and healing, as the room hears it from the combat events.
export class CombatMeter {
  private records: { at: number; kind: "damage" | "heal"; source: string; target: string; amount: number }[] = [];

  record(kind: "damage" | "heal", source: string, target: string, amount: number, now: number) {
    // Damage of a character to itself is the zone closing in: nobody to strike back. A heal on oneself counts.
    if (amount <= 0 || (kind === "damage" && source === target)) return;
    this.records.push({ at: now, kind, source, target, amount });
  }

  // A new round: nothing of the last one counts.
  clear() {
    this.records = [];
  }

  // Per second over the window: damage dealt by each player, taken by each, healing received by each, and who struck
  // whom (the latest blow of each attacker).
  rates(now: number): MeterRates {
    this.records = this.records.filter((r) => now - r.at <= WINDOW);
    const rates: MeterRates = { dealt: new Map(), taken: new Map(), healed: new Map(), strikes: new Map() };
    const add = (map: Map<string, number>, id: string, amount: number) => map.set(id, (map.get(id) ?? 0) + amount / WINDOW);
    for (const r of this.records) {
      if (r.kind === "heal") add(rates.healed, r.target, r.amount);
      else {
        add(rates.dealt, r.source, r.amount);
        add(rates.taken, r.target, r.amount);
        rates.strikes.set(r.source, r.target);
      }
    }
    return rates;
  }
}

export interface MeterRates {
  dealt: Map<string, number>;
  taken: Map<string, number>;
  healed: Map<string, number>;
  strikes: Map<string, string>;
}

// A fighter as the reading sees it.
export interface Fighter {
  id: string;
  team: number;
  classDef: ClassDef;
  // The bar it plays with (in the 3v3 format, what the player has unlocked).
  abilities: readonly string[];
  hp: number;
  maxHp: number;
  x: number;
  z: number;
  // Fights at range (casters, Marksman): its reach is that of its spells.
  ranged: boolean;
  // Spell under way, and its target.
  casting: string;
  castTarget: string | null;
}

export interface TeamReading {
  // Seconds the team needs to kill each enemy, and before each ally dies (Infinity: nobody can reach it, nobody hurts it).
  killTime: Map<string, number>;
  deathTime: Map<string, number>;
  // Enemy the team strikes together, and the ally most in danger (none when every ally has time).
  focus: string | null;
  danger: string | null;
  // Enemies striking the ally in danger.
  dangerAttackers: string[];
  // 0: save the ally in danger now; 1: press on. In between, the notes of each bot weigh both.
  offense: number;
  // Enemy casting a heal (worth interrupting), if any.
  healing: string | null;
}

// Reach within which a fighter counts towards killing an enemy (meters): the melee has a few steps to make, the
// casters a little less than their spells.
const MELEE_REACH = 12;
const RANGED_REACH = 28;
// Beyond the reach of its own bolts (the Nightrunner carries 15 m), what a few steps make up for.
const RANGED_STEPS = 3;
// An ally whose death is further than this (seconds) is not in danger.
const DANGER_HORIZON = 10;
// How strongly the comparison of the two clocks swings the team (seconds for a full swing).
const OFFENSE_SCALE = 4;
// A new focus must be killed this much faster (share) to replace the one in progress: no flitting from one to the other.
const FOCUS_KEEP = 0.25;
// Healers are struck first when they are not much harder to kill: their healing lengthens every other kill.
const HEALER_PULL = 0.8;

// The blows of a Necromancer's golem (30 every 2 s), when it has caught up with someone.
const GOLEM_OUTPUT = 10;

// Damage per second a fighter can be expected to deal from its bar alone (weapon of the melee, then each damaging
// ability over its cooldown or cast, at least a few seconds apart since they share the fighter's time).
export function barOutput(fighter: Pick<Fighter, "classDef" | "abilities" | "ranged">): number {
  const weapon = fighter.ranged ? 0 : fighter.classDef.autoAttack.damage / fighter.classDef.autoAttack.interval;
  let abilities = 0;
  for (const id of fighter.abilities) {
    const ability = getAbility(id);
    if (!ability) continue;
    let damage = 0;
    for (const effect of ability.effects) {
      if (effect.type === "damage") damage += effect.amount * (ability.bolt?.volley?.count ?? 1);
      // (One of her mirrors shoots with her most of the time.)
      else if (effect.type === "mirrorShot" || effect.type === "burstMirrors") damage += effect.amount;
      else if (effect.type === "bleed") damage += effect.amount;
      // (About two bleeds to drink each time.)
      else if (effect.type === "drinkBleeds") damage += effect.amount * 2;
      // (About two Glints to spend each time.)
      else if (effect.type === "spendGlints") damage += effect.amount * 2;
      // (One of its two ways lands, or both.)
      else if (effect.type === "boomerang") damage += effect.amount * 1.5;
      else if (effect.type === "dot" || effect.type === "dynamite") damage += effect.amount;
      // (One pillar in two lands on someone.)
      else if (effect.type === "pillar") damage += effect.damage / 2;
      // (Of the two enemies it may bounce to, about one is there.)
      else if (effect.type === "ricochet") damage += effect.amounts[0] ?? 0;
      else if (effect.type === "holdUp" || effect.type === "raven") damage += effect.amount;
      else if (effect.type === "trap") damage += effect.damage;
      // (Each one it meets stays in it about half its life.)
      else if (effect.type === "tornado") damage += (effect.amount * effect.duration) / 2;
      else if (effect.type === "minecart") damage += effect.damage + effect.impact.damage / 2;
      // (One of its shots every 2 s, as long as it stands.)
      else if (effect.type === "ballista") damage += 30 * effect.duration;
      else if (effect.type === "specter") damage += 20 * effect.duration;
      else if (effect.type === "strikes") damage += effect.amount * effect.count;
      else if (effect.type === "charge" || effect.type === "eruption") damage += effect.damage;
    }
    // (The golem strikes on its own, for as long as it stands.)
    if (ability.effects.some((effect) => effect.type === "golem")) abilities += GOLEM_OUTPUT;
    // (A melee technique goes off as often as it is ready; spells are not chained that fast.)
    if (damage > 0) abilities += damage / Math.max(ability.melee ? 2 : 3, ability.cooldown, ability.castTime);
  }
  return weapon + abilities;
}

// The ability heals an ally (worth interrupting while it is cast).
function isHealing(abilityId: string): boolean {
  const ability = getAbility(abilityId);
  return !!ability && isMagic(ability) && ability.effects.some((e) => e.type === "heal" || e.type === "hot");
}

export function readTeam(team: number, fighters: readonly Fighter[], rates: MeterRates, previousFocus: string | null): TeamReading {
  const allies = fighters.filter((f) => f.team === team);
  const enemies = fighters.filter((f) => f.team !== team);
  const output = (f: Fighter) => Math.max(rates.dealt.get(f.id) ?? 0, barOutput(f));
  const within = (a: Fighter, b: Fighter) => Math.hypot(a.x - b.x, a.z - b.z) <= (a.ranged ? Math.min(RANGED_REACH, (a.classDef.autoAttack.range ?? RANGED_REACH) + RANGED_STEPS) : MELEE_REACH);

  const killTime = new Map<string, number>();
  for (const enemy of enemies) {
    const pressure = allies.filter((a) => within(a, enemy)).reduce((sum, a) => sum + output(a), 0);
    const net = pressure - (rates.healed.get(enemy.id) ?? 0);
    killTime.set(enemy.id, net > 1 ? enemy.hp / net : Infinity);
  }
  const deathTime = new Map<string, number>();
  for (const ally of allies) {
    const net = (rates.taken.get(ally.id) ?? 0) - (rates.healed.get(ally.id) ?? 0);
    deathTime.set(ally.id, net > 1 ? ally.hp / net : Infinity);
  }

  // Focus: the quickest kill, healers a little before; the one in progress stays unless another is clearly quicker.
  const weighed = (f: Fighter) => {
    const time = killTime.get(f.id) ?? Infinity;
    return f.abilities.some(isHealing) ? time * HEALER_PULL : time;
  };
  let focus: Fighter | undefined;
  for (const enemy of enemies) if (!focus || weighed(enemy) < weighed(focus)) focus = enemy;
  // Nobody in reach of anyone: the nearest healer, else the nearest enemy, to walk to.
  if (focus && weighed(focus) === Infinity) {
    const centre = { x: avg(allies.map((a) => a.x)), z: avg(allies.map((a) => a.z)) };
    const gap = (f: Fighter) => Math.hypot(f.x - centre.x, f.z - centre.z) - (f.abilities.some(isHealing) ? 6 : 0);
    focus = [...enemies].sort((a, b) => gap(a) - gap(b))[0];
  }
  const kept = enemies.find((e) => e.id === previousFocus);
  if (kept && focus && kept !== focus && !(weighed(focus) < weighed(kept) * (1 - FOCUS_KEEP))) focus = kept;

  let danger: Fighter | undefined;
  for (const ally of allies) {
    const time = deathTime.get(ally.id) ?? Infinity;
    if (time < DANGER_HORIZON && (!danger || time < (deathTime.get(danger.id) ?? Infinity))) danger = ally;
  }
  const dangerAttackers = danger ? enemies.filter((e) => rates.strikes.get(e.id) === danger!.id || e.castTarget === danger!.id).map((e) => e.id) : [];

  // Press on when the quickest kill comes before the quickest death of one's own.
  const quickestKill = focus ? (killTime.get(focus.id) ?? Infinity) : Infinity;
  const quickestDeath = danger ? (deathTime.get(danger.id) ?? Infinity) : Infinity;
  let offense: number;
  if (quickestDeath === Infinity) offense = 1;
  else if (quickestKill === Infinity) offense = 0;
  else offense = 1 / (1 + Math.exp(-(quickestDeath - quickestKill) / OFFENSE_SCALE));

  const healing = enemies.find((e) => e.casting && isHealing(e.casting))?.id ?? null;
  return { killTime, deathTime, focus: focus?.id ?? null, danger: danger?.id ?? null, dangerAttackers, offense, healing };
}

function avg(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}
