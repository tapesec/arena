import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_CONTROL_RULES, type ClassId, type Position } from "@arena/shared";
import { Commander, type CommanderBot, type CommanderInput } from "./commander";
import type { PlannerZone } from "./zonePlanner";

// Trois zones sur l'axe des x : A (départ de l'Aube, camp 0) en 0, B en 60, C en 120.
const zone = (values: Partial<PlannerZone>, x: number): PlannerZone => ({ owner: -1, capturer: -1, progress: 0, contested: false, stele: { x, z: 0 }, ...values });
const bot = (id: string, x: number, classId: ClassId = "gardien", ordered?: number): CommanderBot => ({ id, classId, position: { x, z: 0 }, ordered });
const team = (count: number, x: number): CommanderBot[] => Array.from({ length: count }, (_, i) => bot(`b${i}`, x + i * 0.5));

function input(values: Partial<CommanderInput>): CommanderInput {
  return {
    camp: 0,
    rules: DEFAULT_CONTROL_RULES,
    zones: [zone({}, 0), zone({}, 60), zone({}, 120)],
    bots: team(8, -10),
    enemies: [],
    enemiesAlive: 8,
    teamSize: 8,
    pickups: [],
    leader: null,
    rally: { x: -10, z: 0 },
    ...values,
  };
}

// Nombre de bots par objectif (« capture:0 », « hold:1 »…).
function counts(result: Map<string, { kind: string; zone: number }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of result.values()) out[`${a.kind}:${a.zone}`] = (out[`${a.kind}:${a.zone}`] ?? 0) + 1;
  return out;
}

test("au départ : la zone proche d'abord, assez de bots pour la prise la plus rapide, le reste vers les zones suivantes", () => {
  const result = new Commander().assign(input({}));
  const by = counts(result);
  assert.ok(by["capture:0"] >= DEFAULT_CONTROL_RULES.crowdFull, JSON.stringify(by));
  assert.ok(by["capture:1"] >= DEFAULT_CONTROL_RULES.crowdFull, JSON.stringify(by));
  assert.equal(result.size, 8);
  // Personne n'attend : aucune zone n'est tenue ni gardée par un ennemi en vue.
  assert.ok([...result.values()].every((a) => !a.waiting));
});

test("une zone à soi attaquée passe avant tout : un bot de plus que les ennemis en vue, au moins le groupe minimal", () => {
  const zones = [zone({ owner: 0, capturer: 1, progress: 0.4 }, 0), zone({}, 60), zone({}, 120)];
  const enemies: Position[] = [0, 1, 2, 3].map((i) => ({ x: 3 + i, z: 2 }));
  const by = counts(new Commander().assign(input({ zones, enemies, bots: team(8, 50) })));
  assert.ok(by["defend:0"] >= 5, JSON.stringify(by));
});

test("une zone tenue et calme garde ses gardiens, le reste attaque", () => {
  const zones = [zone({ owner: 0 }, 0), zone({}, 60), zone({ owner: 1 }, 120)];
  const by = counts(new Commander().assign(input({ zones, bots: team(8, 5), rules: { ...DEFAULT_CONTROL_RULES, botGuards: 1 } })));
  assert.equal(by["hold:0"], 1);
  assert.equal((by["capture:1"] ?? 0) + (by["capture:2"] ?? 0), 7);
  // Sans gardien (réglage par défaut) : toute l'équipe attaque.
  const none = counts(new Commander().assign(input({ zones, bots: team(8, 5), rules: { ...DEFAULT_CONTROL_RULES, botGuards: 0 } })));
  assert.equal(none["hold:0"], undefined);
});

test("l'ordre d'un joueur passe avant le choix du commandant", () => {
  const bots = [...team(7, -10), bot("ordered", -10, "lame", 2)];
  const result = new Commander().assign(input({ bots }));
  assert.deepEqual({ kind: result.get("ordered")?.kind, zone: result.get("ordered")?.zone, ordered: result.get("ordered")?.ordered }, { kind: "capture", zone: 2, ordered: true });
  // Défendre une zone calme sur ordre : on y tient comme une zone attaquée.
  const zones = [zone({ owner: 0 }, 0), zone({}, 60), zone({}, 120)];
  const defend = new Commander().assign(input({ zones, bots: [...team(7, 30), bot("ordered", 30, "lame", 0)] }));
  assert.equal(defend.get("ordered")?.kind, "defend");
  // Les autres bots ne sont pas envoyés tenir cette zone calme pour autant.
  assert.equal([...defend.values()].filter((a) => a.kind === "defend").length, 1);
});

