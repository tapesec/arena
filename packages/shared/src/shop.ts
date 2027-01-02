// The shop between the rounds (see gdd-3v3.md): what is sold, the money of a match, and the throws of the crowd. Three
// slots, one object each; the money never leaves the match.
import { getAbility, type AbilityEffect } from "./abilities";
import type { EffectKind } from "./effects";
import type { ClassId } from "./classes";
import type { Position } from "./movement";

export type ShopSlot = "crowd" | "potion" | "jewel";
export const SHOP_SLOTS: readonly ShopSlot[] = ["crowd", "potion", "jewel"];
export type ShopItemId = "stone" | "banana" | "antidote" | "salts" | "lifePotion" | "gloves" | "talisman" | "armor";

export interface ShopItem {
  id: ShopItemId;
  slot: ShopSlot;
  price: number;
}

// In the order of the shop (and of its keys, 1 to 8).
export const SHOP_ITEMS: readonly ShopItem[] = [
  { id: "stone", slot: "crowd", price: 290 },
  { id: "banana", slot: "crowd", price: 130 },
  { id: "antidote", slot: "potion", price: 100 },
  { id: "salts", slot: "potion", price: 130 },
  { id: "lifePotion", slot: "potion", price: 260 },
  { id: "gloves", slot: "jewel", price: 160 },
  { id: "talisman", slot: "jewel", price: 200 },
  { id: "armor", slot: "jewel", price: 200 },
];
// To try everything out (FREE_SHOP=1 on both development servers, never in production): nothing costs anything.
export const FREE_SHOP = process.env.FREE_SHOP === "1" && process.env.NODE_ENV !== "production";
if (FREE_SHOP) for (const item of SHOP_ITEMS) item.price = 0;

export const shopItem = (id: unknown): ShopItem | undefined => SHOP_ITEMS.find((item) => item.id === id);

export const SHOP = {
  money: { start: 300, win: 200, losses: [300, 350, 400], kill: 50, max: 800 },
  // One basic attack in this many strikes double (gloves); share of damage added (talisman), or spared (armor).
  gloves: 3,
  talisman: 0.1,
  armor: 0.1,
  // Share of the greatest life the life potion gives back.
  life: 0.5,
  // Thrown from the stands: how far (m), flight (s). Stone: who stands this close (m) is stunned (s). Banana: whoever
  // steps this close (m) slides (m, s), then stays down (s).
  reach: 15,
  stone: { flight: 0.3, radius: 1, stun: 3 },
  banana: { flight: 0.6, radius: 0.7, slide: 3, slideTime: 0.45, down: 1.5 },
} as const;

// What a player holds: their money, and an object ("": none) in each slot.
export type Purse = { money: number } & Record<ShopSlot, string>;

// Each round anyone may buy whatever they can pay, had they it before or a teammate now: one object by slot, over the
// one it held if any.
export const canBuy = (purse: Purse, item: ShopItem): boolean => purse[item.slot] !== item.id && purse.money >= item.price;

// Buys it, for good: nothing is given back, and what was in the slot is lost (decided on 2027-01-02). Changes nothing (false) if they cannot.
export function buyItem(purse: Purse, item: ShopItem): boolean {
  if (!canBuy(purse, item)) return false;
  purse.money -= item.price;
  purse[item.slot] = item.id;
  return true;
}

// Earned: never above the most a purse holds.
export const earn = (money: number, gain: number): number => Math.min(SHOP.money.max, money + gain);

// For a round: losses, how many in a row, this one included (0: won).
export function roundIncome(losses: number): number {
  const { win, losses: steps } = SHOP.money;
  return losses > 0 ? steps[Math.min(losses, steps.length) - 1] : win;
}

// --- What the potions take away ---

// Antidote: the afflictions.
export const AFFLICTIONS: readonly EffectKind[] = ["poisoned", "venom", "bleeding", "burning", "blighted", "withered", "gangrene", "openWound"];
// Smelling salts: whatever keeps one from moving or acting.
export const SALTS_FREE: readonly EffectKind[] = ["mez", "stun", "root", "toad", "entranced", "feared", "pacified", "disarmed", "silenced", "oblivion", "halted", "snare"];

