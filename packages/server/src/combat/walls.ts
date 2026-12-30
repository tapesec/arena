import type { IceWall, Shelter, Smoke } from "../CombatSystem";
import { IceWallState, ShelterState, SmokeState, type ArenaState } from "../state";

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

// The same for the umbrellas planted.
export function syncShelters(state: ArenaState, shelters: readonly Shelter[]) {
  const keep = new Set(shelters.map((s) => String(s.id)));
  for (const key of [...state.shelters.keys()]) if (!keep.has(key)) state.shelters.delete(key);
  for (const { id, x, z, radius, team, plantedAt, until } of shelters) {
    if (state.shelters.has(String(id))) continue;
    const view = new ShelterState();
    Object.assign(view, { x, z, radius, team, duration: until - plantedAt });
    state.shelters.set(String(id), view);
  }
}

// The same for the clouds of smoke.
export function syncSmokes(state: ArenaState, smokes: readonly Smoke[]) {
  const keep = new Set(smokes.map((s) => String(s.id)));
  for (const key of [...state.smokes.keys()]) if (!keep.has(key)) state.smokes.delete(key);
  for (const { id, x, z, radius, team, raisedAt, until } of smokes) {
    if (state.smokes.has(String(id))) continue;
    const view = new SmokeState();
    Object.assign(view, { x, z, radius, team, duration: until - raisedAt });
    state.smokes.set(String(id), view);
  }
}
