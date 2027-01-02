import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CLASSES, NO_INPUT, distance, getAbility, skirmishClass, testArenaMap, useArena, type AbilityUsedEvent, type ClassId, type CombatEvent, type GroundAim } from "@arena/shared";
import { CombatSystem, type Tornado, type Trap } from "./CombatSystem";
import { PlayerRuntime, initVitals, isBallista } from "./PlayerRuntime";
import { Summons } from "./combat/Summons";
import { addEffect } from "./combat/effectStore";
import { PlayerState } from "./state";

// The abilities added on 2027-01-01 to the Builder, the Necromancer and the two Marksmen (gdd-3v3.md).
const DT = 1 / 20;
useArena(testArenaMap());
// Away from the middle of the arena.
const X = 0;
const Z = 20;
const LIFE = 10_000;
const PLAIN = ["firebolt", "guard", "charge", "bubble"];

class World {
  events: CombatEvent[] = [];
  used: AbilityUsedEvent[] = [];
  errors: string[] = [];
  interrupts: string[] = [];
  traps: readonly Trap[] = [];
  tornadoes: readonly Tornado[] = [];
  draw = 0.5;
  combat: CombatSystem = new CombatSystem(
    {
      broadcast: (type, message) => {
        if (type === "combat") this.events.push(message as CombatEvent);
        if (type === "ability") this.used.push(message as AbilityUsedEvent);
        if (type === "interrupt") this.interrupts.push((message as { casterId: string }).casterId);
      },
      sendTo: (_id, type, message) => {
        if (type === "error") this.errors.push((message as { code: string }).code);
      },
      traps: (traps) => (this.traps = traps),
      tornadoes: (tornadoes) => (this.tornadoes = tornadoes),
      golem: (caster, target) => this.summons.raiseGolem(caster, target),
      placeMirror: (caster, at, effect) => this.summons.placeMirror(caster, at, effect),
      ballista: (caster, at, effect) => this.summons.setUpBallista(caster, at, effect),
      specter: (caster, dead, effect) => this.summons.raiseSpecter(caster, dead, effect),
    },
    // (No dodge nor critical hit.)
    () => this.draw,
  );
  summons = new Summons(this.combat, { addState: () => {}, removeState: () => {} });
  constructor() {
    this.combat.globalCooldown = 0;
  }
  spawn(id: string, classId: ClassId, team: number, x: number, z: number, facing = 0, abilities: string[] = PLAIN) {
    const classDef = { ...CLASSES[classId], ...(classId === "tireur" && skirmishClass(classId, team)), passives: [], abilities };
    const state = new PlayerState();
    Object.assign(state, { team, classId, name: id, x: X + x, z: Z + z, facing });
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
  unit(kind: string) {
    return [...this.combat.players.values()].find((p) => p.alive && p.state.classId === kind);
  }
  did(abilityId: string) {
    return this.used.filter((u) => u.abilityId === abilityId);
  }
}

let world: World;
const timed = (id: string) => world.events.filter((e) => e.kind === "wellTimed" && e.sourceId === id).map((e) => [e.abilityId, e.detail]);
const lost = (player: PlayerRuntime) => LIFE - player.state.hp;
const spot = (x: number, z: number, angle = 0): GroundAim => ({ angle, at: { x: X + x, z: Z + z } });
const place = (player: PlayerRuntime, x: number, z: number) => Object.assign(player.state, { x: X + x, z: Z + z });
beforeEach(() => {
  world = new World();
});

describe("the Builder, more", () => {
  let builder: PlayerRuntime;
  let foe: PlayerRuntime;
  beforeEach(() => {
    builder = world.spawn("b", "batisseur", 0, 0, 0, 0, ["pillar", "ballista", "heavyBlow", "minecart", "cigarPuff", "tremor"]);
    foe = world.spawn("f", "arcaniste", 1, 0, 10, Math.PI);
  });
  const pillar = (x: number, z: number, fall = 0) => {
    builder.cooldowns.delete("pillar");
    world.use(builder, "pillar", undefined, { ...spot(x, z), fall });
  };

  it("sets up a ballista that shoots at his target for 12 s, and can be broken", () => {
    world.combat.setTarget("b", "f");
    world.use(builder, "ballista", undefined, spot(0, 3));
    world.run(1.1);
    const ballista = world.unit("ballista")!;
    assert.ok(ballista && isBallista(ballista));
    assert.equal(ballista.state.maxHp, 300);
    world.run(3);
    assert.equal(lost(foe), 120);
    world.combat.fell("f");
    world.run(9);
    assert.ok(!world.unit("ballista"));
  });

  it("the ballista takes damage like a fighter, and nothing controls it", () => {
    world.use(builder, "ballista", undefined, spot(0, 3));
    world.run(1.1);
    const ballista = world.unit("ballista")!;
    world.use(foe, "firebolt", ballista);
    world.run(3);
    assert.ok(ballista.state.hp < 300 && ballista.state.hp > 0, `${ballista.state.hp}`);
    builder.state.hp = 0;
    world.run(0.1);
    assert.ok(!world.unit("ballista"), "gone with him");
  });

  it("strikes for 150, and brings down a pillar at hand on his target, even without an enemy in reach", () => {
    place(foe, 0, 2);
    world.use(builder, "heavyBlow", foe);
    assert.equal(lost(foe), 150);
    place(foe, 0, 6);
    pillar(0, 2.5, Math.PI / 2);
    builder.cooldowns.clear();
    world.use(builder, "heavyBlow", foe);
    assert.deepEqual(world.errors, []);
    assert.ok(world.combat.raised.some((w) => w.kind === "shadow"), "it falls at once");
    world.run(1.1);
    assert.equal(lost(foe), 250);
    assert.ok(foe.has("stun"));
    assert.ok(!builder.isReady("heavyBlow", world.combat.now));
  });

  it("needs no target to strike a pillar, and says so when there is none at hand", () => {
    pillar(0, 2.5);
    world.use(builder, "heavyBlow");
    assert.ok(world.combat.raised.some((w) => w.kind === "shadow"));
    builder.cooldowns.clear();
    world.combat.clearWalls();
    world.use(builder, "heavyBlow");
    assert.deepEqual(world.errors, ["noTarget"]);
  });

  it("fells one pillar at a time, the nearest before him; a bot may too", () => {
    pillar(0, 2);
    pillar(1.5, 2.5);
    world.run(1);
    builder.targetId = null;
    assert.ok(world.combat.canUse("b", "heavyBlow"));
    world.use(builder, "heavyBlow");
    assert.equal(world.combat.raised.filter((w) => w.kind === "pillar" && !w.falling).length, 1);
  });

  it("rides the minecart through the enemies until a pillar stops it, and crashes there", () => {
    const near = world.spawn("n", "arcaniste", 1, 2, 17.5, Math.PI);
    pillar(0, 15);
    world.use(foe, "firebolt", builder);
    // Hidden by the pillar: it casts at nobody. It casts again from beside.
    place(foe, 0.3, 8);
    world.run(0.05);
    world.use(foe, "firebolt", builder);
    assert.equal(foe.state.castAbility, "firebolt");
    world.use(builder, "minecart", undefined, { angle: 0, at: null });
    world.run(0.6);
    assert.equal(builder.state.forced, "cart");
    // No control takes him out of it.
    addEffect(builder, "stun", 1, "f");
    world.run(0.8);
    assert.equal(lost(foe), 100);
    assert.ok(world.interrupts.includes("f"));
    assert.ok(Math.abs(foe.state.x - X) > 2.5, `thrown aside: ${foe.state.x - X}`);
    world.run(0.4);
    assert.equal(builder.state.forced, "");
    assert.ok(builder.state.z > Z + 12 && builder.state.z < Z + 14.1, `${builder.state.z - Z}`);
    // (It cut a cast: he keeps his feet.)
    assert.deepEqual([lost(builder), builder.has("stun")], [150, false]);
    assert.deepEqual(timed("b"), [["minecart", "cast"]]);
    // (Behind the pillar, out of sight of the crash.)
    assert.equal(lost(near), 0);
    assert.equal(world.did("minecartCrash").length, 1);
  });

  it("no cast cut on the way, the crash stuns him", () => {
    pillar(0, 8);
    world.run(0.5);
    place(foe, 0.3, 4);
    world.use(builder, "minecart", undefined, { angle: 0, at: null });
    world.run(1.6);
    assert.deepEqual([lost(foe), builder.has("stun"), timed("b")], [100, true, []]);
  });

  it("a wall raised across its way at the right moment rewards whoever raised it, not one that was there", () => {
    for (const during of [true, false]) {
      world = new World();
      builder = world.spawn("b", "batisseur", 0, 0, 0, 0, ["minecart"]);
      const mage = world.spawn("m", "arcaniste", 1, 0, 20, Math.PI, ["iceWall"]);
      const ride = () => world.use(builder, "minecart", undefined, { angle: 0, at: null });
      const wall = () => world.use(mage, "iceWall", undefined, { angle: Math.PI, at: { x: X, z: Z + 11 } });
      if (during) ride();
      else wall();
      world.run(during ? 0.3 : 1);
      if (during) wall();
      else ride();
      world.run(1.6);
      assert.ok(builder.has("stun"), "stopped there");
      assert.deepEqual(timed("m"), during ? [["iceWall", "charge"]] : []);
      assert.ok(!builder.has("snare"));
      assert.equal(world.combat.now >= (mage.cooldowns.get("iceWall") ?? 0), during);
    }
  });

  it("a Rift opened across its way can be used again at once; one that was there, not", () => {
    for (const during of [true, false]) {
      world = new World();
      builder = world.spawn("b", "batisseur", 0, 0, 0, 0, ["minecart"]);
      const knight = world.spawn("g", "gardien", 1, 6, 10, 0, ["rift"]);
      const rift = () => world.use(knight, "rift", undefined, { angle: -Math.PI / 2, at: null });
      if (!during) {
        rift();
        world.run(0.5);
      }
      world.use(builder, "minecart", undefined, { angle: 0, at: null });
      world.run(0.2);
      if (during) rift();
      world.run(1.6);
      assert.ok(builder.has("stun"), "stopped there");
      assert.deepEqual(timed("g"), during ? [["rift", "charge"]] : []);
      assert.equal(world.combat.now >= (knight.cooldowns.get("rift") ?? 0), during);
    }
  });

  it("a Rift that stops two of them gives back its own cooldown only, not the next one's", () => {
    const knight = world.spawn("g", "gardien", 1, 6, 10, 0, ["rift"]);
    const other = world.spawn("b2", "batisseur", 0, 2, -6, 0, ["minecart"]);
    place(foe, 30, 0);
    const rift = (angle: number) => world.use(knight, "rift", undefined, { angle, at: null });
    for (const rider of [builder, other]) world.use(rider, "minecart", undefined, { angle: 0, at: null });
    world.run(0.2);
    rift(-Math.PI / 2);
    while (!timed("g").length) world.run(0.05);
    rift(Math.PI / 2);
    world.run(1.5);
    assert.equal(timed("g").length, 2);
    assert.ok(world.combat.now < knight.cooldowns.get("rift")!);
  });

  it("rewards whoever stopped it even if the crash kills him", () => {
    const mage = world.spawn("m", "arcaniste", 1, 0, 20, Math.PI, ["iceWall"]);
    place(foe, 30, 0);
    builder.state.hp = 100;
    world.use(builder, "minecart", undefined, { angle: 0, at: null });
    world.run(0.3);
    world.use(mage, "iceWall", undefined, { angle: Math.PI, at: { x: X, z: Z + 11 } });
    world.run(1.6);
    assert.ok(!builder.alive);
    assert.deepEqual(timed("m"), [["iceWall", "charge"]]);
  });

  it("crashes into a wall, and stuns whoever stands there", () => {
    Object.assign(builder.state, { x: 0, z: 0 });
    place(foe, 50, 50);
    const wall = world.spawn("w", "arcaniste", 1, 0, 0);
    world.use(builder, "minecart", undefined, { angle: 0, at: null });
    world.run(0.55);
    while (builder.state.forced) {
      // (Just ahead of him, a little aside.)
      Object.assign(wall.state, { x: builder.state.x + 2.4, z: builder.state.z + 0.5 });
      world.run(DT);
    }
    assert.deepEqual([lost(wall), wall.has("stun")], [150, true]);
  });

  it("blows his smoke over a cone: weapons miss and spells reach less far", () => {
    const behind = world.spawn("h", "gardien", 1, 0, -3);
    place(foe, 1, 4);
    world.use(builder, "cigarPuff");
    assert.ok(foe.has("blinded") && foe.has("nearSight"));
    assert.ok(!behind.has("blinded"));
  });

  it("turns towards the enemy he targets to blow his smoke", () => {
    place(foe, 0, -4);
    world.use(builder, "cigarPuff", foe);
    assert.ok(foe.has("blinded"));
  });

  it("shakes the ground around him, and around his pillars", () => {
    const far = world.spawn("r", "arcaniste", 1, 3, 13, Math.PI);
    const away = world.spawn("a", "arcaniste", 1, 0, -12);
    pillar(0, 12);
    place(foe, 0, 4);
    world.use(foe, "firebolt", builder);
    world.use(builder, "tremor");
    assert.deepEqual([lost(foe), lost(far), lost(away)], [80, 80, 0]);
    assert.equal(foe.state.castAbility, "");
    assert.ok(far.has("snare"));
  });
});

describe("the Necromancer, more", () => {
  let witch: PlayerRuntime;
  let foe: PlayerRuntime;
  beforeEach(() => {
    witch = world.spawn("n", "necromancien", 1, 0, 0, 0, ["baleBolt", "blight", "consumption", "raiseDead", "baleLink"]);
    foe = world.spawn("f", "arcaniste", 0, 0, 10, Math.PI);
  });

  it("her bolt hurts more one that rots", () => {
    world.use(witch, "baleBolt", foe);
    world.run(2.2);
    assert.equal(lost(foe), 160);
    addEffect(foe, "blighted", 10, "n");
    world.use(witch, "baleBolt", foe);
    world.run(2.2);
    assert.equal(lost(foe), 380);
  });

  it("takes a quarter of the greatest life of her target in 10 s, and gives it back after 15 s", () => {
    world.use(witch, "consumption", foe);
    world.run(1.55);
    world.run(5);
    assert.equal(foe.state.maxHp, LIFE * 0.875);
    assert.equal(foe.state.hp, foe.state.maxHp);
    world.run(6);
    assert.equal(foe.state.maxHp, LIFE * 0.75);
    world.run(4.2);
    assert.deepEqual([foe.state.maxHp, foe.state.hp], [LIFE, LIFE * 0.75]);
  });

  it("its life goes back to normal for the next round when it dies of it", () => {
    world.use(witch, "consumption", foe);
    world.run(6);
    world.combat.fell("f");
    assert.equal(foe.state.maxHp, LIFE);
  });

  it("raises someone dead, of either team, as a specter that fights for her", () => {
    world.use(witch, "raiseDead");
    assert.deepEqual(world.errors, ["noDead"]);
    const other = world.spawn("o", "gardien", 0, 3, 6);
    world.combat.fell("o");
    world.use(witch, "raiseDead", foe);
    assert.deepEqual(world.errors, [], "the dead one is found without being targeted");
    world.run(1.55);
    const specter = world.unit("specter")!;
    assert.deepEqual([specter.state.team, specter.state.guise, specter.state.maxHp, specter.state.name], [1, "gardien-0", 300, "o"]);
    assert.ok(!other.alive);
    world.run(4);
    assert.ok(lost(foe) >= 100, `${lost(foe)}`);
    world.run(4.2);
    assert.ok(!world.unit("specter"));
  });

  it("is refused out of reach of the dead", () => {
    place(foe, 0, 25);
    world.combat.fell("f");
    world.use(witch, "raiseDead");
    assert.deepEqual(world.errors, ["outOfRange"]);
  });

  it("the link passes half of what strikes her, and costs her a quarter of what strikes the other", () => {
    const friend = world.spawn("g", "arcaniste", 1, 2, 0, 0, ["firebolt"]);
    const mate = world.spawn("m", "arcaniste", 0, 2, 10, Math.PI, ["firebolt"]);
    world.use(witch, "baleLink", foe);
    world.use(mate, "firebolt", witch);
    world.run(3);
    const bolt = getAbility("firebolt")!.effects.find((e) => e.type === "damage")!.amount;
    assert.deepEqual([lost(witch), lost(foe)], [bolt / 2, bolt / 2]);
    world.use(friend, "firebolt", foe);
    world.run(1.9);
    assert.deepEqual([lost(foe), lost(witch)], [bolt * 1.5, bolt / 2 + Math.round(bolt / 4)]);
  });

  it("what strikes the other costs her a quarter; the link breaks beyond 15 m", () => {
    world.use(witch, "baleLink", foe);
    witch.cooldowns.clear();
    witch.classDef.abilities.push("firebolt");
    addEffect(foe, "burning", 1, "n", { value: 100 }).ticks = { abilityId: "burn", done: 0, total: 1, kind: "damage" };
    world.run(1.1);
    assert.deepEqual([lost(foe), lost(witch)], [100, 25]);
    place(foe, 0, 16);
    world.run(0.1);
    assert.ok(!foe.has("baleLink"));
  });
});

describe("the Mirage, more", () => {
  let mirage: PlayerRuntime;
  let foe: PlayerRuntime;
  beforeEach(() => {
    mirage = world.spawn("z", "tireur", 0, 0, 0, 0, ["standingMirror", "vanish", "stunBead", "veilLeap", "ricochet", "sandTornado"]);
    foe = world.spawn("f", "arcaniste", 1, 0, 10, Math.PI);
  });

  it("vanishes for 3 s: nobody aims at her, until she acts", () => {
    world.use(mirage, "vanish");
    world.use(foe, "firebolt", mirage);
    assert.deepEqual(world.errors, ["vanished"]);
    world.run(1);
    assert.ok(mirage.has("vanished"));
    world.use(mirage, "ricochet", foe);
    assert.ok(!mirage.has("vanished"));
    mirage.cooldowns.clear();
    world.use(mirage, "vanish");
    world.run(3.05);
    assert.ok(!mirage.has("vanished"));
  });

  it("her attack holds itself back while nobody sees her, however often it is pressed, then goes on", () => {
    world.combat.setTarget("z", "f");
    world.combat.attack("z");
    world.run(0.1);
    world.use(mirage, "vanish");
    mirage.swingTimer = 0;
    for (let i = 0; i < 18; i++) {
      world.combat.attack("z");
      world.run(0.15);
    }
    assert.ok(mirage.has("vanished"));
    const before = lost(foe);
    world.run(3);
    assert.ok(lost(foe) > before);
  });

  it("a control just landed is not freed by a bolt of a player's attack already in the air; a bot's still does", () => {
    for (const bot of [false, true]) {
      mirage.state.isBot = bot;
      foe.effects = [];
      foe.state.z = Z + 14;
      world.combat.setTarget("z", "f");
      mirage.swingTimer = 0;
      mirage.state.attacking = true;
      world.run(0.1);
      world.combat["applyControl"](mirage, foe, "root", 3, "frostNova");
      assert.ok(foe.has("root"));
      mirage.state.attacking = false;
      world.run(1);
      assert.equal(foe.has("root"), !bot);
    }
  });

  it("an ability cast on an enemy turns the attack of a player on, not one refused, without a target, nor a bot's", () => {
    world.combat.setTarget("z", "f");
    foe.state.z = Z + 200;
    world.use(mirage, "ricochet", foe);
    assert.equal(world.errors.length, 1);
    assert.ok(!mirage.state.attacking, "refused");
    foe.state.z = Z + 10;
    world.use(mirage, "vanish");
    assert.ok(!mirage.state.attacking, "on herself");
    mirage.state.isBot = true;
    world.use(mirage, "ricochet", foe);
    assert.deepEqual([world.errors, mirage.state.attacking], [[], false], "a bot");
    mirage.state.isBot = false;
    mirage.cooldowns.clear();
    mirage.globalReadyAt = 0;
    world.use(mirage, "ricochet", foe);
    assert.ok(mirage.state.attacking);
    assert.equal(mirage.state.lock, "");
    const before = lost(foe);
    mirage.swingTimer = 0;
    world.run(3);
    assert.ok(lost(foe) > before);
  });

  it("the attack of a player held up waits, without setting the shot off", () => {
    world.combat.setTarget("z", "f");
    addEffect(mirage, "heldUp", 3, "f");
    world.combat.attack("z");
    world.run(2.9);
    assert.ok(mirage.has("heldUp"));
    assert.deepEqual([lost(mirage), lost(foe)], [0, 0]);
    world.run(1.5);
    assert.ok(lost(foe) > 0);
  });

  it("the attack of a player spares a rooted target until the root ends; an ability breaks it all the same", () => {
    world.combat.setTarget("z", "f");
    addEffect(foe, "root", 3, "z");
    world.combat.attack("z");
    world.run(2.9);
    assert.ok(foe.has("root"));
    assert.equal(lost(foe), 0);
    world.run(1.5);
    assert.ok(lost(foe) > 0);
    addEffect(foe, "root", 3, "z");
    world.use(mirage, "ricochet", foe);
    world.run(1);
    assert.ok(!foe.has("root"));
  });

  it("no weapon finds her meanwhile, and nobody turns towards her", () => {
    const guardian = world.spawn("g", "gardien", 1, 0, -2, 0);
    world.combat.setTarget("g", "z");
    world.combat.attack("g");
    world.run(0.1);
    const before = lost(mirage);
    world.use(mirage, "vanish");
    world.run(2.8);
    assert.equal(lost(mirage), before);
    guardian.state.facing = 2;
    world.combat.faceTarget("g");
    assert.equal(guardian.state.facing, 2);
    guardian.state.facing = 0;
    world.run(3);
    assert.ok(lost(mirage) > before, "the attack goes on once she is back");
  });

  it("a spell already under way fails on her once she is out of sight", () => {
    world.use(foe, "firebolt", mirage);
    world.run(0.5);
    world.use(mirage, "vanish");
    world.errors = [];
    world.run(1.8);
    assert.deepEqual([world.errors, lost(mirage)], [["vanished"], 0]);
  });

  it("stuns with a heavy bead", () => {
    world.use(mirage, "stunBead", foe);
    world.run(2);
    assert.deepEqual([lost(foe), foe.has("stun")], [60, true]);
  });

  it("leaps 8 m back, free of what slowed her; not rooted", () => {
    addEffect(mirage, "snare", 5, "f", { value: 0.4 });
    world.use(mirage, "veilLeap");
    world.run(0.6);
    assert.ok(Math.abs(mirage.state.z - (Z - 8)) < 0.1, `${mirage.state.z - Z}`);
    assert.ok(!mirage.has("snare"));
    mirage.cooldowns.clear();
    addEffect(mirage, "root", 5, "f");
    world.use(mirage, "veilLeap");
    assert.deepEqual(world.errors, ["rooted"]);
  });

  it("bounces from one enemy to the next, twice at most", () => {
    const second = world.spawn("g", "arcaniste", 1, 5, 12);
    const third = world.spawn("h", "arcaniste", 1, 11, 12);
    world.use(mirage, "ricochet", foe);
    world.run(1.5);
    assert.deepEqual([lost(foe), lost(second), lost(third)], [120, 80, 50]);
    assert.equal(world.did("ricochetBounce").length, 2);
  });

  it("raises a tornado that wanders on: it hurts, slows and blinds from afar", () => {
    place(foe, 0, 4);
    world.use(mirage, "sandTornado", undefined, { angle: 0, at: null });
    world.run(1.05);
    assert.equal(world.tornadoes.length, 1);
    world.run(1.5);
    assert.ok(lost(foe) >= 40 && lost(foe) <= 80, `${lost(foe)}`);
    assert.ok(foe.has("snare") && foe.has("nearSight"));
    world.run(2);
    assert.ok(world.tornadoes[0].z > Z + 8, `${world.tornadoes[0].z - Z}`);
    world.run(3);
    assert.equal(world.tornadoes.length, 0);
    assert.ok(!foe.has("snare"));
  });

  it("nobody walks through a mirror, her included; whoever stands in one walks out", () => {
    world.use(mirage, "standingMirror", undefined, spot(0, 3));
    world.combat.setInput("z", { ...NO_INPUT, up: true });
    world.run(1.5);
    const mirror = world.unit("mirror")!;
    assert.ok(distance(mirage.state, mirror.state) > 0.9 && mirage.state.z < mirror.state.z, `${mirage.state.z - Z}`);
    place(mirage, 0, 3.1);
    world.run(0.5);
    assert.ok(mirage.state.z > Z + 5);
  });
});

describe("the Nightrunner, more", () => {
  let runner: PlayerRuntime;
  let foe: PlayerRuntime;
  beforeEach(() => {
    runner = world.spawn("k", "tireur", 1, 0, 0, 0, ["poisonBolt", "handsUp", "gunButt", "wolfTrap", "thievingRaven"]);
    foe = world.spawn("f", "pretre", 0, 0, 8, Math.PI, ["firebolt", "instantHeal", "divineShield", "renew"]);
  });

  it("poisons: 150 damage in 6 s, and half the healing meanwhile", () => {
    world.use(runner, "poisonBolt", foe);
    world.run(0.7);
    assert.ok(foe.has("venom"));
    foe.state.hp = 1000;
    world.use(foe, "instantHeal");
    const healed = world.events.find((e) => e.kind === "heal")!.amount!;
    const full = getAbility("instantHeal")!.effects.find((e) => e.type === "heal")!.amount;
    assert.equal(healed, full / 2);
    world.run(6);
    assert.equal(foe.state.hp, 1000 + healed - 150);
  });

  it("holds at gunpoint: the first action costs 200 and does not happen", () => {
    world.use(runner, "handsUp", foe);
    world.use(foe, "firebolt", runner);
    assert.deepEqual([lost(foe), foe.state.castAbility, foe.has("heldUp")], [200, "", false]);
    assert.ok(foe.isReady("firebolt", world.combat.now));
    world.use(foe, "firebolt", runner);
    assert.equal(foe.state.castAbility, "firebolt", "the next one goes");
  });

  it("cuts a cast under way as it ends, and a weapon hit; nothing when it stays still", () => {
    world.use(foe, "firebolt", runner);
    world.use(runner, "handsUp", foe);
    world.run(3.05);
    assert.deepEqual([lost(foe), lost(runner)], [200, 0]);
    runner.cooldowns.clear();
    foe.swingTimer = 0;
    // (A bot: a player's attack holds itself back.)
    foe.state.isBot = true;
    world.use(runner, "handsUp", foe);
    world.combat.setTarget("f", "k");
    world.combat.attack("f");
    world.run(0.1);
    assert.equal(lost(foe), 400);
    foe.state.attacking = false;
    runner.cooldowns.clear();
    world.use(runner, "handsUp", foe);
    world.run(3.1);
    assert.deepEqual([lost(foe), foe.has("heldUp")], [400, false]);
  });

  it("pushes away with the butt of his gun, and cuts a cast", () => {
    place(foe, 0, 2);
    world.use(foe, "firebolt", runner);
    world.use(runner, "gunButt", foe);
    world.run(0.8);
    assert.equal(lost(foe), 60);
    assert.ok(Math.abs(foe.state.z - (Z + 12)) < 0.1, `${foe.state.z - Z}`);
    assert.ok(world.interrupts.includes("f"));
  });

  it("lays a trap 7.5 m away at most, however far he aims", () => {
    world.use(runner, "wolfTrap", undefined, spot(0, -12));
    assert.equal(world.traps.length, 1);
    const far = Math.hypot(world.traps[0].x - runner.state.x, world.traps[0].z - runner.state.z);
    // (Up to a metre more is let through: he may have moved since he aimed.)
    assert.ok(far >= 7.5 && far <= 8.51, `${far} m`);
  });

  it("lays traps, two at once: the first enemy to walk there is hurt and rooted", () => {
    for (const x of [-2, 0, 2]) {
      runner.globalReadyAt = 0;
      world.use(runner, "wolfTrap", undefined, spot(x, 4));
    }
    assert.deepEqual(world.traps.map((t) => Math.round(t.x - X)), [-2, 0], "no wait for the second, no third");
    assert.deepEqual(world.errors, ["trapsLaid"]);
    assert.ok(runner.isReady("wolfTrap", world.combat.now + 5), "nothing recharges while they wait");
    world.run(1);
    world.combat.setInput("f", { ...NO_INPUT, up: true });
    world.run(1);
    assert.equal(lost(foe), 60);
    assert.ok(foe.has("root"));
    assert.equal(world.traps.length, 1);
    assert.deepEqual(world.did("wolfTrapSnap").map((u) => u.targetId), ["f"]);
    runner.globalReadyAt = 0;
    world.use(runner, "wolfTrap", undefined, spot(2, 4));
    assert.equal(world.traps.length, 1, "the other is still out: none to lay until the first is back");
    assert.equal(world.errors.at(-1), "cooldown");
    world.run(15);
    world.use(runner, "wolfTrap", undefined, spot(2, 4));
    assert.equal(world.traps.length, 2, "back 15 s after it snapped");
    world.combat.fell("k");
    assert.equal(world.traps.length, 0, "gone with him");
  });

  it("keeps his second trap when the first snaps at once, and two side by side snap in turn", () => {
    world.use(runner, "wolfTrap", undefined, spot(0, 8));
    world.run(1);
    assert.ok(foe.has("root"));
    world.use(runner, "wolfTrap", undefined, spot(0, 8.2));
    assert.equal(world.traps.length, 1, "no wait for it");
    world.run(2);
    assert.deepEqual([lost(foe), world.traps.length], [60, 1], "rooted, he walks on nothing");
    world.run(6);
    assert.equal(lost(foe), 120, "free again, on the second");
  });

  it("his raven worries the target, and steals its shield as soon as it has one", () => {
    world.use(runner, "thievingRaven", foe);
    world.run(3);
    assert.ok(lost(foe) >= 50 && lost(foe) <= 75, `${lost(foe)}`);
    const before = lost(foe);
    world.use(foe, "divineShield");
    const shield = foe.getEffect("divineShield")!.value;
    world.run(0.05);
    assert.ok(!foe.has("divineShield") && !foe.has("raven"));
    assert.equal(runner.getEffect("divineShield")!.value, shield);
    world.run(3);
    assert.ok(lost(foe) - before <= 25);
  });

  it("leaves Renew alone", () => {
    addEffect(foe, "renew", 10, "f");
    world.use(runner, "thievingRaven", foe);
    world.run(2);
    assert.ok(foe.has("renew") && foe.has("raven"));
  });
});
