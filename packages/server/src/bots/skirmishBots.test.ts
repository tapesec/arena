import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PLAYER_RADIUS, getAbility, holdBehindWalls, iceWallLine, iceWallOf, skirmishClass, testArenaMap, useArena, wallBlocks, type ClassId } from "@arena/shared";
import { CombatSystem } from "../CombatSystem";
import { Summons } from "../combat/Summons";
import { addEffect } from "../combat/effectStore";
import { PlayerRuntime, initVitals } from "../PlayerRuntime";
import { PlayerState } from "../state";
import { HUMAN_ERRORS } from "./BotBrain";
import { Pathfinder } from "./Pathfinder";
import { createSkirmishBrain, wallCut, wallSpot } from "./skirmishBots";

const WALL = iceWallOf(getAbility("iceWall"))!;

// Walks straight from `from` to `to` in small steps, held by the walls: where it ends.
function walk(from: { x: number; z: number }, to: { x: number; z: number }, walls: ReturnType<typeof iceWallLine>[]) {
  let at = { ...from };
  for (let i = 0; i < 200; i++) {
    const dx = to.x - at.x;
    const dz = to.z - at.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) break;
    const step = Math.min(0.2, d);
    at = holdBehindWalls(at, { x: at.x + (dx / d) * step, z: at.z + (dz / d) * step }, walls, PLAYER_RADIUS);
  }
  return at;
}

describe("3v3 Arcanist bot: Ice Wall across the way of the melee", () => {
  const facing = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.x - from.x, to.z - from.z);
  const holds = (from: { x: number; z: number }, at: { x: number; z: number }, enemy: { x: number; z: number }, ally: { x: number; z: number }) => {
    const end = walk(enemy, ally, [iceWallLine(at, facing(from, at), WALL)]);
    assert.ok(Math.hypot(end.x - ally.x, end.z - ally.z) > 1, "the enemy walking straight is held behind the wall");
  };

  it("raises it between a melee enemy and the ally it runs at, which then holds it", () => {
    // Arcanist a little behind the ally, a Guardian coming at the ally from 10 m north of it.
    const from = { x: 6, z: -3 };
    const ally = { x: 8, z: 0 };
    const enemy = { x: 8, z: 10 };
    const cut = wallCut(from, enemy, ally);
    assert.ok(cut, "a wall from there cuts the way");
    holds(from, cut.at, enemy, ally);
  });

  it("raises it before itself, ahead of the enemy running at it", () => {
    const self = { x: 0, z: 0 };
    const enemy = { x: 0, z: 8 };
    const cut = wallCut(self, enemy, self);
    assert.ok(cut);
    assert.ok(enemy.z - cut.at.z >= 3 && cut.at.z >= WALL.reach.min, `at ${cut.at.z}`);
    holds(self, cut.at, enemy, self);
  });

  it("does not raise it along the path, nor when the way is out of its reach or already closed", () => {
    // Seen from the side, the wall would stand along the way.
    assert.equal(wallCut({ x: -8, z: 5 }, { x: 0, z: 10 }, { x: 0, z: 0 }), undefined);
    // Too far from the Arcanist.
    assert.equal(wallCut({ x: 0, z: 0 }, { x: 30, z: 10 }, { x: 30, z: 0 }), undefined);
    // Already at the ally: nothing left to cut.
    assert.equal(wallCut({ x: 0, z: 0 }, { x: 6, z: 1 }, { x: 6, z: 0 }), undefined);
  });

  it("finds the spot behind the ally from which the wall cuts the way", () => {
    const from = { x: -7, z: 6 };
    const ally = { x: 0, z: 0 };
    const enemy = { x: 0, z: 12 };
    assert.equal(wallCut(from, enemy, ally), undefined);
    const spot = wallSpot(enemy, ally)!;
    const cut = wallCut(spot, enemy, ally);
    assert.ok(cut);
    holds(spot, cut.at, enemy, ally);
    // The enemy on its heels: no wall can rise ahead of it, so nowhere to go.
    assert.equal(wallSpot({ x: 0, z: 3.5 }, ally), undefined);
  });
});

