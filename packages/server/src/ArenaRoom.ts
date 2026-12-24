import { CloseCode, Room, ServerError, type AuthContext, type Client, type RoomException, type RoomMethodName } from "colyseus";
import { reportError } from "./errorReporting";
import { StateView } from "@colyseus/schema";
import {
  bossFacing,
  CLASS_LIST,
  FULL_LOBBY_COUNTDOWN,
  SOLO_LOBBY_DURATION,
  LOADING_DURATION,
  BOSS_INTRO_SECONDS,
  BOSS_ID,
  BOSS_TEAM,
  BOSSES,
  type ClassDef,
  FINAL_PAUSE,
  TEAM_FULL_ERROR,
  LOBBY_DURATION,
  MATCH_SIZE,
  PREPARATION_DURATION,
  startZoneOf,
  startFacingOf,
  TICK_RATE,
  cleanName,
  confineToZone,
  getClass,
  spawnPosition,
  type ClassId,
  type MatchSummary,
  pickHero,
  type MatchPhase,
  type MoveInput,
  NO_INPUT,
  isOrderId,
  isZoneOrder,
  ZONE_ORDERS,
  ARENA_BOSS,
  ARENA_MAP,
  ARENA_SIZE,
  CONTROL_RULES,
  CONTROL_ZONE_COUNT,
  PLAYER_RADIUS,
  START_ZONES,
  campOfTeam,
  controlFrame,
  isInsideObstacle,
  normalizeControl,
  type BossIntroEvent,
  type BossSlainEvent,
  type KillEvent,
  type Position,
  type ControlRules,
} from "@arena/shared";
import { BotBrain, type BotPlan } from "./bots/BotBrain";
import { BossBrain } from "./bots/BossBrain";
import { afterFinalWave, FINAL_SPAWN_MARGIN, finalSpawnZone, finalWave, lastWave as planLastWave } from "./control/finalSpawn";
import { addEffect } from "./combat/effectStore";
import { createBotBrain } from "./bots/classBots";
import { dispatchOrder, followHumansAtStart } from "./bots/orders";
import { botToReplace, initialBotClasses, pickBotClass } from "./bots/composition";
import { Pathfinder } from "./bots/Pathfinder";
import { CombatSystem } from "./CombatSystem";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { ArenaState, ControlZoneState, LoadingState, PickupState, PlayerState } from "./state";
import { ControlSystem } from "./control/ControlSystem";
import { Commander } from "./bots/commander";
import { assignRoles, drawRoute, drawStrategy, pickObjective, type BotRole, type BotRoute, type BotStrategy, type PlannerZone } from "./bots/zonePlanner";
import { claimName, nameKey, randomName } from "./names";
import { computeTeamVisibility } from "./visibility";
import { envNumber } from "./settings";
import { ACTIVE_PLAYER_ACTIONS, ActionCounter, type RenderPerf, browserFamily, visitorOf, sanitizeBench, sanitizePerf, telemetry, trackRoom, untrackRoom } from "./telemetry";

const IS_DEV = process.env.NODE_ENV !== "production";

// Contrôle de zones : marge (m) des soleils et lunes posés au bord de la carte, et autour des zones de départ.
const CONTROL_EDGE_MARGIN = 4;
const PICKUP_START_MARGIN = 6;
// Bots : plans refaits toutes les BOT_PLAN_INTERVAL secondes.
const BOT_PLAN_INTERVAL = 1;
// Bots : distance (m) à leur stèle au-delà de laquelle ils ne poursuivent pas un ennemi.
// Browser family only (without the audience-measurement visitor), for events that do not need it.
function browserOnly(known: { browser: string; mobile: boolean } | undefined): { browser: string; mobile: boolean } {
  const { browser, mobile } = known ?? browserFamily(undefined);
  return { browser, mobile };
}

const BOT_LEASH = 28;
// Objectif « le Kraken » dans les plans des bots (à la place d'un numéro de zone ; -1 : ramassage, finale).
const BOSS_TARGET = -2;
// Réapparition en finale au pied d'une zone : rayon (part du rayon de prise) où placer les morts autour de la stèle.
const FINAL_SPAWN_SPREAD = 0.7;
// Protection de retour (décidée le 2026-12-10) : un joueur revenu au pied d'une zone en finale (parfois tenue par
// l'adversaire regroupé là) n'est ni touché ni frappant pendant ce temps (secondes), le temps de se regrouper.
const FINAL_SPAWN_SHIELD = 5;
// Cible désignée d'un groupe de bots (voir focusOf) : portée autour du groupe (m), valeur de chaque classe, avance qu'une
// autre cible doit avoir pour remplacer la cible en cours.
const FOCUS_RANGE = 30;
const FOCUS_CLASS_VALUE: Partial<Record<ClassId, number>> = { pretre: 40, arcaniste: 35, barde: 30, lame: 15, gardien: 0 };
const FOCUS_KEEP_MARGIN = 20;
// Rayon (m) du corps du Kraken autour de sa place : la zone qui se resserre le touche à cette distance.
const BOSS_BODY_RADIUS = 4;
// Radius of the safe zone when the shrink starts: the corner of the map.
const SHRINK_FROM = (ARENA_SIZE / 2) * Math.SQRT2;

// Does the shrinking play zone (radius) reach the Kraken's body placed at (x, z)?
function shrinkReachesBoss(x: number, z: number, radius: number): boolean {
  return Math.hypot(x, z) + BOSS_BODY_RADIUS >= radius;
}
// Délai (ms) avant que son corps disparaisse, après sa mort ou son retour au fond.
const BOSS_CORPSE_MS = 6000;

// Nombre de joueurs d'une partie (humains et bots), réductible pour tester (MATCH_SIZE=4).
const MATCH_PLAYERS = envNumber("MATCH_SIZE", MATCH_SIZE);
const TEAM_SIZE = Math.max(1, Math.floor(MATCH_PLAYERS / 2));

// Durées des phases, réductibles pour tester (en secondes).
const LOBBY_SECONDS = envNumber("LOBBY_DURATION", LOBBY_DURATION);
const FULL_LOBBY_SECONDS = envNumber("FULL_LOBBY_COUNTDOWN", FULL_LOBBY_COUNTDOWN);
const SOLO_LOBBY_SECONDS = envNumber("SOLO_LOBBY_DURATION", SOLO_LOBBY_DURATION);
const PREPARATION_SECONDS = envNumber("PREPARATION_DURATION", PREPARATION_DURATION);
const LOADING_SECONDS = envNumber("LOADING_DURATION", LOADING_DURATION);
// L'écran de chargement reste affiché au moins ce temps, même si tout le monde a déjà fini en salle d'attente.
const LOADING_MIN_SECONDS = 2;

// Une partie terminée ferme la salle après ce délai si les joueurs ne sont pas partis d'eux-mêmes.
const ENDED_ROOM_LIFETIME_MS = 2 * 60 * 1000;

// Une salle = une partie. Elle s'ouvre avec deux équipes de bots ; chaque joueur qui arrive prend la place d'un bot de
// l'équipe qui a le moins de joueurs (ou de celui qui l'a invité), et choisit sa classe. La salle se verrouille au lancement : les suivants
// ouvrent une nouvelle partie. C'est la file d'attente.
export class ArenaRoom extends Room<{ state: ArenaState }> {
  maxClients = TEAM_SIZE * 2;
  state = new ArenaState();

  private combat = new CombatSystem({
    broadcast: (type, message, involved) => this.broadcastToWitnesses(type, message, involved),
    sendTo: (playerId, type, message) => this.clients.getById(playerId)?.send(type, message),
    announce: (type, message) => {
      if (type === "kill") this.rewardKill(message as KillEvent);
      this.broadcast(type, message);
    },
  });

  // Contrôle de zones : créé au début du combat.
  private control: ControlSystem | null = null;
  // Camps qui réapparaissent encore (0 : l'Aube, 1 : le Crépuscule), retour de chaque mort (secondes de combat), place
  // suivante dans la zone de départ de chaque équipe, début du resserrement (secondes de combat, null avant la finale),
  // dégâts du resserrement pas encore appliqués (fractions de point).
  private respawnOpen = [true, true];
  private respawnAt = new Map<string, number>();
  // Finale : prochaine vague de réapparition de chaque camp (voir control/finalSpawn.ts, nextFinalWave).
  private finalWave: (number | null)[] = [null, null];
  // Last wave of a camp wiped when the other camp reached the threshold (see control/finalSpawn.ts, lastWave): its
  // time (seconds of fight), null once gone or never granted.
  private lastWave: (number | null)[] = [null, null];
  private spawnSlot = [0, 0];
  private shrinkStartedAt: number | null = null;
  // Finale annoncée en dernier (camps qui réapparaissent encore, -1 : pas de finale) : une nouvelle annonce met le combat
  // en pause (voir FINAL_PAUSE).
  private announcedFinal = -1;
  // Le Kraken est-il déjà venu : il n'apparaît qu'une fois par partie (sinon il reviendrait après sa mort).
  private bossSpawned = false;
  // Le Kraken en jeu (null avant son apparition, après sa mort ou son retour au fond).
  private boss: BossBrain | null = null;
  // Faveur du camp qui l'a achevé, jusqu'à quand.
  private blessing: { team: number; until: number } | null = null;
  // Joueurs dont le banc de mesure a été reçu (un seul par joueur et par partie).
  private benched = new Set<string>();
  private zoneDamageOwed = new Map<string, { amount: number; timer: number }>();
  // Stratégie des bots de chaque équipe (null : à tirer au prochain plan) et attente avant le prochain plan.
  private botDraws: ({ strategy: BotStrategy; route: BotRoute; roles: Map<string, BotRole> } | null)[] = [null, null];
  private botPlanTimer = 0;
  // Commandant de chaque équipe de bots (règle botCommander, voir bots/commander.ts), et cible désignée de chaque
  // groupe (clé : équipe et zone visée).
  private commanders = [new Commander(), new Commander()];
  private focusTargets = new Map<string, string>();
  // Simulation (scripts/simulate-matches.ts) : commandant imposé ou retiré à chaque équipe, pour mesurer l'un contre
  // l'autre dans la même partie ; null : la règle botCommander.
  botCommanderByTeam: [boolean, boolean] | null = null;
  // Idem pour le Kraken comme objectif du commandant (règle botScoreBoss).
  botBossByTeam: [boolean, boolean] | null = null;
  // Réglages du commandant propres à une équipe (mesure d'un réglage contre un autre dans la même partie).
  botRulesByTeam: [Partial<ControlRules>, Partial<ControlRules>] | null = null;
  // Idem pour les décisions par scores (règle botScores).
  botScoresByTeam: [boolean, boolean] | null = null;
  botScoresClasses: string[] | null = null;

