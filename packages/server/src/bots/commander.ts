import type { ClassId, ControlRules, Position } from "@arena/shared";
import type { PlannerZone } from "./zonePlanner";

// Commandant d'une équipe de bots en contrôle de zones (décidé le 2026-12-08, remplace le tirage au sort de
// zonePlanner.ts quand la règle botCommander vaut 1). Chaque seconde, il note les objectifs possibles (prendre une zone,
// en défendre une, garder une zone calme, ramasser), puis répartit les bots : les objectifs les mieux notés sont servis
// d'abord, par les bots les plus proches ; les bots qui restent renforcent le meilleur objectif d'attaque à leur portée.
// Un groupe d'attaque ne part pas au compte-gouttes : un bot en route attend ses coéquipiers à la zone de repli tant
// que le groupe n'est pas assez nombreux (voir botRegroupRadius). Les notes se règlent dans l'éditeur (onglet Mode de
// jeu, « Commandant des bots »). Module sans état réseau ni combat : testé seul (commander.test.ts), branché par la
// salle (ArenaRoom.updateBotPlans).

export type TaskKind = "capture" | "defend" | "hold" | "collect";

export interface CommanderBot {
  id: string;
  classId: ClassId;
  position: Position;
  // Ordre de zone donné par un joueur : la zone à prendre ou à défendre (il passe avant tout).
  ordered?: number;
  // Occupé ailleurs par un autre ordre (Suivez-moi, Assistez-moi…) : il reçoit un objectif pour quand l'ordre cessera,
  // mais ne compte pas dans les effectifs (personne ne l'attend pour partir).
  detached?: boolean;
}

export type CommanderRules = Pick<
  ControlRules,
  | "crowdFull"
  | "botScoreCapture"
  | "botScoreSteal"
  | "botScoreDefend"
  | "botScoreHold"
  | "botScorePickups"
  | "botDistanceCost"
  | "botCommitBonus"
  | "botPushBonus"
  | "botHumanPull"
  | "botGroupMin"
  | "botGuards"
  | "botRegroupRadius"
>;

export interface CommanderInput {
  // Camp de l'équipe (0 : l'Aube, 1 : le Crépuscule), comme les propriétaires des zones.
  camp: number;
  rules: CommanderRules;
  zones: readonly PlannerZone[];
  // Bots vivants de l'équipe.
  bots: readonly CommanderBot[];
  // Ennemis vivants que l'équipe voit (brouillard de guerre), et nombre d'ennemis en vie sur la taille d'une équipe (ce
  // que le HUD montre à tous).
  enemies: readonly Position[];
  enemiesAlive: number;
  teamSize: number;
  // Soleils ou lunes que le camp peut ramasser.
  pickups: readonly Position[];
  // Chef humain de l'équipe, s'il y en a un en vie.
  leader: Position | null;
  // Repli par défaut (aucune zone tenue) : près de son départ.
  rally: Position;
}

export interface Assignment {
  kind: TaskKind;
  // Zone de l'objectif (-1 : ramassage).
  zone: number;
  // Regroupement : le bot attend ses coéquipiers au point de repli (rally) avant d'aller à l'objectif.
  waiting: boolean;
  rally: Position;
  // Sur ordre d'un joueur.
  ordered: boolean;
  // Bots du même objectif (son groupe).
  squad: ReadonlySet<string>;
}

interface Task {
  key: string;
  kind: TaskKind;
  zone: number;
  goal: Position;
  value: number;
  // Bots voulus ; force minimale avant d'y aller (1 : pas de regroupement) ; les bots en trop peuvent le renforcer.
  need: number;
  strength: number;
  absorb: boolean;
  bots: CommanderBot[];
}

// Un ennemi à moins de ceci (m) d'une stèle menace la zone.
const ENEMY_NEAR = 25;
// Ramassage : il faut au moins ceci de soleils ou lunes à prendre pour y consacrer un bot.
const PICKUPS_MIN = 2;
// Un bot garde son objectif précédent à note égale (m de trajet offerts) ; le ramassage va de préférence à une Lame.
const STICK_DISTANCE = 15;
const COLLECTOR_CLASS: ClassId = "lame";
const COLLECTOR_BONUS = 15;
// Plus petit rayon de regroupement utile (m).
const REGROUP_MIN = 10;

const dist = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.z - b.z);

export class Commander {
  // Objectif précédent de chaque bot, objectifs servis au dernier plan, bots partis à l'attaque (regroupement fait).
  private previous = new Map<string, string>();
  private lastKeys = new Set<string>();
  private advancing = new Set<string>();

