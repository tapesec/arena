import type { ClassId, ControlRules, Position } from "@arena/shared";
import type { PlannerZone } from "./zonePlanner";

// Commandant d'une équipe de bots en contrôle de zones (décidé le 2026-12-08, remplace le tirage au sort de
// zonePlanner.ts quand la règle botCommander vaut 1). Chaque seconde, il note les objectifs possibles (prendre une zone,
// en défendre une, garder une zone calme, ramasser, attaquer le Kraken), puis répartit les bots : les objectifs les mieux notés sont servis
// d'abord, par les bots les plus proches ; les bots qui restent renforcent le meilleur objectif d'attaque à leur portée.
// Un groupe d'attaque ne part pas au compte-gouttes : un bot en route attend ses coéquipiers à la zone de repli tant
// que le groupe n'est pas assez nombreux (voir botRegroupRadius). Les notes se règlent dans l'éditeur (onglet Mode de
// jeu, « Commandant des bots »). Module sans état réseau ni combat : testé seul (commander.test.ts), branché par la
// salle (ArenaRoom.updateBotPlans).

export type TaskKind = "capture" | "defend" | "hold" | "collect" | "boss";

export interface CommanderBot {
  id: string;
  classId: ClassId;
  position: Position;
  // Ordre de zone donné par un joueur : la zone à prendre ou à défendre (il passe avant tout).
  ordered?: number;
  // Ordre « Attaquez le Kraken » donné par un joueur.
  orderedBoss?: boolean;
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
  | "botRegroupAlive"
  | "botScoreBoss"
  | "botBossGroup"
>;

export interface CommanderInput {
  // Camp de l'équipe (0 : l'Aube, 1 : le Crépuscule), comme les propriétaires des zones.
  camp: number;
  rules: CommanderRules;
  zones: readonly PlannerZone[];
  // Bots vivants de l'équipe, et nombre de bots de l'équipe, morts compris (par défaut : les vivants).
  bots: readonly CommanderBot[];
  teamBots?: number;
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
  // Le Kraken, s'il est là et en vie : sa place et sa part de vie restante.
  boss?: { position: Position; hp: number } | null;
  // Faux : le Kraken n'est pas un objectif du commandant (mesure d'une IA contre l'autre) ; l'ordre d'un joueur reste suivi.
  bossObjective?: boolean;
}

export interface Assignment {
  kind: TaskKind;
  // Zone de l'objectif (-1 : ramassage, Kraken).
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
  // Équipe décimée : la force voulue ne se réduit pas au nombre de bots présents (on attend les réapparitions).
  strict?: boolean;
  // Ennemis en vue près de l'objectif (défense).
  near?: number;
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
// Kraken (décidé le 2026-12-09). Il se combat en groupe (mesuré avec le Jet des abysses revu le même jour : cinq bots
// seuls, dont un Prêtre et un Gardien, le tuent en 48 s sans perte, huit en 21 s ; quatre sans Prêtre y meurent) : on
// n'y va que quand l'adversaire laisse le champ libre. Sa note monte
// avec l'occasion (points quand tous les adversaires sont morts ; un adversaire en vue loin de lui, occupé ailleurs,
// compte pour un demi-mort) et à mesure qu'il est entamé (points à vie nulle) ; elle baisse pour chaque ennemi en vue
// près de lui (on ne le combat pas avec l'adversaire dans le dos). Engagé, le groupe continue tant qu'il ne lui manque
// pas plus de BOSS_LOSSES bots, et jusqu'au bout si le Kraken est sous BOSS_FINISH de sa vie.
// Pour s'y engager, il faut : aucune zone à soi attaquée, au moins BOSS_ZONES_MIN zones tenues, une occasion d'au moins
// BOSS_MIN_OPPORTUNITY, au plus BOSS_NEAR_MAX ennemi en vue près de lui, et l'équipe à moins de BOSS_TRAVEL_MAX m de lui
// (plus loin, les adversaires morts sont revenus avant la fin du combat). Pendant le regroupement et le trajet, les
// mêmes conditions valent, avec une occasion d'au moins BOSS_KEEP_OPPORTUNITY : l'occasion passée ou une zone attaquée,
// l'équipe retourne aux zones, et ne retente pas avant BOSS_RETRY plans (un par seconde : pas de va-et-vient). Une fois
// le combat commencé (Kraken entamé), l'objectif tient (BOSS_COMMIT points de plus) tant qu'il n'y a pas plus de
// BOSS_NEAR_ABORT ennemis en vue près de lui ; une zone attaquée reprend ses défenseurs, et le groupe abandonne s'il
// reste alors trop peu de bots.
const BOSS_OPPORTUNITY = 200;
const BOSS_MIN_OPPORTUNITY = 0.6;
const BOSS_NEAR_MAX = 1;
const BOSS_NEAR_ABORT = 3;
const BOSS_ZONES_MIN = 2;
const BOSS_TRAVEL_MAX = 90;
const BOSS_COMMIT = 100;
const BOSS_FIGHTING = 0.98;
const BOSS_KEEP_OPPORTUNITY = 0.45;
const BOSS_RETRY = 20;
const BOSS_FAR = 60;
const BOSS_PROGRESS = 60;
const BOSS_ENEMY_COST = 40;
const BOSS_LOSSES = 2;
const BOSS_FINISH = 0.3;

const dist = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.z - b.z);

export class Commander {
  // Objectif précédent de chaque bot, objectifs servis au dernier plan, bots partis à l'attaque (regroupement fait).
  private previous = new Map<string, string>();
  private lastKeys = new Set<string>();
  private advancing = new Set<string>();
  // Kraken : plans à attendre avant de retenter après un abandon.
  private bossRest = 0;
  // Équipe décimée qui se regroupe : elle le reste, même revenue au nombre voulu, tant que le groupe n'est pas réuni.
  private regrouping = false;

