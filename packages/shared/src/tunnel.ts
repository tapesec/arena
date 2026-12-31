import { hasClearPath, isInsideObstacle } from "./arena";
import { ARENA, START_ZONES } from "./arenaMap";
import { PLAYER_RADIUS } from "./constants";
import type { Position } from "./movement";

// The Builder's Tunnel (2026-12-31): it goes under everything, so where he comes out has to be somewhere one can walk to
// from the pens (neither on a wall, nor behind the arena, nor in a closed nook).

const key = (x: number, z: number) => x * 4096 + z;

// The whole metres one can walk to, worked out once per map (10 to 15 ms).
const grounds = new WeakMap<object, Set<number>>();
function playground(): Set<number> {
  const known = grounds.get(ARENA);
  if (known) return known;
  const seen = new Set<number>();
  const next: [number, number][] = [];
  for (const { x, z } of START_ZONES) {
    seen.add(key(Math.round(x), Math.round(z)));
    next.push([Math.round(x), Math.round(z)]);
  }
  for (let cell = next.pop(); cell; cell = next.pop()) {
    const [x, z] = cell;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [nx, nz] = [x + dx, z + dz];
      if (seen.has(key(nx, nz)) || !ARENA.inside({ x: nx, z: nz }, PLAYER_RADIUS) || !hasClearPath({ x, z }, { x: nx, z: nz }, PLAYER_RADIUS)) continue;
      seen.add(key(nx, nz));
      next.push([nx, nz]);
    }
  }
  grounds.set(ARENA, seen);
  return seen;
}

function standable(at: Position): boolean {
  if (!ARENA.inside(at, PLAYER_RADIUS) || isInsideObstacle(at, PLAYER_RADIUS)) return false;
  const [x, z] = [Math.floor(at.x), Math.floor(at.z)];
  return [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]].some(([cx, cz]) => playground().has(key(cx, cz)) && hasClearPath(at, { x: cx, z: cz }, PLAYER_RADIUS));
}

// Where he comes out when he aims there: the nearest place to it he can stand at, back along the way; null: none past
// "least" meters. confine: where he is held (the pens, before the gates open): a place it would move him from is no way
// out, as it could push him into the walls of the gate. The server and the preview of who aims use the same calculation.
export function tunnelExit(from: Position, aimed: Position, least: number, confine: ((at: Position) => Position) | null = null): Position | null {
  const far = Math.hypot(aimed.x - from.x, aimed.z - from.z);
  if (far < 1e-6) return null;
  const [ux, uz] = [(aimed.x - from.x) / far, (aimed.z - from.z) / far];
  for (let d = far; d >= least - 1e-6; d -= 0.25) {
    const at = { x: from.x + ux * d, z: from.z + uz * d };
    if (!standable(at)) continue;
    const held = confine?.(at) ?? at;
    if (Math.hypot(held.x - at.x, held.z - at.z) < 1e-3) return at;
  }
  return null;
}