  // Joueurs visibles par chaque équipe, recalculés à chaque tick.
  private teamVisibility = new Map<number, Set<string>>();

  messages = {
    input: (client: Client, message: unknown) => {
      const input = sanitizeInput(message);
      if (this.inMatch) this.actions.move(client.sessionId, input);
      this.combat.setInput(client.sessionId, input, inputSeq(message));
    },
    target: (client: Client, message: unknown) => {
      const targetId = (message as { targetId?: unknown } | null)?.targetId;
      if (typeof targetId === "string") this.countAction(client.sessionId);
      this.combat.setTarget(client.sessionId, typeof targetId === "string" ? targetId : null);
    },
    toggleAttack: (client: Client) => {
      if (this.paused) return;
      this.countAction(client.sessionId);
      this.combat.toggleAttack(client.sessionId);
    },
    // Ordre aux bots de son équipe (roue de la molette) : pendant le combat, même sous contrôle, pas mort.
    order: (client: Client, message: unknown) => {
      const { order, botId } = (message as { order?: unknown; botId?: unknown } | null) ?? {};
      const issuer = this.combat.players.get(client.sessionId);
      if (!isOrderId(order) || this.phase !== "fighting" || this.paused || !issuer?.alive) return;
      // « Attaquez le Kraken » : seulement s'il est là et en vie, hors finale (les bots s'y regroupent au centre).
      if (order === "kraken" && (!this.boss || !this.combat.players.get(BOSS_ID)?.alive || this.state.final)) return;
      this.countAction(client.sessionId);
      const visible = this.teamVisibility.get(issuer.state.team) ?? new Set<string>();
      // botId : bot de son équipe en cible, seul destinataire d'un ordre à un seul bot.
      const chosen = typeof botId === "string" ? botId : undefined;
      for (const reply of dispatchOrder(order, issuer, this.bots, this.combat.players, visible, chosen)) client.send("botReply", reply);
    },
    cast: (client: Client, message: unknown) => {
      const { abilityId, aim } = (message ?? {}) as { abilityId?: unknown; aim?: unknown };
      if (typeof abilityId !== "string" || this.paused) return;
      this.countAction(client.sessionId);
      this.combat.useAbility(client.sessionId, abilityId, false, typeof aim === "number" ? aim : null);
    },
    // Roulade (retirée le 2026-12-11) : un onglet ouvert avant la mise en ligne l'envoie encore sur Espace. Ignorée, au
    // lieu de déconnecter le joueur (ce que fait Colyseus d'un message sans destinataire).
    roll: () => {},
    // Avancement du chargement du client, en pourcentage. Retenu dès la salle d'attente : le client commence à
    // charger en y arrivant.
    loadProgress: (client: Client, message: unknown) => {
      const progress = (message as { progress?: unknown } | null)?.progress;
      if (typeof progress !== "number" || !Number.isFinite(progress)) return;
      const percent = Math.max(0, Math.min(100, Math.floor(progress)));
      this.loadProgress.set(client.sessionId, percent);
      this.reportLoaded(client.sessionId, percent, (message as { hidden?: unknown }).hidden === true);
      const entry = this.state.loading.get(client.sessionId);
      if (entry) entry.progress = percent;
    },
    selectClass: (client: Client, message: unknown) => {
      const classId = (message as { classId?: unknown } | null)?.classId;
      const classDef = typeof classId === "string" ? getClass(classId) : undefined;
      const player = this.state.players.get(client.sessionId);
      if (this.phase !== "classSelect" || !classDef || !player) return;
      player.classId = classDef.id;
    },
    // Le chef d'équipe change la classe d'un bot de son équipe.
    setBotClass: (client: Client, message: unknown) => {
      const { botId, classId } = (message ?? {}) as { botId?: unknown; classId?: unknown };
      const leader = this.state.players.get(client.sessionId);
      const bot = typeof botId === "string" ? this.state.players.get(botId) : undefined;
      const classDef = typeof classId === "string" ? getClass(classId) : undefined;
      if (this.phase !== "classSelect" || !leader?.leader || !bot?.isBot || bot.team !== leader.team || !classDef) return;
      bot.classId = classDef.id;
    },
    // Images/s et résolution du client (télémétrie), pendant la partie : le dernier envoi est joint au résultat.
    perf: (client: Client, message: unknown) => {
      const perf = sanitizePerf(message);
      if (perf && this.inMatch) this.perf.set(client.sessionId, perf);
    },
    // Banc de mesure des performances du client (?bench) : une ligne de télémétrie par banc terminé.
    bench: (client: Client, message: unknown) => {
      const fields = sanitizeBench(message);
      if (!fields || this.benched.has(client.sessionId)) return;
      this.benched.add(client.sessionId);
      telemetry("bench", { room: this.roomId, ...browserOnly(this.browsers.get(client.sessionId)), ...this.perf.get(client.sessionId), ...fields });
    },
    // En développement : lancer la partie sans attendre la fin du compte à rebours.
    forceStart: (client: Client) => {
      const player = this.state.players.get(client.sessionId);
      if (IS_DEV && this.phase === "classSelect" && player?.leader) this.startLoading();
    },
  };

  // Les bots n'ont pas de connexion : ils n'existent que dans l'état et le système de combat.
  private pathfinder = new Pathfinder();
  private bots: BotBrain[] = [];
  private botCount = 0;
  // La salle a déjà été pleine (compte à rebours de FULL_LOBBY_SECONDS lancé).
  private filledOnce = false;
  // Ordre d'arrivée des joueurs : le premier de chaque équipe en est le chef.
  private arrivals: string[] = [];
  // Avancement du chargement de chaque joueur, en pourcentage.
  private loadProgress = new Map<string, number>();
  // Loading telemetry: when each player joined (ms), whether their page was hidden while loading, and who has already
  // been reported as loaded.
  private joinedAt = new Map<string, number>();
  private hiddenWhileLoading = new Set<string>();
  private loadReported = new Set<string>();
  // Joueurs remplacés par un bot faute d'avoir fini de charger : leur départ ne retire pas le personnage.
  private replacedByBot = new Set<string>();
  // Temps de simulation écoulé (ms), non arrondi.
  private elapsedMs = 0;
  // Début du combat (après la préparation), en temps de simulation : durée affichée sur l'écran de fin ; null avant.
  private fightStartedAt: number | null = null;
  // Joueurs partis pendant la préparation ou le combat : ils restent dans le récap de fin.
  private departed: PlayerRuntime[] = [];

  // --- Observabilité (telemetry.ts) ---
  private actions = new ActionCounter();
  private browsers = new Map<string, { browser: string; mobile: boolean; visitor?: string; since?: number; src?: string }>();
  private perf = new Map<string, RenderPerf>();
  // Début de la partie (préparation), en temps de simulation ; null tant qu'elle n'a pas commencé.
  private matchStartedAt: number | null = null;
  private humansAtStart = 0;
  private activeHumans = 0;
  // Joueurs dont le résultat est déjà enregistré (départ, remplacement par un bot).
  private reported = new Set<string>();
  // Récap de l'écran de fin : bilan de chaque joueur de la partie (partis compris), le héros de l'équipe gagnante et
  // l'élimination qui a terminé la partie (de ce tic : sinon, la partie a fini par des départs).
  private summary(winner: number): MatchSummary {
    const row = (p: PlayerRuntime, left: boolean) => ({
      id: p.id,
      name: p.state.name,
      team: p.state.team,
      classId: p.state.classId,
      alive: !left && p.alive,
      ...(left && { left }),
      ...p.stats,
    });
    // Le Kraken n'a pas sa ligne dans le bilan.
    const units = [...this.combat.players.values()].filter((p) => p.state.team !== BOSS_TEAM);
    const players = [...units.map((p) => row(p, false)), ...this.departed.map((p) => row(p, true))];
    const lastKill = this.combat.lastKill;
    return {
      seconds: this.fightStartedAt === null ? null : Math.round((this.elapsedMs - this.fightStartedAt) / 1000),
      players,
      heroId: pickHero(players, winner),
      finalKill: lastKill && lastKill.time === this.combat.now ? lastKill.event : null,
    };
  }

  // Arrêt du serveur (déploiement) : les départs qui suivent ne sont pas des abandons.
  private shuttingDown = false;

  private addBot(team: number, classId: ClassId): string {
    const player = new PlayerState();
    player.colorIndex = this.nextColorIndex();
    player.name = this.freshName();
    player.isBot = true;
    player.team = team;
    player.classId = classId;
    const id = `bot-${++this.botCount}`;
    this.state.players.set(id, player);
    return id;
  }

  private humans(team?: number): number {
    let count = 0;
    this.state.players.forEach((p) => (count += !p.isBot && (team === undefined || p.team === team) ? 1 : 0));
    return count;
  }

  // Le premier joueur arrivé dans chaque équipe (encore présent) en est le chef.
  private updateLeaders() {
    const leaders = new Set<string>();
    const teamsWithLeader = new Set<number>();
    for (const id of this.arrivals) {
      const team = this.state.players.get(id)?.team;
      if (team === undefined || teamsWithLeader.has(team)) continue;
      teamsWithLeader.add(team);
      leaders.add(id);
    }
    this.state.players.forEach((p, id) => (p.leader = leaders.has(id)));
  }

