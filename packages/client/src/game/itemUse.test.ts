import assert from "node:assert/strict";
import { test } from "node:test";
import { type EffectKind, testArenaMap, useArena } from "@arena/shared";
import { crowdUse, potionUse } from "./hudFrames";

useArena(testArenaMap());
const fighter = (more: object = {}, ...effects: EffectKind[]) =>
  ({ isAlive: true, unseen: false, state: { team: 1, x: 0, z: 14, hp: 100, maxHp: 100, castAbility: "", castDuration: 0, castElapsed: 0, effects: effects.map((kind) => ({ kind })), ...more }, hasEffect: (kind: EffectKind) => effects.includes(kind) }) as never;

test("a potion lights up when it is needed, and is dull while it would be refused", () => {
  assert.deepEqual([100, 70, 50].map((hp) => potionUse("lifePotion", fighter({ hp }))), ["useless", "", "now"]);
  assert.deepEqual([potionUse("antidote", fighter()), potionUse("antidote", fighter({}, "bleeding"))], ["useless", "now"]);
  assert.deepEqual([potionUse("salts", fighter()), potionUse("salts", fighter({}, "snare")), potionUse("salts", fighter({}, "stun"))], ["useless", "", "now"]);
  // Stunned, only the salts work.
  assert.deepEqual([potionUse("lifePotion", fighter({ hp: 20 }, "stun")), potionUse("antidote", fighter({}, "bleeding", "stun"))], ["useless", "useless"]);
});

test("the stone lights up on an enemy in reach who stands still", () => {
  const casting = { castAbility: "firebolt", castDuration: 2, castElapsed: 0.5 };
  assert.equal(crowdUse("stone", 0, [fighter()]), "");
  assert.equal(crowdUse("stone", 0, [fighter(casting)]), "now");
  assert.equal(crowdUse("stone", 0, [fighter({}, "root")]), "now");
  assert.equal(crowdUse("stone", 0, [fighter({ ...casting, castElapsed: 1.8 })]), "");
  assert.equal(crowdUse("stone", 0, [fighter({ ...casting, z: -14 })]), "");
  assert.equal(crowdUse("stone", 0, [fighter(casting, "immuneStun")]), "");
  assert.equal(crowdUse("stone", 1, [fighter(casting)]), "");
  assert.equal(crowdUse("banana", 0, [fighter(casting)]), "");
});
