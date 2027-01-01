import assert from "node:assert/strict";
import { test } from "node:test";
import { getAbility } from "@arena/shared";
import { jawAt } from "./consumeSign";

test("the skull gulps while the life goes down, then only chews", () => {
  const wither = getAbility("consumption")!.effects.find((e) => e.type === "wither")!;
  const jaws = (from: number, to: number) => Array.from({ length: 200 }, (_, i) => jawAt(from + ((to - from) * i) / 200));
  for (const jaw of jaws(0, wither.duration)) assert.ok(jaw >= 0 && jaw <= 1);
  assert.equal(Math.max(...jaws(wither.over - 1, wither.over - 0.01)), 1);
  assert.ok(Math.max(...jaws(wither.over, wither.duration)) <= 0.3);
});
