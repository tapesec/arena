import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CLASSES, GLINT_DURATION, SKIRMISH_CLASSES, isSkirmishClass, skirmishClass, skirmishClasses, testArenaMap, useArena, type ClassId, type CombatEvent } from "@arena/shared";
import { CombatSystem } from "./CombatSystem";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { addEffect } from "./combat/effectStore";
import { PlayerState } from "./state";

const DT = 1 / 20;
useArena(testArenaMap());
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
    this.combat.globalCooldown = 0;
  }
  spawn(id: string, classId: ClassId, team: number, x: number, z: number, facing = 0) {
    const classDef = classId === "lame" ? skirmishClass("lame", team) : { ...CLASSES[classId], passives: [] };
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
  // The weapon kept at rest: only the ability counts.
  use(caster: PlayerRuntime, abilityId: string, target?: PlayerRuntime) {
    caster.swingTimer = 1e9;
    if (target) this.combat.setTarget(caster.id, target.id);
    this.combat.useAbility(caster.id, abilityId);
  }
}

let world: World;
let blade: PlayerRuntime;
let foe: PlayerRuntime;
beforeEach(() => {
  world = new World();
  blade = world.spawn("b", "lame", 0, 0, 0);
  foe = world.spawn("f", "gardien", 1, 0, 2, Math.PI);
});
const lost = (player: PlayerRuntime) => 10_000 - player.state.hp;
const glints = () => blade.getEffect("glint")?.value ?? 0;
const give = (count: number) => addEffect(blade, "glint", GLINT_DURATION, blade.id, { value: count });

describe("the Blades in the 3v3 format", () => {
  it("are played in both camps, each with its own bar", () => {
    for (const team of [0, 1]) {
      assert.ok(isSkirmishClass("lame", team));
      // (The Builder is of Dawn only, the Necromancer of Dusk only.)
      assert.deepEqual(skirmishClasses(team), SKIRMISH_CLASSES.filter((id) => id !== (team === 0 ? "necromancien" : "batisseur")));
    }
    assert.deepEqual(skirmishClass("lame", 0).abilities, ["thrust", "parasol", "sunstroke", "soar"]);
    assert.deepEqual(skirmishClass("lame", 1).abilities, ["lacerate", "bite", "batSwarm", "bloodMoon"]);
  });
});

describe("Thrust", () => {
  it("strikes from five meters, and gives no Glint on a target at rest", () => {
    foe.state.z = Z + 4.9;
    world.use(blade, "thrust", foe);
    assert.equal(lost(foe), 170);
    assert.equal(glints(), 0);
  });

  it("waits for its reach further away", () => {
    foe.state.z = Z + 7;
    world.use(blade, "thrust", foe);
    assert.equal(lost(foe), 0);
    assert.equal(blade.state.queuedAbility, "thrust");
  });

  it("gives a Glint on a target that casts", () => {
    foe.state.castAbility = "heal";
    world.use(blade, "thrust", foe);
    assert.equal(glints(), 1);
    assert.equal(blade.getEffect("glint")!.view.value, 1);
  });

  it("gives a Glint on a target that has just finished a heal", () => {
    const priest = world.spawn("p", "pretre", 1, 0, 3, Math.PI);
    priest.state.hp = 5_000;
    world.use(priest, "heal", priest);
    for (let i = 0; i < 100 && priest.state.castAbility; i++) world.run(DT);
    assert.ok(priest.state.hp > 5_000);
    world.use(blade, "thrust", priest);
    assert.equal(glints(), 1);
  });

  it("gives a Glint on a target that has just struck, not once it has stopped", () => {
    world.use(foe, "powerStrike", blade);
    world.run(0.5);
    world.use(blade, "thrust", foe);
    assert.equal(glints(), 1);
    foe.state.attacking = false;
    world.run(3.1);
    world.use(blade, "thrust", foe);
    assert.equal(lost(foe), 340);
    assert.equal(glints(), 1);
  });

  it("gives none when it does not land", () => {
    foe.state.castAbility = "heal";
    addEffect(foe, "meleeImmune", 5, foe.id);
    world.use(blade, "thrust", foe);
    assert.equal(lost(foe), 0);
    assert.equal(glints(), 0);
  });
});

