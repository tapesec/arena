// Parties de bots en accéléré avec le vrai code du serveur : temps pour atteindre le seuil de victoire et origine des points.
// Usage (depuis packages/server, pour ses dépendances) : NODE_ENV=production npx tsx ../../scripts/simulate-matches.ts <parties> <fichier de sortie>
// Résultats commentés : analyse-seuil-1000.md.
// Troisième argument, l'IA des bots : « regle » (défaut : la règle botCommander), « commandant » ou « tirage » pour les
// deux équipes, « duel » (une équipe avec le commandant contre une équipe avec l'ancien tirage au sort, à tour de rôle)
// pour mesurer une IA contre l'autre, « duel-scores » (les décisions par scores contre les anciennes listes de
// priorités, le commandant des deux côtés ; « duel-kraken » : le Kraken comme objectif du commandant d'un seul côté ; « duel-reglages » : les réglages donnés pour le commandant d'un seul côté ; « duel-scores:lame,barde » pour ne mesurer que ces classes). Arguments suivants : réglages à changer pour la mesure, « cle=valeur »
// (par exemple botGroupMin=4).
import { writeFileSync } from "node:fs";
import { CLASSES, CONTROL_RULES, campOfTeam, getAbility } from "../packages/shared/src/index";
import { ArenaRoom } from "../packages/server/src/ArenaRoom";
import { ControlSystem } from "../packages/server/src/control/ControlSystem";

const DT = 1 / 20;
const games = Number(process.argv[2] ?? 10);
const out = process.argv[3] ?? "results.json";
const mode = process.argv[4] ?? "regle";
// « duel-reglages » : les réglages donnés ne valent que pour le commandant de l'équipe mesurée (l'autre garde les
// réglages en place), pour mesurer un réglage du commandant contre un autre.
const measuredRules: Record<string, number> = {};
const COMMANDER_RULES = ["crowdFull", "botScoreCapture", "botScoreSteal", "botScoreDefend", "botScoreHold", "botScorePickups", "botDistanceCost", "botCommitBonus", "botPushBonus", "botHumanPull", "botGroupMin", "botGuards", "botRegroupRadius", "botRegroupAlive", "botScoreBoss", "botBossGroup"];
for (const arg of process.argv.slice(5)) {
  const [key, value] = arg.split("=");
  if (!(key in CONTROL_RULES) || !Number.isFinite(Number(value))) throw new Error(`Réglage inconnu : ${arg}`);
  // (Seuls les réglages lus par le commandant valent par équipe : les autres seraient ignorés sans rien dire.)
  if (mode === "duel-reglages" && !COMMANDER_RULES.includes(key)) throw new Error(`Réglage sans effet par équipe : ${key}`);
  if (mode === "duel-reglages") measuredRules[key] = Number(value);
  else (CONTROL_RULES as unknown as Record<string, number>)[key] = Number(value);
}

// Les dégâts du Jet des abysses sont figés dans la compétence au chargement : on les remet d'après les réglages mesurés.
const [boltHit, boltDot] = getAbility("krakenBolt")?.effects ?? [];
if (boltHit && "amount" in boltHit) (boltHit as { amount: number }).amount = CONTROL_RULES.bossBoltDamage;
if (boltDot && "amount" in boltDot) (boltDot as { amount: number }).amount = CONTROL_RULES.bossBoltDot;

type Sources = { zones: number; kills: number; pickups: number };
let current: { sources: [Sources, Sources]; heldSeconds: [number[], number[]]; kills: [number, number] } | null = null;

// Origine des points : revenu des zones, éliminations, ramassages.
const proto = ControlSystem.prototype as any;
const tick = proto.tick;
proto.tick = function (dt: number, players: unknown) {
  const before = [...this.resources];
  const pickupsBefore = this.pickups.size;
  const collected: (0 | 1)[] = [];
  const events = this.setup.events;
  const removed = events?.pickupRemoved;
  if (events && !events.__wrapped) {
    events.__wrapped = true;
    events.pickupRemoved = (p: unknown, by?: 0 | 1) => {
      if (by !== undefined) this.__collected?.push(by);
      removed?.(p, by);
    };
  }
  this.__collected = collected;
  tick.call(this, dt, players);
  if (!current) return;
  for (const camp of [0, 1] as const) {
    const pick = collected.filter((c) => c === camp).length * CONTROL_RULES.pickupValue;
    current.sources[camp].pickups += pick;
    current.sources[camp].zones += this.resources[camp] - before[camp] - pick;
  }
  this.zones.forEach((z: { owner: number }) => {
    if (z.owner !== -1) current!.heldSeconds[z.owner][this.zones.indexOf(z)] += dt;
  });
  void pickupsBefore;
};
const rewardKill = proto.rewardKill;
proto.rewardKill = function (camp: 0 | 1) {
  rewardKill.call(this, camp);
  if (current) {
    current.sources[camp].kills += CONTROL_RULES.killReward;
    current.kills[camp]++;
  }
};

