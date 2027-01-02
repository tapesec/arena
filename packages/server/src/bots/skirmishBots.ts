// Bots of the 3v3 format (SkirmishRoom), decided 2026-12-19: a decision by scores
// (BotBrain.choose: each possible action gets a note, the best one that can be done is done), with other notes. The
// strategy is simpler: wipe out the other team and keep one's own alive. Every bot reads the same team reading
// (skirmishReading.ts): the enemy the team strikes together, the ally in danger, and how much the team should press on
// rather than save (offense). Each note exists only if the ability behind it is on the bot's bar: a Guardian without
// Protective Leap cannot save an ally from afar and leans to the attack, a Priest without Light Step stands further
// back. Levels (see SkirmishBotLevel): the opponents play at the skill of the players they face (skirmishBotLevel).
import { ARENA, GLINTS_MAX, ballistaOf, minecartOf, tornadoOf, trapOf, MELEE_RANGE, PLAYER_RADIUS, PUNISH_WINDOW, REACTIVE_WINDOW, boltTime, boomerangOf, chargeRun, dynamiteOf, facingTowards, distance, distanceToStretch, drinkBleedsOf, getAbility, guardZoneOf, healGlintsOf, iceWallLine, pillarOf, riftLine, riftOf, idolOf, iceWallOf, netOf, placeMirrorOf, spendGlintsOf, shelterOf, skirmishCatalogue, spellRange, tunnelOf, wallBlocks, wallHolds, AFFLICTIONS, SALTS_FREE, SHOP, SHOP_SLOTS, advisedItem, crowdReaches, buyItem, readBar, shopNotes, skirmishClass, attackHeld, type ClassId, type GroundAim, type Position, type Purse, type ShopSlot } from "@arena/shared";
import { CHARGE_STOP_DISTANCE, middleOf, type CombatSystem, type IceWall } from "../CombatSystem";
import { isBallista, isGolem, isImage, isMirror, type PlayerRuntime } from "../PlayerRuntime";
import { idolSpot } from "../combat/Summons";
import { BotBrain, HUMAN_ERRORS, WRONG_TARGET_MAX, isMelee } from "./BotBrain";
import { bleedOf, contractOf } from "../combat/targeting";
import type { Pathfinder } from "./Pathfinder";
import type { TeamReading } from "./skirmishReading";

// Its auto attack is on, and will really strike that one (it may hold itself back, see attackHeld).
const strikes = (foe: PlayerRuntime, victim: PlayerRuntime) => foe.state.attacking && !attackHeld(foe.effects, victim.effects);

// How well a bot plays. errors multiplies its reaction delays and hesitations (BotBrain.errors), and above 1 makes it
// stray onto a random enemy for a round (SkirmishBot.strays); pace
// multiplies the time between its decisions; reflexes is the chance its urgent decisions still go through when it
// hesitates; focus is how often it strikes the team's target rather than the nearest enemy; care weighs its notes for
// saving an ally; misjudge (0 to 1) is how badly it carries out a decision: scores shuffled (up to 25 points), Ice
// Wall, Pillar and Net against a Charge aimed off (up to 30 degrees), Frost Nova and Holy Shockwave thrown from too far (up to 1.6 times their reach), a
// dying ally seen as urgent later, Charge distances misread (a bias per enemy and per round) and Charge sometimes on
// another enemy, Light Step sometimes taken without turning away from the melee.
export interface SkirmishBotLevel {
  errors: number;
  pace: number;
  reflexes: number;
  misjudge: number;
  focus: number;
  care: number;
}

export const SKIRMISH_BOT_LEVELS = {
  normal: { errors: 1, pace: 1, reflexes: 1, misjudge: 0, focus: 1, care: 1 },
} satisfies Record<string, SkirmishBotLevel>;

// The level of the bots facing players of this skill (0 to 1, see SKIRMISH_SKILL): at 1 the bots at their best; lower,
// slower to react and to think, more hesitant (urgencies included), more often on the wrong target, later to save their
// own. Made much steeper on 2026-12-20 (the designer needed 16 rounds to beat skill 0.1): the curve falls fast from the
// top, so that the middle levels are already clumsy and the low ones easy (at skill 0.1, about 6 times the errors of the
// best, 1.9 to 5 s to notice an enemy, a decision every 0.6 s, three in four hesitated, and in half of those it is
// distracted: even its auto-attack stops, a melee swing about 2 s; 6 rounds in 10 on a random enemy).
export function skirmishBotLevel(skill: number): SkirmishBotLevel {
  const s = Math.max(0, Math.min(1, skill));
  const low = (1 - s) ** 1.3;
  return {
    errors: 1 + 6 * low,
    pace: 1 + 1.5 * low,
    reflexes: 1 - 0.6 * low,
    misjudge: Math.min(1, low),
    focus: 0.15 + 0.85 * s,
    care: 0.3 + 0.7 * s,
  };
}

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
// Guardian: how far the Battering Ram throws (meters); stopped this much shorter, the target hits something.
const RAM_THROW = getAbility("batteringRam")?.effects.find((e) => e.type === "knockback")?.distance ?? 8;
const RAM_SHORT = 1;
// Priest: Call of Faith is worth it on an ally at least this far (meters), struck by an enemy this close to them.
const CALL_MIN = 7;
const CALL_THREAT = 6;
// ... and with this share of life left at most.
const CALL_LIFE = 0.6;
// Priest: an ally dying in less than this (seconds) is the one to heal first; one dying later can wait for Smite's
// fervour (the next heal then needs no cast).
const HEAL_URGENT = 5;
const HEAL_SOON = 12;

// Arcanist: distance kept from the enemies (meters), a melee enemy this close makes it step away, and Frost Nova stops a
// melee enemy coming within this distance.
const ARCANIST_MIN_DISTANCE = 12;
const ARCANIST_DANGER_RADIUS = 5;
// The Nova roots the enemies this close (its radius, a little less), and is worth it on a melee enemy this near.
const NOVA_RADIUS = (getAbility("frostNova")?.radius ?? 7) - 1;
const NOVA_REACH = NOVA_RADIUS;
// Misjudgement at its worst (SkirmishBotLevel.misjudge 1): score noise (points), Ice Wall aim error (radians), how much
// farther than its reach the Nova may be thrown (share of the reach).
const SCORE_NOISE = 25;
const WALL_AIM_ERROR = Math.PI / 6;
const NOVA_OVERREACH = 0.6;
// More misjudgement at its worst: error on the distances it reads for Charge (share of the distance, both ways), chance
// to charge another enemy within reach than the one chosen, how much farther than its reach Holy Shockwave may be
// thrown (share of the reach), chance to Light Step without turning away first (it blinks the way it was going).
const CHARGE_DISTANCE_ERROR = 0.3;
const CHARGE_WRONG_TARGET = 0.35;
const SHOCKWAVE_OVERREACH = 0.6;
const BLINK_UNTURNED = 0.5;
// Blade: how many bleeds make Bite worth it, and what it deals for each; her swarm takes her to a target this far
// (meters: further she runs first, closer she walks), and out of a fight under this share of her life.
const BLEEDS_FULL = 3;
const BITE = drinkBleedsOf(getAbility("bite")) ?? { amount: 120, heal: 120 };
// Whom she hunts (points; meter: lost for each meter away).
const PREY = { caster: 30, bleed: 6, weak: 25, focus: 8, kept: 8, meter: 1.2 };
const SWARM_REACH = { min: 6, max: 15 };
const SWARM_FLEE_HP = 0.35;
// Her other abilities: the Blood Pact is worth its price under this many bleeds, with this much life left (points); the
// Stalk and the Call of Blood on a prey she would have to run to (meters).
const PACT = { reach: (getAbility("bloodPact")?.range ?? 15) - 1, bleeds: BLEEDS_FULL, life: 350 };
const STALK_REACH = { min: 4.5, max: getAbility("stalk")?.range ?? 15 };
const CALL_REACH = { min: 4, max: getAbility("bloodCall")?.range ?? 15 };
// Dawn Blade: what Sunstroke deals for each Glint, the reach of her Thrust, how far she soars to a target (meters: closer,
// she walks) and to an ally in danger; her umbrellas open for a spell about to land on her (seconds left of its cast and its flight).
const SUNSTROKE = spendGlintsOf(getAbility("sunstroke"))?.amount ?? 170;
const THRUST_REACH = getAbility("thrust")?.range ?? 5;
const SOAR_REACH = { min: 6, max: getAbility("soar")?.range ?? 12 };
const PARRY_CAST = 1.1;
// Her other abilities: the Thrown Parasol at those a little closer than it goes (its two ways then strike), a few
// directions tried; the Backlight's reach; the Planted Parasol for whoever stands well within its zone, against shooters
// further than that; Daybreak under this share of her life, when Sunstroke could use the Glints.
const THROW = boomerangOf(getAbility("thrownParasol"))!;
const THROW_REACH = THROW.length - 1.5;
const BACKLIGHT_REACH = getAbility("backlight")?.range ?? 10;
const { radius: SHELTER, ahead: SHELTER_AHEAD } = shelterOf(getAbility("plantedParasol"))!;
const SHELTERED = SHELTER - SHELTER_AHEAD;
const DAYBREAK = healGlintsOf(getAbility("daybreak"))?.amount ?? 100;
const DAYBREAK_LIFE = 0.4;
// Ice Wall: its shape, and the melee enemies it is raised against: between this many meters of the ally they run at
// (closer, at blows, the wall raised between them parts them; further, there is time).
const ICE_WALL = iceWallOf(getAbility("iceWall"))!;
// The Guardian's rift: the ways it cuts (m), how far from its ends, and how many directions are tried. Its idol catches
// from where it is planted, a little less far than it does: they move meanwhile.
const RIFT = riftOf(getAbility("rift"))!;
const RIFT_WAY = 14;
const RIFT_ROUND = 2.5;
const RIFT_ANGLES = 24;
// Against a minecart: how far ahead it looks (m), and how far it may walk itself before the crash (m).
const RIFT_CART_WAY = 6;
const RIFT_WALK = 2.5;
const RIFT_DELAY = getAbility("rift")?.release ?? 0;
const IDOL_REACH = (idolOf(getAbility("idol"))?.radius ?? 6) - 0.5;
const WALL_PATH = { min: 1.2, max: 16 };
// Coming for the Arcanist itself: from closer only (further, its spells do more).
const WALL_SELF_PATH = 11;
// Under this distance to the ally they are at blows, standing; from further they run, and the wall must rise at least
// this far ahead of them (meters, what they run while the staff strikes, and their own width).
const WALL_BLOWS = 3;
const WALL_LEAD = 3.4;
// The Arcanist walks this far (meters) to the spot from which its wall would cut the way.
const WALL_STEPS = 9;
// How well a wall must cut the path to be worth it: the sine of the angle it makes with the path, times the way around
// it (half its length, meters).
const WALL_MIN_CUT = 3;
// Enemy elementals (any blow kills one): those this close to the bot, or chasing an ally this close to it, are shot
// down (a caster's auto-attack reaches this far, a melee bot walks this far for one).
const ELEMENTAL_SHOT = 22;
const ELEMENTAL_WALK = 9;

// The right moment (gdd-3v3.md, "Le bon moment"): chance that a bot at its best seizes one it could; a clumsy one hardly
// ever does.
const SEIZE = 0.6;
// Going round an enemy net: the chance of a bot at its best, and how long before it does (s, more for a clumsy one).
const ROUND_NET = { chance: 0.8, delay: 0.3 };
// How soon (s) a spell or a Charge must fall on the Dusk Blade for her to scatter (the swarm lasts 1.5 s).
const DODGE_WITHIN = 1.1;
// Against a Charge: seconds before the Nova and the wall come, and how far ahead of its target the wall rises (m).
const NOVA_DELAY = getAbility("frostNova")?.release ?? 0;
const WALL_DELAY = getAbility("iceWall")?.release ?? 0;
const WALL_AHEAD = 2.6;
const ICE_BARRIER: Barrier = { reach: ICE_WALL.reach, length: ICE_WALL.length, thickness: ICE_WALL.thickness, delay: WALL_DELAY, speed: 0 };
// Mirror Image: left when a melee enemy after the Arcanist is this close (m); it goes back once one is at hand (m) and
// the image is this far from all of them (m).
const IMAGE_CHASED = 9;
const IMAGE_AT_HAND = 4;
const IMAGE_CLEAR = 5;
// An enemy image is only worth a blow to whoever has it this close (m).
const IMAGE_WORTH = MELEE_RANGE + 1;
const MIRROR_WORTH = 5;
// A golem takes many blows: only worth them once it has this little life left (points).
const GOLEM_WORTH = 160;
// What the shot of Hands Up costs.
const HELD_UP = getAbility("handsUp")?.effects.find((e) => e.type === "holdUp")?.amount ?? 200;
const TOAD_REACH = (getAbility("toad")?.range ?? 25) - 1;

// Seconds before the spell this enemy casts falls on its target (its flight included).
function castLands(caster: PlayerRuntime, target: PlayerRuntime): number {
  const { castAbility, castDuration, castElapsed } = caster.state;
  const bolt = getAbility(castAbility)?.bolt;
  return castDuration - castElapsed + (bolt ? boltTime(bolt, distance(caster.state, target.state)) : 0);
}

// Where a charging enemy will be in this long (s), and whether it will have reached its target by then.
export function chargeAhead(charger: PlayerRuntime, target: Position, delay: number): { at: Position; arrived: boolean } {
  const elapsed = charger.charge?.elapsed ?? 0;
  const { x, z } = charger.state;
  const gap = distance(charger.state, target);
  const run = (chargeRun(elapsed + delay) - chargeRun(elapsed)) * (1 - (charger.getEffect("snare")?.value ?? 0));
  const share = gap > 1e-6 ? Math.min(1, run / gap) : 1;
  return { at: { x: x + (target.x - x) * share, z: z + (target.z - z) * share }, arrived: run >= gap - CHARGE_STOP_DISTANCE };
}

// What stops a Charge when raised across it: where it can be raised, its size, how soon it comes (s), and the speed at
// which it then walks away from whoever raised it (m/s).
interface Barrier {
  reach: { min: number; max: number };
  length: number;
  thickness: number;
  delay: number;
  speed: number;
}

// Where to raise it (the Ice Wall by default) against a Charge: just ahead of its target, if it still comes in time and
// really cuts the way; undefined otherwise.
export function wallAgainstCharge(from: Position, charger: PlayerRuntime, target: Position, barrier: Barrier = ICE_BARRIER): Position | undefined {
  const { at: spot, arrived } = chargeAhead(charger, target, barrier.delay + 0.05);
  const gap = distance(spot, target);
  if (arrived || gap < WALL_AHEAD + 1.5) return undefined;
  const at = { x: target.x + ((spot.x - target.x) / gap) * WALL_AHEAD, z: target.z + ((spot.z - target.z) / gap) * WALL_AHEAD };
  const reach = distance(from, at);
  if (reach < barrier.reach.min || reach > barrier.reach.max) return undefined;
  const angle = Math.atan2(at.x - from.x, at.z - from.z);
  const cuts = (walked: number) => wallBlocks(spot, target, iceWallLine({ x: at.x + Math.sin(angle) * walked, z: at.z + Math.cos(angle) * walked }, angle, barrier), PLAYER_RADIUS);
  if (!cuts(0)) return undefined;
  if (!barrier.speed) return at;
  // A net that walks the way of the Charge reaches the target before it stops anyone; one that walks to meet it must still be
  // across the way when the charger comes.
  if ((target.x - spot.x) * Math.sin(angle) + (target.z - spot.z) * Math.cos(angle) >= 0) return undefined;
  let left = 0;
  while (left < 1.5 && !chargeAhead(charger, at, barrier.delay + 0.05 + left).arrived) left += 0.1;
  return cuts(barrier.speed * left) ? at : undefined;
}

// The same against a minecart, which runs straight on: as near ahead of it as it still comes in time.
export function wallAgainstCart(from: Position, rider: PlayerRuntime, barrier: Barrier): Position | undefined {
  const way = rider.forced?.direction;
  if (!way || !rider.cart) return undefined;
  const ahead = (metres: number) => ({ x: rider.state.x + way.x * metres, z: rider.state.z + way.z * metres });
  const { speed } = rider.cart.effect;
  const least = speed * (barrier.delay + 0.1) + 1;
  for (const run of [least, least + 2, least + 4]) {
    const at = ahead(run);
    const reach = distance(from, at);
    if (reach < barrier.reach.min || reach > barrier.reach.max) continue;
    const angle = facingTowards(from, at);
    // (A line too near to its way, it would slide along it; and a net has walked by then.)
    if (Math.abs(way.x * Math.sin(angle) + way.z * Math.cos(angle)) < 0.5) continue;
    const walked = barrier.speed * Math.max(0, run / speed - barrier.delay);
    if (wallBlocks(ahead(0), ahead(run + 4), iceWallLine({ x: at.x + Math.sin(angle) * walked, z: at.z + Math.cos(angle) * walked }, angle, barrier), PLAYER_RADIUS)) return at;
  }
  return undefined;
}