  private updateBots(dt: number) {
    for (const bot of this.bots) {
      const visible = this.teamVisibility.get(bot.player.state.team) ?? new Set<string>();
      bot.update(dt, { phase: this.phase, players: this.combat.players, visible, hazards: this.boss?.hazards });
      // Intentions des bots, en développement seulement (affichées par le client avec ?bots).
      if (IS_DEV) {
        // Occupé par un autre ordre qu'un ordre de zone (Suivez-moi, Assistez-moi…) : c'est lui qu'il exécute, pas le plan.
        const order = bot.order && !isZoneOrder(bot.order.kind) ? bot.order.kind : null;
        const mission = order === "follow" ? "suit le chef" : order ? `ordre : ${order}` : bot.mission;
        const intent = bot.player.alive ? [mission, bot.intent].filter(Boolean).join(" · ") : "";
        if (bot.player.state.intent !== intent) bot.player.state.intent = intent;
      }
    }
  }

  // Combat en pause, le temps de l'annonce de la finale.
  private get paused(): boolean {
    return this.phase === "fighting" && this.state.pauseLeft > 0;
  }

  private get phase(): MatchPhase {
    return this.state.phase as MatchPhase;
  }

  // Préparation ou combat : les actions des joueurs comptent.
  private get inMatch(): boolean {
    return this.phase === "preparation" || this.phase === "fighting";
  }

  private countAction(id: string) {
    if (this.inMatch) this.actions.add(id);
  }

  // Loading time of a match for one player (from joining to everything loaded, lobby included: the client starts
  // loading there), and the phase it ended in: to see where phones lose players before the match (the tutorial has
  // training_loaded). hidden: the page was in the background at some point, the time includes that pause.
  private reportLoaded(id: string, percent: number, hidden: boolean) {
    if (hidden) this.hiddenWhileLoading.add(id);
    const joined = this.joinedAt.get(id);
    if (percent < 100 || joined === undefined || this.loadReported.has(id)) return;
    this.loadReported.add(id);
    telemetry("arena_loaded", {
      room: this.roomId,
      load_seconds: Math.round((Date.now() - joined) / 100) / 10,
      phase: this.phase,
      hidden: this.hiddenWhileLoading.has(id) ? 1 : 0,
      ...(this.browsers.get(id) ?? browserFamily(undefined)),
    });
  }

  // A player left before the match started (lobby or loading screen): how long after joining, and how far their
  // loading was. Once the match is on, player_result tells the rest.
  private reportEarlyLeave(id: string) {
    const joined = this.joinedAt.get(id);
    if (joined === undefined || this.inMatch || this.phase === "ended") return;
    telemetry("arena_leave", {
      room: this.roomId,
      phase: this.phase,
      seconds: Math.round((Date.now() - joined) / 1000),
      load_percent: this.loadProgress.get(id) ?? 0,
      hidden: this.hiddenWhileLoading.has(id) ? 1 : 0,
      ...(this.browsers.get(id) ?? browserFamily(undefined)),
    });
  }

  // Résultat d'un joueur humain : à son départ, à son remplacement par un bot, ou à la fin de la partie.
  private reportPlayer(id: string, player: PlayerState, left: "parti" | "chargement" | "arret" | "fin", winner?: number) {
    if (this.matchStartedAt === null || this.reported.has(id)) return;
    this.reported.add(id);
    const actions = this.actions.get(id);
    const active = actions >= ACTIVE_PLAYER_ACTIONS;
    if (active) this.activeHumans++;
    telemetry("player_result", {
      room: this.roomId,
      class: player.classId,
      team: player.team,
      actions,
      // 1 ou 0 (et non true/false) : comparé tel quel par les filtres de métriques et Logs Insights.
      active: active ? 1 : 0,
      seconds: Math.round((this.elapsedMs - this.matchStartedAt) / 1000),
      won: left === "fin" && winner !== undefined && winner >= 0 ? Number(winner === player.team) : null,
      left,
      ...(this.browsers.get(id) ?? browserFamily(undefined)),
      // Absent si aucune mesure n'a été reçue pendant la partie (envoi toutes les 30 s, et au départ du joueur).
      ...this.perf.get(id),
    });
  }

  // No authentication: only the browser family and the random visitor ID (player return measurement, see visitorOf)
  // are kept, for observability.
  onAuth(client: Client, options: unknown, context: AuthContext) {
    this.checkInvitedTeam(options);
    const today = Math.floor(Date.now() / 86_400_000);
    this.browsers.set(client.sessionId, { ...browserFamily(context.headers?.get?.("user-agent")), ...visitorOf(options, today) });
    return true;
  }

  // Lien d'invitation : l'équipe de celui qui a invité (sinon undefined). Le joueur y prend la place d'un bot, sans
  // souci de l'équilibre entre les équipes ; s'il n'en reste aucun, l'équipe est complète et il est refusé.
  private checkInvitedTeam(options: unknown): number | undefined {
    const team = (options as { team?: unknown } | null)?.team;
    if (team !== 0 && team !== 1) return undefined;
    let bots = 0;
    this.state.players.forEach((p) => (bots += p.isBot && p.team === team ? 1 : 0));
    if (!bots) throw new ServerError(4000, TEAM_FULL_ERROR);
    return team;
  }

  onCreate() {
    trackRoom(this.roomId, () => ({ humans: this.humans(), inMatch: this.inMatch }));
    this.state.matchSize = MATCH_PLAYERS;
    this.state.phaseTimeLeft = LOBBY_SECONDS;
    this.state.campSwap = Math.random() < 0.5;
    for (let i = 0; i < CONTROL_ZONE_COUNT; i++) this.state.zones.push(new ControlZoneState());
    for (const team of [0, 1]) for (const classId of initialBotClasses(TEAM_SIZE)) this.addBot(team, classId);
    this.setSimulationInterval((deltaMs) => this.update(deltaMs / 1000), 1000 / TICK_RATE);
    this.setPatchRate(1000 / TICK_RATE);
  }

  onJoin(client: Client, options?: { name?: unknown; team?: unknown }) {
    // L'équipe de celui qui l'a invité (revérifiée : un autre invité a pu prendre le dernier bot entre-temps), sinon
    // celle qui a le moins de joueurs ; le nouveau venu prend la place d'un de ses bots.
    const team = this.checkInvitedTeam(options) ?? (this.humans(0) <= this.humans(1) ? 0 : 1);
    const bots = [...this.state.players.entries()].filter(([, p]) => p.isBot && p.team === team);
    const replaced = bots[botToReplace(bots.map(([, p]) => p.classId as ClassId))];
    const player = new PlayerState();
    // Pseudo saisi à l'accueil, revérifié ici. Le bot remplacé est retiré avant : si le joueur a choisi son pseudo,
    // il le garde tel quel. Sans pseudo valide, un nom est tiré avant de retirer le bot (le joueur ne reprend pas
    // le sien).
    const wanted = cleanName(typeof options?.name === "string" ? options.name : "");
    const fallback = wanted ? "" : this.freshName();
    if (replaced) this.state.players.delete(replaced[0]);
    player.name = wanted ? claimName(wanted, [...this.state.players.values()]) : fallback;
    player.colorIndex = replaced?.[1].colorIndex ?? this.nextColorIndex();
    player.team = team;
    // Classe choisie d'office : la première de la liste (la plus à gauche sur l'écran de choix), qu'il peut changer.
    player.classId = CLASS_LIST[0].id;
    this.state.players.set(client.sessionId, player);
    this.arrivals.push(client.sessionId);
    this.updateLeaders();
    this.state.playerCount = this.humans();
    // Lobby: alone, the fight starts soon; another human arriving still gets time to pick a class, but never past the
    // lobby's overall deadline (LOBBY_SECONDS after the room opened), so a player who keeps leaving and rejoining
    // cannot hold the match back.
    if (this.phase === "classSelect") {
      const left = this.state.phaseTimeLeft;
      const toDeadline = Math.max(0, LOBBY_SECONDS - this.elapsedMs / 1000);
      this.state.phaseTimeLeft = this.state.playerCount <= 1 ? Math.min(left, SOLO_LOBBY_SECONDS) : Math.min(Math.max(left, SOLO_LOBBY_SECONDS), toDeadline);
    }

    // Chaque client a sa propre vue de l'état ; il y voit ses coéquipiers (updateViews).
    client.view = new StateView();
    client.view.add(player);
    // (No nickname: logged in the same second as the "join" event, it would tie the audience-measurement visitor to a
    // nickname in the machine's logs.)
    console.log(`[arena ${this.roomId}] a player joined (${this.state.playerCount}/${MATCH_PLAYERS})`);
    telemetry("join", { room: this.roomId, ...(this.browsers.get(client.sessionId) ?? browserFamily(undefined)) });
    this.joinedAt.set(client.sessionId, Date.now());

    // Salle pleine : la partie part bientôt, le temps que le dernier arrivé choisisse sa classe.
    // Seulement la première fois : un joueur qui part et revient ne peut pas retarder la partie sans fin.
    if (this.state.playerCount >= this.maxClients && !this.filledOnce) {
      this.filledOnce = true;
      // A full room never waits longer than it already would (the last arrival has at least SOLO_LOBBY_SECONDS).
      this.state.phaseTimeLeft = Math.min(this.state.phaseTimeLeft, FULL_LOBBY_SECONDS);
    }
  }

