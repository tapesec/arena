import assert from "node:assert/strict";
import test from "node:test";
import { HOUR_DAY, HOUR_NIGHT, HOUR_SUNSET, darkness, hourGrade, skyArenaHours } from "./skyHour";

test("level: both halves at sunset", () => {
  assert.deepEqual(skyArenaHours({}), { dawn: HOUR_SUNSET, dusk: HOUR_SUNSET });
  assert.deepEqual(skyArenaHours({ wins0: 2, wins1: 2 }), { dawn: HOUR_SUNSET, dusk: HOUR_SUNSET });
});

test("the camp ahead wins its half of the sky, the other stays at sunset", () => {
  assert.deepEqual(skyArenaHours({ wins0: 1, wins1: 0 }), { dawn: HOUR_DAY, dusk: HOUR_SUNSET });
  assert.deepEqual(skyArenaHours({ wins0: 2, wins1: 3 }), { dawn: HOUR_SUNSET, dusk: HOUR_NIGHT });
});

test("grade: neutral at sunset, brighter by day, darker at night", () => {
  assert.deepEqual(hourGrade(HOUR_SUNSET), [1, 1, 1]);
  assert.ok(hourGrade(HOUR_DAY).every((c) => c > 1));
  assert.ok(hourGrade(HOUR_NIGHT).every((c) => c < 1));
});

test("darkness: none by day, full at night, some at sunset", () => {
  assert.equal(darkness(HOUR_DAY), 0);
  assert.equal(darkness(HOUR_NIGHT), 1);
  assert.ok(darkness(HOUR_SUNSET) > 0.2 && darkness(HOUR_SUNSET) < 0.5);
});
