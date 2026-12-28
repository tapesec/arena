import assert from "node:assert/strict";
import { test } from "node:test";
import { COMBAT_RULES, DEFAULT_COMBAT_RULES, normalizeCombatRules } from "./combatRules";

test("les règles du fichier sont valides", () => {
  assert.deepEqual(normalizeCombatRules(COMBAT_RULES), COMBAT_RULES);
});

test("une règle absente ou invalide reprend sa valeur par défaut, les autres restent dans leurs bornes", () => {
  const rules = normalizeCombatRules({ botReactionMin: "vite", botHesitation: -10, botWrongTarget: 30 });
  assert.equal(rules.botReactionMin, DEFAULT_COMBAT_RULES.botReactionMin);
  assert.equal(rules.botHesitation, 0);
  assert.equal(rules.botWrongTarget, 30);
  assert.deepEqual(normalizeCombatRules(null), DEFAULT_COMBAT_RULES);
});

test("une valeur est arrondie au pas de son réglage", () => {
  const rules = normalizeCombatRules({ globalCooldown: 0.73, botHesitation: 12.6 });
  assert.equal(rules.globalCooldown, 0.75);
  assert.equal(rules.botHesitation, 13);
});
