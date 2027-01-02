import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { CLASSES, NO_INPUT, SHOP, testArenaMap, useArena, type CombatEvent, type ClassId, type CrowdThrow } from "@arena/shared";
import { CombatSystem, type Peel } from "./CombatSystem";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { addEffect } from "./combat/effectStore";
import { PlayerState } from "./state";

// What the objects of the shop do in a fight (shared/shop.ts). The rounds and the purses: SkirmishRoom.test.ts.
const DT = 1 / 20;
useArena(testArenaMap());

let events: CombatEvent[];
let errors: string[];
let throws: CrowdThrow[];
let peels: readonly Peel[];
let combat: CombatSystem;
let me: PlayerRuntime;
let foe: PlayerRuntime;

const spawn = (id: string, classId: ClassId, team: number, x: number, z: number) => {
  const state = Object.assign(new PlayerState(), { team, classId, x, z });
  const classDef = { ...CLASSES[classId], passives: [] };
  initVitals(state, classDef);
  state.hp = state.maxHp = 2000;
  const player = new PlayerRuntime(id, state, classDef);
  combat.add(player);
  return player;
};
const run = (seconds: number) => {
  for (let t = 0; t < seconds - 1e-9; t += DT) combat.tick(DT);
};
const hits = (abilityId = "auto") => events.filter((e) => e.kind === "damage" && e.abilityId === abilityId).map((e) => e.amount);

beforeEach(() => {
  [events, errors, throws, peels] = [[], [], [], []];
  combat = new CombatSystem(
    {
      broadcast: (type, message) => {
        if (type === "combat") events.push(message as CombatEvent);
        if (type === "crowdThrow") throws.push(message as CrowdThrow);
      },
      sendTo: (_id, type, message) => void (type === "error" && errors.push((message as { code: string }).code)),
      peels: (laid) => (peels = laid),
    },
    () => 0.99,
  );
  me = spawn("me", "gardien", 0, 0, 12);
  foe = spawn("foe", "gardien", 1, 0, 14);
});

describe("jewels", () => {
  const strike = (seconds: number) => {
    combat.setTarget("me", "foe");
    combat.faceTarget("me");
    combat.toggleAttack("me");
    run(seconds);
    return hits();
  };
  const { damage, interval } = CLASSES.gardien.autoAttack;

  it("gloves: every third basic attack strikes double", () => {
    me.jewel = "gloves";
    assert.deepEqual(strike(interval * 5 + 0.2), [damage, damage, damage * 2, damage, damage, damage * 2]);
    // Told to everyone, for its number and its sparks.
    assert.deepEqual(events.filter((e) => e.kind === "damage").map((e) => !!e.double), [false, false, true, false, false, true]);
  });
  it("gloves: told once when a shield takes some or all of the double blow", () => {
    me.jewel = "gloves";
    strike(0.1);
    for (const [holds, kind] of [[damage * 5, "absorbed"], [damage, "damage"]] as const) {
      me.gloveHits = 2;
      me.swingTimer = 0;
      events.length = 0;
      addEffect(foe, "bubble", 30, foe.id, { value: holds });
      run(0.1);
      assert.deepEqual(events.filter((e) => e.double).map((e) => e.kind), [kind]);
    }
  });
  it("talisman: a tenth more; armor: a tenth less", () => {
    me.jewel = "talisman";
    assert.deepEqual(strike(0.1), [Math.round(damage * 1.1)]);
    events.length = 0;
    foe.jewel = "armor";
    me.jewel = "";
    run(interval);
    assert.deepEqual(hits(), [Math.round(damage * 0.9)]);
  });
});

describe("potions", () => {
  it("life: half of it, never for nothing", () => {
    assert.equal(combat.drink("me", "lifePotion"), false);
    me.state.hp = 300;
    assert.equal(combat.drink("me", "lifePotion"), true);
    assert.equal(me.state.hp, 1300);
    assert.deepEqual(errors, ["fullLife"]);
  });
  it("antidote: the afflictions and nothing else", () => {
    assert.equal(combat.drink("me", "antidote"), false);
    for (const kind of ["poisoned", "bleeding", "blighted", "snare"] as const) addEffect(me, kind, 5, "foe");
    assert.equal(combat.drink("me", "antidote"), true);
    assert.deepEqual(me.effects.map((e) => e.kind), ["snare"]);
    assert.deepEqual(errors, ["nothingToCure"]);
  });
  it("salts: out of a control, the only potion taken under one, without immunity", () => {
    assert.equal(combat.drink("me", "salts"), false);
    addEffect(me, "stun", 3, "foe");
    me.state.hp = 100;
    assert.equal(combat.drink("me", "lifePotion"), false);
    assert.equal(combat.drink("me", "salts"), true);
    assert.deepEqual(me.effects, []);
    assert.deepEqual(errors, ["notHeld", "incapacitated"]);
  });
  it("nothing for the dead", () => {
    me.state.hp = 0;
    assert.equal(combat.drink("me", "lifePotion"), false);
  });
});

describe("the crowd", () => {
  it("stone: stuns the enemies there after its flight, from a dead player too", () => {
    const ally = spawn("ally", "gardien", 0, 0, 14.5);
    me.state.hp = 0;
    assert.equal(combat.throwFromCrowd("me", "stone", { x: 0, z: 14 }), true);
    assert.equal(throws.length, 1);
    run(SHOP.stone.flight - 0.1);
    assert.equal(foe.has("stun"), false);
    run(0.15);
    assert.ok(Math.abs(foe.getEffect("stun")!.duration - SHOP.stone.stun) < 1e-6);
    assert.equal(ally.has("stun"), false);
  });
  it("stone: whoever stepped away is spared", () => {
    combat.throwFromCrowd("me", "stone", { x: 0, z: 14 });
    combat.setInput("foe", { ...NO_INPUT, steer: true, up: true, yaw: 0 });
    run(0.5);
    assert.equal(foe.has("stun"), false);
  });
  it("throws no further than its reach", () => {
    assert.equal(combat.throwFromCrowd("me", "stone", { x: 0, z: -15 }), false);
    assert.deepEqual([errors, throws], [["crowdReach"], []]);
  });
  it("banana: whoever walks on it, a teammate included, slides then falls; standing still is safe", () => {
    combat.throwFromCrowd("me", "banana", { x: 0, z: 13 });
    run(SHOP.banana.flight + 0.1);
    assert.equal(peels.length, 1);
    Object.assign(me.state, { x: 0, z: 13 });
    run(0.2);
    assert.equal(peels.length, 1);
    Object.assign(me.state, { x: 0, z: 11 });
    combat.setInput("me", { ...NO_INPUT, steer: true, up: true, yaw: 0 });
    let slipped = 0;
    for (let t = 0; t < 2 && !me.has("stun"); t += DT) {
      combat.tick(DT);
      if (me.state.forced === "slip" && !slipped) slipped = me.state.z;
    }
    assert.ok(Math.abs(me.state.z - slipped - SHOP.banana.slide) < 0.6, `slid to ${me.state.z} from ${slipped}`);
    assert.equal(me.getEffect("stun")?.duration, SHOP.banana.down);
    assert.equal(peels.length, 0);
    assert.equal(me.stats.controls, 0);
  });
  it("nothing stays on the sand after the round", () => {
    combat.throwFromCrowd("me", "banana", { x: 3, z: 13 });
    run(1);
    combat.throwFromCrowd("me", "stone", { x: 0, z: 14 });
    combat.stopActions();
    run(1);
    assert.deepEqual([peels.length, foe.has("stun")], [0, false]);
  });
});
