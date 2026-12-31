// Who sees whom in a fight: the decor cuts the sight (see arena.ts), and so do the pillars the Builder raises, as long as
// they stand (2026-12-30). The server decides with it; the clients grey out what it would refuse.
import { hasLineOfSight } from "./arena";
import { wallBlocks, type WallLine } from "./iceWalls";
import type { Position } from "./movement";

// One of these pillars stands between them.
export function pillarBetween(from: Position, to: Position, pillars: Iterable<WallLine>): boolean {
  for (const pillar of pillars) if (wallBlocks(from, to, pillar, 0)) return true;
  return false;
}

export function canSee(from: Position, to: Position, pillars: Iterable<WallLine>): boolean {
  return hasLineOfSight(from, to) && !pillarBetween(from, to, pillars);
}
