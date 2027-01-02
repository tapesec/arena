import type { Client } from "@colyseus/sdk";
import { create } from "zustand";
import type { Word } from "./game/commentary";
import type { Wounds } from "./game/wounds";
import { currentLanguage, setLanguage as applyLanguage, type Language } from "./i18n";
import { type Purse, type ShopItemId,  CHAT_KEPT, type ChatMessage, type ChatPhrase, barKey, type SentSkill, clampSkill, cleanBars, cleanName, defaultPlayerName, getAbility, getClass, isSkirmishClass, isSkirmishDifficulty, nextSkill, skirmishClass, starterAbilities, type SkirmishBars, validBar, type SkirmishDifficulty, type ClassDef, type ClassId, type EffectKind, type MatchPhase, type MatchSummary, type PartyAnnounce, type PartyPlace, type RelativePosition, type XpEvent } from "@arena/shared";
import type { Entry } from "./network";
import { partyInAddress, showPartyInAddress } from "./party";
import { readItem, writeItem } from "./storage";

// Pont entre le jeu et React : seules les infos utiles à l'interface passent ici,
// et uniquement quand elles changent, jamais à chaque frame.
// replaced : un bot a pris la place du joueur, qui n'avait pas fini de charger au début du combat.
// elsewhere: another tab took this place in it. lost: connection lost in
// a private room (lobby or match).
export type ConnectionStatus = "connecting" | "connected" | "waiting" | "error" | "replaced" | PartyLeft;
// Out of the room without having asked for it.
export const PARTY_LEFT = ["elsewhere", "lost", "kicked", "idle"] as const;
export type PartyLeft = (typeof PARTY_LEFT)[number];
export const isPartyLeft = (status: string): status is PartyLeft => (PARTY_LEFT as readonly string[]).includes(status);

export interface CastFrame {
  abilityName: string;
  progress: number; // entre 0 et 1
  // Number of the cast: the same one going back was set back by a hit.
  seq: number;
}

export interface EffectFrame {
  kind: EffectKind;
  // Secondes restantes (au dixième), ou null pour un effet permanent.
  remaining: number | null;
  // Durée totale, ou null pour un effet permanent.
  duration: number | null;
  // Celui qui l'a posé : identifiant (clé d'affichage, un Renouveau par Prêtre) et nom (infobulle).
  sourceId: string;
  source: string;
  // How many of them (bleeds), for the number on the icon.
  count?: number;
}

interface UnitFrame {
  name: string;
  isBot: boolean;
  hp: number;
  maxHp: number;
  // Greatest life taken off for a while (Consumption).
  lostHp: number;
  cast: CastFrame | null;
  effects: EffectFrame[];
}

export interface SelfFrame extends UnitFrame {
  id: string;
  classId: ClassId | "";
  attacking: boolean;
  // It is on, but holds itself back for now (see attackHeld in @arena/shared).
  attackHeld: boolean;
  // Chant du Barde en cours (id de la compétence, "" si aucun).
  song: string;
  // Technique de mêlée en attente du prochain coup d'arme ("" si aucune).
  queuedAbility: string;
  // Technique qui a porté au dernier coup d'arme : le combo qui la suit peut partir ("" si aucune).
  comboAbility: string;
  // Number of the block that opened its reactive technique (Riposte), 0 when there is none.
  blockOpen: number;
  // When the image it can go back to (Mirror Image) appeared (performance.now()), 0 when there is none.
  image: number;
  // Le Gardien fonce sur sa cible (Charge).
  charging: boolean;
  // One of her mirrors stands (the Mirage).
  mirror: boolean;
  // How many of his traps are laid (the Nightrunner).
  traps: number;
  // One of his team's pillars stands at hand (the Builder's Heavy Blow brings it down).
  pillar: boolean;
  // How far the dead one Raise the Dead would take is (m), -1 when nobody is dead.
  dead: number;
}