describe("Parasol", () => {
  it("stops a blow from the front, its effects too, and gives a Glint", () => {
    world.use(blade, "parasol", foe);
    world.use(foe, "shieldBash", blade);
    assert.equal(lost(blade), 0);
    assert.ok(!blade.has("stun"));
    assert.equal(glints(), 1);
    assert.ok(world.events.some((e) => e.kind === "parried" && e.targetId === blade.id));
  });

  it("stops spells and zones from the front", () => {
    const mage = world.spawn("m", "arcaniste", 1, 0, 5, Math.PI);
    world.use(blade, "parasol", foe);
    world.use(mage, "frostNova", blade);
    world.run(0.1);
    assert.equal(lost(blade), 0);
    assert.ok(!blade.has("root"));
  });

  it("stops the bolt of a caster in flight, and a charge", () => {
    const mage = world.spawn("m", "arcaniste", 1, 0, 6, Math.PI);
    world.combat.setTarget(mage.id, blade.id);
    world.combat.attack(mage.id);
    world.run(0.1);
    world.use(blade, "parasol", foe);
    world.run(1);
    assert.equal(lost(blade), 0);
    assert.equal(glints(), 1);
    mage.state.attacking = false;
    world.combat.remove(foe.id);
    const knight = world.spawn("k", "gardien", 1, 0, 11, Math.PI);
    world.run(10);
    world.use(knight, "charge", blade);
    world.use(blade, "parasol");
    world.run(1.4);
    assert.equal(lost(blade), 0);
    assert.ok(!blade.has("stun"));
  });

  it("stops a Charge thrown at open umbrellas when it arrives, not when it leaves", () => {
    world.combat.remove(foe.id);
    const knight = world.spawn("k", "gardien", 1, 0, 11, Math.PI);
    world.use(blade, "parasol");
    world.use(knight, "charge", blade);
    world.run(1.4);
    assert.ok(knight.state.z < Z + 5);
    assert.equal(lost(blade), 0);
    assert.ok(!blade.has("stun"));
    assert.equal(glints(), 1);
  });

  it("opens straight at her target, and a waiting Thrust does not close it", () => {
    blade.state.facing = (80 * Math.PI) / 180;
    world.use(blade, "thrust", foe);
    world.run(1.5);
    blade.state.facing = (80 * Math.PI) / 180;
    world.combat.useAbility(blade.id, "thrust");
    assert.equal(blade.state.queuedAbility, "thrust");
    world.use(blade, "parasol", foe);
    world.run(1);
    assert.ok(blade.has("parasol"));
    world.use(foe, "powerStrike", blade);
    assert.equal(lost(blade), 0);
  });

  it("sends the damage of a blow back to its author, not its control", () => {
    world.use(blade, "parasol", foe);
    world.use(foe, "powerStrike", blade);
    world.run(0.1);
    assert.equal(lost(foe), 65);
    world.use(foe, "shieldBash", blade);
    world.run(0.1);
    assert.equal(lost(foe), 65);
    assert.ok(!foe.has("stun"));
    const [hit] = world.events.filter((e) => e.kind === "damage");
    assert.deepEqual([hit.sourceId, hit.targetId, hit.abilityId], [blade.id, foe.id, "parasol"]);
  });

  it("sends a Metamorphosis back to its caster, not to a side", () => {
    const mage = world.spawn("m", "arcaniste", 1, 0, 12, Math.PI);
    mage.classDef.abilities = [...mage.classDef.abilities, "toad"];
    world.combat.setTarget(blade.id, mage.id);
    blade.state.attacking = true;
    blade.swingTimer = 1e9;
    world.use(mage, "toad", blade);
    world.run(1.3);
    world.use(blade, "parasol", mage);
    world.run(0.3);
    assert.ok(!blade.has("toad") && !mage.has("toad"));
    assert.equal(glints(), 1);
    world.run(0.3);
    assert.ok(!blade.has("toad"));
    const toad = mage.getEffect("toad")!;
    assert.deepEqual([toad.duration, toad.sourceId, toad.value], [6, blade.id, 1]);
    // (Her attack is still on, and holds itself back.)
    blade.swingTimer = 0;
    world.run(1);
    assert.ok(mage.has("toad"));
    // From her flank, it changes her.
    world.run(15);
    Object.assign(mage.state, { x: X + 8, z: Z, facing: -Math.PI / 2 });
    Object.assign(blade.state, { x: X, z: Z, facing: 0 });
    blade.targetId = "";
    world.use(mage, "toad", blade);
    world.run(1.3);
    addEffect(blade, "parasol", 1.5, blade.id);
    world.run(0.3);
    assert.ok(blade.has("toad"));
    assert.equal(blade.getEffect("toad")!.value, 0);
  });

  it("an Arcanist changed by its own Metamorphosis is not freed by its own bolts", () => {
    // (12 m, then the whole range: a bolt left before the cast may still be in the air.)
    for (const [i, far] of [12, 24].entries()) {
      for (const wait of [0, 0.4, 0.8, 1.2, 1.6]) {
        const mage = world.spawn(`m${i}-${wait}`, "arcaniste", 1, 0, far, Math.PI);
        mage.classDef.abilities = [...mage.classDef.abilities, "toad"];
        world.combat.setTarget(mage.id, blade.id);
        mage.state.attacking = true;
        world.run(2 + wait);
        world.combat.useAbility(mage.id, "toad");
        world.run(1.3);
        addEffect(blade, "parasol", 1.5, blade.id);
        world.run(4);
        assert.ok(mage.has("toad"), `${far} m, ${wait} s`);
        world.combat.remove(mage.id);
        world.run(12);
      }
    }
  });

  it("sends back a plain weapon hit, and a Charge", () => {
    world.combat.setTarget(foe.id, blade.id);
    world.combat.attack(foe.id);
    world.use(blade, "parasol", foe);
    world.run(0.2);
    assert.equal(lost(blade), 0);
    assert.equal(lost(foe), foe.classDef.autoAttack.damage);
    world.combat.remove(foe.id);
    world.run(10);
    const knight = world.spawn("k", "gardien", 1, 0, 11, Math.PI);
    world.use(blade, "parasol");
    world.use(knight, "charge", blade);
    // (It goes on with its weapon as it arrives.)
    knight.swingTimer = 1e9;
    world.run(1.4);
    assert.equal(lost(knight), 100);
  });

  it("sends a caster's bolt back, that takes its time to return", () => {
    const mage = world.spawn("m", "arcaniste", 1, 0, 12, Math.PI);
    world.combat.setTarget(mage.id, blade.id);
    world.combat.attack(mage.id);
    world.use(blade, "parasol", foe);
    world.run(0.8);
    mage.state.attacking = false;
    assert.equal(glints(), 1);
    assert.equal(lost(mage), 0);
    world.run(0.5);
    assert.equal(lost(mage), mage.classDef.autoAttack.damage);
    assert.equal(lost(blade), 0);
  });

  it("sends a Fireball back once it has flown both ways, and a Smite strike by strike", () => {
    const mage = world.spawn("m", "arcaniste", 1, 0, 12, Math.PI);
    world.use(mage, "firebolt", blade);
    // 1.5 s of cast, then 0.4 s of flight each way: her umbrellas may open once it has left.
    world.run(1.6);
    assert.equal(mage.state.castAbility, "");
    world.use(blade, "parasol", foe);
    world.run(0.2);
    assert.equal(glints(), 0);
    world.run(0.2);
    assert.equal(glints(), 1);
    assert.equal(lost(mage), 0);
    world.run(0.5);
    assert.equal(lost(mage), 250);
    const priest = world.spawn("p", "pretre", 1, 0, 8, Math.PI);
    priest.classDef.abilities = skirmishClass("pretre", 1).abilities;
    world.run(10);
    world.use(priest, "smite", blade);
    world.run(1.8);
    world.use(blade, "parasol", foe);
    world.run(0.4);
    assert.equal(lost(priest), 0);
    // One strike after the other.
    world.run(0.3);
    assert.equal(lost(priest), 120);
    world.run(0.7);
    assert.equal(lost(priest), 360);
    assert.equal(lost(blade), 0);
  });

  it("sends back only the strikes of a Smite that fall once it is open", () => {
    const priest = world.spawn("p", "pretre", 1, 0, 8, Math.PI);
    priest.classDef.abilities = skirmishClass("pretre", 1).abilities;
    world.use(priest, "smite", blade);
    for (let i = 0; i < 60 && !lost(blade); i++) world.run(DT);
    assert.equal(lost(blade), 120);
    world.use(blade, "parasol", foe);
    world.run(1.4);
    assert.equal(lost(blade), 120);
    assert.equal(lost(priest), 240);
    assert.equal(glints(), 2);
  });

  it("can kill who strikes it", () => {
    foe.state.hp = 10;
    world.use(blade, "parasol", foe);
    world.use(foe, "powerStrike", blade);
    assert.ok(foe.alive);
    world.run(0.1);
    assert.ok(!foe.alive);
    assert.ok(blade.alive);
  });

  it("covers her back too: a blow and a bolt from behind go back to their authors", () => {
    const behind = world.spawn("g", "gardien", 1, 0, -2, 0);
    const mage = world.spawn("m", "arcaniste", 1, 0, -8, 0);
    world.combat.setTarget(mage.id, blade.id);
    world.combat.attack(mage.id);
    world.run(0.1);
    world.use(blade, "parasol", foe);
    world.use(behind, "powerStrike", blade);
    world.use(foe, "powerStrike", blade);
    mage.state.attacking = false;
    world.run(1.4);
    assert.equal(lost(blade), 0);
    assert.deepEqual([lost(behind), lost(foe), lost(mage)], [65, 65, mage.classDef.autoAttack.damage]);
    assert.equal(glints(), 3);
  });

  it("leaves her sides open: 75 degrees each way from the front, and as much from the back", () => {
    const at = (degrees: number) => {
      const angle = (degrees * Math.PI) / 180;
      foe.state.x = X + 2 * Math.sin(angle);
      foe.state.z = Z + 2 * Math.cos(angle);
      foe.state.facing = angle + Math.PI;
      foe.cooldowns.clear();
      blade.state.hp = 10_000;
      blade.state.facing = 0;
      addEffect(blade, "parasol", 1.5, blade.id);
      world.use(foe, "powerStrike", blade);
      return lost(blade) === 0;
    };
    assert.deepEqual([0, 70, 80, 100, 110, 180, -70, -90, -110].map(at), [true, true, false, false, true, true, true, false, true]);
  });

  it("closes after its time, and as soon as she acts", () => {
    world.use(blade, "parasol", foe);
    world.run(1.4);
    assert.ok(blade.has("parasol"));
    world.run(0.2);
    assert.ok(!blade.has("parasol"));
    world.run(10);
    world.use(blade, "parasol", foe);
    world.use(blade, "thrust", foe);
    assert.ok(!blade.has("parasol"));
  });

  it("holds her weapon meanwhile", () => {
    world.use(blade, "parasol", foe);
    blade.swingTimer = 0;
    blade.state.attacking = true;
    world.run(1);
    assert.equal(lost(foe), 0);
  });

  it("gives three Glints at most, renewed together", () => {
    for (let i = 0; i < 4; i++) {
      addEffect(blade, "parasol", 1.5, blade.id);
      foe.cooldowns.clear();
      world.use(foe, "powerStrike", blade);
      world.run(1);
    }
    assert.equal(glints(), 3);
    world.run(GLINT_DURATION - 2);
    assert.equal(glints(), 3);
    world.run(1.5);
    assert.equal(glints(), 0);
  });
});