  onLeave(client: Client) {
    if (!this.replacedByBot.has(client.sessionId) && !this.shuttingDown) this.reportEarlyLeave(client.sessionId);
    this.joinedAt.delete(client.sessionId);
    this.hiddenWhileLoading.delete(client.sessionId);
    this.loadProgress.delete(client.sessionId);
    this.arrivals = this.arrivals.filter((id) => id !== client.sessionId);
    // Remplacé par un bot (chargement trop long) : son personnage reste en jeu, joué par le bot.
    if (this.replacedByBot.delete(client.sessionId)) {
      this.browsers.delete(client.sessionId);
      this.perf.delete(client.sessionId);
      return;
    }
    const player = this.state.players.get(client.sessionId);
    if (player && !player.isBot && this.inMatch) this.reportPlayer(client.sessionId, player, this.shuttingDown ? "arret" : "parti");
    this.browsers.delete(client.sessionId);
    this.perf.delete(client.sessionId);
    const runtime = this.combat.players.get(client.sessionId);
    if (runtime && this.inMatch) this.departed.push(runtime);
    this.combat.remove(client.sessionId);
    this.state.players.delete(client.sessionId);
    this.state.loading.delete(client.sessionId);
    // Dans la salle d'attente, un bot reprend la place libérée, avec la classe qui manque le plus à l'équipe ;
    // pendant le chargement, avec la classe du joueur parti.
    if (player && this.phase === "classSelect") this.addBot(player.team, pickBotClass(this.teamClasses(player.team)));
    if (player && this.phase === "loading") this.addLoadingEntry(this.addBot(player.team, player.classId as ClassId));
    this.updateLeaders();
    this.state.playerCount = this.humans();
    console.log(`[arena ${this.roomId}] ${player?.name} est parti (${this.state.playerCount} joueurs)`);
    if (this.phase === "preparation" || this.phase === "fighting") this.checkForWinner();
  }

  private teamClasses(team: number): ClassId[] {
    const classes: ClassId[] = [];
    this.state.players.forEach((p) => {
      if (p.team === team && p.classId) classes.push(p.classId as ClassId);
    });
    return classes;
  }

  private takenNames(): Set<string> {
    const taken = new Set<string>();
    this.state.players.forEach((p) => taken.add(nameKey(p.name)));
    return taken;
  }

  private freshName(): string {
    return randomName(this.takenNames());
  }

  private update(dt: number) {
    // Annonce de la finale : tout s'arrête (combat, bots, zones, horloges de la partie), puis reprend là où il en était.
    // Les commandes de déplacement et de cible sont gardées pour la reprise ; les actions sont refusées.
    if (this.paused) {
      this.state.pauseLeft = Math.max(0, this.state.pauseLeft - dt);
      this.updateViews();
      return;
    }
    this.elapsedMs += dt * 1000;
    this.state.time = Math.round(this.elapsedMs);
    switch (this.phase) {
      case "classSelect":
        if (this.countdown(dt)) this.startLoading();
        break;
      case "loading":
        if (this.countdown(dt) || (LOADING_SECONDS - this.state.phaseTimeLeft >= LOADING_MIN_SECONDS && this.everyoneLoaded())) {
          this.startPreparation();
        }
        break;
      case "preparation":
        this.updateBots(dt);
        this.combat.tick(dt);
        if (this.countdown(dt)) this.startFight();
        break;
      case "fighting":
        this.updateBots(dt);
        this.combat.tick(dt);
        this.updateControl(dt);
        this.updateMatchFlow(dt);
        this.updateBotPlans(dt);
        this.checkForWinner();
        break;
    }
    this.updateViews();
  }

  // Décompte la phase en cours ; retourne vrai quand le temps est écoulé.
  private countdown(dt: number): boolean {
    this.state.phaseTimeLeft = Math.max(0, this.state.phaseTimeLeft - dt);
    return this.state.phaseTimeLeft === 0;
  }

  // --- Phases ---

  // Fin de la salle d'attente : la partie est verrouillée et chacun finit de charger le jeu.
  private startLoading() {
    // Plus personne ne peut rejoindre cette partie.
    void this.lock();
    this.state.phase = "loading";
    this.state.phaseTimeLeft = LOADING_SECONDS;
    // Filet de sécurité : chaque joueur a une classe dès son arrivée (la première de la liste, voir onJoin) ; une classe
    // invalide, qui ne devrait plus arriver, est remplacée par celle qui manque le plus à son équipe.
    this.state.players.forEach((player) => {
      if (!getClass(player.classId)) player.classId = pickBotClass(this.teamClasses(player.team));
    });
    this.state.players.forEach((_player, id) => this.addLoadingEntry(id));
  }

  private addLoadingEntry(id: string) {
    const player = this.state.players.get(id);
    if (!player) return;
    const entry = new LoadingState();
    entry.name = player.name;
    entry.team = player.team;
    entry.isBot = player.isBot;
    entry.progress = player.isBot ? 100 : (this.loadProgress.get(id) ?? 0);
    this.state.loading.set(id, entry);
  }

  private everyoneLoaded(): boolean {
    let loaded = true;
    this.state.loading.forEach((entry) => (loaded &&= entry.progress >= 100));
    return loaded;
  }

  private startPreparation() {
    this.state.phase = "preparation";
    this.state.phaseTimeLeft = PREPARATION_SECONDS;
    this.matchStartedAt = this.elapsedMs;
    this.humansAtStart = this.humans();
    telemetry("match_start", { room: this.roomId, humans: this.humansAtStart, bots: this.state.players.size - this.humansAtStart });

    const indexInTeam = [0, 0];
    const teamSizes = [0, 0];
    this.state.players.forEach((p) => teamSizes[p.team]++);
    this.state.alive0 = teamSizes[0];
    this.state.alive1 = teamSizes[1];
    this.state.teamSize = Math.max(teamSizes[0], teamSizes[1]);

    this.state.players.forEach((player, id) => {
      const classDef = getClass(player.classId)!;
      initVitals(player, classDef);

      // Chaque camp part de sa rive (héros à l'Aube, monstres au Crépuscule).
      const zone = startZoneOf(player.team, this.state.campSwap);
      const spawn = spawnPosition(zone, indexInTeam[player.team]++, teamSizes[player.team]);
      player.x = spawn.x;
      player.z = spawn.z;
      player.facing = startFacingOf(player.team, this.state.campSwap);

      const runtime = new PlayerRuntime(id, player, classDef);
      this.combat.add(runtime);
      if (player.isBot) this.bots.push(this.botBrain(runtime));
    });

    // Pendant la préparation, chacun reste dans la zone de départ de son équipe.
    this.combat.confine = (runtime, pos) => confineToZone(pos, startZoneOf(runtime.state.team, this.state.campSwap));
  }

  // Bot : il connaît la zone de départ de chaque équipe (celle de la rive de son camp).
  private botBrain(runtime: PlayerRuntime) {
    const brain = createBotBrain(runtime, this.combat, this.pathfinder);
    brain.startZones = [startZoneOf(0, this.state.campSwap), startZoneOf(1, this.state.campSwap)];
    if (this.botScoresByTeam) {
      // Sans classes à mesurer : les scores d'un côté, les anciennes listes de l'autre. Avec : les scores des deux
      // côtés, et ces classes-là gardent leurs anciennes listes dans l'équipe témoin.
      const measured = this.botScoresByTeam[runtime.state.team];
      if (!this.botScoresClasses) brain.scored = measured;
      else {
        brain.scored = true;
        brain.lists = !measured && this.botScoresClasses.includes(runtime.classDef.id);
      }
    }
    return brain;
  }

  private startFight() {
    this.state.phase = "fighting";
    this.state.phaseTimeLeft = 0;
    this.fightStartedAt = this.elapsedMs;
    this.combat.confine = null;
    this.replaceUnloadedPlayers();
    // Contrôle de zones : une équipe de bots sans humain suit le plan de son équipe au lieu d'explorer au hasard.
    followHumansAtStart(this.bots, this.combat.players, false);
    this.startControl();
    // L'écran de chargement ne sert plus : sans filtre, il montrerait encore les pseudos adverses.
    this.state.loading.clear();
  }

  // Un joueur qui n'a toujours pas fini de charger au début du combat est remplacé par un bot : son personnage, sous
  // un nom de bot, est joué par le serveur, et le joueur est renvoyé à l'accueil.
  private replaceUnloadedPlayers() {
    for (const client of [...this.clients]) {
      const id = client.sessionId;
      const player = this.state.players.get(id);
      const runtime = this.combat.players.get(id);
      if (!player || !runtime || player.isBot || (this.loadProgress.get(id) ?? 0) >= 100) continue;
      console.log(`[arena ${this.roomId}] a player did not finish loading: a bot takes their place`);
      this.reportPlayer(id, player, "chargement");
      player.isBot = true;
      player.leader = false;
      // Le chef suivant de son équipe est désigné après la boucle.
      this.arrivals = this.arrivals.filter((arrival) => arrival !== id);
      player.name = this.freshName();
      this.combat.setInput(id, NO_INPUT);
      this.bots.push(this.botBrain(runtime));
      this.replacedByBot.add(id);
      client.send("replacedByBot");
      // Départ voulu : le client ne tente pas de se reconnecter.
      client.leave(CloseCode.CONSENTED);
    }
    this.state.playerCount = this.humans();
    this.updateLeaders();
  }

  // --- Le Kraken (boss neutre, voir bots/BossBrain.ts) ---

  // Il arrive bossSpawnMinutes après le début du combat : le combat s'arrête le temps de son arrivée (BOSS_INTRO_SECONDS ;
  // encadré, caméra, il sort de l'eau, voir client bossIntro.ts), puis il entre en jeu.
  private updateBoss(dt: number, elapsed: number) {
    if (!this.bossSpawned && elapsed >= CONTROL_RULES.bossSpawnMinutes * 60) {
      const home = ARENA_BOSS;
      // La zone qui se resserre a déjà atteint l'étang : il ne viendra pas (il repartirait aussitôt).
      if (this.state.shrinkRadius > 0 && shrinkReachesBoss(home.x, home.z, this.state.shrinkRadius)) {
        this.bossSpawned = true;
        return;
      }
      this.spawnBoss();
      this.state.pauseLeft = Math.max(this.state.pauseLeft, BOSS_INTRO_SECONDS);
    }
    this.boss?.update(dt);
  }

