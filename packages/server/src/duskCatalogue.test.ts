import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CLASSES, distance, getAbility, idleAbilities, skirmishCatalogue, skirmishClass, testArenaMap, useArena, validBar, type ClassId, type CombatEvent, type EffectKind } from "@arena/shared";
import { CombatSystem } from "./CombatSystem";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { addEffect } from "./combat/effectStore";
import { bleedOf } from "./combat/targeting";
import { PlayerState } from "./state";

// The four abilities the Dusk Blade may take on top of her starter bar (2026-12-30).
const DT = 1 / 20;
useArena(testArenaMap());
const X = 0;
const Z = 20;
const BAR = ["stalk", "bloodPact", "openWound", "bloodCall"];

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
    this.combat.globalCooldown = 0;
  }
  spawn(id: string, classId: ClassId, team: number, x: number, z: number, facing = 0, bar?: string[]) {
    const classDef = classId === "lame" ? skirmishClass("lame", team, bar) : CLASSES[classId];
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
  use(caster: PlayerRuntime, abilityId: string, target: PlayerRuntime) {
    caster.swingTimer = 1e9;
    this.combat.setTarget(caster.id, target.id);
    this.combat.useAbility(caster.id, abilityId);
  }
}

let world: World;
let blade: PlayerRuntime;
let prey: PlayerRuntime;
beforeEach(() => {
  world = new World();
  blade = world.spawn("b", "lame", 1, 0, 0, 0, BAR);
  prey = world.spawn("p", "arcaniste", 0, 0, 8, Math.PI);
  prey.state.maxHp = prey.state.hp = 10_000;
});
// An ice wall across the way, z meters in front of her.
const raiseWall = (z: number) => {
  const mage = world.spawn("m", "arcaniste", 1, 0, 2);
  const wall = getAbility("iceWall")!.effects.find((e) => e.type === "iceWall")!;
  mage.aim = { angle: 0, at: { x: X, z: Z + z } };
  (world.combat as unknown as { raiseWall(caster: PlayerRuntime, effect: unknown): void }).raiseWall(mage, wall);
  assert.equal(world.combat.walls.length, 1);
};
const lost = () => 10_000 - prey.state.hp;
const bleeding = (count = 1) => {
  const effect = addEffect(prey, "bleeding", 6, blade.id, { value: count, perSource: true });
  effect.ticks = { abilityId: "lacerate", done: 0, total: 6, kind: "damage", amount: 25 * count };
};

describe("Blood Pact", () => {
  it("costs 100 life and opens a bleed from afar, three at most", () => {
    world.use(blade, "bloodPact", prey);
    assert.equal(blade.state.hp, blade.state.maxHp - 100);
    assert.equal(bleedOf(blade, prey)!.value, 1);
    world.run(6.2);
    assert.equal(lost(), 150);
    bleeding(3);
    world.run(3);
    world.use(blade, "bloodPact", prey);
    assert.equal(bleedOf(blade, prey)!.value, 3);
  });

  it("never kills her, and no shield pays for her", () => {
    blade.state.hp = 40;
    addEffect(blade, "divineShield", 6, blade.id, { value: 350 });
    world.use(blade, "bloodPact", prey);
    assert.equal(blade.state.hp, 1);
    assert.equal(blade.getEffect("divineShield")!.value, 350);
    assert.equal(bleedOf(blade, prey)!.value, 1);
  });

  it("costs nothing when it is refused", () => {
    prey.state.z += 10;
    world.use(blade, "bloodPact", prey);
    assert.equal(world.errors.at(-1), "outOfRange");
    assert.equal(blade.state.hp, blade.state.maxHp);
  });

  it("is refused on an idol, which does not bleed", () => {
    prey.state.classId = "idol";
    world.use(blade, "bloodPact", prey);
    assert.equal(world.errors.at(-1), "summoned");
    assert.equal(blade.state.hp, blade.state.maxHp);
  });

  it("the umbrellas stop the bleeds, not the price", () => {
    const dawn = world.spawn("d", "lame", 0, 0, 5, Math.PI);
    addEffect(dawn, "parasol", 1.5, dawn.id);
    world.use(blade, "bloodPact", dawn);
    assert.equal(bleedOf(blade, dawn), undefined);
    assert.ok(dawn.has("glint"));
    assert.equal(blade.state.hp, blade.state.maxHp - 100);
  });
});

describe("Stalk", () => {
  it("comes out behind a bleeding enemy, facing its back, and strikes; the bleeds stay", () => {
    bleeding(2);
    world.use(blade, "stalk", prey);
    // The prey looked at her: its back is further away.
    assert.ok(Math.abs(blade.state.z - (Z + 9.5)) < 0.05, `${blade.state.z - Z}`);
    assert.ok(Math.abs(Math.abs(blade.state.facing) - Math.PI) < 0.01);
    assert.ok(blade.state.attacking);
    assert.equal(bleedOf(blade, prey)!.value, 2);
    assert.equal(lost(), 0);
  });

  it("is refused without a bleed of hers, too far, or rooted", () => {
    world.use(blade, "stalk", prey);
    assert.equal(world.errors.at(-1), "needBleed");
    bleeding();
    addEffect(blade, "root", 5, prey.id);
    world.use(blade, "stalk", prey);
    assert.equal(world.errors.at(-1), "rooted");
    blade.effects.length = 0;
    prey.state.z += 8;
    world.use(blade, "stalk", prey);
    assert.equal(world.errors.at(-1), "outOfRange");
    assert.equal(blade.state.z, Z);
  });

  it("is not stopped by the umbrellas: it does nothing to their bearer", () => {
    const dawn = world.spawn("d", "lame", 0, 0, 5, Math.PI);
    addEffect(dawn, "bleeding", 6, blade.id, { value: 1, perSource: true });
    addEffect(dawn, "parasol", 1.5, dawn.id);
    world.use(blade, "stalk", dawn);
    assert.ok(blade.state.z > dawn.state.z);
    assert.ok(!dawn.has("glint"));
  });

  it("does not come out across an ice wall at the prey's back", () => {
    raiseWall(9.3);
    prey.state.z = Z + 8;
    bleeding();
    world.use(blade, "stalk", prey);
    assert.ok(blade.state.z < Z + 9.3, `${blade.state.z - Z}`);
    assert.ok(distance(blade.state, prey.state) >= 1, `${distance(blade.state, prey.state)}`);
  });
});

