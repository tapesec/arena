import { arenaPicture } from "../pictures";
import type { GameMap } from "@arena/shared";

// Light of the fixed decor on the sand of the 3v3 arena, worked out once by scripts/bake-arena-light.py (2026-12-25):
// red, the sun (0: hidden by the walls, with soft edges); green, the sky (darker at the foot of the walls); blue, the sun through the gates when they
// are shut.
export const ARENA_LIGHT_URL = arenaPicture("arenaLight");

// How far the shadow of a gate moves away from it (m) for each metre it rises: the sun is 0.5 rad high (HOUR_SUNSET).
export const GATE_SHADOW_SLIDE = 1 / Math.tan(0.5);

// The part of a map this light depends on: written next to the picture (arenaLight.json) when it is made, and compared
// by arenaLight.test.ts, which fails when a decor moved since.
export function arenaLightKey(map: GameMap): string {
  const objects = map.objects.filter((o) => !o.slide && !o.pit).map((o) => [o.asset, o.x, o.y, o.z, o.ry, o.scale].join());
  let hash = 0;
  for (const c of [JSON.stringify(map.skyPlatform), ...objects.sort()].join("|")) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) | 0;
  return `${objects.length}:${(hash >>> 0).toString(16)}`;
}
