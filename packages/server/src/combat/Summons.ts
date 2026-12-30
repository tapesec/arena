// Units summoned by a player (2026-12-20): the Arcanist's fire elementals. They are units of the combat (on the
// summoner's team, one hit point: any hit kills one), moved and made to attack here rather than by a player's input:
// they fly to their target, hover around it a few meters away and throw their bolt (elementalBolt) at it. They leave
// when their time is up, when their target or their summoner dies or leaves, and at the end of a round.
// Also the Guardian's idol (2026-12-29), planted in the ground: see plant; the image an Arcanist leaves: see mirror; and
// the mirrors of the Mirage: see placeMirror. And the Necromancer's golem (2026-12-30), which walks and fights: see raiseGolem.
import {
  MELEE_RANGE,
  MOVE_SPEED,
  PLAYER_RADIUS,
  SUMMONS,
  distance,
  facingTowards,
  getAbility,
  holdBehindWalls,
  ARENA,
  GOLEM,
  stepMovement,
  type AbilityEffect,
  type ClassDef,
  type Position,
  type SummonId,
} from "@arena/shared";
import type { CombatSystem } from "../CombatSystem";
import { PlayerRuntime, initVitals, isGolem } from "../PlayerRuntime";
import { PlayerState } from "../state";
import { IdolPaths } from "./idolPaths";
import { areEnemies, untouchable } from "./targeting";

// Where the room keeps what the clients see.
export interface SummonHost {
  addState(id: string, state: PlayerState): void;
  removeState(id: string): void;
}

interface Summoned {
  runtime: PlayerRuntime;
  kind: SummonId;
  until: number;
  targetId: string;
  // Its place in the ring around the target (radians), so that they do not crowd on one spot.
  slot: number;
  // A dead one stays this long (game time) before it leaves, for its death to be seen.
  goneAt: number | null;
}

// They keep this far from their target (m), well within the reach of their bolt (5 m).
const HOVER = 3;
// They come out around the caster, this far from it.
const SPAWN_RING = 1.2;
// The idol stands this far ahead of its Guardian (m).
const IDOL_AHEAD = 1.8;

// Where it would be planted from there.
export function idolSpot(at: Position & { facing: number }): Position {
  return ARENA.move(at, { x: at.x + Math.sin(at.facing) * IDOL_AHEAD, z: at.z + Math.cos(at.facing) * IDOL_AHEAD }, PLAYER_RADIUS);
}
// A dead one is taken away after this long (s).
const CORPSE = 0.6;
// The ring turns slowly (radians per second): they do not stand still.
const ORBIT = 0.6;

export class Summons {
  private units = new Map<string, Summoned>();
  private seq = 0;
  // The way of the golems to their target, round what stands between them.
  private paths = new IdolPaths();

  constructor(
    private combat: CombatSystem,
    private host: SummonHost,
  ) {}

  spawn(caster: PlayerRuntime, target: PlayerRuntime, effect: Extract<AbilityEffect, { type: "summon" }>) {
    for (let i = 0; i < effect.count; i++) {
      // Out of the caster's sides and back, in a fan.
      const angle = caster.state.facing + Math.PI + ((i - (effect.count - 1) / 2) * Math.PI) / (effect.count + 1) * 1.6;
      const at = { x: caster.state.x + Math.sin(angle) * SPAWN_RING, z: caster.state.z + Math.cos(angle) * SPAWN_RING };
      const { id, runtime } = this.bring(caster, effect.unit, at, facingTowards(at, target.state));
      this.units.set(id, { runtime, kind: effect.unit, until: this.combat.now + effect.duration, targetId: target.id, slot: (i / effect.count) * Math.PI * 2, goneAt: null });
    }
  }