export interface TargetFrame extends UnitFrame {
  classId: ClassId | "";
  isSelf: boolean;
  isAlly: boolean;
  distance: number;
  // The same rounded up: at most a range only when really within it.
  distanceUp: number;
  inMeleeRange: boolean;
  inLineOfSight: boolean;
  // A smoke hides it from us (the Nightrunner's Smoke Bomb).
  smoked: boolean;
  // Où se trouve le joueur par rapport à la cible : devant, sur son flanc, dans son dos.
  position: RelativePosition;
}

// 3v3 format: the round being played, the rounds won by one's team and by the other, the result of the round once it
// is over (null while it is played), and whether the camera is showing the gates.
export interface RoundFrame {
  number: number;
  mine: number;
  theirs: number;
  result: "won" | "lost" | "draw" | null;
  // Best player of the round just over, both teams together (null: nobody did anything).
  // (name: "" for a bot.)
  best: { name: string; classId: string; ally: boolean } | null;
  intro: boolean;
  shrinking: boolean;
  // The gates have risen: the countdown.
  gatesOpen: boolean;
}

// What one holds from the shop (see shared/shop.ts). earned: in the round just over.
// potionUse, crowdUse: what the object would do now, in the fight (see buildShop).
export type ItemUse = "now" | "useless" | "";
export interface PurseFrame extends Purse {
  potionUse: ItemUse;
  crowdUse: ItemUse;
  ready: boolean;
  earned: number;
}

// The crowd has just thrown something, for whom.
export interface CrowdSideFrame {
  item: "stone" | "banana";
  classId: string;
  camp: number;
  mine: boolean;
  ally: boolean;
  seq: number;
}

// A private room (see server/src/party.ts), seen by its members.
export interface PartyMemberFrame {
  id: string;
  name: string;
  team: number;
  ready: boolean;
  leader: boolean;
  isSelf: boolean;
  place: PartyPlace;
  // Its player in the lobby (teammates have the same id), "" if they are not there.
  session: string;
  // Id of the member of the other camp they ask to trade places with, or "".
  asks: string;
  // Id of the one who has just refused.
  refusedBy: string;
}

export interface PartyFrame {
  code: string;
  members: PartyMemberFrame[];
  // One decides here: starts the match, sets the level of the bots.
  leading: boolean;
  // Its announcement on Discord.
  announce: PartyAnnounce;
  // Asked of those who come from the list ("": open to all).
  password: string;
  // One is its host (leading: or stands in for them), the only one who may ask for it.
  hosting: boolean;
  // Matches won by the Dawn and by the Dusk since the room opened.
  wins: [number, number];
  // The match still being played while the next one is prepared.
  running: { round: number; wins: [number, number] } | null;
}

// The room one watches from the stands: its number in the list, and its code for who came with the link.
export interface Watching {
  id?: string;
  code?: string;
}

export type MatchSeat = Parameters<Client["consumeSeatReservation"]>[0];

export interface MatchFrame {
  // Private room (absent: public match).
  party?: PartyFrame;
  phase: MatchPhase;
  // Secondes restantes dans la phase, arrondies.
  timeLeft: number;
  team: number;
  // Its camp (0: Dawn, 1: Dusk): that of its team.
  camp: number;
  winner: number;
  // Private room, come during the match: one takes the place of a bot at the next round, and watches meanwhile.
  entering?: { classId: string };
  // One only watches, from the stands (team, camp: Dawn, on the left).
  watching?: boolean;
  // The bots follow the skill of the players (false: the host picked their level).
  botsAuto: boolean;
  // 3v3 format: players of each team in the lobby, and the rounds.
  humans?: [number, number];
  round?: RoundFrame;
  purse?: PurseFrame;
  // The shop is open, for us: seconds left, and what the merchant advises.
  shop?: { left: number; advised: ShopItemId | null };
}

