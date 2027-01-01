import assert from "node:assert/strict";
import { test } from "node:test";
import { retention, type VisitDay } from "./retention";

const D = 20790; // an arrival day
const at = (visitor: string, day: number, values: Partial<VisitDay> = {}): VisitDay => ({ visitor, since: D, day, src: "reddit", browser: "Chrome", finished: false, measured: true, ...values });
const date = (day: number) => `d${day - D}`;

test("retention: D1 and D7 per arrival day, over that day's new players", () => {
  const days = [
    at("a", D, { finished: true }), at("a", D + 1), at("a", D + 7),
    at("b", D), at("b", D + 1),
    at("c", D), at("c", D + 2),
    at("d", D),
  ];
  const { byDay, total } = retention(days, D - 5, D + 10, date);
  assert.deepEqual(byDay, [{ key: "d0", newPlayers: 4, day1: 0.5, day7: 0.25, finishedFirstDay: 0.25 }]);
  assert.equal(total.newPlayers, 4);
});

test("retention: too early for D7, sources and browsers split, developers and returning players excluded", () => {
  const days = [
    at("a", D), at("a", D + 1),
    at("b", D, { src: "crazygames.com", browser: "Safari" }),
    at("dev", D, { src: "dev" }), at("dev", D + 1, { src: "dev" }),
    at("robot", D, { browser: "HeadlessChrome" }),
    // First visit 40 days earlier: a returning player, not a new one.
    at("old", D + 1, { since: D - 40 }),
  ];
  const { byDay, bySource, byBrowser } = retention(days, D - 5, D + 3, date);
  assert.deepEqual(byDay, [{ key: "d0", newPlayers: 2, day1: 0.5, day7: null, finishedFirstDay: 0 }]);
  assert.deepEqual(bySource.map((c) => [c.key, c.newPlayers]), [["reddit", 1], ["crazygames.com", 1]]);
  assert.deepEqual(byBrowser.map((c) => [c.key, c.newPlayers]), [["Chrome", 1], ["Safari", 1]]);
  // The next day is not over: D1 unknown.
  assert.equal(retention([at("a", D)], D - 5, D + 1, date).byDay[0].day1, null);
});

test("retention: arrival day is the server's; a device clock one day off is tolerated; period start excluded", () => {
  // Device one day behind: it thinks it arrived the day before; it is counted on the day the server saw it.
  const late = retention([at("x", D, { since: D - 1 }), at("x", D + 1, { since: D - 1 })], D - 5, D + 3, date);
  assert.deepEqual(late.byDay.map((c) => [c.key, c.newPlayers, c.day1]), [["d0", 1, 1]]);
  // Arrived before the first fully read day: its cohort would be incomplete, so it is not counted.
  assert.equal(retention([at("y", D), at("y", D + 1)], D + 1, D + 3, date).total.newPlayers, 0);
});

test("retention: finished games are a share of the players for whom they were measured", () => {
  const { bySource, total } = retention([at("a", D, { finished: true }), at("b", D, { measured: false }), at("c", D, { src: "itch", measured: false })], D - 5, D + 3, date);
  assert.equal(total.finishedFirstDay, 1);
  assert.deepEqual(bySource.map((c) => [c.key, c.finishedFirstDay]), [["reddit", 1], ["itch", null]]);
});