// An Ice Wall raised by an Arcanist at `from` across the way from a melee enemy to the ally it runs at (the Arcanist
// itself, maybe): the point to raise it at and how well it cuts the way (the sine of its angle with the path times the
// way around it, meters), at the best of a few points between them; undefined when no wall within reach cuts it well.
// The wall is always across the line from the Arcanist to it: it cuts a way it looks along, not one it looks across.
export function wallCut(from: Position, enemy: Position, ally: Position): { at: Position; cut: number } | undefined {
  const px = ally.x - enemy.x;
  const pz = ally.z - enemy.z;
  const gap = Math.hypot(px, pz);
  if (gap < WALL_PATH.min || gap > WALL_PATH.max) return undefined;
  let best: { at: Position; cut: number } | undefined;
  for (const t of gap <= WALL_BLOWS ? [0.5] : [0.35, 0.5, 0.65, 0.8]) {
    if (gap > WALL_BLOWS && gap * t < WALL_LEAD) continue;
    const at = { x: enemy.x + px * t, z: enemy.z + pz * t };
    const dx = at.x - from.x;
    const dz = at.z - from.z;
    const d = Math.hypot(dx, dz);
    if (d < ICE_WALL.reach.min || d > ICE_WALL.reach.max) continue;
    const cut = (Math.abs(dx * px + dz * pz) / (d * gap)) * (ICE_WALL.length / 2);
    if (cut >= WALL_MIN_CUT && (!best || cut > best.cut)) best = { at, cut };
  }
  return best;
}

// The spot behind an ally from which an Ice Wall cuts square the way of a melee enemy to it. undefined when no
// wall from there would (the way too short or too long).
export function wallSpot(enemy: Position, ally: Position): Position | undefined {
  const px = ally.x - enemy.x;
  const pz = ally.z - enemy.z;
  const gap = Math.hypot(px, pz);
  if (gap < WALL_PATH.min || gap > WALL_PATH.max) return undefined;
  const spot = { x: ally.x + (px / gap) * 1.5, z: ally.z + (pz / gap) * 1.5 };
  return wallCut(spot, enemy, ally) ? spot : undefined;
}

export function createSkirmishBrain(player: PlayerRuntime, combat: CombatSystem, pathfinder: Pathfinder): SkirmishBot {
  if (player.classDef.id === "pretre") return new SkirmishPretre(player, combat, pathfinder);
  if (player.classDef.id === "arcaniste") return new SkirmishArcaniste(player, combat, pathfinder);
  // (Each camp has its own Blade: known by its bar.)
  const dawn = skirmishCatalogue("lame", 0);
  if (player.classDef.id === "lame" && player.classDef.abilities.some((id) => dawn.includes(id))) return new SkirmishDawnLame(player, combat, pathfinder);
  if (player.classDef.id === "lame") return new SkirmishLame(player, combat, pathfinder);
  const mirage = skirmishCatalogue("tireur", 0);
  if (player.classDef.id === "tireur") return player.classDef.abilities.some((id) => mirage.includes(id)) ? new SkirmishMirage(player, combat, pathfinder) : new SkirmishNightrunner(player, combat, pathfinder);
  if (player.classDef.id === "batisseur") return new SkirmishBatisseur(player, combat, pathfinder);
  if (player.classDef.id === "necromancien") return new SkirmishNecromancien(player, combat, pathfinder);
  return new SkirmishGardien(player, combat, pathfinder);
}

// Shop: an object under this note (see shopNotes) is not worth its price, the money is kept for a later round. Life under which
// the life potion comes to mind (share), and how long after a control took hold the salts are found (s, times its errors).
const SHOP_WORTH = 36;
const LIFE_POTION_AT = 0.45;
const SALTS_DELAY = 0.35;
// Banana: thrown between itself and who runs at it, from this far (m). Seen in time by a bot at its best this often.
const PEEL_AGAINST = { min: 4, max: 9 };
const PEEL_SEEN = 0.85;

export abstract class SkirmishBot extends BotBrain {
  // What it holds from the shop, and how it uses it (at: where the crowd throws): given by the room.
  purse: Purse | null = null;
  useItem: (slot: ShopSlot, at?: Position) => boolean = () => false;

  // The shop is open: buys what its notes say, the jewel, the potion and the crowd, as long as it is worth it.
  shop(enemies: readonly { classId: string; team: number; bar: string }[]) {
    if (!this.purse) return;
    const notes = shopNotes({
      classId: this.self.state.classId as ClassId,
      enemies: enemies.map((e) => skirmishClass(e.classId as ClassId, e.team, readBar(e.bar)).abilities),
    });
    // (A clumsy one judges them less well.)
    for (const id of Object.keys(notes) as (keyof typeof notes)[]) notes[id] += (Math.random() * 2 - 1) * (4 + this.judgement);
    for (let left = SHOP_SLOTS.length; left > 0; left--) {
      const item = advisedItem(this.purse, notes);
      if (!item || notes[item.id] < SHOP_WORTH) return;
      buyItem(this.purse, item);
    }
  }

  private use(slot: ShopSlot, name: string, score: number, at?: Position) {
    return { name, score, urgent: true, act: () => this.useItem(slot, at) };
  }

  // What its potion is worth now, among everything else it could do.
  private fromPocket() {
    const { purse, self } = this;
    if (!purse) return [];
    const foes = this.foes();
    const choices = [];
    const life = this.hpRatio(self);
    if (purse.potion === "lifePotion" && life < LIFE_POTION_AT && !self.incapacitated) {
      // (Drunk in an instant: about to fall, it passes before the attack at its highest, 85.)
      // (Worth more while someone is at it; not wasted half under a wound that halves it.)
      const pressed = foes.some((e) => e.targetId === self.id) ? 12 : 0;
      choices.push(this.use("potion", "boit sa potion de vie", 70 + 60 * (LIFE_POTION_AT - life) + pressed - (self.has("gangrene") || self.has("openWound") || self.has("venom") ? 15 : 0)));
    }
    if (purse.potion === "antidote") {
      const ills = self.effects.filter((e) => AFFLICTIONS.includes(e.kind) && e.remaining > 2);
      const weight = ills.reduce((sum, e) => sum + (e.kind === "bleeding" ? 10 * Math.max(1, e.value) : 22), 0);
      if (weight >= 20) choices.push(this.use("potion", "boit son antidote", Math.min(80, 30 + weight + 20 * (1 - life))));
    }
    if (purse.potion === "salts") {
      const held = self.effects.find((e) => SALTS_FREE.includes(e.kind) && e.kind !== "snare" && e.remaining > 1);
      if (held && held.duration - held.remaining >= SALTS_DELAY * this.level.errors) {
        // (Held altogether, it can do nothing else: before any attack it would only wish for.)
        choices.push(this.use("potion", "respire ses sels", (self.incapacitated ? 80 : 40) + 10 * Math.min(4, held.remaining) + 20 * (1 - life)));
      }
    }
    return choices;
  }

  // And what it bought of the crowd.
  private fromCrowd() {
    const { purse, self } = this;
    if (!purse?.crowd) return [];
    const foes = this.foes();
    const choices = [];
    const { team } = self.state;
    if (purse.crowd === "stone") {
      // At who stands still: casting, or held; more when they are about to fall. (It takes no time from the thrower: on the
      // target of the team it passes before the attack at its highest, 85, or a melee fighter never had it thrown.)
      for (const enemy of foes) {
        const still = enemy.state.castAbility && enemy.state.castDuration - enemy.state.castElapsed > SHOP.stone.flight + 0.1;
        if (!still && !enemy.has("root")) continue;
        if (enemy.incapacitated || enemy.has("immuneStun") || !crowdReaches(team, enemy.state)) continue;
        // (A teammate has just had one thrown: the second would hold half as long, over the first.)
        if (this.combat.stoneComing(team, enemy.state)) continue;
        if (!this.seizes("stone", enemy, enemy.castStartedAt)) continue;
        choices.push(this.use("crowd", "fait lancer le caillou", 76 + 20 * (1 - this.hpRatio(enemy)) + (this.reading?.focus === enemy.id ? 12 : 0), { x: enemy.state.x, z: enemy.state.z }));
      }
    }
    if (purse.crowd === "banana") {
      // On the way of who runs at it, or at an ally in danger (at any ally, once it is dead: it has nothing else to do).
      for (const enemy of foes) {
        const prey = this.player_(enemy.targetId);
        if (!prey || prey.state.team !== team || !isMelee(enemy) || enemy.immobilized || (self.alive && prey !== self && prey.id !== this.reading?.danger)) continue;
        const gap = distance(enemy.state, prey.state);
        if (gap < PEEL_AGAINST.min || gap > PEEL_AGAINST.max) continue;
        const at = { x: (enemy.state.x + prey.state.x) / 2, z: (enemy.state.z + prey.state.z) / 2 };
        if (crowdReaches(team, at)) choices.push(this.use("crowd", "fait lancer la banane", 50 + 16 * (1 - this.hpRatio(prey)), at));
      }
    }
    return choices;
  }

  // The peels it has seen: it steps round them.
  private seenPeels = new Map<number, boolean>();
  protected override peels(): Position[] {
    return this.combat.peelsLaid.filter(({ id }) => {
      let seen = this.seenPeels.get(id);
      if (seen === undefined) this.seenPeels.set(id, (seen = !HUMAN_ERRORS.enabled || Math.random() < PEEL_SEEN * (1 - 0.8 * this.level.misjudge)));
      return seen;
    });
  }

  // Set by the room before each decision.
  reading: TeamReading | null = null;
  // Radius of the shrinking zone (0: none yet).
  shrinkRadius = 0;
  protected level: SkirmishBotLevel = SKIRMISH_BOT_LEVELS.normal;
  // Whether this bot strikes the team's target for this round (drawn per round from its level).
  private followsFocus = true;
  // A clumsy bot may strike, this round, an enemy drawn at random instead of the right one (drawn per round from its
  // errors: never at its best).
  private strays = false;
  private strayId: string | null = null;
  // How a clumsy bot misreads its distance to each enemy this round (factor, drawn the first time it is needed).
  private distanceBias = new Map<string, number>();
  protected misreadDistance(enemy: PlayerRuntime, error: number): number {
    const misjudge = this.level.misjudge;
    if (misjudge <= 0) return this.distanceTo(enemy);
    let bias = this.distanceBias.get(enemy.id);
    if (bias === undefined) {
      bias = 1 + (Math.random() * 2 - 1) * error * misjudge;
      this.distanceBias.set(enemy.id, bias);
    }
    return this.distanceTo(enemy) * bias;
  }

  setLevel(level: SkirmishBotLevel) {
    this.level = level;
    this.errors = level.errors;
    this.pace = level.pace;
    this.reflexes = level.reflexes;
    this.judgement = SCORE_NOISE * level.misjudge;
  }

  // A new round: everyone in the pens, nothing to do until the fight.
  protected prepare() {
    this.stop();
    this.followsFocus = Math.random() < this.level.focus;
    this.strays = HUMAN_ERRORS.enabled && Math.random() < Math.min(WRONG_TARGET_MAX, HUMAN_ERRORS.wrongTarget * (this.level.errors - 1));
    this.strayId = null;
    this.distanceBias.clear();
    this.seized.clear();
    this.nets.clear();
    // Each round, the enemies are noticed afresh when the gates rise (reaction delay of its level).
    this.forgetNoticed();
  }

  // Whether it seizes this right moment: drawn once for each (a cast, a Charge) and each ability that could answer it.
  private seized = new Map<string, boolean>();
  protected seizes(abilityId: string, enemy: PlayerRuntime, moment: number): boolean {
    const key = `${abilityId} ${enemy.id} ${moment}`;
    let drawn = this.seized.get(key);
    if (drawn === undefined) {
      drawn = !HUMAN_ERRORS.enabled || Math.random() < SEIZE * (1 - this.level.misjudge);
      this.seized.set(key, drawn);
    }
    return drawn;
  }

  // Drawn once for each net: a clumsy bot lets itself be pushed more often.
  private nets = new Map<number, boolean>();
  protected override dodgesNet(net: IceWall): boolean {
    if (!HUMAN_ERRORS.enabled) return true;
    let drawn = this.nets.get(net.id);
    if (drawn === undefined) this.nets.set(net.id, (drawn = Math.random() < ROUND_NET.chance * (1 - 0.8 * this.level.misjudge)));
    return drawn && this.combat.now - net.raisedAt >= ROUND_NET.delay * (1 + this.level.misjudge);
  }

  // At gunpoint, an ability it would die of is not worth it. (Its auto attack waits by itself, see attackHeld.)
  private get atGunpoint(): boolean {
    return this.self.has("heldUp") && this.self.state.hp <= HELD_UP && this.level.misjudge < 0.5;
  }

  protected override tryUse(abilityId: string, target?: PlayerRuntime, aim: GroundAim | null = null): boolean {
    return !this.atGunpoint && super.tryUse(abilityId, target, aim);
  }

  // (What holds for every class comes on top of its own notes.)
  protected override choose(choices: Parameters<BotBrain["choose"]>[0], urgentOnly = false) {
    super.choose([...choices, this.outOfSand(), ...this.fromPocket(), ...this.fromCrowd()], urgentOnly);
  }

  // The crowd it paid still throws for it, like for a dead player.
  protected override thinkDead() {
    super.choose(this.fromCrowd());
  }

  // A tornado on a fighter from afar: it steps out of it. (At close quarters, the blows are worth more.)
  private outOfSand() {
    if (isMelee(this.self) || this.self.immobilized || this.isCasting) return undefined;
    const { x, z } = this.self.state;
    const sand = this.combat.whirling.find((t) => t.team !== this.self.state.team && distance(t, { x, z }) <= t.effect.radius + 0.5);
    if (!sand) return undefined;
    const away = facingTowards(sand, { x, z });
    const at = { x: x + Math.sin(away) * 4, z: z + Math.cos(away) * 4 };
    return { name: "sort de la tornade", score: 57, urgent: true, act: () => (this.moveTo(at, 0.3), true) };
  }

  protected override safeAt({ x, z }: Position): boolean {
    return this.shrinkRadius <= 0 || Math.hypot(x, z) <= this.shrinkRadius - 1;
  }

  // The enemies charging one of its team (itself included), and at whom.
  protected charging(enemies: PlayerRuntime[]) {
    return enemies.flatMap((enemy) => {
      const goal = this.player_(enemy.charge?.targetId);
      return goal ? [{ enemy, goal, moment: enemy.charge!.startedAt }] : [];
    });
  }

  // Something raised already will still bar its way there (a Charge, or a minecart) as it comes: it may be gone by then, and
  // a net walks.
  protected barred(enemy: PlayerRuntime, to: Position): boolean {
    const walls = this.combat.raised.filter((w) => wallHolds(w, enemy.state.team));
    if (!walls.length) return false;
    const gap = distance(enemy.state, to);
    const after = (t: number) => {
      if (!enemy.cart) return chargeAhead(enemy, to, t);
      const share = gap > 1e-6 ? Math.min(1, (enemy.cart.effect.speed * t) / gap) : 1;
      return { at: { x: enemy.state.x + (to.x - enemy.state.x) * share, z: enemy.state.z + (to.z - enemy.state.z) * share }, arrived: share >= 1 };
    };
    let from: Position = enemy.state;
    for (let t = 0.05; t < 2; t += 0.05) {
      const { at, arrived } = after(t);
      for (const { line, until, walk } of walls) {
        if (until <= this.combat.now + t) continue;
        const [dx, dz] = walk ? [Math.sin(walk.angle) * walk.speed * t, Math.cos(walk.angle) * walk.speed * t] : [0, 0];
        if (wallBlocks(from, at, { ...line, x1: line.x1 + dx, z1: line.z1 + dz, x2: line.x2 + dx, z2: line.z2 + dz }, PLAYER_RADIUS)) return true;
      }
      if (arrived) return false;
      from = at;
    }
    return false;
  }

  // Where to raise this ability across a Charge it seizes, if it is ready.
  protected acrossCharge(abilityId: string, enemies: PlayerRuntime[], barrier: Barrier): { at: Position; from: Position } | undefined {
    if (!this.has(abilityId) || !this.isReady(abilityId)) return undefined;
    for (const { enemy, goal, moment } of this.charging(enemies)) {
      const at = !this.barred(enemy, goal.state) && this.seizes(abilityId, enemy, moment) ? wallAgainstCharge(this.self.state, enemy, goal.state, barrier) : undefined;
      // (A net needs room to walk.)
      if (at && this.combat.netFits(this.self, getAbility(abilityId)!, this.aimAt(at))) return { at, from: enemy.state };
    }
    // A minecart: whoever is about to stand under its crash is no better off.
    for (const enemy of enemies) {
      if (!enemy.cart || !enemy.forced || !this.seizes(abilityId, enemy, enemy.cart.startedAt)) continue;
      const at = wallAgainstCart(this.self.state, enemy, barrier);
      if (!at || [this.self, ...this.otherAllies()].some((a) => distance(a.state, at) <= CART.impact.radius + 1)) continue;
      // (The decor or something raised already stops it before.)
      if (!this.combat.sees(enemy.state, at) || this.barred(enemy, at)) continue;
      if (this.combat.netFits(this.self, getAbility(abilityId)!, this.aimAt(at))) return { at, from: enemy.state };
    }
    return undefined;
  }

