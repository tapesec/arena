import assert from "node:assert/strict";
import { test } from "node:test";
import { SKIRMISH_CLASSES, barKey, botBars, drawBotBars, idleAbilities, skirmishCatalogue, skirmishClasses, validBar } from "./skirmish";

test("the bars prepared for the bots are valid, never lame, all different, and bring out the whole catalogue", () => {
  for (const team of [0, 1]) {
    for (const classId of skirmishClasses(team)) {
      const bars = botBars(classId, team);
      for (const bar of bars) {
        assert.ok(validBar(bar, classId, team), `${classId}-${team}: ${bar}`);
        assert.deepEqual(idleAbilities(bar), { bleed: [], glint: [] });
      }
      assert.equal(new Set(bars.map((bar) => [...bar].sort().join())).size, bars.length);
      assert.deepEqual(skirmishCatalogue(classId, team).filter((id) => !bars.flat().includes(id)), [], `${classId}-${team}`);
    }
  }
});

test("a match draws one bar for each class and camp, any of those prepared", () => {
  for (const [draw, rank] of [[0, 0], [0.999, -1]] as const) {
    const drawn = drawBotBars(() => draw);
    for (const classId of SKIRMISH_CLASSES) for (const team of [0, 1]) assert.deepEqual(drawn[barKey(classId, team)], botBars(classId, team).at(rank));
  }
});