  // La zone de jeu qui se resserre arrive à son contact (son corps, BOSS_BODY_RADIUS autour de sa place) : il retourne
  // au fond de l'étang (il sombre comme à sa mort), sans faveur pour personne.
  private retreatBossIfReached(radius: number) {
    const boss = this.combat.players.get(BOSS_ID);
    if (!boss?.alive || !shrinkReachesBoss(boss.state.x, boss.state.z, radius)) return;
    // Une incantation en cours (Fracas) s'arrête : il ne sombre pas dressé.
    boss.state.castAbility = "";
    boss.state.castElapsed = 0;
    boss.state.castDuration = 0;
    this.combat.remove(BOSS_ID);
    boss.state.hp = 0;
    this.boss = null;
    this.broadcast("bossRetreat", {});
    console.log(`[arena ${this.roomId}] le Kraken retourne au fond de l'étang (zone resserrée)`);
    this.clock.setTimeout(() => this.state.players.delete(BOSS_ID), BOSS_CORPSE_MS);
  }

  private spawnBoss() {
    this.bossSpawned = true;
    const home = ARENA_BOSS;
    // Un boss n'est pas une classe jouable : ses valeurs ont la forme d'une classe pour le système de combat.
    const def = BOSSES.kraken as unknown as ClassDef;
    const state = new PlayerState();
    state.name = def.name;
    state.classId = BOSS_ID;
    state.team = BOSS_TEAM;
    state.isBot = true;
    initVitals(state, def);
    state.maxHp = state.hp = CONTROL_RULES.bossHp;
    state.facing = bossFacing(home);
    state.x = home.x;
    state.z = home.z;
    this.state.players.set(BOSS_ID, state);
    const runtime = new PlayerRuntime(BOSS_ID, state, def);
    this.combat.add(runtime);
    const boss = new BossBrain(this.combat, runtime, home);
    this.boss = boss;
    // Fracas des abysses : ses colonnes d'eau, annoncées puis jaillies (le client les montre, voir krakenSpout.ts).
    boss.onSpout = (event) => this.broadcast("krakenSpout", event);
    this.combat.onDamage = (source, target, amount) => {
      if (target === runtime) boss.onDamaged(source, amount);
    };
    this.combat.onHeal = (source, target, amount) => boss.onHealed(source, target, amount);
    this.broadcast("bossIntro", { x: home.x, z: home.z } satisfies BossIntroEvent);
    console.log(`[arena ${this.roomId}] le Kraken apparaît en (${home.x}, ${home.z})`);
  }

  // Faveur du Kraken : tous les joueurs du camp qui l'a achevé (vivants maintenant, et ceux qui réapparaissent avant la
  // fin) frappent plus fort pendant bossBuffSeconds. Son corps disparaît peu après.
  private blessTeam(team: number) {
    const seconds = CONTROL_RULES.bossBuffSeconds;
    this.blessing = { team, until: this.combat.now + seconds };
    for (const runtime of this.combat.players.values()) {
      if (runtime.alive && runtime.state.team === team) addEffect(runtime, "krakenBlessing", seconds, BOSS_ID);
    }
    this.broadcast("bossSlain", { team } satisfies BossSlainEvent);
    console.log(`[arena ${this.roomId}] le Kraken est vaincu par l'équipe ${team}`);
    this.clock.setTimeout(() => {
      this.combat.remove(BOSS_ID);
      this.state.players.delete(BOSS_ID);
      this.boss = null;
    }, BOSS_CORPSE_MS);
  }

  // --- Contrôle de zones ---

  private startControl() {
    // Zones de départ protégées : chacun est à l'abri dans celle de son équipe (voir spawnShielded).
    for (const runtime of this.combat.players.values()) {
      const zone = startZoneOf(runtime.state.team, this.state.campSwap);
      runtime.homeZone = { x: zone.x, z: zone.z, radius: Math.max(zone.radius, CONTROL_RULES.spawnProtectionRadius) };
    }
    this.respawnAt.clear();
    const control = normalizeControl(ARENA_MAP.control);
    const range = ARENA_SIZE / 2 - CONTROL_EDGE_MARGIN;
    this.control = new ControlSystem({
      rules: CONTROL_RULES,
      control,
      frame: controlFrame(ARENA_MAP.starts, control),
      // Ni dans un décor, ni dans l'eau, ni dans une zone de départ (on n'y ramasse jamais rien), et relié au reste de
      // la carte (pas dans une cour murée) : un chemin doit mener de la stèle du centre jusqu'à lui.
      validSpot: (pos: Position) =>
        !isInsideObstacle(pos, PLAYER_RADIUS + 0.5) &&
        this.pathfinder.reachable(pos) &&
        START_ZONES.every((zone) => Math.hypot(pos.x - zone.x, pos.z - zone.z) > Math.max(zone.radius, CONTROL_RULES.spawnProtectionRadius) + PICKUP_START_MARGIN) &&
        this.pathfinder.findPath(control.steles[1], pos) !== null,
      randomPoint: () => ({ x: (Math.random() * 2 - 1) * range, z: (Math.random() * 2 - 1) * range }),
      events: {
        zoneChanged: (zone, owner, by) => {
          this.broadcast("zone", { zone, owner, by });
          // Zone prise : chaque équipe de bots retire sa stratégie au sort.
          if (owner !== -1) this.botDraws = [null, null];
          console.log(`[arena ${this.roomId}] zone ${"ABC"[zone]} : ${owner === -1 ? "neutre" : `camp ${owner}`} (par le camp ${by})`);
        },
        pickupAdded: (pickup) => {
          const state = new PickupState();
          state.x = pickup.x;
          state.z = pickup.z;
          state.zone = pickup.zone;
          this.state.pickups.set(String(pickup.id), state);
        },
        // Ramassée : retirée de l'état, et annoncée (endroit, camp qui l'a ramassée) pour que les joueurs de ce camp
        // la voient filer vers leur compteur (voir resourceFlight.ts côté client).
        pickupRemoved: (pickup, by, byId) => {
          this.state.pickups.delete(String(pickup.id));
          if (by !== undefined) this.broadcast("pickup", { x: pickup.x, z: pickup.z, camp: by, by: byId });
        },
      },
    });
  }

  private updateControl(dt: number) {
    const control = this.control;
    if (!control) return;
    const campSwap = this.state.campSwap;
    // Le Kraken ne prend pas de zone et ne ramasse rien ; un joueur sous protection de retour non plus (il disputerait une
    // zone sans risque, ne pouvant être éliminé).
    const players = [...this.combat.players.values()].filter((runtime) => runtime.state.team !== BOSS_TEAM && !runtime.has("respawnShield")).map((runtime) => ({
      x: runtime.state.x,
      z: runtime.state.z,
      camp: campOfTeam(runtime.state.team, campSwap) as 0 | 1,
      alive: runtime.alive,
      id: runtime.id,
    }));
    control.tick(dt, players);
    control.zones.forEach((zone, index) => {
      const state = this.state.zones[index];
      if (!state) return;
      state.owner = zone.owner;
      state.capturer = zone.capturer;
      state.progress = Math.round(zone.progress * 200) / 200;
      state.contested = zone.contested;
    });
    this.state.resources0 = Math.min(0xffff, Math.floor(control.resources[0]));
    this.state.resources1 = Math.min(0xffff, Math.floor(control.resources[1]));
  }

  // Déroulement : finale (un camp au seuil, ou fin du temps), réapparition des morts dans leur zone de départ,
  // resserrement de la zone de jeu vers le centre de la carte.
  private updateMatchFlow(dt: number) {
    const control = this.control;
    if (!control || this.fightStartedAt === null) return;
    const rules = CONTROL_RULES;
    const elapsed = (this.elapsedMs - this.fightStartedAt) / 1000;
    const timeUp = elapsed >= rules.matchMinutes * 60;
    const reached = [control.resources[0] >= rules.victoryThreshold, control.resources[1] >= rules.victoryThreshold];
    // Un camp ne réapparaît plus quand l'autre a atteint le seuil, ni personne une fois le temps écoulé.
    const wasOpen = this.respawnOpen;
    this.respawnOpen = [!timeUp && !reached[1], !timeUp && !reached[0]];
    // A camp all dead when the other reaches the threshold gets one last wave instead of losing at once.
    for (const camp of [0, 1]) {
      if (!wasOpen[camp] || this.respawnOpen[camp] || timeUp) continue;
      const players = [...this.combat.players.values()].filter((p) => p.state.team !== BOSS_TEAM && campOfTeam(p.state.team, this.state.campSwap) === camp);
      if (!players.length || players.some((p) => p.alive)) continue;
      const team = players[0].state.team;
      // A camp already coming back by finale waves keeps its next wave as the time it was shown; never in the past.
      const planned = this.finalWave[camp];
      const wave = planLastWave({
        deadAt: planned !== null ? [planned] : players.map((p) => this.respawnAt.get(p.id) ?? elapsed + rules.respawnInterval),
        start: startZoneOf(team, this.state.campSwap),
        shrinkStart: this.shrinkStartedAt ?? elapsed,
        shrinkFrom: SHRINK_FROM,
        shrinkTo: rules.shrinkMinRadius,
        shrinkSeconds: rules.shrinkSeconds,
      });
      this.lastWave[camp] = wave === null ? null : Math.max(elapsed, wave);
    }
    // Nobody respawns once the time is up, a last wave included.
    if (timeUp) this.lastWave = [null, null];
    this.state.respawning = (this.respawnOpen[0] ? 1 : 0) | (this.respawnOpen[1] ? 2 : 0);
    this.state.final = timeUp || reached[0] || reached[1];
    // Nouvelle finale (Lever du jour ou Tombée de la nuit, puis Éclipse) : pause le temps de l'annoncer.
    const final = this.state.final ? this.state.respawning : -1;
    if (final !== this.announcedFinal) {
      this.announcedFinal = final;
      if (final !== -1) this.state.pauseLeft = Math.max(this.state.pauseLeft, FINAL_PAUSE);
    }
    this.state.matchTimeLeft = Math.max(0, rules.matchMinutes * 60 - elapsed);
    this.updateRespawns(elapsed);
    this.updateBoss(dt, elapsed);
    // Resserrement : du coin de la carte jusqu'au rayon final, en shrinkSeconds, à partir de la finale.
    if (this.state.final && this.shrinkStartedAt === null) this.shrinkStartedAt = elapsed;
    if (this.shrinkStartedAt === null) return;
    const progress = Math.min(1, (elapsed - this.shrinkStartedAt) / rules.shrinkSeconds);
    const radius = SHRINK_FROM + (rules.shrinkMinRadius - SHRINK_FROM) * progress;
    this.state.shrinkRadius = radius;
    this.retreatBossIfReached(radius);
    for (const runtime of this.combat.players.values()) {
      // Le Kraken ne quitte pas son étang : le resserrement ne le blesse pas.
      if (!runtime.alive || runtime.state.team === BOSS_TEAM || Math.hypot(runtime.state.x, runtime.state.z) <= radius) {
        this.zoneDamageOwed.delete(runtime.id);
        continue;
      }
      // Dégâts cumulés, appliqués une fois par seconde (comme un tic d'effet sur la durée : un coup lisible, pas vingt).
      const owed = this.zoneDamageOwed.get(runtime.id) ?? { amount: 0, timer: 0 };
      owed.amount += ((runtime.state.maxHp * rules.shrinkDamagePercent) / 100) * dt;
      owed.timer += dt;
      if (owed.timer >= 1) {
        const whole = Math.floor(owed.amount);
        owed.amount -= whole;
        owed.timer -= 1;
        this.combat.zoneDamage(runtime.id, whole);
      }
      this.zoneDamageOwed.set(runtime.id, owed);
    }
  }