// Membre de la fenêtre de groupe : soi (en premier, F1), puis ses coéquipiers (F2 à F8).
export interface GroupMemberFrame {
  id: string;
  isSelf: boolean;
  name: string;
  isBot: boolean;
  classId: ClassId | "";
  hp: number;
  maxHp: number;
  // Greatest life taken off for a while (Consumption).
  lostHp: number;
  // Nom du sort en cours d'incantation, ou null.
  casting: string | null;
  effects: EffectFrame[];
  // Bought in the shop, as far as we know.
  bought: string[];
  // À portée de sort et en vue : utile pour savoir qui l'on peut soigner.
  inRange: boolean;
  isTarget: boolean;
}

// Membre de son équipe, affiché pendant le choix des classes.
export interface TeammateFrame {
  id: string;
  name: string;
  classId: ClassId | "";
  isSelf: boolean;
  isBot: boolean;
  // 3v3 lobby: ready to start.
  ready: boolean;
  // The bar they composed (null: the starter one).
  bar: string[] | null;
}

// Joueur sur l'écran de chargement (adversaires compris, sans leur classe).
export interface LoadingFrame {
  id: string;
  name: string;
  team: number;
  isBot: boolean;
  isSelf: boolean;
  // En pourcentage.
  progress: number;
}

// Commandes que l'interface peut envoyer au serveur, fournies par le jeu une fois connecté.
// n: its number, from the first one this page received. at: when (ms).
export interface ChatLine extends ChatMessage {
  n: number;
  at: number;
}
let chatCount = 0;

export interface GameActions {
  selectClass: (classId: ClassId) => void;
  // 3v3 lobby: change camp, say one is ready (or not any more).
  selectTeam: (team: number) => void;
  setReady: (ready: boolean) => void;
  // Private room, for the one who leads it: start the match.
  launch: () => void;
  // Private room, for its host: announce it on Discord, or not any more.
  announce: (on: boolean) => void;
  // Its host only: who may come in (password "": one drawn by the server), and a member turned out.
  setAccess: (locked: boolean, password?: string) => void;
  kick: (memberId: string) => void;
  // Lobby: a message to all, or to one's camp only.
  chat: (message: { text: string; team: boolean } | { phrase: ChatPhrase }) => void;
  // Private room: go into the match being played, in the place of a bot.
  enterMatch: () => void;
  // Private room: ask a player of the other camp to trade places (null: never mind), and answer such a request.
  askSwap: (memberId: string | null) => void;
  answerSwap: (memberId: string, accept: boolean) => void;
  // 3v3 lobby: what sets the level of the bots (see SKIRMISH_SKILL).
  setSkill: (skill: SentSkill) => void;
  // 3v3 lobby: the bars this player composed.
  setBars: (bars: SkirmishBars) => void;
  forceStart: () => void;
  // Shop: buy, for good; no longer shopping. In the fight: drink one's potion, or aim what the crowd throws.
  buy: (item: ShopItemId) => void;
  shopReady: (ready: boolean) => void;
  drink: () => void;
  aimCrowd: () => void;
  // Cibler un joueur (clic dans la fenêtre de groupe).
  selectTarget: (playerId: string) => void;
  // Se cibler soi-même (clic sur son propre cadre, comme F1).
  selectSelf: () => void;
  // Lancer une compétence (clic sur la barre d'action).
  castAbility: (abilityId: string) => void;
  // Aiming an aimed ability with the thumb (the Ice Wall, see TouchActionPad): pressed, dragged (px from where it
  // pressed), lifted (cast, or given up).
  // ("crowd": what the crowd throws.)
  aimStart: (abilityId: string) => void;
  // (abilityId: the button it comes from. Another finger may have begun another aim since: then it changes nothing.)
  aimDrag: (abilityId: string, dx: number, dy: number) => void;
  aimEnd: (abilityId: string, cast: boolean) => void;
  // The auto attack (R, or its slot).
  attack: () => void;
  // Its button under the thumb (see TouchActionPad): pressed, dragged (px from where it was pressed) to point at an enemy,
  // lifted (or given up).
  attackStart: () => void;
  attackDrag: (dx: number, dy: number) => void;
  attackEnd: (lifted: boolean) => void;
}

