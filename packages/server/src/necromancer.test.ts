import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CLASSES, NO_INPUT, getAbility, isSkirmishClass, skirmishClass, testArenaMap, useArena, type AbilityUsedEvent, type ClassId, type CombatEvent, type CooldownEvent, type GroundAim } from "@arena/shared";
import { CombatSystem } from "./CombatSystem";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { HUMAN_ERRORS } from "./bots/BotBrain";
import { Pathfinder } from "./bots/Pathfinder";
import { NET_BARRIER, createSkirmishBrain, wallAgainstCharge } from "./bots/skirmishBots";
import { Summons } from "./combat/Summons";
import { addEffect } from "./combat/effectStore";
import { PlayerState } from "./state";

// The Necromancer of Dusk (2026-12-30, gdd-3v3.md): her net, her golem, her Blight, her Dread.
const DT = 1 / 20;
useArena(testArenaMap());
// Away from the middle of the arena.
const X = 0;
const Z = 20;
const LIFE = 10_000;
const BLIGHT_CAST = getAbility("blight")!.castTime + DT;
// Right in front of her, towards the enemy.
const NET_AIM: GroundAim = { angle: 0, at: { x: X, z: Z + 1.5 } };

class World {
  events: CombatEvent[] = [];
  used: AbilityUsedEvent[] = [];
  errors: string[] = [];
  cooldowns: CooldownEvent[] = [];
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
    const base = classId === "necromancien" || classId === "lame" ? skirmishClass(classId, team) : { ...CLASSES[classId], passives: [], abilities: ["firebolt", "guard", "charge"] };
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
const near = (value: number, expected: number, message?: string, by = 0.06) => assert.ok(Math.abs(value - expected) <= by, `${message ?? "value"}: ${value}, expected ${expected}`);
const gap = (a: PlayerRuntime, b: PlayerRuntime) => Math.hypot(a.state.x - b.state.x, a.state.z - b.state.z);
const place = (player: PlayerRuntime, x: number, z: number) => Object.assign(player.state, { x: X + x, z: Z + z });

describe("the Necromancer", () => {
  let necromancer: PlayerRuntime;
  let foe: PlayerRuntime;
  beforeEach(() => {
    world = new World();
    necromancer = world.spawn("n", "necromancien", 1, 0, 0);
    foe = world.spawn("f", "arcaniste", 0, 0, 10, Math.PI);
  });
  const golem = () => world.combat.golemOf(necromancer)!;
  const timed = () => world.events.filter((e) => e.kind === "wellTimed").map((e) => [e.sourceId, e.targetId, e.abilityId, e.detail]);
  const raise = (target = foe) => {
    world.use(necromancer, "golem", target);
    return golem();
  };

  it("stops with her net a Charge under way, and has it back at once", () => {
    const knight = world.spawn("k", "gardien", 0, 0, 14, Math.PI);
    place(foe, 12, 0);
    world.use(knight, "charge", necromancer);
    world.run(0.2);
    world.use(necromancer, "net", undefined, { angle: 0, at: null });
    world.run(1);
    assert.ok(!knight.charge && !necromancer.has("stun"));
    assert.deepEqual(timed(), [["n", "k", "net", "charge"]]);
    assert.ok(!knight.has("snare"));
    assert.ok(world.combat.now >= necromancer.cooldowns.get("net")!);
  });

  it("the bots know where to raise it against a Charge on her or on an ally, and when it is too late", () => {
    place(foe, 12, 0);
    for (const [on, x] of [["her", 0], ["an ally", 3]] as const) {
      world = new World();
      const her = world.spawn("n", "necromancien", 1, 0, 0);
      const target = x ? world.spawn("a", "arcaniste", 1, x, 0) : her;
      const knight = world.spawn("k", "gardien", 0, x, 16, Math.PI);
      world.use(knight, "charge", target);
      world.run(0.15);
      const at = wallAgainstCharge(her.state, knight, target.state, NET_BARRIER);
      assert.ok(at, on);
      world.use(her, "net", undefined, { angle: Math.atan2(at.x - her.state.x, at.z - her.state.z), at });
      world.run(1.2);
      assert.ok(!target.has("stun"), on);
      assert.equal(world.events.filter((e) => e.kind === "wellTimed" && e.abilityId === "net").length, 1, on);
    }
    const knight = world.spawn("k2", "gardien", 0, 0, 16, Math.PI);
    const her = world.spawn("n2", "necromancien", 1, 0, 0);
    world.use(knight, "charge", her);
    world.run(0.75);
    assert.equal(wallAgainstCharge(her.state, knight, her.state, NET_BARRIER), undefined);
    // Nor behind a charger who runs away from her: it would walk along with him.
    world = new World();
    const behind = world.spawn("n", "necromancien", 1, 0, 0);
    const ally = world.spawn("a", "arcaniste", 1, 0, 11);
    const runner = world.spawn("k", "gardien", 0, 0, 1);
    world.use(runner, "charge", ally);
    world.run(0.15);
    assert.ok(runner.charge);
    assert.equal(wallAgainstCharge(behind.state, runner, ally.state, NET_BARRIER), undefined);
  });

  it("gets nothing more for a net that already stood when the Charge began", () => {
    const knight = world.spawn("k", "gardien", 0, 0, 14, Math.PI);
    place(foe, 12, 0);
    world.use(necromancer, "net", undefined, { angle: 0, at: null });
    world.run(0.2);
    world.use(knight, "charge", necromancer);
    world.run(1);
    assert.ok(!knight.charge && !necromancer.has("stun"));
    assert.deepEqual(timed(), []);
    assert.ok(!knight.has("snare"));
  });

  it("belongs to Dusk alone, and nobody can pick her yet", () => {
    const def = skirmishClass("necromancien", 1);
    assert.deepEqual([def.maxHp, def.abilities], [950, ["net", "golem", "blight", "dread"]]);
    assert.ok(!isSkirmishClass("necromancien", 0) && !isSkirmishClass("necromancien", 1));
  });

  it("rots the target for 320 over 8 s, starting over when cast again, not adding up", () => {
    world.use(necromancer, "blight", foe);
    assert.equal(necromancer.state.castAbility, "blight");
    world.run(BLIGHT_CAST);
    assert.ok(foe.has("blighted"));
    world.run(4);
    near(lost(foe), 160, "halfway", 40);
    necromancer.cooldowns.clear();
    world.use(necromancer, "blight", foe);
    world.run(BLIGHT_CAST);
    const before = lost(foe);
    world.run(8.2);
    near(lost(foe) - before, 320, "the second one", 1);
    assert.ok(!foe.has("blighted"));
  });

  it("goes on rotting them once she is dead", () => {
    world.use(necromancer, "blight", foe);
    world.run(BLIGHT_CAST);
    world.combat.fell("n");
    world.run(8.2);
    near(lost(foe), 320, "damage", 1);
  });

  it("pushes the enemies ahead of the net without hurting them, and lets her allies through", () => {
    const ally = world.spawn("a", "gardien", 1, 2, 4);
    place(foe, 0, 4);
    world.use(necromancer, "net", undefined, NET_AIM);
    world.run(3.8);
    assert.ok(foe.state.z > Z + 18, `pushed to ${foe.state.z - Z}`);
    assert.equal(lost(foe), 0);
    near(ally.state.z, Z + 4, "the ally");
    world.run(0.4);
    assert.equal(world.combat.wallsFor(foe).length, 0);
  });

  it("takes an enemy who is right against her", () => {
    for (const gap of [0.4, 0.8, 1.2]) {
      necromancer.cooldowns.clear();
      place(foe, 0, gap);
      world.use(necromancer, "net", undefined, NET_AIM);
      world.run(3.8);
      assert.ok(foe.state.z > Z + 18, `from ${gap} m: pushed to ${foe.state.z - Z}`);
      world.run(0.4);
    }
  });

  it("stops running in fear when the round is over", () => {
    world.use(necromancer, "dread", foe);
    world.run(getAbility("dread")!.castTime + 0.3);
    assert.ok(foe.has("feared"));
    world.combat.stopActions();
    assert.ok(!foe.has("feared"));
  });

  it("cuts the cast of whom it pushes, and leaves alone who walks round it", () => {
    const aside = world.spawn("s", "pretre", 0, 7, 4);
    place(foe, 0, 4);
    world.use(foe, "firebolt", necromancer);
    assert.ok(foe.state.castAbility);
    world.use(necromancer, "net", undefined, NET_AIM);
    world.run(1);
    assert.equal(foe.state.castAbility, "");
    near(aside.state.z, Z + 4, "beside it");
  });

  it("raises the net where she aims, and has it walk straight on that way", () => {
    place(foe, 0, 3);
    const far = world.spawn("far", "pretre", 0, 8, 1);
    world.use(necromancer, "net", undefined, { angle: Math.PI / 2, at: { x: X + 6, z: Z } });
    world.run(2);
    near(foe.state.z, Z + 3, "who stands aside");
    assert.ok(far.state.x > X + 14, `pushed to ${far.state.x - X}`);
    near(far.state.z, Z + 1, "straight on");
  });

  it("has its net stopped by a pillar in its middle", () => {
    const builder = world.spawn("b", "batisseur", 0, 8, 6, 0, ["pillar"]);
    world.use(builder, "pillar", undefined, { angle: 0, at: { x: X, z: Z + 6 } });
    place(foe, -2, 10);
    world.use(necromancer, "net", undefined, NET_AIM);
    world.run(3);
    assert.deepEqual(world.combat.walls.map((wall) => wall.half), [1]);
    near(foe.state.z, Z + 10, "the foe");
  });

  it("refuses a net that could not walk, and spends nothing", () => {
    const builder = world.spawn("b", "batisseur", 0, 7, 3, 0, ["pillar"]);
    world.use(builder, "pillar", undefined, { angle: 0, at: { x: X, z: Z + 3 } });
    // Aimed beyond the pillar: it would be stretched against it.
    world.use(necromancer, "net", undefined, { angle: 0, at: { x: X, z: Z + 8 } });
    assert.deepEqual(world.errors, ["noRoom"]);
    assert.equal(world.combat.walls.filter((wall) => wall.half < 1).length, 0);
    assert.ok(necromancer.isReady("net", world.combat.now));
    world.use(necromancer, "net", undefined, { angle: Math.PI, at: null });
    assert.equal(world.combat.wallsFor(foe).filter((wall) => wall.half < 1).length, 1);
  });

  it("has its skeletons close up when a pillar catches an end of the net", () => {
    const builder = world.spawn("b", "batisseur", 0, 8, 6, 0, ["pillar"]);
    world.use(builder, "pillar", undefined, { angle: 0, at: { x: X + 4, z: Z + 6 } });
    place(foe, -2, 8);
    world.use(necromancer, "net", undefined, NET_AIM);
    world.run(3);
    const net = world.combat.wallsFor(foe).find((wall) => wall.half < 1)!;
    const width = Math.hypot(net.x2 - net.x1, net.z2 - net.z1);
    assert.ok(width >= 4 && width < 7.5, `${width} m wide`);
    assert.ok(foe.state.z > Z + 14, `pushed to ${foe.state.z - Z}`);
  });

  it("raises a golem that catches up with its target, strikes it and slows it", () => {
    const unit = raise();
    assert.equal(unit.state.maxHp, 450);
    world.run(4);
    assert.ok(gap(unit, foe) < 2.5, `${gap(unit, foe)} m away`);
    assert.ok(lost(foe) >= 30 && lost(foe) <= 90, `${lost(foe)}`);
    assert.ok(foe.has("snare"));
  });

  it("has it stand in the way of the enemies, not of her allies", () => {
    const unit = raise();
    const crossing = (player: PlayerRuntime) => {
      addEffect(unit, "stun", 10, "x");
      place(player, unit.state.x - X, unit.state.z - Z - 3);
      player.state.facing = 0;
      world.combat.setInput(player.id, { ...NO_INPUT, up: true });
      world.run(1);
      world.combat.setInput(player.id, NO_INPUT);
      return player.state.z - unit.state.z;
    };
    assert.ok(crossing(foe) < -1.2);
    assert.ok(crossing(world.spawn("a", "gardien", 1, 5, 5)) > 1);
  });

  it("sends it after another target with a second press, without a cooldown", () => {
    const other = world.spawn("o", "pretre", 0, 8, 8);
    const unit = raise();
    world.run(1);
    assert.equal(world.told("golem").length, 0);
    world.use(necromancer, "golem", other);
    assert.deepEqual(world.errors, []);
    assert.equal(unit.targetId, "o");
    assert.equal(golem(), unit);
    world.run(4);
    assert.ok(gap(unit, other) < 2.5);
  });

  it("goes on to her target when its own dies", () => {
    const other = world.spawn("o", "pretre", 0, 8, 8);
    const unit = raise();
    world.combat.setTarget("n", "o");
    world.combat.fell("f");
    world.run(0.2);
    assert.equal(unit.targetId, "o");
    assert.ok(other.alive);
  });

  it("recharges it for 15 s from its death", () => {
    const unit = raise();
    world.run(5);
    world.combat.fell(unit.id);
    assert.equal(world.told("golem").at(-1)!.duration, 15);
    world.use(necromancer, "golem", foe);
    assert.deepEqual(world.errors, ["cooldown"]);
    world.run(15.1);
    assert.ok(raise());
  });

  it("can have it healed", () => {
    const priest = world.spawn("p", "pretre", 1, 3, 3, 0, ["heal"]);
    const unit = raise();
    unit.state.hp = 100;
    world.use(priest, "heal", unit);
    world.run(getAbility("heal")!.castTime + 0.1);
    assert.ok(unit.state.hp > 100);
  });

  it("loses the golem and the net when she dies", () => {
    raise();
    world.use(necromancer, "net", undefined, NET_AIM);
    world.combat.fell("n");
    world.run(0.1);
    assert.equal(golem(), undefined);
    assert.equal(world.combat.wallsFor(foe).length, 0);
  });

  it("has the blow of the golem stopped by a Guard, and by an umbrella that sends it back", () => {
    const guardian = world.spawn("g", "gardien", 0, 1, 11);
    const unit = raise();
    world.run(1.2);
    world.use(guardian, "guard");
    const before = lost(foe);
    world.run(2.5);
    assert.equal(lost(foe), before);
    world.run(2);
    addEffect(foe, "parasol", 10, "f");
    foe.state.facing = Math.atan2(unit.state.x - foe.state.x, unit.state.z - foe.state.z);
    const [mine, its] = [lost(foe), unit.state.hp];
    world.run(2.2);
    assert.equal(lost(foe), mine);
    assert.equal(its - unit.state.hp, 30);
    assert.ok(foe.has("glint"));
  });

  it("frightens: the target runs from her for 3 s and cannot act, whatever it takes", () => {
    world.use(necromancer, "dread", foe);
    world.run(1.6);
    assert.ok(foe.has("feared"));
    const from = gap(necromancer, foe);
    world.use(foe, "firebolt", necromancer);
    assert.deepEqual(world.errors, ["incapacitated"]);
    world.use(necromancer, "blight", foe);
    world.run(2.7);
    assert.ok(foe.has("feared"));
    assert.ok(gap(necromancer, foe) > from + 10, `${gap(necromancer, foe) - from}`);
    world.run(0.4);
    assert.ok(!foe.has("feared"));
  });

  it("counts on its own: shorter each time, and a stun does not shorten it", () => {
    addEffect(foe, "immuneStun", 10, "x");
    const lasted: number[] = [];
    for (let i = 0; i < 2; i++) {
      place(foe, 0, 10);
      necromancer.cooldowns.clear();
      world.use(necromancer, "dread", foe);
      world.run(1.55);
      lasted.push(foe.getEffect("feared")!.duration);
      world.run(3.2);
    }
    assert.equal(lasted[0], 3);
    assert.ok(lasted[1] < 3, `${lasted}`);
  });

  it("is ready sooner when it cuts a cast: 10 s, not 15", () => {
    world.use(necromancer, "dread", foe);
    world.run(1.6);
    near(necromancer.cooldowns.get("dread")! - world.combat.now, 15, "alone", 0.2);
    world.run(3.5);
    necromancer.cooldowns.clear();
    place(foe, 0, 10);
    world.use(necromancer, "dread", foe);
    world.run(0.3);
    world.use(foe, "firebolt", necromancer);
    assert.ok(foe.state.castAbility);
    world.run(1.3);
    assert.equal(foe.state.castAbility, "");
    near(necromancer.cooldowns.get("dread")! - world.combat.now, 10, "cutting a cast", 0.2);
  });

  it("does not frighten who is protected from magic", () => {
    addEffect(foe, "magicImmune", 10, "f");
    world.use(necromancer, "dread", foe);
    world.run(1.7);
    assert.ok(!foe.has("feared"));
  });

  it("without a point, raises her net at its usual distance, or right in front of her when someone is closer", () => {
    for (const [z, side, middle] of [[10, 0, 4], [2, 0, 1.5], [3.5, 2, 1.5], [-2, 0, 4], [2, 7, 4]] as const) {
      world = new World();
      const her = world.spawn("n", "necromancien", 1, 0, 0);
      const enemy = world.spawn("f", "arcaniste", 0, side, z);
      world.use(her, "net", undefined, { angle: 0, at: null });
      const { line } = world.combat.raised[0];
      near((line.z1 + line.z2) / 2 - Z, middle, `${side}, ${z}`);
      world.run(1);
      if (middle === 1.5) assert.ok(enemy.state.z > Z + 5, "pushed");
    }
  });

  it("a bot goes round her net instead of being pushed all the way", () => {
    const ends: number[] = [];
    HUMAN_ERRORS.enabled = false;
    try {
      for (const x of [0.5, -2, 3]) {
        world = new World();
        const her = world.spawn("n", "necromancien", 1, 0, 0);
        const knight = world.spawn("k", "gardien", 0, x, 8, Math.PI, ["powerStrike"]);
        const brain = createSkirmishBrain(knight, world.combat, new Pathfinder());
        world.use(her, "net", undefined, { angle: 0, at: { x: X, z: Z + 1.5 } });
        for (let t = 0; t < 3; t += DT) {
          brain.update(DT, { phase: "fighting", players: world.combat.players });
          world.run(DT);
        }
        ends.push(knight.state.z - Z);
      }
    } finally {
      HUMAN_ERRORS.enabled = true;
    }
    for (const z of ends) assert.ok(z < 4, `past the net, on her: ${ends.map((e) => e.toFixed(1))}`);
  });

  it("a bot leaves alone a net that will not reach it, and starts no cast on its way round one", () => {
    const cuts = (x: number, z: number, seconds: number) => {
      world = new World();
      const her = world.spawn("n", "necromancien", 1, 0, 0);
      const mage = world.spawn("m", "arcaniste", 0, x, z, Math.PI, ["firebolt"]);
      const brain = createSkirmishBrain(mage, world.combat, new Pathfinder());
      const update = () => brain.update(DT, { phase: "fighting", players: world.combat.players });
      update();
      world.use(her, "net", undefined, { angle: 0, at: { x: X, z: Z + 1.5 } });
      let [casting, cut] = [false, 0];
      for (let t = 0; t < seconds; t += DT) {
        update();
        const started = !!mage.state.castAbility;
        world.run(DT);
        if (started && !casting && !mage.state.castAbility) cut++;
        casting = !!mage.state.castAbility;
      }
      return { cut, moved: Math.hypot(mage.state.x - X - x, mage.state.z - Z - z) };
    };
    HUMAN_ERRORS.enabled = false;
    try {
      // Beside it; where it falls before it comes.
      near(cuts(5.2, 10, 3).moved, 0, "beside");
      near(cuts(0, 24.5, 4).moved, 0, "too far");
      const round = cuts(1, 10, 3);
      assert.ok(round.moved > 2);
      assert.equal(round.cut, 0);
    } finally {
      HUMAN_ERRORS.enabled = true;
    }
  });

  it("fights on her own as a bot, with all four of her abilities", () => {
    const blade = world.spawn("l", "lame", 0, 3, 12, Math.PI);
    const brain = createSkirmishBrain(necromancer, world.combat, new Pathfinder());
    const hunter = createSkirmishBrain(blade, world.combat, new Pathfinder());
    for (let t = 0; t < 40; t += DT) {
      for (const bot of [brain, hunter]) bot.update(DT, { phase: "fighting", players: world.combat.players });
      world.run(DT);
    }
    const used = new Set(world.used.filter((u) => u.casterId === "n").map((u) => u.abilityId));
    for (const id of ["net", "golem", "blight", "dread"]) assert.ok(used.has(id), `${id} never used: ${[...used]}`);
    assert.ok(lost(foe) + lost(blade) > 1000);
  });
});