// --- Advice: for the player (one object in the limelight) and for the bots ---

// Worth of each object (0 to 100) for this fighter against these enemies.
export interface ShopReading {
  classId: ClassId;
  // Abilities of each enemy.
  enemies: readonly (readonly string[])[];
}

const AFFLICTING = new Set<AbilityEffect["type"]>(["dot", "bleed", "wither", "raven"]);
const HOLDING = new Set<AbilityEffect["type"]>(["cc", "fear", "idol", "trap", "silence"]);
const count = (reading: ShopReading, types: Set<AbilityEffect["type"]>) =>
  reading.enemies.flat().filter((id) => getAbility(id)?.effects.some((effect) => types.has(effect.type))).length;

// The jewel that suits each class: gloves for those whose weapon does most of the work, armor for those struck first.
const JEWELS: Partial<Record<ClassId, Record<"gloves" | "talisman" | "armor", number>>> = {
  gardien: { armor: 64, gloves: 56, talisman: 46 },
  lame: { gloves: 64, talisman: 60, armor: 50 },
  tireur: { gloves: 62, talisman: 60, armor: 40 },
  batisseur: { talisman: 58, armor: 54, gloves: 52 },
  arcaniste: { talisman: 64, armor: 50, gloves: 38 },
  necromancien: { talisman: 64, armor: 50, gloves: 38 },
  pretre: { armor: 62, talisman: 44, gloves: 36 },
};

export function shopNotes(reading: ShopReading): Record<ShopItemId, number> {
  const jewels = JEWELS[reading.classId] ?? { gloves: 50, talisman: 52, armor: 50 };
  return {
    ...jewels,
    stone: 60,
    banana: 42,
    antidote: 14 + 12 * Math.min(4, count(reading, AFFLICTING)),
    salts: 24 + 8 * Math.min(5, count(reading, HOLDING)),
    lifePotion: 66,
  };
}

// The object to buy next: the best note among those of the empty slots that can be bought (null: nothing left).
export function advisedItem(purse: Purse, notes: Record<ShopItemId, number>): ShopItem | null {
  const open = SHOP_ITEMS.filter((item) => !purse[item.slot] && canBuy(purse, item));
  return open.reduce<ShopItem | null>((best, item) => (!best || notes[item.id] > notes[best.id] ? item : best), null);
}

// --- The crowd ---

// First row of the stands: two half circles joined by straights. No seat above the gates, in the middle of each end.
const ROW = { radius: 19.9, center: 3.75, gate: 5.8, height: 3.15 };
const ROW_END = Math.acos(ROW.gate / ROW.radius);

// Place of the first row of this camp nearest to a point of the sand: who sits there throws.
export function crowdSeat(team: number, at: Position): Position & { y: number } {
  const side = team === 0 ? 1 : -1;
  const across = at.x < 0 ? -1 : 1;
  const angle = Math.max(0.05, Math.min(ROW_END, Math.atan2(at.z * side - ROW.center, Math.abs(at.x))));
  return { x: across * ROW.radius * Math.cos(angle), y: ROW.height, z: side * (ROW.center + ROW.radius * Math.sin(angle)) };
}

// The crowd of this camp can throw there: near enough, and never into the stands.
export function crowdReaches(team: number, at: Position): boolean {
  const middle = Math.max(-ROW.center, Math.min(ROW.center, at.z));
  if (Math.hypot(at.x, at.z - middle) >= ROW.radius) return false;
  const seat = crowdSeat(team, at);
  return Math.hypot(seat.x - at.x, seat.z - at.z) <= SHOP.reach;
}

// Something leaves the stands (message "crowdThrow").
export interface CrowdThrow {
  item: "stone" | "banana";
  team: number;
  playerId: string;
  from: Position & { y: number };
  to: Position;
  flight: number;
}