  // The Guardian's idol, a step ahead of it: the enemies around who see it are held by it (see CombatSystem.entrance).
  plant(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "idol" }>, abilityId: string) {
    const { state: at } = caster;
    let spot = idolSpot(at);
    if (this.combat.confine) spot = this.combat.confine(caster, spot);
    const { id, runtime } = this.bring(caster, "idol", spot, at.facing);
    const caught = [...this.combat.players.values()].filter(
      (p) => p.alive && !p.owner && p.state.team !== at.team && distance(p.state, spot) <= effect.radius && this.combat.sees(p.state, spot) && this.combat.entrance(runtime, p, effect.duration, abilityId),
    );
    runtime.state.hp = runtime.state.maxHp = effect.hits * Math.max(1, caught.length);
    // Its whole time unless it is broken, whoever it caught (decided on 2026-12-30: gone after 1.5 s for want of anyone
    // to hold, it seemed not to work).
    this.units.set(id, { runtime, kind: "idol", until: this.combat.now + effect.duration, targetId: "", slot: 0, goneAt: null });
  }

  // The Arcanist's image, where it stands and as it stands.
  mirror(caster: PlayerRuntime, effect: Extract<AbilityEffect, { type: "mirror" }>) {
    const { id, runtime } = this.bring(caster, "mirrorImage", caster.state, caster.state.facing);
    this.units.set(id, { runtime, kind: "mirrorImage", until: this.combat.now + effect.duration, targetId: "", slot: 0, goneAt: null });
  }

  // A mirror of the Mirage, facing as she does. One too many: the oldest breaks.
  placeMirror(caster: PlayerRuntime, at: Position, effect: Extract<AbilityEffect, { type: "placeMirror" }>) {
    const standing = [...this.units].filter(([, unit]) => unit.kind === "mirror" && unit.runtime.owner === caster.id && unit.runtime.alive && !this.combat.lures(unit.runtime));
    for (const [id] of standing.slice(0, Math.max(0, standing.length - effect.count + 1))) this.combat.fell(id);
    const { id, runtime } = this.bring(caster, "mirror", at, caster.state.facing);
    this.units.set(id, { runtime, kind: "mirror", until: this.combat.now + effect.duration, targetId: "", slot: 0, goneAt: null });
  }

  // The golem comes out a step ahead of her, on its way to its target; it stays until it dies, or she does.
  raiseGolem(caster: PlayerRuntime, target: PlayerRuntime) {
    const from = caster.state;
    const facing = facingTowards(from, target.state);
    const ahead = ARENA.move(from, { x: from.x + Math.sin(facing) * SPAWN_RING, z: from.z + Math.cos(facing) * SPAWN_RING }, PLAYER_RADIUS);
    const at = holdBehindWalls(from, ahead, this.combat.wallsFor(caster), PLAYER_RADIUS);
    const { id, runtime } = this.bring(caster, "golem", at, facing);
    runtime.targetId = target.id;
    this.units.set(id, { runtime, kind: "golem", until: Infinity, targetId: target.id, slot: 0, goneAt: null });
  }

  // Its target dead, it takes that of its Necromancer, else the enemy nearest to it.
  private golemTarget(golem: PlayerRuntime, owner: PlayerRuntime): PlayerRuntime | undefined {
    const hostile = (p: PlayerRuntime | undefined) => !!p?.alive && areEnemies(golem, p);
    const current = this.combat.players.get(golem.targetId ?? "");
    if (hostile(current)) return current;
    const hers = this.combat.players.get(owner.targetId ?? "");
    if (hostile(hers)) return hers;
    return [...this.combat.players.values()].filter((p) => hostile(p) && !p.owner).sort((a, b) => distance(a.state, golem.state) - distance(b.state, golem.state))[0];
  }

  private driveGolem(id: string, golem: PlayerRuntime, owner: PlayerRuntime, dt: number) {
    const target = this.golemTarget(golem, owner);
    this.combat.setTarget(id, target?.id ?? null);
    if (!target || golem.incapacitated || golem.forced) return;
    const { state } = golem;
    const sees = this.combat.sees(state, target.state);
    if (distance(state, target.state) > GOLEM.stop || !sees) this.walkGolem(golem, target, dt);
    if (untouchable(golem, target) || distance(state, target.state) > MELEE_RANGE || !sees) return;
    state.facing = facingTowards(state, target.state);
    const { attack } = SUMMONS.golem;
    if (this.combat.canUse(id, attack)) this.combat.useAbility(id, attack);
  }

  private walkGolem(golem: PlayerRuntime, target: PlayerRuntime, dt: number) {
    const { state } = golem;
    if (golem.has("root") || golem.has("halted")) return;
    const walls = this.combat.wallsFor(golem);
    const way = this.paths.next(golem, target, walls, this.combat.now, (a, b) => this.combat.sees(a, b)) ?? target.state;
    const [dx, dz] = [way.x - state.x, way.z - state.z];
    const gap = Math.hypot(dx, dz);
    if (gap < 1e-3) return;
    const speed = SUMMONS.golem.speed * (1 - (golem.getEffect("snare")?.value ?? 0));
    const step = stepMovement(state, { x: dx, z: dz }, dt, Math.min(speed, gap / (MOVE_SPEED * dt)));
    const held = walls.length ? holdBehindWalls(state, step, walls, PLAYER_RADIUS) : step;
    let next = held === step ? step : ARENA.move(state, held, PLAYER_RADIUS);
    if (this.combat.confine) next = this.combat.confine(golem, next);
    if (distance(state, next) > 1e-4) state.facing = Math.atan2(dx, dz);
    state.x = next.x;
    state.z = next.z;
  }

  // A unit of this kind comes in, on the caster's team.
  private bring(caster: PlayerRuntime, unit: SummonId, at: Position, facing: number) {
    const def = SUMMONS[unit];
    const id = `${caster.id}~${unit}${++this.seq}`;
    const state = new PlayerState();
    state.name = def.name;
    state.classId = def.id;
    state.team = caster.state.team;
    state.colorIndex = caster.state.colorIndex;
    state.isBot = true;
    state.owner = caster.id;
    state.x = at.x;
    state.z = at.z;
    state.facing = facing;
    // A unit is not a playable class: its values have the shape of one for the combat system.
    const classDef = def as unknown as ClassDef;
    initVitals(state, classDef);
    this.host.addState(id, state);
    const runtime = new PlayerRuntime(id, state, classDef);
    runtime.owner = caster.id;
    this.combat.add(runtime);
    return { id, runtime };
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
      if (unit.kind === "idol" || unit.kind === "mirrorImage" || unit.kind === "mirror") {
        // It falls apart when its time is up, or when its summoner dies.
        if ((now >= unit.until && !this.combat.lures(runtime)) || !owner?.alive) this.combat.fell(id);
        continue;
      }
      if (isGolem(runtime)) {
        if (owner?.alive) this.driveGolem(id, runtime, owner, dt);
        else this.combat.fell(id);
        continue;
      }
      const target = this.combat.players.get(unit.targetId);
      if (now >= unit.until || !owner?.alive || !target?.alive) {
        this.dismiss(id);
        continue;
      }
      unit.slot += ORBIT * dt;
      this.move(unit, this.hoverPoint(unit, target.state), dt);
      this.combat.setTarget(id, target.id);
      runtime.state.facing = facingTowards(runtime.state, target.state);
      const bolt = SUMMONS[unit.kind].attack;
      if (distance(runtime.state, target.state) <= (getAbility(bolt)?.range ?? 0) && this.combat.sees(runtime.state, target.state)) {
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
    this.paths.forget(id);
    this.combat.remove(id);
    this.host.removeState(id);
  }

  private hoverPoint(unit: Summoned, at: Position): Position {
    return { x: at.x + Math.sin(unit.slot) * HOVER, z: at.z + Math.cos(unit.slot) * HOVER };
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
    const walls = this.combat.standingWalls;
    if (walls.length) next = holdBehindWalls(state, next, walls, PLAYER_RADIUS);
    state.x = next.x;
    state.z = next.z;
  }
}
