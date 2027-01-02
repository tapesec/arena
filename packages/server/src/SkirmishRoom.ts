import { CloseCode, Room, ServerError, matchMaker, type AuthContext, type Client, type RoomException, type RoomMethodName } from "colyseus";
import { StateView } from "@colyseus/schema";
import {
  LOADING_DURATION,
  CHAT_PHRASES,
  MAX_WATCHERS,
  cleanChatText,
  maskInsults,
  type ChatMessage,
  cleanPartyCode,
  cleanPassword,
  NO_INPUT,
  ROUND_DRAW,
  ROUND_RUNNING,
  SKIRMISH, shopSeconds,
  SKIRMISH_SKILL,
  clampSkill,
  SKIRMISH_CLASSES,
  skirmishClasses,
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
  skirmishClass,
  barKey,
  cleanBars,
  drawBotBars,
  readBar,
  writeBar,
  type SkirmishBars,
  skirmishWinner,
  skirmishXp,
  spawnPosition,
  startFacingOf,
  startZoneOf,
  statsSince,
  type ClassId,
  type MatchPhase,
  type MoveInput,
  readAim,
  type MatchSummary,
  type PlayerStats,
  type XpEvent,
  type CombatEvent,
  type KillEvent,
  type ShopSlot,
  type Position,
  SHOP,
  SHOP_SLOTS,
  earn,
  buyItem,
  roundIncome,
  shopItem,
} from "@arena/shared";
import { isRanged } from "./bots/BotBrain";
import { SKIRMISH_BOT_LEVELS, createSkirmishBrain, skirmishBotLevel, type SkirmishBot } from "./bots/skirmishBots";
import { CombatMeter, readTeam, type Fighter } from "./bots/skirmishReading";
import { Pathfinder } from "./bots/Pathfinder";
import { announcements } from "./announcements";
import { CombatSystem } from "./CombatSystem";
import { Summons } from "./combat/Summons";
import { syncDynamites, syncPeels, syncTornadoes, syncTraps, syncShelters, syncSmokes, syncWalls } from "./combat/walls";
import { reportError } from "./errorReporting";
import { claimName, nameKey, randomName } from "./names";
import { addressOf } from "./address";
import { CLOSED_AFTER_MS, PARTY_PLACES, cleanToken, findParty, newPassword, openParty, type Member, type Party } from "./party";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { envNumber } from "./settings";
import { ArenaState, EntrantState, LoadingState, PartyMemberState, PlayerState, PurseState, WatcherState } from "./state";
import { isRobot, visitorEvent } from "./robots";
import { ACTIVE_PLAYER_ACTIONS, browserFamily, entryOf, trackRoom, untrackRoom, visitOf, visitorOf } from "./telemetry";

const IS_DEV = process.env.NODE_ENV !== "production";
// Durations that tests and local runs can shorten (seconds).
const LOBBY_SECONDS = envNumber("SKIRMISH_LOBBY", SKIRMISH.lobby);
const LOADING_SECONDS = envNumber("LOADING_DURATION", LOADING_DURATION);
// The loading screen stays at least this long, even if everyone had finished in the lobby.
const LOADING_MIN_SECONDS = 2;
// Private room: a request to trade places nobody answers is dropped after this delay.
const SWAP_ASKED_MS = 20_000;
// After a refusal, the same player cannot be asked again for a while (they are told meanwhile).
const SWAP_REFUSED_MS = 10_000;
// The host does nothing for this long while someone is ready: that player becomes the host.
const HOST_IDLE_MS = 60_000;
// A finished match closes its room after this delay if the players have not left by themselves.
const ENDED_ROOM_LIFETIME_MS = 2 * 60 * 1000;
// A seat held by Colyseus and not taken is lost after this delay (its default).
const SEAT_SECONDS = 15;
// Chat: this many messages in a row, then one each time this delay has passed.
const CHAT_BURST = 4;
const CHAT_EVERY_MS = 2000;
const TEAMS = [0, 1] as const;
// Refusal while a room is being opened: answered over HTTP, so an HTTP status (Colyseus fails on any other).
const REFUSED = 409;

// The classes a team of bots can go without (it has three places): every way to leave out as many as it takes. Each camp has
// its own, for the classes it is alone to have. Each new room moves on to the next, from one drawn when the server starts.
export function benches(classes: readonly ClassId[], out = Math.max(0, classes.length - SKIRMISH_TEAM_SIZE)): ClassId[][] {
  if (out === 0) return [[]];
  return classes.flatMap((first, i) => benches(classes.slice(i + 1), out - 1).map((rest) => [first, ...rest]));
}
let nextBenched = Math.floor(Math.random() * 1000);

// The skill a browser sends: adaptive, and the fixed level picked in the lobby (anything but a number: auto).
function readSkill(sent: unknown): { skill: number; fixed: number | null } {
  const { skill, fixed } = (sent ?? {}) as { skill?: unknown; fixed?: unknown };
  return { skill: clampSkill(skill), fixed: typeof fixed === "number" && Number.isFinite(fixed) ? clampSkill(fixed) : null };
}

// The 3v3 format (see shared/skirmish.ts): one room, one match. It opens with two teams of bots; each player who
// arrives takes the place of a bot, picks a camp (team 0: Dawn, team 1: Dusk) and a class, and the match starts when
// every player there is ready, or at the end of the lobby. Then rounds to the death, until a team has won four, with the
// shop before each (see shared/shop.ts).
// No fog of war: it is an arena, everyone sees everyone.
export class SkirmishRoom extends Room<{ state: ArenaState }> {
  // The classes that a team of bots goes without in this match.
  private readonly bench = nextBenched++;
  maxClients = SKIRMISH_TEAM_SIZE * 2;
  state = new ArenaState();

