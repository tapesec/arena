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

// Le Kraken, loin sur le côté de la carte ; ces essais se font avec un groupe de 7 bots.
const kraken = { position: { x: 60, z: -60 }, hp: 1 };
const kinput = (values: Partial<CommanderInput>) => input({ rules: { ...DEFAULT_CONTROL_RULES, botBossGroup: 7 }, ...values });
const held = [zone({ owner: 0 }, 0), zone({ owner: 0 }, 60), zone({ owner: 0 }, 120)];

test("Kraken : toute l'équipe y va quand les adversaires sont morts, pas quand ils sont tous en vie", () => {
  const zones = [zone({ owner: 0 }, 0), zone({ owner: 0 }, 60), zone({ owner: 1 }, 120)];
  const wiped = counts(new Commander().assign(kinput({ zones, bots: team(8, 60), boss: kraken, enemiesAlive: 0 })));
  assert.equal(wiped["boss:-1"], 8, JSON.stringify(wiped));
  const alive = counts(new Commander().assign(kinput({ zones, bots: team(8, 60), boss: kraken, enemiesAlive: 8 })));
  assert.equal(alive["boss:-1"], undefined, JSON.stringify(alive));
  // Réglage à 0 : jamais.
  const off = counts(new Commander().assign(kinput({ zones, bots: team(8, 60), boss: kraken, enemiesAlive: 0, rules: { ...DEFAULT_CONTROL_RULES, botBossGroup: 7, botScoreBoss: 0 } })));
  assert.equal(off["boss:-1"], undefined);
});

test("Kraken : jamais pendant qu'une zone de son camp est attaquée, ni avec trop peu de bots", () => {
  const attacked = [zone({ owner: 0, capturer: 1, progress: 0.3 }, 0), zone({ owner: 0 }, 60), zone({ owner: 0 }, 120)];
  const defending = counts(new Commander().assign(kinput({ zones: attacked, bots: team(8, 60), boss: kraken, enemiesAlive: 1 })));
  assert.equal(defending["boss:-1"], undefined, JSON.stringify(defending));
  // Cinq bots en vie pour un groupe de 7 : personne n'y va (ni au compte-gouttes).
  const few = counts(new Commander().assign(kinput({ zones: held, bots: team(5, 60), boss: kraken, enemiesAlive: 0 })));
  assert.equal(few["boss:-1"], undefined, JSON.stringify(few));
});

test("Kraken : des adversaires en vue près de lui retiennent l'équipe ; occupés loin de lui, ils comptent comme une occasion", () => {
  const near: Position[] = [0, 1, 2].map((i) => ({ x: 55 + i, z: -50 }));
  const far: Position[] = [0, 1, 2, 3, 4, 5].map((i) => ({ x: 200 + i, z: 100 }));
  const blocked = counts(new Commander().assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemies: near, enemiesAlive: 3 })));
  assert.equal(blocked["boss:-1"], undefined, JSON.stringify(blocked));
  // Six adversaires en vie : pas assez de morts, sauf si on les voit tous occupés loin de lui.
  const none = counts(new Commander().assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemiesAlive: 6 })));
  const busy = counts(new Commander().assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemies: far, enemiesAlive: 6 })));
  assert.equal(none["boss:-1"], undefined, JSON.stringify(none));
  assert.equal(busy["boss:-1"], 8, JSON.stringify(busy));
});

test("Kraken : engagé, le groupe continue avec deux bots de moins, abandonne au-delà, sauf Kraken presque mort", () => {
  const commander = new Commander();
  const first = counts(commander.assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemiesAlive: 0 })));
  assert.equal(first["boss:-1"], 8);
  const five = counts(commander.assign(kinput({ zones: held, bots: team(5, 60), boss: { ...kraken, hp: 0.6 }, enemiesAlive: 2 })));
  assert.equal(five["boss:-1"], 5, JSON.stringify(five));
  const four = counts(commander.assign(kinput({ zones: held, bots: team(4, 60), boss: { ...kraken, hp: 0.6 }, enemiesAlive: 2 })));
  assert.equal(four["boss:-1"], undefined, JSON.stringify(four));
  // Presque mort : ceux qui restent l'achèvent.
  const other = new Commander();
  other.assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemiesAlive: 0 }));
  const finish = counts(other.assign(kinput({ zones: held, bots: team(3, 60), boss: { ...kraken, hp: 0.2 }, enemiesAlive: 2 })));
  assert.equal(finish["boss:-1"], 3, JSON.stringify(finish));
});

