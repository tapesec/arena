import type { Dynamite, IceWall, Peel, Shelter, Smoke, Tornado, Trap } from "../CombatSystem";
import { DynamiteState, IceWallState, PeelState, ShelterState, SmokeState, TornadoState, TrapState, type ArenaState } from "../state";

// The ice walls standing and the rifts open, copied into the room state (the clients draw them, and hold one's own character behind
// them): added when raised, removed when gone; a net walks on.
export function syncWalls(state: ArenaState, walls: readonly IceWall[]) {
  const keep = new Set(walls.map((w) => String(w.id)));
  for (const key of [...state.iceWalls.keys()]) if (!keep.has(key)) state.iceWalls.delete(key);
  for (const wall of walls) {
    const key = String(wall.id);
    const known = state.iceWalls.get(key);
    if (known) {
      if (wall.kind === "net") Object.assign(known, wall.line);
      continue;
    }
    const view = new IceWallState();
    view.x1 = wall.line.x1;
    view.z1 = wall.line.z1;
    view.x2 = wall.line.x2;
    view.z2 = wall.line.z2;
    view.half = wall.line.half;
    view.kind = wall.kind;
    view.duration = wall.until - wall.raisedAt;
    view.team = wall.team;
    view.owner = wall.casterId;
    view.pillar = wall.pillarId ?? 0;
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

// The same for the sticks of dynamite.
export function syncDynamites(state: ArenaState, dynamites: readonly Dynamite[]) {
  const keep = new Set(dynamites.map((d) => String(d.id)));
  for (const key of [...state.dynamites.keys()]) if (!keep.has(key)) state.dynamites.delete(key);
  for (const { id, x, z, team, casterId, laidAt, until } of dynamites) {
    const known = state.dynamites.get(String(id));
    if (known) {
      // (Pushed by a pillar.)
      if (known.x !== Math.fround(x) || known.z !== Math.fround(z)) Object.assign(known, { x, z });
      continue;
    }
    const view = new DynamiteState();
    Object.assign(view, { x, z, team, owner: casterId, duration: until - laidAt, laidAt: state.time });
    state.dynamites.set(String(id), view);
  }
}

// The same for the traps.
export function syncTraps(state: ArenaState, traps: readonly Trap[]) {
  const keep = new Set(traps.map((t) => String(t.id)));
  for (const key of [...state.traps.keys()]) if (!keep.has(key)) state.traps.delete(key);
  for (const { id, x, z, team, casterId, effect } of traps) {
    if (state.traps.has(String(id))) continue;
    const view = new TrapState();
    Object.assign(view, { x, z, team, owner: casterId, arms: effect.arms, laidAt: state.time });
    state.traps.set(String(id), view);
  }
}

// The same for the tornadoes, which move.
export function syncTornadoes(state: ArenaState, tornadoes: readonly Tornado[]) {
  const keep = new Set(tornadoes.map((t) => String(t.id)));
  for (const key of [...state.tornadoes.keys()]) if (!keep.has(key)) state.tornadoes.delete(key);
  for (const { id, x, z, team, effect } of tornadoes) {
    const known = state.tornadoes.get(String(id));
    if (known) {
      Object.assign(known, { x, z });
      continue;
    }
    const view = new TornadoState();
    Object.assign(view, { x, z, team, radius: effect.radius, duration: effect.duration });
    state.tornadoes.set(String(id), view);
  }
}

// The same for the banana peels.
export function syncPeels(state: ArenaState, peels: readonly Peel[]) {
  const keep = new Set(peels.map((p) => String(p.id)));
  for (const key of [...state.peels.keys()]) if (!keep.has(key)) state.peels.delete(key);
  for (const { id, x, z, team } of peels) {
    if (!state.peels.has(String(id))) state.peels.set(String(id), Object.assign(new PeelState(), { x, z, team }));
  }
}
