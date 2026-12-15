import assert from "node:assert/strict";
import { test } from "node:test";
import { TICK_RATE } from "@arena/shared";
import { GLIDE_TIME, ServerGlide } from "./glide";

const STEP = 1 / TICK_RATE;
const SPEED = 6;

// A character running along x at SPEED on the server, whose position reaches the client at the given times (s), shown
// at fps images a second. Returns how far it moves on screen at each image, once it has got going.
function run(fps: number, arrivals: number[], duration: number) {
  const glide = new ServerGlide();
  const shown = { x: 0, z: 0 };
  const steps: number[] = [];
  let received = 0;
  const dt = 1 / fps;
  for (let time = dt; time < duration; time += dt) {
    while (received < arrivals.length && arrivals[received] <= time + 1e-9) received++;
    const before = shown.x;
    glide.advance(shown, received * STEP * SPEED, 0, dt);
    if (time > 1) steps.push(shown.x - before);
  }
  return { steps, shown };
}

const onTime = (count: number) => Array.from({ length: count }, (_, i) => (i + 1) * STEP);
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

test("a running character advances by even steps, at the speed it has on the server", () => {
  const { steps } = run(60, onTime(100), 4);
  assert.ok(Math.abs(mean(steps) - SPEED / 60) < 1e-6);
  // Catching up a fraction of the gap each image gave steps from 0.76 to 1.26 times the mean.
  assert.ok(Math.max(...steps) / Math.min(...steps) < 1.001, `steps from ${Math.min(...steps)} to ${Math.max(...steps)}`);
});

test("the steps stay close to even when the images do not line up with the server steps", () => {
  for (const fps of [50, 144]) {
    const { steps } = run(fps, onTime(100), 4);
    const average = mean(steps);
    assert.ok(Math.min(...steps) > 0.85 * average && Math.max(...steps) < 1.1 * average, `${fps} images a second: ${Math.min(...steps) / average} to ${Math.max(...steps) / average}`);
  }
});

test("a position that comes almost a whole step late does not stop the character", () => {
  const arrivals = onTime(100);
  arrivals[40] += 0.045;
  const { steps } = run(60, arrivals, 4);
  assert.ok(Math.min(...steps) > 0.4 * mean(steps), `shortest step ${Math.min(...steps) / mean(steps)} of the mean`);
});

test("the character ends exactly where the server put it", () => {
  const { shown } = run(60, onTime(40), 2 + GLIDE_TIME + 0.1);
  assert.equal(shown.x, 40 * STEP * SPEED);
});

test("a first position is taken as it is, and a far one is reached in the glide time", () => {
  const glide = new ServerGlide();
  const shown = { x: 3, z: 4 };
  glide.advance(shown, 3, 4, 1 / 60);
  assert.deepEqual(shown, { x: 3, z: 4 });
  glide.advance(shown, 4, 4, GLIDE_TIME / 2);
  assert.ok(Math.abs(shown.x - 3.5) < 1e-9);
  glide.advance(shown, 4, 4, GLIDE_TIME);
  assert.deepEqual(shown, { x: 4, z: 4 });
});

test("after a reset, the same server position is reached again from wherever the character was put", () => {
  const glide = new ServerGlide();
  const shown = { x: 0, z: 0 };
  glide.advance(shown, 0, 0, 1 / 60);
  // Placed elsewhere by the prediction, which then stops: back to the server position, not left where it was.
  shown.x = 1;
  glide.reset();
  glide.advance(shown, 0, 0, GLIDE_TIME);
  assert.equal(shown.x, 0);
});
