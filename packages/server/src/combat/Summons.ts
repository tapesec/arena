// Units summoned by a player (2026-12-20): the Arcanist's fire elementals. They are units of the combat (on the
// summoner's team, one hit point: any hit kills one), moved and made to attack here rather than by a player's input:
// they fly to their target, hover around it a few meters away and throw their bolt (elementalBolt) at it. They leave
// when their time is up, when their summoner dies or leaves, and at the end of a round.
import {
  MOVE_SPEED,
  PLAYER_RADIUS,
  SUMMONS,
  distance,
  facingTowards,
  getAbility,
  hasLineOfSight,
  holdBehindWalls,
  stepMovement,
  type AbilityEffect,
  type ClassDef,
  type Position,
  type SummonId,
} from "@arena/shared";
import type { CombatSystem } from "../CombatSystem";
import { PlayerRuntime, initVitals } from "../PlayerRuntime";
import { PlayerState } from "../state";

// Where the room keeps what the clients see.
export interface SummonHost {
  addState(id: string, state: PlayerState): void;
  removeState(id: string): void;
}

interface Summoned {
  runtime: PlayerRuntime;
  kind: SummonId;
  until: number;
  targetId: string | null;
  // Its place in the ring around the target (radians), so that they do not crowd on one spot.
  slot: number;
  // A dead one stays this long (game time) before it leaves, for its death to be seen.
  goneAt: number | null;
}

// They keep this far from their target (m), well within the reach of their bolt (5 m).
const HOVER = 3;
// They come out around the caster, this far from it.
const SPAWN_RING = 1.2;
// Without a target left, they look for the nearest enemy within this distance of their summoner.
const SEEK = 20;
// A dead one is taken away after this long (s).
const CORPSE = 0.6;
// The ring turns slowly (radians per second): they do not stand still.
const ORBIT = 0.6;

export class Summons {
  private units = new Map<string, Summoned>();
  private seq = 0;

  constructor(
    private combat: CombatSystem,
    private host: SummonHost,
  ) {}

  spawn(caster: PlayerRuntime, target: PlayerRuntime, effect: Extract<AbilityEffect, { type: "summon" }>) {
    const def = SUMMONS[effect.unit];
    for (let i = 0; i < effect.count; i++) {
      const id = `${caster.id}~${effect.unit}${++this.seq}`;
      const state = new PlayerState();
      state.name = def.name;
      state.classId = def.id;
      state.team = caster.state.team;
      state.colorIndex = caster.state.colorIndex;
      state.isBot = true;
      state.owner = caster.id;
      // Out of the caster's sides and back, in a fan.
      const angle = caster.state.facing + Math.PI + ((i - (effect.count - 1) / 2) * Math.PI) / (effect.count + 1) * 1.6;
      state.x = caster.state.x + Math.sin(angle) * SPAWN_RING;
      state.z = caster.state.z + Math.cos(angle) * SPAWN_RING;
      state.facing = facingTowards(state, target.state);
      // A unit is not a playable class: its values have the shape of one for the combat system.
      const classDef = def as unknown as ClassDef;
      initVitals(state, classDef);
      this.host.addState(id, state);
      const runtime = new PlayerRuntime(id, state, classDef);
      runtime.owner = caster.id;
      this.combat.add(runtime);
      this.units.set(id, { runtime, kind: def.id, until: this.combat.now + effect.duration, targetId: target.id, slot: (i / effect.count) * Math.PI * 2, goneAt: null });
    }
  }

  // Before the combat's tick: they move, choose their target and throw.
  update(dt: number) {
    const now = this.combat.now;
    for (const [id, unit] of this.units) {
      const { runtime } = unit;
      const owner = this.combat.players.get(runtime.owner ?? "");
      if (!runtime.alive) {
        unit.goneAt ??= now + CORPSE;
        if (now >= unit.goneAt) this.dismiss(id);
        continue;
      }
      if (now >= unit.until || !owner?.alive) {
        this.dismiss(id);
        continue;
      }
      const target = this.pickTarget(unit, owner);
      unit.slot += ORBIT * dt;
      this.move(unit, target ? this.hoverPoint(unit, target.state) : this.besidePoint(unit, owner.state), dt);
      if (!target) continue;
      this.combat.setTarget(id, target.id);
      runtime.state.facing = facingTowards(runtime.state, target.state);
      const bolt = SUMMONS[unit.kind].attack;
      if (distance(runtime.state, target.state) <= (getAbility(bolt)?.range ?? 0) && hasLineOfSight(runtime.state, target.state)) {
        if (now >= runtime.globalReadyAt && this.combat.canUse(id, bolt)) this.combat.useAbility(id, bolt);
      }
    }
  }

  // Everyone leaves (end of a round, of the match).
  clear() {
    for (const id of [...this.units.keys()]) this.dismiss(id);
  }

  has(id: string): boolean {
    return this.units.has(id);
  }

  private dismiss(id: string) {
    this.units.delete(id);
    this.combat.remove(id);
    this.host.removeState(id);
  }

  // Its target while it lives; then its summoner's target if that is an enemy, else the nearest enemy around its
  // summoner.
  private pickTarget(unit: Summoned, owner: PlayerRuntime): PlayerRuntime | null {
    const alive = (id: string | null) => {
      const p = id ? this.combat.players.get(id) : undefined;
      return p?.alive && p.state.team !== unit.runtime.state.team ? p : null;
    };
    let target = alive(unit.targetId) ?? alive(owner.targetId);
    if (!target) {
      let best = SEEK;
      for (const p of this.combat.players.values()) {
        if (!p.alive || p.owner || p.state.team === unit.runtime.state.team) continue;
        const d = distance(p.state, owner.state);
        if (d < best) {
          best = d;
          target = p;
        }
      }
    }
    unit.targetId = target?.id ?? null;
    return target;
  }

  private hoverPoint(unit: Summoned, at: Position): Position {
    return { x: at.x + Math.sin(unit.slot) * HOVER, z: at.z + Math.cos(unit.slot) * HOVER };
  }

  private besidePoint(unit: Summoned, at: Position): Position {
    return { x: at.x + Math.sin(unit.slot) * SPAWN_RING * 1.5, z: at.z + Math.cos(unit.slot) * SPAWN_RING * 1.5 };
  }

  private move(unit: Summoned, to: Position, dt: number) {
    const state = unit.runtime.state;
    if (unit.runtime.incapacitated || unit.runtime.has("root")) return;
    const dx = to.x - state.x;
    const dz = to.z - state.z;
    const gap = Math.hypot(dx, dz);
    if (gap < 0.1) return;
    const speed = Math.min(SUMMONS[unit.kind].speed, gap / (MOVE_SPEED * dt));
    let next = stepMovement(state, { x: dx, z: dz }, dt, speed);
    if (this.combat.walls.length) next = holdBehindWalls(state, next, this.combat.walls, PLAYER_RADIUS);
    state.x = next.x;
    state.z = next.z;
  }
}
