import { ARENA, MELEE_RANGE, PLAYER_RADIUS, STICK_DISTANCE, distance, isInMeleeRange, touchesWall, type MapGeometry, type Position, type WallLine } from "@arena/shared";
import { Pathfinder } from "../bots/Pathfinder";
import type { PlayerRuntime } from "../PlayerRuntime";
import type { Sight } from "./targeting";

// The way an enemy under the idol's spell takes to it (decided on 2026-12-30): round a rift, an ice wall or a pillar
// when there is a way, instead of pushing against it. A player's character as well as a bot's.

// Seconds between two searches, and how near a waypoint counts as reached (nearer at the corner of a wall).
const REPATH = 0.5;
// The same when there was no way (such a search goes over the whole map); a wall that comes or goes starts it anew.
const REPATH_NONE = 1.5;
const REACHED = 0.6;
const REACHED_CORNER = 0.15;
// Places looked at around the idol, from where it can be struck.
const PLACES = 8;

interface Way {
  idol: string;
  walls: readonly WallLine[];
  points: Position[];
  until: number;
}

export class IdolPaths {
  private ways = new Map<string, Way>();
  private finder: Pathfinder | null = null;
  private map: MapGeometry | null = null;

  // Where to walk now, or null: straight to the idol (nothing in the way, or no way round).
  next(player: PlayerRuntime, idol: PlayerRuntime, walls: readonly WallLine[], now: number, sees: Sight): Position | null {
    if (this.map !== ARENA) {
      this.map = ARENA;
      this.finder = new Pathfinder();
      this.ways.clear();
    }
    const from = player.state;
    let way = this.ways.get(player.id);
    if (!way || way.idol !== idol.id || way.walls !== walls || now >= way.until) {
      const points = this.search(from, idol.state, walls, sees);
      way = { idol: idol.id, walls, points: points ?? [], until: now + (points ? REPATH : REPATH_NONE) };
      this.ways.set(player.id, way);
    }
    const { points } = way;
    while (points.length > 1 && distance(from, points[0]) < (this.finder!.pastWalls(from, points[1], walls) ? REACHED : REACHED_CORNER)) points.shift();
    return points[0] ?? null;
  }

  forget(id: string) {
    this.ways.delete(id);
  }

  // The shortest way to a place from where the idol is within a weapon's reach; empty: straight on; null: no way.
  private search(from: Position, idol: Position, walls: readonly WallLine[], sees: Sight): Position[] | null {
    const finder = this.finder!;
    const direct = finder.findPath(from, idol, walls);
    if (direct?.length === 1) return [];
    let best: Position[] | null = null;
    let shortest = Infinity;
    const towards = Math.atan2(from.x - idol.x, from.z - idol.z);
    for (let i = 0; i < PLACES; i++) {
      const angle = towards + (i * 2 * Math.PI) / PLACES;
      const place = { x: idol.x + Math.sin(angle) * STICK_DISTANCE, z: idol.z + Math.cos(angle) * STICK_DISTANCE };
      if (!finder.walkable(place) || walls.some((wall) => touchesWall(place, wall, PLAYER_RADIUS)) || !sees(place, idol)) continue;
      // (No way there is shorter than the best one.)
      if (distance(from, place) >= shortest) continue;
      const path = finder.findPath(from, place, walls);
      const end = path?.at(-1);
      if (!path || !end || !isInMeleeRange(end, idol) || distance(end, place) > MELEE_RANGE - STICK_DISTANCE) continue;
      let length = 0;
      path.forEach((point, k) => (length += distance(k ? path[k - 1] : from, point)));
      if (length >= shortest) continue;
      shortest = length;
      best = path;
    }
    return best;
  }
}
