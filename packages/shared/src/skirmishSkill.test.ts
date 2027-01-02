import assert from "node:assert/strict";
import { test } from "node:test";
import { SKIRMISH_SKILL, clampSkill, sentSkill, nextSkill } from "./skirmish";

test("the adaptive skill of the 3v3 opponents follows the results, within 0 and 1", () => {
  assert.equal(clampSkill(undefined), SKIRMISH_SKILL.start);
  assert.equal(clampSkill(Number.NaN), SKIRMISH_SKILL.start);
  assert.equal(clampSkill(4), 1);
  // Enough defeats from the start: down to the clumsiest opponents, never below.
  let skill: number = SKIRMISH_SKILL.start;
  for (let i = 0; i < 5; i++) skill = nextSkill(skill, false);
  assert.equal(skill, 0);
  assert.ok(nextSkill(0.5, true) > 0.5 && nextSkill(1, true) === 1);
  // A loss weighs more than a win.
  assert.ok(0.5 - nextSkill(0.5, false) > nextSkill(0.5, true) - 0.5);
});

test("a level picked in the lobby replaces the adaptive skill", () => {
  assert.deepEqual(sentSkill("auto", 0.42), { skill: 0.42, fixed: null });
  assert.deepEqual(sentSkill("easy", 0.9), { skill: 0.9, fixed: SKIRMISH_SKILL.fixed.easy });
  assert.deepEqual(sentSkill("hard", 0), { skill: 0, fixed: 1 });
});
