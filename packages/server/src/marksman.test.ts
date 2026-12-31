import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CLASSES, NO_INPUT, getAbility, isSkirmishClass, skirmishClass, testArenaMap, useArena, type AbilityUsedEvent, type ClassId, type CombatEvent, type CooldownEvent, type GroundAim } from "@arena/shared";
import { CombatSystem, type Smoke } from "./CombatSystem";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { Summons } from "./combat/Summons";
import { addEffect } from "./combat/effectStore";
import { contractOf } from "./combat/targeting";
import { PlayerState } from "./state";

// The two Marksmen (2026-12-30, gdd-3v3.md): the Mirage and her mirrors, the Nightrunner and his prey.
const DT = 1 / 20;
const MAP = testArenaMap();
useArena(MAP);
const X = 0;
const Z = 20;
const LIFE = 10_000;

class World {
  events: CombatEvent[] = [];
  used: AbilityUsedEvent[] = [];
  errors: string[] = [];
  cooldowns: CooldownEvent[] = [];
  smokes: readonly Smoke[] = [];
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
      smokes: (smokes) => (this.smokes = smokes),
      placeMirror: (caster, at, effect) => this.summons.placeMirror(caster, at, effect),
    },
    () => 0.99,
  );
  summons = new Summons(this.combat, { addState: () => {}, removeState: () => {} });
  constructor() {
    this.combat.globalCooldown = 0;
  }
  spawn(id: string, classId: ClassId, team: number, x: number, z: number, facing = 0) {
    const classDef = classId === "tireur" || classId === "lame" ? skirmishClass(classId, team) : { ...CLASSES[classId], passives: [], abilities: ["firebolt", "heal", "lightStep"] };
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
  // A mirror there, whatever its cooldown.
  mirror(caster: PlayerRuntime, x: number, z: number) {
    caster.cooldowns.delete("standingMirror");
    this.use(caster, "standingMirror", undefined, { angle: 0, at: { x: X + x, z: Z + z } });
    return this.combat.mirrorsOf(caster).at(-1)!;
  }
}

let world: World;
const lost = (player: PlayerRuntime) => LIFE - player.state.hp;
const near = (value: number, expected: number, message?: string) => assert.ok(Math.abs(value - expected) < 0.05, `${message ?? "value"}: ${value}, expected ${expected}`);
const at = (player: PlayerRuntime, x: number, z: number) => {
  near(player.state.x, X + x, "x");
  near(player.state.z, Z + z, "z");
};

describe("the class", () => {
  it("has its own life and reach in each camp, and is played in both", () => {
    const [mirage, nightrunner] = [skirmishClass("tireur", 0), skirmishClass("tireur", 1)];
    assert.deepEqual([mirage.maxHp, mirage.autoAttack.range], [1000, 25]);
    assert.deepEqual([nightrunner.maxHp, nightrunner.autoAttack.range], [1150, 15]);
    assert.deepEqual(mirage.abilities, ["glassBead", "standingMirror", "passage", "highNoon"]);
    assert.deepEqual(nightrunner.abilities, ["buckshot", "contract", "grapple", "smokeBomb"]);
    assert.ok(isSkirmishClass("tireur", 0) && isSkirmishClass("tireur", 1));
  });
});