test("Kraken : l'ordre d'un joueur y envoie ceux qui l'ont reçu, même quand le commandant n'irait pas", () => {
  const zones = [zone({ owner: 0, capturer: 1, progress: 0.3 }, 0), zone({ owner: 0 }, 60), zone({ owner: 0 }, 120)];
  const bots = [...team(6, 60), { ...bot("o1", 60), orderedBoss: true }, { ...bot("o2", 61), orderedBoss: true }];
  const result = new Commander().assign(kinput({ zones, bots, boss: kraken, enemiesAlive: 8 }));
  assert.deepEqual({ kind: result.get("o1")?.kind, ordered: result.get("o1")?.ordered, waiting: result.get("o1")?.waiting }, { kind: "boss", ordered: true, waiting: false });
  assert.equal([...result.values()].filter((a) => a.kind === "boss").length, 2);
});

test("Kraken : pas d'engagement de trop loin ni avec moins de deux zones ; engagé, une zone attaquée ne prend que ses défenseurs", () => {
  const farTeam = counts(new Commander().assign(kinput({ zones: held, bots: team(8, 200), boss: kraken, enemiesAlive: 0 })));
  assert.equal(farTeam["boss:-1"], undefined, JSON.stringify(farTeam));
  const oneZone = [zone({ owner: 1 }, 0), zone({ owner: 0 }, 60), zone({ owner: 1 }, 120)];
  const poor = counts(new Commander().assign(kinput({ zones: oneZone, bots: team(8, 60), boss: kraken, enemiesAlive: 0 })));
  assert.equal(poor["boss:-1"], undefined, JSON.stringify(poor));
  const commander = new Commander();
  commander.assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemiesAlive: 0 }));
  const attacked = [zone({ owner: 0, capturer: 1, progress: 0.3 }, 0), zone({ owner: 0 }, 60), zone({ owner: 0 }, 120)];
  const split = counts(commander.assign(kinput({ zones: attacked, bots: team(8, 60), boss: { ...kraken, hp: 0.6 }, enemies: [{ x: 2, z: 2 }], enemiesAlive: 1 })));
  assert.equal(split["defend:0"], 3, JSON.stringify(split));
  assert.equal(split["boss:-1"], 5, JSON.stringify(split));
});

test("Kraken, combat commencé : une zone attaquée et une zone adverse à prendre ne lui retirent que les défenseurs", () => {
  const commander = new Commander();
  commander.assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemiesAlive: 0 }));
  const zones = [zone({ owner: 0, capturer: 1, progress: 0.3 }, 0), zone({ owner: 0 }, 60), zone({ owner: 1 }, 120)];
  const by = counts(commander.assign(kinput({ zones, bots: team(8, 60), boss: { ...kraken, hp: 0.6 }, enemies: [{ x: 2, z: 2 }], enemiesAlive: 1 })));
  assert.deepEqual(by, { "defend:0": 3, "boss:-1": 5 });
  // Une zone calme défendue sur ordre par un seul bot n'y change rien.
  const other = new Commander();
  const bots = [...team(7, 60), bot("garde", 60, "lame", 1)];
  const ordered = counts(other.assign(kinput({ zones: held, bots, boss: kraken, enemiesAlive: 0 })));
  assert.deepEqual(ordered, { "defend:1": 1, "boss:-1": 7 });
});

test("Kraken : l'ordre donné à un bot n'entraîne pas le reste de l'équipe", () => {
  const commander = new Commander();
  const zones = [zone({ owner: 0 }, 0), zone({ owner: 0 }, 60), zone({ owner: 1 }, 120)];
  const bots = [...team(7, 60), { ...bot("o", 60), orderedBoss: true }];
  commander.assign(kinput({ zones, bots, boss: kraken, enemiesAlive: 8 }));
  // Le Kraken est entamé par ce bot : les autres restent à leurs zones.
  const next = commander.assign(kinput({ zones, bots, boss: { ...kraken, hp: 0.9 }, enemiesAlive: 8 }));
  assert.equal([...next.values()].filter((a) => a.kind === "boss").length, 1, JSON.stringify(counts(next)));
});

