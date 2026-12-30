import assert from "node:assert/strict";
import { test } from "node:test";
import { SKIRMISH_CLASSES } from "@arena/shared";
import { SALUTES, saluteLength, shareAt, soundsBetween } from "./salutes";

test("every class of the 3v3 has a salute in both camps", () => {
  for (const id of SKIRMISH_CLASSES) assert.equal(SALUTES[id]?.length, 2, id);
});

test("a salute stops on its pose, then goes on to its end", () => {
  const salute = { clip: "x", turn: 0, hold: [0.5, 1] as const };
  assert.equal(saluteLength(salute, 2), 3);
  assert.deepEqual([0, 0.5, 1, 1.5, 2, 2.5, 3].map((at) => shareAt(salute, 2, at)), [0, 0.25, 0.5, 0.5, 0.5, 0.75, 1]);
});

test("a part of a clip, several times", () => {
  const salute = { clip: "x", turn: 0, from: 0.2, to: 0.6, times: 2 };
  assert.equal(saluteLength(salute, 1), 2);
  assert.ok(Math.abs(shareAt(salute, 1, 1.5) - 0.4) < 1e-9);
  assert.equal(shareAt(salute, 1, 2), 0.6);
});

test("every salute is heard, and each of its sounds plays once whatever the images a second", () => {
  for (const salute of Object.values(SALUTES).flat()) {
    assert.ok(salute.sounds.length, salute.clip);
    for (const step of [0.012, 0.1]) {
      const played = [];
      for (let at = 0; at < 3; at += step) played.push(...soundsBetween(salute, at, at + step));
      assert.deepEqual(played, salute.sounds, salute.clip);
    }
  }
});