  assign(input: CommanderInput): Map<string, Assignment> {
    const { rules, bots, zones, camp } = input;
    const result = new Map<string, Assignment>();
    if (!bots.length) return result;
    const tasks = this.tasks(input);
    const free = new Set(bots.filter((bot) => !bot.detached));
    const give = (task: Task, bot: CommanderBot) => {
      task.bots.push(bot);
      free.delete(bot);
    };
    // Coût du trajet d'un bot vers un objectif, en points.
    const travel = (bot: CommanderBot, task: Task) => {
      const stick = this.previous.get(bot.id) === task.key ? STICK_DISTANCE : 0;
      const fit = task.kind === "collect" && bot.classId === COLLECTOR_CLASS ? COLLECTOR_BONUS : 0;
      return (rules.botDistanceCost * Math.max(0, dist(bot.position, task.goal) - stick)) / 10 - fit;
    };

    // 1. Ordres des joueurs : la zone désignée, quoi qu'en pense le commandant.
    for (const bot of bots) {
      if (bot.ordered === undefined || !zones[bot.ordered]) continue;
      let task = tasks.find((t) => t.zone === bot.ordered && t.kind !== "collect" && t.kind !== "hold");
      // Une zone calme à défendre sur ordre : ceux qui ont reçu l'ordre y tiennent comme une zone attaquée (cercle de
      // prise compris) ; les autres bots n'y sont pas envoyés pour autant.
      if (!task) {
        const zone = zones[bot.ordered];
        task = { key: `defend:${bot.ordered}`, kind: "defend", zone: bot.ordered, goal: zone.stele, value: 0, need: 0, strength: 1, absorb: false, bots: [] };
        tasks.push(task);
      }
      give(task, bot);
    }
    // 2. Les objectifs les mieux notés d'abord, servis par les bots les plus proches.
    const ranked = [...tasks].sort((a, b) => b.value - a.value);
    for (const task of ranked) {
      while (task.bots.length < task.need && free.size > 0) {
        let best: CommanderBot | null = null;
        let bestCost = Infinity;
        for (const bot of free) {
          const cost = travel(bot, task);
          if (cost < bestCost) {
            bestCost = cost;
            best = bot;
          }
        }
        give(task, best!);
      }
    }
    // 3. Les bots qui restent renforcent le meilleur objectif d'attaque ou de défense à leur portée (à défaut, la
    // zone tenue la plus proche).
    const absorbing = ranked.filter((task) => task.absorb);
    const pool = absorbing.length ? absorbing : ranked.filter((task) => task.kind !== "collect");
    for (const bot of [...free]) {
      let best: Task | null = null;
      let bestScore = -Infinity;
      for (const task of pool) {
        const score = task.value - travel(bot, task);
        if (score > bestScore) {
          bestScore = score;
          best = task;
        }
      }
      if (best) give(best, bot);
    }
    // Les bots occupés par un autre ordre : le meilleur objectif à leur portée, hors effectifs.
    const detached = new Map<Task, CommanderBot[]>();
    for (const bot of bots) {
      if (!bot.detached) continue;
      let best: Task | null = null;
      let bestScore = -Infinity;
      for (const task of pool) {
        const score = task.value - travel(bot, task);
        if (score > bestScore) {
          bestScore = score;
          best = task;
        }
      }
      if (best) detached.set(best, [...(detached.get(best) ?? []), bot]);
    }

    // Repli : la zone tenue et calme la plus proche de l'objectif (à défaut, près du départ).
    const calm = zones.filter((zone) => zone.owner === camp && zone.capturer === -1 && !zone.contested).map((zone) => zone.stele);
    const rallyFor = (task: Task) => calm.reduce<Position | null>((best, stele) => (!best || dist(stele, task.goal) < dist(best, task.goal) ? stele : best), null) ?? input.rally;

    const alive = new Set(bots.map((bot) => bot.id));
    for (const id of this.advancing) if (!alive.has(id)) this.advancing.delete(id);
    this.lastKeys = new Set();
    for (const task of tasks) {
      const extras = detached.get(task) ?? [];
      if (!task.bots.length && !extras.length) continue;
      if (task.bots.length) this.lastKeys.add(task.key);
      const squad = new Set([...task.bots, ...extras].map((bot) => bot.id));
      const rally = rallyFor(task);
      for (const bot of extras) {
        this.previous.set(bot.id, task.key);
        result.set(bot.id, { kind: task.kind, zone: task.zone, waiting: false, rally, ordered: false, squad });
      }
      // Rayon du regroupement : pas en deçà de REGROUP_MIN (les bots qui attendent se placent à quelques mètres les
      // uns des autres : un rayon trop petit ne serait jamais atteint).
      const radius = Math.max(rules.botRegroupRadius, REGROUP_MIN);
      const gated = rules.botRegroupRadius > 0 && task.strength > 1;
      const core = gated ? task.bots.filter((bot) => dist(bot.position, task.goal) <= radius) : [];
      const wanted = Math.min(task.strength, task.bots.length);
      for (const bot of task.bots) {
        let waiting = false;
        const ordered = bot.ordered === task.zone;
        if (this.previous.get(bot.id) !== task.key) this.advancing.delete(bot.id);
        if (gated && !ordered && !core.includes(bot)) {
          // En route : assez de coéquipiers autour de lui et déjà sur place ? Une fois parti, il continue tant que le
          // groupe n'est pas tombé à la moitié de sa force.
          const around = task.bots.filter((other) => !core.includes(other) && dist(other.position, bot.position) <= radius).length;
          const force = core.length + around;
          const go = this.advancing.has(bot.id) ? force >= Math.ceil(wanted / 2) : force >= wanted;
          if (go) this.advancing.add(bot.id);
          else this.advancing.delete(bot.id);
          waiting = !go;
        }
        this.previous.set(bot.id, task.key);
        result.set(bot.id, { kind: task.kind, zone: task.zone, waiting, rally, ordered, squad });
      }
    }
    for (const id of this.previous.keys()) if (!alive.has(id)) this.previous.delete(id);
    return result;
  }

