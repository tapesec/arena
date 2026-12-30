import assert from "node:assert/strict";
import { test } from "node:test";
import { addBlow, noWounds, type Blow } from "./wounds";

const blow = (abilityId: string, amount: number, dot = false): Blow => ({ name: "Lyra", isBot: false, classId: "lame", ally: false, abilityId, amount, dot });

test("wounds: only the last three blows are kept, oldest first", () => {
  const wounds = [blow("bite", 1), blow("auto", 2), blow("bite", 3), blow("auto", 4)].reduce(addBlow, noWounds(1));
  assert.deepEqual(wounds.blows.map((b) => b.amount), [2, 3, 4]);
});

test("wounds: the ticks of a bleed add up into one blow, the latest", () => {
  const wounds = [blow("lacerate", 10, true), blow("auto", 60), blow("lacerate", 10, true), blow("lacerate", 200)].reduce(addBlow, noWounds(1));
  assert.deepEqual(wounds.blows.map((b) => [b.abilityId, b.amount]), [["auto", 60], ["lacerate", 20], ["lacerate", 200]]);
});

test("wounds: the beads of a volley are one blow", () => {
  const wounds = [blow("auto", 60), blow("glassBead", 40), blow("glassBead", 40), blow("glassBead", 40), blow("auto", 50)].reduce(addBlow, noWounds(1));
  assert.deepEqual(wounds.blows.map((b) => b.amount), [60, 120, 50]);
});
