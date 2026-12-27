import { CloseCode, Room, ServerError, type AuthContext, type Client, type RoomException, type RoomMethodName } from "colyseus";
import { StateView } from "@colyseus/schema";
import {
  LOADING_DURATION,
  NO_INPUT,
  ROUND_DRAW,
  ROUND_RUNNING,
  SKIRMISH,
  SKIRMISH_SKILL,
  clampSkill,
  SKIRMISH_CLASSES,
  skirmishClasses,
  SKIRMISH_MAP,
  SKIRMISH_TEAM_SIZE,
  TICK_RATE,
  cleanName,
  confineToZone,
  emptyStats,
  insidePen,
  keepOutOfPen,
  penExit,
  isSkirmishClass,
  bestPlayer,
  pickHero,
  skirmishClass,
  skirmishWinner,
  skirmishXp,
  spawnPosition,
  startFacingOf,
  startZoneOf,
  statsSince,
  withMap,
  type ClassId,
  type MatchPhase,
  type MatchSummary,
  type PlayerStats,
  type XpEvent,
  type CombatEvent,
} from "@arena/shared";
import { inputSeq, sanitizeInput } from "./ArenaRoom";
import { isCaster } from "./bots/BotBrain";
import { SKIRMISH_BOT_LEVELS, createSkirmishBrain, skirmishBotLevel, type SkirmishBot } from "./bots/skirmishBots";
import { CombatMeter, readTeam, type Fighter } from "./bots/skirmishReading";
import { Pathfinder } from "./bots/Pathfinder";
import { CombatSystem } from "./CombatSystem";
import { Summons } from "./combat/Summons";
import { syncWalls } from "./combat/walls";
import { reportError } from "./errorReporting";
import { claimName, nameKey, randomName } from "./names";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { envNumber } from "./settings";
import { ArenaState, LoadingState, PlayerState } from "./state";
import { browserFamily, telemetry, trackRoom, untrackRoom, visitorOf } from "./telemetry";

const IS_DEV = process.env.NODE_ENV !== "production";
// Durations that tests and local runs can shorten (seconds).
const LOBBY_SECONDS = envNumber("SKIRMISH_LOBBY", SKIRMISH.lobby);
const LOADING_SECONDS = envNumber("LOADING_DURATION", LOADING_DURATION);
// The loading screen stays at least this long, even if everyone had finished in the lobby.
const LOADING_MIN_SECONDS = 2;
// A finished match closes its room after this delay if the players have not left by themselves.
const ENDED_ROOM_LIFETIME_MS = 2 * 60 * 1000;
const TEAMS = [0, 1] as const;

// Each new room moves on to the next class, from one drawn when the server starts.
let nextBenched = Math.floor(Math.random() * SKIRMISH_CLASSES.length);

// The 3v3 format (see shared/skirmish.ts): one room, one match. It opens with two teams of bots; each player who
// arrives takes the place of a bot, picks a camp (team 0: Dawn, team 1: Dusk) and a class, and the match starts when
// every player there is ready, or at the end of the lobby. Then rounds to the death, until a team is two rounds ahead.
// No fog of war: it is an arena, everyone sees everyone.
//
// The server has one map in force, the one of the 8v8 matches: every call of this room (commands, tick) runs on the
// gladiator arena for its duration (withMap), as the tutorial room does.
export class SkirmishRoom extends Room<{ state: ArenaState }> {
  // The class that a team of bots goes without in this match.
  private readonly benched = SKIRMISH_CLASSES[nextBenched++ % SKIRMISH_CLASSES.length];
  maxClients = SKIRMISH_TEAM_SIZE * 2;
  state = new ArenaState();