  // Damage and healing of the last seconds, read by the bots (see skirmishReading.ts).
  private meter = new CombatMeter();
  private combat = new CombatSystem({
    broadcast: (type, message) => {
      if (type === "combat") this.measure(message as CombatEvent);
      if (type === "kill") this.payKill(message as KillEvent);
      this.broadcast(type, message);
    },
    sendTo: (playerId, type, message) => this.clients.getById(playerId)?.send(type, message),
    walls: (walls) => syncWalls(this.state, walls),
    shelters: (shelters) => syncShelters(this.state, shelters),
    smokes: (smokes) => syncSmokes(this.state, smokes),
    dynamites: (dynamites) => syncDynamites(this.state, dynamites),
    traps: (traps) => syncTraps(this.state, traps),
    tornadoes: (tornadoes) => syncTornadoes(this.state, tornadoes),
    peels: (peels) => syncPeels(this.state, peels),
    ballista: (caster, at, effect) => this.summons.setUpBallista(caster, at, effect),
    specter: (caster, dead, effect) => this.summons.raiseSpecter(caster, dead, effect),
    golem: (caster, target) => this.summons.raiseGolem(caster, target),
    summon: (caster, target, effect) => this.summons.spawn(caster, target, effect),
    idol: (caster, effect, abilityId) => this.summons.plant(caster, effect, abilityId),
    mirror: (caster, effect) => this.summons.mirror(caster, effect),
    placeMirror: (caster, at, effect) => this.summons.placeMirror(caster, at, effect),
  });
  // The Arcanist's fire elementals (see combat/Summons.ts).
  private summons = new Summons(this.combat, {
    addState: (id, state) => this.state.players.set(id, state),
    removeState: (id) => this.state.players.delete(id),
  });
  // Built on the arena at the start of the match.
  private pathfinder: Pathfinder | null = null;
  private bots: SkirmishBot[] = [];
  // Target each team's bots strike together, kept from one reading to the next (see readTeam).
  private focus: [string | null, string | null] = [null, null];
  // The adaptive skill of each player (0 to 1, see SKIRMISH_SKILL) and the fixed level they picked, if any (null: auto):
  // sent on joining and from the lobby, kept by the browser for now, so taken on trust (it only changes the bots).
  private skills = new Map<string, { skill: number; fixed: number | null }>();
  // The skill all the bots play at, on both sides (see updateBotSkill); null: no player yet, the bots at their best.
  private botSkill: number | null = null;
  // The bars each player composed, for all classes: the one of the class they play is in the state (see updateBars).
  private bars = new Map<string, SkirmishBars>();
  // The bars its bots play in this match, by class and camp: drawn once, so that the lobby never changes them.
  private readonly botBars = drawBotBars();
  private botCount = 0;
  private loadProgress = new Map<string, number>();
  // Players replaced by a bot (loading too long, or gone during the match): their character stays, played by the server.
  private replacedByBot = new Set<string>();
  private browsers = new Map<string, ReturnType<typeof browserFamily>>();
  // What each player did in the match (abilities, auto attack, targets), and who is moving: see reportPlayer.
  private actions = new Map<string, number>();
  private moving = new Set<string>();
  // When those who came in during the match took their place (elapsedMs).
  private arrivedAt = new Map<string, number>();
  private elapsedMs = 0;
  private matchStartedAt: number | null = null;
  private fightSeconds = 0;
  // Winner of each round played, and what everyone had done when the current one began.
  private rounds: number[] = [];
  private statsBefore = new Map<string, PlayerStats>();
  private humansAtStart = 0;
  // Nobody but robots in this match (see robots.ts): its events are written apart too.
  private robotMatch = false;
  // Rounds lost in a row by each team, and when each bot goes to the shop (seconds of preparation).
  private losses = [0, 0];
  private botShopAt = new Map<string, number>();
  // Seconds of fight in the round being played, of pause left after its last elimination, and since its preparation
  // started.
  private roundElapsed = 0;
  private roundPause = 0;
  private prepared = 0;
  private zoneDamageOwed = new Map<string, { amount: number; timer: number }>();
  private shuttingDown = false;
  // Private room (see party.ts): what lasts from one match to the next, and the token of each client. The host starts the
  // match, there is no countdown.
  private party: Party | null = null;
  private tokens = new Map<string, string>();
  private addresses = new Map<string, string>();
  // Robots among the clients (see robots.ts): their events are written apart. Kept after they leave: on the end screen,
  // their character stays.
  private robots = new Set<string>();
  // Since when someone ready waits for the host to start (ms).
  private waitingSince: number | null = null;
  private waitedFor: Member | null = null;
  // Fixed level of the bots of a private room, picked by its leader when the match starts (null: auto).
  private partyLevel: number | null = null;
  // Requests to trade places, by the number of the member who asks.
  private swaps = new Map<string, { to: string; until: number }>();
  // Members on their way from this lobby to the match being played: they keep their place in the party.
  private entering = new Set<string>();
  // Token of those who watch from the stands.
  private watcherTokens = new Map<string, string>();
  // Seats in the stands held and not taken yet, by token: they count, and asking again gives the same one.
  private heldSeats = new Map<string, { seat: ReturnType<typeof matchMaker.reserveSeatFor>; until: number }>();
  // Until when a member may still come from the lobby.
  private expectedUntil = 0;
  private abandoned = false;
  // Chat: when each member (by token) will have all their messages again.
  private chatFullAt = new Map<string, number>();
  // And the refusals just received.
  private refusals = new Map<string, { by: string; until: number }>();

