import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PLAYER_RADIUS, getAbility, holdBehindWalls, iceWallLine, iceWallOf, skirmishClass, testArenaMap, useArena, type ClassId } from "@arena/shared";
import { CombatSystem } from "../CombatSystem";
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
    const combat = new CombatSystem({ broadcast: () => {}, sendTo: () => {} }, () => 0.99); // (no block nor dodge)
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
        combat.tick(0.05);
      }
    };
    return { bot, all, run, combat };
  }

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

  const calm = { killTime: new Map(), deathTime: new Map(), focus: "p1", danger: null, dangerAttackers: [], offense: 1, healing: null };

  it("a caster with none of its starter spells still fights from afar", () => {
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
});