describe("the Mirage", () => {
  let mirage: PlayerRuntime;
  let foe: PlayerRuntime;
  beforeEach(() => {
    world = new World();
    mirage = world.spawn("m", "tireur", 0, 0, 0);
    foe = world.spawn("f", "arcaniste", 1, 0, 10, Math.PI);
  });

  it("throws her bead on the run; it lands after its flight", () => {
    world.combat.setInput("m", { ...NO_INPUT, up: true });
    world.run(0.1);
    world.use(mirage, "glassBead", foe);
    world.run(0.3);
    assert.equal(lost(foe), 0);
    world.run(0.6);
    assert.equal(lost(foe), 120);
  });

  it("throws three beads, one after the other", () => {
    world.use(mirage, "glassBead", foe);
    // (10 m at 50 m/s, after 0.4 s.)
    world.run(0.55);
    assert.equal(lost(foe), 0);
    for (const total of [40, 80, 120]) {
      world.run(0.1);
      assert.equal(lost(foe), total);
    }
  });

  it("sets a cast back only once a volley", () => {
    foe.state.castAbility = "firebolt";
    foe.state.castElapsed = 5;
    foe.state.castDuration = 100;
    world.use(mirage, "glassBead", foe);
    world.run(1);
    assert.equal(lost(foe), 120);
    assert.equal(foe.castPushbacks, 1);
  });

  it("is stopped bead by bead by umbrellas that open in the middle of the volley, for one Glint", () => {
    world.use(mirage, "glassBead", foe);
    world.run(0.65);
    assert.equal(lost(foe), 40);
    addEffect(foe, "parasol", 10, foe.id);
    world.run(1.5);
    assert.equal(lost(foe), 40);
    assert.equal(lost(mirage), 80);
    assert.equal(foe.getEffect("glint")?.value, 1);
  });

  it("has each mirror near enough shoot with her, and counts it as hers", () => {
    world.mirror(mirage, 5, 5);
    world.mirror(mirage, -5, 5);
    world.use(mirage, "glassBead", foe);
    world.run(1);
    assert.equal(lost(foe), 240);
    assert.equal(mirage.stats.damage, 240);
    assert.equal(world.used.filter((u) => u.abilityId === "mirrorRay").length, 2);
  });

  it("leaves out a mirror too far from the target", () => {
    world.mirror(mirage, 0, -8);
    world.use(mirage, "glassBead", foe);
    world.run(1);
    assert.equal(lost(foe), 120);
  });

  it("loses the ray of a mirror broken before it lands", () => {
    const mirror = world.mirror(mirage, 5, 5);
    world.use(mirage, "glassBead", foe);
    world.run(0.1);
    world.combat.fell(mirror.id);
    world.run(1);
    assert.equal(lost(foe), 120);
  });

  it("stands a mirror where she aims, 12 m away at most, and before a wall", () => {
    at(world.mirror(mirage, 3, 4), 3, 4);
    const far = world.mirror(mirage, 0, -40);
    assert.ok(Math.hypot(far.state.x - mirage.state.x, far.state.z - mirage.state.z) <= 13.01);
    // (A pillar 2 m thick, 4 m ahead of her.)
    useArena(testArenaMap({ boxes: [{ x: X, z: Z + 5, ry: 0, minX: -3, maxX: 3, minZ: -1, maxZ: 1, bottom: -5, top: 5, move: true, sight: true }] }));
    try {
      const held = world.mirror(mirage, 0, 9);
      assert.ok(held.state.z > Z + 2.5 && held.state.z < Z + 4, `held at ${held.state.z - Z} m`);
      world.combat.setTarget("m", "f");
      world.use(mirage, "passage", undefined, { angle: 0, at: { x: X, z: Z + 4 } });
      assert.ok(mirage.state.z < Z + 4);
    } finally {
      useArena(MAP);
    }
  });

  it("has two charges, each back in 7 s", () => {
    for (let i = 0; i < 3; i++) world.use(mirage, "standingMirror");
    assert.deepEqual(world.errors, ["cooldown"]);
    const told = world.cooldowns.filter((c) => c.charges);
    assert.deepEqual(told.map((c) => c.charges!.left), [1, 0]);
    near(told[0].charges!.next, 7);
    near(told[1].charges!.next, 7);
    world.run(7.1);
    world.use(mirage, "standingMirror");
    assert.deepEqual(world.errors, []);
    world.use(mirage, "standingMirror");
    assert.deepEqual(world.errors, ["cooldown"]);
    world.run(14.1);
    for (let i = 0; i < 2; i++) {
      world.use(mirage, "standingMirror");
      assert.deepEqual(world.errors, []);
    }
  });

  it("keeps two mirrors at most: the oldest breaks", () => {
    const first = world.mirror(mirage, 3, 0);
    const second = world.mirror(mirage, -3, 0);
    const third = world.mirror(mirage, 0, 3);
    assert.ok(!first.alive);
    assert.deepEqual(world.combat.mirrorsOf(mirage), [second, third]);
  });

  it("loses a mirror after 14 s, at the first blow, or when she dies", () => {
    const first = world.mirror(mirage, 3, 0);
    world.run(13.9);
    assert.ok(first.alive);
    world.run(0.2);
    assert.ok(!first.alive);
    const second = world.mirror(mirage, 3, 0);
    world.combat.setTarget("f", second.id);
    foe.swingTimer = 0;
    world.combat.toggleAttack("f");
    world.run(1.5);
    assert.ok(!second.alive);
    const third = world.mirror(mirage, 3, 0);
    world.combat.zoneDamage("m", LIFE);
    world.run(0.1);
    assert.ok(!third.alive);
  });

  it("trades places with the mirror she aims at, else with the farthest", () => {
    const close = world.mirror(mirage, 3, 0);
    const far = world.mirror(mirage, -8, 0);
    world.use(mirage, "passage");
    at(mirage, -8, 0);
    at(far, 0, 0);
    mirage.cooldowns.clear();
    world.use(mirage, "passage", undefined, { angle: 0, at: { x: X + 4, z: Z } });
    at(mirage, 3, 0);
    at(close, -8, 0);
  });

  it("leaves her mirror to whoever charges at her: it bursts on them", () => {
    const guardian = world.spawn("g", "gardien", 1, 0, 14, Math.PI);
    guardian.classDef.abilities.push("charge");
    world.mirror(mirage, -10, 0);
    world.use(guardian, "charge", mirage);
    world.run(0.45);
    assert.ok(guardian.charge);
    world.use(mirage, "passage");
    world.run(1);
    assert.equal(guardian.charge, null);
    assert.equal(lost(mirage), 0);
    assert.equal(lost(guardian), 150);
    assert.ok(guardian.has("snare"));
    assert.equal(world.combat.mirrorsOf(mirage).length, 0);
  });

  it("keeps the mirror that lures a charger until it gets there", () => {
    const guardian = world.spawn("g", "gardien", 1, 0, 14, Math.PI);
    guardian.classDef.abilities.push("charge");
    world.mirror(mirage, -10, 0);
    world.run(13.5);
    world.use(guardian, "charge", mirage);
    world.run(0.4);
    world.use(mirage, "passage");
    // (Two more meanwhile: neither its age nor its rank takes it away.)
    world.mirror(mirage, -10, 3);
    world.mirror(mirage, -10, -3);
    world.run(1);
    assert.equal(lost(guardian), 150);
    assert.equal(world.combat.mirrorsOf(mirage).length, 2);
  });

  it("is refused Passage and High Noon without a mirror, and Passage while rooted", () => {
    world.use(mirage, "passage");
    assert.deepEqual(world.errors, ["needMirror"]);
    world.use(mirage, "highNoon");
    assert.deepEqual(world.errors, ["needMirror"]);
    assert.ok(mirage.isReady("highNoon", world.combat.now));
    world.mirror(mirage, 3, 0);
    addEffect(mirage, "root", 5, "f");
    world.use(mirage, "passage");
    assert.deepEqual(world.errors, ["rooted"]);
  });

  it("bursts all her mirrors: the damage adds up, the slow does not", () => {
    const aside = world.spawn("g", "arcaniste", 1, 0, 20);
    world.mirror(mirage, 2, 10);
    world.mirror(mirage, -2, 10);
    world.use(mirage, "highNoon");
    assert.equal(lost(foe), 300);
    assert.equal(lost(aside), 0);
    assert.equal(foe.effects.filter((e) => e.kind === "snare").length, 1);
    near(foe.getEffect("snare")!.value, 0.4);
    near(foe.getEffect("snare")!.remaining, 3);
    assert.equal(world.combat.mirrorsOf(mirage).length, 0);
  });

  it("gives the Dawn Blade one Glint a volley and one a burst, whatever the mirrors, and breaks those whose light is sent back", () => {
    // (No Blade faces a Mirage of her own camp in the game: the umbrellas are put in the hands of the other camp here.)
    addEffect(foe, "parasol", 10, foe.id);
    const [a, b] = [world.mirror(mirage, 2, 4), world.mirror(mirage, -2, 4)];
    world.use(mirage, "glassBead", foe);
    world.run(1.5);
    assert.equal(lost(foe), 0);
    assert.equal(foe.getEffect("glint")?.value, 1);
    assert.equal(lost(mirage), 120);
    assert.ok(!a.alive && !b.alive);
    world.mirror(mirage, 1, 8);
    world.mirror(mirage, -1, 8);
    world.use(mirage, "highNoon");
    assert.equal(lost(foe), 0);
    assert.equal(foe.getEffect("glint")?.value, 2);
    world.run(0.1);
    assert.equal(lost(mirage), 420);
  });

  it("does nothing to a Blade scattered into bats", () => {
    world.mirror(mirage, 2, 10);
    addEffect(foe, "batSwarm", 10, foe.id);
    world.use(mirage, "highNoon");
    assert.equal(lost(foe), 0);
  });
});

