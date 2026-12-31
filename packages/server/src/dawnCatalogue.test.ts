import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CLASSES, GLINT_DURATION, NO_INPUT, idleAbilities, shelterEntry, skirmishCatalogue, skirmishClass, testArenaMap, useArena, validBar, type ClassId, type CombatEvent, type UmbrellaThrown } from "@arena/shared";
import { CombatSystem, type Shelter } from "./CombatSystem";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { addEffect } from "./combat/effectStore";
import { PlayerState } from "./state";

// The four abilities the Dawn Blade may take on top of her starter bar (2026-12-30).
const DT = 1 / 20;
useArena(testArenaMap());
const X = 0;
const Z = 20;
const BAR = ["thrownParasol", "backlight", "plantedParasol", "daybreak"];

class World {
  events: CombatEvent[] = [];
  errors: string[] = [];
  thrown: UmbrellaThrown[] = [];
  shelters: readonly Shelter[] = [];
  combat = new CombatSystem(
    {
      broadcast: (type, message) => {
        if (type === "combat") this.events.push(message as CombatEvent);
        if (type === "umbrella") this.thrown.push(message as UmbrellaThrown);
      },
      sendTo: (_id, type, message) => void (type === "error" && this.errors.push((message as { code: string }).code)),
      shelters: (shelters) => (this.shelters = shelters),
    },
    () => 0.99,
  );
  constructor() {
    this.combat.globalCooldown = 0;
  }
  spawn(id: string, classId: ClassId, team: number, x: number, z: number, facing = 0, bar?: string[]) {
    const classDef = classId === "lame" ? skirmishClass("lame", team, bar) : { ...CLASSES[classId], passives: [], abilities: [...CLASSES[classId].abilities, "firebolt", "toad", "smite"] };
    const state = new PlayerState();
    Object.assign(state, { team, classId, x: X + x, z: Z + z, facing });
    initVitals(state, classDef);
    state.maxHp = state.hp = 10_000;
    const player = new PlayerRuntime(id, state, classDef);
    this.combat.add(player);
    return player;
  }
  run(seconds: number) {
    for (let t = 0; t < seconds - 1e-9; t += DT) this.combat.tick(DT);
  }
  use(caster: PlayerRuntime, abilityId: string, target?: PlayerRuntime, angle?: number) {
    caster.swingTimer = 1e9;
    if (target) this.combat.setTarget(caster.id, target.id);
    this.combat.useAbility(caster.id, abilityId, false, angle === undefined ? null : { angle, at: null });
  }
  kinds(kind: string) {
    return this.events.filter((e) => e.kind === kind);
  }
}

let world: World;
let blade: PlayerRuntime;
let foe: PlayerRuntime;
beforeEach(() => {
  world = new World();
  blade = world.spawn("b", "lame", 0, 0, 0, 0, BAR);
  foe = world.spawn("f", "arcaniste", 1, 0, 8, Math.PI);
});
const lost = (player: PlayerRuntime) => 10_000 - player.state.hp;
const glints = () => blade.getEffect("glint")?.value ?? 0;
const give = (count: number) => addEffect(blade, "glint", GLINT_DURATION, blade.id, { value: count });

describe("the catalogue of the Dawn Blade", () => {
  it("has her four more abilities, for the Dawn only", () => {
    assert.deepEqual(skirmishCatalogue("lame", 0).slice(4), BAR);
    assert.deepEqual(validBar(BAR, "lame", 0), BAR);
    assert.equal(validBar(BAR, "lame", 1), null);
  });

  it("names the abilities that would lack a Glint", () => {
    assert.deepEqual(idleAbilities(["sunstroke", "daybreak", "soar", "backlight"]), { bleed: [], glint: ["sunstroke", "daybreak"] });
    for (const source of ["thrust", "parasol", "thrownParasol"]) assert.deepEqual(idleAbilities([source, "sunstroke", "daybreak", "soar"]).glint, []);
  });
});