  // Plans des bots (voir bots/zonePlanner.ts), refaits chaque seconde : zone visée selon le parcours tiré (une zone à
  // soi menacée d'abord), rôle de chacun selon la stratégie tirée, soleils et lunes à ramasser ; en finale, toute
  // l'équipe se regroupe vers le centre.
  private updateBotPlans(dt: number) {
    const control = this.control;
    if (!control) return;
    this.botPlanTimer -= dt;
    if (this.botPlanTimer > 0) return;
    this.botPlanTimer = BOT_PLAN_INTERVAL;
    const rules = CONTROL_RULES;
    const steles = normalizeControl(ARENA_MAP.control).steles;
    const campSwap = this.state.campSwap;
    for (const team of [0, 1]) {
      const teamBots = this.bots.filter((bot) => bot.player.state.team === team);
      const bots = teamBots.filter((bot) => bot.player.alive);
      if (!bots.length) continue;
      const camp = campOfTeam(team, campSwap);
      // Commandant à scores (hors finale : toute l'équipe se regroupe alors au centre), sinon stratégie tirée au sort.
      const commanded = !this.state.final && (this.botCommanderByTeam ? this.botCommanderByTeam[team] : rules.botCommander >= 1);
      let draw = this.botDraws[team];
      if (!draw && !commanded) {
        // Rôles répartis sur toute l'équipe, morts compris (ils les reprennent en revenant), gardés jusqu'au tirage
        // suivant.
        const strategy = drawStrategy(rules);
        const home = camp === 0 ? 0 : steles.length - 1;
        const roles = assignRoles(
          strategy,
          teamBots.map((bot) => ({ id: bot.player.id, classId: bot.player.classDef.id, position: bot.player.state })),
          steles[home],
        );
        draw = this.botDraws[team] = { strategy, route: drawRoute(), roles };
        console.log(`[arena ${this.roomId}] bots de l'équipe ${team + 1} : stratégie « ${strategy} », parcours « ${draw.route} »`);
      }
      const zones: PlannerZone[] = control.zones.map((zone, index) => ({ ...zone, stele: steles[index] }));
      const home = camp === 0 ? 0 : zones.length - 1;
      const objective = draw ? pickObjective(zones, camp, draw.route) : Math.floor(zones.length / 2);
      const pickups = [...control.pickups.values()].filter((pickup) => control.canCollect(camp as 0 | 1, pickup.zone));
      const spread = rules.captureRadius * 0.6;
      // Une zone tenue par son camp, ni entamée ni disputée : ses gardiens ont le temps d'aller ramasser alentour.
      const calm = (index: number) => zones[index]?.owner === camp && zones[index].capturer === -1 && !zones[index].contested;
      const pickupRange = (goal: number) => (calm(goal) ? rules.botRoamRange : rules.botPickupDetour);
      // Groupes : les bots qui visent le même point (le Gardien protège un lanceur de son groupe).
      const groups = new Map<number, Set<string>>();
      // Équipe avec un humain : les bots le suivent, sauf les deux plus proches d'une zone à soi qu'on est en train de
      // perdre (ou disputée), qui vont la défendre.
      const human = [...this.combat.players.values()].some((p) => p.alive && !p.state.isBot && p.state.team === team);
      const lost = zones.findIndex((zone) => zone.owner === camp && (zone.capturer === 1 - camp || zone.contested));
      const defenders = new Set(
        human && lost >= 0
          ? [...bots]
              .filter((bot) => !(bot.order && isZoneOrder(bot.order.kind)))
              .sort((a, b) => Math.hypot(a.player.state.x - steles[lost].x, a.player.state.z - steles[lost].z) - Math.hypot(b.player.state.x - steles[lost].x, b.player.state.z - steles[lost].z))
              .slice(0, 2)
              .map((bot) => bot.player.id)
          : [],
      );
      // Finale : son camp a atteint le seuil (l'adversaire ne réapparaît plus) : chasse dans la zone de jeu ; sinon,
      // groupe serré qui évite les morts inutiles.
      const hunting = control.resources[camp] >= rules.victoryThreshold;
      // Ordre de zone du chef (roue d'ordres) : prendre une zone (fini une fois prise), ou défendre celle de son camp
      // la plus menacée (à défaut, la zone à soi la plus proche du chef). Retourne la zone visée, s'il y en a une.
      // Le Kraken, s'il est là et en vie ; plan d'un bot qui l'attaque (pas de ramassage ni de cercle de prise).
      const krakenRuntime = this.boss ? this.combat.players.get(BOSS_ID) : undefined;
      const kraken = this.boss && krakenRuntime?.alive && !this.state.final ? { position: { x: this.boss.home.x, z: this.boss.home.z }, hp: krakenRuntime.state.hp / krakenRuntime.state.maxHp } : null;
      const bossPlan = (goal: Position, urgent: boolean): BotPlan => ({ goal, spread: 0, pickups: [], pickupRange: 0, urgent, leash: BOT_LEASH, boss: true });
      const orderedZone = (bot: BotBrain): number | undefined => {
        const order = bot.order;
        if (!order || !isZoneOrder(order.kind)) return undefined;
        // « Attaquez le Kraken » : tant qu'il est en vie.
        if (order.kind === "kraken") {
          if (kraken) return BOSS_TARGET;
          bot.order = null;
          return undefined;
        }
        const target = order.kind === "defend" ? this.defendedZone(zones, camp, lost, order.issuer) : ZONE_ORDERS[order.kind as keyof typeof ZONE_ORDERS];
        const zone = target >= 0 ? zones[target] : undefined;
        if (!zone || (order.kind !== "defend" && zone.owner === camp && zone.capturer === -1)) {
          bot.order = null;
          return undefined;
        }
        return target;
      };
      // waiting : en attente de son groupe au point de repli (pas de cercle de prise).
      const plans = new Map<BotBrain, { target: number; plan: BotPlan; waiting?: boolean }>();
      if (commanded) {
        const visible = this.teamVisibility.get(team) ?? new Set<string>();
        const others = [...this.combat.players.values()].filter((p) => p.alive && p.state.team !== team && p.state.team !== BOSS_TEAM);
        const humans = [...this.combat.players.values()].filter((p) => p.alive && !p.state.isBot && p.state.team === team);
        const orderOf = (bot: BotBrain) => {
          const ordered = orderedZone(bot);
          return ordered === BOSS_TARGET ? { orderedBoss: true } : { ordered };
        };
        const assignments = this.commanders[team].assign({
          camp,
          rules: this.botRulesByTeam ? { ...rules, ...this.botRulesByTeam[team] } : rules,
          zones,
          teamBots: teamBots.length,
          bots: bots.map((bot) => ({ id: bot.player.id, classId: bot.player.classDef.id, position: bot.player.state, ...orderOf(bot), detached: !!bot.order && !isZoneOrder(bot.order.kind) })),
          enemies: others.filter((p) => visible.has(p.id)).map((p) => p.state),
          enemiesAlive: others.length,
          teamSize: this.state.teamSize,
          pickups,
          leader: (humans.find((p) => p.state.leader) ?? humans[0])?.state ?? null,
          // Repli par défaut : la zone de départ de l'équipe (la stèle la plus proche peut être à l'adversaire).
          rally: startZoneOf(team, campSwap),
          boss: kraken,
          bossObjective: this.botBossByTeam ? this.botBossByTeam[team] : true,
        });
        for (const bot of bots) {
          const task = assignments.get(bot.player.id);
          if (!task) continue;
          const detour = rules.botPickupDetour;
          const letter = task.kind === "boss" ? "le Kraken" : ("ABC"[task.zone] ?? "");
          bot.mission = (task.ordered ? "ordre : " : "") + (task.kind === "collect" ? "ramasse" : task.waiting ? `attend son groupe (vers ${letter})` : `${{ capture: "prend", defend: "défend", hold: "garde", boss: "attaque" }[task.kind]} ${letter}`);
          if (task.kind === "boss" && kraken) {
            if (task.waiting) plans.set(bot, { target: BOSS_TARGET, waiting: true, plan: { goal: task.rally, spread, pickups, pickupRange: detour, leash: BOT_LEASH } });
            else plans.set(bot, { target: BOSS_TARGET, plan: bossPlan(kraken.position, task.ordered) });
          } else if (task.kind === "collect") {
            // Ramasseur : il ramasse et harcèle partout.
            plans.set(bot, { target: -1, plan: { goal: steles[Math.floor(steles.length / 2)], spread, pickups, pickupRange: Infinity, leash: Infinity } });
          } else if (task.kind === "hold") {
            plans.set(bot, { target: task.zone, plan: { goal: steles[task.zone], spread, pickups, pickupRange: rules.botRoamRange, roam: true, leash: BOT_LEASH } });
          } else if (task.waiting) {
            plans.set(bot, { target: task.zone, waiting: true, plan: { goal: task.rally, spread, pickups, pickupRange: detour, leash: BOT_LEASH } });
          } else {
            const urgent = task.ordered || task.kind === "defend";
            plans.set(bot, { target: task.zone, plan: { goal: steles[task.zone], spread, pickups, pickupRange: detour, urgent, leash: BOT_LEASH } });
          }
        }
      }
      for (const bot of commanded ? [] : bots) {
        const id = bot.player.id;
        if (this.state.final) {
          bot.mission = hunting ? "finale : chasse" : "finale : groupé";
          const leash = hunting ? this.state.shrinkRadius || Infinity : BOT_LEASH;
          // Plus de ramassage en finale : il n'a plus d'intérêt, et ferait sortir de la zone de jeu.
          plans.set(bot, { target: -1, plan: { goal: { x: 0, z: 0 }, spread: rules.shrinkMinRadius * 0.5, pickups: [], pickupRange: 0, leash } });
          continue;
        }
        const ordered = orderedZone(bot);
        if (ordered === BOSS_TARGET && kraken) {
          bot.mission = "ordre : attaque le Kraken";
          plans.set(bot, { target: BOSS_TARGET, plan: bossPlan(kraken.position, true) });
          continue;
        }
        if (ordered !== undefined) {
          bot.mission = `ordre : zone ${"ABC"[ordered]}`;
          plans.set(bot, { target: ordered, plan: { goal: steles[ordered], spread, pickups, pickupRange: rules.botPickupDetour, urgent: true, leash: BOT_LEASH } });
          continue;
        }
        if (defenders.has(id)) {
          bot.mission = `défend ${"ABC"[lost]}`;
          plans.set(bot, { target: lost, plan: { goal: steles[lost], spread, pickups, pickupRange: rules.botPickupDetour, urgent: true, leash: BOT_LEASH } });
          continue;
        }
        const role = draw?.roles.get(id) ?? "main";
        const target = role === "hold" ? home : objective;
        // Le rôle libre (ramasseur) ramasse et harcèle partout ; les autres se battent autour de leur stèle.
        const free = role === "free";
        bot.mission = free ? "ramasse et harcèle" : `${role === "hold" ? "tient" : "vise"} ${"ABC"[target]}`;
        plans.set(bot, {
          target,
          plan: { goal: steles[target], spread, pickups, pickupRange: free ? Infinity : pickupRange(target), roam: !free && calm(target), leash: free ? Infinity : BOT_LEASH },
        });
      }
      for (const [bot, { target }] of plans) groups.set(target, (groups.get(target) ?? new Set()).add(bot.player.id));
      // Zone protégée adverse à éviter, zone de jeu qui se resserre ; cercle de prise d'une zone à prendre ou à défendre
      // (pas d'une zone tenue et calme : on peut en sortir).
      const enemyStart = startZoneOf(1 - team, campSwap);
      const avoid = { x: enemyStart.x, z: enemyStart.z, radius: Math.max(enemyStart.radius, rules.spawnProtectionRadius) };
      const arena = this.state.shrinkRadius > 0 ? { x: 0, z: 0, radius: this.state.shrinkRadius } : undefined;
      const anchorOf = (target: number) =>
        target >= 0 && !calm(target) ? { x: steles[target].x, z: steles[target].z, radius: rules.captureRadius * 0.85 } : undefined;
      for (const [bot, { target, plan, waiting }] of plans) {
        const anchor = plan.leash === Infinity || waiting ? undefined : anchorOf(target);
        bot.plan = { ...plan, group: groups.get(target), avoid, arena, anchor, focus: commanded && rules.botFocus >= 1 ? this.focusOf(team, target, groups.get(target)) : undefined };
      }
    }
  }

