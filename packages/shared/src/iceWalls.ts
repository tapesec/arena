// The Arcanist's Ice Wall (2026-12-20; placed across the aim since 2026-12-28): a straight wall of ice raised for a few
// seconds where the caster aims, a few meters away, always across the line from the caster to it. Nobody
// walks or charges through it (the server and one's own predicted character use the same calculation); leaps, throws
// and teleports go over it, and whoever ends one inside it is pushed out. It does not block the line of sight.
import { forwardOf, normalizeAngle, type Position } from "./movement";

// A wall on the ground: from (x1, z1) to (x2, z2), along its middle line, half meters thick on each side.
export interface WallLine {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  half: number;
}

// What a player aims an ability at: a direction (radians, like facing) and, when it was given, a point on the ground.
export interface GroundAim {
  angle: number;
  at: Position | null;
}

// No map reaches this far (m): a point beyond makes no sense.
const FARTHEST = 10_000;

// The aim of a "cast" message (untrusted), null when there is none that makes sense.
export function readAim(message: unknown): GroundAim | null {
  const { aim, at } = (message ?? {}) as { aim?: unknown; at?: { x?: unknown; z?: unknown } | null };
  if (typeof aim !== "number" || !Number.isFinite(aim)) return null;
  const x = at?.x;
  const z = at?.z;
  const point = typeof x === "number" && typeof z === "number" && Math.abs(x) < FARTHEST && Math.abs(z) < FARTHEST ? { x, z } : null;
  return { angle: normalizeAngle(aim), at: point };
}

// How far a wall may be raised from the caster, and how far without a distance drawn (meters, to its middle line).
export interface WallReach {
  min: number;
  max: number;
  usual: number;
}

// The middle of a wall aimed from "from": the point aimed at, brought back within its reach (slack: meters allowed
// beyond, for a caster the server sees a little behind where its player does); without a point, the usual distance.
export function wallCenter(from: Position, aim: GroundAim, reach: WallReach, slack = 0): Position {
  const f = forwardOf(aim.angle);
  if (!aim.at) return { x: from.x + f.x * reach.usual, z: from.z + f.z * reach.usual };
  const dx = aim.at.x - from.x;
  const dz = aim.at.z - from.z;
  const d = Math.hypot(dx, dz);
  // (On the caster itself, no direction: the one aimed.)
  const [ux, uz] = d > 1e-6 ? [dx / d, dz / d] : [f.x, f.z];
  const kept = Math.min(reach.max + slack, Math.max(reach.min, d));
  return { x: from.x + ux * kept, z: from.z + uz * kept };
}

// The middle of a wall as it rises: where it was aimed, unless the caster has run past it since (or up to it), then
// pushed along the aim to stand at least "least" meters ahead: it never rises on the caster nor behind it.
export function keepAhead(caster: Position, center: Position, angle: number, least: number): Position {
  const f = forwardOf(angle);
  const short = least - ((center.x - caster.x) * f.x + (center.z - caster.z) * f.z);
  return short > 0 ? { x: center.x + f.x * short, z: center.z + f.z * short } : center;
}

// The wall whose middle is at "center", across the direction "angle" (radians, like facing).
export function iceWallLine(center: Position, angle: number, wall: { length: number; thickness: number }): WallLine {
  const f = forwardOf(angle);
  const half = wall.length / 2;
  return {
    x1: center.x - f.z * half,
    z1: center.z + f.x * half,
    x2: center.x + f.z * half,
    z2: center.z - f.x * half,
    half: wall.thickness / 2,
  };
}

// The Guardian's rift starts this far ahead of its feet (m): never under them.
const RIFT_START = 1;

// The crack opened from "from" towards "angle". clear: a point can be reached in a straight line (it stops at the first
// wall or pillar).
export function riftLine(from: Position, angle: number, rift: { length: number; thickness: number }, clear: (at: Position) => boolean): WallLine {
  const f = forwardOf(angle);
  const at = (d: number) => ({ x: from.x + f.x * d, z: from.z + f.z * d });
  // (Against a wall: from closer, so that it does not open behind it.)
  let start = 0;
  while (start < RIFT_START && clear(at(start + 0.25))) start += 0.25;
  let end = start;
  while (end < start + rift.length && clear(at(end + 0.5))) end += 0.5;
  const [a, b] = [at(start), at(Math.max(start + 0.5, end))];
  return { x1: a.x, z1: a.z, x2: b.x, z2: b.z, half: rift.thickness / 2 };
}