describe("Thrown Parasol", () => {
  it("strikes going, then coming back", () => {
    world.use(blade, "thrownParasol", undefined, 0);
    world.run(0.25 + 8 / 18 + 0.1);
    assert.equal(lost(foe), 100);
    world.run(1.5);
    assert.equal(lost(foe), 200);
    world.run(2);
    assert.equal(lost(foe), 200);
  });

  it("goes where it is aimed, not at her target", () => {
    const aside = world.spawn("a", "pretre", 1, 8, 0, 0);
    world.use(blade, "thrownParasol", foe, Math.PI / 2);
    world.run(2);
    assert.equal(lost(foe), 0);
    assert.equal(lost(aside), 200);
    assert.equal(world.thrown.length, 1);
    assert.ok(Math.abs(world.thrown[0].angle - Math.PI / 2) < 1e-6);
  });

  it("strikes everyone on its way, no further than twelve meters", () => {
    const second = world.spawn("s", "pretre", 1, 0.5, 5, 0);
    const far = world.spawn("r", "pretre", 1, 0, 14, 0);
    const ally = world.spawn("y", "pretre", 0, 0, 4, 0);
    world.use(blade, "thrownParasol", undefined, 0);
    world.run(2);
    assert.deepEqual([foe, second, far, ally].map(lost), [200, 200, 0, 0]);
  });

  it("comes back to where she is by then", () => {
    foe.state.x = X + 6;
    foe.state.z = Z + 6;
    world.use(blade, "thrownParasol", undefined, 0);
    world.run(0.25 + DT);
    // (She has gone to the side meanwhile: the umbrella crosses the enemy on its way back only.)
    blade.state.x = X + 12;
    blade.state.z = Z;
    world.run(2);
    assert.equal(lost(foe), 100);
  });

  it("gives one Glint for each enemy caught in the act, whatever it strikes", () => {
    const calm = world.spawn("c", "pretre", 1, 0, 5, 0);
    foe.state.castAbility = "firebolt";
    foe.state.castDuration = 60;
    world.use(blade, "thrownParasol", undefined, 0);
    world.run(2);
    assert.equal(lost(calm), 200);
    assert.equal(glints(), 1);
  });

  it("falls with her, and needs her weapons", () => {
    world.use(blade, "thrownParasol", undefined, 0);
    world.run(0.3);
    blade.state.hp = 0;
    world.run(2);
    assert.equal(lost(foe), 0);
    blade.state.hp = 100;
    blade.cooldowns.clear();
    addEffect(blade, "disarmed", 4, foe.id);
    world.use(blade, "thrownParasol", undefined, 0);
    assert.equal(world.errors.at(-1), "disarmed");
  });

  it("turns back at a wall, and strikes nobody behind it", () => {
    // (Between them, 4 m from her.)
    useArena(testArenaMap({ boxes: [{ x: X, z: Z + 4.5, ry: 0, minX: -4, maxX: 4, minZ: -0.5, maxZ: 0.5, bottom: 0, top: 5, move: true, sight: true }] }));
    try {
      world.use(blade, "thrownParasol", undefined, 0);
      world.run(2);
      assert.ok(world.thrown[0].reach < 5, `reach ${world.thrown[0].reach}`);
      assert.equal(lost(foe), 0);
    } finally {
      useArena(testArenaMap());
    }
  });

  it("is not thrown by a Blade dazzled before it leaves her hand", () => {
    world.use(blade, "thrownParasol", undefined, 0);
    addEffect(blade, "stun", 2, foe.id);
    world.run(2);
    assert.equal(world.thrown.length, 0);
    assert.equal(lost(foe), 0);
  });

  it("gets no Glint from a creature summoned, and is gone at the end of the round", () => {
    foe.owner = "someone";
    foe.lastStrikeAt = world.combat.now;
    world.use(blade, "thrownParasol", undefined, 0);
    world.run(0.9);
    assert.equal(lost(foe), 100);
    assert.equal(glints(), 0);
    world.combat.clearWalls();
    world.run(1);
    assert.equal(lost(foe), 100);
  });

  it("leaves a swarm of bats alone, that makes her bleed for it", () => {
    const dusk = world.spawn("d", "lame", 1, 0, 4, Math.PI);
    foe.state.x = X + 20;
    world.use(blade, "thrownParasol", undefined, 0);
    world.use(dusk, "batSwarm");
    world.run(1);
    assert.equal(lost(dusk), 0);
    assert.ok(blade.has("bleeding"));
  });
});