  // Cible désignée d'un groupe de bots (règle botFocus) : parmi les ennemis que l'équipe voit à FOCUS_RANGE m du groupe,
  // le plus fragile (vie restante, puis lanceurs de sorts et soigneurs d'abord, puis le plus proche) ; ni un ennemi
  // mezzé (un coup le réveillerait), ni un ennemi insensible à la mêlée. Le groupe garde sa cible tant qu'aucune autre
  // ne la dépasse nettement.
  private focusOf(team: number, target: number, group: ReadonlySet<string> | undefined): string | undefined {
    const key = `${team}:${target}`;
    const members = [...(group ?? [])].map((id) => this.combat.players.get(id)).filter((p): p is PlayerRuntime => !!p?.alive);
    if (members.length < 2) {
      this.focusTargets.delete(key);
      return undefined;
    }
    const center = { x: members.reduce((sum, p) => sum + p.state.x, 0) / members.length, z: members.reduce((sum, p) => sum + p.state.z, 0) / members.length };
    const visible = this.teamVisibility.get(team) ?? new Set<string>();
    let best: string | undefined;
    let bestScore = -Infinity;
    let kept = -Infinity;
    for (const enemy of this.combat.players.values()) {
      if (!enemy.alive || enemy.state.team === team || enemy.state.team === BOSS_TEAM || !visible.has(enemy.id)) continue;
      if (enemy.has("mez") || enemy.has("meleeImmune") || enemy.has("respawnShield")) continue;
      const d = Math.hypot(enemy.state.x - center.x, enemy.state.z - center.z);
      if (d > FOCUS_RANGE) continue;
      const score = 100 * (1 - enemy.state.hp / enemy.state.maxHp) + (FOCUS_CLASS_VALUE[enemy.classDef.id] ?? 0) - d;
      if (enemy.id === this.focusTargets.get(key)) kept = score;
      if (score > bestScore) {
        bestScore = score;
        best = enemy.id;
      }
    }
    if (kept >= bestScore - FOCUS_KEEP_MARGIN) best = this.focusTargets.get(key);
    if (best) this.focusTargets.set(key, best);
    else this.focusTargets.delete(key);
    return best;
  }

  // Zone à défendre sur l'ordre « Défendez notre zone » : celle qu'on est en train de perdre, sinon la zone à soi la plus
  // proche du chef ; -1 si son camp n'en tient aucune.
  private defendedZone(zones: PlannerZone[], camp: number, lost: number, issuer: PlayerRuntime): number {
    if (lost >= 0) return lost;
    let best = -1;
    let bestDistance = Infinity;
    zones.forEach((zone, index) => {
      const d = Math.hypot(zone.stele.x - issuer.state.x, zone.stele.z - issuer.state.z);
      if (zone.owner === camp && d < bestDistance) {
        best = index;
        bestDistance = d;
      }
    });
    return best;
  }

  // Réapparition (décidée le 2026-12-08, remplace les vagues toutes les minutes) : chaque mort revient dans la zone de
  // départ de son équipe respawnInterval secondes après sa mort, tant que son camp réapparaît encore. Le temps qui lui
  // reste est envoyé à son client (PlayerState.respawnIn).
  private updateRespawns(elapsed: number) {
    const campSwap = this.state.campSwap;
    // Finale : le camp qui réapparaît encore revient par vagues d'une minute (respawnInterval), tous ses morts ensemble.
    const waves = [0, 1].map((camp) => {
      if (!this.state.final || !this.respawnOpen[camp]) return (this.finalWave[camp] = null);
      const deadAt = [...this.combat.players.values()]
        .filter((p) => !p.alive && p.state.team !== BOSS_TEAM && campOfTeam(p.state.team, campSwap) === camp)
        .map((p) => this.respawnAt.get(p.id) ?? elapsed + CONTROL_RULES.respawnInterval);
      return (this.finalWave[camp] = finalWave(this.finalWave[camp], deadAt));
    });
    for (const runtime of this.combat.players.values()) {
      const state = runtime.state;
      if (state.team === BOSS_TEAM) continue;
      if (runtime.alive) {
        this.respawnAt.delete(runtime.id);
        state.respawnIn = 0;
        continue;
      }
      let at = this.respawnAt.get(runtime.id);
      if (at === undefined) this.respawnAt.set(runtime.id, (at = elapsed + CONTROL_RULES.respawnInterval));
      const camp = campOfTeam(state.team, campSwap);
      // Last wave of a wiped camp: all together, from their start zone.
      const last = this.lastWave[camp];
      if (last !== null) {
        if (elapsed < last) {
          state.respawnIn = Math.ceil(last - elapsed);
          continue;
        }
        this.respawnAt.delete(runtime.id);
        state.respawnIn = 0;
        // From its start zone while the safe zone still holds it (the wave is timed for that); otherwise as in the finale.
        this.respawn(runtime, this.startInsideSafeZone(runtime.state.team));
        continue;
      }
      if (!this.respawnOpen[camp]) {
        state.respawnIn = 0;
        continue;
      }
      // Finale : à la vague de son camp, quelle que soit l'heure de sa mort.
      const wave = waves[camp];
      if (wave !== null) at = wave;
      if (elapsed < at) {
        state.respawnIn = Math.ceil(at - elapsed);
        continue;
      }
      this.respawnAt.delete(runtime.id);
      state.respawnIn = 0;
      this.respawn(runtime);
    }
    // The last wave is gone: that camp no longer respawns.
    this.lastWave = this.lastWave.map((last) => (last !== null && elapsed >= last ? null : last));
    // Vague partie : la suivante une minute plus tard.
    waves.forEach((wave, camp) => {
      if (wave !== null && elapsed >= wave) this.finalWave[camp] = afterFinalWave(wave, elapsed, CONTROL_RULES.respawnInterval);
    });
  }