const ERROR_DISPLAY_MS = 2000;

let errorTimeout: ReturnType<typeof setTimeout> | undefined;
// Conseil ponctuel (voir showHint) : affiché plus longtemps qu'une erreur, le temps de le lire.
const HINT_DISPLAY_MS = 6000;
// The crowd has thrown something: for whom, this long on screen.
const CROWD_SIDE_MS = 2800;
// A death is announced in the middle of the screen this long (see KillBoard).
export const KILL_SHOWN_MS = 2300;
let crowdSideCount = 0;
let hintTimeout: ReturnType<typeof setTimeout> | undefined;
// Conseils déjà montrés pendant cette visite (au cas où le stockage local est indisponible).
const shownHints = new Set<string>();

// Élimination annoncée (voir KillEvent), vue par le joueur local : ally = de son équipe.
// Récap de fin de partie (voir MatchSummary), avec l'identifiant du joueur local pour le repérer dans le tableau.
export type SummaryFrame = MatchSummary & { selfId: string };

export interface KillFrame {
  id: number;
  // Heure d'arrivée (performance.now()) : l'annonce au centre dure un temps fixe à partir de là.
  at: number;
  // Who played them ("": a bot).
  victimName: string;
  victimAlly: boolean;
  victimClass: string;
  victimCamp: number;
  killerName: string;
  killerClass: string;
  killerAlly: boolean;
  killerCamp: number;
  abilityId: string;
}