describe("3v3 bots: human errors", () => {
  // A flat and empty arena; only the first fighter is a bot.
  function fight(fighters: { classId: ClassId; team: number; x: number; z: number; life?: number; bar?: string[] }[]) {
    useArena(testArenaMap());
    // (No block nor dodge.)
    const used: string[] = [];
    const summons: { current?: Summons } = {};
    const combat = new CombatSystem({
      broadcast: (type, message) => type === "ability" && used.push((message as { abilityId: string }).abilityId),
      sendTo: () => {},
      idol: (caster, effect, abilityId) => summons.current!.plant(caster, effect, abilityId),
      mirror: (caster, effect) => summons.current!.mirror(caster, effect),
      placeMirror: (caster, at, effect) => summons.current!.placeMirror(caster, at, effect),
    }, () => 0.99);
    summons.current = new Summons(combat, { addState: () => {}, removeState: () => {} });
    const all = fighters.map(({ classId, team, x, z, life = 1, bar }, i) => {
      const state = Object.assign(new PlayerState(), { team, classId, x, z });
      const classDef = skirmishClass(classId, team, bar);
      initVitals(state, classDef);
      state.hp = Math.round(state.maxHp * life);
      const runtime = new PlayerRuntime(`p${i}`, state, classDef);
      combat.add(runtime);
      return runtime;
    });
    const bot = createSkirmishBrain(all[0], combat, new Pathfinder());
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += 0.05) {
        bot.update(0.05, { phase: "fighting", players: combat.players });
        summons.current!.update(0.05);
        combat.tick(0.05);
      }
    };
    return { bot, all, run, combat, used, summons: summons.current };
  }

  it("out of sight, a Mirage gets clear and holds her fire until she is seen again", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const { all: [mirage, guard], run, combat, used } = fight([{ classId: "tireur", team: 0, x: 0, z: 0, life: 0.4, bar: ["glassBead", "standingMirror", "highNoon", "vanish"] }, { classId: "gardien", team: 1, x: 0, z: 4 }]);
    combat.setTarget("p0", "p1");
    combat.useAbility("p0", "vanish");
    used.length = 0;
    // (Once 14 m away, she shoots.)
    run(1.2);
    assert.deepEqual(used, []);
    assert.ok(mirage.has("vanished"), "nothing she did showed her");
    assert.ok(Math.hypot(mirage.state.x - guard.state.x, mirage.state.z - guard.state.z) > 6);
  });

  it("at gunpoint, holds still when the shot would kill it", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const shot = (life: number) => {
      const { all: [arcanist], run, combat, used } = fight([{ classId: "arcaniste", team: 0, x: 0, z: 0, life }, { classId: "tireur", team: 1, x: 0, z: 8, bar: ["buckshot", "handsUp", "gunButt", "wolfTrap"] }]);
      // (Before it has begun anything.)
      combat.setTarget("p1", "p0");
      combat.useAbility("p1", "handsUp");
      run(2.5);
      return [used.includes("handsUpShot"), arcanist.alive];
    };
    assert.deepEqual(shot(1), [true, true], "it can take the shot");
    assert.deepEqual(shot(0.2), [false, true], "it would have died of it");
  });

  it("takes a moment to notice an enemy that appears", () => {
    const { all: [arcanist], run } = fight([{ classId: "arcaniste", team: 0, x: 0, z: 0 }, { classId: "gardien", team: 1, x: 0, z: 15 }]);
    run(HUMAN_ERRORS.reactionMin - 0.1);
    assert.equal(arcanist.targetId, null, "it reacted at once");
    run(4);
    assert.equal(arcanist.targetId, "p1", "it never reacted");
  });

  it("hesitating, a Priest still saves a dying ally, but lets an ordinary heal wait", (t) => {
    // Every decision is a hesitation (Math.random under any chance).
    t.mock.method(Math, "random", () => 0);
    const healed = (danger: boolean) => {
      const { bot, all, run } = fight([{ classId: "pretre", team: 0, x: 0, z: 0 }, { classId: "gardien", team: 0, x: 4, z: 0, life: 0.5 }]);
      bot.reading = { killTime: new Map(), deathTime: new Map([["p1", danger ? 1 : Infinity]]), focus: null, danger: danger ? "p1" : null, dangerAttackers: [], offense: 0, healing: null };
      const before = all[1].state.hp;
      run(4);
      return all[1].state.hp > before;
    };
    assert.ok(healed(true), "the vital heal waited");
    assert.ok(!healed(false), "an ordinary heal went through");
  });

  it("a Guardian parts a Blade from the ally it runs at with its Rift, and leaves it closed for a caster", () => {
    const opened = (classId: ClassId) => {
      const { all, run, combat, used } = fight([
        { classId: "gardien", team: 0, x: -3, z: 0, bar: ["rift", "powerStrike", "riposte", "batteringRam"] },
        { classId: "pretre", team: 0, x: 3, z: -5 },
        { classId, team: 1, x: 3, z: 6 },
      ]);
      combat.setTarget(all[2].id, all[1].id);
      run(2);
      return { used: used.includes("rift"), walls: combat.walls, all };
    };
    const blade = opened("lame");
    assert.ok(blade.used);
    assert.ok(wallBlocks({ x: 3, z: 6 }, { x: 3, z: -5 }, blade.walls[0], PLAYER_RADIUS), "across the way");
    assert.ok(!opened("arcaniste").used);
  });

  it("a Guardian stops a Charge at an ally with its Rift", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const { all, run, combat, used } = fight([
      { classId: "gardien", team: 0, x: 5, z: 0, bar: ["rift", "powerStrike", "riposte", "batteringRam"] },
      { classId: "pretre", team: 0, x: 0, z: -8 },
      { classId: "gardien", team: 1, x: 0, z: 14, bar: ["charge", "powerStrike", "riposte", "batteringRam"] },
    ]);
    combat.setTarget(all[2].id, all[1].id);
    combat.useAbility(all[2].id, "charge");
    run(1.5);
    assert.ok(used.includes("rift"));
    assert.ok(!all[1].has("stun"), "stopped on the way");
    // A wall already across the way: it keeps its Rift, unless the wall is gone before the Charge comes.
    for (const left of [5, 0.6]) {
      const barred = fight([
        { classId: "gardien", team: 0, x: 5, z: 0, bar: ["rift", "powerStrike", "riposte", "batteringRam"] },
        { classId: "pretre", team: 0, x: 0, z: -8 },
        { classId: "gardien", team: 1, x: 0, z: 14, bar: ["charge", "powerStrike", "riposte", "batteringRam"] },
        { classId: "arcaniste", team: 0, x: 0, z: -12 },
      ]);
      barred.combat.useAbility(barred.all[3].id, "iceWall", false, { angle: 0, at: { x: 0, z: -4 } });
      for (let t = 0; t < 1; t += 0.05) barred.combat.tick(0.05);
      const [wall] = barred.combat.raised;
      assert.equal(wall.kind, "ice");
      wall.until = barred.combat.now + left;
      barred.combat.setTarget(barred.all[2].id, barred.all[1].id);
      barred.combat.useAbility(barred.all[2].id, "charge");
      barred.run(0.3);
      assert.equal(barred.used.includes("rift"), left < 1);
      barred.run(0.9);
      assert.ok(!barred.all[1].has("stun"));
    }
    // Charged itself, the Rift runs from its feet: it keeps it.
    const own = fight([
      { classId: "gardien", team: 0, x: 0, z: -8, bar: ["rift", "powerStrike", "riposte", "batteringRam"] },
      { classId: "gardien", team: 1, x: 0, z: 14, bar: ["charge", "powerStrike", "riposte", "batteringRam"] },
    ]);
    own.combat.setTarget(own.all[1].id, own.all[0].id);
    own.combat.useAbility(own.all[1].id, "charge");
    own.run(1);
    assert.ok(!own.used.includes("rift"));
  });

  it("a Guardian plants its idol on two enemies, and an enemy caster shoots it to free the one it holds", (t) => {
    // (Neither hesitation nor wrong target.)
    t.mock.method(Math, "random", () => 0.5);
    const { run, used } = fight([
      { classId: "gardien", team: 0, x: 0, z: 0, bar: ["idol", "powerStrike", "riposte", "batteringRam"] },
      { classId: "lame", team: 1, x: 2, z: 2 },
      { classId: "lame", team: 1, x: -2, z: 2 },
    ]);
    run(2);
    assert.ok(used.includes("idol"));
    // (The Blade goes on with the Guardian at hand; a caster frees the captive from where it stands.)
    const { bot, all, run: play, combat, used: cast } = fight([
      { classId: "arcaniste", team: 1, x: 0, z: 12 },
      { classId: "gardien", team: 0, x: 0, z: 0, bar: ["idol", "powerStrike", "riposte", "batteringRam"] },
      { classId: "pretre", team: 1, x: 0, z: 5 },
    ]);
    // An even fight (its team ahead, the Arcanist would rather finish the enemy).
    bot.reading = { killTime: new Map(), deathTime: new Map(), focus: null, danger: null, dangerAttackers: [], offense: 0.5, healing: null };
    combat.useAbility(all[1].id, "idol");
    assert.ok(cast.includes("idol") && all[2].has("entranced"));
    let aimed = false;
    for (let t = 0; t < 1.6; t += 0.1) {
      play(0.1);
      aimed ||= !!all[0].targetId?.includes("~idol");
    }
    assert.ok(aimed, "it shot at the idol");
  });

  const calm = { killTime: new Map(), deathTime: new Map(), focus: "p1", danger: null, dangerAttackers: [], offense: 1, healing: null };

  it("a caster with none of its starter spells still fights from afar", (t) => {
    // (An error drawn at random lets it come closer, about once in thirty.)
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    for (const [classId, bar] of [["pretre", ["divineShield", "lightPillar", "faithCall", "renew"]], ["arcaniste", ["frostbolt", "iceWall", "fireElementals", "frostNova"]]] as const) {
      const { bot, all: [caster, foe], run } = fight([{ classId, team: 0, x: 0, z: 0, bar: [...bar] }, { classId: "arcaniste", team: 1, x: 0, z: 20 }]);
      bot.reading = calm;
      let nearest = Infinity;
      for (let i = 0; i < 12; i++) {
        run(1);
        nearest = Math.min(nearest, Math.hypot(caster.state.x - foe.state.x, caster.state.z - foe.state.z));
      }
      assert.ok(foe.state.hp < foe.state.maxHp - 300, `${classId}: ${foe.state.maxHp - foe.state.hp} damage`);
      assert.ok(nearest > 7, `${classId} came to ${nearest.toFixed(1)} m`);
    }
  });

  it("a Priest without Heal saves with the shield and Renew", () => {
    const { bot, all: [, ally], run } = fight([{ classId: "pretre", team: 0, x: 0, z: 0, bar: ["divineShield", "lightPillar", "faithCall", "renew"] }, { classId: "gardien", team: 0, x: 4, z: 0, life: 0.4 }]);
    bot.reading = { ...calm, focus: null, deathTime: new Map([["p1", 2]]), danger: "p1", offense: 0 };
    run(5);
    assert.ok(ally.has("divineShield") && ally.has("renew"));
  });

  it("a Guardian ripostes after a block, and throws an enemy into the wall behind it", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const bar = ["powerStrike", "riposte", "batteringRam", "guard"];
    const { bot, all: [guardian, foe], run, combat } = fight([{ classId: "gardien", team: 0, x: 0, z: 0, bar }, { classId: "gardien", team: 1, x: 0, z: 2 }]);
    bot.reading = calm;
    run(2);
    assert.ok(!foe.has("disarmed"));
    guardian.lastBlockAt = combat.now;
    // (The global cooldown of its last blow first.)
    run(1.6);
    assert.ok(foe.has("disarmed"));
    const wall = { x: 0, z: 6, ry: 0, minX: -6, maxX: 6, minZ: -0.3, maxZ: 0.3, bottom: 0, top: 3, move: true, sight: true };
    const second = fight([{ classId: "gardien", team: 0, x: 0, z: 0, bar }, { classId: "gardien", team: 1, x: 0, z: 2 }]);
    useArena(testArenaMap({ boxes: [wall] }));
    try {
      second.bot.reading = calm;
      let stunned = false;
      for (let i = 0; i < 40 && !stunned; i++) (second.run(0.1), (stunned = second.all[1].has("stun")));
      assert.ok(stunned);
    } finally {
      useArena(testArenaMap());
    }
  });

  it("a Guardian does not throw an attacker over the ally it protects", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const bar = ["powerStrike", "riposte", "batteringRam", "guard"];
    const thrown = (ally: number) => {
      const { bot, all, run } = fight([{ classId: "gardien", team: 0, x: 0, z: 0, bar }, { classId: "gardien", team: 1, x: 0, z: 2 }, { classId: "pretre", team: 0, x: 0, z: ally }]);
      bot.reading = { ...calm, deathTime: new Map([["p2", 0.5]]), danger: "p2", dangerAttackers: ["p1"], offense: 0 };
      run(2);
      return all[1].state.z > 6;
    };
    assert.ok(!thrown(5), "over the Priest");
    assert.ok(thrown(-1), "away from the Priest");
  });

  it("drinks its life potion once low, its salts once held", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const { bot, all: [guardian, foe], run, combat } = fight([{ classId: "gardien", team: 0, x: 0, z: 8 }, { classId: "arcaniste", team: 1, x: 0, z: 16 }]);
    bot.reading = calm;
    const purse = (bot.purse = { money: 0, crowd: "", potion: "lifePotion", jewel: "" });
    const used: string[] = [];
    bot.useItem = (slot, at) => {
      used.push(purse[slot]);
      if (slot === "potion") combat.drink("p0", purse.potion);
      else assert.ok(at && Math.hypot(at.x - foe.state.x, at.z - foe.state.z) < 0.5);
      purse[slot] = "";
      return true;
    };
    run(1);
    assert.deepEqual(used, []);
    guardian.state.hp = guardian.state.maxHp * 0.15;
    run(1.5);
    assert.deepEqual(used, ["lifePotion"]);
    purse.potion = "salts";
    addEffect(guardian, "stun", 4, "p1");
    run(1.5);
    assert.deepEqual(used, ["lifePotion", "salts"]);
    assert.ok(!guardian.has("stun"));
  });

  it("has no stone thrown at an enemy a teammate's is about to hit", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const thrown = (teammates: boolean) => {
      const { bot, all: [, foe], run, combat } = fight([{ classId: "gardien", team: 0, x: 0, z: 8 }, { classId: "gardien", team: 1, x: 0, z: 14 }, { classId: "pretre", team: 0, x: 0, z: 4 }]);
      bot.reading = calm;
      const purse = (bot.purse = { money: 0, crowd: "stone", potion: "", jewel: "" });
      bot.useItem = (slot) => {
        purse[slot] = "";
        return true;
      };
      addEffect(foe, "root", 3, "p2");
      if (teammates) assert.ok(combat.throwFromCrowd("p2", "stone", { x: 0, z: 14 }));
      run(1);
      return purse.crowd === "";
    };
    assert.ok(thrown(false));
    assert.ok(!thrown(true));
  });

  it("dead, it still has the crowd throw, and drinks nothing", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    for (const crowd of ["stone", "banana"]) {
      const { bot, all: [dead, foe], run, combat } = fight([{ classId: "gardien", team: 0, x: 0, z: 8 }, { classId: "gardien", team: 1, x: 0, z: 16 }, { classId: "pretre", team: 0, x: 0, z: 10 }]);
      bot.reading = calm;
      const purse = (bot.purse = { money: 0, crowd, potion: "lifePotion", jewel: "" });
      const used: string[] = [];
      bot.useItem = (slot) => {
        used.push(purse[slot]);
        purse[slot] = "";
        return true;
      };
      dead.state.hp = 0;
      run(1);
      assert.deepEqual(used, []);
      if (crowd === "stone") addEffect(foe, "root", 3, "p2");
      else combat.setTarget("p1", "p2");
      run(1);
      assert.deepEqual(used, [crowd]);
    }
  });

  it("buys what suits it, within its money and one object by slot", () => {
    const { bot } = fight([{ classId: "arcaniste", team: 0, x: 0, z: 0 }, { classId: "gardien", team: 1, x: 0, z: 15 }]);
    const purse = (bot.purse = { money: 200, crowd: "", potion: "", jewel: "" });
    bot.shop([{ classId: "gardien", team: 1, bar: "" }]);
    assert.deepEqual([purse.jewel, purse.money], ["talisman", 0]);
    Object.assign(purse, { money: 800 });
    bot.shop([{ classId: "gardien", team: 1, bar: "" }]);
    assert.ok(purse.money >= 0 && purse.potion);
  });

  it("disarmed, it walks onto its weapons", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const { bot, all: [guardian, foe], run, combat } = fight([{ classId: "gardien", team: 0, x: 0, z: 0 }, { classId: "gardien", team: 1, x: 0, z: 2, bar: ["powerStrike", "riposte", "batteringRam", "guard"] }]);
    bot.reading = calm;
    run(1.5);
    foe.lastBlockAt = combat.now;
    foe.swingTimer = 1e9;
    foe.state.facing = Math.PI;
    combat.setTarget("p1", "p0");
    combat.useAbility("p1", "riposte");
    assert.ok(guardian.has("disarmed"));
    // (Its decisions may wait on a hesitation; the disarm alone would last 4 s.)
    run(2.5);
    assert.ok(!guardian.has("disarmed"));
  });

  it("an Arcanist changes into a toad the enemy its team does not strike, and leaves it alone", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const { bot, all, run } = fight([
      { classId: "arcaniste", team: 0, x: 0, z: 0, bar: ["firebolt", "frostbolt", "toad", "iceWall"] },
      { classId: "gardien", team: 1, x: 0, z: 15 },
      { classId: "pretre", team: 1, x: 4, z: 16 },
    ]);
    bot.reading = { ...calm, focus: "p1" };
    run(2.2);
    assert.ok(all[2].has("toad") && !all[1].has("toad"));
    run(4);
    assert.ok(all[2].has("toad"), "freed by its own team");
    assert.ok(all[1].state.hp < all[1].state.maxHp);
    // The Guardian down, only the toad is left: struck at once.
    all[1].state.hp = 0;
    run(1.6);
    assert.ok(!all[2].has("toad"));
  });

  it("an Arcanist leaves an image before a Blade, runs, and goes back to it; its Bubble when struck", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const { bot, all: [mage, blade], run, combat, used } = fight([
      { classId: "arcaniste", team: 0, x: 0, z: 4, bar: ["firebolt", "mirrorImage", "bubble", "frostbolt"] },
      { classId: "lame", team: 1, x: 0, z: 12 },
    ]);
    bot.reading = { ...calm, focus: "p1" };
    combat.setTarget(blade.id, mage.id);
    combat.attack(blade.id);
    run(6.5);
    assert.ok(used.includes("mirrorImage") && used.includes("mirrorReturn") && used.includes("bubble"), used.join(" "));
  });

  it("a toad is left alone while the only other enemy is a swarm of bats", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const { bot, all, run } = fight([
      { classId: "arcaniste", team: 0, x: 0, z: 0, bar: ["firebolt", "frostbolt", "bubble", "iceWall"] },
      { classId: "gardien", team: 1, x: 0, z: 15 },
      { classId: "lame", team: 1, x: 4, z: 16 },
    ]);
    bot.reading = { ...calm, focus: "p1" };
    addEffect(all[1], "toad", 6, "p0");
    addEffect(all[2], "batSwarm", 6, "p2");
    run(4);
    assert.ok(all[1].has("toad"));
  });

  it("a Dusk Blade opens the bleeds from afar, comes out behind her prey, and wounds it at the blows", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const { bot, all: [blade], run, used } = fight([
      { classId: "lame", team: 1, x: 0, z: 0, bar: ["bloodPact", "stalk", "openWound", "bite"] },
      { classId: "pretre", team: 0, x: 0, z: 12 },
    ]);
    bot.reading = { ...calm, focus: "p1" };
    run(5);
    assert.deepEqual([...new Set(used)].slice(0, 2), ["bloodPact", "stalk"], used.join(" "));
    assert.ok(used.includes("openWound"), used.join(" "));
    assert.ok(blade.state.z > 5);
  });

  it("a Dusk Blade calls her bleeding prey to her, all the more to stop its spell", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const { bot, all: [, priest], run, combat, used } = fight([
      { classId: "lame", team: 1, x: 0, z: 0, bar: ["bloodCall", "lacerate", "bite", "bloodMoon"] },
      { classId: "pretre", team: 0, x: 0, z: 9, life: 0.5 },
    ]);
    bot.reading = { ...calm, focus: "p1" };
    addEffect(priest, "bleeding", 6, "p0", { value: 1, perSource: true });
    combat.useAbility("p1", "heal");
    assert.equal(priest.state.castAbility, "heal");
    run(1.4);
    assert.ok(used.includes("bloodCall"), used.join(" "));
    assert.equal(priest.state.castAbility, "");
  });

  // A Dawn Blade alone with these fighters, at her best.
  const dawnBlade = (t: { after(run: () => void): void }, bar: string[], ...others: Parameters<typeof fight>[0]) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    return fight([{ classId: "lame", team: 0, x: 0, z: 0, bar }, ...others]);
  };

  it("a Dawn Blade throws her umbrella down the line that strikes the most, never through a toad", (t) => {
    const bar = ["thrownParasol", "sunstroke", "backlight", "soar"];
    const { bot, all, run } = dawnBlade(t, bar, { classId: "gardien", team: 1, x: 7, z: 0 }, { classId: "pretre", team: 1, x: 0, z: 5 }, { classId: "arcaniste", team: 1, x: 0, z: 9 });
    bot.reading = { ...calm, focus: "p1" };
    run(1.2);
    const lost = all.map((p) => p.state.maxHp - p.state.hp);
    assert.ok(lost[2] >= 100 && lost[3] >= 100, lost.join(" "));

    const other = dawnBlade(t, bar, { classId: "gardien", team: 1, x: 0, z: 9 }, { classId: "pretre", team: 1, x: 0, z: 6 });
    other.bot.reading = { ...calm, focus: "p1" };
    addEffect(other.all[2], "toad", 6, "p0");
    other.run(0.8);
    assert.ok(!other.used.includes("thrownParasol"), other.used.join(" "));

    const bats = dawnBlade(t, bar, { classId: "pretre", team: 1, x: 0, z: 9 }, { classId: "lame", team: 1, x: 0, z: 5 });
    bats.bot.reading = { ...calm, focus: "p1" };
    addEffect(bats.all[2], "batSwarm", 6, "p2");
    bats.run(0.8);
    assert.ok(!bats.used.includes("thrownParasol"), bats.used.join(" "));
  });

  it("a Dawn Blade does not stand idle before a rooted enemy that strikes nobody", (t) => {
    const { bot, all: [, foe], run, combat, used } = dawnBlade(t, ["thrust", "parasol", "sunstroke", "backlight"], { classId: "lame", team: 1, x: 0, z: 2 }, { classId: "pretre", team: 0, x: 0, z: 18 });
    bot.reading = { ...calm, focus: "p1" };
    // (After a Priest out of its reach.)
    combat.setTarget("p1", "p2");
    foe.state.attacking = true;
    addEffect(foe, "root", 8, "p0");
    run(2);
    assert.ok(used.includes("thrust"), used.join(" "));
  });

  it("a Dawn Blade dazzles whoever casts within her reach", (t) => {
    const { bot, all: [, priest], run, combat, used } = dawnBlade(t, ["thrust", "parasol", "sunstroke", "backlight"], { classId: "pretre", team: 1, x: 0, z: 9, life: 0.5 });
    bot.reading = { ...calm, focus: "p1" };
    combat.useAbility("p1", "heal");
    run(1.2);
    assert.ok(used.includes("backlight"), used.join(" "));
    assert.equal(priest.state.castAbility, "");
  });

  it("a Dawn Blade parries the spell meant for her rather than dazzle its author", (t) => {
    const { bot, run, combat, used } = dawnBlade(t, ["thrust", "parasol", "sunstroke", "backlight"], { classId: "arcaniste", team: 1, x: 0, z: 9 });
    bot.reading = calm;
    combat.setTarget("p1", "p0");
    combat.useAbility("p1", "firebolt");
    run(2);
    assert.ok(used.includes("parasol") && !used.includes("backlight"), used.join(" "));
  });

  it("a Dawn Blade plants her umbrella when an ally near her is shot at from outside, not from inside", (t) => {
    const planted = (z: number) => {
      const { bot, all: [, , mage], run, combat, used } = dawnBlade(t, ["thrust", "parasol", "sunstroke", "plantedParasol"], { classId: "pretre", team: 0, x: 2, z: 0, life: 0.5 }, { classId: "arcaniste", team: 1, x: 0, z });
      bot.reading = { ...calm, offense: 0 };
      combat.setTarget(mage.id, "p1");
      mage.state.attacking = true;
      run(0.8);
      return used.includes("plantedParasol");
    };
    assert.ok(planted(12));
    assert.ok(!planted(4));
  });

  it("a Dawn Blade keeps her Glints for Sunstroke, but takes them as life once low", (t) => {
    const healed = (life: number) => {
      const { bot, all: [blade], run, used } = dawnBlade(t, ["thrust", "parasol", "sunstroke", "daybreak"], { classId: "gardien", team: 1, x: 0, z: 18 });
      bot.reading = calm;
      blade.state.hp = Math.round(blade.state.maxHp * life);
      addEffect(blade, "glint", 12, blade.id, { value: 2 });
      run(0.6);
      return used.includes("daybreak");
    };
    assert.ok(healed(0.3));
    assert.ok(!healed(0.7));
  });

  const marksman = (t: { after(run: () => void): void }, team: 0 | 1, ...others: Parameters<typeof fight>[0]) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    return fight([{ classId: "tireur", team, x: 0, z: 0 }, ...others]);
  };

  it("a Mirage stands her mirrors where they shoot too, then bursts them beside the enemy", (t) => {
    const { bot, run, used } = marksman(t, 0, { classId: "pretre", team: 1, x: 0, z: 10 });
    bot.reading = { ...calm, focus: "p1" };
    run(3);
    assert.ok(used.includes("standingMirror") && used.includes("glassBead") && used.includes("mirrorRay"), used.join(" "));
    run(8);
    assert.ok(used.includes("highNoon"), used.join(" "));
  });

  it("a Mirage trades places with a mirror to get away from a Blade", (t) => {
    const { bot, run, all: [mirage, blade], used } = marksman(t, 0, { classId: "lame", team: 1, x: 0, z: 12 });
    // (Otherwise she bursts them on the Blade, which is as good.)
    mirage.cooldowns.set("highNoon", 1e9);
    bot.reading = { ...calm, focus: "p1" };
    run(3);
    // The Blade is on her, and stays there until she is gone.
    for (let i = 0; i < 20 && !used.includes("passage"); i++) {
      Object.assign(blade.state, { x: mirage.state.x, z: mirage.state.z + 2 });
      run(0.1);
    }
    assert.ok(used.includes("passage"), used.join(" "));
    assert.ok(Math.hypot(blade.state.x - mirage.state.x, blade.state.z - mirage.state.z) >= 7);
  });

  it("a Nightrunner signs a Contract, then hauls himself to his prey and empties his gun", (t) => {
    const { bot, run, used } = marksman(t, 1, { classId: "pretre", team: 0, x: 0, z: 14 });
    bot.reading = { ...calm, focus: "p1" };
    run(6);
    assert.ok(["contract", "grapple", "buckshot"].every((id) => used.includes(id)), used.join(" "));
    assert.ok(used.indexOf("contract") < used.indexOf("grapple"), used.join(" "));
  });

  it("a Nightrunner hides in his smoke from those who shoot at him from afar, not from a Blade", (t) => {
    const smokes = (classId: ClassId, z: number) => {
      const { bot, run, combat, all: [knave, foe], used } = marksman(t, 1, { classId, team: 0, x: 0, z });
      bot.reading = { ...calm, offense: 0 };
      knave.state.hp = Math.round(knave.state.maxHp * 0.3);
      combat.setTarget(foe.id, "p0");
      foe.state.attacking = true;
      run(1);
      return used.includes("smokeBomb");
    };
    assert.ok(smokes("arcaniste", 14));
    assert.ok(!smokes("lame", 2));
  });

  it("a Mirage with a kill in hand bursts her mirror before standing another, but not through a wall", (t) => {
    t.after(() => useArena(testArenaMap()));
    const first = (walled: boolean) => {
      const { bot, run, summons, all: [mirage, prey], used } = marksman(t, 0, { classId: "pretre", team: 1, x: 0, z: 2 });
      if (walled) useArena(testArenaMap({ boxes: [{ x: 0, z: 0, ry: 0, minX: -3, maxX: 3, minZ: -0.3, maxZ: 0.3, bottom: 0, top: 5, move: true, sight: true }] }));
      bot.reading = { ...calm, focus: "p1" };
      Object.assign(mirage.state, { x: -8, z: 0 });
      prey.state.hp = 140;
      const place = getAbility("standingMirror")!.effects.find((e) => e.type === "placeMirror")!;
      summons.placeMirror(mirage, { x: 0, z: -1.2 }, place);
      // (Her first decision comes at a moment drawn at random.)
      for (let i = 0; i < 40 && used.length === 0; i++) run(0.05);
      return used[0];
    };
    assert.equal(first(false), "highNoon");
    assert.notEqual(first(true), "highNoon");
  });

  it("a caster turns from a target in smoke to another, or walks up to it", (t) => {
    HUMAN_ERRORS.enabled = false;
    t.after(() => (HUMAN_ERRORS.enabled = true));
    const smoked = (...others: Parameters<typeof fight>[0]) => {
      const scene = fight([{ classId: "arcaniste", team: 0, x: 0, z: 0 }, { classId: "tireur", team: 1, x: 0, z: 14 }, ...others]);
      scene.bot.reading = { ...calm, focus: "p1" };
      scene.combat.useAbility("p1", "smokeBomb");
      scene.run(2.5);
      return scene;
    };
    assert.equal(smoked({ classId: "pretre", team: 1, x: 14, z: 0 }).all[0].targetId, "p2");
    assert.ok(smoked().all[0].state.z > 6, "it stood still before the smoke");
  });
});
