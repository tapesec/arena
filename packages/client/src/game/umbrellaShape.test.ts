import assert from "node:assert/strict";
import { test } from "node:test";
import { UMBRELLA, ribPoint, ringHeight, umbrellaShape } from "./umbrellaShape";

const STEPS = [0, 0.1, 0.25, 0.5, 0.75, 1, 1.08];

test("the blade and the tip of every rib are there, whole, at any opening", () => {
  const closed = umbrellaShape(0).frame.positions;
  const top = UMBRELLA.hinge + 0.09 + UMBRELLA.blade;
  for (const open of STEPS) {
    const { frame } = umbrellaShape(open);
    assert.equal(frame.positions.length, closed.length);
    assert.ok(frame.positions.every(Number.isFinite));
    const points: number[][] = [];
    for (let i = 0; i < frame.positions.length; i += 3) points.push(frame.positions.slice(i, i + 3));
    const near = (at: number[]) => points.some((p) => Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) < 1e-6);
    assert.ok(near([0, top, 0]), `blade at ${open}`);
    for (let rib = 0; rib < UMBRELLA.ribs; rib++) assert.ok(near(ribPoint(rib, UMBRELLA.rib + 0.018 + UMBRELLA.tip, open)), `tip ${rib} at ${open}`);
  }
});

test("thrown, it keeps its paper and its teeth, but neither pole nor blade", () => {
  const { frame, paper } = umbrellaShape(1.08, true);
  assert.deepEqual(paper, umbrellaShape(1.08).paper);
  const heights = frame.positions.filter((_, i) => i % 3 === 1);
  assert.ok(Math.min(...heights) > UMBRELLA.hinge * 0.75 && Math.max(...heights) < UMBRELLA.hinge + 0.1);
});

test("the tips stay past the edge of the paper, and never reach the hand", () => {
  for (const open of STEPS) {
    const { paper } = umbrellaShape(open);
    const lowest = Math.min(...paper.positions.filter((_, i) => i % 3 === 1));
    const tip = ribPoint(0, UMBRELLA.rib + 0.018 + UMBRELLA.tip, open);
    let widest = 0;
    for (let i = 0; i < paper.positions.length; i += 3) widest = Math.max(widest, Math.hypot(paper.positions[i], paper.positions[i + 2]));
    assert.ok(Math.hypot(tip[0], tip[2]) > widest || tip[1] < lowest, `at ${open}`);
    assert.ok(tip[1] > UMBRELLA.grip + 0.02, `clear of the grip at ${open}`);
  }
});

test("the ring slides up the pole as the umbrella opens, and stays on it", () => {
  let before = -Infinity;
  for (const open of STEPS) {
    const height = ringHeight(open);
    assert.ok(height > before && height > UMBRELLA.grip && height < UMBRELLA.hinge, `at ${open}`);
    before = height;
  }
});

// Distance to a line of the points of the frame between two places along it.
function widthAlong(open: number, from: number[], to: number[], near: number): number {
  const { positions } = umbrellaShape(open).frame;
  const axis = to.map((v, i) => v - from[i]);
  const length = Math.hypot(...axis);
  let widest = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const p = [0, 1, 2].map((k) => positions[i + k] - from[k]);
    const along = (p[0] * axis[0] + p[1] * axis[1] + p[2] * axis[2]) / length;
    if (along < 0 || along > length) continue;
    const off = Math.sqrt(Math.max(0, Math.hypot(...p) ** 2 - along * along));
    if (off < near) widest = Math.max(widest, off);
  }
  return widest;
}

test("the blade and the tips are wide enough to be seen", () => {
  const neck = UMBRELLA.hinge + 0.1;
  for (const open of STEPS) {
    assert.ok(widthAlong(open, [0, neck, 0], [0, neck + UMBRELLA.blade, 0], 0.1) > 0.04, `blade at ${open}`);
    for (let rib = 0; rib < UMBRELLA.ribs; rib++) {
      const from = ribPoint(rib, UMBRELLA.rib + 0.03, open);
      const to = ribPoint(rib, UMBRELLA.rib + 0.018 + UMBRELLA.tip, open);
      assert.ok(widthAlong(open, from, to, 0.018) > 0.015, `tip ${rib} at ${open}`);
    }
  }
});

test("the struts keep their length", () => {
  for (const open of STEPS) {
    const [x, y] = ribPoint(0, UMBRELLA.strutAt * UMBRELLA.rib, open);
    assert.ok(Math.abs(Math.hypot(x - 0.022, y - ringHeight(open)) - UMBRELLA.strut * UMBRELLA.rib) < 1e-9, `at ${open}`);
  }
});

test("the faces look outwards", () => {
  const { frame, paper } = umbrellaShape(1);
  // Each piece is closed, so each one's triangles add up to its volume (negative: Babylon's outside).
  const at = (part: { positions: number[] }, i: number) => part.positions.slice(i * 3, i * 3 + 3);
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let volume = 0;
  for (let i = 0; i < frame.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at(frame, frame.indices[i + k]));
    const n = cross(b, c);
    volume += (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6;
  }
  assert.ok(volume < 0);
  for (let i = 0; i < paper.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at(paper, paper.indices[i + k]));
    const n = cross(b.map((v, k) => v - a[k]), c.map((v, k) => v - a[k]));
    assert.ok(n[1] < 0, `paper triangle ${i / 3}`);
  }
});