test("regroupement : vers une zone adverse, un bot en route attend à la zone de repli que le groupe soit au complet", () => {
  const zones = [zone({ owner: 0 }, 0), zone({ owner: 0 }, 60), zone({ owner: 1 }, 120)];
  const commander = new Commander();
  // Deux bots déjà en chemin, les autres loin derrière : pas assez nombreux, ils attendent à la zone B (repli).
  const spread = [bot("a", 90), bot("b", 91), bot("c", 20), bot("d", 5), bot("e", 6)];
  const first = commander.assign(input({ zones, bots: spread, rules: { ...DEFAULT_CONTROL_RULES, botGuards: 0 } }));
  assert.equal(first.get("a")?.kind, "capture");
  assert.equal(first.get("a")?.waiting, true);
  assert.deepEqual(first.get("a")?.rally, { x: 60, z: 0 });
  // Regroupés à la zone B : ils partent.
  const gathered = ["a", "b", "c", "d", "e"].map((id, i) => bot(id, 58 + i));
  const second = commander.assign(input({ zones, bots: gathered, rules: { ...DEFAULT_CONTROL_RULES, botGuards: 0 } }));
  assert.ok([...second.values()].every((a) => a.kind === "capture" && !a.waiting), JSON.stringify([...second.values()].map((a) => a.waiting)));
  // En chemin, un bot traîne derrière : ceux qui sont partis continuent.
  const moving = [bot("a", 95), bot("b", 96), bot("c", 97), bot("d", 60), bot("e", 61)];
  const third = commander.assign(input({ zones, bots: moving, rules: { ...DEFAULT_CONTROL_RULES, botGuards: 0 } }));
  assert.equal(third.get("a")?.waiting, false);
  // Sans rayon de regroupement, chacun y va seul.
  const alone = new Commander().assign(input({ zones, bots: spread, rules: { ...DEFAULT_CONTROL_RULES, botGuards: 0, botRegroupRadius: 0 } }));
  assert.ok([...alone.values()].every((a) => !a.waiting));
});

test("un bot occupé par un autre ordre (Suivez-moi) ne retient pas son groupe", () => {
  const zones = [zone({ owner: 0 }, 0), zone({ owner: 0 }, 60), zone({ owner: 1 }, 120)];
  const bots = [bot("a", 58), bot("b", 59), bot("c", 60), { ...bot("suiveur", 0), detached: true }];
  const result = new Commander().assign(input({ zones, bots }));
  assert.ok(["a", "b", "c"].every((id) => result.get(id)?.kind === "capture" && !result.get(id)?.waiting), JSON.stringify([...result]));
  // Il reçoit quand même un objectif, pour quand son ordre cessera.
  assert.equal(result.get("suiveur")?.waiting, false);
});

test("ramassage : un bot quand il y a de quoi ramasser, une Lame de préférence", () => {
  const bots = [...team(7, -10), bot("lame", -10, "lame")];
  const pickups = [{ x: 30, z: 10 }, { x: 40, z: -10 }];
  const result = new Commander().assign(input({ bots, pickups }));
  assert.equal(result.get("lame")?.kind, "collect");
  assert.equal([...result.values()].filter((a) => a.kind === "collect").length, 1);
  const none = new Commander().assign(input({ bots, pickups: [pickups[0]] }));
  assert.ok([...none.values()].every((a) => a.kind !== "collect"));
});

test("adversaires morts : la zone adverse passe devant une zone neutre à la même distance", () => {
  const zones = [zone({}, 0), zone({ owner: 0 }, 60), zone({ owner: 1 }, 120)];
  const bots = team(3, 60);
  // Zone adverse notée un peu moins qu'une zone neutre : sans le bonus des adversaires morts, la zone neutre l'emporte.
  const rules = { ...DEFAULT_CONTROL_RULES, botGuards: 0, botScoreSteal: 90 };
  const alive = counts(new Commander().assign(input({ zones, bots, rules })));
  const dead = counts(new Commander().assign(input({ zones, bots, enemiesAlive: 0, rules })));
  assert.equal(alive["capture:0"], 3, JSON.stringify(alive));
  assert.equal(dead["capture:2"], 3, JSON.stringify(dead));
});

test("chef humain : l'objectif le plus proche de lui reçoit le gros de l'équipe", () => {
  const bots = team(8, 60);
  const zones = [zone({}, 0), zone({ owner: 0 }, 60), zone({}, 120)];
  const toC = counts(new Commander().assign(input({ zones, bots, leader: { x: 110, z: 0 } })));
  const toA = counts(new Commander().assign(input({ zones, bots, leader: { x: 10, z: 0 } })));
  assert.ok(toC["capture:2"] > toC["capture:0"], JSON.stringify(toC));
  assert.ok(toA["capture:0"] > toA["capture:2"], JSON.stringify(toA));
});
