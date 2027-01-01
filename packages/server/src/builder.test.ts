import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CLASSES, NO_INPUT, PLAYER_RADIUS, SKIRMISH_MAP, isInsideObstacle, keepOutOfPen, startZoneOf, tunnelExit, distance, touchesWall, type Position, getAbility, isSkirmishClass, skirmishClass, testArenaMap, useArena, type AbilityUsedEvent, type ClassId, type CombatEvent, type CooldownEvent, type GroundAim } from "@arena/shared";
import { CombatSystem, type Dynamite } from "./CombatSystem";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { Pathfinder } from "./bots/Pathfinder";
import { PILLAR_BARRIER, createSkirmishBrain, wallAgainstCharge } from "./bots/skirmishBots";
import { Summons } from "./combat/Summons";
import { addEffect } from "./combat/effectStore";
import { syncWalls } from "./combat/walls";
import { ArenaState, PlayerState } from "./state";

// The Builder of Dawn (2026-12-30, gdd-3v3.md): his pillars, his pickaxe, his dynamite.
const DT = 1 / 20;
useArena(testArenaMap());
// Away from the middle of the arena.
const X = 0;
const Z = 20;
const LIFE = 10_000;

class World {
  events: CombatEvent[] = [];
  used: AbilityUsedEvent[] = [];
  errors: string[] = [];
  cooldowns: CooldownEvent[] = [];
  dynamites: readonly Dynamite[] = [];
  combat: CombatSystem = new CombatSystem(
    {
      broadcast: (type, message) => {
        if (type === "combat") this.events.push(message as CombatEvent);
        if (type === "ability") this.used.push(message as AbilityUsedEvent);
      },
      sendTo: (_id, type, message) => {
        if (type === "error") this.errors.push((message as { code: string }).code);
        if (type === "cooldown") this.cooldowns.push(message as CooldownEvent);
      },
      dynamites: (dynamites) => (this.dynamites = dynamites),
      golem: (caster, target) => this.summons.raiseGolem(caster, target),
    },
    // (No block, dodge nor critical hit.)
    () => 0.99,
  );
  summons = new Summons(this.combat, { addState: () => {}, removeState: () => {} });
  constructor() {
    this.combat.globalCooldown = 0;
  }
  spawn(id: string, classId: ClassId, team: number, x: number, z: number, facing = 0, abilities?: string[]) {
    const base = classId === "batisseur" || classId === "lame" ? skirmishClass(classId, team) : { ...CLASSES[classId], passives: [], abilities: ["firebolt", "guard", "charge"] };
    const classDef = { ...base, abilities: abilities ?? base.abilities };
    const state = new PlayerState();
    Object.assign(state, { team, classId, x: X + x, z: Z + z, facing });
    initVitals(state, classDef);
    state.maxHp = state.hp = LIFE;
    const player = new PlayerRuntime(id, state, classDef);
    this.combat.add(player);
    return player;
  }
  run(seconds: number) {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      this.summons.update(DT);
      this.combat.tick(DT);
    }
  }
  use(caster: PlayerRuntime, abilityId: string, target?: PlayerRuntime, aim: GroundAim | null = null) {
    this.errors = [];
    caster.swingTimer = 1e9;
    if (target) this.combat.setTarget(caster.id, target.id);
    this.combat.useAbility(caster.id, abilityId, false, aim);
  }
  told(abilityId: string) {
    return this.cooldowns.filter((c) => c.abilityId === abilityId);
  }
}

let world: World;
const lost = (player: PlayerRuntime) => LIFE - player.state.hp;
const place = (player: PlayerRuntime, x: number, z: number) => Object.assign(player.state, { x: X + x, z: Z + z });
const spot = (x: number, z: number, angle = 0): GroundAim => ({ angle, at: { x: X + x, z: Z + z } });
const kinds = () => world.combat.walls.length;

