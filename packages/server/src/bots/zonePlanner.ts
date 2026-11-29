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
  // Ennemis visibles près de la stèle.
  enemiesNear: number;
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

// Intérêt de viser une zone pour ce camp, depuis ce point (plus haut : plus urgent). Selon la situation : d'abord une
// zone qu'on est en train de perdre, puis une zone neutre que l'adversaire prend, puis une zone neutre, puis une zone
// adverse (moins si elle est défendue) ; une zone à soi, tranquille, n'a pas d'intérêt. Plus loin, moins d'intérêt.
export function zoneScore(zone: PlannerZone, camp: number, from: Position): number {
  const enemy = 1 - camp;
  let score: number;
  if (zone.owner === camp) score = zone.capturer === enemy || zone.contested ? 100 : -Infinity;
  else if (zone.owner === -1) score = zone.capturer === enemy && zone.progress > 0 ? 85 : zone.capturer === camp ? 75 : 60;
  else score = 45 - 8 * zone.enemiesNear;
  return score - Math.hypot(zone.stele.x - from.x, zone.stele.z - from.z) / 4;
}

// Zone visée par le groupe principal : la plus intéressante ; si toutes sont à soi et tranquilles, celle du centre.
export function pickObjective(zones: readonly PlannerZone[], camp: number, from: Position): number {
  let best = -1;
  let bestScore = -Infinity;
  zones.forEach((zone, index) => {
    const score = zoneScore(zone, camp, from);
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  });
  return best >= 0 ? best : Math.floor(zones.length / 2);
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
