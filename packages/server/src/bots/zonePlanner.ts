import type { ClassId, ControlRules, Position } from "@arena/shared";

// Stratégie des bots en contrôle de zones (voir gdd.md, « Bots ») : tirée au sort pour chaque équipe au début du combat
// puis à chaque zone prise ; la zone visée dépend de la situation. Module sans état réseau ni combat : testé seul
// (zonePlanner.test.ts), branché par la salle (ArenaRoom.updateBotPlans).

export type BotStrategy = "groups" | "bloc" | "roles";
// main : le groupe principal (zone visée) ; hold : tient la zone proche de son départ ; free : ramasse et harcèle.
export type BotRole = "main" | "hold" | "free";

// Zone vue par le planificateur : camps 0 (l'Aube) et 1 (le Crépuscule), -1 : personne.
export interface PlannerZone {
  owner: number;
  capturer: number;
  progress: number;
  contested: boolean;
  stele: Position;
}

export interface PlannerBot {
  id: string;
  classId: ClassId;
  position: Position;
}

// Tirage d'une stratégie selon les poids des règles (tous nuls : deux groupes).
export function drawStrategy(rules: Pick<ControlRules, "botWeightGroups" | "botWeightBloc" | "botWeightRoles">, random: () => number = Math.random): BotStrategy {
  const weights: [BotStrategy, number][] = [
    ["groups", Math.max(0, rules.botWeightGroups)],
    ["bloc", Math.max(0, rules.botWeightBloc)],
    ["roles", Math.max(0, rules.botWeightRoles)],
  ];
  const total = weights.reduce((sum, [, w]) => sum + w, 0);
  if (total <= 0) return "groups";
  let roll = random() * total;
  for (const [strategy, weight] of weights) {
    roll -= weight;
    if (roll < 0) return strategy;
  }
  return weights[weights.length - 1][0];
}

// Parcours de l'équipe, tiré au sort avec la stratégie : sa zone proche, puis la zone proche de l'adversaire, puis le
// centre (« flank »), ou sa zone proche, puis le centre, puis la zone de l'adversaire (« center »).
export type BotRoute = "flank" | "center";

export function drawRoute(random: () => number = Math.random): BotRoute {
  return random() < 0.5 ? "flank" : "center";
}

// Zone visée par le groupe principal : une zone à soi qu'on est en train de perdre (prise adverse entamée, ou disputée)
// d'abord ; sinon la première zone du parcours que son camp ne tient pas ; tout est à soi : le centre. Zones dans
// l'ordre de l'axe des départs : la première est proche du départ de l'Aube (camp 0), la dernière de celui du
// Crépuscule.
export function pickObjective(zones: readonly PlannerZone[], camp: number, route: BotRoute): number {
  const last = zones.length - 1;
  const middle = Math.floor(zones.length / 2);
  const threatened = zones.findIndex((zone) => zone.owner === camp && (zone.capturer === 1 - camp || zone.contested));
  if (threatened >= 0) return threatened;
  const home = camp === 0 ? 0 : last;
  const far = camp === 0 ? last : 0;
  const order = route === "flank" ? [home, far, middle] : [home, middle, far];
  return order.find((index) => zones[index] && zones[index].owner !== camp) ?? middle;
}

// Classes du groupe principal dans la stratégie « rôles par classe » (tanks et soigneurs).
const MAIN_CLASSES: ClassId[] = ["gardien", "pretre", "barde"];
// Taille minimale du groupe principal.
const MIN_MAIN = 3;

// Rôle de chaque bot selon la stratégie. homeStele : stèle de la zone proche de son départ (les gardiens de zone sont
// ceux qui en sont le plus près).
export function assignRoles(strategy: BotStrategy, bots: readonly PlannerBot[], homeStele: Position): Map<string, BotRole> {
  const roles = new Map<string, BotRole>();
  const byHome = [...bots].sort(
    (a, b) => Math.hypot(a.position.x - homeStele.x, a.position.z - homeStele.z) - Math.hypot(b.position.x - homeStele.x, b.position.z - homeStele.z),
  );
  if (strategy === "bloc" || bots.length <= MIN_MAIN) {
    for (const bot of bots) roles.set(bot.id, "main");
    return roles;
  }
  if (strategy === "groups") {
    // 3 sur 8 tiennent la zone proche (au prorata pour une équipe plus petite), les plus proches de sa stèle.
    const holders = Math.min(bots.length - MIN_MAIN, Math.round((bots.length * 3) / 8));
    byHome.forEach((bot, i) => roles.set(bot.id, i < holders ? "hold" : "main"));
    return roles;
  }
  // Rôles par classe : tanks et soigneurs avec le groupe principal, une Lame libre, le reste tient la zone proche.
  const free = bots.find((bot) => bot.classId === "lame");
  for (const bot of bots) roles.set(bot.id, bot === free ? "free" : MAIN_CLASSES.includes(bot.classId) ? "main" : "hold");
  // Groupe principal trop petit : les gardiens de zone les plus loin de leur stèle le rejoignent.
  let main = [...roles.values()].filter((role) => role === "main").length;
  for (const bot of [...byHome].reverse()) {
    if (main >= MIN_MAIN) break;
    if (roles.get(bot.id) !== "hold") continue;
    roles.set(bot.id, "main");
    main++;
  }
  return roles;
}