describe("the Builder", () => {
  let builder: PlayerRuntime;
  let foe: PlayerRuntime;
  // (Falls towards +z.)
  const pillar = (x: number, z: number, fall = 0) => {
    builder.cooldowns.delete("pillar");
    world.use(builder, "pillar", undefined, { ...spot(x, z), fall });
  };
  beforeEach(() => {
    world = new World();
    builder = world.spawn("b", "batisseur", 0, 0, 0);
    foe = world.spawn("f", "arcaniste", 1, 0, 10, Math.PI);
  });

  it("belongs to Dawn alone, and nobody can pick him yet", () => {
    const def = skirmishClass("batisseur", 0);
    assert.deepEqual([def.maxHp, def.abilities], [1350, ["pillar", "tunnel", "thrownPickaxe", "dynamite"]]);
    assert.ok(!isSkirmishClass("batisseur", 0) && !isSkirmishClass("batisseur", 1));
  });

  it("raises a pillar that cuts the sight and the way of everyone until it lies, 3 s later", () => {
    pillar(0, 5);
    assert.ok(!world.combat.sees(builder.state, foe.state));
    world.use(foe, "firebolt", builder);
    assert.deepEqual(world.errors, ["noLineOfSight"]);
    world.combat.setInput("b", { ...NO_INPUT, up: true });
    world.run(2.9);
    assert.ok(builder.state.z < Z + 4, `held at ${builder.state.z - Z}`);
    assert.ok(!world.combat.sees(builder.state, foe.state));
    world.run(0.2);
    assert.ok(world.combat.sees(builder.state, foe.state));
  });

  it("lets out whoever stands against the decor where it rises, somewhere they can walk away from", () => {
    // (Places of the real arena where the nearest way out led into the decor or a nook.)
    const cases: [Position, Position, Position][] = [
      [{ x: -17.338, z: 5.0255 }, { x: -10.4695, z: -1.4117 }, { x: 0.6415, z: 0.7676 }],
      [{ x: -3.9187, z: -27.233 }, { x: -0.6795, z: -19.8337 }, { x: 0.3195, z: 0.7453 }],
      [{ x: 3.3103, z: 27.3487 }, { x: 4.0453, z: 23.2846 }, { x: -0.3118, z: -0.5785 }],
    ];
    useArena(SKIRMISH_MAP);
    try {
      for (const [at, from, off] of cases) {
        world = new World();
        builder = world.spawn("b", "batisseur", 0, from.x - X, from.z - Z);
        foe = world.spawn("f", "gardien", 1, at.x - X, at.z - Z);
        world.use(builder, "pillar", undefined, { angle: Math.atan2(at.x - from.x, at.z - from.z), at: { x: at.x + off.x, z: at.z + off.z } });
        assert.equal(kinds(), 1);
        assert.ok(!world.combat.walls.some((wall) => touchesWall(foe.state, wall, PLAYER_RADIUS - 0.01)), "still in it");
        const start = { x: foe.state.x, z: foe.state.z };
        let far = 0;
        for (let i = 0; i < 16; i++) {
          Object.assign(foe.state, start, { facing: (i * Math.PI) / 8 });
          world.combat.setInput("f", { ...NO_INPUT, up: true });
          world.run(0.5);
          far = Math.max(far, distance(foe.state, start));
        }
        assert.ok(far > 1.5, `walks ${far} m from ${start.x} ${start.z}`);
      }
    } finally {
      useArena(testArenaMap());
    }
  });

  it("tells the clients which pillar a shadow and a fallen one are", () => {
    const state = new ArenaState();
    const sent = () => [...state.iceWalls.entries()].map(([id, w]) => ({ id, kind: w.kind, pillar: w.pillar }));
    const sync = () => syncWalls(state, world.combat.raised);
    pillar(0, 2.5);
    sync();
    const { id } = sent()[0];
    world.run(2.1);
    sync();
    assert.deepEqual(sent().map(({ kind, pillar }) => [kind, pillar]), [["pillar", 0], ["shadow", Number(id)]]);
    world.run(1.1);
    sync();
    assert.deepEqual(sent().map(({ kind, pillar }) => [kind, pillar]), [["fallen", Number(id)]]);
  });

  it("rolls the dynamite out from under it: the blast still hurts", () => {
    place(foe, 0, 7);
    world.use(builder, "dynamite", undefined, spot(0, 4));
    pillar(0, 4.2);
    const [stick] = world.dynamites;
    assert.ok(!world.combat.walls.some((wall) => touchesWall(stick, wall, 0.29)), "out of the pillar");
    place(foe, stick.x + Math.sign(stick.x || 1) - X, stick.z - Z);
    world.run(1);
    world.use(builder, "dynamite");
    assert.ok(lost(foe) > 0);
  });

  it("has two at once: a third takes the place of the oldest, one lying makes room first", () => {
    pillar(6, 0);
    pillar(-6, 0);
    const [, second] = world.combat.walls;
    pillar(0, 6);
    assert.equal(kinds(), 2);
    assert.equal(world.combat.walls[0], second);
    world.run(3.2);
    assert.deepEqual(world.combat.raised.map((w) => w.kind), ["fallen", "fallen"]);
    pillar(6, -6);
    assert.deepEqual(world.combat.raised.map((w) => w.kind), ["fallen", "pillar"]);
  });

  it("never has more than two, even one after the other: the oldest goes with its fall", () => {
    place(foe, 0, 9);
    for (let i = 0; i < 8; i++) {
      pillar(i % 2 ? 5 : -5, 3);
      for (let t = 0; t < 1; t += 0.1) {
        world.run(0.1);
        const works = world.combat.raised;
        assert.ok(works.filter((w) => w.kind === "pillar" || w.kind === "fallen").length <= 2);
        for (const shadow of works.filter((w) => w.kind === "shadow")) assert.ok(works.some((w) => w.id === shadow.pillarId));
      }
    }
  });

  it("makes the spell of an enemy fail behind a pillar raised in time, which lets him have three at once", () => {
    world.use(foe, "firebolt", builder);
    world.run(0.3);
    pillar(0, 5);
    const [timely] = world.combat.raised;
    world.run(getAbility("firebolt")!.castTime + 1);
    assert.equal(lost(builder), 0);
    assert.equal(world.events.filter((e) => e.kind === "wellTimed").length, 1);
    for (const x of [6, -6]) pillar(x, 0);
    assert.equal(kinds(), 3);
    assert.ok(world.combat.raised.includes(timely));
    // Never a fourth; lying, it still does not count.
    pillar(6, -6);
    assert.equal(kinds(), 3);
    assert.ok(world.combat.raised.includes(timely));
    world.run(1.6);
    assert.equal(world.combat.raised.filter((w) => w.kind === "fallen" && w.extra).length, 1);
    pillar(-6, -6);
    assert.equal(world.combat.raised.filter((w) => w.kind === "pillar" || w.kind === "fallen").length, 3);
    // Once it is gone, two again.
    world.run(5);
    for (const x of [6, -6, 0]) pillar(x, -6);
    assert.equal(world.combat.raised.filter((w) => w.kind === "pillar" || w.kind === "fallen").length, 2);
  });

  it("stops a Charge with a pillar raised meanwhile, which lets him have three at once; not with one that stood before", () => {
    for (const before of [false, true]) {
      const knight = world.spawn(`k${before}`, "gardien", 1, 0, 14, Math.PI);
      place(builder, 0, 0);
      place(foe, 12, 0);
      world.events = [];
      builder.cooldowns.clear();
      if (before) pillar(0, 4);
      world.use(knight, "charge", builder);
      world.run(0.2);
      if (!before) pillar(0, 4);
      world.run(1);
      assert.ok(!knight.charge && !builder.has("stun"));
      assert.deepEqual(world.events.filter((e) => e.kind === "wellTimed").map((e) => [e.abilityId, e.detail]), before ? [] : [["pillar", "charge"]]);
      for (const x of [6, -6]) pillar(x, 0);
      assert.equal(world.combat.raised.filter((w) => w.kind === "pillar" || w.kind === "fallen").length, before ? 2 : 3);
      knight.state.hp = 0;
      world.run(13);
    }
  });

  it("the bots know where to raise it against a Charge", () => {
    place(foe, 12, 0);
    const knight = world.spawn("k", "gardien", 1, 0, 14, Math.PI);
    world.use(knight, "charge", builder);
    world.run(0.15);
    const at = wallAgainstCharge(builder.state, knight, builder.state, PILLAR_BARRIER);
    assert.ok(at);
    world.use(builder, "pillar", undefined, { angle: Math.atan2(at.x - builder.state.x, at.z - builder.state.z), at });
    world.run(1);
    assert.ok(!builder.has("stun"));
    assert.equal(world.events.filter((e) => e.kind === "wellTimed" && e.detail === "charge").length, 1);
  });

  it("gets nothing for a pillar that already stood when the cast began", () => {
    place(foe, 0, 6);
    pillar(4, 3);
    world.run(0.1);
    world.use(foe, "firebolt", builder);
    assert.ok(foe.state.castAbility);
    place(builder, 8, 0);
    world.run(getAbility("firebolt")!.castTime + 1);
    assert.equal(lost(builder), 0);
    assert.ok(!world.events.some((e) => e.kind === "wellTimed") && !world.combat.raised.some((w) => w.extra));
  });

  it("stands 2 s, then a second of shadow the way he chose, 100 damage, a stun, and stone in the way but not in the sight", () => {
    place(foe, 0, 7);
    pillar(0, 3);
    world.run(1.9);
    assert.deepEqual(world.combat.raised.map((w) => w.kind), ["pillar"]);
    world.run(0.2);
    assert.deepEqual(world.combat.raised.map((w) => w.kind), ["pillar", "shadow"]);
    world.run(0.8);
    assert.equal(lost(foe), 0);
    world.run(0.2);
    assert.equal(lost(foe), 100);
    assert.ok(foe.has("stun"));
    assert.ok(world.combat.sees(builder.state, foe.state));
    assert.equal(kinds(), 1);
    world.combat.setInput("b", { ...NO_INPUT, up: true });
    world.run(1);
    assert.ok(builder.state.z < Z + 2.6, `held at ${builder.state.z - Z}`);
    world.run(4.1);
    assert.equal(kinds(), 0);
  });

  it("falls where he said, not where he looks; away from him when he did not say", () => {
    for (const [fall, x, z] of [[Math.PI / 2, 4, 5], [-Math.PI / 2, -4, 5], [Math.PI, 0, 1.5], [undefined, 0, 9]] as const) {
      world = new World();
      builder = world.spawn("b", "batisseur", 0, 0, 0);
      foe = world.spawn("f", "gardien", 1, x, z);
      world.use(builder, "pillar", undefined, { ...spot(0, 5), ...(fall === undefined ? {} : { fall }) });
      builder.state.facing = 2;
      world.run(3.1);
      assert.equal(lost(foe), 100, `${fall}`);
    }
  });

  it("misses who left the shadow, and spares his allies", () => {
    const ally = world.spawn("a", "pretre", 0, 0, 6);
    place(foe, 0, 7);
    pillar(0, 3);
    world.run(2.5);
    place(foe, 5, 7);
    world.run(0.7);
    assert.deepEqual([lost(foe), lost(ally)], [0, 0]);
  });

  it("digs for a second without moving, whatever strikes him, and comes out where he aimed, under a wall", () => {
    useArena(testArenaMap({ boxes: [{ x: X, z: Z + 6, ry: 0, minX: -5, maxX: 5, minZ: -0.5, maxZ: 0.5, bottom: 0, top: 6, move: true, sight: true }] }));
    try {
      builder.state.facing = 1;
      world.combat.setInput("b", { ...NO_INPUT, up: true });
      world.run(0.05);
      place(builder, 0, 0);
      world.use(builder, "tunnel", undefined, spot(0, 12));
      assert.deepEqual(world.errors, []);
      world.run(0.5);
      assert.equal(builder.state.castAbility, "tunnel");
      assert.ok(Math.abs(builder.state.z - Z) < 0.01, "held");
      world.combat.setInput("b", NO_INPUT);
      world.run(0.55);
      assert.ok(Math.abs(builder.state.z - Z - 12) < 0.01 && Math.abs(builder.state.x - X) < 0.01, `${builder.state.x} ${builder.state.z}`);
      // Aimed in the wall: before it. Beyond his reach: 15 m.
      builder.cooldowns.clear();
      place(builder, 0, 0);
      world.use(builder, "tunnel", undefined, spot(0, 6));
      world.run(1.1);
      assert.ok(builder.state.z > Z + 4 && builder.state.z < Z + 5.1, `${builder.state.z - Z}`);
    } finally {
      useArena(testArenaMap());
    }
  });

  it("is stopped in his tunnel by a control, not by blows; and cannot dig rooted", () => {
    place(foe, 0, 6);
    world.use(foe, "firebolt", builder);
    world.run(getAbility("firebolt")!.castTime - 0.3);
    world.use(builder, "tunnel", undefined, spot(10, 0, Math.PI / 2));
    world.run(1.05);
    assert.ok(lost(builder) > 0, "struck meanwhile");
    assert.ok(Math.abs(builder.state.x - X - 10) < 0.01, "out in a second all the same");
    builder.cooldowns.clear();
    place(builder, 0, 0);
    const knight = world.spawn("k", "gardien", 1, 0, 10, Math.PI);
    place(foe, 12, 0);
    world.use(knight, "charge", builder);
    world.run(0.1);
    world.use(builder, "tunnel", undefined, spot(10, 0, Math.PI / 2));
    world.run(1.2);
    assert.ok(builder.has("stun") && Math.abs(builder.state.x - X) < 0.01, "still there");
    builder.effects.splice(0);
    builder.cooldowns.clear();
    addEffect(builder, "root", 3, "f");
    world.use(builder, "tunnel", undefined, spot(0, 0));
    assert.deepEqual(world.errors, ["rooted"]);
  });

  it("never comes out of the real arena, nor on its walls", () => {
    useArena(SKIRMISH_MAP);
    try {
      const paths = new Pathfinder();
      let out = 0;
      for (let i = 0; i < 400; i++) {
        const from = { x: ((i * 7.3) % 30) - 15, z: ((i * 11.9) % 50) - 25 };
        if (!paths.walkable(from) || !paths.findPath({ x: 0, z: 0 }, from)) continue;
        const angle = i * 2.4;
        const exit = tunnelExit(from, { x: from.x + Math.sin(angle) * 15, z: from.z + Math.cos(angle) * 15 }, 3);
        if (!exit) continue;
        out++;
        assert.ok(distance(from, exit) <= 15.01);
        assert.ok(paths.findPath({ x: 0, z: 0 }, exit), `${JSON.stringify(from)} to ${JSON.stringify(exit)}`);
      }
      assert.ok(out > 100, `${out}`);
    } finally {
      useArena(testArenaMap());
    }
  });

  it("does not come out where the gates would push him into their walls", () => {
    useArena(SKIRMISH_MAP);
    try {
      const pens = [startZoneOf(0)!, startZoneOf(1)!];
      const gates = (at: Position) => pens.reduce((held, zone) => keepOutOfPen(held, zone), at);
      const from = { x: 0, z: 12 };
      let kept = 0;
      for (let i = 0; i < 200; i++) {
        const angle = (i / 200) * Math.PI * 2;
        const exit = tunnelExit(from, { x: from.x + Math.sin(angle) * 15, z: from.z + Math.cos(angle) * 15 }, 3, gates);
        if (!exit) continue;
        kept++;
        assert.ok(distance(gates(exit), exit) < 0.01 && !isInsideObstacle(exit, 0.3), JSON.stringify(exit));
      }
      assert.ok(kept > 100, `${kept}`);
    } finally {
      useArena(testArenaMap());
    }
  });

  it("loses the fall, his pillars and his dynamite when he dies", () => {
    place(foe, 0, 7);
    world.use(builder, "dynamite", undefined, spot(3, 0));
    pillar(0, 3);
    world.run(2.5);
    world.combat.fell("b");
    assert.deepEqual([kinds(), world.dynamites.length], [0, 0]);
    world.run(1);
    assert.equal(lost(foe), 0);
  });

  it("throws his pickaxe: 120 damage and a slow, and no strike before it is back", () => {
    world.use(builder, "thrownPickaxe", foe);
    world.run(0.1);
    assert.ok(builder.has("weaponAway"));
    place(foe, 0, 2);
    builder.swingTimer = 0;
    world.combat.toggleAttack("b");
    builder.swingTimer = 0;
    world.run(0.4);
    assert.ok(lost(foe) <= 120);
    world.run(2);
    assert.ok(!builder.has("weaponAway"));
    assert.ok(lost(foe) >= 220, `${lost(foe)}`);
  });

  it("has his pickaxe stopped and sent back by an umbrella, and it comes back all the same", () => {
    addEffect(foe, "parasol", 10, "f");
    world.use(builder, "thrownPickaxe", foe);
    world.run(2);
    assert.deepEqual([lost(foe), lost(builder)], [0, 120]);
    assert.ok(!foe.has("snare") && !builder.has("weaponAway"));
    assert.equal(foe.getEffect("glint")?.value, 1);
  });

  it("throws it through a Guard, which stops melee hits only", () => {
    const guardian = world.spawn("g", "gardien", 1, 2, 10);
    world.use(guardian, "guard");
    world.use(builder, "thrownPickaxe", foe);
    world.run(1);
    assert.equal(lost(foe), 120);
  });

  it("lays his dynamite, then blows it: 250 damage within 4 m, and only then does it recharge", () => {
    place(foe, 0, 6);
    world.use(builder, "dynamite", undefined, spot(0, 5));
    assert.equal(world.dynamites.length, 1);
    assert.equal(world.told("dynamite").length, 0);
    world.run(1);
    world.use(builder, "dynamite");
    assert.equal(lost(foe), 250);
    assert.equal(world.dynamites.length, 0);
    assert.equal(world.told("dynamite").at(-1)!.duration, 12);
    world.use(builder, "dynamite", undefined, spot(0, 5));
    assert.deepEqual(world.errors, ["cooldown"]);
  });

  it("blows by itself once its fuse has burnt, 5 s later, even while he is stunned, and recharges", () => {
    place(foe, 0, 6);
    world.use(builder, "dynamite", undefined, spot(0, 5));
    world.run(4.9);
    assert.equal(lost(foe), 0);
    addEffect(builder, "stun", 2, "f");
    world.run(0.2);
    assert.equal(lost(foe), 250);
    assert.equal(world.used.filter((u) => u.abilityId === "dynamiteBlast").length, 1);
    assert.equal(world.dynamites.length, 0);
    assert.equal(world.told("dynamite").at(-1)!.duration, 12);
  });

  it("cannot set it off while stunned", () => {
    place(foe, 0, 6);
    world.use(builder, "dynamite", undefined, spot(0, 5));
    world.run(1);
    addEffect(builder, "stun", 2, "f");
    world.use(builder, "dynamite");
    assert.equal(lost(foe), 0);
    assert.equal(world.dynamites.length, 1);
  });

  it("brings down the pillars around the blast, away from it", () => {
    place(foe, 0, 9);
    pillar(0, 5);
    world.use(builder, "dynamite", undefined, spot(0, 1.5));
    world.run(0.5);
    world.use(builder, "dynamite");
    // (Too far from the blast, and behind the pillar.)
    assert.equal(lost(foe), 0);
    world.run(1.1);
    assert.equal(lost(foe), 100);
    assert.ok(foe.has("stun"));
  });

  it("spares who has a pillar between them and the blast, until it falls", () => {
    place(foe, 0, 5.5);
    world.use(builder, "dynamite", undefined, spot(0, 1.8));
    pillar(0, 3.6);
    world.run(0.5);
    world.use(builder, "dynamite");
    assert.equal(lost(foe), 0);
    world.run(1.1);
    assert.equal(lost(foe), 100);
  });

  it("has the blast sent back by an umbrella", () => {
    place(foe, 0, 4);
    addEffect(foe, "parasol", 10, "f");
    world.use(builder, "dynamite", undefined, spot(0, 2));
    world.run(0.5);
    world.use(builder, "dynamite");
    world.run(0.5);
    assert.deepEqual([lost(foe), lost(builder)], [0, 250]);
  });

  it("stops a charge with a pillar raised in its way", () => {
    const guardian = world.spawn("g", "gardien", 1, 0, 12, Math.PI, ["charge"]);
    world.use(guardian, "charge", builder);
    world.run(0.1);
    pillar(0, 5);
    world.run(1.5);
    assert.ok(guardian.state.z > Z + 5, `at ${guardian.state.z - Z}`);
    assert.ok(!builder.has("stun") && !guardian.charge);
  });

  it("has the Battering Ram of an enemy Guardian stun who is thrown against his pillar", () => {
    const guardian = world.spawn("g", "gardien", 1, 0, 2, Math.PI, ["batteringRam"]);
    pillar(0, -6);
    world.use(guardian, "batteringRam", builder);
    world.run(2);
    assert.ok(builder.has("stun"));
    assert.ok(builder.state.z > Z - 5, `at ${builder.state.z - Z}`);
  });

  it("clears everything with the round", () => {
    pillar(0, 5);
    world.use(builder, "dynamite", undefined, spot(3, 0));
    world.combat.clearWalls();
    assert.deepEqual([kinds(), world.dynamites.length], [0, 0]);
    assert.ok(world.combat.sees(builder.state, foe.state));
  });

  it("fights on his own as a bot, with all four of his abilities", () => {
    const brain = createSkirmishBrain(builder, world.combat, new Pathfinder());
    world.combat.setInput("f", NO_INPUT);
    for (let t = 0; t < 60; t += DT) {
      // (Now and then, the foe gets away from him.)
      if (Math.abs(t % 10 - 5) < DT / 2) place(foe, builder.state.x - X, builder.state.z - Z + 12);
      brain.update(DT, { phase: "fighting", players: world.combat.players });
      world.run(DT);
    }
    const used = new Set(world.used.filter((u) => u.casterId === "b").map((u) => u.abilityId));
    for (const id of ["pillar", "tunnel", "thrownPickaxe", "dynamite", "dynamiteBlast"]) assert.ok(used.has(id), `${id} never used: ${[...used]}`);
    assert.ok(lost(foe) > 1500, `${lost(foe)}`);
  });
});
