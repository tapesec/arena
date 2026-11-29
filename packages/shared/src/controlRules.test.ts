import assert from "node:assert/strict";
import { test } from "node:test";
import { captureSpeed, CONTROL_RULES, DEFAULT_CONTROL_RULES, normalizeControlRules } from "./controlRules";

test("les règles du fichier sont valides", () => {
  assert.deepEqual(normalizeControlRules(CONTROL_RULES), CONTROL_RULES);
});

test("une règle absente ou invalide reprend sa valeur par défaut, les autres restent dans leurs bornes", () => {
  const rules = normalizeControlRules({ captureSeconds: "vite", killReward: -10, captureRadius: 12 });
  assert.equal(rules.captureSeconds, DEFAULT_CONTROL_RULES.captureSeconds);
  assert.equal(rules.killReward, 0);
  assert.equal(rules.captureRadius, 12);
  assert.deepEqual(normalizeControlRules(null), DEFAULT_CONTROL_RULES);
});

test("la prise va plus vite à plusieurs, jusqu'au plafond", () => {
  const rules = { ...DEFAULT_CONTROL_RULES, crowdFull: 3, crowdSpeed: 2 };
  assert.equal(captureSpeed(0, rules), 0);
  assert.equal(captureSpeed(1, rules), 1);
  assert.equal(captureSpeed(2, rules), 1.5);
  assert.equal(captureSpeed(3, rules), 2);
  assert.equal(captureSpeed(8, rules), 2);
});

test("une valeur est arrondie au pas de son réglage", () => {
  const rules = normalizeControlRules({ crowdFull: 2.5, crowdSpeed: 1.73, victoryThreshold: 1234 });
  assert.equal(rules.crowdFull, 3);
  assert.equal(rules.crowdSpeed, 1.7);
  assert.equal(rules.victoryThreshold, 1250);
});
