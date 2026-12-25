import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CLASSES, NO_INPUT, SKIRMISH_CLASSES, getAbility, isSkirmishClass, skirmishClass, skirmishClasses, type ClassId, type CombatEvent } from "@arena/shared";
import { CombatSystem } from "./CombatSystem";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { addEffect } from "./combat/effectStore";
import { bleedOf } from "./combat/targeting";
import { PlayerState } from "./state";

const DT = 1 / 20;
// Clear of the decor of the map in force.
const X = 0;
const Z = 20;

class World {
  events: CombatEvent[] = [];
  errors: string[] = [];
  combat = new CombatSystem(
    {
      broadcast: (type, message) => void (type === "combat" && this.events.push(message as CombatEvent)),
      sendTo: (_id, type, message) => void (type === "error" && this.errors.push((message as { code: string }).code)),
    },
    () => 0.99,
  );
  constructor() {
    this.combat.lastStandRule = false;
    this.combat.globalCooldown = 0;
  }
  spawn(id: string, classId: ClassId, team: number, x: number, z: number, facing = 0) {
    const classDef = classId === "lame" ? skirmishClass("lame", 1) : CLASSES[classId];
    const state = new PlayerState();
    Object.assign(state, { team, classId, x: X + x, z: Z + z, facing });
    initVitals(state, classDef);
    const player = new PlayerRuntime(id, state, classDef);
    this.combat.add(player);
    return player;
  }
  run(seconds: number) {
    for (let t = 0; t < seconds - 1e-9; t += DT) this.combat.tick(DT);
  }
  // The weapon kept at rest: only the technique counts.
  strike(caster: PlayerRuntime, abilityId: string, target?: PlayerRuntime) {
    caster.swingTimer = 1e9;
    if (target) this.combat.setTarget(caster.id, target.id);
    this.combat.useAbility(caster.id, abilityId);
  }
}

let world: World;
let blade: PlayerRuntime;
let prey: PlayerRuntime;
beforeEach(() => {
  world = new World();
  blade = world.spawn("b", "lame", 1, 0, 0);
  prey = world.spawn("p", "gardien", 0, 0, 2);
  prey.state.maxHp = prey.state.hp = 10_000;
});
const lost = () => 10_000 - prey.state.hp;

describe("the Blade in the 3v3 format", () => {
  it("is played in Dusk only, with its own bar", () => {
    assert.ok(isSkirmishClass("lame", 1));
    assert.ok(!isSkirmishClass("lame", 0));
    assert.deepEqual(skirmishClasses(0), ["gardien", "pretre", "arcaniste"]);
    assert.deepEqual(skirmishClasses(1), SKIRMISH_CLASSES);
    assert.deepEqual(skirmishClass("lame", 1).abilities, ["lacerate", "bite", "batSwarm", "bloodMoon"]);
  });
});

describe("Lacerate and its bleeds", () => {
  it("strikes, then bleeds for its whole amount", () => {
    world.strike(blade, "lacerate", prey);
    assert.equal(lost(), 100);
    world.run(6.2);
    assert.equal(lost(), 100 + 150);
    assert.ok(!prey.has("bleeding"));
  });

  it("stacks up to three times, each one renewing them all, without losing a tick", () => {
    for (let i = 0; i < 4; i++) {
      world.strike(blade, "lacerate", prey);
      assert.equal(bleedOf(blade, prey)!.value, Math.min(3, i + 1));
      assert.equal(bleedOf(blade, prey)!.view.value, Math.min(3, i + 1));
      world.run(3.5);
    }
    // One tick a second all along, whatever the renewals: 14 s, at 1, 2 then 3 bleeds of 25.
    const ticks = world.events.filter((e) => e.kind === "damage" && e.dot);
    assert.ok(ticks.length >= 13 && ticks.length <= 14, `${ticks.length} ticks`);
    assert.equal(ticks.at(-1)!.amount, 75);
  });

  it("each Blade has her own bleeds", () => {
    const other = world.spawn("b2", "lame", 1, 1, 0);
    world.strike(blade, "lacerate", prey);
    world.strike(other, "lacerate", prey);
    assert.equal(bleedOf(blade, prey)!.value, 1);
    assert.equal(bleedOf(other, prey)!.value, 1);
  });

  it("the Guard of another Guardian stops a new one, not the ones already open", () => {
    world.strike(blade, "lacerate", prey);
    const guardian = world.spawn("g", "gardien", 0, 3, 3);
    addEffect(guardian, "guardZone", 5, guardian.id);
    const before = lost();
    world.run(3.1);
    assert.ok(lost() > before, "it goes on bleeding");
    world.strike(blade, "lacerate", prey);
    assert.equal(bleedOf(blade, prey)!.value, 1, "blocked: no second bleed");
  });
});

