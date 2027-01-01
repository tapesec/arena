import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CHARGE_PAW, chargeRun, getAbility, skirmishClass, testArenaMap, useArena, type ClassId, type CombatEvent, type CooldownEvent } from "@arena/shared";
import { CombatSystem } from "./CombatSystem";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { addEffect } from "./combat/effectStore";
import { bleedOf } from "./combat/targeting";
import { wallAgainstCharge } from "./bots/skirmishBots";
import { PlayerState } from "./state";

const DT = 1 / 20;
useArena(testArenaMap());
const X = 0;
const Z = 20;

class World {
  events: CombatEvent[] = [];
  cooldowns: (CooldownEvent & { to: string })[] = [];
  combat = new CombatSystem(
    {
      broadcast: (type, message) => void (type === "combat" && this.events.push(message as CombatEvent)),
      sendTo: (to, type, message) => void (type === "cooldown" && this.cooldowns.push({ ...(message as CooldownEvent), to })),
    },
    () => 0.99,
  );
  constructor() {
    this.combat.globalCooldown = 0;
  }
  spawn(id: string, classId: ClassId, team: number, x: number, z: number, facing = 0, bar?: string[]) {
    const classDef = skirmishClass(classId, team, bar);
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
  use(caster: PlayerRuntime, abilityId: string, target?: PlayerRuntime) {
    caster.swingTimer = 1e9;
    if (target) this.combat.setTarget(caster.id, target.id);
    this.combat.useAbility(caster.id, abilityId);
  }
  timed(abilityId: string) {
    return this.events.filter((e) => e.kind === "wellTimed" && e.abilityId === abilityId).length;
  }
  left(player: PlayerRuntime, abilityId: string) {
    return (player.cooldowns.get(abilityId) ?? 0) - this.combat.now;
  }
}
const lost = (p: PlayerRuntime) => 10_000 - p.state.hp;
const near = (value: number, expected: number, slack = 0.06) => assert.ok(Math.abs(value - expected) <= slack, `${value}, expected ${expected}`);

let world: World;
beforeEach(() => (world = new World()));

describe("Fireball: its effect comes when it arrives", () => {
  let mage: PlayerRuntime;
  let foe: PlayerRuntime;
  beforeEach(() => {
    mage = world.spawn("m", "arcaniste", 0, 0, 0);
    foe = world.spawn("e", "gardien", 1, 0, 15, Math.PI);
  });

  it("flies at 30 m/s, then deals its damage", () => {
    world.use(mage, "firebolt", foe);
    world.run(1.9);
    assert.equal(mage.state.castAbility, "");
    assert.equal(lost(foe), 0);
    assert.equal(world.combat.incoming("e").length, 1);
    world.run(0.2);
    assert.equal(lost(foe), 250);
    assert.equal(world.combat.incoming("e").length, 0);
  });

  it("is lost if its caster dies meanwhile", () => {
    world.use(mage, "firebolt", foe);
    world.run(1.7);
    mage.state.hp = 0;
    world.run(1);
    assert.equal(lost(foe), 0);
  });
});

describe("Charge: it paws the ground, then rushes", () => {
  const time = (gap: number) => {
    world = new World();
    const knight = world.spawn("g", "gardien", 0, 0, -10);
    const foe = world.spawn("e", "pretre", 1, 0, -10 + gap, Math.PI);
    world.use(knight, "charge", foe);
    let t = 0;
    for (; t < 3 && !foe.has("stun"); t += DT) world.combat.tick(DT);
    return t;
  };

  it("stays on the spot at first", () => {
    const knight = world.spawn("g", "gardien", 0, 0, 0);
    const foe = world.spawn("e", "pretre", 1, 0, 15, Math.PI);
    world.use(knight, "charge", foe);
    world.run(CHARGE_PAW);
    assert.ok(knight.state.charging);
    near(knight.state.z, Z, 1e-6);
    world.run(0.1);
    assert.ok(knight.state.z > Z);
  });

  it("takes about 0.7 s from 10 m, 1 s from 20 m, 1.2 s from 30 m", () => {
    near(time(10.1), 0.73);
    near(time(20), 0.97);
    near(time(30), 1.22);
  });

  it("runs as far whatever the length of the ticks", () => {
    near(chargeRun(CHARGE_PAW), 0, 1e-9);
    near(chargeRun(CHARGE_PAW + 0.2), 4, 1e-9);
    near(chargeRun(CHARGE_PAW + 0.7), 24, 1e-9);
  });
});

describe("Shield Bash on an enemy that casts", () => {
  it("comes back twice as soon, and says so", () => {
    const knight = world.spawn("g", "gardien", 0, 0, 0);
    const mage = world.spawn("m", "arcaniste", 1, 0, 2, Math.PI);
    world.use(mage, "firebolt", knight);
    world.run(0.5);
    world.use(knight, "shieldBash", mage);
    assert.ok(mage.has("stun"));
    assert.equal(mage.state.castAbility, "");
    near(world.left(knight, "shieldBash"), 5, 1e-6);
    assert.equal(world.timed("shieldBash"), 1);
    const last = world.cooldowns.filter((c) => c.abilityId === "shieldBash").at(-1)!;
    assert.ok(last.to === "g" && last.resync && Math.abs(last.duration - 5) < 1e-6);
  });

  it("keeps its usual cooldown otherwise, or when the blow does not land", () => {
    const knight = world.spawn("g", "gardien", 0, 0, 0);
    const mage = world.spawn("m", "arcaniste", 1, 0, 2, Math.PI);
    world.use(knight, "shieldBash", mage);
    near(world.left(knight, "shieldBash"), 10, 1e-6);
    knight.cooldowns.clear();
    world.run(3.1);
    world.use(mage, "firebolt", knight);
    assert.equal(mage.state.castAbility, "firebolt");
    addEffect(mage, "meleeImmune", 5, mage.id);
    world.use(knight, "shieldBash", mage);
    near(world.left(knight, "shieldBash"), 10, 1e-6);
    assert.equal(world.timed("shieldBash"), 0);
  });

  it("gives nothing when the target is immune to stuns and goes on casting", () => {
    const knight = world.spawn("g", "gardien", 0, 0, 0);
    const mage = world.spawn("m", "arcaniste", 1, 0, 2, Math.PI);
    // The third stun in a row leaves it immune.
    for (let i = 0; i < 3; i++) {
      world.use(knight, "shieldBash", mage);
      knight.cooldowns.clear();
      world.run(3.1);
    }
    world.use(mage, "firebolt", knight);
    world.run(0.3);
    world.use(knight, "shieldBash", mage);
    assert.equal(mage.state.castAbility, "firebolt");
    near(world.left(knight, "shieldBash"), 10, 1e-6);
    assert.equal(world.timed("shieldBash"), 0);
  });
});

describe("Holy Shockwave on an enemy that casts", () => {
  it("makes the next spell instant, once", () => {
    const priest = world.spawn("p", "pretre", 0, 0, 0);
    const mage = world.spawn("m", "arcaniste", 1, 0, 3, Math.PI);
    world.spawn("o", "gardien", 1, 3, 0);
    world.use(mage, "firebolt", priest);
    world.run(0.5);
    world.use(priest, "holyShockwave");
    assert.equal(world.timed("holyShockwave"), 1);
    assert.ok(priest.has("quickened"));
    priest.state.hp = 5_000;
    world.use(priest, "heal", priest);
    assert.ok(priest.state.hp > 5_000 && !priest.has("quickened"));
  });

  it("gives nothing more when nobody casts within its reach", () => {
    const priest = world.spawn("p", "pretre", 0, 0, 0);
    world.spawn("o", "gardien", 1, 3, 0);
    const mage = world.spawn("m", "arcaniste", 1, 0, 10, Math.PI);
    world.use(mage, "firebolt", priest);
    world.use(priest, "holyShockwave");
    assert.equal(world.timed("holyShockwave"), 0);
    assert.ok(!priest.has("quickened"));
  });
});

describe("Frost Nova and Ice Wall against a Charge", () => {
  let knight: PlayerRuntime;
  let mage: PlayerRuntime;
  let friend: PlayerRuntime;
  beforeEach(() => {
    knight = world.spawn("g", "gardien", 1, 0, 20, Math.PI);
    mage = world.spawn("m", "arcaniste", 0, 0, 0);
    friend = world.spawn("f", "pretre", 0, 2, 0);
  });

  it("the Nova that stops it, pawing included, can be used again at once", () => {
    mage.state.x = X + 4;
    mage.state.z = Z + 18;
    world.use(mage, "frostNova");
    world.run(0.2);
    world.use(knight, "charge", friend);
    world.run(0.25);
    assert.ok(knight.has("root") && !knight.state.charging);
    near(knight.state.z, Z + 20, 1e-6);
    assert.equal(world.timed("frostNova"), 1);
    assert.ok(world.left(mage, "frostNova") <= 0);
  });

  it("gives nothing against a Charge it does not stop, or without one", () => {
    mage.state.x = X + 4;
    mage.state.z = Z + 18;
    addEffect(knight, "immuneRoot", 20, "x");
    world.use(mage, "frostNova");
    world.run(0.2);
    world.use(knight, "charge", friend);
    world.run(0.25);
    assert.ok(knight.state.charging);
    assert.equal(world.timed("frostNova"), 0);
    near(world.left(mage, "frostNova"), 15 - 0.45);
  });

  it("a wall raised during the Charge stops it and can be raised again at once", () => {
    world.use(knight, "charge", mage);
    world.run(0.1);
    world.use(mage, "iceWall");
    world.run(1);
    assert.ok(!knight.state.charging && !mage.has("stun"));
    assert.ok(knight.state.z > Z + 4);
    assert.ok(!knight.has("snare"));
    assert.equal(world.timed("iceWall"), 1);
    assert.ok(world.left(mage, "iceWall") <= 0);
  });

  it("a wall already there stops it too, and is not given back", () => {
    world.use(mage, "iceWall");
    world.run(0.5);
    world.use(knight, "charge", mage);
    world.run(1.2);
    assert.ok(!knight.state.charging && !mage.has("stun"));
    assert.ok(world.left(mage, "iceWall") > 10);
    assert.equal(world.timed("iceWall"), 0);
  });

  it("the bots know where to raise it, and when it is too late", () => {
    world.use(knight, "charge", friend);
    world.run(0.1);
    const at = wallAgainstCharge(mage.state, knight, friend.state);
    assert.ok(at);
    world.combat.useAbility("m", "iceWall", false, { angle: Math.atan2(at.x - mage.state.x, at.z - mage.state.z), at });
    world.run(1);
    assert.ok(!friend.has("stun"));
    assert.equal(world.timed("iceWall"), 1);
    world.run(15);
    knight.state.z = Z + 20;
    knight.state.facing = Math.PI;
    world.use(knight, "charge", friend);
    world.run(0.75);
    assert.ok(knight.state.charging);
    assert.equal(wallAgainstCharge(mage.state, knight, friend.state), undefined);
  });
});

describe("Bat Swarm: whoever strikes at the bats bleeds", () => {
  let blade: PlayerRuntime;
  let mage: PlayerRuntime;
  beforeEach(() => {
    blade = world.spawn("b", "lame", 1, 0, 0);
    mage = world.spawn("m", "arcaniste", 0, 0, 15, Math.PI);
  });

  it("for a Fireball in flight, once however many", () => {
    world.use(mage, "firebolt", blade);
    world.run(1.6);
    world.use(blade, "batSwarm");
    world.run(0.6);
    assert.equal(lost(blade), 0);
    assert.equal(bleedOf(blade, mage)?.value, 1);
    assert.equal(world.timed("batSwarm"), 1);
  });

  it("for a cast that ends, not for one still under way, and once a swarm", () => {
    world.use(mage, "firebolt", blade);
    world.run(1);
    world.use(blade, "batSwarm");
    world.run(0.3);
    assert.equal(bleedOf(blade, mage), undefined);
    world.run(0.3);
    assert.equal(bleedOf(blade, mage)?.value, 1);
    assert.equal(mage.state.castAbility, "");
  });

  it("not for a cast that would have failed anyway, out of range", () => {
    world.use(mage, "firebolt", blade);
    world.run(1);
    world.use(blade, "batSwarm");
    blade.state.z = -40;
    world.run(0.6);
    assert.equal(mage.state.castAbility, "");
    assert.equal(bleedOf(blade, mage), undefined);
    assert.equal(world.timed("batSwarm"), 0);
  });

  it("not for a cast whose author has turned away", () => {
    world.use(mage, "firebolt", blade);
    world.run(1);
    world.use(blade, "batSwarm");
    mage.state.facing = 0;
    mage.input = { ...mage.input, yaw: 0 };
    world.run(0.6);
    assert.equal(mage.state.castAbility, "");
    assert.equal(bleedOf(blade, mage), undefined);
    assert.equal(world.timed("batSwarm"), 0);
  });

  it("without a signal for a summoned creature", () => {
    mage.owner = "someone";
    world.use(mage, "firebolt", blade);
    world.run(1.6);
    world.use(blade, "batSwarm");
    world.run(0.6);
    assert.equal(bleedOf(blade, mage)?.value, 1);
    assert.equal(world.timed("batSwarm"), 0);
  });

  it("for a basic bolt already thrown", () => {
    world.combat.setTarget("m", "b");
    world.combat.toggleAttack("m");
    world.run(0.4);
    world.use(blade, "batSwarm");
    world.run(0.8);
    assert.equal(lost(blade), 0);
    assert.equal(bleedOf(blade, mage)?.value, 1);
  });

  it("for a Charge", () => {
    const knight = world.spawn("g", "gardien", 0, 0, 14, Math.PI);
    world.use(knight, "charge", blade);
    world.run(0.3);
    world.use(blade, "batSwarm");
    world.run(0.8);
    assert.ok(!knight.state.charging && !blade.has("stun"));
    assert.equal(lost(blade), 0);
    // (Bitten on the way too: the bats are upon it.)
    assert.ok(bleedOf(blade, knight));
    assert.equal(world.timed("batSwarm"), 1);
  });
});

it("every reward belongs to an ability with a cooldown to shorten", () => {
  assert.equal(getAbility("shieldBash")!.timely?.cooldown, 0.5);
  for (const id of ["frostNova", "iceWall", "net", "rift"]) assert.equal(getAbility(id)!.timely?.cooldown, 0);
});

it("a Rift opened across a Charge stops it and can be used again at once", () => {
  const knight = world.spawn("g", "gardien", 0, 0, -12);
  const foe = world.spawn("e", "pretre", 1, 0, 12, Math.PI);
  const guard = world.spawn("k", "gardien", 1, 6, 6, 0, ["rift", "powerStrike", "riposte", "batteringRam"]);
  world.use(knight, "charge", foe);
  world.run(0.1);
  world.combat.useAbility("k", "rift", false, { angle: -Math.PI / 2, at: null });
  assert.ok(world.left(guard, "rift") > 14);
  world.run(1.5);
  assert.ok(!foe.has("stun") && !knight.charge);
  assert.equal(world.timed("rift"), 1);
  assert.ok(world.left(guard, "rift") <= 0);
  assert.equal(world.cooldowns.filter((c) => c.to === "k" && c.abilityId === "rift").at(-1)?.duration, 0);
});