  // Retour d'un mort dans la zone de départ de son équipe, à la place suivante (tour à tour, pour ne pas s'empiler) ;
  // en finale, si elle est hors de la zone sûre, au pied d'une zone (voir control/finalSpawn.ts).
  private startInsideSafeZone(team: number): boolean {
    const radius = this.state.shrinkRadius;
    const start = startZoneOf(team, this.state.campSwap);
    return radius <= 0 || Math.hypot(start.x, start.z) + start.radius + FINAL_SPAWN_MARGIN <= radius + 0.5;
  }

  // home: in its start zone whatever the shrink (last wave of a wiped camp, timed while it is still inside).
  private respawn(runtime: PlayerRuntime, home = false) {
    const campSwap = this.state.campSwap;
    const team = runtime.state.team;
    const start = startZoneOf(team, campSwap);
    const final =
      !home && this.control && this.state.final && this.state.shrinkRadius > 0
        ? finalSpawnZone({
            start,
            safeRadius: this.state.shrinkRadius,
            steles: normalizeControl(ARENA_MAP.control).steles,
            owners: this.control.zones.map((zone) => zone.owner),
            camp: campOfTeam(team, campSwap),
            spawnRadius: CONTROL_RULES.captureRadius * FINAL_SPAWN_SPREAD,
          })
        : null;
    const spawn = spawnPosition(final ?? start, this.spawnSlot[team]++, Math.max(1, this.state.teamSize));
    // Au pied d'une zone : tourné vers le centre de la carte (la zone de jeu), et non dans l'axe de sa zone de départ.
    this.combat.respawn(runtime.id, spawn, final ? Math.atan2(-final.x, -final.z) : startFacingOf(team, campSwap));
    if (final) addEffect(runtime, "respawnShield", FINAL_SPAWN_SHIELD, runtime.id);
    // Faveur du Kraken encore en cours pour son camp : il la retrouve en réapparaissant.
    if (this.blessing?.team === team && this.combat.now < this.blessing.until) {
      addEffect(runtime, "krakenBlessing", this.blessing.until - this.combat.now, BOSS_ID);
    }
    this.zoneDamageOwed.delete(runtime.id);
  }

  // Élimination d'un ennemi : le camp du tueur gagne des ressources (rien pour une mort hors de la zone de jeu).
  private rewardKill(kill: KillEvent) {
    if (!this.control || kill.killerTeam < 0 || kill.killerTeam === kill.victimTeam) return;
    // Le Kraken achevé : sa faveur pour le camp du dernier coup ; un joueur tué par lui ne rapporte rien.
    if (kill.victimTeam === BOSS_TEAM) return this.blessTeam(kill.killerTeam);
    if (kill.killerTeam === BOSS_TEAM) return;
    this.control.rewardKill(campOfTeam(kill.killerTeam, this.state.campSwap) as 0 | 1);
  }

  // La partie se termine quand une équipe n'a plus aucun joueur vivant (ou plus aucun joueur).
  private checkForWinner() {
    const alive = [0, 0];
    this.state.players.forEach((p) => {
      // Avant la préparation, les points de vie ne sont pas encore attribués : on compte les présents.
      if (this.phase === "classSelect" || p.hp > 0) alive[p.team]++;
    });
    this.state.alive0 = alive[0];
    this.state.alive1 = alive[1];
    // Contrôle de zones : une équipe sans survivant n'a perdu que si elle ne réapparaît plus.
    const out = [0, 1].map((team) => {
      const camp = campOfTeam(team, this.state.campSwap);
      return alive[team] === 0 && (!this.control || (!this.respawnOpen[camp] && this.lastWave[camp] === null));
    });
    if (!out[0] && !out[1]) return;
    this.endMatch(out[0] && out[1] ? -1 : out[0] ? 1 : 0);
  }

  private endMatch(winner: number) {
    this.combat.stopActions();
    this.state.phase = "ended";
    this.state.pauseLeft = 0;
    this.state.winner = winner;
    this.state.phaseTimeLeft = 0;
    // Fin de partie : tout le monde voit tout le monde.
    for (const client of this.clients) {
      this.state.players.forEach((p) => client.view?.add(p));
    }
    this.clock.setTimeout(() => this.disconnect(), ENDED_ROOM_LIFETIME_MS);
    this.broadcast("summary", this.summary(winner));
    console.log(`[arena ${this.roomId}] fin de partie, vainqueur : équipe ${winner + 1}`);
    if (this.matchStartedAt === null) return;
    this.state.players.forEach((player, id) => {
      if (!player.isBot) this.reportPlayer(id, player, "fin", winner);
    });
    telemetry("match_end", {
      room: this.roomId,
      winner,
      seconds: Math.round((this.elapsedMs - this.matchStartedAt) / 1000),
      humans_start: this.humansAtStart,
      active_humans: this.activeHumans,
      reason: "fin",
    });
  }

  // Arrêt du serveur (déploiement) : comportement par défaut (déconnexion de tous), après avoir noté la raison.
  onBeforeShutdown() {
    this.shuttingDown = true;
    super.onBeforeShutdown();
  }

  // Erreur dans un gestionnaire de message, un minuteur ou la boucle de simulation : envoyée à Sentry (voir
  // errorReporting.ts). La salle continue (sans ce crochet, une erreur de minuteur arrêtait tout le serveur).
  onUncaughtException(error: RoomException, methodName: RoomMethodName) {
    const cause = error.cause ?? error;
    // Refus voulu (invitation dans une équipe complète, partie fermée) : ce n'est pas un bug.
    if (cause instanceof ServerError) return;
    reportError(cause, `salle:${methodName}`);
  }

  onDispose() {
    untrackRoom(this.roomId);
    // Partie commencée mais jamais terminée : abandonnée par tous les humains (les bots restent en vie) ou interrompue
    // par l'arrêt du serveur.
    if (this.matchStartedAt !== null && this.phase !== "ended") {
      telemetry("match_end", {
        room: this.roomId,
        winner: null,
        reason: this.shuttingDown ? "arret" : "abandon",
        seconds: Math.round((this.elapsedMs - this.matchStartedAt) / 1000),
        humans_start: this.humansAtStart,
        active_humans: this.activeHumans,
      });
    }
  }

  // --- Brouillard de guerre ---

  // Ajoute ou retire de la vue de chaque client les joueurs que son équipe voit.
  private updateViews() {
    if (this.phase === "ended") return;
    const units: { id: string; team: number; x: number; z: number; alive: boolean }[] = [];
    this.state.players.forEach((p, id) => units.push({ id, team: p.team, x: p.x, z: p.z, alive: p.hp > 0 }));

    // Pendant le choix des classes et le chargement, les positions ne sont pas encore définies : on ne voit que ses
    // alliés.
    this.teamVisibility =
      this.phase === "classSelect" || this.phase === "loading"
        ? computeTeamVisibility(units.map((u) => ({ ...u, alive: false })))
        : computeTeamVisibility(units);

    for (const client of this.clients) {
      const self = this.state.players.get(client.sessionId);
      const view = client.view;
      if (!self || !view) continue;
      const spectator = this.isSpectator(self);
      const seen = this.teamVisibility.get(self.team);
      this.state.players.forEach((p, id) => {
        // Le Kraken se voit de partout (sa silhouette dépasse) ; les bots, eux, ne le voient qu'à portée de vue.
        const shouldSee = spectator || id === BOSS_ID || (seen?.has(id) ?? false);
        if (shouldSee && !view.has(p)) view.add(p);
        else if (!shouldSee && view.has(p)) view.remove(p);
      });
    }
  }

  // Un événement de combat n'est envoyé qu'aux équipes qui voient l'un des joueurs concernés
  // (et à tous les spectateurs).
  private broadcastToWitnesses(type: string, message: unknown, involved: string[]) {
    for (const client of this.clients) {
      const self = this.state.players.get(client.sessionId);
      if (!self) continue;
      const seen = this.teamVisibility.get(self.team);
      if (this.isSpectator(self) || involved.some((id) => seen?.has(id))) client.send(type, message);
    }
  }

  // Un joueur mort pendant le combat devient spectateur : il voit toute l'arène, sans brouillard de guerre. Pas s'il
  // attend son retour (contrôle de zones) : il ne voit que ce que voit son équipe.
  private isSpectator(player: PlayerState): boolean {
    if (this.phase !== "fighting" || player.hp > 0) return false;
    const camp = campOfTeam(player.team, this.state.campSwap);
    // A camp waiting for its last wave is not spectating (fog of war kept, as for any dead player who will come back).
    return !this.control || (!this.respawnOpen[camp] && this.lastWave[camp] === null);
  }

  private nextColorIndex(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.colorIndex));
    let index = 0;
    while (used.has(index)) index++;
    return index;
  }
}

// Number of a move input, for the client's prediction (undefined: missing or invalid).
export function inputSeq(message: unknown): number | undefined {
  const seq = (message as { seq?: unknown } | null)?.seq;
  return typeof seq === "number" && Number.isInteger(seq) && seq >= 0 && seq <= 0xffffffff ? seq : undefined;
}

// Ne jamais faire confiance au client : on reconstruit un input propre.
export function sanitizeInput(message: unknown): MoveInput {
  const raw = (message ?? {}) as Partial<Record<keyof MoveInput, unknown>>;
  return {
    up: raw.up === true,
    down: raw.down === true,
    left: raw.left === true,
    right: raw.right === true,
    steer: raw.steer === true,
    yaw: typeof raw.yaw === "number" && Number.isFinite(raw.yaw) ? raw.yaw : undefined,
  };
}
