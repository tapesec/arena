// The Arcanist's Ice Wall (2026-12-20): a straight wall of ice raised in front of the caster for a few seconds. Nobody
// walks or charges through it (the server and one's own predicted character use the same calculation); leaps, throws
// and teleports go over it, and whoever ends one inside it is pushed out. It does not block the line of sight.
import { forwardOf, type Position } from "./movement";

// A wall on the ground: from (x1, z1) to (x2, z2), along its middle line, half meters thick on each side.
export interface WallLine {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  half: number;
}

// The wall raised by a caster standing at "at", facing "facing": from "from" meters ahead of its feet, length meters
// long, straight ahead.
export function iceWallLine(at: Position, facing: number, wall: { from: number; length: number; thickness: number }): WallLine {
  const f = forwardOf(facing);
  return {
    x1: at.x + f.x * wall.from,
    z1: at.z + f.z * wall.from,
    x2: at.x + f.x * (wall.from + wall.length),
    z2: at.z + f.z * (wall.from + wall.length),
    half: wall.thickness / 2,
  };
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
const EDGE = 1e-4;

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
    // (A disc held against a side stands exactly on its edge: not inside.)
    const startedInside = a.along > -radius + EDGE && a.along < a.length + radius - EDGE && Math.abs(a.across) < reach - EDGE;
    if (startedInside) {
      // Already in it (it rose under the disc): let out on the side it stood, never through.
      if (Math.abs(b.across) < reach && b.along > -radius && b.along < b.length + radius) next = pushOut(next, wall, radius, a.across >= 0 ? 1 : -1);
      continue;
    }
    // Came from beside it: kept on that side (also when the step would jump over the middle line in one go).
    const beside = a.along > -radius && a.along < a.length + radius;
    if (beside) {
      const side = a.across >= 0 ? 1 : -1;
      const crossed = b.across * side < reach;
      if (crossed && b.along > -radius && b.along < b.length + radius) next = toWorld(wall, b, b.along, side * reach);
      continue;
    }
    // Came from beyond one of its ends: kept off that end.
    if (Math.abs(b.across) < reach && b.along > -radius && b.along < b.length + radius) {
      next = toWorld(wall, b, a.along <= 0 ? -radius : b.length + radius, b.across);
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

// A walker going straight from "from" to "to" would run into a wall: the point to head for first, past the wall's
// nearer end and on the walker's side, to go round it (null when no wall is in the way). For the bots, whose paths
// do not know the walls.
export function wallDetour(from: Position, to: Position, walls: Iterable<WallLine>, radius: number): Position | null {
  for (const wall of walls) {
    const a = local(from, wall);
    const b = local(to, wall);
    const reach = wall.half + radius;
    // On the same side (or already past an end on both points' line): not in the way.
    if ((a.across >= reach && b.across >= reach) || (a.across <= -reach && b.across <= -reach)) continue;
    const t = Math.abs(a.across - b.across) < 1e-6 ? 0 : a.across / (a.across - b.across);
    const crossing = a.along + (b.along - a.along) * Math.min(1, Math.max(0, t));
    if (crossing <= -radius || crossing >= a.length + radius) continue;
    const side = a.across >= 0 ? 1 : -1;
    const margin = radius + 0.7;
    const along = crossing < a.length / 2 ? -margin : a.length + margin;
    return toWorld(wall, a, along, side * (reach + 0.3));
  }
  return null;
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