describe("Sunstroke", () => {
  it("is refused without a Glint", () => {
    world.use(blade, "sunstroke", foe);
    assert.deepEqual(world.errors, ["needGlint"]);
    assert.equal(lost(foe), 0);
  });

  it("spends them all, and blinds with three", () => {
    give(2);
    world.use(blade, "sunstroke", foe);
    assert.equal(lost(foe), 340);
    assert.equal(glints(), 0);
    assert.ok(!foe.has("blinded"));
    world.run(8.1);
    give(3);
    world.use(blade, "sunstroke", foe);
    assert.equal(lost(foe), 340 + 510);
    assert.ok(foe.has("blinded"));
    world.run(2.1);
    assert.ok(!foe.has("blinded"));
  });

  it("keeps them when the blow does not land", () => {
    give(3);
    addEffect(foe, "meleeImmune", 5, foe.id);
    world.use(blade, "sunstroke", foe);
    assert.equal(lost(foe), 0);
    assert.equal(glints(), 3);
  });
});

describe("Soar", () => {
  it("lands by an enemy and slows those around", () => {
    foe.state.z = Z + 11;
    const near = world.spawn("n", "pretre", 1, 2, 11);
    const far = world.spawn("o", "pretre", 1, 0, 17);
    world.use(blade, "soar", foe);
    assert.equal(blade.state.forced, "leap");
    assert.ok(!foe.has("snare"));
    world.run(0.9);
    assert.equal(blade.state.forced, "");
    assert.ok(Math.abs(blade.state.z - (Z + 9.5)) < 0.2);
    assert.ok(foe.has("snare") && near.has("snare") && !far.has("snare"));
  });

  it("lands by an ally too, not on herself nor beyond twelve meters", () => {
    const friend = world.spawn("a", "pretre", 0, 10, 0);
    world.use(blade, "soar", friend);
    world.run(0.9);
    assert.ok(Math.abs(blade.state.x - (X + 8.5)) < 0.2);
    assert.ok(!friend.has("snare"));
    world.run(16);
    world.use(blade, "soar", blade);
    foe.state.z = Z + 20;
    world.use(blade, "soar", foe);
    assert.deepEqual(world.errors, ["noTarget", "outOfRange"]);
  });
});