  // Damage and healing of the last seconds, read by the bots (see skirmishReading.ts).
  private meter = new CombatMeter();
  private combat = new CombatSystem({
    broadcast: (type, message) => {
      if (type === "combat") this.measure(message as CombatEvent);
      this.broadcast(type, message);
    },
    sendTo: (playerId, type, message) => this.clients.getById(playerId)?.send(type, message),
    announce: (type, message) => this.broadcast(type, message),
    walls: (walls) => syncWalls(this.state, walls, (id) => this.state.players.get(id)?.team ?? 0),
    summon: (caster, target, effect) => this.summons.spawn(caster, target, effect),
  });
  // The Arcanist's fire elementals (see combat/Summons.ts).
  private summons = new Summons(this.combat, {
    addState: (id, state) => this.state.players.set(id, state),
    removeState: (id) => this.state.players.delete(id),
  });
  // Built on the arena at the start of the match (its grid is the one of the map in force when it is created).
  private pathfinder: Pathfinder | null = null;
  private bots: SkirmishBot[] = [];
  // Target each team's bots strike together, kept from one reading to the next (see readTeam).
  private focus: [string | null, string | null] = [null, null];
  // The skill each player's opponents play at (0 to 1, see SKIRMISH_SKILL): sent on joining and from the lobby, kept by
  // the browser for now, so taken on trust (it only changes the bots they face).
  private skills = new Map<string, number>();
  private botCount = 0;
  private loadProgress = new Map<string, number>();
  // Players replaced by a bot (loading too long, or gone during the match): their character stays, played by the server.
  private replacedByBot = new Set<string>();
  private browsers = new Map<string, ReturnType<typeof browserFamily>>();
  private elapsedMs = 0;
  private matchStartedAt: number | null = null;
  private fightSeconds = 0;
  // Winner of each round played, and what everyone had done when the current one began.
  private rounds: number[] = [];
  private statsBefore = new Map<string, PlayerStats>();
  private humansAtStart = 0;
  // Seconds of fight in the round being played, of pause left after its last elimination, and since its preparation
  // started.
  private roundElapsed = 0;
  private roundPause = 0;
  private prepared = 0;
  private zoneDamageOwed = new Map<string, { amount: number; timer: number }>();
  private shuttingDown = false;

  messages = {
    input: (client: Client, message: unknown) =>
      this.onMap(() => {
        this.combat.setInput(client.sessionId, sanitizeInput(message), inputSeq(message));
      }),
    target: (client: Client, message: unknown) =>
      this.onMap(() => {
        const targetId = (message as { targetId?: unknown } | null)?.targetId;
        this.combat.setTarget(client.sessionId, typeof targetId === "string" ? targetId : null);
      }),
    toggleAttack: (client: Client) => this.onMap(() => this.acting && this.combat.toggleAttack(client.sessionId)),
    cast: (client: Client, message: unknown) =>
      this.onMap(() => {
        const { abilityId, aim } = (message ?? {}) as { abilityId?: unknown; aim?: unknown };
        if (typeof abilityId === "string" && this.acting) this.combat.useAbility(client.sessionId, abilityId, false, typeof aim === "number" ? aim : null);
      }),
    // Sent by clients of the 8v8 format (orders to bots, roll, performance): nothing to do with them here.
    order: () => {},
    roll: () => {},
    perf: () => {},
    bench: () => {},
    setBotClass: () => {},
    loadProgress: (client: Client, message: unknown) => {
      const progress = (message as { progress?: unknown } | null)?.progress;
      if (typeof progress !== "number" || !Number.isFinite(progress)) return;
      const percent = Math.max(0, Math.min(100, Math.floor(progress)));
      this.loadProgress.set(client.sessionId, percent);
      const entry = this.state.loading.get(client.sessionId);
      if (entry) entry.progress = percent;
    },
    selectClass: (client: Client, message: unknown) => {
      const classId = (message as { classId?: unknown } | null)?.classId;
      const player = this.state.players.get(client.sessionId);
      if (this.phase !== "classSelect" || !player || typeof classId !== "string" || !isSkirmishClass(classId, player.team)) return;
      player.classId = classId;
      this.assignBotClasses();
    },
    // Lobby: change camp, if a bot still holds a place in the other one (that bot leaves, another takes the place left).
    selectTeam: (client: Client, message: unknown) => {
      const team = (message as { team?: unknown } | null)?.team;
      const player = this.state.players.get(client.sessionId);
      if (this.phase !== "classSelect" || !player || (team !== 0 && team !== 1) || team === player.team) return;
      const bot = [...this.state.players.entries()].find(([, p]) => p.isBot && p.team === team);
      if (!bot) return;
      this.state.players.delete(bot[0]);
      const left = player.team;
      player.team = team;
      // A class this camp does not have (the Blade in Dawn): the first of the lobby.
      if (!isSkirmishClass(player.classId, team)) player.classId = SKIRMISH_CLASSES[0];
      player.ready = false;
      this.addBot(left);
      this.lobbyChanged();
    },
    // Lobby: the skill of the bots this player faces (its adaptive level, or the level picked).
    skill: (client: Client, message: unknown) => {
      if (this.phase !== "classSelect" || !this.state.players.has(client.sessionId)) return;
      this.skills.set(client.sessionId, clampSkill((message as { skill?: unknown } | null)?.skill));
    },
    // Lobby: ready or not; the match starts when every player there is ready.
    ready: (client: Client, message: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (this.phase !== "classSelect" || !player) return;
      player.ready = (message as { ready?: unknown } | null)?.ready !== false;
      this.startIfAllReady();
    },
    forceStart: () => {
      if (IS_DEV && this.phase === "classSelect") this.startLoading();
    },
  };