  // Objectifs possibles et leur note.
  private tasks(input: CommanderInput): Task[] {
    const { rules, zones, camp, bots, enemies } = input;
    const center = {
      x: bots.reduce((sum, bot) => sum + bot.position.x, 0) / bots.length,
      z: bots.reduce((sum, bot) => sum + bot.position.z, 0) / bots.length,
    };
    const dead = input.teamSize > 0 ? 1 - Math.min(1, input.enemiesAlive / input.teamSize) : 0;
    const tasks: Task[] = [];
    zones.forEach((zone, index) => {
      const near = enemies.filter((enemy) => dist(enemy, zone.stele) <= ENEMY_NEAR).length;
      const base = { zone: index, goal: zone.stele, bots: [] as CommanderBot[] };
      if (zone.owner === camp) {
        const threatened = zone.capturer === 1 - camp || zone.contested || near > 0;
        if (threatened) {
          tasks.push({ ...base, key: `defend:${index}`, kind: "defend", value: rules.botScoreDefend, need: Math.max(rules.botGroupMin, near + 1), strength: 1, absorb: true });
        } else tasks.push({ ...base, key: `hold:${index}`, kind: "hold", value: rules.botScoreHold, need: rules.botGuards, strength: 1, absorb: false });
        return;
      }
      const enemyOwned = zone.owner === 1 - camp;
      const fought = enemyOwned || near > 0;
      tasks.push({
        ...base,
        key: `capture:${index}`,
        kind: "capture",
        value: enemyOwned ? rules.botScoreSteal + rules.botPushBonus * dead : rules.botScoreCapture,
        need: fought ? Math.max(rules.botGroupMin, near + 2) : Math.max(1, rules.crowdFull),
        strength: fought ? Math.max(rules.botGroupMin, near + 1) : 1,
        absorb: true,
      });
    });
    // L'éloignement de l'équipe retire des points ; l'objectif déjà en cours et celui que vise le chef humain en gagnent.
    const pulled = input.leader
      ? tasks.filter((task) => task.kind !== "hold").reduce<Task | null>((best, task) => (!best || dist(input.leader!, task.goal) < dist(input.leader!, best.goal) ? task : best), null)
      : null;
    for (const task of tasks) {
      if (task.kind !== "hold") task.value -= (rules.botDistanceCost * dist(center, task.goal)) / 10;
      if (this.lastKeys.has(task.key)) task.value += rules.botCommitBonus;
      if (task === pulled) task.value += rules.botHumanPull;
    }
    if (input.pickups.length >= PICKUPS_MIN && rules.botScorePickups > 0) {
      // Un bot y est consacré, au départ du soleil ou de la lune le plus proche de l'équipe.
      const goal = input.pickups.reduce((best, pickup) => (dist(pickup, center) < dist(best, center) ? pickup : best));
      tasks.push({ key: "collect", kind: "collect", zone: -1, goal, value: rules.botScorePickups, need: 1, strength: 1, absorb: false, bots: [] });
    }
    return tasks;
  }
}
