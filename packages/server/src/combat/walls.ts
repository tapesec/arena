import type { IceWall } from "../CombatSystem";
import { IceWallState, type ArenaState } from "../state";

// The ice walls standing and the rifts open, copied into the room state (the clients draw them, and hold one's own character behind
// them): added when raised, removed when gone.
export function syncWalls(state: ArenaState, walls: readonly IceWall[], team: (casterId: string) => number = () => 0) {
  const keep = new Set(walls.map((w) => String(w.id)));
  for (const key of [...state.iceWalls.keys()]) if (!keep.has(key)) state.iceWalls.delete(key);
  for (const wall of walls) {
    const key = String(wall.id);
    if (state.iceWalls.has(key)) continue;
    const view = new IceWallState();
    view.x1 = wall.line.x1;
    view.z1 = wall.line.z1;
    view.x2 = wall.line.x2;
    view.z2 = wall.line.z2;
    view.half = wall.line.half;
    view.kind = wall.kind;
    view.duration = wall.until - wall.raisedAt;
    view.team = team(wall.casterId);
    state.iceWalls.set(key, view);
  }
}