describe("Bite", () => {
  it("is refused on a target that does not bleed from her", () => {
    world.strike(blade, "bite", prey);
    assert.equal(lost(), 0);
    assert.equal(world.errors.at(-1), "needBleed");
    assert.ok(blade.isReady("bite", world.combat.now));
  });

  it("drinks every bleed: damage and life for each", () => {
    blade.state.hp = 500;
    for (let i = 0; i < 3; i++) {
      world.strike(blade, "lacerate", prey);
      world.run(3.1);
    }
    const before = lost();
    world.strike(blade, "bite", prey);
    assert.equal(lost() - before, 360);
    assert.equal(blade.state.hp, 860);
    assert.ok(!prey.has("bleeding"));
  });

  it("a blocked bite leaves the bleeds", () => {
    world.strike(blade, "lacerate", prey);
    const guardian = world.spawn("g", "gardien", 0, 3, 3);
    addEffect(guardian, "guardZone", 5, guardian.id);
    blade.state.hp = 500;
    world.strike(blade, "bite", prey);
    assert.equal(bleedOf(blade, prey)!.value, 1);
    assert.equal(blade.state.hp, 500);
  });
});

describe("Bat Swarm", () => {
  it("makes whoever she passes through bleed once, and nobody touches her", () => {
    addEffect(blade, "root", 5, prey.id);
    addEffect(blade, "snare", 5, prey.id, { value: 0.4 });
    world.combat.setInput("b", { ...NO_INPUT, up: true });
    world.strike(blade, "batSwarm");
    assert.ok(!blade.has("root") && !blade.has("snare"));
    prey.state.facing = Math.PI;
    const from = blade.state.z;
    world.combat.setTarget("p", "b");
    world.combat.useAbility("p", "powerStrike");
    world.run(1.4);
    assert.equal(blade.state.hp, blade.state.maxHp);
    assert.equal(bleedOf(blade, prey)!.value, 1);
    // 6 m/s, 1.6 times faster.
    assert.ok(Math.abs(blade.state.z - from - 1.4 * 6 * 1.6) < 0.7, `${blade.state.z - from} m`);
    world.run(0.3);
    assert.ok(!blade.has("batSwarm"));
  });

  it("holds her other abilities back until she is whole again", () => {
    world.strike(blade, "lacerate", prey);
    world.run(3.1);
    world.strike(blade, "batSwarm");
    const before = world.events.length;
    world.combat.setTarget("b", "p");
    world.combat.useAbility("b", "lacerate");
    world.run(1);
    assert.ok(!world.events.slice(before).some((e) => e.abilityId === "lacerate" && e.kind === "damage" && !e.dot));
    world.run(1);
    assert.ok(world.events.slice(before).some((e) => e.abilityId === "lacerate" && e.kind === "damage" && !e.dot));
  });

  it("an ability pressed early in it still goes off at its end", () => {
    world.combat.globalCooldown = 0.75;
    world.strike(blade, "batSwarm");
    world.run(0.1);
    world.combat.useAbility("b", "bloodMoon");
    world.run(1.3);
    assert.ok(!blade.has("bloodMoon"));
    world.run(0.3);
    assert.ok(blade.has("bloodMoon"));
  });

  it("ends with the round", () => {
    world.strike(blade, "batSwarm");
    world.combat.stopActions();
    assert.ok(!blade.has("batSwarm"));
  });

  it("what already hurts her stops hurting meanwhile", () => {
    const dot = addEffect(blade, "burning", 10, prey.id, { value: 30 });
    dot.ticks = { abilityId: "burn", done: 0, total: 10, kind: "damage" };
    world.strike(blade, "batSwarm");
    world.run(1.4);
    assert.equal(blade.state.hp, blade.state.maxHp);
  });
});

describe("Blood Moon", () => {
  it("gives her back half of her damage, bleeds included", () => {
    blade.state.hp = 500;
    world.strike(blade, "bloodMoon");
    world.strike(blade, "lacerate", prey);
    assert.equal(blade.state.hp, 550);
    world.run(1.05);
    // (25, half rounded up.)
    assert.equal(blade.state.hp, 563);
    world.run(6);
    assert.ok(!blade.has("bloodMoon"));
  });

  it("makes her run a fifth faster", () => {
    world.strike(blade, "bloodMoon");
    prey.state.x += 30;
    const from = blade.state.z;
    world.combat.setInput("b", { ...NO_INPUT, up: true });
    world.run(1);
    assert.ok(Math.abs(blade.state.z - from - 7.2) < 0.4, `${blade.state.z - from} m`);
  });

  it("does not heal a dead Blade", () => {
    world.strike(blade, "bloodMoon");
    world.strike(blade, "lacerate", prey);
    blade.state.hp = 0;
    world.run(2);
    assert.equal(blade.state.hp, 0);
  });
});

it("every ability of the bar has its rules", () => {
  for (const id of skirmishClass("lame", 1).abilities) assert.ok(getAbility(id) && !getAbility(id)!.draft, id);
});