describe("the Nightrunner", () => {
  let knave: PlayerRuntime;
  let foe: PlayerRuntime;
  beforeEach(() => {
    world = new World();
    knave = world.spawn("k", "tireur", 1, 0, 0);
    foe = world.spawn("f", "arcaniste", 0, 0, 10, Math.PI);
  });
  const move = (player: PlayerRuntime, x: number, z: number) => Object.assign(player.state, { x: X + x, z: Z + z });
  const reload = () => knave.cooldowns.clear();

  it("fires harder from close by", () => {
    for (const [away, damage] of [[2, 200], [5, 200], [10, 145], [15, 90]]) {
      reload();
      foe.state.hp = LIFE;
      move(foe, 0, away);
      world.use(knave, "buckshot", foe);
      assert.equal(lost(foe), damage, `at ${away} m`);
    }
    reload();
    move(foe, 0, 15.5);
    world.use(knave, "buckshot", foe);
    assert.deepEqual(world.errors, ["outOfRange"]);
  });

  it("makes his prey pay a fifth of what his whole team took from it", () => {
    const ally = world.spawn("a", "arcaniste", 1, 3, 0);
    world.use(knave, "contract", foe);
    move(foe, 0, 5);
    world.use(knave, "buckshot", foe);
    ally.swingTimer = 0;
    world.combat.setTarget("a", "f");
    world.combat.toggleAttack("a");
    world.run(1);
    world.combat.toggleAttack("a");
    assert.equal(lost(foe), 240);
    near(contractOf(knave, foe)!.value, 48);
    world.run(4.9);
    assert.equal(lost(foe), 240);
    world.run(0.2);
    assert.equal(lost(foe), 288);
    assert.equal(contractOf(knave, foe), undefined);
    assert.equal(world.events.filter((e) => e.abilityId === "contract" && e.kind === "damage").length, 1);
  });

  it("does not count what a shield absorbed", () => {
    world.use(knave, "contract", foe);
    addEffect(foe, "divineShield", 5, "f", { value: 100 });
    move(foe, 0, 5);
    world.use(knave, "buckshot", foe);
    near(contractOf(knave, foe)!.value, 20);
  });

  it("holds one prey at a time: the one before pays at once", () => {
    const other = world.spawn("g", "arcaniste", 0, 3, 5);
    move(foe, 0, 5);
    world.use(knave, "contract", foe);
    world.use(knave, "buckshot", foe);
    reload();
    world.use(knave, "contract", other);
    assert.equal(lost(foe), 240);
    assert.equal(contractOf(knave, foe), undefined);
    assert.ok(contractOf(knave, other));
  });

  it("can kill with it, and drops it when he dies or when the prey does", () => {
    move(foe, 0, 5);
    world.use(knave, "contract", foe);
    world.use(knave, "buckshot", foe);
    foe.state.hp = 20;
    world.run(6.1);
    assert.ok(!foe.alive);
    assert.equal(knave.stats.kills, 1);
    const other = world.spawn("g", "arcaniste", 0, 0, 5);
    reload();
    world.use(knave, "contract", other);
    world.combat.zoneDamage("k", LIFE);
    assert.equal(contractOf(knave, other), undefined);
  });

  it("does not sign on a summoned creature", () => {
    const mirage = world.spawn("m", "tireur", 0, 5, 5);
    const mirror = world.mirror(mirage, 0, 5);
    world.use(knave, "contract", mirror);
    assert.deepEqual(world.errors, ["summoned"]);
  });

  it("hooks an enemy or an ally, sooner again on his prey", () => {
    const ally = world.spawn("a", "arcaniste", 1, 0, -10);
    world.use(knave, "grapple", ally);
    world.run(0.6);
    at(knave, 0, -8.5);
    near(knave.cooldowns.get("grapple")! - world.combat.now, 9.4);
    reload();
    move(knave, 0, 0);
    world.use(knave, "contract", foe);
    world.use(knave, "grapple", foe);
    near(knave.cooldowns.get("grapple")! - world.combat.now, 5);
    world.run(0.6);
    at(knave, 0, 8.5);
  });

  it("hides enemies from each other in his smoke, for both teams, but neither allies nor his prey from him", () => {
    const ally = world.spawn("a", "arcaniste", 1, 0, -10);
    world.use(knave, "smokeBomb");
    assert.equal(world.smokes.length, 1);
    // Through it, into it, out of it.
    for (const [caster, target] of [[ally, foe], [foe, ally], [foe, knave]]) {
      world.use(caster, "firebolt", target);
      assert.deepEqual(world.errors, ["smoke"]);
    }
    world.use(knave, "buckshot", foe);
    assert.deepEqual(world.errors, ["smoke"]);
    addEffect(foe, "contract", 6, "k", { perSource: true });
    world.use(knave, "buckshot", foe);
    assert.deepEqual(world.errors, []);
    // Healing oneself, and at arm's length.
    assert.ok(world.combat.canUse("a", "heal"));
    // An ally on the other side, or in the cloud: heals go through.
    const [priest, hurt] = [world.spawn("p", "pretre", 1, 0, -9), world.spawn("h", "lame", 1, 0, 8)];
    for (const target of [hurt, knave]) {
      priest.cooldowns.clear();
      target.state.hp = 300;
      world.use(priest, "heal", target);
      world.run(getAbility("heal")!.castTime + 0.1);
      assert.deepEqual(world.errors, []);
      assert.ok(target.state.hp > 300);
    }
    move(foe, 0, 2.5);
    foe.cooldowns.clear();
    world.use(foe, "firebolt", knave);
    assert.deepEqual(world.errors, []);
  });

  it("stops the basic attack and the end of a cast through his smoke, until it clears", () => {
    foe.swingTimer = 0;
    world.combat.setTarget("f", "k");
    world.use(knave, "smokeBomb");
    world.combat.toggleAttack("f");
    world.run(3.9);
    assert.equal(lost(knave), 0);
    assert.equal(world.smokes.length, 1);
    world.run(1.2);
    assert.equal(lost(knave), 40);
    assert.equal(world.smokes.length, 0);
    world.combat.toggleAttack("f");
    reload();
    world.use(foe, "firebolt", knave);
    assert.ok(foe.state.castAbility);
    world.use(knave, "smokeBomb");
    world.run(getAbility("firebolt")!.castTime + 1.5);
    assert.equal(lost(knave), 40);
    assert.deepEqual(world.errors, ["smoke"]);
  });

  it("gives nothing to bats for a cast his smoke stopped", () => {
    const blade = world.spawn("b", "lame", 1, 0, -5);
    world.use(foe, "firebolt", blade);
    world.use(knave, "smokeBomb");
    world.run(getAbility("firebolt")!.castTime - 0.3);
    world.use(blade, "batSwarm");
    world.run(0.5);
    assert.equal(foe.state.castAbility, "");
    assert.equal(world.events.filter((e) => e.kind === "wellTimed").length, 0);
  });

  it("clears with the round", () => {
    world.use(knave, "smokeBomb");
    world.combat.clearWalls();
    assert.equal(world.smokes.length, 0);
  });

  it("is stopped by the umbrellas of the Dawn Blade: her Glint, his shot sent back, no Contract", () => {
    const blade = world.spawn("b", "lame", 0, 0, 5, Math.PI);
    addEffect(blade, "parasol", 10, "b");
    world.use(knave, "contract", blade);
    assert.equal(contractOf(knave, blade), undefined);
    world.use(knave, "buckshot", blade);
    world.run(0.2);
    assert.equal(lost(blade), 0);
    assert.equal(lost(knave), 200);
    assert.equal(blade.getEffect("glint")?.value, 2);
  });
});