interface HudState {
  // Le joueur a demandé à rejoindre une partie (sinon : écran d'accueil).
  inGame: boolean;
  // "Play": into the best room open to all, or a new one (create: always a new one).
  play: (from: Entry, create?: boolean) => void;
  createsRoom: boolean;
  enteredRoom: (code: string) => void;
  // Code of the room, from the link that opened the page or once in it, and joining one.
  party: string | null;
  joinParty: (code: string, from: Entry) => void;
  // What led into the room being joined (audience measurement).
  entry: Entry;
  // Private room: from its lobby into the match being played, with the seat held there (null: the lobby).
  matchSeat: MatchSeat | null;
  enterMatch: (seat: MatchSeat) => void;
  // Watching a room without playing (null: one plays). Status "waiting": until its next match.
  watching: Watching | null;
  watch: (room: Watching) => void;
  watchedRoom: (id: string) => void;
  // Experience, kept by the browser for now (no account yet): the total, and what the match that just ended brought.
  xp: number;
  xpGain: XpEvent | null;
  gainXp: (event: XpEvent) => void;
  // Difficulty of the bots in the 3v3 format (see SKIRMISH_SKILL), kept by the browser: the level picked in
  // the lobby ("auto" by default) and the adaptive skill, which follows the results of the matches played on auto.
  skirmishDifficulty: SkirmishDifficulty;
  skirmishSkill: number;
  setSkirmishDifficulty: (difficulty: SkirmishDifficulty) => void;
  // The bars this player composed, by class and camp; none: the starter one.
  skirmishBars: SkirmishBars;
  setSkirmishBar: (classId: ClassId, team: number, bar: string[]) => void;
  // Change à chaque nouvelle partie pour reconnecter proprement le jeu.
  gameKey: number;
  // Pseudo saisi à l'accueil, envoyé au serveur en rejoignant une partie.
  playerName: string;
  setPlayerName: (name: string) => void;
  // Langue de l'interface, choisie sur l'accueil (voir i18n).
  language: Language;
  setLanguage: (language: Language) => void;
  status: ConnectionStatus;
  error: string | null;
  match: MatchFrame | null;
  teammates: TeammateFrame[];
  // Aller-retour avec le serveur, en millisecondes (null avant la première mesure).
  ping: number | null;
  setPing: (ping: number | null) => void;
  // Écran de chargement : tous les joueurs, et la fin de son propre chargement.
  loading: LoadingFrame[];
  loaded: boolean;
  self: SelfFrame | null;
  target: TargetFrame | null;
  group: GroupMemberFrame[];
  // 3v3 format: the opposing team (empty in the others).
  foes: GroupMemberFrame[];
  // Instant (performance.now()) de fin de recharge, par compétence, et durée de cette recharge en secondes (le global
  // cooldown s'affiche sur les cases dont la recharge propre finit plus tôt).
  cooldownEnds: Record<string, number>;
  cooldownDurations: Record<string, number>;
  // The dial shows the global cooldown, not the ability's own one.
  cooldownShared: Record<string, boolean>;
  // Abilities with charges: when one was, or will be, there to use (performance.now(), see chargesLeft in shared).
  chargesReady: Record<string, number>;
  // The last ability used at the right moment (gdd-3v3.md, "Le bon moment"), for the time it shows. seq: replays it.
  wellTimed: { abilityId: string; word: Word; seq: number } | null;
  showWellTimed: (abilityId: string, word: Word) => void;
  // Message bref affiché au centre de l'écran ("Cible hors de portée"...).
  flashMessage: string | null;
  actions: GameActions | null;
  // Chat of the lobby: the last messages received, kept from match to match (chatParty: the room they come from).
  chat: ChatLine[];
  chatParty: string | null;
  chatMuted: string[];
  // Written to one's camp only, by default: the last choice.
  chatToTeam: boolean;
  // Number of the last message seen, and of refusals for writing too fast.
  chatSeen: number;
  chatSlow: number;
  addChat: (message: ChatMessage) => void;
  muteChat: (member: string, muted: boolean) => void;
  leaveGame: () => void;
  setStatus: (status: ConnectionStatus, error?: string) => void;
  setMatch: (match: MatchFrame, teammates: TeammateFrame[]) => void;
  setLoading: (loading: LoadingFrame[], loaded: boolean) => void;
  setFrames: (self: SelfFrame | null, target: TargetFrame | null, group: GroupMemberFrame[], foes: GroupMemberFrame[]) => void;
  setActions: (actions: GameActions | null) => void;
  // Éliminations de la partie, la plus récente en premier (annonce au centre).
  crowdSide: CrowdSideFrame | null;
  showCrowdSide: (side: Omit<CrowdSideFrame, "seq">) => void;
  kills: KillFrame[];
  addKill: (kill: Omit<KillFrame, "id" | "at">) => void;
  // 3v3 format: the last blows received in the round, and the life given back (see game/wounds.ts).
  wounds: Wounds | null;
  setWounds: (wounds: Wounds) => void;
  // Récap envoyé par le serveur à la fin de la partie (null avant).
  summary: SummaryFrame | null;
  setSummary: (summary: SummaryFrame) => void;
  // End of the match: the announcers have named the winners, the results may show.
  matchTold: boolean;
  setMatchTold: (told: boolean) => void;
  // resync: a running cooldown moved (hastened by Second Wind): only its end changes.
  startCooldown: (abilityId: string, durationSeconds: number, resync?: boolean, shared?: boolean) => void;
  setCharges: (abilityId: string, charges: { left: number; next: number }) => void;
  // 3v3 format, new round: every ability is ready again.
  clearCooldowns: () => void;
  flash: (message: string) => void;
  // Conseil affiché sous les messages d'erreur, une seule fois par navigateur : key le retient (stockage local, à
  // défaut pour la visite), un conseil déjà vu n'est plus montré.
  hint: string | null;
  showHint: (key: string, message: string) => void;
}

// Ce qui est remis à zéro à chaque nouvelle partie.
// Éliminations gardées pour le fil (on n'en montre que les dernières).
const KILLS_KEPT = 8;