  private onMap<T>(fn: () => T): T {
    return withMap(SKIRMISH_MAP, fn);
  }

  private get phase(): MatchPhase {
    return this.state.phase as MatchPhase;
  }

  // The fight is on and the round is not over: abilities and attacks are taken.
  private get acting(): boolean {
    return this.phase === "fighting" && this.state.roundWinner === ROUND_RUNNING;
  }

  private get inMatch(): boolean {
    return this.phase === "preparation" || this.phase === "fighting";
  }

  // --- Lobby ---

  onAuth(client: Client, options: unknown, context: AuthContext) {
    const today = Math.floor(Date.now() / 86_400_000);
    this.browsers.set(client.sessionId, { ...browserFamily(context.headers?.get?.("user-agent")), ...visitorOf(options, today) });
    return true;
  }

  onCreate() {
    trackRoom(this.roomId, () => ({ humans: this.humans(), inMatch: this.inMatch }));
    this.state.matchSize = this.maxClients;
    this.state.teamSize = SKIRMISH_TEAM_SIZE;
    // No last stand in the 3v3 format (decided 2026-12-19): neither its damage bonus nor its announcements.
    this.combat.lastStandRule = false;
    this.state.phaseTimeLeft = LOBBY_SECONDS;
    for (const team of TEAMS) for (let i = 0; i < SKIRMISH_TEAM_SIZE; i++) this.addBot(team);
    this.assignBotClasses();
    this.setSimulationInterval((deltaMs) => this.onMap(() => this.update(deltaMs / 1000)), 1000 / TICK_RATE);
    this.setPatchRate(1000 / TICK_RATE);
  }

  // Every player still in the lobby is ready (and there is one): the match starts without waiting for the countdown.
  private startIfAllReady() {
    const humans = [...this.state.players.values()].filter((p) => !p.isBot);
    if (this.phase === "classSelect" && humans.length > 0 && humans.every((p) => p.ready)) this.startLoading();
  }

  onJoin(client: Client, options?: { name?: unknown; skill?: unknown }) {
    // A seat reserved just before the room was locked: the match has started without this player.
    if (this.phase !== "classSelect") throw new ServerError(4000, "started");
    // The camp with the fewest players (the newcomer may change it in the lobby), in the place of one of its bots.
    const team = this.humans(0) <= this.humans(1) ? 0 : 1;
    const replaced = [...this.state.players.entries()].find(([, p]) => p.isBot && p.team === team);
    if (!replaced) throw new ServerError(4000, "full");
    const player = new PlayerState();
    const wanted = cleanName(typeof options?.name === "string" ? options.name : "");
    const fallback = wanted ? "" : this.freshName();
    this.state.players.delete(replaced[0]);
    player.name = wanted ? claimName(wanted, [...this.state.players.values()]) : fallback;
    player.colorIndex = replaced[1].colorIndex;
    player.team = team;
    player.classId = SKIRMISH_CLASSES[0];
    this.state.players.set(client.sessionId, player);
    this.skills.set(client.sessionId, clampSkill(options?.skill));
    client.view = new StateView();
    client.view.add(player);
    // The newcomer gets time to choose, without ever pushing the start past the lobby's own deadline.
    const toDeadline = Math.max(0, LOBBY_SECONDS - this.elapsedMs / 1000);
    this.state.phaseTimeLeft = Math.min(Math.max(this.state.phaseTimeLeft, SKIRMISH.lobbyJoin), Math.max(toDeadline, SKIRMISH.lobbyJoin));
    this.lobbyChanged();
    telemetry("join", { room: this.roomId, mode: "3v3", ...(this.browsers.get(client.sessionId) ?? browserFamily(undefined)) });
  }