function runGame(seed: number) {
  const room = new ArenaRoom() as any;
  let update: ((ms: number) => void) | null = null;
  room.setSimulationInterval = (fn: (ms: number) => void) => (update = fn);
  room.setPatchRate = () => {};
  room.lock = async () => {};
  room.broadcast = () => {};
  room.disconnect = async () => {};
  room.clock = { setTimeout: () => {}, setInterval: () => {}, clear: () => {} };
  room.roomId = `sim${seed}`;
  // Duel : l'équipe du commandant change à chaque partie (les camps, eux, sont tirés au sort par la salle).
  // (commanderTeam : l'équipe qui a l'IA mesurée, commandant ou décisions par scores.)
  const commanderTeam = mode.startsWith("duel") ? seed % 2 : -1;
  if (mode === "duel") room.botCommanderByTeam = [commanderTeam === 0, commanderTeam === 1];
  if (mode.startsWith("duel-scores")) {
    room.botScoresByTeam = [commanderTeam === 0, commanderTeam === 1];
    // « duel-scores:lame,barde » : seules ces classes sont mesurées (les autres décident par scores des deux côtés).
    if (mode.includes(":")) {
      const classes = mode.split(":")[1].split(",");
      const unknown = classes.filter((c) => !(c in CLASSES));
      if (unknown.length > 0) throw new Error(`Classe inconnue : ${unknown.join(", ")}`);
      room.botScoresClasses = classes;
    }
  }
  // « duel-kraken » : le commandant des deux côtés, le Kraken comme objectif d'un seul.
  if (mode === "duel-kraken") room.botBossByTeam = [commanderTeam === 0, commanderTeam === 1];
  if (mode === "duel-reglages") room.botRulesByTeam = [commanderTeam === 0 ? measuredRules : {}, commanderTeam === 1 ? measuredRules : {}];
  if (mode === "commandant") room.botCommanderByTeam = [true, true];
  if (mode === "tirage") room.botCommanderByTeam = [false, false];
  room.onCreate();
  current = { sources: [{ zones: 0, kills: 0, pickups: 0 }, { zones: 0, kills: 0, pickups: 0 }], heldSeconds: [[0, 0, 0], [0, 0, 0]], kills: [0, 0] };
  const reachedAt: (number | null)[] = [null, null];
  const at: Record<string, number> = {};
  const atReach: unknown[] = [null, null];
  let fightStart: number | null = null;
  const timeline: { t: number; r0: number; r1: number; zones: number[] }[] = [];
  let nextSample = 0;
  for (let step = 0; step < 40 * 60 * 20; step++) {
    update!(DT * 1000);
    const state = room.state;
    if (state.phase === "fighting" && fightStart === null) fightStart = room.elapsedMs / 1000;
    const control = room.control as ControlSystem | null;
    if (!control || fightStart === null) continue;
    const t = room.elapsedMs / 1000 - fightStart;
    for (const camp of [0, 1] as const)
      if (reachedAt[camp] === null && control.resources[camp] >= CONTROL_RULES.victoryThreshold) {
        reachedAt[camp] = t;
        atReach[camp] = { ...current!.sources[camp], other: Math.floor(control.resources[1 - camp]), kills: current!.kills[camp], otherKills: current!.kills[1 - camp], held: current!.heldSeconds[camp].map(Math.round), otherHeld: current!.heldSeconds[1 - camp].map(Math.round) } as never;
      }
    if (at.kraken === undefined && state.players.has("kraken")) at.kraken = t;
    // Achevé par un camp (sa faveur est donnée) : son retour au fond quand la zone se resserre ne compte pas.
    if (at.krakenSlain === undefined && room.blessing) {
      at.krakenSlain = t;
      at.krakenSlainBy = room.blessing.team;
    }
    // Plus bas niveau de vie du Kraken (part de sa vie).
    const kraken = room.combat.players.get("kraken");
    if (kraken?.alive) at.krakenLow = Math.min(at.krakenLow ?? 1, kraken.state.hp / kraken.state.maxHp);
    if (t >= nextSample) {
      nextSample += 15;
      timeline.push({ t: Math.round(t), r0: Math.floor(control.resources[0]), r1: Math.floor(control.resources[1]), zones: control.zones.map((z) => z.owner) });
    }
    // Après le relevé : le seuil peut être atteint à l'image même où la partie se termine (dernier adversaire tombé).
    if (state.phase === "ended") break;
  }
  const control = room.control as ControlSystem;
  const end = room.elapsedMs / 1000 - (fightStart ?? 0);
  const winnerTeam = room.state.winner;
  const result = {
    seed,
    campSwap: room.state.campSwap,
    winnerCamp: winnerTeam >= 0 ? campOfTeam(winnerTeam, room.state.campSwap) : -1,
    winnerTeam,
    commanderTeam,
    commanderCamp: commanderTeam >= 0 ? campOfTeam(commanderTeam, room.state.campSwap) : -1,
    reachedAt,
    atReach,
    end: Math.round(end),
    timeUp: end >= CONTROL_RULES.matchMinutes * 60 - 1,
    resources: control.resources.map(Math.floor),
    sources: current.sources.map((s) => ({ zones: Math.round(s.zones), kills: s.kills, pickups: s.pickups })),
    kills: current.kills,
    heldSeconds: current.heldSeconds.map((h) => h.map(Math.round)),
    ...at,
    timeline,
  };
  current = null;
  return result;
}

// La salle journalise chaque zone prise et chaque stratégie tirée : inutile ici.
const log = console.log;
console.log = () => {};
const results = [];
let wins = 0;
for (let i = 0; i < games; i++) {
  const t0 = Date.now();
  const r = runGame(i);
  results.push(r);
  writeFileSync(out, JSON.stringify(results, null, 1));
  if (r.commanderTeam >= 0 && r.winnerTeam === r.commanderTeam) wins++;
  log(`partie ${i + 1}/${games} : seuil ${r.reachedAt.map((x) => (x === null ? "-" : Math.round(x))).join(" / ")} s, fin ${r.end} s, sources ${JSON.stringify(r.sources)} (${Math.round((Date.now() - t0) / 1000)} s réels)`);
}
if (mode.startsWith("duel")) log(`IA mesurée : ${wins} victoires sur ${games} (${Math.round((100 * wins) / games)} %)`);
