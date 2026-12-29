import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { skirmishClass, testArenaMap, useArena, type ClassId, type KillEvent } from "@arena/shared";
import { CombatSystem } from "./CombatSystem";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { PlayerState } from "./state";

useArena(testArenaMap());
const CLASSES: ClassId[] = ["lame", "pretre", "gardien"];

let kills: KillEvent[];
let combat: CombatSystem;
beforeEach(() => {
  kills = [];
  combat = new CombatSystem({ broadcast: (type, message) => void (type === "kill" && kills.push(message as KillEvent)), sendTo: () => {} }, () => 0.99);
  for (const team of [0, 1]) for (const classId of CLASSES) spawn(classId, team);
});
function spawn(classId: ClassId, team: number) {
  const classDef = skirmishClass(classId, team);
  const state = new PlayerState();
  Object.assign(state, { team, classId, name: classId, x: team * 3, z: 20 });
  initVitals(state, classDef);
  combat.add(new PlayerRuntime(`${classId}${team}`, state, classDef));
}
const strike = (killer: string, victim: string) => (combat as any).dealDamage(combat.players.get(killer), combat.players.get(victim), 1e6, "auto");
const wait = (seconds: number) => {
  for (let t = 0; t < seconds; t += 0.05) combat.tick(0.05);
};
const last = () => kills.at(-1)?.feat && `${kills.at(-1)!.feat!.kind} ${kills.at(-1)!.feat!.classId}${kills.at(-1)!.feat!.team}`;

describe("Big moments of the deaths", () => {
  it("first blood once, then a double kill, then the team wiped out", () => {
    strike("lame0", "lame1");
    assert.equal(last(), "firstBlood lame0");
    strike("lame0", "pretre1");
    assert.equal(last(), "double lame0");
    strike("lame0", "gardien1");
    assert.equal(last(), "wipe lame0");
    assert.equal(kills.length, 3);
  });

  it("two kills far apart are no double kill, and a new round starts from nothing, first blood aside", () => {
    strike("lame0", "lame1");
    wait(11);
    strike("lame0", "pretre1");
    assert.equal(last(), undefined);
    for (const id of combat.players.keys()) combat.resetForRound(id, { x: 0, z: 20 }, 0);
    strike("lame0", "lame1");
    assert.equal(last(), undefined);
  });

  it("two last fighters who fall together: a draw, without a big moment for the second", () => {
    strike("lame0", "pretre1");
    strike("lame0", "gardien1");
    for (const victim of ["pretre0", "gardien0"]) strike("lame1", victim);
    strike("lame1", "lame0");
    assert.equal(last(), "lastStanding lame1");
    strike("lame0", "lame1");
    assert.equal(last(), undefined);
  });

  it("the only fighter left in the arena is the last one standing, whatever killed the other", () => {
    for (const victim of ["lame0", "pretre0"]) strike("lame1", victim);
    for (const victim of ["lame1", "pretre1"]) strike("gardien0", victim);
    combat.zoneDamage("gardien1", 1e6);
    assert.equal(last(), "lastStanding gardien0");
    assert.equal(kills.at(-1)!.killerName, "");
  });
});