  // A wall, a pillar or a net raised there; a clumsy bot aims off. onto: where a pillar falls.
  protected raise(abilityId: string, at: Position, onto?: Position): boolean {
    const { x, z } = this.self.state;
    const angle = Math.atan2(at.x - x, at.z - z) + (Math.random() * 2 - 1) * WALL_AIM_ERROR * Math.max(0, this.level.misjudge);
    const d = Math.hypot(at.x - x, at.z - z);
    return this.tryUse(abilityId, undefined, { angle, at: { x: x + Math.sin(angle) * d, z: z + Math.cos(angle) * d }, ...(onto ? { fall: facingTowards(at, onto) } : {}) });
  }

  protected think() {
    // An elemental it shot down is gone, or an idol holds none of its allies any more: back on the enemy to strike (the auto-attack stopped with its death).
    const aimed = this.self.targetId ? this.world.players.get(this.self.targetId) : undefined;
    if (aimed?.owner && (!aimed.alive || (aimed.state.classId === "idol" && !this.holdsAlly(aimed)))) this.combat.setTarget(this.self.id, this.target()?.id ?? null);
    this.decide(false);
  }

  private holdsAlly(idol: PlayerRuntime): boolean {
    return this.allies().some((a) => a.getEffect("entranced")?.sourceId === idol.id);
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

  // (A toad is left alone, any blow would free it, unless nobody else is left: it grows back meanwhile.)
  protected enemies(): PlayerRuntime[] {
    const all = super.enemies();
    // (Counting those it cannot touch for now, a swarm of bats: they are coming back.)
    const others = [...this.world.players.values()].some((p) => p.alive && !p.owner && p.state.team !== this.self.state.team && !p.has("toad"));
    return others ? all.filter((e) => !e.has("toad")) : all;
  }

  // The enemy players (not their elementals, which are only shot down: see elemental()).
  protected foes(): PlayerRuntime[] {
    return this.enemies().filter((e) => !e.owner);
  }

  // Where each enemy was last seen.
  private readonly seenAt = new Map<string, { x: number; z: number }>();

  // The enemy to strike: the team's target, or for a bot that does not follow it (clumsy), the nearest; a bot that
  // strays this round keeps an enemy drawn at random while it is in sight (another is drawn when it is gone).
  protected target(): PlayerRuntime | undefined {
    const foes = this.foes();
    for (const { id, state } of foes) this.seenAt.set(id, { x: state.x, z: state.z });
    if (this.strays && foes.length > 0) {
      let stray = foes.find((f) => f.id === this.strayId);
      if (!stray) {
        stray = foes[Math.floor(Math.random() * foes.length)];
        this.strayId = stray.id;
      }
      return stray;
    }
    const focus = this.player_(this.reading?.focus);
    // (From afar, smoke hides the target: whoever can still be aimed at meanwhile.)
    const clear = isMelee(this.self) ? foes : foes.filter((e) => !this.combat.hidden(this.self, e));
    const open = clear.length > 0 ? clear : foes;
    if (focus && this.followsFocus && open.includes(focus)) return focus;
    return this.nearest(open) ?? (focus?.has("toad") || focus?.has("vanished") ? undefined : focus);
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
    if (others.length === 0 || this.foes().some((e) => this.distanceTo(e) < REGROUP_DISTANCE)) return undefined;
    const nearest = this.nearest(others);
    return nearest && this.distanceTo(nearest) > REGROUP_DISTANCE ? nearest : undefined;
  }

  // --- Fire elementals (enemy summons: any blow kills one) ---

  // The enemy elemental worth killing within reach: the nearest of those close to the bot, or chasing it or an ally
  // near it. threat: how pressing (it strikes the bot itself, or an ally in danger).
  protected elemental(reach: number): { imp: PlayerRuntime; threat: number } | undefined {
    const danger = this.reading?.danger;
    const imps = this.enemies().filter((e) => {
      if (!e.owner || this.distanceTo(e) > reach) return false;
      // (An idol: to free those it holds.)
      if (e.state.classId === "idol") return this.holdsAlly(e);
      if (isImage(e)) return this.distanceTo(e) <= IMAGE_WORTH;
      // (A mirror breaks at one blow, but takes one: only worth it for who is right there.)
      if (isMirror(e)) return this.distanceTo(e) <= MIRROR_WORTH;
      if ((isGolem(e) || isBallista(e) || e.state.classId === "specter") && e.state.hp > GOLEM_WORTH) return false;
      const chased = this.player_(e.targetId);
      return this.distanceTo(e) <= ELEMENTAL_WALK || (!!chased && chased.state.team === this.self.state.team);
    });
    const imp = this.nearest(imps);
    if (!imp) return undefined;
    const threat = imp.state.classId === "idol" || imp.targetId === this.self.id || (danger && imp.targetId === danger) ? 1 : 0;
    return { imp, threat };
  }

  // Nothing between them, neither obstacle nor smoke.
  protected sees(enemy: PlayerRuntime): boolean {
    return this.combat.sees(this.self.state, enemy.state) && !this.combat.hidden(this.self, enemy);
  }

  // A caster shoots it down with its auto-attack (a bolt kills it): the target changes, the bolt goes at the next
  // swing; closer when it is out of reach or out of sight.
  // (A composed bar without its usual spell shoots at the team's target the same way.)
  protected shoot(imp: PlayerRuntime): boolean {
    const reach = (this.self.classDef.autoAttack.range ?? MELEE_RANGE) - 1;
    if (this.distanceTo(imp) > reach || !this.sees(imp)) {
      // (Hidden by smoke: nothing but arm's length helps.)
      this.moveTo(imp.state, this.combat.hidden(this.self, imp) ? 1 : Math.min(reach - 2, 8));
      return true;
    }
    this.combat.setTarget(this.self.id, imp.id);
    this.combat.faceTarget(this.self.id);
    if (!this.self.state.attacking) this.combat.attack(this.self.id);
    return true;
  }

  // Disarmed: the weapons lie a few steps away, walking onto them ends it. A clumsy bot may not think of it.
  protected weaponsToPick(): Position | undefined {
    const drop = this.self.droppedWeapons;
    if (!drop || !this.self.has("disarmed") || this.self.immobilized) return undefined;
    // (Fallen out of the zone: it would step back and forth at its edge.)
    if (this.shrinkRadius > 0 && Math.hypot(drop.x, drop.z) > this.shrinkRadius - SHRINK_MARGIN) return undefined;
    return this.seizes("disarmed", this.self, drop.x) ? drop : undefined;
  }

  protected aimAt(at: Position) {
    const { x, z } = this.self.state;
    return { angle: Math.atan2(at.x - x, at.z - z), at: { x: at.x, z: at.z } };
  }

  // A spell on an enemy, coming closer when it is out of reach or out of sight (stopping at reach would stand still
  // behind the pillar).
  protected cast(abilityId: string, enemy: PlayerRuntime): boolean {
    if (!this.has(abilityId)) return false;
    const reach = Math.min(spellRange(getAbility(abilityId)!, this.self.has("nearSight")), 28) - 1;
    if (this.distanceTo(enemy) > reach) {
      this.moveTo(enemy.state, reach - 2);
      return true;
    }
    if (!this.sees(enemy)) {
      this.moveTo(enemy.state, 1);
      return true;
    }
    return this.tryUse(abilityId, enemy);
  }

  // No enemy to strike in sight: towards the team's target, else the nearest enemy, else the centre.
  protected advance() {
    const enemy = this.player_(this.reading?.focus) ?? this.nearest([...this.world.players.values()].filter((p) => p.alive && p.state.team !== this.self.state.team));
    // (Vanished: to where she was last seen.)
    const at = enemy?.has("vanished") ? this.seenAt.get(enemy.id) : enemy?.state;
    this.moveTo(at ?? { x: 0, z: 0 }, at ? MELEE_RANGE - 1 : 2);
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
    // Any other cast at hand: the blow then comes back twice as soon.
    const casting = cut ? undefined : this.nearest(this.foes().filter((e) => e.state.castAbility && this.canBash(e) && this.distanceTo(e) <= MELEE_RANGE + 1 && this.seizes("shieldBash", e, e.state.castSeq)));
    const care = saving ? saving.urgency : 0;
    const stray = this.strayed();
    // Guard (a zone around the Guardian): raised as soon as an ally within it is struck in the melee, the more allies
    // and the more pressing, the better.
    const struck = this.canGuard() ? this.otherAllies().filter((a) => this.combat.now - a.lastMeleeHitAt < STRUCK_FOR && this.distanceTo(a) <= GUARD_RADIUS) : [];
    // An enemy elemental at hand: one blow and it is gone.
    const pest = this.elemental(ELEMENTAL_WALK);
    const weapons = this.weaponsToPick();
    // Riposte, open for a few seconds after a block: on whoever is at hand, rather one who fights with a weapon.
    const open = this.has("riposte") && this.isReady("riposte") && this.combat.now - this.self.lastBlockAt <= REACTIVE_WINDOW;
    const atHand = open ? this.foes().filter((e) => this.distanceTo(e) <= MELEE_RANGE && !e.has("meleeImmune")) : [];
    const armed = this.nearest(atHand.filter((e) => isMelee(e) && !e.has("disarmed") && !e.has("immuneDisarm")));
    const riposte = armed ?? this.nearest(atHand);
    // Battering Ram: into an obstacle (it stuns), or away from the ally it is killing.
    const cornered = this.canRam() ? this.nearest(this.foes().filter((e) => this.distanceTo(e) <= MELEE_RANGE + 1 && !e.has("stun") && !e.has("immuneStun") && this.hitsObstacle(e))) : undefined;
    // Rift: between the enemies who run at an ally with a weapon and that ally. Idol: on several enemies at once, or on
    // whoever is killing an ally.
    const rift = this.has("rift") && this.isReady("rift") && !this.self.has("disarmed") ? this.riftAcross() : undefined;
    const parry = this.riftAgainstRun(this.foes());
    const held = this.has("idol") && this.isReady("idol") ? this.idolCatch() : [];
    this.choose(
      [
        this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
        // (Above the plain attack at its highest when it holds two or parts an ally in danger from its attacker.)
        held.length > 1 && { name: "plante son idole", score: 88 + held.length, urgent: true, act: () => this.tryUse("idol") },
        held.length === 1 && attacker === held[0] && { name: "détourne qui tue un allié", score: 52 + 40 * care, act: () => this.tryUse("idol") },
        parry !== undefined && { name: "arrête une Charge d'une Faille", score: 91, urgent: true, act: () => this.tryUse("rift", undefined, { angle: parry, at: null }) },
        rift && { name: "fend le sol", score: 74 + 14 * rift.cut + 10 * care, act: () => this.tryUse("rift", undefined, { angle: rift.angle, at: null }) },
        weapons && { name: "ramasse ses armes", score: 92, urgent: true, act: () => (this.moveTo(weapons, 0.3), true) },
        // (Above the plain attack at its highest, 85: both come with the same steps.)
        riposte && { name: "riposte", score: armed ? 90 : 87, urgent: true, act: () => this.tryUse("riposte", riposte) },
        cornered && { name: "projette contre un obstacle", score: 88, act: () => this.ram(cornered) },
        attacker && saving && this.canRam() && !attacker.has("stun") && this.throwsAway(attacker, saving.ally) && { name: "projette qui tue un allié", score: 46 + 42 * care, act: () => this.ram(attacker) },
        pest && { name: "écrase un élémentaire", score: 52 + 20 * pest.threat, act: () => {
            this.meleeAttack(pest.imp);
            return true;
          } },
        cut && { name: "coupe un soin", score: 82, urgent: true, act: () => this.bash(cut) },
        casting && { name: "assomme qui incante", score: 78, urgent: true, act: () => this.bash(casting) },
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

  // The way to open the Rift that cuts the most melee enemies off the ally they strike or run at (not the Guardian).
  private riftAcross(): { angle: number; cut: number } | undefined {
    const ways = this.foes().flatMap((e) => {
      const ally = this.player_(e.targetId);
      const chases = isMelee(e) && !e.incapacitated && !!ally && ally !== this.self && !ally.owner && ally.state.team === this.self.state.team;
      return chases && distance(e.state, ally.state) <= RIFT_WAY ? [{ from: e.state, to: ally.state }] : [];
    });
    if (!ways.length) return undefined;
    let best: { angle: number; cut: number } | undefined;
    for (let i = 0; i < RIFT_ANGLES; i++) {
      const angle = (i / RIFT_ANGLES) * Math.PI * 2;
      const line = riftLine(this.self.state, angle, RIFT, (at) => this.combat.sees(this.self.state, at));
      const cut = ways.filter(({ from, to }) => {
        if (!wallBlocks(from, to, line, PLAYER_RADIUS)) return false;
        // (Cut near an end, it is walked round in two steps.)
        const middle = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
        return Math.min(distance(middle, { x: line.x1, z: line.z1 }), distance(middle, { x: line.x2, z: line.z2 })) >= RIFT_ROUND;
      }).length;
      if (cut > (best?.cut ?? 0)) best = { angle, cut };
    }
    return best;
  }

  // The way to open the Rift across a Charge at an ally, or a minecart, that it seizes: it comes in time, as far as can be
  // from its ends. (Charged itself, it cannot: the Rift runs from its feet.)
  private riftAgainstRun(enemies: PlayerRuntime[]): number | undefined {
    if (!this.has("rift") || !this.isReady("rift") || this.self.has("disarmed")) return undefined;
    const runs = this.charging(enemies).flatMap(({ enemy, goal, moment }) => {
      if (goal === this.self || this.barred(enemy, goal.state)) return [];
      const { at, arrived } = chargeAhead(enemy, goal.state, RIFT_DELAY + 0.05);
      const gap = distance(at, goal.state) - CHARGE_STOP_DISTANCE;
      return !arrived && gap > 1 && this.seizes("rift", enemy, moment) ? [{ from: at, way: facingTowards(at, goal.state), gap, room: 0 }] : [];
    });
    for (const enemy of enemies) {
      const way = enemy.forced?.direction;
      if (!enemy.cart || !way) continue;
      const ahead = (metres: number) => ({ x: enemy.state.x + way.x * metres, z: enemy.state.z + way.z * metres });
      const run = enemy.cart.effect.speed * (RIFT_DELAY + 0.1) + 1;
      if (!this.combat.sees(enemy.state, ahead(run)) || this.barred(enemy, ahead(run + RIFT_CART_WAY)) || !this.seizes("rift", enemy, enemy.cart.startedAt)) continue;
      runs.push({ from: ahead(run), way: Math.atan2(way.x, way.z), gap: RIFT_CART_WAY, room: CART.impact.radius + 1 });
    }
    let best: { angle: number; clear: number } | undefined;
    for (const { from, way, gap, room } of runs) {
      for (let i = 0; i < RIFT_ANGLES; i++) {
        const angle = (i / RIFT_ANGLES) * Math.PI * 2;
        if (Math.abs(Math.sin(angle - way)) < 0.5) continue;
        const line = riftLine(this.self.state, angle, RIFT, (at) => this.combat.sees(this.self.state, at));
        // Where it is stopped.
        let at: Position | undefined;
        for (let d = 0.5; d <= gap && !at; d += 0.5) {
          const spot = { x: from.x + Math.sin(way) * d, z: from.z + Math.cos(way) * d };
          if (wallBlocks(from, spot, line, PLAYER_RADIUS)) at = spot;
        }
        if (!at || !this.combat.sees(from, at)) continue;
        const clear = Math.min(distance(at, { x: line.x1, z: line.z1 }), distance(at, { x: line.x2, z: line.z2 }));
        if (clear <= (best?.clear ?? 1)) continue;
        // (No ally under the crash of a minecart; nor itself, which goes on walking meanwhile.)
        const stopped = at;
        if (room && (distance(this.self.state, stopped) <= room + RIFT_WALK || this.otherAllies().some((a) => distance(a.state, stopped) <= room))) continue;
        best = { angle, clear };
      }
      if (best) return best.angle;
    }
    return undefined;
  }

  // The enemies its idol would catch now.
  private idolCatch(): PlayerRuntime[] {
    const spot = idolSpot(this.self.state);
    return this.foes().filter((e) => distance(spot, e.state) <= IDOL_REACH && !e.incapacitated && !e.has("immuneEntranced") && this.combat.sees(spot, e.state));
  }

  // Charge is on the bar and ready, the enemy within its reach (not too close), and not out of reach of melee
  // (Rampart: neither damage nor stun).
  // A clumsy Guardian misreads the distance, the same way for an enemy all the round: it misses charges it could make,
  // or tries one from too close or too far, which the server refuses.
  private canCharge(enemy: PlayerRuntime): boolean {
    if (!this.has("charge") || !this.isReady("charge") || enemy.has("meleeImmune")) return false;
    // Already stunned: its stun would be wasted, and the next one halved.
    if (enemy.has("stun")) return false;
    // An ice wall across the way would stop it there.
    if (this.combat.walls.some((wall) => wallBlocks(this.self.state, enemy.state, wall, PLAYER_RADIUS))) return false;
    const distance = this.misreadDistance(enemy, CHARGE_DISTANCE_ERROR);
    return distance >= CHARGE_REACH.min && distance <= CHARGE_REACH.max;
  }

  // A clumsy Guardian sometimes charges another enemy within reach than the one it meant.
  private charge(enemy: PlayerRuntime): boolean {
    const misjudge = this.level.misjudge;
    if (misjudge > 0 && Math.random() < CHARGE_WRONG_TARGET * misjudge) {
      const others = this.foes().filter((e) => e !== enemy && !e.has("meleeImmune") && this.distanceTo(e) >= CHARGE_REACH.min && this.distanceTo(e) <= CHARGE_REACH.max);
      if (others.length > 0) return this.tryUse("charge", others[Math.floor(Math.random() * others.length)]) || this.fumbled();
    }
    return this.tryUse("charge", enemy) || this.fumbled();
  }

  // A refused charge (misread distance, no line of sight): a clumsy Guardian loses this decision standing there, as a
  // player whose key did nothing; at its best it goes on to its next choice.
  private fumbled(): boolean {
    if (this.level.misjudge <= 0) return false;
    this.stop();
    return true;
  }

  // Shield Bash is on the bar, ready, affordable, and the enemy can be stunned.
  private canBash(enemy: PlayerRuntime): boolean {
    return this.has("shieldBash") && this.isReady("shieldBash") && !enemy.has("stun") && !enemy.has("immuneStun");
  }

  private canRam(): boolean {
    return this.has("batteringRam") && this.isReady("batteringRam") && !this.self.has("disarmed");
  }

  // Where the Ram would throw the enemy from where the Guardian stands, with nothing in the way.
  private thrownTo({ state: from }: PlayerRuntime): Position {
    const share = RAM_THROW / (distance(this.self.state, from) || 1);
    return { x: from.x + (from.x - this.self.state.x) * share, z: from.z + (from.z - this.self.state.z) * share };
  }

  // The throw takes the enemy clearly farther from this ally (not over them, nor onto them).
  private throwsAway(enemy: PlayerRuntime, ally: PlayerRuntime): boolean {
    return distance(this.thrownTo(enemy), ally.state) > distance(enemy.state, ally.state) + RAM_THROW * 0.7;
  }

  // Thrown from where the Guardian stands, the enemy would hit a wall, a pillar or an ice wall.
  private hitsObstacle(enemy: PlayerRuntime): boolean {
    const from = enemy.state;
    const to = this.thrownTo(enemy);
    return distance(from, ARENA.move(from, to, PLAYER_RADIUS)) < RAM_THROW - RAM_SHORT || this.combat.standingWalls.some((wall) => wallBlocks(from, to, wall, PLAYER_RADIUS));
  }

  // Into contact, then Battering Ram.
  private ram(enemy: PlayerRuntime): boolean {
    this.meleeAttack(enemy);
    if (this.distanceTo(enemy) <= MELEE_RANGE) this.tryUse("batteringRam", enemy);
    return true;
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
    const enemies = this.foes();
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
    // A clumsy Priest misjudges the reach of its Shockwave: it may throw it at enemies still out of it.
    const waveReach = this.level.misjudge > 0 ? SHOCKWAVE_RADIUS * (1 + SHOCKWAVE_OVERREACH * this.level.misjudge * Math.random()) : SHOCKWAVE_RADIUS;
    const pressed = shockwave && threats.some((e) => this.distanceTo(e) <= waveReach);
    const caster = shockwave && enemies.some((e) => e.state.castAbility !== "" && this.distanceTo(e) <= waveReach);
    // An enemy elemental after the team: shot down with the auto-attack (heals pass first when they press).
    const pest = this.elemental(ELEMENTAL_SHOT);
    // The instant ones of a composed bar: kept off an ally who already has it.
    const renewable = (a: PlayerRuntime) => this.has("renew") && this.isReady("renew") && !a.effects.some((e) => e.kind === "renew" && e.sourceId === self.id);
    const shield = danger && this.has("divineShield") && this.isReady("divineShield") && !danger.ally.has("divineShield");
    // Hauled out of the fight: an ally close to death far from the Priest, who has no enemy at hand.
    const called =
      danger && danger.ally !== self && this.has("faithCall") && this.isReady("faithCall") && threats.length === 0 && this.hpRatio(danger.ally) <= CALL_LIFE && this.distanceTo(danger.ally) >= CALL_MIN && enemies.some((e) => distance(e.state, danger.ally.state) <= CALL_THREAT)
        ? danger.ally
        : undefined;
    this.choose(
      [
        this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
        shield && { name: "protège l'allié en danger d'un Bouclier", score: 62 + 40 * danger.urgency, urgent: true, act: () => this.help("divineShield", danger.ally) },
        called && { name: "appelle l'allié en danger", score: 48 + 45 * danger!.urgency, act: () => this.help("faithCall", called) },
        danger && renewable(danger.ally) && { name: "renouveau sur l'allié en danger", score: 57 + 40 * danger.urgency, act: () => this.help("renew", danger.ally) },
        hurt && renewable(hurt) && { name: "renouveau sur un blessé", score: 34 + 40 * (1 - this.hpRatio(hurt)), act: () => this.help("renew", hurt) },
        target && this.has("lightPillar") && this.isReady("lightPillar") && { name: "colonne sur la cible commune", score: 26 + 40 * offense + (target.immobilized ? 15 : 0), act: () => this.cast("lightPillar", target) },
        // Pushed away rather than fled: the Priest keeps its place, Light Step kept for when the wave is spent.
        pressed && { name: "repousse la mêlée d'une Onde", score: 90, urgent: true, act: () => this.tryUse("holyShockwave") },
        caster && { name: "interrompt d'une Onde", score: 80, urgent: true, act: () => this.tryUse("holyShockwave") },
        // Struck in the melee: out of it in one step if Light Step is on the bar, its halo left to the allies.
        // Only a threat at hand: one just thrown back by the Shockwave still counts as a threat for a moment.
        threats.some((e) => this.distanceTo(e) <= PRIEST_DANGER_RADIUS && !e.forced) && this.has("lightStep") && this.isReady("lightStep") && !self.immobilized && { name: "s'échappe d'un Pas de lumière", score: 88, urgent: true, act: () => this.lightStepAway(threats) },
        // A hit only sets a heal back (it no longer cuts it): an ally close to death is healed under the blows, the
        // Priest steps away otherwise.
        threats.length > 0 && { name: "fuit la mêlée", score: 60 + 20 * (1 - this.hpRatio(self)), urgent: true, act: () => this.flee(threats) },
        // The ally who will die first, before anything else when it is close.
        danger && { name: "soigne l'allié en danger", score: 55 + 40 * danger.urgency, urgent: deathTime < HEAL_URGENT * (1 - 0.7 * this.level.misjudge), act: () => this.help("heal", danger.ally) },
        hurt && { name: "soigne un blessé", score: 30 + 40 * (1 - this.hpRatio(hurt)), act: () => this.help("heal", hurt) },
        pest && { name: "abat un élémentaire", score: 45 + 25 * pest.threat, act: () => this.shoot(pest.imp) },
        target && prepares && this.canSmite() && { name: "châtie pour soigner vite", score: 60, act: () => this.smite(target) },
        target && this.canSmite() && { name: "châtie la cible commune", score: 25 + 40 * offense, act: () => this.smite(target) },
        closest && this.distanceTo(closest) < PRIEST_MIN_DISTANCE && { name: "garde ses distances", score: 22, act: () => this.flee([closest]) },
        stray && { name: "rejoint son équipe", score: 20, act: () => this.moveTo(stray.state, 6) },
        // (With Smite, it already keeps shooting at the enemy it smote.)
        target && !this.has("smite") && { name: "tire sur la cible commune", score: 15, act: () => (this.combat.setTarget(self.id, target.id), this.keepBehind()) },
        { name: "suit son équipe", score: 10, act: () => this.keepBehind() },
      ],
      urgentOnly,
    );
  }

  // Light Step away from the melee: it turns away first and blinks that way; a clumsy Priest sometimes blinks the way it
  // was already going, towards the enemy as like as not.
  private lightStepAway(threats: PlayerRuntime[]): boolean {
    const misjudge = this.level.misjudge;
    const unturned = misjudge > 0 && Math.random() < BLINK_UNTURNED * misjudge;
    if (!unturned && !this.fleeNow(threats)) return false;
    return this.tryUse("lightStep");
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

  // A spell on an ally, coming closer when it is out of reach or out of sight.
  private help(abilityId: string, ally: PlayerRuntime): boolean {
    const ability = getAbility(abilityId);
    if (!ability || !this.has(abilityId)) return false;
    const self = this.self;
    const reach = Math.min(HEAL_REACH, spellRange(ability, false) - 1);
    if (this.distanceTo(ally) > reach) {
      this.moveTo(ally.state, Math.min(HEAL_APPROACH, reach - 2));
      return true;
    }
    if (ally !== self && !this.combat.sees(self.state, ally.state)) {
      this.moveTo(ally.state, 1);
      return true;
    }
    if (ability.castTime > 0) this.stop();
    return this.tryUse(abilityId, ally);
  }

  // Smites an enemy, coming closer when it is out of reach or out of sight.
  private smite(enemy: PlayerRuntime): boolean {
    const reach = spellRange(getAbility("smite")!, false) - 1;
    if (this.distanceTo(enemy) > reach) {
      this.moveTo(enemy.state, reach - 2);
      return true;
    }
    // Hidden by an obstacle or smoke: closer until it is in sight (stopping at reach would stand still behind the pillar).
    if (!this.sees(enemy)) {
      this.moveTo(enemy.state, 1);
      return true;
    }
    this.stop();
    return this.tryUse("smite", enemy);
  }

  // Behind the melee of its team, out of reach of the enemy's.
  private keepBehind(): boolean {
    const front = this.nearest(this.otherAllies().filter((a) => isMelee(a)));
    const enemy = this.nearest(this.foes());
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

// --- Arcanist (2026-12-20): the damage from afar. Fireballs on the team's target; its fire elementals rather on the
// enemy casters (a Guardian swats them); Frost Nova on the melee that comes for it or that strikes an ally in danger
// near it; Ice Wall across the way of a melee enemy running at an ally in danger or at an allied caster; enemy
// elementals shot down with its auto-attack; and away from the melee. ---

class SkirmishArcaniste extends SkirmishBot {
  protected decide(urgentOnly: boolean) {
    const self = this.self;
    const enemies = this.foes();
    // Back to its image, even in the middle of a spell: it leaves the melee behind.
    const melee = enemies.filter(isMelee);
    const image = [...this.world.players.values()].find((p) => p.alive && p.owner === self.id && isImage(p));
    const back = image && melee.some((e) => this.distanceTo(e) <= IMAGE_AT_HAND) && melee.every((e) => distance(e.state, image.state) >= IMAGE_CLEAR);
    const safe = image && (this.shrinkRadius <= 0 || Math.hypot(image.state.x, image.state.z) <= this.shrinkRadius - SHRINK_MARGIN);
    if (back && safe && this.tryUse("mirrorImage")) return;
    // A spell under way goes to its end (moving would cut it).
    if (this.isCasting) return;
    const recentlyHit = this.combat.now - self.lastMeleeHitAt < 1.5;
    const threats = enemies.filter((e) => isMelee(e) && (this.distanceTo(e) <= ARCANIST_DANGER_RADIUS || (recentlyHit && e.id === self.lastMeleeAttackerId)));
    const target = this.target();
    const danger = this.danger();
    const offense = this.offense;
    // The melee coming for the Arcanist, or striking the ally in danger within the Nova's reach: held in place.
    const rootable = (e: PlayerRuntime) => !e.has("root") && !e.has("immuneRoot");
    // A clumsy Arcanist misjudges distances: it may throw the Nova at a melee enemy still out of its reach.
    const novaReach = this.level.misjudge > 0 ? NOVA_REACH * (1 + NOVA_OVERREACH * this.level.misjudge * Math.random()) : NOVA_REACH;
    const coming = this.nearest(enemies.filter((e) => isMelee(e) && rootable(e) && this.distanceTo(e) <= novaReach));
    const attackers = (this.reading?.dangerAttackers ?? []).map((id) => this.player_(id)).filter((p): p is PlayerRuntime => !!p && enemies.includes(p));
    const striker = danger && danger.ally !== self ? this.nearest(attackers.filter((e) => rootable(e) && this.distanceTo(e) <= NOVA_RADIUS)) : undefined;
    const canNova = this.has("frostNova") && this.isReady("frostNova");
    // Enemy elementals after the team: one bolt each is enough.
    const pest = this.elemental(ELEMENTAL_SHOT);
    // Its elementals: on an enemy caster (the team's target if it is one), else on the target.
    const casters = enemies.filter((e) => !isMelee(e));
    const summoned = target && casters.includes(target) ? target : (this.nearest(casters) ?? target);
    const canSummon = !!summoned && this.has("fireElementals") && this.isReady("fireElementals");
    // Ice Wall across the way of the melee.
    const wall = this.has("iceWall") && this.isReady("iceWall") ? this.wallAcross(enemies, danger) : undefined;
    // A Charge under way: stopped by the Nova if it passes within its reach as the roots come, or by a wall ahead of
    // its target.
    const novaCharge = canNova && this.charging(enemies).some(({ enemy, goal, moment }) => {
      const { at, arrived } = chargeAhead(enemy, goal.state, NOVA_DELAY + 0.05);
      return !arrived && rootable(enemy) && this.distanceTo(at) <= NOVA_RADIUS && this.seizes("frostNova", enemy, moment);
    });
    const wallCharge = this.acrossCharge("iceWall", enemies, ICE_BARRIER);
    const closest = this.nearest(enemies);
    const stray = this.strayed();
    const chasers = melee.filter((e) => e.targetId === self.id && !e.immobilized);
    const leaves = !image && this.has("mirrorImage") && this.isReady("mirrorImage") && !self.immobilized && chasers.some((e) => this.distanceTo(e) <= IMAGE_CHASED);
    // Its Bubble: struck, or a spell on its way.
    const bubble = this.has("bubble") && this.isReady("bubble") && (threats.length > 0 || this.combat.incoming(self.id).some(({ from }) => !from.owner) || enemies.some((e) => e.state.castAbility && e.state.castTarget === self.id));
    const toad = this.has("toad") && this.isReady("toad") ? this.toadTarget(enemies, target, attackers) : undefined;
    this.choose(
      [
        this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
        bubble && { name: "s'entoure de sa bulle", score: 84, urgent: true, act: () => this.tryUse("bubble") },
        leaves && { name: "laisse un reflet", score: 82, urgent: true, act: () => this.tryUse("mirrorImage") },
        toad && { name: "change un ennemi en crapaud", score: toad.score, act: () => this.cast("toad", toad.enemy) },
        novaCharge && { name: "arrête une Charge d'une nova", score: 92, urgent: true, act: () => this.tryUse("frostNova") },
        wallCharge && { name: "arrête une Charge d'un Mur", score: 91, urgent: true, act: () => this.raiseWall(wallCharge.at) },
        canNova && coming && { name: "nova sur la mêlée qui arrive", score: 85, urgent: true, act: () => this.tryUse("frostNova") },
        canNova && striker && { name: "nova sur qui tue un allié", score: 55 + 35 * danger!.urgency, urgent: true, act: () => this.tryUse("frostNova") },
        threats.length > 0 && { name: "fuit la mêlée", score: 60 + 25 * (1 - this.hpRatio(self)), urgent: true, act: () => this.flee(threats) },
        wall && "at" in wall && { name: "coupe la route de la mêlée d'un Mur", score: wall.score, urgent: true, act: () => this.raiseWall(wall.at) },
        wall && "spot" in wall && { name: "se place pour couper la route d'un Mur", score: wall.score, act: () => this.moveTo(wall.spot, 0.3) },
        pest && { name: "abat un élémentaire", score: 48 + 25 * pest.threat, act: () => this.shoot(pest.imp) },
        canSummon && { name: "lâche ses élémentaires", score: (casters.includes(summoned!) ? 65 : 40) + 25 * offense, act: () => this.cast("fireElementals", summoned!) },
        target && this.has("frostbolt") && this.isReady("frostbolt") && { name: "trait de givre sur la cible commune", score: (target.has("snare") ? 32 : 43) + 40 * offense, act: () => this.cast("frostbolt", target) },
        target && { name: "boule de feu sur la cible commune", score: 35 + 40 * offense, act: () => this.cast("firebolt", target) },
        closest && this.distanceTo(closest) < ARCANIST_MIN_DISTANCE && { name: "garde ses distances", score: 22, act: () => this.flee([closest]) },
        stray && { name: "rejoint son équipe", score: 20, act: () => this.moveTo(stray.state, 6) },
        target && !this.has("firebolt") && { name: "tire sur la cible commune", score: 15, act: () => this.shoot(target) },
        { name: "avance", score: 10, act: () => this.advance() },
      ],
      urgentOnly,
    );
  }

  // Whom to change into a toad: not the one the team strikes, nor one that bleeds, burns or has elementals after it (it
  // would be freed at once). Rather a healer, or whoever is killing an ally.
  private toadTarget(enemies: PlayerRuntime[], target: PlayerRuntime | undefined, attackers: PlayerRuntime[]): { enemy: PlayerRuntime; score: number } | undefined {
    const harried = new Set([...this.world.players.values()].filter((p) => p.alive && p.owner && p.state.team === this.self.state.team).map((p) => p.targetId));
    let best: { enemy: PlayerRuntime; score: number } | undefined;
    for (const enemy of enemies) {
      if (enemy === target || enemy.owner || harried.has(enemy.id) || enemy.incapacitated) continue;
      if (["immuneMez", "magicImmune", "bleeding", "burning", "poisoned", "bubble", "divineShield"].some((kind) => enemy.effects.some((e) => e.kind === kind))) continue;
      if (this.distanceTo(enemy) > TOAD_REACH || !this.combat.sees(this.self.state, enemy.state)) continue;
      const worn = enemy.controls.mez && enemy.controls.mez.until > this.combat.now ? 10 * enemy.controls.mez.count : 0;
      const heals = enemy.classDef.abilities.some((id) => getAbility(id)?.effects.some((e) => e.type === "heal"));
      const score = 80 + (heals ? 6 : 0) + (attackers.includes(enemy) ? 10 : 0) - worn;
      if (!best || score > best.score) best = { enemy, score };
    }
    return best;
  }

  // Where to raise the Ice Wall: across the way of a melee enemy running at the Arcanist itself, at an ally in danger,
  // or at an allied caster it targets. From where the Arcanist stands, it cuts the way or not (wallCut); when it does
  // not, the spot behind the ally from which it would (spot), if the Arcanist can get there in a few steps.
  private wallAcross(
    enemies: PlayerRuntime[],
    danger: { ally: PlayerRuntime; urgency: number } | undefined,
  ): { at: Position; score: number } | { spot: Position; score: number } | undefined {
    const self = this.self;
    let best: { at: Position; score: number } | undefined;
    let move: { spot: Position; score: number } | undefined;
    for (const ally of [self, ...this.otherAllies()]) {
      const endangered = danger?.ally === ally;
      for (const enemy of enemies) {
        if (!isMelee(enemy) || enemy.has("root") || enemy.immobilized) continue;
        if (ally === self ? enemy.targetId !== self.id || this.distanceTo(enemy) > WALL_SELF_PATH : !endangered && (isMelee(ally) || enemy.targetId !== ally.id)) continue;
        const urgency = Math.max(endangered ? danger!.urgency : 0.3, ally === self ? 1 - this.hpRatio(self) : 0);
        const cut = wallCut(self.state, enemy.state, ally.state);
        if (cut) {
          const score = 50 + 35 * urgency + 2 * cut.cut;
          if (!best || score > best.score) best = { at: cut.at, score };
          continue;
        }
        // Stepping aside for it (no damage meanwhile): only for the ally in danger.
        const spot = endangered && ally !== self ? wallSpot(enemy.state, ally.state) : undefined;
        if (spot && Math.hypot(spot.x - self.state.x, spot.z - self.state.z) <= WALL_STEPS && !move) move = { spot, score: 45 + 35 * urgency };
      }
    }
    return best ?? move;
  }

  // Raises it there, a clumsy Arcanist off to a side.
  private raiseWall(at: Position): boolean {
    return this.raise("iceWall", at);
  }
}

// --- Blade (2026-12-24, the Dusk Blade's bar): makes the team's target bleed, then drinks. Lacerate whenever it is
// ready; Bite at three bleeds, or sooner to kill, to live, or before the bleeds run dry; the swarm to reach a target
// or to get out of a fight she is losing; the Blood Moon once at the blows, all the more as she is hurt. Of the four more
// of her catalogue: the Pact opens the bleeds from afar, the Stalk and the Call bring her and her prey together (the Call
// also stops a cast), the Open Wound goes with the blows, first of all when a healer stands. ---

class SkirmishLame extends SkirmishBot {
  // Her prey, noted like her actions: a caster before the front line (at her blows it runs instead of casting), whom
  // she already bled, whoever is close, weak, or struck by the team. A clumsy one takes whom any clumsy bot would.
  protected quarry(): string | null {
    return this.self.targetId;
  }

  protected prey(): PlayerRuntime | undefined {
    const usual = this.target();
    if (this.level.misjudge > 0 && Math.random() < this.level.misjudge) return usual;
    let best: PlayerRuntime | undefined;
    let bestNote = -Infinity;
    for (const foe of this.foes()) {
      const note =
        (isMelee(foe) ? 0 : PREY.caster) +
        PREY.bleed * (bleedOf(this.self, foe)?.value ?? 0) +
        PREY.weak * (1 - this.hpRatio(foe)) +
        (foe === usual ? PREY.focus : 0) +
        (foe.id === this.quarry() ? PREY.kept : 0) -
        PREY.meter * this.distanceTo(foe);
      if (note > bestNote) {
        best = foe;
        bestNote = note;
      }
    }
    return best ?? usual;
  }

  protected decide(urgentOnly: boolean) {
    const weapons = this.weaponsToPick();
    const self = this.self;
    const offense = this.offense;
    const target = this.prey();
    const danger = this.danger();
    const saving = danger && danger.ally !== self ? danger : undefined;
    const enemies = this.foes();
    const attackers = (this.reading?.dangerAttackers ?? []).map((id) => this.player_(id)).filter((p): p is PlayerRuntime => !!p && enemies.includes(p));
    const attacker = saving ? this.nearest(attackers) : undefined;
    const life = this.hpRatio(self);
    const beaten = this.combat.now - self.lastMeleeHitAt < STRUCK_FOR || (this.reading?.danger === self.id);
    const losing = beaten && life < SWARM_FLEE_HP;
    // Scattered: through the target, or away from the blows (the lower her life, the more: even at SWARM_FLEE_HP).
    if (self.has("batSwarm")) {
      return this.choose(
        [
          this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
          weapons && { name: "ramasse ses armes", score: 92, urgent: true, act: () => (this.moveTo(weapons, 0.3), true) },
          { name: "fuit en nuée", score: 80 * (1 - life / (2 * SWARM_FLEE_HP)), urgent: true, act: () => this.flee(enemies) },
          target && { name: "traverse sa cible en nuée", score: 40, urgent: true, act: () => this.moveTo(target.state, 0.5) },
        ],
        urgentOnly,
      );
    }
    const swarm = this.has("batSwarm") && this.isReady("batSwarm");
    // Whom to bite: the enemy at hand who bleeds the most.
    const bitten = this.has("bite") && this.isReady("bite") ? this.mostBleeding(enemies) : undefined;
    const contact = !!target && this.distanceTo(target) <= MELEE_RANGE;
    const moon = this.has("bloodMoon") && this.isReady("bloodMoon") && contact && !self.has("root");
    const pest = this.elemental(ELEMENTAL_WALK);
    const stray = this.strayed();
    const gap = target ? this.distanceTo(target) : Infinity;
    const bleeds = target ? (bleedOf(self, target)?.value ?? 0) : 0;
    const seen = !!target && this.combat.sees(self.state, target.state);
    const pact = this.has("bloodPact") && this.isReady("bloodPact") && seen && gap <= PACT.reach && bleeds < PACT.bleeds && self.state.hp > PACT.life;
    const stalk = this.has("stalk") && this.isReady("stalk") && seen && bleeds > 0 && gap >= STALK_REACH.min && gap <= STALK_REACH.max && !self.has("root");
    const calls = this.has("bloodCall") && this.isReady("bloodCall");
    const call = calls && seen && bleeds > 0 && gap >= CALL_REACH.min && gap <= CALL_REACH.max;
    const silenced = calls ? this.castToStop(enemies) : undefined;
    const wound = this.has("openWound") && this.isReady("openWound") && contact && !self.has("disarmed") && !target!.has("openWound");
    const healer = enemies.some((e) => e.state.classId === "pretre");
    this.choose(
      [
        this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
        weapons && { name: "ramasse ses armes", score: 92, urgent: true, act: () => (this.moveTo(weapons, 0.3), true) },
        silenced && { name: "coupe un sort par l'Appel du sang", score: 86, urgent: true, act: () => this.tryUse("bloodCall", silenced) },
        pact && { name: "ouvre un saignement de loin", score: 52 + 40 * offense - 20 * (1 - life), act: () => this.tryUse("bloodPact", target) },
        stalk && { name: "surgit dans le dos de sa proie", score: 51 + 40 * offense, act: () => this.tryUse("stalk", target) },
        call && { name: "attire sa proie", score: 49 + 40 * offense, act: () => this.tryUse("bloodCall", target) },
        wound && { name: "ouvre une plaie", score: (healer ? 50 : 48) + 40 * offense, act: () => this.tryUse("openWound", target) },
        swarm && this.seesBlowComing(enemies) && { name: "esquive en nuée", score: 80, urgent: true, act: () => this.tryUse("batSwarm") },
        swarm && losing && { name: "s'échappe en nuée", score: 88, urgent: true, act: () => this.tryUse("batSwarm") },
        bitten && { name: "mord", score: this.biteScore(bitten, life), act: () => this.tryUse("bite", bitten) },
        moon && { name: "appelle la Lune de sang", score: 50 + 25 * offense + 20 * (1 - life), act: () => this.tryUse("bloodMoon") },
        // (Rooted away from her target: the swarm frees her.)
        swarm && target && gap >= (self.has("root") ? MELEE_RANGE : SWARM_REACH.min) && gap <= SWARM_REACH.max && { name: "fond sur la cible en nuée", score: 48 + 40 * offense, act: () => this.tryUse("batSwarm") },
        pest && { name: "écrase un élémentaire", score: 44 + 20 * pest.threat, act: () => {
            this.meleeAttack(pest.imp);
            return true;
          } },
        attacker && { name: "frappe qui tue un allié", score: 38 + 40 * saving!.urgency, act: () => this.fight(attacker) },
        target && { name: "attaque la cible commune", score: 47 + 40 * offense, act: () => this.fight(target) },
        stray && { name: "rejoint son équipe", score: 20, act: () => this.moveTo(stray.state, 4) },
        { name: "avance", score: 10, act: () => this.advance() },
      ],
      urgentOnly,
    );
  }

  // A spell in flight, a cast about to end or a Charge will fall on her while she is scattered (a moment she seizes).
  private seesBlowComing(enemies: PlayerRuntime[]): boolean {
    const self = this.self;
    if (this.combat.incoming(self.id).some(({ from, time }) => !from.owner && time <= DODGE_WITHIN && this.seizes("batSwarm", from, from.state.castSeq))) return true;
    return enemies.some((e) => {
      if (e.charge?.targetId === self.id) return chargeAhead(e, self.state, DODGE_WITHIN).arrived && this.seizes("batSwarm", e, e.charge.startedAt);
      return !!e.state.castAbility && e.state.castTarget === self.id && castLands(e, self) <= DODGE_WITHIN && this.seizes("batSwarm", e, e.state.castSeq);
    });
  }

  // A bleeding enemy within reach of the Call whose cast would be stopped before it ends (a moment she seizes).
  private castToStop(enemies: PlayerRuntime[]): PlayerRuntime | undefined {
    return enemies.find((e) => {
      const { castAbility, castDuration, castElapsed, castSeq } = e.state;
      const away = this.distanceTo(e);
      // (The blood takes a moment to reach it; right at hand, it would not move.)
      return !!castAbility && castDuration - castElapsed > 0.35 && away > MELEE_RANGE && away <= CALL_REACH.max && !!bleedOf(this.self, e) && this.combat.sees(this.self.state, e.state) && this.seizes("bloodCall", e, castSeq);
    });
  }

  private mostBleeding(enemies: PlayerRuntime[]): PlayerRuntime | undefined {
    const bleeds = (e: PlayerRuntime) => bleedOf(this.self, e)?.value ?? 0;
    return enemies.filter((e) => bleeds(e) > 0 && this.distanceTo(e) <= MELEE_RANGE).sort((a, b) => bleeds(b) - bleeds(a) || a.state.hp - b.state.hp)[0];
  }

  // Worth it when full, when it kills, when she needs the life it gives, or just before the bleeds end.
  private biteScore(enemy: PlayerRuntime, life: number): number {
    const bleed = bleedOf(this.self, enemy)!;
    if (enemy.state.hp <= bleed.value * BITE.amount) return 94;
    if (bleed.value >= BLEEDS_FULL) return 90;
    const missing = this.self.state.maxHp - this.self.state.hp;
    if (bleed.value >= 2 && (bleed.remaining < 1 || (life < 0.4 && missing >= bleed.value * BITE.heal))) return 88;
    return 5;
  }

  // In contact: the weapon, and Lacerate whenever it is ready.
  private fight(enemy: PlayerRuntime): boolean {
    this.meleeAttack(enemy);
    if (this.distanceTo(enemy) > MELEE_RANGE || this.self.state.queuedAbility) return true;
    this.tryUse("lacerate", enemy);
    return true;
  }
}

// --- Dawn Blade (2026-12-25): she waits, then she punishes. Her umbrellas open when a spell is about to land on her or
// when she is struck; Thrust when the target gives itself away (it casts, it has just struck); Sunstroke with three
// Glints, or sooner to kill or before they fade; Soar to reach the target or whoever is killing an ally, or, losing,
// to an ally far from the enemies. Of the four more of her catalogue: the Thrown Parasol down the line that strikes the
// most, best of all on those who give themselves away; the Backlight stops a cast, or whoever is killing an ally or her;
// the Planted Parasol when shooters aim at those around her; Daybreak when her life matters more than a Sunstroke. ---

class SkirmishDawnLame extends SkirmishLame {
  // Her prey as last chosen: behind her umbrellas she targets whom she stops, and comes back to it.
  private hunted: string | null = null;
  protected quarry(): string | null {
    return this.hunted;
  }

  protected decide(urgentOnly: boolean) {
    const weapons = this.weaponsToPick();
    const self = this.self;
    const now = this.combat.now;
    const offense = this.offense;
    const target = this.prey();
    this.hunted = target?.id ?? null;
    const enemies = this.foes();
    const danger = this.danger();
    const saving = danger && danger.ally !== self ? danger : undefined;
    const attackers = (this.reading?.dangerAttackers ?? []).map((id) => this.player_(id)).filter((p): p is PlayerRuntime => !!p && enemies.includes(p));
    const attacker = saving ? this.nearest(attackers) : undefined;
    const life = this.hpRatio(self);
    const glints = self.getEffect("glint")?.value ?? 0;
    const threat = this.threat(enemies);
    if (self.has("parasol")) {
      return this.choose(
        [
          this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
          weapons && { name: "ramasse ses armes", score: 92, urgent: true, act: () => (this.moveTo(weapons, 0.3), true) },
          { name: "tient ses ombrelles", score: 80, urgent: true, act: () => this.hold(threat?.from ?? target) },
        ],
        urgentOnly,
      );
    }
    const parasol = this.has("parasol") && this.isReady("parasol");
    const struck = this.has("sunstroke") && this.isReady("sunstroke") && glints > 0 ? this.sunstruck(enemies, target) : undefined;
    const soar = this.has("soar") && this.isReady("soar");
    const reach = (p: PlayerRuntime) => this.distanceTo(p) >= SOAR_REACH.min && this.distanceTo(p) <= SOAR_REACH.max && this.combat.sees(self.state, p.state);
    const losing = life < SWARM_FLEE_HP && now - self.lastMeleeHitAt < STRUCK_FOR;
    // Whoever is furthest from the enemies, to land beside.
    const refuge = soar && losing ? this.otherAllies().filter(reach).sort((a, b) => this.clear(b, enemies) - this.clear(a, enemies))[0] : undefined;
    const pest = this.elemental(ELEMENTAL_WALK);
    const stray = this.strayed();
    const armed = !self.has("disarmed");
    const line = armed && this.has("thrownParasol") && this.isReady("thrownParasol") ? this.throwLine(enemies) : undefined;
    const flash = this.has("backlight") && this.isReady("backlight");
    const dazzles = (e: PlayerRuntime) => this.distanceTo(e) <= BACKLIGHT_REACH && !e.has("pacified") && !e.has("immunePacified") && this.combat.sees(self.state, e.state);
    const casters = flash ? enemies.filter((e) => this.stoppable(e) && dazzles(e)) : [];
    // (A spell meant for her: her umbrellas, if ready, send it back and win a Glint.)
    const parries = (e: PlayerRuntime) => parasol && e.state.castTarget === self.id;
    const caster = casters.find((e) => !parries(e)) ?? casters[0];
    const striker = flash && losing ? this.nearest(enemies.filter((e) => e.targetId === self.id && strikes(e, self) && dazzles(e))) : undefined;
    const fire = armed && this.has("plantedParasol") && this.isReady("plantedParasol") ? this.underFire(enemies) : 0;
    const dawn = this.has("daybreak") && this.isReady("daybreak") && glints > 0 ? this.daybreakScore(glints, life) : 0;
    this.choose(
      [
        this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
        weapons && { name: "ramasse ses armes", score: 92, urgent: true, act: () => (this.moveTo(weapons, 0.3), true) },
        caster && { name: "éblouit qui incante", score: parries(caster) ? 40 : 90, urgent: true, act: () => this.useAside("backlight", caster) },
        striker && { name: "éblouit qui la frappe", score: 89, urgent: true, act: () => this.useAside("backlight", striker) },
        flash && attacker && dazzles(attacker) && { name: "éblouit qui tue un allié", score: 44 + 45 * saving!.urgency, act: () => this.useAside("backlight", attacker) },
        line && { name: "lance son ombrelle", score: 46 + 40 * offense + 6 * line.worth, act: () => this.tryUse("thrownParasol", undefined, { angle: line.angle, at: null }) },
        fire > 0 && { name: "plante son ombrelle", score: Math.min(91, 72 + 25 * fire), act: () => this.tryUse("plantedParasol") },
        dawn > 0 && { name: "se soigne de ses Éclats", score: dawn, urgent: dawn > 80, act: () => this.tryUse("daybreak") },
        struck && { name: "frappe d'un coup de soleil", score: this.sunstrokeScore(struck, glints), act: () => this.tryUse("sunstroke", struck) },
        parasol && threat && { name: "ouvre ses ombrelles", score: 58 + 10 * threat.weight + 4 * (GLINTS_MAX - glints) + 15 * (1 - life), urgent: true, act: () => this.open(threat.from) },
        refuge && { name: "s'envole vers un allié", score: 84, urgent: true, act: () => this.useAside("soar", refuge) },
        soar && attacker && reach(attacker) && { name: "s'envole sur qui tue un allié", score: 45 + 45 * saving!.urgency, act: () => this.tryUse("soar", attacker) },
        soar && target && reach(target) && { name: "s'envole sur la cible", score: 48 + 40 * offense, act: () => this.tryUse("soar", target) },
        pest && { name: "écrase un élémentaire", score: 44 + 20 * pest.threat, act: () => {
            this.meleeAttack(pest.imp);
            return true;
          } },
        attacker && { name: "frappe qui tue un allié", score: 38 + 40 * saving!.urgency, act: () => this.punish(attacker, glints) },
        target && { name: "attaque la cible commune", score: 47 + 40 * offense, act: () => this.punish(target, glints) },
        stray && { name: "rejoint son équipe", score: 20, act: () => this.moveTo(stray.state, 4) },
        { name: "avance", score: 10, act: () => this.advance() },
      ],
      urgentOnly,
    );
  }

  // What is about to fall on her, from whom, and how much it weighs: spells whose cast ends soon, blows of those at
  // hand who strike her, elementals that harry her.
  private threat(enemies: PlayerRuntime[]): { from: PlayerRuntime; weight: number } | undefined {
    const self = this.self;
    let from: PlayerRuntime | undefined;
    let heaviest = 0;
    let weight = 0;
    const flying = this.combat.incoming(self.id).filter(({ from, time }) => !from.owner && time <= PARRY_CAST).map(({ from }) => from.id);
    for (const foe of [...enemies, ...this.enemies().filter((e) => e.owner)]) {
      const { castAbility, castTarget } = foe.state;
      let note = 0;
      if (flying.includes(foe.id)) note = 2;
      else if (castAbility && castTarget === self.id && castLands(foe, self) <= PARRY_CAST) note = 2;
      else if (foe.owner) note = foe.targetId === self.id && this.distanceTo(foe) < ELEMENTAL_SHOT ? 0.5 : 0;
      else if (isMelee(foe) && strikes(foe, self) && foe.targetId === self.id && this.distanceTo(foe) <= MELEE_RANGE + 1) note = 1;
      if (!note) continue;
      weight += note;
      if (note > heaviest) {
        heaviest = note;
        from = foe;
      }
    }
    return from && { from, weight };
  }

  // A cast that would be stopped before it ends (a moment she seizes).
  private stoppable(enemy: PlayerRuntime): boolean {
    const { castAbility, castDuration, castElapsed, castSeq } = enemy.state;
    return !!castAbility && castDuration - castElapsed > 0.1 && this.seizes("backlight", enemy, castSeq);
  }

  // The direction in which her umbrella strikes the most enemies, one who gives itself away counting for more. Never
  // through a toad (any blow would free it) nor a swarm of bats (it would make her bleed).
  private throwLine(enemies: PlayerRuntime[]): { angle: number; worth: number } | undefined {
    const from = this.self.state;
    const near = enemies.filter((e) => this.distanceTo(e) <= THROW_REACH && this.combat.sees(from, e.state));
    const spared = [...this.world.players.values()].filter((p) => p.alive && p.state.team !== from.team && (p.has("toad") || p.has("batSwarm")));
    let best: { angle: number; worth: number } | undefined;
    for (const aimed of near) {
      const angle = Math.atan2(aimed.state.x - from.x, aimed.state.z - from.z);
      const end = { x: from.x + Math.sin(angle) * THROW.length, z: from.z + Math.cos(angle) * THROW.length };
      const struck = (p: PlayerRuntime) => distanceToStretch(p.state, from, end) <= THROW.radius;
      if (spared.some(struck)) continue;
      const worth = near.filter(struck).reduce((sum, e) => sum + (e.state.castAbility || this.combat.now - e.lastStrikeAt <= PUNISH_WINDOW ? 1.5 : 1), 0);
      if (!best || worth > best.worth) best = { angle, worth };
    }
    return best;
  }

  // How much is shot at those she would shelter, herself included, from outside the zone.
  private underFire(enemies: PlayerRuntime[]): number {
    const around = this.allies().filter((a) => this.distanceTo(a) <= SHELTERED);
    if (this.combat.planted.some((s) => s.team === this.self.state.team && distance(s, this.self.state) < s.radius)) return 0;
    let fire = 0;
    for (const shooter of enemies) {
      if (isMelee(shooter) || this.distanceTo(shooter) <= SHELTER + SHELTER_AHEAD + 1) continue;
      const { castAbility, castTarget } = shooter.state;
      const aimed = castAbility ? (getAbility(castAbility)?.bolt ? castTarget : "") : shooter.targetId;
      const ally = around.find((a) => a.id === aimed && (castAbility || strikes(shooter, a)));
      if (ally) fire += (castAbility ? 1.2 : 0.7) * (1.4 - this.hpRatio(ally));
    }
    return fire;
  }

  // Her Glints as life: when it matters more than a Sunstroke, or when nothing else would spend them.
  private daybreakScore(glints: number, life: number): number {
    const { hp, maxHp } = this.self.state;
    const back = Math.min(glints * DAYBREAK, maxHp - hp);
    if (back <= 0) return 0;
    if (life < DAYBREAK_LIFE) return 91;
    const fading = this.self.getEffect("glint")!.remaining < 1.5;
    if (this.has("sunstroke")) return fading ? 60 : 0;
    // (Whole, or nearly: a Glint gained later would be lost at three.)
    return back >= DAYBREAK * Math.min(glints, 2) && (glints >= 2 || fading) ? 86 : 0;
  }

  // Turned towards whom she must stop.
  private open(from: PlayerRuntime): boolean {
    this.combat.setTarget(this.self.id, from.id);
    this.combat.faceTarget(this.self.id);
    return this.tryUse("parasol");
  }

  // Behind her umbrellas: she walks up to the threat, and lets nothing else go (acting closes them).
  private hold(from: PlayerRuntime | undefined): boolean {
    if (!from) {
      this.stop();
      return true;
    }
    this.combat.setTarget(this.self.id, from.id);
    // (Walking to it, she faces it.)
    if (this.distanceTo(from) > MELEE_RANGE) this.moveTo(from.state, MELEE_RANGE - 1);
    else this.stop();
    this.combat.faceTarget(this.self.id);
    return true;
  }

  private clear(ally: PlayerRuntime, enemies: PlayerRuntime[]): number {
    return Math.min(...enemies.map((e) => Math.hypot(e.state.x - ally.state.x, e.state.z - ally.state.z)));
  }

  // The enemy at hand for Sunstroke: the one it kills, else her target.
  private sunstruck(enemies: PlayerRuntime[], target: PlayerRuntime | undefined): PlayerRuntime | undefined {
    const glints = this.self.getEffect("glint")!.value;
    const near = enemies.filter((e) => this.distanceTo(e) <= MELEE_RANGE);
    return near.find((e) => e.state.hp <= glints * SUNSTROKE) ?? near.find((e) => e === target) ?? near[0];
  }

  private sunstrokeScore(enemy: PlayerRuntime, glints: number): number {
    if (enemy.state.hp <= glints * SUNSTROKE) return 94;
    if (glints >= GLINTS_MAX) return 90;
    return this.self.getEffect("glint")!.remaining < 1.5 ? 88 : 5;
  }

  // At blows: the weapon, and Thrust once the enemy gives itself away (at once when it does nothing at all, or when no
  // Glint is missing).
  private punish(enemy: PlayerRuntime, glints: number): boolean {
    this.meleeAttack(enemy);
    if (this.distanceTo(enemy) > THRUST_REACH || this.self.state.queuedAbility) return true;
    const caught = !!enemy.state.castAbility || this.combat.now - enemy.lastStrikeAt <= PUNISH_WINDOW;
    // (Nor to wait for from one under a control that holds her own attack back: she would stand idle before it.)
    if (caught || !enemy.state.attacking || glints >= GLINTS_MAX || attackHeld([], enemy.effects)) this.tryUse("thrust", enemy);
    return true;
  }
}

// --- Marksman of the Dawn, the Mirage (2026-12-30): she keeps her distance and lets her mirrors shoot with her. One goes to
// her target's feet when High Noon can burst it there; the others stand where they see the target and where the melee is
// not, for her to trade places with when it comes for her. ---

const NOON = getAbility("highNoon")?.effects.find((e) => e.type === "burstMirrors") ?? { radius: 4, amount: 150 };
const PLACE = placeMirrorOf(getAbility("standingMirror")) ?? { reach: { min: 1, max: 12, usual: 6 }, count: 2 };
const MIRROR_SHOT = getAbility("glassBead")?.effects.find((e) => e.type === "mirrorShot")?.reach ?? 12;
const MIRAGE_DISTANCE = 13;
const MIRAGE_DANGER = 5.5;
// A mirror is a way out when the melee is at least this far from it (m).
const MIRROR_CLEAR = 7;
const PLACE_ANGLES = 12;
// Out of sight, she gets this far from everyone (m) before anything else.
const VANISHED_ROOM = 14;
const LEAP_BACK = getAbility("veilLeap")?.effects.find((e) => e.type === "backLeap")?.distance ?? 8;
const BOUNCE = getAbility("ricochet")?.effects.find((e) => e.type === "ricochet")?.reach ?? 8;
const STUN_BEAD = getAbility("stunBead")!;
const SAND = tornadoOf(getAbility("sandTornado"))!;
const PLACE_AIM_ERROR = Math.PI / 5;

class SkirmishMirage extends SkirmishBot {
  protected decide(urgentOnly: boolean) {
    const self = this.self;
    // A spell under way goes to its end (moving would cut it).
    if (this.isCasting) return;
    const enemies = this.foes();
    const melee = enemies.filter(isMelee);
    const mirrors = this.combat.mirrorsOf(self);
    const recentlyHit = this.combat.now - self.lastMeleeHitAt < 1.5;
    const threats = melee.filter((e) => this.distanceTo(e) <= MIRAGE_DANGER || (recentlyHit && e.id === self.lastMeleeAttackerId));
    const target = this.target();
    const offense = this.offense;
    const life = this.hpRatio(self);
    const pest = this.elemental(ELEMENTAL_SHOT);
    const closest = this.nearest(enemies);
    const stray = this.strayed();
    // The mirror farthest from the melee, if it takes her out of its reach.
    const refuge = mirrors
      .filter((m) => this.inZone(m.state))
      .map((m) => ({ mirror: m, clear: Math.min(99, ...melee.map((e) => distance(e.state, m.state))) }))
      .filter(({ clear }) => clear >= MIRROR_CLEAR)
      .sort((a, b) => b.clear - a.clear)[0];
    const escapes = threats.length > 0 && !!refuge && !self.immobilized && this.has("passage") && this.isReady("passage");
    const canNoon = this.has("highNoon") && this.isReady("highNoon");
    // How many mirrors would burst on each enemy.
    const bursts = canNoon ? enemies.map((e) => ({ e, count: mirrors.filter((m) => distance(m.state, e.state) <= NOON.radius && this.combat.sees(m.state, e.state)).length })) : [];
    const struck = bursts.reduce((sum, { count }) => sum + count, 0);
    const kills = bursts.some(({ e, count }) => count > 0 && e.state.hp <= NOON.amount * count);
    // (Never before a kill, an escape or the way back inside: it would start the global cooldown.)
    // Out of sight: clear of everyone first, the shot that shows her afterwards.
    const hunted = self.has("vanished") ? enemies.filter((e) => this.distanceTo(e) < VANISHED_ROOM) : [];
    const closing = this.nearest(threats);
    const springs = closing && this.has("veilLeap") && this.isReady("veilLeap") && !self.immobilized && this.clearBehind(closing, melee) ? closing : undefined;
    // The heavy bead: on who is casting, on who runs at her, else on the team's target.
    const stunnable = (e: PlayerRuntime) => !e.incapacitated && !e.has("immuneStun") && this.distanceTo(e) <= STUN_BEAD.range - 1 && this.sees(e);
    const canStun = this.has("stunBead") && this.isReady("stunBead") && threats.length === 0;
    const comer = canStun ? this.nearest(melee.filter((e) => stunnable(e) && e.targetId === self.id && this.distanceTo(e) > 8)) : undefined;
    const near = this.has("ricochet") && target ? Math.min(2, enemies.filter((e) => e !== target && distance(e.state, target.state) <= BOUNCE).length) : 0;
    const sand = this.has("sandTornado") && this.isReady("sandTornado") && threats.length === 0 ? this.sandWay(enemies) : undefined;
    const spot = !kills && !escapes && !this.outsideZone() && this.has("standingMirror") && this.isReady("standingMirror") && mirrors.length < PLACE.count && this.mirrorSpot(target, melee, canNoon);
    this.choose(
      [
        this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
        kills && { name: "achève d'un Plein midi", score: 93, urgent: true, act: () => this.tryUse("highNoon") },
        hunted.length > 0 && { name: "s'éloigne sans être vue", score: 94, urgent: true, act: () => this.flee(hunted) },
        threats.length > 0 && this.has("vanish") && this.isReady("vanish") && { name: "disparaît", score: 58 + 32 * (1 - life), urgent: true, act: () => this.tryUse("vanish") },
        springs && { name: "bondit en arrière", score: 86, urgent: true, act: () => this.springBack(springs) },
        comer && { name: "assomme qui vient sur elle", score: 74, act: () => this.cast("stunBead", comer) },
        canStun && target && stunnable(target) && { name: "assomme la cible commune", score: 50 + 30 * offense, act: () => this.cast("stunBead", target) },
        sand && { name: "lance une tornade", score: 58 + 12 * (sand.count - 1) + 14 * offense, act: () => this.tryUse("sandTornado", undefined, { angle: sand.angle, at: null }) },
        target && this.has("ricochet") && this.isReady("ricochet") && { name: "ricochet sur la cible commune", score: 47 + 40 * offense + 6 * near, act: () => this.cast("ricochet", target) },
        escapes && { name: "s'échappe par un miroir", score: 88, urgent: true, act: () => this.tryUse("passage", undefined, this.aimAt(refuge.mirror.state)) },
        // (With a mirror for the way out still to come, it can wait for a second enemy.)
        struck > 0 && { name: "fait éclater ses miroirs", score: 62 + 14 * (struck - 1) + 10 * offense, act: () => this.tryUse("highNoon") },
        threats.length > 0 && { name: "fuit la mêlée", score: 58 + 25 * (1 - life), urgent: true, act: () => this.flee(threats) },
        spot && { name: "pose un miroir", score: spot.score, act: () => this.place(spot.at) },
        pest && { name: "abat une unité", score: 48 + 25 * pest.threat, act: () => this.shoot(pest.imp) },
        target && this.has("glassBead") && this.isReady("glassBead") && { name: "bille sur la cible commune", score: 46 + 40 * offense, act: () => this.cast("glassBead", target) },
        closest && this.distanceTo(closest) < MIRAGE_DISTANCE && { name: "garde ses distances", score: 30, act: () => this.flee([closest]) },
        stray && { name: "rejoint son équipe", score: 20, act: () => this.moveTo(stray.state, 6) },
        target && { name: "tire sur la cible commune", score: 15, act: () => this.shoot(target) },
        { name: "avance", score: 10, act: () => this.advance() },
      ],
      urgentOnly,
    );
  }

  // A leap away from this one lands on free ground, farther from every blade.
  private clearBehind(threat: PlayerRuntime, melee: PlayerRuntime[]): boolean {
    const { x, z } = this.self.state;
    const away = facingTowards(threat.state, this.self.state);
    const at = { x: x + Math.sin(away) * LEAP_BACK, z: z + Math.cos(away) * LEAP_BACK };
    return this.inZone(at) && this.combat.sees(this.self.state, at) && melee.every((e) => distance(e.state, at) > MIRAGE_DANGER);
  }

  // (She leaps backwards: facing the one she flees.)
  private springBack(threat: PlayerRuntime): boolean {
    this.stop();
    this.combat.setTarget(this.self.id, threat.id);
    this.combat.faceTarget(this.self.id);
    return this.tryUse("veilLeap");
  }

  // The way along which a tornado meets the most enemies, the melee running at her above all.
  private sandWay(enemies: PlayerRuntime[]): { angle: number; count: number } | undefined {
    const reach = SAND.speed * SAND.duration * 0.6;
    const near = enemies.filter((e) => this.distanceTo(e) <= reach && this.combat.sees(this.self.state, e.state));
    const ways = near.map((e) => {
      const angle = facingTowards(this.self.state, e.state);
      const to = { x: this.self.state.x + Math.sin(angle) * reach, z: this.self.state.z + Math.cos(angle) * reach };
      return { angle, count: near.filter((o) => distanceToStretch(o.state, this.self.state, to) <= SAND.radius).length };
    });
    return ways.sort((a, b) => b.count - a.count)[0];
  }

  private inZone({ x, z }: Position): boolean {
    return this.shrinkRadius <= 0 || Math.hypot(x, z) <= this.shrinkRadius - SHRINK_MARGIN;
  }

  // Where to stand the next mirror (points of all it brings there), or nowhere worth it.
  private mirrorSpot(target: PlayerRuntime | undefined, melee: PlayerRuntime[], canNoon: boolean): { at: Position; score: number } | undefined {
    const { x, z } = this.self.state;
    if (!target) return undefined;
    const gap = this.distanceTo(target);
    // Nothing near enough to shoot at yet.
    if (gap > PLACE.reach.max + MIRROR_SHOT) return undefined;
    let best: { at: Position; score: number } | undefined;
    const consider = (at: Position, noon: number) => {
      if (!this.inZone(at) || !this.combat.sees(this.self.state, at)) return;
      const shoots = distance(at, target.state) <= MIRROR_SHOT - 1 && this.combat.sees(at, target.state);
      const clear = Math.min(14, ...melee.map((e) => distance(e.state, at)));
      const score = 40 + (shoots ? 24 : 0) + noon + (clear >= MIRROR_CLEAR ? clear : 0);
      if (score > 60 && (!best || score > best.score)) best = { at, score };
    };
    for (let i = 0; i < PLACE_ANGLES; i++) {
      const angle = (i / PLACE_ANGLES) * Math.PI * 2;
      for (const reach of [PLACE.reach.max * 0.6, PLACE.reach.max - 0.5]) consider({ x: x + Math.sin(angle) * reach, z: z + Math.cos(angle) * reach }, 0);
    }
    // At the feet of the target, to burst at once.
    if (canNoon && gap <= PLACE.reach.max) consider({ x: target.state.x, z: target.state.z }, 22);
    return best;
  }

  // A clumsy one puts it off to a side.
  private place(at: Position): boolean {
    const { x, z } = this.self.state;
    const aim = this.aimAt(at);
    const angle = aim.angle + (Math.random() * 2 - 1) * PLACE_AIM_ERROR * Math.max(0, this.level.misjudge);
    const d = Math.max(PLACE.reach.min, Math.hypot(at.x - x, at.z - z));
    return this.tryUse("standingMirror", undefined, { angle, at: { x: x + Math.sin(angle) * d, z: z + Math.cos(angle) * d } });
  }
}

// --- Marksman of the Dusk, the Nightrunner (2026-12-30): his blast is worth twice as much point-blank. He signs a Contract on
// the team's target, hauls himself to it with the grapple and stays on it; the smoke when too many shoot at him, or for an
// ally they are killing; the grapple to an ally when it goes badly. ---

const BLAST = getAbility("buckshot")!;
const POINT_BLANK = 4.2;
const HANDS_UP_REACH = (getAbility("handsUp")?.range ?? 20) - 0.5;
const RAVEN_REACH = (getAbility("thievingRaven")?.range ?? 20) - 1;
const TRAP = trapOf(getAbility("wolfTrap"))!;
const GRAPPLE_REACH = { min: 7, max: (getAbility("grapple")?.range ?? 15) - 0.5 };
const SMOKE_RADIUS = getAbility("smokeBomb")?.effects.find((e) => e.type === "smoke")?.radius ?? 5;

class SkirmishNightrunner extends SkirmishBot {
  protected decide(urgentOnly: boolean) {
    const self = this.self;
    const enemies = this.foes();
    // His prey first, for as long as the contract runs: what it pays counts on it.
    const prey = enemies.find((e) => contractOf(self, e));
    const target = prey && this.distanceTo(prey) <= BLAST.range + 5 ? prey : this.target();
    const offense = this.offense;
    const life = this.hpRatio(self);
    const recentlyHit = this.combat.now - self.lastMeleeHitAt < 1.5;
    const threats = enemies.filter((e) => isMelee(e) && (this.distanceTo(e) <= MELEE_RANGE + 1 || (recentlyHit && e.id === self.lastMeleeAttackerId)));
    const danger = this.danger();
    const pest = this.elemental(BLAST.range - 1);
    const stray = this.strayed();
    const gap = target ? this.distanceTo(target) : Infinity;
    const hooks = this.has("grapple") && this.isReady("grapple") && !self.immobilized;
    // On his way to the target: his gun is worth twice as much once there.
    const leaps = !!target && hooks && gap >= GRAPPLE_REACH.min && gap <= GRAPPLE_REACH.max && life > 0.4;
    // Who shoots at him, or at the ally in danger beside him, from beyond the smoke's arm's length.
    const shooters = (victim: PlayerRuntime) => enemies.filter((e) => !isMelee(e) && distance(e.state, victim.state) > MELEE_RANGE + 1 && (e.targetId === victim.id || e.castTargetId === victim.id)).length;
    const canSmoke = this.has("smokeBomb") && this.isReady("smokeBomb");
    const aimedAt = canSmoke ? shooters(self) : 0;
    const shields = canSmoke && danger && danger.ally !== self && this.distanceTo(danger.ally) <= SMOKE_RADIUS - 1.5 && shooters(danger.ally) > 0 ? danger : undefined;
    // An ally out of the fight to haul himself to.
    const harbour = hooks && life < 0.35 && (threats.length > 0 || aimedAt > 1)
      ? this.otherAllies()
          .filter((a) => this.distanceTo(a) >= GRAPPLE_REACH.min && this.distanceTo(a) <= GRAPPLE_REACH.max && enemies.every((e) => !isMelee(e) || distance(e.state, a.state) > 6))
          .sort((a, b) => this.distanceTo(b) - this.distanceTo(a))[0]
      : undefined;
    // The butt of his gun: on who casts beside him, else to be rid of a blade when it goes badly.
    const canButt = this.has("gunButt") && this.isReady("gunButt");
    const atHand = canButt ? enemies.filter((e) => this.distanceTo(e) <= MELEE_RANGE && this.sees(e)) : [];
    const casting = atHand.find((e) => e.state.castAbility && this.seizes("gunButt", e, e.state.castSeq));
    const pushed = life < 0.6 ? this.nearest(atHand.filter(isMelee)) : undefined;
    const mugged = this.has("thievingRaven") && this.isReady("thievingRaven") ? this.nearest(enemies.filter((e) => (e.has("divineShield") || e.has("bubble")) && this.distanceTo(e) <= RAVEN_REACH && this.sees(e))) : undefined;
    const snare = this.has("wolfTrap") && this.isReady("wolfTrap") ? this.trapSpot(enemies) : undefined;
    // (A target that could do nothing for 3 s anyway is not worth it.)
    const threatens = !!target && gap <= HANDS_UP_REACH && this.has("handsUp") && this.isReady("handsUp") && !target.incapacitated && this.sees(target);
    this.choose(
      [
        this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
        casting && { name: "coupe une incantation d'un coup de crosse", score: 85, urgent: true, act: () => this.tryUse("gunButt", casting) },
        pushed && { name: "repousse la mêlée", score: 60 + 30 * (1 - life), urgent: true, act: () => this.tryUse("gunButt", pushed) },
        mugged && { name: "vole un bouclier", score: 86, act: () => this.cast("thievingRaven", mugged) },
        target && !mugged && this.has("thievingRaven") && this.isReady("thievingRaven") && { name: "lâche son corbeau", score: 47 + 30 * offense, act: () => this.cast("thievingRaven", target) },
        target && threatens && { name: "tient la cible en joue", score: 60 + 28 * offense, act: () => this.cast("handsUp", target) },
        target && this.has("poisonBolt") && this.isReady("poisonBolt") && !target.has("venom") && { name: "empoisonne la cible", score: 54 + 34 * offense, act: () => this.cast("poisonBolt", target) },
        snare && { name: "pose un piège", score: 64, act: () => this.tryUse("wolfTrap", undefined, this.aimAt(snare)) },
        harbour && { name: "se hisse vers un allié", score: 87, urgent: true, act: () => this.useAside("grapple", harbour) },
        aimedAt > 0 && { name: "disparaît dans la fumée", score: 45 + 45 * (1 - life) + 8 * (aimedAt - 1), urgent: life < 0.6, act: () => this.tryUse("smokeBomb") },
        shields && { name: "cache un allié dans la fumée", score: 50 + 35 * shields.urgency, urgent: true, act: () => this.tryUse("smokeBomb") },
        threats.length > 0 && life < 0.4 && { name: "fuit la mêlée", score: 50 + 40 * (1 - life), urgent: true, act: () => this.flee(threats) },
        // (Not on one about to fall: it would pay nothing.)
        target && !prey && this.has("contract") && this.isReady("contract") && this.hpRatio(target) > 0.25 && { name: "signe un Contrat", score: 72 + 18 * offense, act: () => this.cast("contract", target) },
        target && leaps && { name: "se hisse jusqu'à sa proie", score: 40 + 32 * offense + (target === prey ? 14 : 0), act: () => this.cast("grapple", target) },
        target && gap <= BLAST.range - 1 && this.has("buckshot") && this.isReady("buckshot") && { name: "décharge sur la cible", score: 48 + 40 * offense - (leaps ? 14 : 0), act: () => this.cast("buckshot", target) },
        pest && { name: "abat une unité", score: 46 + 25 * pest.threat, act: () => this.shoot(pest.imp) },
        target && gap > POINT_BLANK && life > 0.3 && this.has("buckshot") && { name: "vient à bout portant", score: 34 + 20 * offense, act: () => this.close(target) },
        stray && { name: "rejoint son équipe", score: 20, act: () => this.moveTo(stray.state, 6) },
        target && { name: "tire sur la cible commune", score: 15, act: () => this.shoot(target) },
        { name: "avance", score: 10, act: () => this.advance() },
      ],
      urgentOnly,
    );
  }

  // Where a blade running at him, or at an ally beside him, will walk in a moment.
  private trapSpot(enemies: PlayerRuntime[]): Position | undefined {
    const laid = this.combat.laidTraps.filter((t) => t.casterId === this.self.id);
    if (this.combat.trapRefusal(this.self, getAbility("wolfTrap")!)) return undefined;
    for (const enemy of enemies.filter(isMelee)) {
      const victim = this.player_(enemy.targetId);
      if (!victim || victim.state.team !== this.self.state.team || enemy.has("root") || enemy.has("immuneRoot")) continue;
      const gap = distance(enemy.state, victim.state);
      // (Ready only after a while: it has to be that far still.)
      if (gap < 6 || gap > 18) continue;
      const share = 2 / gap;
      const at = { x: victim.state.x + (enemy.state.x - victim.state.x) * share, z: victim.state.z + (enemy.state.z - victim.state.z) * share };
      // (Never two on the same spot: both would snap on the same one.)
      if (laid.some((t) => distance(t, at) < 2 * TRAP.radius + 1)) continue;
      if (this.distanceTo(at) <= TRAP.reach.max && this.combat.sees(this.self.state, at)) return at;
    }
    return undefined;
  }

  private close(target: PlayerRuntime): boolean {
    if (this.self.immobilized) return false;
    this.combat.setTarget(this.self.id, target.id);
    this.moveTo(target.state, this.combat.sees(this.self.state, target.state) ? POINT_BLANK - 0.4 : 1);
    return true;
  }
}

// --- Builder (Dawn, 2026-12-30): a melee fighter who raises pillars that fall on his target; the pickaxe for
// who runs, the dynamite for who stays. A pillar also hides an ally from a spell about to go off. First notes, to be
// tuned once he is played. ---

const PILLAR = pillarOf(getAbility("pillar"))!;
export const PILLAR_BARRIER: Barrier = { reach: PILLAR.reach, length: PILLAR.width, thickness: PILLAR.width, delay: 0, speed: 0 };
const TUNNEL = tunnelOf(getAbility("tunnel"))!;
const DYNAMITE = dynamiteOf(getAbility("dynamite"))!;
const PICKAXE_REACH = getAbility("thrownPickaxe")?.range ?? 15;
// The pillar he means to bring down on someone rises this far beside them (m), and falls across them.
const PILLAR_BESIDE = 2.6;
// He digs his way to a target at least this far (m), and out of a fight he is losing under this share of his life.
const DIG_FROM = 8;
const DIG_AWAY = 0.35;
// A pillar hides someone from a spell from this far ahead of them (m), if the cast still lasts this long (s).
const COVER_AHEAD = 2.2;
const COVER_CAST = 0.3;
const BALLISTA = ballistaOf(getAbility("ballista"))!;
const BALLISTA_REACH = (getAbility("ballistaBolt")?.range ?? 20) - 3;
const CART = minecartOf(getAbility("minecart"))!;
// He looks that far for what stops his cart (m), and does not ride it under this share of his life (it crashes).
const CART_LOOK = 40;
const CART_LIFE = 0.4;
// What the stun of the crash is worth (damage), to him or to them.
const CRASH_STUN = 120;
const PUFF = getAbility("cigarPuff")!;
const TREMOR = getAbility("tremor")!;
const TREMOR_RELAY = TREMOR.effects.find((e) => e.type === "pillarRelay")?.radius ?? 4;

const aimFrom = ({ x, z }: Position, at: Position) => ({ angle: facingTowards({ x, z }, at), at: { x: at.x, z: at.z } });

class SkirmishBatisseur extends SkirmishBot {
  protected decide(urgentOnly: boolean) {
    const self = this.self;
    // What he is at goes to its end (moving would cut it).
    if (this.isCasting) return;
    const enemies = this.foes();
    const target = this.target();
    const offense = this.offense;
    const gap = target ? this.distanceTo(target) : Infinity;
    const pest = this.elemental(ELEMENTAL_WALK);
    const weapons = this.weaponsToPick();
    const stray = this.strayed();
    const canRaise = this.has("pillar") && this.isReady("pillar");
    const cover = canRaise ? this.coverFrom(enemies) : undefined;
    const parry = canRaise ? this.acrossCharge("pillar", enemies, PILLAR_BARRIER) : undefined;
    // (Someone running is out from under it in 3 s.)
    const drop = canRaise && target && !target.has("immuneStun") && (!target.isMoving || gap <= MELEE_RANGE + 1) && !this.combat.raised.some((w) => w.kind === "pillar" && w.casterId === self.id) ? this.dropOn(target) : undefined;
    const canDig = this.has("tunnel") && this.isReady("tunnel") && !self.has("root");
    const chasers = enemies.filter((e) => isMelee(e) && this.distanceTo(e) <= MELEE_RANGE + 2);
    const way = canDig && target && gap >= DIG_FROM && !isMelee(target) ? this.digTo(target.state) : undefined;
    const life = this.hpRatio(self);
    const refuge = canDig && life < DIG_AWAY && chasers.length > 0 ? this.digAway(chasers) : undefined;
    const laid = this.combat.dynamiteOf(self);
    const blown = laid ? enemies.filter((e) => distance(laid, e.state) <= DYNAMITE.radius - 0.3 && this.combat.sees(laid, e.state)) : [];
    const topples = this.has("heavyBlow") && this.isReady("heavyBlow") && gap > MELEE_RANGE ? this.fallsOn(enemies) : false;
    const ride = this.has("minecart") && this.isReady("minecart") && life > CART_LIFE && !self.immobilized ? this.cartWay(enemies) : undefined;
    const shaken = this.has("tremor") && this.isReady("tremor") ? enemies.filter((e) => this.shakes(e)) : [];
    const cut = shaken.some((e) => e.state.castAbility && this.seizes("tremor", e, e.state.castSeq));
    // His smoke: whoever fights with a weapon misses, the others have to come closer.
    const puffed = this.has("cigarPuff") && this.isReady("cigarPuff") && target && gap <= PUFF.radius! - 0.5 && (isMelee(target) || !!target.classDef.autoAttack.range) && this.sees(target);
    const sets = target && this.has("ballista") && this.isReady("ballista") && gap <= BALLISTA_REACH && this.sees(target) ? this.ballistaSpot(target) : undefined;
    // (Above the plain attack at its highest, 85: they come on top of it.)
    this.choose(
      [
        this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
        parry && { name: "arrête une Charge d'un pilier", score: 94, urgent: true, act: () => this.raise("pillar", parry.at, parry.from) },
        cover && { name: "cache un allié derrière un pilier", score: 93, urgent: true, act: () => this.raise("pillar", cover.at, cover.from) },
        weapons && { name: "ramasse ses armes", score: 92, urgent: true, act: () => (this.moveTo(weapons, 0.3), true) },
        topples && { name: "abat un pilier sur un ennemi", score: 91, act: () => this.tryUse("heavyBlow") },
        target && gap <= MELEE_RANGE && this.has("heavyBlow") && this.isReady("heavyBlow") && { name: "frappe un grand coup", score: 87, act: () => this.tryUse("heavyBlow", target) },
        cut && { name: "coupe une incantation d'une secousse", score: 93, urgent: true, act: () => this.tryUse("tremor") },
        shaken.length > 0 && { name: "fait trembler le sol", score: 85 + 2 * shaken.length, act: () => this.tryUse("tremor") },
        ride && { name: "fonce en wagonnet", score: 84 + Math.min(8, ride.worth / 40), act: () => this.tryUse("minecart", undefined, { angle: ride.angle, at: null }) },
        target && puffed && { name: "souffle sa fumée", score: 86 + (self.targetId === target.id && target.targetId === self.id ? 3 : 0), act: () => this.tryUse("cigarPuff", target) },
        sets && { name: "monte sa baliste", score: 88, act: () => this.tryUse("ballista", undefined, aimFrom(self.state, sets)) },
        blown.length > 0 && { name: "fait sauter sa dynamite", score: 90 + blown.length, act: () => this.tryUse("dynamite") },
        refuge && { name: "s'enfuit par un tunnel", score: 88, urgent: true, act: () => this.tryUse("tunnel", undefined, aimFrom(self.state, refuge)) },
        way && { name: "creuse jusqu'à la cible", score: 86, act: () => this.tryUse("tunnel", undefined, aimFrom(self.state, way)) },
        target && gap <= DYNAMITE.reach.max && !laid && this.has("dynamite") && this.isReady("dynamite") && { name: "pose sa dynamite", score: 88, act: () => this.tryUse("dynamite", undefined, aimFrom(self.state, target.state)) },
        drop && target && { name: "dresse un pilier qui tombera sur la cible", score: 87, act: () => this.raise("pillar", drop, target.state) },
        target && gap <= PICKAXE_REACH - 0.5 && gap > MELEE_RANGE && this.has("thrownPickaxe") && this.isReady("thrownPickaxe") && { name: "lance sa pioche", score: 86, act: () => this.tryUse("thrownPickaxe", target) },
        pest && { name: "écrase une unité", score: 52 + 20 * pest.threat, act: () => (this.meleeAttack(pest.imp), true) },
        target && { name: "attaque la cible commune", score: 45 + 40 * offense, act: () => (this.meleeAttack(target), true) },
        stray && { name: "rejoint son équipe", score: 20, act: () => this.moveTo(stray.state, 4) },
        { name: "avance", score: 10, act: () => this.advance() },
      ],
      urgentOnly,
    );
  }

  // A pillar at hand would come down on one of them.
  private fallsOn(enemies: PlayerRuntime[]): boolean {
    // (The blow fells the nearest only.)
    return this.combat.pillarsAtHand(this.self).slice(0, 1).some((pillar) => {
      const foot = middleOf(pillar.line);
      const angle = this.combat.fellAngle(this.self, pillar);
      const top = { x: foot.x + Math.sin(angle) * PILLAR.length, z: foot.z + Math.cos(angle) * PILLAR.length };
      return enemies.some((e) => !e.isMoving && distanceToStretch(e.state, foot, top) <= PILLAR.width / 2);
    });
  }

  private shakes(enemy: PlayerRuntime): boolean {
    if (this.distanceTo(enemy) <= TREMOR.radius! - 0.3 && this.sees(enemy)) return true;
    return this.combat.raised.some((w) => w.kind === "pillar" && w.team === this.self.state.team && distance(middleOf(w.line), enemy.state) <= TREMOR_RELAY + w.line.half - 0.3);
  }

  // Straight at one of them: whom he knocks over on the way, whom he crushes at the end, less what the crash costs him.
  private cartWay(enemies: PlayerRuntime[]): { angle: number; worth: number } | undefined {
    const { x, z } = this.self.state;
    let best: { angle: number; worth: number } | undefined;
    for (const enemy of enemies) {
      const angle = facingTowards(this.self.state, enemy.state);
      let run = 0;
      let end = { x, z };
      while (run < CART_LOOK) {
        const next = { x: x + Math.sin(angle) * (run + 1), z: z + Math.cos(angle) * (run + 1) };
        if (!this.combat.sees(end, next)) break;
        end = next;
        run++;
      }
      const passed = enemies.filter((e) => distanceToStretch(e.state, this.self.state, end) <= CART.radius - 0.3);
      // (Those thrown aside near the end are still under the crash.)
      const crushed = enemies.filter((e) => distance(e.state, end) <= CART.impact.radius - 0.3);
      const cutting = passed.filter((e) => e.state.castAbility).length;
      const cost = CART.impact.damage + CRASH_STUN;
      // (A cast cut on the way: the crash does not stun him.)
      const worth = passed.length * (CART.damage + 40) + cutting * 60 + crushed.length * cost - (cutting > 0 ? CART.impact.damage : cost);
      if (run >= 4 && worth > 0 && (!best || worth > best.worth)) best = { angle, worth };
    }
    return best;
  }

  // A few steps from him, where it sees the target, on the side away from it.
  private ballistaSpot(target: PlayerRuntime): Position | undefined {
    const { x, z } = this.self.state;
    const back = facingTowards(target.state, this.self.state);
    for (const turn of [0, 0.9, -0.9, 1.8, -1.8]) {
      const at = { x: x + Math.sin(back + turn) * BALLISTA.reach.usual, z: z + Math.cos(back + turn) * BALLISTA.reach.usual };
      if (this.combat.sees(this.self.state, at) && this.combat.sees(at, target.state)) return at;
    }
    return undefined;
  }

  // Beside the target, on his side of it when he can: it stands 2 s, then takes 1 s to fall (who runs is long gone; who
  // casts or fights at close quarters may still be there).
  private dropOn(target: PlayerRuntime): Position | undefined {
    const { x, z } = target.state;
    const back = facingTowards(target.state, this.self.state);
    // (Aside first: across the way it would stop his own blows.)
    for (const turn of [1.2, -1.2, 2.2, -2.2]) {
      const at = { x: x + Math.sin(back + turn) * PILLAR_BESIDE, z: z + Math.cos(back + turn) * PILLAR_BESIDE };
      const reach = this.distanceTo(at);
      if (reach >= PILLAR.reach.min && reach <= PILLAR.reach.max && this.combat.sees(this.self.state, at) && this.combat.sees(at, target.state)) return at;
    }
    return undefined;
  }

  // Out right behind the target, or before it.
  private digTo({ x, z }: Position): Position | undefined {
    const angle = facingTowards(this.self.state, { x, z });
    for (const beyond of [1.5, -1.5]) {
      const at = { x: x + Math.sin(angle) * beyond, z: z + Math.cos(angle) * beyond };
      const exit = this.distanceTo(at) <= TUNNEL.reach.max ? this.combat.wayOut(this.self, at, TUNNEL.reach.min) : null;
      if (exit && distance(exit, { x, z }) <= MELEE_RANGE && this.safeAt(exit)) return exit;
    }
    return undefined;
  }

  // As far as he can from those on him: of eight ways, the one that leaves him farthest from every enemy.
  private digAway(chasers: PlayerRuntime[]): Position | undefined {
    const { x, z } = this.self.state;
    const threats = [...chasers, ...this.foes()];
    let [best, far] = [undefined as Position | undefined, DIG_FROM];
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const exit = this.combat.wayOut(this.self, { x: x + Math.sin(angle) * TUNNEL.reach.max, z: z + Math.cos(angle) * TUNNEL.reach.max }, TUNNEL.reach.min);
      if (!exit || !this.safeAt(exit)) continue;
      const room = Math.min(...threats.map((e) => distance(e.state, exit)));
      if (room > far) [best, far] = [exit, room];
    }
    return best;
  }

  // Where to raise a pillar between an enemy about to end its cast and its target, him or an ally.
  private coverFrom(enemies: PlayerRuntime[]): { at: Position; from: Position } | undefined {
    for (const enemy of enemies) {
      const { castAbility, castDuration, castElapsed, castSeq } = enemy.state;
      const victim = this.player_(enemy.castTargetId);
      if (!castAbility || castDuration - castElapsed < COVER_CAST || !victim || victim.state.team !== this.self.state.team) continue;
      const gap = distance(enemy.state, victim.state);
      if (gap < COVER_AHEAD * 2 || !this.combat.sees(enemy.state, victim.state)) continue;
      const share = COVER_AHEAD / gap;
      const at = { x: victim.state.x + (enemy.state.x - victim.state.x) * share, z: victim.state.z + (enemy.state.z - victim.state.z) * share };
      const reach = this.distanceTo(at);
      if (reach < PILLAR.reach.min || reach > PILLAR.reach.max || !this.seizes("pillar", enemy, castSeq)) continue;
      return { at, from: enemy.state };
    }
    return undefined;
  }
}

// --- Necromancer (Dusk, 2026-12-30): she rots everyone in reach, keeps her golem on the team's target, frightens who
// casts or who comes at her, and sweeps the melee away with her net. First notes, to be tuned once she is played. ---

const BLIGHT_REACH = (getAbility("blight")?.range ?? 25) - 1;
const DREAD = getAbility("dread")!;
const NET_REACH = { min: 2, max: 12 };
const NET = netOf(getAbility("net"))!;
export const NET_BARRIER: Barrier = { reach: NET.reach, length: NET.width, thickness: 0.2, delay: 0, speed: NET.speed };
const NECROMANCER_DANGER = 5;
const LINK_REACH = (getAbility("baleLink")?.range ?? 15) - 2;
const DEAD_REACH = (getAbility("raiseDead")?.range ?? 20) - 0.5;
const NECROMANCER_DISTANCE = 12;

class SkirmishNecromancien extends SkirmishBot {
  // The net raised just short of them, to push them away.
  private sweep(enemy: PlayerRuntime): boolean {
    return this.tryUse("net", undefined, this.netAim(enemy));
  }

  private netAim(enemy: PlayerRuntime): GroundAim {
    const { x, z } = this.self.state;
    const { angle } = this.aimAt(enemy.state);
    const d = Math.max(NET_REACH.min - 0.5, Math.min(NET.reach.max, this.distanceTo(enemy) - 1.5));
    return { angle, at: { x: x + Math.sin(angle) * d, z: z + Math.cos(angle) * d } };
  }

  protected decide(urgentOnly: boolean) {
    const self = this.self;
    const enemies = this.foes();
    const melee = enemies.filter(isMelee);
    const target = this.target();
    const offense = this.offense;
    const danger = this.danger();
    const golem = this.combat.golemOf(self);
    // A spell under way goes to its end (moving would cut it).
    if (this.isCasting) return;
    const recentlyHit = this.combat.now - self.lastMeleeHitAt < 1.5;
    const threats = melee.filter((e) => this.distanceTo(e) <= NECROMANCER_DANGER || (recentlyHit && e.id === self.lastMeleeAttackerId));
    const pest = this.elemental(ELEMENTAL_SHOT);
    const closest = this.nearest(enemies);
    const stray = this.strayed();
    // Dread: on who is still casting when it lands, else on who is killing an ally or comes at her.
    const frightens = this.has("dread") && this.isReady("dread");
    const scared = (e: PlayerRuntime) => this.distanceTo(e) <= DREAD.range - 1 && this.sees(e) && !e.incapacitated && !e.has("immuneFeared") && !e.has("magicImmune") && !e.has("parasol");
    const caster = frightens ? enemies.find((e) => e.state.castAbility && e.state.castDuration - e.state.castElapsed > DREAD.castTime + 0.1 && scared(e) && this.seizes("dread", e, e.state.castSeq)) : undefined;
    const attackers = (this.reading?.dangerAttackers ?? []).map((id) => this.player_(id)).filter((p): p is PlayerRuntime => !!p && enemies.includes(p));
    const attacker = frightens && danger ? this.nearest(attackers.filter(scared)) : undefined;
    const comer = frightens ? this.nearest(melee.filter((e) => scared(e) && e.targetId === self.id && this.distanceTo(e) > NECROMANCER_DANGER)) : undefined;
    const swept = this.has("net") && this.isReady("net") ? this.nearest(melee.filter((e) => this.distanceTo(e) >= NET_REACH.min && this.distanceTo(e) <= NET_REACH.max && this.sees(e) && this.combat.netFits(self, getAbility("net")!, this.netAim(e)))) : undefined;
    const parry = this.acrossCharge("net", enemies, NET_BARRIER);
    // Who does not rot yet, the team's target first. (She stands still to cast it: much less worth it with a blade on her.)
    const fresh = (e: PlayerRuntime) => !e.has("blighted") && this.distanceTo(e) <= BLIGHT_REACH && this.sees(e);
    const rots = this.has("blight") && this.isReady("blight") ? (target && fresh(target) ? target : this.nearest(enemies.filter(fresh))) : undefined;
    const pressed = threats.length > 0 ? 30 : 0;
    const life = this.hpRatio(self);
    const dead = this.has("raiseDead") && this.isReady("raiseDead") && enemies.length > 0 && [...this.world.players.values()].some((p) => !p.alive && !p.owner && this.distanceTo(p) <= DEAD_REACH && this.combat.sees(self.state, p.state));
    // The link: on who stands in reach, rather not the one her team is striking (she would pay for it).
    const struck = threats.length > 0 || enemies.some((e) => e.targetId === self.id || e.castTargetId === self.id);
    const bound = struck && this.has("baleLink") && this.isReady("baleLink") ? this.nearest(enemies.filter((e) => this.distanceTo(e) <= LINK_REACH && this.sees(e) && !e.has("magicImmune")).sort((a, b) => Number(a === target) - Number(b === target)).slice(0, 2)) : undefined;
    this.choose(
      [
        this.outsideZone() && { name: "rentre dans la zone", score: 95, urgent: true, act: () => this.backInside() },
        bound && { name: "se lie à un ennemi", score: 60 + 32 * (1 - life), urgent: life < 0.6, act: () => this.useAside("baleLink", bound) },
        dead && { name: "relève un mort", score: 66 + 22 * offense - pressed, act: () => this.tryUse("raiseDead") },
        target && this.has("consumption") && this.isReady("consumption") && !target.has("withered") && { name: "consume la cible", score: 52 + 32 * offense * this.hpRatio(target) - pressed, act: () => this.cast("consumption", target) },
        target && this.has("baleBolt") && { name: "trait maléfique sur la cible", score: 42 + 34 * offense + (target.has("blighted") ? 8 : 0) - pressed, act: () => this.cast("baleBolt", target) },
        parry && { name: "arrête une Charge d'un filet", score: 91, urgent: true, act: () => this.raise("net", parry.at) },
        caster && { name: "effraie qui incante", score: 84, urgent: true, act: () => this.cast("dread", caster) },
        swept && { name: "repousse la mêlée d'un filet", score: 62 + 8 * threats.length + 15 * (1 - this.hpRatio(self)), urgent: threats.length > 0, act: () => this.sweep(swept) },
        attacker && danger && { name: "effraie qui tue un allié", score: 52 + 34 * danger.urgency, act: () => this.cast("dread", attacker) },
        comer && { name: "effraie qui vient sur elle", score: 64, act: () => this.cast("dread", comer) },
        threats.length > 0 && { name: "fuit la mêlée", score: 58 + 25 * (1 - this.hpRatio(self)), urgent: true, act: () => this.flee(threats) },
        target && !golem && this.has("golem") && this.isReady("golem") && { name: "relève son golem", score: 60 + 25 * offense, act: () => this.cast("golem", target) },
        target && golem && golem.targetId !== target.id && this.has("golem") && this.distanceTo(target) <= BLIGHT_REACH && { name: "envoie son golem", score: 57, act: () => this.tryUse("golem", target) },
        rots && { name: "fait pourrir un ennemi", score: (rots === target ? 50 : 44) + 35 * offense - (threats.length > 0 ? 30 : 0), act: () => this.tryUse("blight", rots) },
        pest && { name: "abat une unité", score: 48 + 25 * pest.threat, act: () => this.shoot(pest.imp) },
        closest && this.distanceTo(closest) < NECROMANCER_DISTANCE && { name: "garde ses distances", score: 30, act: () => this.flee([closest]) },
        stray && { name: "rejoint son équipe", score: 20, act: () => this.moveTo(stray.state, 6) },
        target && { name: "tire sur la cible commune", score: 15, act: () => this.shoot(target) },
        { name: "avance", score: 10, act: () => this.advance() },
      ],
      urgentOnly,
    );
  }
}
