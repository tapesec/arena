// 3v3 format: what one's character went through in the round, for the band shown once it has fallen (DeathBand): the last
// blows received and the life given back.
import { getAbility, type ClassId } from "@arena/shared";

export interface Blow {
  // Who struck ("" for the shrinking zone).
  name: string;
  isBot: boolean;
  classId: ClassId | "";
  ally: boolean;
  abilityId: string;
  amount: number;
  // Damage over time: its ticks count as one blow.
  dot: boolean;
}

export interface Wounds {
  round: number;
  // Oldest first.
  blows: Blow[];
  healed: number;
}

const BLOWS_KEPT = 3;

export const noWounds = (round: number): Wounds => ({ round, blows: [], healed: 0 });

export function addBlow(wounds: Wounds, blow: Blow): Wounds {
  const like = (b: Blow | undefined) => b?.name === blow.name && b.abilityId === blow.abilityId && b.dot === blow.dot;
  const last = wounds.blows.at(-1);
  // (The beads of a volley too, and those of the next one if nothing else came between.)
  const same = blow.dot ? wounds.blows.find(like) : getAbility(blow.abilityId)?.bolt?.volley && like(last) ? last : undefined;
  const latest = same ? { ...blow, amount: same.amount + blow.amount } : blow;
  return { ...wounds, blows: [...wounds.blows.filter((b) => b !== same), latest].slice(-BLOWS_KEPT) };
}
