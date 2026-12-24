import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { CLASSES } from "@arena/shared";
import { CombatMeter, barOutput, readTeam, type Fighter } from "./skirmishReading";

const fighter = (id: string, team: number, classId: "gardien" | "pretre", x: number, hp?: number, abilities?: string[]): Fighter => {
  const classDef = CLASSES[classId];
  return {
    id,
    team,
    classDef,
    abilities: abilities ?? (classId === "gardien" ? ["powerStrike", "charge", "shieldBash"] : ["heal", "smite", "lightStep"]),
    hp: hp ?? classDef.maxHp,
    maxHp: classDef.maxHp,
    x,
    z: 0,
    ranged: classId === "pretre",
    casting: "",
    castTarget: null,
  };
};

describe("Reading of a 3v3 fight", () => {
  it("estimates what a bar can deal: the weapon of the melee, and each damaging ability", () => {
    const gardien = fighter("g", 0, "gardien", 0);
    assert.ok(barOutput(gardien) > barOutput({ ...gardien, abilities: ["protectiveLeap"] }));
    assert.equal(barOutput({ ...fighter("p", 0, "pretre", 0), abilities: ["heal"] }), 0);
  });

  it("strikes the enemy it kills the quickest, and keeps it while no other is clearly quicker", () => {
    const team = [fighter("a1", 0, "gardien", 0), fighter("a2", 0, "gardien", 1)];
    const hurt = fighter("e1", 1, "gardien", 3, 400);
    const fresh = fighter("e2", 1, "gardien", 3);
    const meter = new CombatMeter();
    const first = readTeam(0, [...team, hurt, fresh], meter.rates(0), null);
    assert.equal(first.focus, "e1");
    // e2 a little hurt now, e1 healed back a bit: e1 stays the target.
    const later = readTeam(0, [...team, { ...hurt, hp: 700 }, { ...fresh, hp: 650 }], meter.rates(0), "e1");
    assert.equal(later.focus, "e1");
  });

  it("goes for the healer first when it is not much harder to kill", () => {
    const team = [fighter("a1", 0, "gardien", 0), fighter("a2", 0, "pretre", -10)];
    const healer = fighter("e1", 1, "pretre", 3, 1100);
    const tank = fighter("e2", 1, "gardien", 3, 1250);
    assert.equal(readTeam(0, [...team, healer, tank], new CombatMeter().rates(0), null).focus, "e1");
  });

  it("saves an ally dying quickly when no enemy can be killed before, and presses on otherwise", () => {
    const meter = new CombatMeter();
    for (let t = 0; t < 4; t += 0.5) meter.record("damage", "e1", "a2", 100, t);
    const ally = fighter("a2", 0, "pretre", -2, 600);
    const team = [fighter("a1", 0, "gardien", 0), ally];
    const tank = fighter("e1", 1, "gardien", 2);
    const saving = readTeam(0, [...team, tank], meter.rates(4), null);
    assert.equal(saving.danger, "a2");
    assert.deepEqual(saving.dangerAttackers, ["e1"]);
    assert.ok(saving.offense < 0.5, `offense ${saving.offense}`);
    // The same enemy almost dead: the kill comes first.
    const pressing = readTeam(0, [...team, { ...tank, hp: 60 }], meter.rates(4), null);
    assert.ok(pressing.offense > 0.5, `offense ${pressing.offense}`);
  });

  it("forgets what happened before its window, and everything on a new round", () => {
    const meter = new CombatMeter();
    meter.record("damage", "e1", "a1", 500, 0);
    assert.equal(meter.rates(10).taken.size, 0);
    meter.record("heal", "p", "a1", 300, 10);
    meter.clear();
    assert.equal(meter.rates(10).healed.size, 0);
  });

  it("points out an enemy casting a heal", () => {
    const priest = { ...fighter("e1", 1, "pretre", 20), casting: "heal", castTarget: "e1" };
    assert.equal(readTeam(0, [fighter("a1", 0, "gardien", 0), priest], new CombatMeter().rates(0), null).healing, "e1");
  });
});