describe("Backlight", () => {
  it("stops the cast, then neither blow nor spell for two seconds, but lets it walk", () => {
    world.use(foe, "firebolt", blade);
    assert.equal(foe.state.castAbility, "firebolt");
    world.use(blade, "backlight", foe);
    assert.equal(foe.state.castAbility, "");
    world.use(foe, "firebolt", blade);
    assert.equal(world.errors.at(-1), "pacified");
    foe.input = { ...NO_INPUT, up: true };
    const z = foe.state.z;
    world.run(0.5);
    assert.notEqual(foe.state.z, z);
    foe.input = NO_INPUT;
    world.run(1.6);
    assert.ok(!foe.has("pacified"));
  });

  it("reaches ten meters, and stops a Charge", () => {
    foe.state.z = Z + 10.5;
    world.use(blade, "backlight", foe);
    assert.equal(world.errors.at(-1), "outOfRange");
    const guardian = world.spawn("g", "gardien", 1, 9, 9, 0);
    guardian.charge = { targetId: blade.id, startedAt: 0, elapsed: 0, stuck: 0, damage: 100, stun: 3 };
    guardian.state.x = X + 6;
    guardian.state.z = Z + 6;
    world.use(blade, "backlight", guardian);
    assert.equal(guardian.charge, null);
  });
});

describe("Backlight, again and again", () => {
  it("holds half as long each time, then the target is immune", () => {
    const held: number[] = [];
    for (let i = 0; i < 4; i++) {
      blade.cooldowns.clear();
      world.use(blade, "backlight", foe);
      held.push(foe.getEffect("pacified")?.remaining ?? 0);
      world.run(2.1);
    }
    assert.deepEqual(held, [2, 1, 0.5, 0]);
    assert.equal(world.kinds("immune").length, 1);
  });
});