  assign(input: CommanderInput): Map<string, Assignment> {
    const { rules, bots, zones, camp } = input;
    const result = new Map<string, Assignment>();
    if (!bots.length) return result;
    let tasks = this.tasks(input);
    // Équipe décimée (règle botRegroupAlive) : trop peu de bots en vie pour se partager. Tous prennent le meilleur
    // objectif, et s'il faut s'y battre, ceux qui n'y sont pas déjà attendent à la zone de repli d'être assez nombreux
    // (voir le regroupement plus bas) : les bots qui réapparaissent ne repartent pas se faire tuer un par un.
    const fielded = bots.filter((bot) => !bot.detached).length;
    // Le chef humain en vie compte pour un. (Les bots occupés par un autre ordre, comme Suivez-moi, ne sont attendus
    // par personne.)
    const present = fielded + (input.leader ? 1 : 0);
    const regroup = Math.min(rules.botRegroupAlive, (input.teamBots ?? bots.length) - (bots.length - fielded) + (input.leader ? 1 : 0));
    // Un combat commencé contre le Kraken va à son terme selon ses propres règles (BOSS_LOSSES, BOSS_FINISH).
    const fightingBoss = this.lastKeys.has("boss") && (input.boss?.hp ?? 1) < BOSS_FIGHTING && tasks.some((task) => task.key === "boss");
    // Décimée, ou encore en train de se regrouper : le groupe ne repart qu'une fois réuni (voir regrouping).
    const decimated = rules.botRegroupRadius > 0 && fielded > 0 && regroup > 0 && !fightingBoss && (present < regroup || this.regrouping);
    const allTasks = tasks;
    let reduced = false;
    if (decimated) {
      const best = tasks.filter((task) => task.kind !== "hold" && task.kind !== "collect" && task.key !== "boss").reduce<Task | null>((a, b) => (!a || b.value > a.value ? b : a), null);
      if (best) {
        // Une zone à soi attaquée : on n'attend que si les ennemis en vue y sont plus nombreux que nous (sinon elle
        // serait perdue le temps d'attendre).
        const outnumbered = best.kind === "defend" && (best.near ?? 0) > present;
        if (best.kind === "defend" ? outnumbered : best.strength > 1) best.strength = regroup;
        best.need = fielded;
        best.absorb = true;
        best.strict = true;
        tasks = [best];
        reduced = true;
      }
    }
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
      // (Cherchée parmi tous les objectifs, même ceux qu'une équipe décimée a écartés.)
      let task = allTasks.find((t) => t.zone === bot.ordered && t.kind !== "collect" && t.kind !== "hold");
      if (task && !tasks.includes(task)) tasks.push(task);
      // Une zone calme à défendre sur ordre : ceux qui ont reçu l'ordre y tiennent comme une zone attaquée (cercle de
      // prise compris) ; les autres bots n'y sont pas envoyés pour autant.
      if (!task) {
        const zone = zones[bot.ordered];
        task = { key: `defend:${bot.ordered}`, kind: "defend", zone: bot.ordered, goal: zone.stele, value: 0, need: 0, strength: 1, absorb: false, bots: [] };
        tasks.push(task);
      }
      give(task, bot);
    }
    // « Attaquez le Kraken » : même sans l'objectif (zone attaquée, réglage à 0), ceux qui ont reçu l'ordre y vont.
    const bossOrdered = bots.filter((bot) => bot.orderedBoss);
    if (bossOrdered.length && input.boss) {
      let task = tasks.find((t) => t.kind === "boss");
      if (!task) {
        // Clé à part : cet ordre n'engage pas le reste de l'équipe (voir engaged dans tasks()).
        task = { key: "boss:order", kind: "boss", zone: -1, goal: input.boss.position, value: 0, need: 0, strength: 1, absorb: false, bots: [] };
        tasks.push(task);
      }
      for (const bot of bossOrdered) give(task, bot);
    }
    // 2. Les objectifs les mieux notés d'abord, servis par les bots les plus proches.
    const ranked = [...tasks].sort((a, b) => b.value - a.value);
    // Une zone à soi attaquée (pas une zone calme défendue sur ordre) prend ses défenseurs avant le Kraken, quelle que
    // soit sa note : ces défenses remontent juste devant lui.
    const bossRank = ranked.findIndex((task) => task.key === "boss");
    if (bossRank >= 0) {
      const late = ranked.filter((task, index) => index > bossRank && task.kind === "defend" && task.need > 0);
      for (const task of late) ranked.splice(ranked.indexOf(task), 1);
      ranked.splice(bossRank, 0, ...late);
    }
    const skipped = new Set<Task>();
    for (const task of ranked) {
      // Le Kraken, c'est tout le groupe ou personne : s'il ne reste pas assez de bots, l'objectif saute.
      if (task.key === "boss") {
        // Tant que le combat n'a pas commencé, il faut le groupe entier ; ensuite, il peut lui manquer BOSS_LOSSES bots.
        const hp = input.boss?.hp ?? 1;
        const fighting = this.lastKeys.has(task.key) && hp < BOSS_FIGHTING;
        const wanted = !fighting ? task.need : hp < BOSS_FINISH ? 1 : task.need - BOSS_LOSSES;
        if (task.bots.length + free.size < wanted) {
          skipped.add(task);
          continue;
        }
      }
      // Le Kraken prend tous les bots encore libres (il se combat à presque toute l'équipe).
      const take = task.key === "boss" ? Infinity : task.need;
      while (task.bots.length < take && free.size > 0) {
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
    const absorbing = ranked.filter((task) => task.absorb && !skipped.has(task));
    const pool = absorbing.length ? absorbing : ranked.filter((task) => task.kind !== "collect" && !skipped.has(task));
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
    // Ni la zone de l'objectif, ni une zone avec des ennemis en vue.
    const calm = zones
      .map((zone, index) => ({ zone, index }))
      .filter(({ zone }) => zone.owner === camp && zone.capturer === -1 && !zone.contested && !input.enemies.some((enemy) => dist(enemy, zone.stele) <= ENEMY_NEAR));
    const rallyFor = (task: Task) =>
      calm.filter(({ index }) => index !== task.zone).reduce<Position | null>((best, { zone }) => (!best || dist(zone.stele, task.goal) < dist(best, task.goal) ? zone.stele : best), null) ?? input.rally;

    // Kraken abandonné (retenu au plan précédent, plus servi) : pas de nouvelle tentative avant BOSS_RETRY plans.
    const bossTask = tasks.find((task) => task.key === "boss");
    if (this.lastKeys.has("boss") && !bossTask?.bots.length) this.bossRest = BOSS_RETRY;
    else if (this.bossRest > 0) this.bossRest--;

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
      const wanted = task.strict ? task.strength : Math.min(task.strength, task.bots.length);
      for (const bot of task.bots) {
        let waiting = false;
        const ordered = task.kind === "boss" ? !!bot.orderedBoss : bot.ordered === task.zone;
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
    // Regroupement en cours : tant qu'un bot attend encore les autres au repli.
    this.regrouping = reduced && [...result.values()].some((assignment) => assignment.waiting);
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
          tasks.push({ ...base, key: `defend:${index}`, kind: "defend", value: rules.botScoreDefend, need: Math.max(rules.botGroupMin, near + 1), strength: 1, absorb: true, near });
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
    // Le Kraken : voir les conditions plus haut (BOSS_…). Il vaut d'autant plus que l'adversaire est décimé et que le
    // Kraken est entamé, d'autant moins que des ennemis sont en vue près de lui.
    const boss = input.boss;
    if (boss && input.bossObjective !== false && rules.botScoreBoss > 0) {
      const near = enemies.filter((enemy) => dist(enemy, boss.position) <= ENEMY_NEAR).length;
      const far = enemies.filter((enemy) => dist(enemy, boss.position) >= BOSS_FAR).length;
      const opportunity = input.teamSize > 0 ? Math.min(1, dead + (0.5 * far) / input.teamSize) : 0;
      const group = Math.max(1, rules.botBossGroup);
      const going = this.lastKeys.has("boss");
      const engaged = going && boss.hp < BOSS_FIGHTING;
      const start =
        (going || this.bossRest === 0) &&
        !tasks.some((task) => task.kind === "defend") &&
        zones.filter((zone) => zone.owner === camp).length >= BOSS_ZONES_MIN &&
        opportunity >= (going ? BOSS_KEEP_OPPORTUNITY : BOSS_MIN_OPPORTUNITY) &&
        near <= BOSS_NEAR_MAX &&
        (going || dist(center, boss.position) <= BOSS_TRAVEL_MAX);
      if (engaged ? near <= BOSS_NEAR_ABORT || boss.hp < BOSS_FINISH : start)
        tasks.push({
          key: "boss",
          kind: "boss",
          zone: -1,
          goal: boss.position,
          value: rules.botScoreBoss + BOSS_OPPORTUNITY * opportunity + BOSS_PROGRESS * (1 - boss.hp) - BOSS_ENEMY_COST * near + (engaged ? BOSS_COMMIT : 0),
          need: group,
          strength: group,
          absorb: true,
          bots: [],
          });
    }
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