  onLeave(client: Client) {
    const id = client.sessionId;
    this.loadProgress.delete(id);
    this.browsers.delete(id);
    this.skills.delete(id);
    // Already played by a bot: the character stays.
    if (this.replacedByBot.delete(id)) return;
    const player = this.state.players.get(id);
    if (!player) return;
    if (this.inMatch) {
      // During the match, a bot takes over the character: a team does not play a round short of a fighter.
      this.onMap(() => this.handToBot(id));
    } else if (this.phase !== "ended") {
      this.state.players.delete(id);
      this.state.loading.delete(id);
      const bot = this.addBot(player.team, this.phase === "loading" ? (player.classId as ClassId) : undefined);
      if (this.phase === "loading") this.addLoadingEntry(bot);
    }
    this.lobbyChanged();
    this.startIfAllReady();
  }

  private humans(team?: number): number {
    let count = 0;
    this.state.players.forEach((p) => (count += !p.isBot && (team === undefined || p.team === team) ? 1 : 0));
    return count;
  }

  private freshName(): string {
    const taken = new Set<string>();
    this.state.players.forEach((p) => taken.add(nameKey(p.name)));
    return randomName(taken);
  }

  private addBot(team: number, classId: ClassId = SKIRMISH_CLASSES[0]): string {
    const player = new PlayerState();
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.colorIndex));
    let color = 0;
    while (used.has(color)) color++;
    player.colorIndex = color;
    player.name = this.freshName();
    player.isBot = true;
    player.team = team;
    player.classId = classId;
    const id = `bot-${++this.botCount}`;
    this.state.players.set(id, player);
    return id;
  }

  // Classes of the bots of each team, from what its players picked: the bots first take the Priest and the Arcanist
  // that none of them plays (decided 2026-12-20: each side has its Arcanist), then Guardians for the rest. A team of
  // bots only plays all the classes but one, another one from match to match (decided 2026-12-25).
  private assignBotClasses() {
    if (this.phase !== "classSelect") return;
    for (const team of TEAMS) {
      const members = [...this.state.players.values()].filter((p) => p.team === team);
      const missing: ClassId[] = members.every((p) => p.isBot)
        ? skirmishClasses(team).filter((c) => c !== this.benched)
        : (["pretre", "arcaniste"] as ClassId[]).filter((c) => !members.some((p) => !p.isBot && p.classId === c));
      for (const bot of members.filter((p) => p.isBot)) bot.classId = missing.shift() ?? "gardien";
    }
  }

  private lobbyChanged() {
    this.state.playerCount = this.humans();
    this.state.humans0 = this.humans(0);
    this.state.humans1 = this.humans(1);
    this.assignBotClasses();
  }

  // --- Phases ---

  private update(dt: number) {
    this.elapsedMs += dt * 1000;
    this.state.time = Math.round(this.elapsedMs);
    switch (this.phase) {
      case "classSelect":
        if (this.countdown(dt)) this.startLoading();
        break;
      case "loading":
        if (this.countdown(dt) || (LOADING_SECONDS - this.state.phaseTimeLeft >= LOADING_MIN_SECONDS && this.everyoneLoaded())) this.startMatch();
        break;
      case "preparation":
        this.updatePreparation(dt);
        break;
      case "fighting":
        this.updateFight(dt);
        break;
    }
    this.updateViews();
  }

  private countdown(dt: number): boolean {
    this.state.phaseTimeLeft = Math.max(0, this.state.phaseTimeLeft - dt);
    return this.state.phaseTimeLeft === 0;
  }

  private startLoading() {
    if (this.phase !== "classSelect") return;
    this.assignBotClasses();
    void this.lock();
    this.state.phase = "loading";
    this.state.phaseTimeLeft = LOADING_SECONDS;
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

  private startMatch() {
    this.matchStartedAt = this.elapsedMs;
    this.humansAtStart = this.humans();
    telemetry("match_start", { room: this.roomId, mode: "3v3", humans: this.humansAtStart, bots: this.state.players.size - this.humansAtStart });
    this.pathfinder = new Pathfinder();
    this.state.players.forEach((player, id) => {
      const classDef = skirmishClass(isSkirmishClass(player.classId, player.team) ? player.classId : SKIRMISH_CLASSES[0], player.team);
      player.classId = classDef.id;
      initVitals(player, classDef);
      const runtime = new PlayerRuntime(id, player, classDef);
      this.combat.add(runtime);
      if (player.isBot) this.bots.push(this.botBrain(runtime));
    });
    this.beginRound();
  }

  private botBrain(runtime: PlayerRuntime): SkirmishBot {
    const brain = createSkirmishBrain(runtime, this.combat, this.pathfinder!);
    brain.startZones = [startZoneOf(0, false), startZoneOf(1, false)];
    brain.setLevel(this.botLevel(runtime.state.team));
    return brain;
  }

  // The bots of a team play at the mean skill of the players they face; with none (bots only, or only allies), at
  // their best: a lone player's allies are good bots. With players on both sides, a bot is both someone's ally and
  // someone's opponent: it plays at the level of those it faces.
  private botLevel(team: number) {
    const facing = this.clients.filter((c) => {
      const player = this.state.players.get(c.sessionId);
      return !!player && !player.isBot && player.team === 1 - team;
    });
    if (facing.length === 0) return SKIRMISH_BOT_LEVELS.normal;
    const skill = facing.reduce((sum, c) => sum + (this.skills.get(c.sessionId) ?? SKIRMISH_SKILL.start), 0) / facing.length;
    return skirmishBotLevel(skill);
  }

  // A blow or a heal: counted for the reading of the bots.
  private measure(event: CombatEvent) {
    if ((event.kind === "damage" || event.kind === "heal") && event.amount) this.meter.record(event.kind, event.sourceId, event.targetId, event.amount, this.combat.now);
  }

  // A new round: everyone back in the pen of their camp, as at the first second of the match, gates down.
  private beginRound() {
    const state = this.state;
    state.round++;
    state.roundWinner = ROUND_RUNNING;
    state.roundBest = "";
    this.statsBefore = new Map([...this.combat.players.values()].map((p) => [p.id, { ...p.stats }]));
    state.phase = "preparation";
    state.shrinkRadius = 0;
    const first = state.round === 1;
    state.intro = first;
    state.gatesOpen = false;
    state.phaseTimeLeft = (first ? SKIRMISH.intro : SKIRMISH.roundTitle) + SKIRMISH.countdown;
    this.prepared = 0;
    this.roundElapsed = 0;
    this.roundPause = 0;
    this.zoneDamageOwed.clear();
    this.meter.clear();
    this.focus = [null, null];
    const index = [0, 0];
    const sizes = [0, 0];
    state.players.forEach((p) => sizes[p.team]++);
    state.players.forEach((player, id) => {
      const zone = startZoneOf(player.team, false);
      const spawn = spawnPosition(zone, index[player.team]++, sizes[player.team]);
      this.combat.resetForRound(id, spawn, startFacingOf(player.team, false));
      this.combat.setInput(id, NO_INPUT);
    });
    state.alive0 = sizes[0];
    state.alive1 = sizes[1];
    // Until the fight, everyone stays in the pen of their camp, gate up or not.
    this.combat.confine = (runtime, pos) => confineToZone(pos, startZoneOf(runtime.state.team, false));
  }

  private updatePreparation(dt: number) {
    const state = this.state;
    this.prepared += dt;
    // First round: the gates start to rise a moment after the camera has reached them; then, with the round.
    if (!state.gatesOpen && this.prepared >= (state.round === 1 ? SKIRMISH.gateDelay : 0)) state.gatesOpen = true;
    if (state.intro && state.phaseTimeLeft <= SKIRMISH.countdown) state.intro = false;
    this.updateBots(dt);
    this.combat.tick(dt);
    if (this.countdown(dt)) this.startFight();
  }

  private startFight() {
    this.state.phase = "fighting";
    this.state.phaseTimeLeft = 0;
    this.state.intro = false;
    this.state.gatesOpen = true;
    this.combat.confine = null;
    if (this.state.round === 1) {
      this.replaceUnloadedPlayers();
      this.state.loading.clear();
    }
  }

  // A player who still has not finished loading when the first fight starts is replaced by a bot and sent back home.
  private replaceUnloadedPlayers() {
    for (const client of [...this.clients]) {
      const id = client.sessionId;
      const player = this.state.players.get(id);
      if (!player || player.isBot || (this.loadProgress.get(id) ?? 0) >= 100) continue;
      this.handToBot(id);
      this.replacedByBot.add(id);
      client.send("replacedByBot");
      client.leave(CloseCode.CONSENTED);
    }
    this.lobbyChanged();
  }

  // The server plays this character from now on, under a bot's name.
  private handToBot(id: string) {
    const player = this.state.players.get(id);
    const runtime = this.combat.players.get(id);
    if (!player || !runtime || player.isBot) return;
    player.isBot = true;
    player.name = this.freshName();
    this.combat.setInput(id, NO_INPUT);
    this.bots.push(this.botBrain(runtime));
  }

  private updateBots(dt: number) {
    const visible = new Set(this.combat.players.keys());
    if (this.phase === "fighting") this.readTeams();
    for (const bot of this.bots) bot.update(dt, { phase: this.phase, players: this.combat.players, visible });
  }

  // What each team reads of the fight (two clocks, its target, the ally in danger), given to its bots.
  private readTeams() {
    const fighters: Fighter[] = [...this.combat.players.values()]
      .filter((p) => p.alive && !p.owner)
      .map((p) => ({
        id: p.id,
        team: p.state.team,
        classDef: p.classDef,
        abilities: p.classDef.abilities,
        hp: p.state.hp,
        maxHp: p.state.maxHp,
        x: p.state.x,
        z: p.state.z,
        ranged: isCaster(p),
        casting: p.state.castAbility,
        castTarget: p.castTargetId ?? null,
      }));
    const rates = this.meter.rates(this.combat.now);
    for (const team of [0, 1] as const) {
      const reading = readTeam(team, fighters, rates, this.focus[team]);
      this.focus[team] = reading.focus;
      for (const bot of this.bots) {
        if (bot.player.state.team !== team) continue;
        bot.reading = reading;
        bot.shrinkRadius = this.state.shrinkRadius;
      }
    }
  }

  private updateFight(dt: number) {
    const state = this.state;
    // The round is over: its result stays on screen, the survivors may still walk, nothing else goes on.
    if (state.roundWinner !== ROUND_RUNNING) {
      for (const bot of this.bots) this.combat.setInput(bot.player.id, NO_INPUT);
      this.combat.tickMovement(dt);
      this.roundPause -= dt;
      if (this.roundPause <= 0) this.beginRound();
      return;
    }
    this.fightSeconds += dt;
    this.roundElapsed += dt;
    this.updateGates();
    this.updateBots(dt);
    this.summons.update(dt);
    this.combat.tick(dt);
    this.updateShrink(dt);
    this.checkRound();
  }

  // The gates come down behind the fighters: as soon as nobody alive is left in a pen. Who lingers there is walked out.
  private updateGates() {
    if (!this.state.gatesOpen) return;
    const lingering = this.inPens();
    if (lingering.length === 0) return this.closeGates();
    if (this.roundElapsed < SKIRMISH.exitGrace) return;
    for (const { runtime, pen } of lingering) this.combat.escort(runtime.id, penExit(runtime.state, pen));
  }

  // The living characters still in a pen (their own or the other camp's).
  private inPens() {
    const zones = [startZoneOf(0, false), startZoneOf(1, false)];
    return [...this.combat.players.values()].flatMap((runtime) => {
      const pen = runtime.alive && !runtime.owner ? zones.find((zone) => insidePen(runtime.state, zone)) : undefined;
      return pen ? [{ runtime, pen }] : [];
    });
  }

  // Gates down: nobody walks, leaps or is thrown into a pen any more.
  private closeGates() {
    const zones = [startZoneOf(0, false), startZoneOf(1, false)];
    this.state.gatesOpen = false;
    this.combat.confine = (_runtime, pos) => zones.reduce((held, zone) => keepOutOfPen(held, zone), pos);
  }

  // Past the time of a round, the play zone shrinks to the centre: whoever stays outside loses life every second.
  private updateShrink(dt: number) {
    const late = this.roundElapsed - SKIRMISH.roundSeconds;
    if (late < 0) return;
    const radius = SKIRMISH.shrinkFrom * Math.max(0, 1 - late / SKIRMISH.shrinkSeconds);
    // Never 0 in the state: that means "no shrink" to the clients.
    this.state.shrinkRadius = Math.max(0.01, radius);
    for (const runtime of this.combat.players.values()) {
      if (!runtime.alive || Math.hypot(runtime.state.x, runtime.state.z) <= radius) {
        this.zoneDamageOwed.delete(runtime.id);
        continue;
      }
      const owed = this.zoneDamageOwed.get(runtime.id) ?? { amount: 0, timer: 0 };
      owed.amount += ((runtime.state.maxHp * SKIRMISH.shrinkDamagePercent) / 100) * dt;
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

  private checkRound() {
    const state = this.state;
    const alive = [0, 0];
    state.players.forEach((p) => (alive[p.team] += p.hp > 0 && !p.owner ? 1 : 0));
    state.alive0 = alive[0];
    state.alive1 = alive[1];
    if (alive[0] > 0 && alive[1] > 0) return;
    // The round is over: summoned units leave, ice walls melt.
    this.summons.clear();
    this.combat.clearWalls();
    const winner = alive[0] === 0 && alive[1] === 0 ? ROUND_DRAW : alive[0] > 0 ? 0 : 1;
    state.roundWinner = winner;
    state.roundBest = this.bestOfRound();
    this.rounds.push(winner);
    if (winner === 0) state.wins0++;
    if (winner === 1) state.wins1++;
    this.combat.stopActions();
    for (const runtime of this.combat.players.values()) {
      runtime.state.attacking = false;
      runtime.state.lock = "";
      runtime.state.queuedAbility = "";
    }
    state.shrinkRadius = 0;
    const matchWinner = skirmishWinner(state.wins0, state.wins1);
    if (matchWinner >= 0) return this.endMatch(matchWinner);
    // (A survivor still in a pen: its gate stays up, a closed one would push it into the gate.)
    if (this.inPens().length === 0) this.closeGates();
    this.roundPause = SKIRMISH.roundEnd;
  }

  private bestOfRound(): string {
    const fighters = [...this.combat.players.values()].filter((p) => !p.owner);
    return bestPlayer(fighters.map((p) => ({ id: p.id, ...statsSince(p.stats, this.statsBefore.get(p.id) ?? emptyStats()) }))) ?? "";
  }

  private endMatch(winner: number) {
    const state = this.state;
    state.phase = "ended";
    state.winner = winner;
    state.phaseTimeLeft = 0;
    this.clock.setTimeout(() => this.disconnect(), ENDED_ROOM_LIFETIME_MS);
    this.broadcast("summary", this.summary(winner));
    // Experience: more for the winners. The total is kept by each player's browser for now (no account yet).
    for (const client of this.clients) {
      const player = state.players.get(client.sessionId);
      if (!player || player.isBot) continue;
      const won = player.team === winner;
      const event: XpEvent = { gained: skirmishXp(won), won };
      client.send("xp", event);
    }
    telemetry("match_end", {
      room: this.roomId,
      mode: "3v3",
      winner,
      rounds: state.round,
      seconds: this.matchStartedAt === null ? 0 : Math.round((this.elapsedMs - this.matchStartedAt) / 1000),
      humans_start: this.humansAtStart,
      reason: "fin",
    });
  }

  private summary(winner: number): MatchSummary {
    const players = [...this.combat.players.values()].map((p) => ({
      id: p.id,
      name: p.state.name,
      team: p.state.team,
      classId: p.state.classId,
      alive: p.alive,
      ...p.stats,
    }));
    const lastKill = this.combat.lastKill;
    return {
      seconds: Math.round(this.fightSeconds),
      players,
      heroId: pickHero(players, winner),
      finalKill: lastKill && lastKill.time === this.combat.now ? lastKill.event : null,
      rounds: this.rounds,
    };
  }

  // Lobby: each player sees their own team (the classes of the other one stay hidden); from the loading on, everyone.
  private updateViews() {
    const lobby = this.phase === "classSelect";
    for (const client of this.clients) {
      const self = this.state.players.get(client.sessionId);
      const view = client.view;
      if (!self || !view) continue;
      this.state.players.forEach((p) => {
        const shown = !lobby || p.team === self.team;
        if (shown && !view.has(p)) view.add(p);
        else if (!shown && view.has(p)) view.remove(p);
      });
    }
  }

  onBeforeShutdown() {
    this.shuttingDown = true;
    super.onBeforeShutdown();
  }

  onUncaughtException(error: RoomException, methodName: RoomMethodName) {
    const cause = error.cause ?? error;
    if (cause instanceof ServerError) return;
    reportError(cause, `salle3v3:${methodName}`);
  }

  onDispose() {
    untrackRoom(this.roomId);
    if (this.matchStartedAt !== null && this.phase !== "ended") {
      telemetry("match_end", {
        room: this.roomId,
        mode: "3v3",
        winner: null,
        reason: this.shuttingDown ? "arret" : "abandon",
        seconds: Math.round((this.elapsedMs - this.matchStartedAt) / 1000),
        humans_start: this.humansAtStart,
      });
    }
  }
}