// A point in the frame of a wall: along it (0 at its start, length at its end) and across it (signed).
interface Local {
  along: number;
  across: number;
  length: number;
  ux: number;
  uz: number;
}

// Tolerance on the edges (m): rounding must not make a disc held against a wall count as inside it.
const EDGE = 1e-3;

function local(pos: Position, wall: WallLine): Local {
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const length = Math.hypot(dx, dz) || 1;
  const ux = dx / length;
  const uz = dz / length;
  const px = pos.x - wall.x1;
  const pz = pos.z - wall.z1;
  return { along: px * ux + pz * uz, across: px * -uz + pz * ux, length, ux, uz };
}

function toWorld(wall: WallLine, frame: Local, along: number, across: number): Position {
  return { x: wall.x1 + frame.ux * along - frame.uz * across, z: wall.z1 + frame.uz * along + frame.ux * across };
}

// A disc of this radius at this point overlaps the wall (a box with flat ends).
export function touchesWall(pos: Position, wall: WallLine, radius: number): boolean {
  const p = local(pos, wall);
  return p.along > -radius && p.along < p.length + radius && Math.abs(p.across) < wall.half + radius;
}

// A step from "from" to "to" of a disc of this radius: stopped against the walls on the side it comes from, sliding
// along them (only the part of the step that goes into a wall is taken away).
export function holdBehindWalls(from: Position, to: Position, walls: Iterable<WallLine>, radius: number): Position {
  let next = to;
  for (const wall of walls) {
    const a = local(from, wall);
    const b = local(next, wall);
    const reach = wall.half + radius;
    const side = a.across >= 0 ? 1 : -1;
    if (b.along <= -radius || b.along >= b.length + radius) continue;
    // How far it stood off the wall's sides and off its ends (below 0: within them). The widest gap says which face it
    // comes from: held exactly against an end, rounding must not make it a disc that stands beside the wall (it was
    // then thrown to the side, back to the end the next step, and trembled there).
    const besides = Math.abs(a.across) - reach;
    const beyond = Math.max(-radius - a.along, a.along - a.length - radius);
    if (besides < -EDGE && beyond < -EDGE) {
      // Already in it (it rose under the disc): let out on the side it stood, never through.
      if (Math.abs(b.across) < reach) next = pushOut(next, wall, radius, side);
    } else if (besides >= beyond) {
      // Came from beside it: kept on that side (also when the step would jump over the middle line in one go).
      if (b.across * side < reach) next = toWorld(wall, b, b.along, side * reach);
    } else if (Math.abs(b.across) < reach) {
      // Came from beyond one of its ends: kept off that end.
      next = toWorld(wall, b, a.along <= a.length / 2 ? -radius : b.length + radius, b.across);
    }
  }
  return next;
}

// Out of every wall, by the nearest way out (a leap, a throw or a teleport that ends inside one; a wall raised on
// someone).
export function pushOutOfWalls(pos: Position, walls: Iterable<WallLine>, radius: number): Position {
  let next = pos;
  for (const wall of walls) if (touchesWall(next, wall, radius)) next = pushOut(next, wall, radius);
  return next;
}

// A disc of this radius going straight from "from" to "to" would run into the wall.
export function wallBlocks(from: Position, to: Position, wall: WallLine, radius: number): boolean {
  const a = local(from, wall);
  const b = local(to, wall);
  // The part of the way within the ends, then within the sides (against an edge: not in the way).
  let enter = 0;
  let leave = 1;
  for (const [p, q, low, high] of [
    [a.along, b.along, -radius + EDGE, a.length + radius - EDGE],
    [a.across, b.across, -wall.half - radius + EDGE, wall.half + radius - EDGE],
  ]) {
    if (Math.abs(q - p) < 1e-9) {
      if (p <= low || p >= high) return false;
      continue;
    }
    const [t1, t2] = [(low - p) / (q - p), (high - p) / (q - p)];
    enter = Math.max(enter, Math.min(t1, t2));
    leave = Math.min(leave, Math.max(t1, t2));
  }
  return enter < leave;
}

// side: the side to leave by when it goes out sideways (else the one it is nearest).
function pushOut(pos: Position, wall: WallLine, radius: number, side?: number): Position {
  const p = local(pos, wall);
  const reach = wall.half + radius;
  const out = side ?? (p.across >= 0 ? 1 : -1);
  const sideways = reach - p.across * out;
  const back = p.along + radius;
  const ahead = p.length + radius - p.along;
  if (sideways <= back && sideways <= ahead) return toWorld(wall, p, p.along, out * reach);
  return toWorld(wall, p, back < ahead ? -radius : p.length + radius, p.across);
}
