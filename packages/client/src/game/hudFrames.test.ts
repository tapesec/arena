import assert from "node:assert/strict";
import { test } from "node:test";
import { PERMANENT } from "@arena/shared";
import { buildFoes, hiddenBySmoke, lostLife, buildLoading, buildMatchFrame, buildTeammates, effectFrames, roundRemaining, askingUs } from "./hudFrames";
import type { MatchStateView } from "./matchState";
import type { PlayerView, PlayerVisual } from "./PlayerVisual";

const player = (sessionId: string, state: Partial<PlayerView>) => ({ sessionId, state }) as unknown as PlayerVisual;

test("décompte des effets : au dixième dans les dernières secondes, sauf en version grossière", () => {
  assert.equal(roundRemaining(5.2, false), 6);
  assert.equal(roundRemaining(2.31, false), 2.4);
  assert.equal(roundRemaining(0.01, false), 0.1);
  assert.equal(roundRemaining(2.31, true), 3);
});

test("effets : permanent sans durée, source nommée", () => {
  const state = { effects: [{ kind: "rampart", remaining: PERMANENT, duration: PERMANENT, source: "g", value: 0 }] } as unknown as PlayerView;
  assert.deepEqual(effectFrames(state, (id) => (id === "g" ? "Gardien" : "")), [
    { kind: "rampart", remaining: null, duration: null, sourceId: "g", source: "Gardien" },
  ]);
});

test("cadre de la partie vu depuis l'une ou l'autre équipe", () => {
  const state = { phase: "fighting", phaseTimeLeft: 4.2, winner: -1, time: 0, round: 3, wins0: 2, wins1: 0, roundWinner: 0 } as MatchStateView;
  const blue = buildMatchFrame(state, 0);
  assert.equal(blue.timeLeft, 5);
  assert.deepEqual([blue.round?.mine, blue.round?.theirs, blue.round?.result], [2, 0, "won"]);
  const red = buildMatchFrame(state, 1);
  assert.deepEqual([red.round?.mine, red.round?.theirs, red.round?.result], [0, 2, "lost"]);
});

test("équipe : soi d'abord, puis les joueurs, puis les bots ; les adversaires n'y sont pas", () => {
  const self = player("me", { team: 0, name: "Moi", isBot: false, classId: "" });
  const players = [
    player("bot", { team: 0, name: "Bot", isBot: true, classId: "lame" }),
    player("foe", { team: 1, name: "Adversaire", isBot: false, classId: "" }),
    player("mate", { team: 0, name: "Ami", isBot: false, classId: "pretre" }),
    self,
  ];
  assert.deepEqual(buildTeammates(self, players).map((m) => m.id), ["me", "mate", "bot"]);
});

test("opposing team: neither one's own side nor what it summons, always in the same order", () => {
  const at = (id: string, team: number, more: Partial<PlayerView> = {}) => player(id, { team, name: id, classId: "pretre", hp: 10, maxHp: 20, x: 0, z: 0, effects: [] as unknown as PlayerView["effects"], ...more });
  const self = at("me", 0);
  const players = [at("foe2", 1), self, at("foe1", 1, { hp: 0 }), at("imp", 1, { owner: "foe1" }), at("mate", 0)];
  const foes = buildFoes(self, players, players[2], (id) => id);
  assert.deepEqual(foes.map((foe) => [foe.id, foe.hp, foe.isTarget, foe.isSelf]), [["foe2", 10, false, false], ["foe1", 0, true, false]]);
});

test("chargement : sa propre progression vient du suivi local", () => {
  const loading = new Map([
    ["me", { name: "Moi", team: 0, isBot: false, progress: 10 }],
    ["bot", { name: "Bot", team: 1, isBot: true, progress: 100 }],
  ]);
  assert.deepEqual(buildLoading(loading, "me", 55).map((l) => [l.id, l.progress, l.isSelf]), [["me", 55, true], ["bot", 100, false]]);
  assert.deepEqual(buildLoading(undefined, "me", 55), []);
});

test("trading places: only the player asked is called, and only in the lobby", () => {
  const member = (name: string, session: string, asks = "") => ({ name, session, asks, refusedBy: "", team: 0, ready: false, leader: false, place: "lobby" as const });
  const state = { phase: "classSelect" as const, party: "CODE", partyMembers: new Map([["m1", member("A", "s1")], ["m2", member("B", "s2", "m1")], ["m3", member("C", "")]]) };
  assert.deepEqual(askingUs(state, "s1"), ["B"]);
  assert.deepEqual(askingUs(state, "s2"), []);
  assert.deepEqual(askingUs(state, "unknown"), []);
  assert.deepEqual(askingUs({ ...state, phase: "loading" }, "s1"), []);
  assert.deepEqual(askingUs({ ...state, party: "" }, "s1"), []);
});

test("smoke hides whoever is behind it or in it, but not at arm's length, nor one's own prey, nor an ally", () => {
  const at = (id: string, z: number, effects: object[] = [], team = id === "foe" ? 1 : 0) => player(id, { x: 0, z, team, effects: effects as unknown as PlayerView["effects"] });
  const clouds = [{ x: 0, z: 10, radius: 5 }];
  const me = at("me", 0);
  assert.ok(hiddenBySmoke(me, at("foe", 10), clouds) && hiddenBySmoke(me, at("foe", 20), clouds));
  assert.ok(!hiddenBySmoke(me, at("foe", 4), clouds) && !hiddenBySmoke(me, at("foe", 10), []));
  assert.ok(!hiddenBySmoke(at("me", 9), at("foe", 11), clouds));
  assert.ok(!hiddenBySmoke(me, at("foe", 10, [{ kind: "contract", source: "me" }]), clouds));
  assert.ok(hiddenBySmoke(me, at("foe", 10, [{ kind: "contract", source: "other" }]), clouds));
  assert.ok(!hiddenBySmoke(me, at("friend", 10), clouds) && !hiddenBySmoke(me, at("friend", 20), clouds));
});

test("only Consumption takes life off the greatest one", () => {
  assert.equal(lostLife({ effects: [] }), 0);
  assert.equal(lostLife({ effects: [{ kind: "snare", value: 0.4 }] }), 0);
  assert.equal(lostLife({ effects: [{ kind: "snare", value: 0.4 }, { kind: "withered", value: 120 }] }), 120);
});