const freshGame = {
  status: "connecting" as ConnectionStatus,
  error: null,
  match: null,
  teammates: [],
  loading: [],
  loaded: false,
  ping: null,
  self: null,
  target: null,
  group: [],
  foes: [],
  cooldownEnds: {},
  cooldownDurations: {},
  cooldownShared: {},
  chargesReady: {},
  wellTimed: null,
  flashMessage: null,
  hint: null,
  crowdSide: null,
  kills: [],
  summary: null,
  matchTold: false,
  wounds: null,
  xpGain: null,
};

// Le dernier pseudo saisi est retenu par le navigateur ; à la première visite, un pseudo par défaut est proposé.
const NAME_STORAGE_KEY = "arena.playerName";

// Experience earned in the 3v3 format.
const XP_STORAGE_KEY = "arena.xp";
// Difficulty of the 3v3 opponents: the level picked, and the adaptive skill.
// The bars composed in the lobby, by class and camp.
const BARS_STORAGE_KEY = "arena.skirmishBars";
const DIFFICULTY_STORAGE_KEY = "arena.skirmishDifficulty";
const SKILL_STORAGE_KEY = "arena.skirmishSkill";
// Set while a 3v3 match on auto is under way, cleared by its end (the "xp" message): still set when the player is back, they
// left before the end (button, closed tab, lost connection), which counts as a defeat (and brings no experience).
const PENDING_STORAGE_KEY = "arena.skirmishPending";
// Where the current 3v3 match stands for that mark: "open" (not begun or marked yet), "marked", or "settled" (its end
// came: a last frame of the fight arriving after the "xp" message must not mark it again).
let skirmishMatch: "open" | "marked" | "settled" = "open";

function initialDifficulty(): SkirmishDifficulty {
  const stored = readItem(DIFFICULTY_STORAGE_KEY);
  return isSkirmishDifficulty(stored) ? stored : "auto";
}

function initialBars(): SkirmishBars {
  try {
    return cleanBars(JSON.parse(readItem(BARS_STORAGE_KEY) ?? "null"));
  } catch {
    return {};
  }
}

function storedSkill(): number {
  const stored = readItem(SKILL_STORAGE_KEY);
  return clampSkill(stored === null || stored === "" ? undefined : Number(stored));
}

// The adaptive skill, after the defeat of a match left before its end (marked on auto only).
function settledSkill(): number {
  const skill = storedSkill();
  if (readItem(PENDING_STORAGE_KEY) !== "1") return skill;
  writeItem(PENDING_STORAGE_KEY, "");
  const lowered = nextSkill(skill, false);
  writeItem(SKILL_STORAGE_KEY, String(lowered));
  return lowered;
}

function initialXp(): number {
  const xp = Number(readItem(XP_STORAGE_KEY) ?? 0);
  return Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
}

function initialPlayerName(): string {
  return cleanName(readItem(NAME_STORAGE_KEY) ?? "") || defaultPlayerName();
}

// How long the slot and the word show (see .slot-timely and .ec-timely in eclipse.css).
const WELL_TIMED_MS = 1500;
let wellTimedCount = 0;

