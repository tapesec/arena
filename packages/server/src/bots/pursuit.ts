// How a melee bot runs after a fleeing target (decided 2026-12-19): rather than all following it step by step, the
// ally nearest to it chases it (straight at it), and the others cut its way: they run to the point where they would
// meet it if it keeps its course. Pure geometry, tested on its own (pursuit.test.ts).

export interface Point {
  x: number;
  z: number;
}

// Longest look ahead (seconds): further, the target has time to change course.
const MAX_LEAD = 3;
// A lone chaser aims this share of the way ahead of the target: a little lead rather than its very heels.
const LONE_LEAD = 0.35;
// Step of the search along the target's way (seconds).
const LEAD_STEP = 0.1;

// Where the target will be in `time` seconds if it keeps its speed and its turn (`turn`, radians per second: a target
// running in a circle stays on its circle).
export function predictPosition(at: Point, velocity: Point, turn: number, time: number): Point {
  if (Math.abs(turn) < 1e-3) return { x: at.x + velocity.x * time, z: at.z + velocity.z * time };
  // Rotation of the velocity at `turn` rad/s, integrated over the time.
  const angle = turn * time;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  return {
    x: at.x + (velocity.x * sin - velocity.z * (1 - cos)) / turn,
    z: at.z + (velocity.z * sin + velocity.x * (1 - cos)) / turn,
  };
}

// Where a runner at `speed` from `from` meets a target at `at` moving at `velocity` and turning at `turn`: the first
// point of its way the runner reaches no later than it, within MAX_LEAD seconds. Without one (the target is faster),
// the point the target reaches in MAX_LEAD seconds, or sooner when it is close.
export function interceptPoint(from: Point, at: Point, velocity: Point, speed: number, turn = 0): Point {
  for (let time = LEAD_STEP; time <= MAX_LEAD + 1e-9; time += LEAD_STEP) {
    const point = predictPosition(at, velocity, turn, time);
    if (Math.hypot(point.x - from.x, point.z - from.z) <= speed * time) return point;
  }
  const time = Math.min(MAX_LEAD, Math.hypot(at.x - from.x, at.z - from.z) / Math.max(speed, 0.1));
  return predictPosition(at, velocity, turn, time);
}

// Where a chaser heads: straight at the target, or ahead of it to cut its way (cutter), or a little ahead (alone).
export function pursuitPoint(from: Point, at: Point, velocity: Point, speed: number, role: "chaser" | "cutter" | "alone", turn = 0): Point {
  if (role === "chaser") return { x: at.x, z: at.z };
  const meet = interceptPoint(from, at, velocity, speed, turn);
  if (role === "cutter") return meet;
  return { x: at.x + (meet.x - at.x) * LONE_LEAD, z: at.z + (meet.z - at.z) * LONE_LEAD };
}

// The target is on the run: it moves fast enough, and not towards the runner (straight away from it, or across its way).
export function onTheRun(from: Point, at: Point, velocity: Point, minSpeed: number): boolean {
  const speed = Math.hypot(velocity.x, velocity.z);
  if (speed < minSpeed) return false;
  const gap = Math.hypot(at.x - from.x, at.z - from.z) || 1;
  return ((at.x - from.x) * velocity.x + (at.z - from.z) * velocity.z) / (gap * speed) > -0.5;
}