test("Kraken : avant le premier coup il faut le groupe entier ; après un abandon, pas de nouvelle tentative tout de suite", () => {
  const commander = new Commander();
  commander.assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemiesAlive: 0 }));
  // Cinq bots seulement, Kraken intact : on n'y va pas à cinq.
  const five = counts(commander.assign(kinput({ zones: held, bots: team(5, 60), boss: kraken, enemiesAlive: 0 })));
  assert.equal(five["boss:-1"], undefined, JSON.stringify(five));
  // L'équipe est de nouveau au complet : elle attend avant de retenter.
  const soon = counts(commander.assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemiesAlive: 0 })));
  assert.equal(soon["boss:-1"], undefined, JSON.stringify(soon));
  let later = soon;
  for (let i = 0; i < 25; i++) later = counts(commander.assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemiesAlive: 0 })));
  assert.equal(later["boss:-1"], 8, JSON.stringify(later));
});

test("Kraken : en route, l'occasion peut baisser un peu sans faire rebrousser chemin", () => {
  const commander = new Commander();
  // Cinq morts sur huit (0,625) : on y va ; un adversaire revient (0,5) : on continue ; un autre (0,375) : on renonce.
  assert.equal(counts(commander.assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemiesAlive: 3 })))["boss:-1"], 8);
  assert.equal(counts(commander.assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemiesAlive: 4 })))["boss:-1"], 8);
  assert.equal(counts(commander.assign(kinput({ zones: held, bots: team(8, 60), boss: kraken, enemiesAlive: 5 })))["boss:-1"], undefined);
});

test("équipe décimée : ceux qui réapparaissent attendent à la zone de repli d'être assez nombreux, ceux qui se battent restent", () => {
  // A et B à soi, C adverse ; huit bots dans l'équipe, il en faut 4 en vie pour repartir.
  const zones = [zone({ owner: 0 }, 0), zone({ owner: 0 }, 60), zone({ owner: 1 }, 120)];
  const commander = new Commander();
  // Deux bots viennent de réapparaître près de A : ils attendent à B (zone de repli), sans partir vers C.
  const two = commander.assign(input({ zones, bots: [bot("a", 0), bot("b", 2)], teamBots: 8 }));
  assert.deepEqual([two.get("a")?.kind, two.get("a")?.waiting, two.get("a")?.rally], ["capture", true, { x: 60, z: 0 }]);
  // Un troisième arrive : toujours pas assez.
  const three = commander.assign(input({ zones, bots: [bot("a", 58), bot("b", 59), bot("c", 60)], teamBots: 8 }));
  assert.ok([...three.values()].every((a) => a.waiting), JSON.stringify(counts(three)));
  // Le quatrième : ils repartent ensemble.
  const four = commander.assign(input({ zones, bots: [bot("a", 58), bot("b", 59), bot("c", 60), bot("d", 61)], teamBots: 8 }));
  assert.ok([...four.values()].every((a) => !a.waiting), JSON.stringify([...four.values()].map((a) => a.waiting)));
  // Un survivant encore sur la zone C ne la quitte pas ; le bot réapparu attend.
  const mixed = new Commander().assign(input({ zones, bots: [bot("front", 118), bot("back", 0)], teamBots: 8 }));
  assert.equal(mixed.get("front")?.waiting, false);
  assert.equal(mixed.get("back")?.waiting, true);
  // Réglage à 0 : chacun repart seul, comme avant (le groupe se réduit aux présents).
  const off = new Commander().assign(input({ zones, bots: [bot("a", 58), bot("b", 59)], teamBots: 8, rules: { ...DEFAULT_CONTROL_RULES, botRegroupAlive: 0 } }));
  assert.ok([...off.values()].every((a) => !a.waiting));
});