describe("Planted Parasol", () => {
  // The Arcanist shoots its basic bolt at a target.
  const shoot = (target: PlayerRuntime) => {
    world.combat.setTarget(foe.id, target.id);
    foe.state.attacking = true;
    foe.swingTimer = 0;
    world.run(DT);
    foe.state.attacking = false;
  };

  it("stops the bolts and the Fireball from outside, for her and her allies, for four seconds", () => {
    const ally = world.spawn("a", "pretre", 0, 2, 0, 0);
    world.use(blade, "plantedParasol");
    assert.equal(world.shelters.length, 1);
    shoot(ally);
    world.run(1);
    assert.equal(lost(ally), 0);
    assert.deepEqual(world.kinds("sheltered").map((e) => [e.sourceId, e.targetId, e.abilityId]), [["f", "a", "auto"]]);
    world.use(foe, "firebolt", blade);
    foe.state.castElapsed = foe.state.castDuration;
    world.run(1);
    assert.equal(lost(blade), 0);
    assert.equal(world.kinds("sheltered").at(-1)!.abilityId, "firebolt");
    world.run(2);
    assert.equal(world.shelters.length, 0);
    shoot(blade);
    world.run(1);
    assert.ok(lost(blade) > 0);
  });

  it("lets an enemy inside shoot, and her side shoot out", () => {
    foe.state.z = Z + 3;
    const priest = world.spawn("p", "pretre", 0, 1, 0, 0);
    world.use(blade, "plantedParasol");
    shoot(blade);
    world.run(1);
    assert.ok(lost(blade) > 0);
    foe.state.z = Z + 8;
    world.combat.setTarget(priest.id, foe.id);
    priest.state.attacking = true;
    world.run(1);
    assert.ok(lost(foe) > 0);
  });

  it("stops what crosses the zone towards an ally behind it", () => {
    const behind = world.spawn("a", "pretre", 0, 0, -7, 0);
    world.use(blade, "plantedParasol");
    shoot(behind);
    world.run(1.5);
    assert.equal(lost(behind), 0);
  });

  it("lets the projectiles of her own side in", () => {
    const priest = world.spawn("p", "pretre", 0, 0, -9, 0);
    foe.state.z = Z + 2;
    world.use(blade, "plantedParasol");
    world.combat.setTarget(priest.id, foe.id);
    priest.state.attacking = true;
    world.run(1.2);
    assert.ok(lost(foe) > 0);
  });

  it("does not stop what does not fly", () => {
    const priest = world.spawn("p", "pretre", 1, 0, 8, Math.PI);
    world.use(blade, "plantedParasol");
    world.use(priest, "smite", blade);
    priest.state.castElapsed = priest.state.castDuration;
    world.run(1);
    assert.ok(lost(blade) > 0);
  });

  it("stays where it was planted, and goes at the end of the round", () => {
    world.use(blade, "plantedParasol");
    blade.state.z = Z - 9;
    shoot(blade);
    world.run(1);
    // (A step before her.)
    assert.ok(Math.abs(world.shelters[0].z - Z - 1.2) < 1e-6);
    // (Behind it from there: the bolt had to cross the zone.)
    assert.equal(lost(blade), 0);
    world.combat.clearWalls();
    assert.equal(world.shelters.length, 0);
  });

  it("stands a step before her, whichever way she faces, or closer if a wall is there", () => {
    blade.state.facing = Math.PI / 2;
    world.use(blade, "plantedParasol");
    assert.ok(Math.abs(world.shelters[0].x - X - 1.2) < 1e-6 && Math.abs(world.shelters[0].z - Z) < 1e-6);
    world.combat.clearWalls();
    blade.cooldowns.clear();
    useArena(testArenaMap({ boxes: [{ x: X + 1.2, z: Z, ry: 0, minX: -0.5, maxX: 0.5, minZ: -4, maxZ: 4, bottom: 0, top: 5, move: true, sight: true }] }));
    try {
      world.use(blade, "plantedParasol");
      assert.ok(world.shelters[0].x - X < 0.7, `${world.shelters[0].x - X}`);
    } finally {
      useArena(testArenaMap());
    }
  });

  it("is only run into from outside", () => {
    const zone = { x: 0, z: 0, radius: 4 };
    assert.equal(shelterEntry({ x: 0, z: 10 }, { x: 0, z: 0 }, zone), 0.6);
    assert.equal(shelterEntry({ x: 0, z: 3 }, { x: 0, z: -9 }, zone), null);
    assert.equal(shelterEntry({ x: 0, z: 10 }, { x: 0, z: 5 }, zone), null);
    assert.equal(shelterEntry({ x: 5, z: 10 }, { x: 5, z: -10 }, zone), null);
    assert.equal(shelterEntry({ x: 0, z: 5 }, { x: 0, z: 10 }, zone), null);
  });
});

describe("Daybreak", () => {
  it("spends every Glint for a hundred points of life each", () => {
    blade.state.hp = 5_000;
    give(3);
    world.use(blade, "daybreak");
    assert.equal(blade.state.hp, 5_300);
    assert.equal(glints(), 0);
  });

  it("is refused without a Glint", () => {
    world.use(blade, "daybreak");
    assert.equal(world.errors.at(-1), "needGlint");
    assert.ok(blade.isReady("daybreak", world.combat.now));
  });
});