  messages = {
    input: (client: Client, message: unknown) => {
      const input = sanitizeInput(message);
      this.combat.setInput(client.sessionId, input, inputSeq(message));
      // Inputs come in continuously: only the start of a move counts.
      const moves = input.up || input.down || input.left || input.right;
      if (!moves) this.moving.delete(client.sessionId);
      else if (!this.moving.has(client.sessionId)) {
        this.moving.add(client.sessionId);
        this.countAction(client.sessionId);
      }
    },
    target: (client: Client, message: unknown) => {
      const targetId = (message as { targetId?: unknown } | null)?.targetId;
      this.combat.setTarget(client.sessionId, typeof targetId === "string" ? targetId : null);
      if (typeof targetId === "string") this.countAction(client.sessionId);
    },
    attack: (client: Client) => this.attack(client),
    // (Its name before 2027-01-02: a page left open since then still sends it.)
    toggleAttack: (client: Client) => this.attack(client),
    cast: (client: Client, message: unknown) => {
      const { abilityId } = (message ?? {}) as { abilityId?: unknown };
      if (typeof abilityId !== "string" || !this.acting) return;
      this.combat.useAbility(client.sessionId, abilityId, false, readAim(message));
      this.countAction(client.sessionId);
    },
    // Shop: buys an object, for good.
    buy: (client: Client, message: unknown) => {
      const item = shopItem((message as { item?: unknown } | null)?.item);
      const purse = this.state.purses.get(client.sessionId);
      if (!item || !purse || !this.state.shop) return;
      if (!buyItem(purse, item)) return;
      // (Still shopping after all.)
      purse.ready = false;
      this.countAction(client.sessionId);
    },
    shopReady: (client: Client, message: unknown) => {
      const purse = this.state.purses.get(client.sessionId);
      if (purse && this.state.shop) purse.ready = (message as { ready?: unknown } | null)?.ready !== false;
    },
    // During the fight: the potion, or the crowd (at: where it throws; its player may be dead).
    useItem: (client: Client, message: unknown) => {
      const { slot, at } = (message ?? {}) as { slot?: unknown; at?: unknown };
      if (slot !== "potion" && slot !== "crowd") return;
      const { x, z } = (at ?? {}) as { x?: unknown; z?: unknown };
      const spot = typeof x === "number" && typeof z === "number" && Number.isFinite(x) && Number.isFinite(z) ? { x, z } : undefined;
      if (this.spend(client.sessionId, slot, spot)) this.countAction(client.sessionId);
    },
    // No longer sent. A tab still open on an older version sends them, and Colyseus disconnects a client whose message
    // has no handler.
    perf: () => {},
    bench: () => {},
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
      this.updateBars();
      this.touch(client);
      this.assignBotClasses();
    },
    // Lobby: the bars this player composed, each time one changes (what is not valid is left out).
    bars: (client: Client, message: unknown) => {
      if (this.phase !== "classSelect" || !this.state.players.has(client.sessionId)) return;
      this.bars.set(client.sessionId, cleanBars((message as { bars?: unknown } | null)?.bars));
      this.updateBars();
      this.touch(client);
    },
    // Lobby: change camp, if a bot still holds a place in the other one (that bot leaves, another takes the place left).
    selectTeam: (client: Client, message: unknown) => {
      const team = (message as { team?: unknown } | null)?.team;
      const player = this.state.players.get(client.sessionId);
      if (this.phase !== "classSelect" || !player || (team !== 0 && team !== 1) || team === player.team) return;
      const bot = [...this.state.players.entries()].find(([, p]) => p.isBot && p.team === team);
      // (Private room: the bot may be holding the place of a member who comes back.)
      if (!bot || (this.party && this.party.count(team) >= SKIRMISH_TEAM_SIZE)) return;
      this.touch(client);
      this.state.players.delete(bot[0]);
      const left = player.team;
      player.team = team;
      // A class this camp does not have (the Blade in Dawn): the first of the lobby.
      if (!isSkirmishClass(player.classId, team)) player.classId = SKIRMISH_CLASSES[0];
      player.ready = false;
      this.addBot(left);
      this.lobbyChanged();
    },
    // Lobby: the adaptive skill of this player, and the level of the bots they picked.
    skill: (client: Client, message: unknown) => {
      if (this.phase !== "classSelect" || !this.state.players.has(client.sessionId)) return;
      // (In a private room, only the level picked by its leader counts: see updateBotSkill.)
      this.skills.set(client.sessionId, readSkill(message));
    },
    // Lobby: ready or not; the match starts when every player there is ready.
    ready: (client: Client, message: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (this.phase !== "classSelect" || !player) return;
      player.ready = (message as { ready?: unknown } | null)?.ready !== false;
      this.touch(client);
      this.startIfAllReady();
    },
    // Private room: its leader starts the match, whether or not everyone is ready, once the one before is over.
    launch: (client: Client) => {
      if (this.party && !this.party.match && this.leads(client)) this.startLoading();
    },
    // Private room: ask a player of the other camp, full, to trade places (id: their number; "": never mind). One request
    // at a time.
    askSwap: (client: Client, message: unknown) => {
      const self = this.memberOf(client);
      if (!self || this.phase !== "classSelect") return;
      const id = (message as { id?: unknown } | null)?.id;
      this.touch(client);
      this.swaps.delete(self.id);
      const other = this.memberById(id);
      this.pruneSwaps();
      if (other && this.canSwap(self, other) && this.refusals.get(self.id)?.by !== other.id) {
        // Each wants the place of the other.
        if (this.swaps.get(other.id)?.to === self.id) this.swapPlaces(self, other);
        else this.swaps.set(self.id, { to: other.id, until: this.elapsedMs + SWAP_ASKED_MS });
      }
      this.syncParty();
    },
    // Private room: the answer to the member who asked (id: their number).
    answerSwap: (client: Client, message: unknown) => {
      const self = this.memberOf(client);
      if (!self || this.phase !== "classSelect") return;
      const { id, accept } = (message ?? {}) as { id?: unknown; accept?: unknown };
      this.pruneSwaps();
      const other = this.memberById(id);
      if (!other || this.swaps.get(other.id)?.to !== self.id) return;
      this.swaps.delete(other.id);
      if (accept === true) this.swapPlaces(self, other);
      else this.refusals.set(other.id, { by: self.id, until: this.elapsedMs + SWAP_REFUSED_MS });
      this.syncParty();
    },
    // Private room: its host (not who stands in for them) has it announced on Discord, or takes the announcement away.
    announce: (client: Client, message: unknown) => {
      if (!this.party || this.phase !== "classSelect" || this.party.host !== this.memberOf(client)) return;
      if ((message as { on?: unknown } | null)?.on === true) announcements.open(this.party);
      else void announcements.close(this.party);
      this.syncParty();
    },
    // Sent from time to time by a player who moves or touches something: they are there.
    active: (client: Client) => this.touch(client),
    // Its host opens the room to all, or asks for a password (theirs, or one drawn here).
    access: (client: Client, message: unknown) => {
      if (!this.party || this.phase !== "classSelect" || this.party.host !== this.memberOf(client)) return;
      this.touch(client);
      const { locked, password } = (message ?? {}) as { locked?: unknown; password?: unknown };
      this.party.password = locked === true ? cleanPassword(password) || this.party.password || newPassword() : "";
      this.syncParty();
    },
    // Its host turns a member out, wherever they are.
    kick: (client: Client, message: unknown) => {
      const { party } = this;
      const member = this.memberById((message as { id?: unknown } | null)?.id);
      if (!party || !member || this.phase !== "classSelect" || party.host !== this.memberOf(client) || member === party.host) return;
      party.kick(member, Date.now());
      this.expel(member.token);
      party.match?.expel(member.token);
      this.syncParty();
    },
    // Lobby: a message to those there, or to one's camp only (a sentence of the list goes where the list says).
    chat: (client: Client, message: unknown) => {
      const member = this.memberOf(client);
      const player = this.state.players.get(client.sessionId);
      if (!member || !player || this.phase !== "classSelect") return;
      const { text, phrase, team } = (message ?? {}) as { text?: unknown; phrase?: unknown; team?: unknown };
      const ready = CHAT_PHRASES.find((p) => p.id === phrase);
      const written = ready ? "" : maskInsults(cleanChatText(text));
      if (!ready && !written) return;
      const now = Date.now();
      const fullAt = Math.max(now, this.chatFullAt.get(member.token) ?? 0) + CHAT_EVERY_MS;
      if (fullAt - now > CHAT_BURST * CHAT_EVERY_MS) return client.send("chatSlow");
      this.chatFullAt.set(member.token, fullAt);
      this.touch(client);
      const sent: ChatMessage = { from: member.id, name: player.name, camp: player.team, team: ready ? ready.team : team === true, ...(ready ? { phrase: ready.id } : { text: written }) };
      for (const other of this.clients) {
        const reader = this.memberOf(other) && this.state.players.get(other.sessionId);
        if (reader && (!sent.team || reader.team === player.team)) other.send("chat", sent);
      }
    },
    // Private room: go into the match being played, in the place of a bot, with the camp and the class picked here.
    enterMatch: async (client: Client) => {
      const id = client.sessionId;
      const member = this.memberOf(client);
      const match = this.party?.match;
      if (!member || !match || this.phase !== "classSelect" || this.entering.has(id)) return;
      this.entering.add(id);
      this.updatePartyLobby();
      try {
        const seat = await match.reserve({ code: this.party!.code, token: member.token, name: member.name, ...this.skillOptions(id), visitor: this.visitorFields(id), ...visitOf(this.browsers.get(id)) });
        client.send("matchSeat", seat);
        // (Still here after the seat has expired: they may ask again.)
        this.clock.setTimeout(() => this.entering.delete(id), SEAT_SECONDS * 1000);
      } catch {
        // The match has just ended: the lobby says so.
        this.entering.delete(id);
      }
    },
    forceStart: () => {
      if (IS_DEV && this.phase === "classSelect") this.startLoading();
    },
  };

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
    this.addresses.set(client.sessionId, addressOf(context.headers?.get?.("x-forwarded-for"), context.ip));
    if (isRobot(context.headers?.get?.("x-forwarded-for"), typeof context.ip === "string" ? context.ip : undefined, context.headers?.get?.("user-agent"))) this.robots.add(client.sessionId);
    this.browsers.set(client.sessionId, { ...browserFamily(context.headers?.get?.("user-agent")), ...visitorOf(options, today), ...visitOf(options) });
    return true;
  }

  // A private room (PartyRoom, below): never decided by what the client sends.
  protected readonly isPrivate: boolean = false;

  // code, token: of the player who opens a private room.
  onCreate(options?: { code?: unknown; token?: unknown }) {
    if (this.isPrivate) this.joinParty(options?.code, options?.token);
    trackRoom(this.roomId, () => ({ humans: Math.max(0, this.humans() + this.state.entrants.size - this.robotsPlaying()), inMatch: this.inMatch }));
    this.state.phaseTimeLeft = LOBBY_SECONDS;
    for (const team of TEAMS) for (let i = 0; i < SKIRMISH_TEAM_SIZE; i++) this.addBot(team);
    this.assignBotClasses();
    this.setSimulationInterval((deltaMs) => this.update(deltaMs / 1000), 1000 / TICK_RATE);
    this.setPatchRate(1000 / TICK_RATE);
  }

  // This room prepares the next match of a party.
  private joinParty(rawCode: unknown, rawToken: unknown) {
    const code = cleanPartyCode(rawCode);
    const token = cleanToken(rawToken);
    if (!code || !token) throw new ServerError(REFUSED, "badLink");
    const party = openParty(code);
    const refusal = party.refusal(token, Date.now());
    if (refusal) throw new ServerError(REFUSED, refusal);
    // Its lobby is open but took no one more: it is full.
    if (party.lobbyId !== null) throw new ServerError(REFUSED, "full");
    party.lobbyId = this.roomId;
    this.party = party;
    this.state.party = code;
    // The six places are the party's to give (see admit). Colyseus must not lock the room before: a member whose old
    // connection is not known to be dead yet would find it closed.
    this.maxClients = PARTY_PLACES * 2;
  }

  private leads(client: Client): boolean {
    const leader = this.party?.leader();
    return !!leader && leader.token === this.tokens.get(client.sessionId);
  }

  // This player is there. (A tab from before "active" existed shows it by what it does in the lobby.)
  private touch(client: Client) {
    const member = this.memberOf(client);
    if (member) this.party!.touch(member, Date.now());
  }

  private memberOf(client: Client): Member | undefined {
    return this.party?.members.get(this.tokens.get(client.sessionId) ?? "");
  }

  private memberById(id: unknown): Member | undefined {
    return [...(this.party?.members.values() ?? [])].find((m) => m.id === id);
  }

  private sessionOf(member: Member): string {
    return [...member.sessions].find(([, roomId]) => roomId === this.roomId)?.[0] ?? "";
  }

  // Both in this lobby, in opposite camps, and no free place in the other one (it would be taken at once, see selectTeam).
  private canSwap(from: Member, to: Member): boolean {
    const [a, b] = [from, to].map((m) => this.state.players.get(this.sessionOf(m)));
    return !!a && !!b && a.team !== b.team && this.party!.count(to.team) >= SKIRMISH_TEAM_SIZE;
  }

  private swapPlaces(one: Member, other: Member) {
    const players = [one, other].map((m) => this.state.players.get(this.sessionOf(m)));
    const [a, b] = players;
    if (!a || !b) return;
    for (const { id } of [one, other]) {
      this.swaps.delete(id);
      this.refusals.delete(id);
    }
    [a.team, b.team] = [b.team, a.team];
    for (const player of [a, b]) {
      if (!isSkirmishClass(player.classId, player.team)) player.classId = SKIRMISH_CLASSES[0];
      player.ready = false;
    }
    this.lobbyChanged();
  }

  // Requests without an answer, or that make no sense any more (someone left, changed camp, a place is free).
  private pruneSwaps() {
    for (const [id, { until }] of [...this.refusals]) if (this.elapsedMs >= until) this.refusals.delete(id);
    for (const [id, { to, until }] of [...this.swaps]) {
      const [from, other] = [this.memberById(id), this.memberById(to)];
      if (this.phase !== "classSelect" || this.elapsedMs >= until || !from || !other || !this.canSwap(from, other)) this.swaps.delete(id);
    }
  }

  // What the members see of their party.
  private syncParty() {
    const { party, state } = this;
    if (!party) return;
    party.sweep(Date.now());
    this.pruneSwaps();
    const leader = party.leader();
    const shown = new Set<string>();
    for (const member of party.members.values()) {
      shown.add(member.id);
      let entry = state.partyMembers.get(member.id);
      if (!entry) state.partyMembers.set(member.id, (entry = new PartyMemberState()));
      const session = this.sessionOf(member);
      entry.name = member.name;
      entry.team = Math.max(0, member.team);
      entry.session = session;
      entry.ready = !!state.players.get(session)?.ready;
      entry.leader = member === leader;
      entry.place = party.placeOf(member);
      entry.asks = this.swaps.get(member.id)?.to ?? "";
      entry.refusedBy = this.refusals.get(member.id)?.by ?? "";
    }
    for (const id of [...state.partyMembers.keys()]) if (!shown.has(id)) state.partyMembers.delete(id);
    [state.partyWins0, state.partyWins1] = party.wins;
    state.partyAnnounce = announcements.stateOf(party);
    state.partyPassword = this.phase === "classSelect" ? party.password : "";
    state.partyHost = party.host?.id ?? "";
    const running = party.match?.score();
    state.partyRound = running ? Math.max(1, running.round) : 0;
    state.partyRoundWins0 = running?.wins0 ?? 0;
    state.partyRoundWins1 = running?.wins1 ?? 0;
  }

  // The match of the party is over (or its room is closed): the next one can start.
  private releaseParty() {
    if (this.party?.match?.roomId === this.roomId) {
      this.party.match = null;
      this.party.activeAt = Date.now();
    }
    if (this.party?.lobbyId === this.roomId) this.party.lobbyId = null;
  }

  // Every player still in the lobby is ready (and there is one): the match starts without waiting for the countdown.
  private startIfAllReady() {
    if (this.party) return;
    const humans = [...this.state.players.values()].filter((p) => !p.isBot);
    if (this.phase === "classSelect" && humans.length > 0 && humans.every((p) => p.ready)) this.startLoading();
  }

  onJoin(client: Client, options?: { from?: unknown; name?: unknown; skill?: unknown; fixed?: unknown; code?: unknown; token?: unknown; watch?: unknown }) {
    // (Only from a seat held by watchRoom: the room of a match is closed to everything else.)
    if (this.party && this.phase !== "classSelect" && options?.watch === true) return this.receiveWatcher(client, options);
    if (this.phase !== "classSelect") return this.receiveEntrant(client, options);
    const token = this.party ? this.admit(options) : null;
    const known = token ? this.party?.members.get(token) : undefined;
    const botOf = (camp: number) => [...this.state.players.entries()].find(([, p]) => p.isBot && p.team === camp);
    // The camp with the fewest players (the newcomer may change it in the lobby), in the place of one of its bots. A member
    // of a private room finds the camp and the class of the match before again.
    const taken = (camp: number) => (this.party ? this.party.count(camp) : this.humans(camp));
    const smallest = taken(0) <= taken(1) ? 0 : 1;
    const team = known && known.team >= 0 && botOf(known.team) ? known.team : smallest;
    const replaced = botOf(team);
    if (!replaced) throw new ServerError(4000, "full");
    const player = new PlayerState();
    const wanted = cleanName(typeof options?.name === "string" ? options.name : "");
    const fallback = wanted ? "" : this.freshName();
    this.state.players.delete(replaced[0]);
    player.name = wanted ? claimName(wanted, [...this.state.players.values()]) : fallback;
    player.colorIndex = replaced[1].colorIndex;
    player.team = team;
    player.classId = known && isSkirmishClass(known.classId, team) ? known.classId : SKIRMISH_CLASSES[0];
    this.state.players.set(client.sessionId, player);
    if (this.party && token) {
      this.tokens.set(client.sessionId, token);
      this.party.enter(token, client.sessionId, this.roomId, this.addresses.get(client.sessionId));
    }
    this.skills.set(client.sessionId, readSkill(options));
    client.view = new StateView();
    client.view.add(player);
    // The newcomer gets time to choose, without ever pushing the start past the lobby's own deadline.
    const toDeadline = Math.max(0, LOBBY_SECONDS - this.elapsedMs / 1000);
    this.state.phaseTimeLeft = Math.min(Math.max(this.state.phaseTimeLeft, SKIRMISH.lobbyJoin), Math.max(toDeadline, SKIRMISH.lobbyJoin));
    this.lobbyChanged();
    // (results: this server tells what becomes of each player, see reportPlayer; read by scripts/retention.ts.)
    visitorEvent(this.robots.has(client.sessionId), "join", { room: this.roomId, mode: "3v3", results: 1, from: entryOf(options), private: !!this.party, ...(this.browsers.get(client.sessionId) ?? browserFamily(undefined)) });
  }

  // The match is on. In a private room, a member takes the place of a bot when the next round begins, once their arena is
  // loaded (see seatEntrants); until then, they watch.
  private receiveEntrant(client: Client, options?: { skill?: unknown; fixed?: unknown; code?: unknown; token?: unknown }) {
    const member = this.party?.members.get(cleanToken(options?.token) ?? "");
    // (Anyone else: a seat reserved just before the room was locked, the match has started without them.)
    if (!this.party || !member || member.team < 0 || this.phase === "ended") throw new ServerError(4000, "started");
    const token = this.admit(options);
    const waiting = [...this.state.entrants.values()].filter((e) => e.team === member.team).length;
    if (this.botsOf(member.team).length <= waiting) throw new ServerError(4000, "started");
    const entrant = new EntrantState();
    Object.assign(entrant, { name: member.name, team: member.team, classId: member.classId, bar: member.bar });
    this.state.entrants.set(client.sessionId, entrant);
    this.tokens.set(client.sessionId, token);
    this.party.enter(token, client.sessionId, this.roomId, this.addresses.get(client.sessionId));
    this.skills.set(client.sessionId, readSkill(options));
    client.view = new StateView();
  }

  // Someone who only watches: a seat in the stands, the same for everyone.
  private receiveWatcher(client: Client, options: { name?: unknown; token?: unknown }) {
    const token = cleanToken(options.token);
    if (!token || this.phase === "ended") throw new ServerError(4000, "ended");
    // (Removed by the host since the seat was given.)
    if (this.party!.isKicked(token, this.addresses.get(client.sessionId) ?? "")) throw new ServerError(4000, "kicked");
    // Already there (page reloaded, second tab): the last one in takes over.
    for (const other of this.clients.filter((c) => this.watcherTokens.get(c.sessionId) === token)) {
      this.dropWatcher(other.sessionId);
      other.send("elsewhere");
      other.leave(CloseCode.CONSENTED);
    }
    this.heldSeats.delete(token);
    if (this.state.watchers.size >= MAX_WATCHERS) throw new ServerError(4000, "full");
    const taken = new Set([...this.state.watchers.values()].map((w) => w.place));
    const watcher = new WatcherState();
    watcher.name = cleanName(typeof options.name === "string" ? options.name : "");
    while (taken.has(watcher.place)) watcher.place++;
    this.state.watchers.set(client.sessionId, watcher);
    this.watcherTokens.set(client.sessionId, token);
    client.view = new StateView();
    visitorEvent(this.robots.has(client.sessionId), "watch", { room: this.roomId, mode: "3v3", watchers: this.state.watchers.size, ...(this.browsers.get(client.sessionId) ?? browserFamily(undefined)) });
  }

  private holdWatcherSeat(token: string, name: string, reserve: (options: Record<string, unknown>) => ReturnType<typeof matchMaker.reserveSeatFor>) {
    const now = Date.now();
    for (const [key, held] of this.heldSeats) if (now >= held.until) this.heldSeats.delete(key);
    const held = this.heldSeats.get(token);
    if (held) return held.seat;
    // (Someone already there takes their own place again.)
    const there = new Set([...this.watcherTokens.values(), ...this.heldSeats.keys()]);
    if (!there.has(token) && there.size >= MAX_WATCHERS) return null;
    const seat = reserve({ token, name, watch: true });
    this.heldSeats.set(token, { seat, until: now + SEAT_SECONDS * 1000 });
    seat.catch(() => this.heldSeats.delete(token));
    return seat;
  }

  // Nobody plays any more: the match does not go on for those who watch. (Without them, the room closes by itself.)
  private closeIfAbandoned() {
    if (!this.party || this.abandoned || this.watcherTokens.size === 0 || this.tokens.size > 0 || Date.now() < this.expectedUntil) return;
    this.abandoned = true;
    this.releaseParty();
    this.broadcast("abandoned");
    void this.disconnect();
  }

  private dropWatcher(id: string) {
    this.state.watchers.delete(id);
    this.watcherTokens.delete(id);
  }

  private botsOf(team: number): [string, PlayerState][] {
    return [...this.state.players.entries()].filter(([, p]) => p.isBot && !p.owner && p.team === team);
  }

  // A round begins: those who wait, and have loaded the arena, each take the place of a bot of their camp.
  private seatEntrants() {
    let seated = false;
    for (const [id, { name, team, classId, bar }] of [...this.state.entrants]) {
      if ((this.loadProgress.get(id) ?? 0) < 100) continue;
      const bots = this.botsOf(team);
      // The bot of the same class; otherwise the team keeps its Priest and its Arcanist if it can.
      const bot = bots.find(([, p]) => p.classId === classId) ?? bots.find(([, p]) => p.classId !== "pretre" && p.classId !== "arcaniste") ?? bots[0];
      if (!bot) continue;
      const [botId, { colorIndex }] = bot;
      this.combat.remove(botId);
      this.bots = this.bots.filter((b) => b.player.id !== botId);
      this.state.players.delete(botId);
      this.state.loading.delete(botId);
      this.state.entrants.delete(id);
      // (With what the bot had bought.)
      const purse = this.state.purses.get(botId);
      this.state.purses.delete(botId);
      if (purse) this.state.purses.set(id, Object.assign(new PurseState(), purse.toJSON()));
      const player = new PlayerState();
      const classDef = skirmishClass(isSkirmishClass(classId, team) ? classId : SKIRMISH_CLASSES[0], team, readBar(bar));
      Object.assign(player, { name: claimName(name, [...this.state.players.values()]), colorIndex, team, classId: classDef.id, bar });
      initVitals(player, classDef);
      this.state.players.set(id, player);
      this.combat.add(new PlayerRuntime(id, player, classDef));
      this.arrivedAt.set(id, this.elapsedMs);
      seated = true;
      visitorEvent(this.robots.has(id), "enter_match", { room: this.roomId, mode: "3v3", round: this.state.round });
    }
    if (!seated) return;
    this.lobbyChanged();
  }

  // Private room: whether this player may take a place; returns their token.
  private admit(options: { code?: unknown; token?: unknown } | undefined): string {
    const party = this.party!;
    const token = cleanToken(options?.token);
    // (The code is asked again: a room can also be reached without it.)
    if (!token || cleanPartyCode(options?.code) !== party.code) throw new ServerError(4000, "badLink");
    const refusal = party.refusal(token, Date.now());
    if (refusal) throw new ServerError(4000, refusal);
    // Already in this room (page reloaded, second tab): the last one in takes over.
    for (const client of this.clients.filter((c) => this.tokens.get(c.sessionId) === token)) {
      if (this.phase === "classSelect") this.dropFromLobby(client.sessionId);
      else if (this.phase === "loading") {
        this.reportPlayer(client.sessionId, "parti_chargement");
        this.dropFromLoading(client.sessionId);
      }
      else {
        this.reportPlayer(client.sessionId, "parti");
        this.handToBot(client.sessionId);
      }
      this.state.entrants.delete(client.sessionId);
      this.tokens.delete(client.sessionId);
      party.leave(token, client.sessionId, true, Date.now());
      client.send("elsewhere");
      client.leave(CloseCode.CONSENTED);
    }
    return token;
  }

  // The place of a player who leaves the lobby goes to a bot.
  private dropFromLobby(id: string) {
    const player = this.state.players.get(id);
    if (!player) return;
    this.state.players.delete(id);
    this.addBot(player.team);
  }

  // The same on the loading screen: the bot keeps the class.
  private dropFromLoading(id: string) {
    const player = this.state.players.get(id);
    if (!player) return;
    this.state.players.delete(id);
    this.state.loading.delete(id);
    const botId = this.addBot(player.team, player.classId as ClassId);
    this.giveBotBar(this.state.players.get(botId)!);
    this.addLoadingEntry(botId);
  }

  onLeave(client: Client, code?: number) {
    const id = client.sessionId;
    // (Before what is known of them is forgotten.)
    if (this.inMatch || this.phase === "loading") this.reportPlayer(id, this.shuttingDown ? "arret" : this.inMatch ? "parti" : "parti_chargement");
    const token = this.tokens.get(id);
    this.tokens.delete(id);
    if (token) {
      // Leaving on purpose frees the place at once. Not from the end screen ("Play again" goes through there), nor after
      // too long a loading.
      const keep = code !== CloseCode.CONSENTED || this.phase === "ended" || this.replacedByBot.has(id) || this.entering.has(id);
      this.party?.leave(token, id, keep, Date.now());
    }
    this.entering.delete(id);
    this.state.entrants.delete(id);
    this.dropWatcher(id);
    this.loadProgress.delete(id);
    this.browsers.delete(id);
    this.actions.delete(id);
    this.moving.delete(id);
    this.arrivedAt.delete(id);
    this.addresses.delete(id);
    this.skills.delete(id);
    this.bars.delete(id);
    // Already played by a bot: the character stays.
    if (this.replacedByBot.delete(id)) return;
    const player = this.state.players.get(id);
    if (!player) return;
    if (this.inMatch) {
      // During the match, a bot takes over the character: a team does not play a round short of a fighter.
      this.handToBot(id);
    } else if (this.phase === "loading") {
      this.dropFromLoading(id);
    } else if (this.phase !== "ended") {
      this.dropFromLobby(id);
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
  // bots only plays three of the classes, others from match to match (decided 2026-12-25).
  private assignBotClasses() {
    if (this.phase !== "classSelect") return;
    for (const team of TEAMS) {
      const members = [...this.state.players.values()].filter((p) => p.team === team);
      const missing: ClassId[] = members.every((p) => p.isBot)
        ? skirmishClasses(team).filter((c) => !this.benchedOf(team).includes(c))
        : (["pretre", "arcaniste"] as ClassId[]).filter((c) => !members.some((p) => !p.isBot && p.classId === c));
      for (const bot of members.filter((p) => p.isBot)) {
        bot.classId = missing.shift() ?? "gardien";
        this.giveBotBar(bot);
      }
    }
  }

  private benchedOf(team: number): ClassId[] {
    const all = benches(skirmishClasses(team));
    return all[this.bench % all.length];
  }

  private giveBotBar(bot: PlayerState) {
    bot.bar = writeBar(this.botBars[barKey(bot.classId, bot.team)]);
  }

  // The bar of each player follows their class and their camp (those of the bots: see assignBotClasses).
  private updateBars() {
    if (this.phase !== "classSelect") return;
    this.state.players.forEach((player, id) => {
      if (!player.isBot) player.bar = writeBar(this.bars.get(id)?.[barKey(player.classId, player.team)]);
    });
  }

  private lobbyChanged() {
    this.updateBars();
    this.state.humans0 = this.humans(0);
    this.state.humans1 = this.humans(1);
    this.assignBotClasses();
    if (this.party && this.phase === "classSelect") this.updatePartyLobby();
  }

  // --- Phases ---

  private update(dt: number) {
    this.elapsedMs += dt * 1000;
    this.state.time = Math.round(this.elapsedMs);
    switch (this.phase) {
      case "classSelect":
        if (this.party) {
          this.watchIdle(Date.now());
          this.updatePartyLobby();
        } else if (this.countdown(dt)) this.startLoading();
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
    if (this.inMatch || this.phase === "loading") this.closeIfAbandoned();
    this.updateViews();
  }

  // Private room: everyone connected here with this token leaves, the stands included. (From the lobby, at once: a connection that no longer
  // answers takes a while to close, and the place would stay taken.)
  private expel(token: string, why = "kicked") {
    for (const client of this.clients.filter((c) => (this.tokens.get(c.sessionId) ?? this.watcherTokens.get(c.sessionId)) === token)) {
      if (this.phase === "classSelect") {
        this.dropFromLobby(client.sessionId);
        this.tokens.delete(client.sessionId);
        this.party!.leave(token, client.sessionId, false, Date.now());
        this.lobbyChanged();
      }
      client.send(why);
      client.leave(CloseCode.CONSENTED);
    }
  }

  // A lobby nobody touches does not stay open for ever, and a host who is not there does not keep the others waiting.
  private watchIdle(now: number) {
    const party = this.party!;
    if (party.match) {
      this.waitingSince = null;
      party.activeAt = now;
      return;
    }
    if (now - party.activeAt >= CLOSED_AFTER_MS) {
      for (const token of new Set(this.tokens.values())) this.expel(token, "idle");
      return;
    }
    const leader = party.leader();
    // Someone else decides now: they have their own minute.
    if (leader !== this.waitedFor) this.waitingSince = null;
    this.waitedFor = leader;
    const next = [...party.members.values()].find((m) => m !== leader && this.state.players.get(this.sessionOf(m))?.ready);
    if (!leader || !next) this.waitingSince = null;
    else {
      this.waitingSince ??= now;
      if (now - Math.max(leader.activeAt, this.waitingSince) < HOST_IDLE_MS) return;
      this.waitingSince = null;
      party.handOver(next, now);
    }
  }

  private updatePartyLobby() {
    // What each member picked, for the next match.
    for (const [id, token] of this.tokens) {
      const player = this.state.players.get(id);
      const member = this.party!.members.get(token);
      if (player && member) Object.assign(member, { name: player.name, team: player.team, classId: player.classId, bar: player.bar });
    }
    this.syncParty();
  }

  private countdown(dt: number): boolean {
    this.state.phaseTimeLeft = Math.max(0, this.state.phaseTimeLeft - dt);
    return this.state.phaseTimeLeft === 0;
  }

  private startLoading() {
    if (this.phase !== "classSelect") return;
    this.assignBotClasses();
    void this.lock();
    if (this.party) {
      this.swaps.clear();
      this.updatePartyLobby();
      // Calls back those who wait on another tab.
      this.broadcast("launch");
      const leader = this.clients.find((c) => this.leads(c));
      this.partyLevel = (leader && this.skills.get(leader.sessionId)?.fixed) ?? null;
      this.state.botsAuto = this.partyLevel === null;
      this.party.lobbyId = null;
      // From now on some may only watch: the state no longer says how to come in.
      this.state.party = "-";
      this.state.partyPassword = "";
      // (Twice the stands: a page reloaded holds a second seat for a moment. Players always have room.)
      this.maxClients = PARTY_PLACES * 2 + MAX_WATCHERS * 2;
      const seat = (options: Record<string, unknown>) => matchMaker.reserveSeatFor({ roomId: this.roomId, name: this.roomName, processId: matchMaker.processId } as Parameters<typeof matchMaker.reserveSeatFor>[0], options);
      this.party.match = {
        roomId: this.roomId,
        score: () => ({ round: this.state.round, wins0: this.state.wins0, wins1: this.state.wins1 }),
        expel: (token) => this.expel(token),
        reserve: (options) => {
          this.expectedUntil = Date.now() + SEAT_SECONDS * 1000;
          return seat(options);
        },
        watch: ({ token, name }) => this.holdWatcherSeat(token, name, seat),
      };
    }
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
    this.pathfinder = new Pathfinder();
    this.state.players.forEach((player, id) => {
      const classDef = skirmishClass(isSkirmishClass(player.classId, player.team) ? player.classId : SKIRMISH_CLASSES[0], player.team, readBar(player.bar));
      player.classId = classDef.id;
      initVitals(player, classDef);
      const runtime = new PlayerRuntime(id, player, classDef);
      this.combat.add(runtime);
      this.state.purses.set(id, Object.assign(new PurseState(), { money: SHOP.money.start }));
      if (player.isBot) this.bots.push(this.botBrain(runtime));
    });
    this.beginRound();
    // (After it: some may have come in while the others were loading.)
    this.humansAtStart = this.humans();
    this.robotMatch = this.humansAtStart > 0 && this.robotsPlaying() >= this.humansAtStart;
    visitorEvent(this.robotMatch, "match_start", { room: this.roomId, mode: "3v3", private: !!this.party, humans: this.humansAtStart, bots: this.state.players.size - this.humansAtStart });
  }

  private botBrain(runtime: PlayerRuntime): SkirmishBot {
    const brain = createSkirmishBrain(runtime, this.combat, this.pathfinder!);
    brain.setLevel(this.botLevel());
    brain.purse = this.state.purses.get(runtime.id) ?? null;
    brain.useItem = (slot, at) => this.spend(runtime.id, slot, at);
    return brain;
  }

  // All the bots play at the same level, allies and opponents alike (decided 2027-01-02): the one picked by the leader of
  // the room, or else the mean skill of the players of both sides. With bots only, at their best.
  private botLevel() {
    return this.botSkill === null ? SKIRMISH_BOT_LEVELS.normal : skirmishBotLevel(this.botSkill);
  }

  // At the start of each round: players may have come or gone. (A bot that takes over during a round plays at the level
  // of the others; with no player left, the bots keep theirs.)
  private updateBotSkill() {
    const players = this.clients.filter((c) => this.state.players.get(c.sessionId)?.isBot === false).map((c) => this.skills.get(c.sessionId));
    if (players.length === 0) return;
    const wanted = (p: (typeof players)[number]) => (this.party ? null : p?.fixed) ?? p?.skill ?? SKIRMISH_SKILL.start;
    const skill = this.partyLevel ?? players.reduce((sum, p) => sum + wanted(p), 0) / players.length;
    if (skill === this.botSkill) return;
    this.botSkill = skill;
    for (const bot of this.bots) bot.setLevel(this.botLevel());
  }

  // What a player says of their skill, as they would send it themselves: for their seat in the match.
  private skillOptions(id: string) {
    const known = this.skills.get(id);
    return known && { skill: known.skill, fixed: known.fixed };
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
    this.seatEntrants();
    this.updateBotSkill();
    this.statsBefore = new Map([...this.combat.players.values()].map((p) => [p.id, { ...p.stats }]));
    state.phase = "preparation";
    state.shrinkRadius = 0;
    const first = state.round === 1;
    state.intro = first;
    state.gatesOpen = false;
    state.shop = !first;
    state.phaseTimeLeft = (first ? SKIRMISH.intro : SKIRMISH.shopEnter + shopSeconds(state.round)) + SKIRMISH.countdown;
    state.purses.forEach((purse) => {
      purse.ready = false;
      purse.earned = 0;
    });
    // (Not all at once, and early enough for their teammates to see it.)
    this.botShopAt = new Map(this.bots.map((b) => [b.player.id, SKIRMISH.shopEnter + 1 + Math.random() * 4]));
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
      const zone = startZoneOf(player.team);
      const spawn = spawnPosition(zone, index[player.team]++, sizes[player.team]);
      this.combat.resetForRound(id, spawn, startFacingOf(player.team));
      this.combat.setInput(id, NO_INPUT);
    });
    // Until the fight, everyone stays in the pen of their camp, gate up or not.
    this.combat.confine = (runtime, pos) => confineToZone(pos, startZoneOf(runtime.state.team));
  }

  private updatePreparation(dt: number) {
    const state = this.state;
    this.prepared += dt;
    if (state.shop) this.botsShop();
    if (!state.gatesOpen && (state.phaseTimeLeft <= SKIRMISH.countdown || (state.shop && this.everyoneShopped()))) {
      // The gates rise during the countdown.
      state.phaseTimeLeft = Math.min(state.phaseTimeLeft, SKIRMISH.countdown);
      state.intro = false;
      state.shop = false;
      state.gatesOpen = true;
      this.wearJewels();
    }
    this.updateBots(dt);
    this.combat.tick(dt);
    if (this.countdown(dt)) this.startFight();
  }

  // --- Shop ---

  private botsShop() {
    for (const bot of this.bots) {
      const { id, state } = bot.player;
      if (this.prepared < (this.botShopAt.get(id) ?? 0)) continue;
      this.botShopAt.set(id, Infinity);
      bot.shop([...this.state.players.values()].filter((p) => p.team !== state.team && !p.owner));
    }
  }

  // Every player is done (with none, the bots take their time).
  private everyoneShopped(): boolean {
    const humans = [...this.state.players.entries()].filter(([, p]) => !p.isBot);
    if (!humans.length || !humans.every(([id]) => this.state.purses.get(id)?.ready)) return false;
    // (The bots that had not bought yet do so now.)
    for (const [id, at] of this.botShopAt) if (Number.isFinite(at)) this.botShopAt.set(id, 0);
    this.botsShop();
    return true;
  }

  private wearJewels() {
    for (const runtime of this.combat.players.values()) runtime.jewel = this.state.purses.get(runtime.id)?.jewel ?? "";
  }

  // True if the object of this slot was used: it is gone.
  private spend(id: string, slot: ShopSlot, at?: Position): boolean {
    const purse = this.state.purses.get(id);
    if (!this.acting || !purse?.[slot]) return false;
    const item = purse[slot];
    if (slot === "potion" && !this.combat.drink(id, item)) return false;
    if (slot === "crowd" && (!at || !this.combat.throwFromCrowd(id, item as "stone" | "banana", at))) return false;
    if (slot === "jewel") return false;
    purse[slot] = "";
    return true;
  }

  private pay(team: number, gain: number) {
    this.state.purses.forEach((purse, id) => {
      if (this.state.players.get(id)?.team !== team) return;
      const before = purse.money;
      purse.money = earn(before, gain);
      purse.earned += purse.money - before;
    });
  }

  private payKill({ victimTeam }: KillEvent) {
    this.pay(1 - victimTeam, SHOP.money.kill);
  }

  // The round is over: money for both teams, more after several losses in a row, and the fallen lose what they had bought.
  private settleRound(winner: number) {
    for (const team of TEAMS) {
      // (A draw pays as a first loss, and breaks no series.)
      if (winner !== ROUND_DRAW) this.losses[team] = winner === team ? 0 : this.losses[team] + 1;
      this.pay(team, roundIncome(winner === ROUND_DRAW ? 1 : this.losses[team]));
    }
    this.state.purses.forEach((purse, id) => {
      if (this.combat.players.get(id)?.alive) return;
      for (const slot of SHOP_SLOTS) purse[slot] = "";
    });
  }

  private startFight() {
    this.state.phase = "fighting";
    this.state.phaseTimeLeft = 0;
    this.state.intro = false;
    this.state.shop = false;
    this.state.gatesOpen = true;
    this.combat.confine = null;
    if (this.state.round === 1) {
      this.replaceUnloadedPlayers();
      this.updateBotSkill();
      this.state.loading.clear();
    }
  }

  // A player who still has not finished loading when the first fight starts is replaced by a bot and sent back home.
  private replaceUnloadedPlayers() {
    for (const client of [...this.clients]) {
      const id = client.sessionId;
      const player = this.state.players.get(id);
      if (!player || player.isBot || (this.loadProgress.get(id) ?? 0) >= 100) continue;
      this.reportPlayer(id, "chargement");
      this.handToBot(id);
      this.replacedByBot.add(id);
      client.send("replacedByBot");
      client.leave(CloseCode.CONSENTED);
    }
    this.lobbyChanged();
  }

  // Robots holding a character, or about to (not those who only watch).
  private robotsPlaying(): number {
    return [...this.robots].filter((id) => this.state.entrants.has(id) || this.state.players.get(id)?.isBot === false).length;
  }

  // The visitor as the browser sent it (see visitorOf), for the seat of a member in the match: the options of a seat
  // are the only ones its room sees.
  private visitorFields(id: string): { id: string; since: number; src: string } | undefined {
    const known = this.browsers.get(id) as { visitor?: string; since?: number; src?: string } | undefined;
    return known?.visitor ? { id: known.visitor, since: known.since!, src: known.src! } : undefined;
  }

  private attack(client: Client) {
    if (!this.acting) return;
    this.combat.attack(client.sessionId);
    this.countAction(client.sessionId);
  }

  private countAction(id: string) {
    if (this.inMatch) this.actions.set(id, (this.actions.get(id) ?? 0) + 1);
  }

  // What became of a human player, from the loading screen on: at the end of the match, or when a bot takes over their
  // character (they left, before or after the match started, loaded for too long, the server stopped). Once per player: a bot is not reported. Read by npm run retention and the
  // CloudWatch dashboard, which know these French values of "left".
  private reportPlayer(id: string, left: "fin" | "parti" | "parti_chargement" | "chargement" | "arret") {
    const player = this.state.players.get(id);
    if (!player || player.isBot) return;
    const from = this.arrivedAt.get(id) ?? this.matchStartedAt ?? this.elapsedMs;
    const actions = this.actions.get(id) ?? 0;
    visitorEvent(this.robots.has(id), "player_result", {
      room: this.roomId,
      mode: "3v3",
      private: !!this.party,
      class: player.classId,
      team: player.team,
      // Round being played when they left (the last one, at the end of the match); 0: still loading.
      round: this.state.round,
      actions,
      // 1 or 0, not true or false: compared as is by the metric filters and Logs Insights.
      active: actions >= ACTIVE_PLAYER_ACTIONS ? 1 : 0,
      seconds: Math.round((this.elapsedMs - from) / 1000),
      won: left === "fin" ? player.team === this.state.winner : null,
      left,
      ...(this.browsers.get(id) ?? browserFamily(undefined)),
    });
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
    if (this.phase === "fighting") this.readTeams();
    for (const bot of this.bots) bot.update(dt, { phase: this.phase, players: this.combat.players });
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
        ranged: isRanged(p),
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
    const zones = [startZoneOf(0), startZoneOf(1)];
    return [...this.combat.players.values()].flatMap((runtime) => {
      const pen = runtime.alive && !runtime.owner ? zones.find((zone) => insidePen(runtime.state, zone)) : undefined;
      return pen ? [{ runtime, pen }] : [];
    });
  }

  // Gates down: nobody walks, leaps or is thrown into a pen any more.
  private closeGates() {
    const zones = [startZoneOf(0), startZoneOf(1)];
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
    this.settleRound(winner);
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
    if (this.party) {
      this.party.wins[winner]++;
      this.releaseParty();
      this.syncParty();
    }
    this.clock.setTimeout(() => this.disconnect(), ENDED_ROOM_LIFETIME_MS);
    this.broadcast("summary", this.summary());
    // Experience: more for the winners. The total is kept by each player's browser for now (no account yet).
    for (const client of this.clients) {
      const player = state.players.get(client.sessionId);
      if (!player || player.isBot) continue;
      const won = player.team === winner;
      const event: XpEvent = { gained: skirmishXp(won), won, auto: this.state.botsAuto };
      client.send("xp", event);
      this.reportPlayer(client.sessionId, "fin");
    }
    visitorEvent(this.robotMatch, "match_end", {
      room: this.roomId,
      mode: "3v3",
      winner,
      rounds: state.round,
      seconds: this.matchStartedAt === null ? 0 : Math.round((this.elapsedMs - this.matchStartedAt) / 1000),
      humans_start: this.humansAtStart,
      reason: "fin",
    });
  }

  private summary(): MatchSummary {
    const players = [...this.combat.players.values()].map((p) => ({
      id: p.id,
      name: p.state.name,
      team: p.state.team,
      classId: p.state.classId,
      alive: p.alive,
      ...p.stats,
    }));
    return {
      seconds: Math.round(this.fightSeconds),
      players,
      rounds: this.rounds,
    };
  }

  // Lobby: each player sees their own team (the classes of the other one stay hidden); from the loading on, everyone.
  private updateViews() {
    const lobby = this.phase === "classSelect";
    for (const client of this.clients) {
      const self = this.state.players.get(client.sessionId);
      const view = client.view;
      if (!view || (lobby && !self)) continue;
      this.state.players.forEach((p) => {
        const shown = !lobby || p.team === self?.team;
        if (shown && !view.has(p)) view.add(p);
        else if (!shown && view.has(p)) view.remove(p);
      });
      // What the other team bought shows when the gates rise.
      const team = self?.team ?? this.state.entrants.get(client.sessionId)?.team;
      const secret = this.phase === "preparation" && !this.state.gatesOpen;
      this.state.purses.forEach((purse, id) => {
        const shown = !secret || this.state.players.get(id)?.team === team;
        if (shown && !view.has(purse)) view.add(purse);
        else if (!shown && view.has(purse)) view.remove(purse);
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
    this.releaseParty();
    if (this.matchStartedAt !== null && this.phase !== "ended") {
      visitorEvent(this.robotMatch, "match_end", {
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

// The same between friends (see party.ts).
export class PartyRoom extends SkirmishRoom {
  protected override readonly isPrivate = true;

  // Before a seat is reserved: without a code, Colyseus would offer any private room. (Returns true, nothing else: with
  // anything else, Colyseus skips the onAuth of the instance.)
  static async onAuth(_token: string, options: { code?: unknown; token?: unknown } | undefined, context?: AuthContext) {
    const code = cleanPartyCode(options?.code);
    const token = cleanToken(options?.token);
    if (!code || code !== options?.code || !token) throw new ServerError(REFUSED, "badLink");
    const address = addressOf(context?.headers?.get?.("x-forwarded-for"), context?.ip);
    if (findParty(code)?.refusal(token, Date.now(), address) === "kicked") throw new ServerError(REFUSED, "kicked");
    return true;
  }
}

// Number of a move input, for the client's prediction (undefined: missing or invalid).
function inputSeq(message: unknown): number | undefined {
  const seq = (message as { seq?: unknown } | null)?.seq;
  return typeof seq === "number" && Number.isInteger(seq) && seq >= 0 && seq <= 0xffffffff ? seq : undefined;
}

// Ne jamais faire confiance au client : on reconstruit un input propre.
function sanitizeInput(message: unknown): MoveInput {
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