export const useHudStore = create<HudState>((set, get) => ({
  inGame: false,
  xp: initialXp(),
  gainXp: (event) =>
    set((s) => {
      const xp = s.xp + Math.max(0, Math.floor(event.gained));
      writeItem(XP_STORAGE_KEY, String(xp));
      // On auto (as the host set it), the bots follow the results: weaker after a defeat, stronger after a victory.
      // From the stored skill (another tab may have changed it since).
      const skirmishSkill = event.auto ? nextSkill(storedSkill(), event.won) : storedSkill();
      writeItem(SKILL_STORAGE_KEY, String(skirmishSkill));
      writeItem(PENDING_STORAGE_KEY, "");
      skirmishMatch = "settled";
      return { xp, xpGain: event, skirmishSkill };
    }),
  skirmishDifficulty: initialDifficulty(),
  skirmishSkill: settledSkill(),
  setSkirmishDifficulty: (skirmishDifficulty) => {
    writeItem(DIFFICULTY_STORAGE_KEY, skirmishDifficulty);
    set({ skirmishDifficulty });
  },
  skirmishBars: initialBars(),
  setSkirmishBar: (classId, team, bar) =>
    set((s) => {
      if (!validBar(bar, classId, team)) return {};
      const { [barKey(classId, team)]: _, ...others } = s.skirmishBars;
      const starter = bar.join() === starterAbilities(classId, team).join();
      const skirmishBars = starter ? others : { ...others, [barKey(classId, team)]: bar };
      writeItem(BARS_STORAGE_KEY, JSON.stringify(skirmishBars));
      return { skirmishBars };
    }),
  play: (entry, create = false) =>
    set((s) => {
      skirmishMatch = "open";
      if (s.party || s.watching?.code) showPartyInAddress(null);
      return { ...freshGame, party: null, entry, createsRoom: create, matchSeat: null, watching: null, inGame: true, gameKey: s.gameKey + 1 };
    }),
  createsRoom: false,
  enteredRoom: (party) => {
    showPartyInAddress(party);
    set({ party });
  },
  party: partyInAddress(),
  entry: "home",
  joinParty: (code, entry) =>
    set((s) => {
      skirmishMatch = "open";
      showPartyInAddress(code);
      return { ...freshGame, party: code, entry, matchSeat: null, watching: null, inGame: true, gameKey: s.gameKey + 1 };
    }),
  matchSeat: null,
  enterMatch: (matchSeat) =>
    set((s) => {
      skirmishMatch = "open";
      return { ...freshGame, matchSeat, gameKey: s.gameKey + 1 };
    }),
  watching: null,
  // (Its code stays in the address: the page reloaded asks for a place again.)
  watch: (watching) =>
    set((s) => {
      showPartyInAddress(watching.code ?? null);
      return { ...freshGame, party: null, matchSeat: null, watching, inGame: true, gameKey: s.gameKey + 1 };
    }),
  watchedRoom: (id) => set((s) => (s.watching && s.watching.id !== id ? { watching: { ...s.watching, id } } : {})),
  gameKey: 0,
  playerName: initialPlayerName(),
  language: currentLanguage(),
  setLanguage: (language) => {
    applyLanguage(language);
    set({ language });
  },
  setPlayerName: (name) => {
    writeItem(NAME_STORAGE_KEY, name);
    set({ playerName: name });
  },
  actions: null,
  chat: [],
  chatParty: null,
  chatMuted: [],
  chatToTeam: false,
  chatSeen: 0,
  chatSlow: 0,
  addChat: (message) =>
    // (Those of another room do not follow, nor whom one had muted there: the numbers start again.)
    set((s) => {
      const same = s.chatParty === s.party;
      const line = { ...message, n: ++chatCount, at: Date.now() };
      return { chatParty: s.party, chatMuted: same ? s.chatMuted : [], chat: [...(same ? s.chat : []), line].slice(-CHAT_KEPT) };
    }),
  muteChat: (member, muted) => set((s) => ({ chatMuted: muted ? [...s.chatMuted, member] : s.chatMuted.filter((id) => id !== member) })),
  ...freshGame,
  leaveGame: () =>
    set((s) => {
      if (s.party || s.watching?.code) showPartyInAddress(null);
      return { ...freshGame, party: null, matchSeat: null, watching: null, inGame: false, skirmishSkill: settledSkill() };
    }),
  // Remplacé par un bot : plus de partie (la musique revient à celle des menus).
  setStatus: (status, error) => set(status === "replaced" || isPartyLeft(status) ? { status, error: null, match: null } : { status, error: error ?? null }),
  setMatch: (match, teammates) =>
    set((s) => {
      // A 3v3 match has begun (past the lobby): left before its end, it will count as a defeat.
      // (Not while one only watches it, waiting to come in.)
      if (skirmishMatch === "open" && !match.entering && !match.watching && (match.phase === "loading" || match.phase === "preparation" || match.phase === "fighting")) {
        if (match.botsAuto) writeItem(PENDING_STORAGE_KEY, "1");
        skirmishMatch = "marked";
      }
      return { match, teammates };
    }),
  setSummary: (summary) => set({ summary }),
  setMatchTold: (matchTold) => set({ matchTold }),
  setWounds: (wounds) => set({ wounds }),
  // (Its seal comes where the crowd's side is told.)
  addKill: (kill) => set((s) => ({ crowdSide: null, kills: [{ ...kill, id: (s.kills[0]?.id ?? 0) + 1, at: performance.now() }, ...s.kills].slice(0, KILLS_KEPT) })),
  setLoading: (loading, loaded) => set({ loading, loaded }),
  setPing: (ping) => set({ ping }),
  setFrames: (self, target, group, foes) => set({ self, target, group, foes }),
  setActions: (actions) => set({ actions }),
  showWellTimed: (abilityId, word) => {
    const seq = ++wellTimedCount;
    set({ wellTimed: { abilityId, word, seq } });
    // (Unless another one shows meanwhile.)
    setTimeout(() => set((s) => (s.wellTimed?.seq === seq ? { wellTimed: null } : {})), WELL_TIMED_MS);
  },
  showCrowdSide: (side) => {
    const [kill] = get().kills;
    if (kill && performance.now() - kill.at < KILL_SHOWN_MS) return;
    const seq = ++crowdSideCount;
    set({ crowdSide: { ...side, seq } });
    setTimeout(() => set((s) => (s.crowdSide?.seq === seq ? { crowdSide: null } : {})), CROWD_SIDE_MS);
  },
  // Une recharge plus courte (commune) ne raccourcit pas une recharge propre déjà en cours.
  startCooldown: (abilityId, durationSeconds, resync, shared) =>
    set((s) => {
      const end = performance.now() + durationSeconds * 1000;
      if (resync) return s.cooldownEnds[abilityId] ? { cooldownEnds: { ...s.cooldownEnds, [abilityId]: end } } : {};
      if ((s.cooldownEnds[abilityId] ?? 0) > end) return {};
      return {
        cooldownEnds: { ...s.cooldownEnds, [abilityId]: end },
        cooldownDurations: { ...s.cooldownDurations, [abilityId]: durationSeconds },
        cooldownShared: { ...s.cooldownShared, [abilityId]: !!shared },
      };
    }),
  setCharges: (abilityId, { left, next }) =>
    set((s) => ({ chargesReady: { ...s.chargesReady, [abilityId]: performance.now() + (next - left * (getAbility(abilityId)?.cooldown ?? 0)) * 1000 } })),
  clearCooldowns: () => set({ cooldownEnds: {}, cooldownDurations: {}, cooldownShared: {}, chargesReady: {} }),
  showHint: (key, message) => {
    const storageKey = `arena.hint.${key}`;
    if (shownHints.has(key)) return;
    shownHints.add(key);
    // Stockage indisponible : le conseil est montré à chaque fois.
    if (readItem(storageKey)) return;
    writeItem(storageKey, "1");
    clearTimeout(hintTimeout);
    set({ hint: message });
    hintTimeout = setTimeout(() => set({ hint: null }), HINT_DISPLAY_MS);
  },
  flash: (message) => {
    clearTimeout(errorTimeout);
    set({ flashMessage: message });
    errorTimeout = setTimeout(() => set({ flashMessage: null }), ERROR_DISPLAY_MS);
  },
}));

// The class as the local player plays it, with the bar they composed (the one the server took).
export function playedClass(classId: string): ClassDef | undefined {
  const { match, teammates } = useHudStore.getState();
  const team = match?.team ?? 0;
  return isSkirmishClass(classId, team) ? skirmishClass(classId, team, teammates.find((mate) => mate.isSelf)?.bar) : getClass(classId);
}