describe("Open Wound", () => {
  it("strikes, then halves the heals for 5 s", () => {
    prey.state.z = Z + 2;
    const priest = world.spawn("h", "pretre", 0, 4, 6);
    world.use(blade, "openWound", prey);
    assert.equal(lost(), 100);
    const heal = () => (world.combat as unknown as { heal(a: PlayerRuntime, b: PlayerRuntime, n: number, id: string): void }).heal(priest, prey, 40, "heal");
    heal();
    assert.equal(lost(), 80);
    world.run(5.1);
    assert.ok(!prey.has("openWound"));
    heal();
    assert.equal(lost(), 40);
  });

  it("does not add up with Gangrene", () => {
    prey.state.hp = 5000;
    for (const kind of ["gangrene", "openWound"] as EffectKind[]) addEffect(prey, kind, 5, blade.id);
    (world.combat as unknown as { heal(a: PlayerRuntime, b: PlayerRuntime, n: number, id: string): void }).heal(prey, prey, 100, "heal");
    assert.equal(prey.state.hp, 5050);
  });

  it("blocked, it opens nothing", () => {
    prey.state.z = Z + 2;
    const guardian = world.spawn("g", "gardien", 0, 3, 3);
    addEffect(guardian, "guardZone", 5, guardian.id);
    world.use(blade, "openWound", prey);
    assert.equal(lost(), 0);
    assert.ok(!prey.has("openWound"));
  });
});

describe("Call of Blood", () => {
  it("hauls a bleeding enemy to her and stops its cast; the bleeds stay", () => {
    bleeding(3);
    world.combat.setTarget(prey.id, blade.id);
    world.combat.useAbility(prey.id, "firebolt");
    assert.equal(prey.state.castAbility, "firebolt");
    world.use(blade, "bloodCall", prey);
    world.run(0.3);
    assert.equal(prey.state.castAbility, "");
    world.run(0.5);
    assert.ok(Math.abs(distance(blade.state, prey.state) - 1.5) < 0.1, `${distance(blade.state, prey.state)}`);
    assert.equal(bleedOf(blade, prey)!.value, 3);
    assert.equal(prey.state.forced, "");
  });

  it("stops the cast of a prey already against her", () => {
    prey.state.z = Z + 1.5;
    bleeding();
    world.combat.setTarget(prey.id, blade.id);
    world.combat.useAbility(prey.id, "firebolt");
    world.use(blade, "bloodCall", prey);
    world.run(0.3);
    assert.equal(prey.state.castAbility, "");
    assert.equal(prey.state.z, Z + 1.5);
  });

  it("hauls over an ice wall", () => {
    raiseWall(4);
    bleeding();
    world.use(blade, "bloodCall", prey);
    world.run(0.8);
    assert.ok(Math.abs(distance(blade.state, prey.state) - 1.5) < 0.1, `${distance(blade.state, prey.state)}`);
  });

  it("lets go of a prey that dies before its blood arrives", () => {
    bleeding();
    world.use(blade, "bloodCall", prey);
    prey.state.hp = 0;
    world.run(0.8);
    assert.equal(prey.state.forced, "");
    assert.equal(prey.state.z, Z + 8);
  });

  it("is refused without a bleed of hers; the umbrellas stop it", () => {
    world.use(blade, "bloodCall", prey);
    assert.equal(world.errors.at(-1), "needBleed");
    const dawn = world.spawn("d", "lame", 0, 0, 5, Math.PI);
    addEffect(dawn, "bleeding", 6, blade.id, { value: 1, perSource: true });
    addEffect(dawn, "parasol", 1.5, dawn.id);
    world.use(blade, "bloodCall", dawn);
    world.run(0.7);
    assert.equal(dawn.state.z, Z + 5);
  });
});

it("the catalogue: eight abilities, a bar that opens no bleed is said to be lame", () => {
  assert.equal(skirmishCatalogue("lame", 1).length, 8);
  assert.ok(!skirmishCatalogue("lame", 0).includes("stalk"));
  assert.ok(validBar(BAR, "lame", 1));
  assert.deepEqual(idleAbilities(BAR).bleed, []);
  assert.deepEqual(idleAbilities(["bite", "openWound", "bloodMoon", "stalk"]).bleed, ["bite", "stalk"]);
  for (const id of skirmishCatalogue("lame", 1)) assert.ok(getAbility(id) && !getAbility(id)!.draft, id);
});