test("équipe décimée : une zone libre et sans ennemi se prend sans attendre ; une petite équipe n'attend pas plus de bots qu'elle n'en a", () => {
  const zones = [zone({ owner: 0 }, 0), zone({}, 60), zone({ owner: 1 }, 120)];
  const free = new Commander().assign(input({ zones, bots: [bot("a", 0), bot("b", 2)], teamBots: 8, rules: { ...DEFAULT_CONTROL_RULES, botScoreCapture: 300 } }));
  assert.deepEqual([free.get("a")?.kind, free.get("a")?.zone, free.get("a")?.waiting], ["capture", 1, false]);
  // Équipe de trois bots : à trois, elle n'est pas décimée.
  const enemy = [zone({ owner: 0 }, 0), zone({ owner: 0 }, 60), zone({ owner: 1 }, 120)];
  const small = new Commander().assign(input({ zones: enemy, bots: [bot("a", 58), bot("b", 59), bot("c", 60)], teamBots: 3 }));
  assert.ok([...small.values()].every((a) => !a.waiting));
});

test("équipe décimée : le groupe ne repart qu'une fois le dernier arrivé au repli", () => {
  const zones = [zone({ owner: 0 }, 0), zone({ owner: 0 }, 60), zone({ owner: 1 }, 120)];
  const commander = new Commander();
  commander.assign(input({ zones, bots: [bot("a", 58), bot("b", 59), bot("c", 60)], teamBots: 8 }));
  // Le quatrième vient de réapparaître, loin derrière : les trois autres l'attendent.
  const far = commander.assign(input({ zones, bots: [bot("a", 58), bot("b", 59), bot("c", 60), bot("d", -10)], teamBots: 8 }));
  assert.ok([...far.values()].every((a) => a.waiting), JSON.stringify([...far.values()].map((a) => a.waiting)));
  const joined = commander.assign(input({ zones, bots: [bot("a", 58), bot("b", 59), bot("c", 60), bot("d", 55)], teamBots: 8 }));
  assert.ok([...joined.values()].every((a) => !a.waiting));
});

test("équipe décimée : une zone à soi attaquée se défend sans attendre, sauf face à plus nombreux ; le repli n'est jamais la zone attaquée", () => {
  const zones = [zone({ owner: 0 }, 0), zone({ owner: 0, capturer: 1, progress: 0.2 }, 60), zone({ owner: 1 }, 120)];
  const one = new Commander().assign(input({ zones, bots: [bot("a", 0), bot("b", 2)], teamBots: 8, enemies: [{ x: 61, z: 1 }] }));
  assert.deepEqual([one.get("a")?.kind, one.get("a")?.waiting], ["defend", false]);
  const many = new Commander().assign(input({ zones, bots: [bot("a", 0), bot("b", 2)], teamBots: 8, enemies: [{ x: 61, z: 1 }, { x: 62, z: 1 }, { x: 63, z: 1 }] }));
  assert.deepEqual([many.get("a")?.kind, many.get("a")?.waiting, many.get("a")?.rally], ["defend", true, { x: 0, z: 0 }]);
});

test("équipe décimée : un ordre « Prenez C » reste une prise ; un combat commencé contre le Kraken continue", () => {
  const zones = [zone({ owner: 0 }, 0), zone({ owner: 1 }, 60), zone({ owner: 1 }, 120)];
  const ordered = new Commander().assign(input({ zones, bots: [bot("a", 0), bot("o", 2, "lame", 2)], teamBots: 8 }));
  assert.deepEqual([ordered.get("o")?.kind, ordered.get("o")?.zone, ordered.get("o")?.waiting], ["capture", 2, false]);
  const commander = new Commander();
  // (Une zone adverse reste à prendre : sans la règle du Kraken, l'équipe décimée s'y replierait.)
  const two = [zone({ owner: 0 }, 0), zone({ owner: 0 }, 60), zone({ owner: 1 }, 120)];
  commander.assign(kinput({ zones: two, bots: team(8, 60), boss: kraken, enemiesAlive: 0, rules: { ...DEFAULT_CONTROL_RULES, botBossGroup: 5, botScoreBoss: 200 } }));
  const three = counts(commander.assign(kinput({ zones: two, bots: team(3, 60), teamBots: 8, boss: { ...kraken, hp: 0.6 }, enemiesAlive: 2, rules: { ...DEFAULT_CONTROL_RULES, botBossGroup: 5 } })));
  assert.equal(three["boss:-1"], 3, JSON.stringify(three));
});
