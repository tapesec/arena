import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { SKIRMISH_CLASSES, type KillEvent, isSkirmishClass } from "@arena/shared";
import { CHARACTER_NAMES } from "../characters";
import { KILL_LINES, WELCOME, allVoiceFiles } from "./announcerLines";
import { Commentary } from "./commentary";

// A commentary whose lines last 2 seconds, always said by the first voice.
function open(seconds: number | null = 2) {
  const said: string[] = [];
  const commentary = new Commentary((file) => (said.push(file.replace("voices/cora/", "").replace(".m4a", "")), Promise.resolve(seconds)), () => 0);
  // (The length of a line is known a moment after its start.)
  const at = async (now: number) => (commentary.update(now), await Promise.resolve(), await Promise.resolve());
  return { commentary, said, at };
}
const kill = (more: Partial<KillEvent> = {}): KillEvent => ({
  victimName: "a", victimTeam: 1, victimClass: "gardien", killerName: "b", killerClass: "lame", killerTeam: 0, abilityId: "auto", ...more,
});

describe("Announcers", () => {
  it("say each death in the way of whoever struck, never twice the same line in a row", async () => {
    const { commentary, said, at } = open();
    for (const now of [0, 10, 20]) {
      commentary.kill(kill(), now);
      await at(now + 0.1);
      await at(now + 0.4);
    }
    assert.deepEqual(said, ["Kasa-cuts-Gloam-down-to-size", "Kasa-slices-right-through-Gloam", "Kasa-cuts-Gloam-down-to-size"]);
  });

  it("say only the most important of the deaths that come together", async () => {
    const { commentary, said, at } = open();
    commentary.kill(kill(), 0);
    commentary.kill(kill({ victimClass: "pretre", feat: { kind: "double", classId: "lame", team: 0 } }), 0.1);
    commentary.kill(kill({ victimTeam: 0, victimClass: "arcaniste", killerTeam: 1, killerClass: "pretre" }), 0.2);
    await at(1);
    await at(5);
    assert.deepEqual(said, ["Double-kill-Kasa-is-on-fire"]);
  });

  it("never speak over each other: a death waits for the end of the line, a word is dropped, old news too", async () => {
    const { commentary, said, at } = open();
    commentary.kill(kill(), 0);
    await at(0.3);
    commentary.word("cast", 1);
    commentary.kill(kill({ victimClass: "pretre" }), 1);
    await at(2);
    assert.equal(said.length, 1);
    await at(2.4);
    assert.equal(said[1], "Kasa-cuts-Lull-down-to-size");
    commentary.kill(kill(), 10);
    await at(20);
    assert.equal(said.length, 2);
    commentary.word("cast", 21);
    assert.equal(said[2], "Spell-Breaker");
  });

  it("speak of the crowd at its first stone and at its first peel, once each in the match", async () => {
    const { commentary, said, at } = open();
    for (const [act, now] of [["stone", 0], ["stone", 10], ["banana", 20], ["banana", 30], ["stone", 40]] as const) {
      commentary.crowd(act, now);
      await at(now);
    }
    assert.deepEqual(said, ["Looks-like-the-crowd-wants-in", "Is-that-a-banana-peel"]);
  });

  it("speak of the crowd at its next throw when a death was said instead, or cut the line short", async () => {
    const said: string[] = [];
    const commentary = new Commentary((file) => (said.push(file.split("/")[2]), Promise.resolve(3)), () => 0, () => said.push("cut"));
    const at = async (now: number) => (commentary.update(now), await Promise.resolve(), await Promise.resolve());
    commentary.kill(kill(), 0);
    commentary.crowd("stone", 0.1);
    await at(0.4);
    commentary.crowd("stone", 10);
    await at(10);
    assert.ok(commentary.word("cast", 11));
    await at(11);
    commentary.crowd("stone", 20);
    await at(20);
    commentary.kill(kill(), 30);
    await at(30.4);
    commentary.crowd("stone", 40);
    await at(40);
    assert.deepEqual(said.filter((line) => line !== "cut").map((line) => line.replace(".m4a", "")), [
      "Kasa-cuts-Gloam-down-to-size",
      "Looks-like-the-crowd-wants-in",
      "Spell-Breaker",
      "Looks-like-the-crowd-wants-in",
      said.filter((line) => line !== "cut")[4].replace(".m4a", ""),
    ]);
    assert.match(said.at(-1)!, /^Kasa/);
  });

  it("speak of the crowd at its next throw when the line never came", async () => {
    const said: string[] = [];
    let late: (seconds: number | null) => void = () => {};
    const commentary = new Commentary((file) => (said.push(file.split("/")[2]), said.length === 1 ? new Promise((done) => (late = done)) : Promise.resolve(2)), () => 0);
    commentary.crowd("stone", 0);
    assert.ok(commentary.word("cast", 3.5));
    late(null);
    await Promise.resolve();
    await Promise.resolve();
    commentary.crowd("stone", 20);
    assert.deepEqual(said.slice(2), ["Looks-like-the-crowd-wants-in.m4a"]);
  });

  it("say the word of a good timing before a death not announced yet, which follows", async () => {
    const { commentary, said, at } = open(1);
    commentary.kill(kill(), 0);
    commentary.word("charge", 0.1);
    await at(0.5);
    assert.deepEqual(said, ["Charge-Breaker"]);
    await at(1.2);
    assert.deepEqual(said, ["Charge-Breaker", "Kasa-cuts-Gloam-down-to-size"]);
  });

  it("lose no death to a word: two that follow each other during it are both said after it", async () => {
    const { commentary, said, at } = open(1);
    commentary.kill(kill(), 0);
    commentary.word("charge", 0.1);
    await at(0.5);
    commentary.kill(kill({ victimClass: "pretre" }), 0.8);
    for (let now = 0.9; now < 4; now += 0.1) await at(now);
    assert.deepEqual(said, ["Charge-Breaker", "Kasa-cuts-Gloam-down-to-size", "Kasa-cuts-Lull-down-to-size"]);
  });

  it("nor the last of two that fall together around a word, long as the first line is", async () => {
    const lengths = [1.4, 3.4, 2];
    const said: string[] = [];
    const commentary = new Commentary((file) => Promise.resolve(lengths[said.push(file.split("/")[2]) - 1] ?? 2), () => 0);
    for (let i = 0; i < 90; i++) {
      const now = i / 10;
      if (i === 0) commentary.kill(kill(), now);
      if (i === 2) commentary.word("charge", now);
      if (i === 6) commentary.kill(kill({ victimClass: "pretre" }), now);
      commentary.update(now);
      await Promise.resolve();
      await Promise.resolve();
    }
    assert.deepEqual(said, ["Charge-Breaker.m4a", "Kasa-cuts-Gloam-down-to-size.m4a", "Kasa-cuts-Lull-down-to-size.m4a"]);
  });

  it("a line that could not play leaves the floor", async () => {
    const { commentary, said } = open(null);
    commentary.welcome(0);
    await Promise.resolve();
    commentary.word("dodge", 0.1);
    assert.deepEqual(said, [WELCOME.replace(".m4a", ""), "Untouchable"]);
  });

  it("the winning camp is named after the last death, then the rest follows, once", async () => {
    const { commentary, said, at } = open();
    let done = 0;
    commentary.kill(kill(), 0);
    commentary.matchWon(1, 0, () => done++);
    for (let now = 0; now < 2.5; now += 0.1) await at(now);
    assert.deepEqual(said, ["Kasa-cuts-Gloam-down-to-size"]);
    await at(2.7);
    assert.deepEqual(said[1], "Dusk-wins-the-match");
    await at(4.5);
    assert.equal(done, 0);
    await at(4.8);
    await at(4.9);
    assert.equal(done, 1);
    assert.equal(said.length, 2);
  });

  it("nothing more is said once the results are up", async () => {
    const { commentary, said, at } = open();
    let done = false;
    commentary.kill(kill(), 0);
    commentary.matchWon(0, 0, () => (done = true));
    commentary.hush();
    await at(15);
    assert.deepEqual([said, done], [[], false]);
  });

  it("without sound, the end of the match does not wait", async () => {
    const { commentary, at } = open(null);
    let done = false;
    commentary.kill(kill(), 0);
    commentary.matchWon(0, 0, () => (done = true));
    for (let now = 0; now < 1; now += 0.1) await at(now);
    assert.ok(done);
  });

  it("nobody is the last one standing if they fall at the same moment; the zone kills without a word", async () => {
    const { commentary, said, at } = open();
    commentary.kill(kill({ feat: { kind: "lastStanding", classId: "lame", team: 0 } }), 0);
    commentary.kill(kill({ victimClass: "lame", victimTeam: 0, killerName: "", killerClass: undefined, killerTeam: -1 }), 0.1);
    await at(1);
    assert.deepEqual(said, []);
  });

  it("know every character of the 3v3, and have every line recorded", () => {
    for (const team of [0, 1]) {
      for (const classId of SKIRMISH_CLASSES.filter((id) => isSkirmishClass(id, team))) {
        const name = CHARACTER_NAMES[classId]?.[team];
        assert.ok(name && KILL_LINES[name], `${classId} of team ${team} has no name or no line`);
      }
    }
    const files = allVoiceFiles();
    assert.equal(files.length, 1 + 2 + 2 * (3 + 2 + 7 + 144 + 48));
    // The recordings are out of git: checked where they are (not in the CI).
    const folder = fileURLToPath(new URL("../../public/", import.meta.url));
    if (existsSync(`${folder}voices`)) assert.deepEqual(files.filter((file) => !existsSync(folder + file)), []);
  });
});
