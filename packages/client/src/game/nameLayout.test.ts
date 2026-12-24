import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_LIFT, nameLifts, type NameBox } from "./nameLayout";

const box = (x: number, y: number, over: Partial<NameBox> = {}): NameBox => ({ x, y, half: 30, above: 8, below: 8, ...over });

test("names: those apart keep their place", () => {
  assert.deepEqual(nameLifts([box(0, 0), box(80, 0), box(0, 40)]), [0, 0, 0]);
});

test("names: the first keeps its place, the next ones rise above it, clear of each other", () => {
  const boxes = [box(0, 0, { above: 26 }), box(10, 3), box(-10, -4)];
  const lifts = nameLifts(boxes);
  assert.equal(lifts[0], 0);
  const spans = boxes.map((b, i) => [b.y - lifts[i] - b.above, b.y - lifts[i] + b.below]).sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i++) assert.ok(spans[i][0] >= spans[i - 1][1]);
});

test("names: a raised name comes back down only with room to spare", () => {
  assert.deepEqual(nameLifts([box(0, 0), box(62, 0)]), [0, 0]);
  assert.ok(nameLifts([box(0, 0), box(62, 0, { raised: true })])[1] > 0);
  assert.equal(nameLifts([box(0, 0), box(70, 0, { raised: true })])[1], 0);
});

test("names: without room near its character, a name keeps its place", () => {
  const lifts = nameLifts(Array.from({ length: 8 }, () => box(0, 0)));
  assert.ok(lifts.every((lift) => lift >= 0 && lift <= MAX_LIFT));
  assert.equal(lifts[7], 0);
});
