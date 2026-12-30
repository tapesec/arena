// The Nightrunner's Smoke Bomb (2026-12-30): nobody aims at an enemy through the cloud, from either team, inside it
// included. What touches at arm's length still does, and whatever targets an ally. The server decides with it; the
// clients grey out what it would refuse.
import { MELEE_RANGE, distance } from "./combat";
import type { Position } from "./movement";
import { distanceToStretch } from "./umbrellas";

export interface SmokeCloud extends Position {
  radius: number;
}

export function smokeBetween(from: Position, to: Position, clouds: Iterable<SmokeCloud>): boolean {
  if (distance(from, to) <= MELEE_RANGE) return false;
  for (const cloud of clouds) if (distanceToStretch(cloud, from, to) < cloud.radius) return true;
  return false;
}
