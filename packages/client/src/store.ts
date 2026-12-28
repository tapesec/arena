import { create } from "zustand";
import type { Wounds } from "./game/wounds";
import { currentLanguage, setLanguage as applyLanguage, type Language } from "./i18n";
import { clampSkill, cleanName, defaultPlayerName, getClass, isSkirmishClass, isSkirmishDifficulty, nextSkill, skirmishClass, type SkirmishDifficulty, type ClassDef, type ClassId, type EffectKind, type MatchPhase, type MatchSummary, type OrderId, type RelativePosition, type TrainingEndReason, type TrainingOrigin, type XpEvent, type TrainingStepId } from "@arena/shared";
import { readItem, writeItem } from "./storage";
import { takeInviteFromUrl, type Invite } from "./invite";

// Pont entre le jeu et React : seules les infos utiles à l'interface passent ici,
// et uniquement quand elles changent, jamais à chaque frame.
// replaced : un bot a pris la place du joueur, qui n'avait pas fini de charger au début du combat.
type ConnectionStatus = "connecting" | "connected" | "error" | "replaced";

// Roue des ordres : centre à l'écran (pixels), ordres dans l'ordre de la roue (en partant du haut, sens horaire), et
// ordre pointé par la souris (null au centre ou sur un ordre grisé).
export interface OrderWheelFrame {
  x: number;
  y: number;
  // recipient : nom du bot en cible, seul destinataire de l'ordre (voir ordersFor).
  items: { id: OrderId; label: string; enabled: boolean; recipient?: string }[];
  selected: number | null;
  // Réduction de la roue (au doigt, pour tenir dans un écran de téléphone) ; absente : taille normale.
  scale?: number;
}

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
  className: string;
  hp: number;
  maxHp: number;
  cast: CastFrame | null;
  effects: EffectFrame[];
}

export interface SelfFrame extends UnitFrame {
  id: string;
  classId: ClassId | "";
  attacking: boolean;
  // Chant du Barde en cours (id de la compétence, "" si aucun).
  song: string;
  // Technique de mêlée en attente du prochain coup d'arme ("" si aucune).
  queuedAbility: string;
  // Technique qui a porté au dernier coup d'arme : le combo qui la suit peut partir ("" si aucune).
  comboAbility: string;
  // Le Gardien fonce sur sa cible (Charge).
  charging: boolean;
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
  best: { name: string; classId: string; ally: boolean } | null;
  intro: boolean;
  shrinking: boolean;
}

export interface MatchFrame {
  phase: MatchPhase;
  // Secondes restantes dans la phase, arrondies.
  timeLeft: number;
  playerCount: number;
  matchSize: number;
  team: number;
  // Survivants de son équipe et de celle d'en face pendant le combat, et taille d'une équipe (décompte en haut).
  alliesAlive: number;
  enemiesAlive: number;
  teamSize: number;
  // Jeu de personnages de son équipe pour cette partie (voir campOf).
  camp: number;
  winner: number;
  // Contrôle de zones, vu par son camp (absent avant le premier état reçu).
  control?: ControlFrame;
  // 3v3 format: players of each team in the lobby, and the rounds.
  humans?: [number, number];
  round?: RoundFrame;
}

// Zone de contrôle vue par son camp : à qui elle est, qui la prend et où en est la prise (arrondie au vingtième).
export interface ControlZoneFrame {
  owner: "ally" | "enemy" | null;
  capturer: "ally" | "enemy" | null;
  progress: number;
  contested: boolean;
}

export type FinalPhase = "daybreak" | "nightfall" | "eclipse";

export interface ControlFrame {
  zones: ControlZoneFrame[];
  // Ressources de son camp et du camp d'en face, et le seuil de la finale ; son camp (0 : l'Aube, 1 : le Crépuscule).
  mine: number;
  theirs: number;
  threshold: number;
  myCamp: number;
  // Finale, et son nom : Daybreak (l'Aube au seuil, le Crépuscule ne réapparaît plus), Nightfall (l'inverse), Eclipse
  // (plus personne ne réapparaît : les deux camps au seuil, ou fin du temps) ; secondes restantes de la partie et avant
  // son retour s'il est mort (arrondies) ; son camp réapparaît encore.
  final: boolean;
  finalPhase: FinalPhase | null;
  timeLeft: number;
  respawnIn: number;
  canRespawn: boolean;
  // Rayon de la zone de jeu qui se resserre (0 : pas de resserrement).
  shrinkRadius: number;
}

// Minicarte : sa position et son orientation, ses coéquipiers et les ennemis visibles (positions arrondies).
export interface MinimapFrame {
  self: { x: number; z: number; facing: number } | null;
  allies: { x: number; z: number }[];
  enemies: { x: number; z: number }[];
}

// Annonce du Kraken (retour au fond, défaite) : texte, et couleur (ally : bonne nouvelle pour son camp).
interface BossNotice {
  text: string;
  tone: "ally" | "enemy" | "boss";
  at: number;
}

// Annonce d'une zone prise ou ramenée à neutre.
interface ZoneNotice {
  zone: number;
  // Prise (le camp « by » la tient désormais) ou neutralisée.
  taken: boolean;
  ally: boolean;
  at: number;
}

// Membre de la fenêtre de groupe : soi (en premier, F1), puis ses coéquipiers (F2 à F8).
export interface GroupMemberFrame {
  id: string;
  isSelf: boolean;
  name: string;
  classId: ClassId | "";
  hp: number;
  maxHp: number;
  // Nom du sort en cours d'incantation, ou null.
  casting: string | null;
  effects: EffectFrame[];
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
  // Chef d'équipe : il choisit la classe des bots.
  leader: boolean;
  // 3v3 lobby: ready to start.
  ready: boolean;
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
export interface GameActions {
  selectClass: (classId: ClassId) => void;
  // 3v3 lobby: change camp, say one is ready (or not any more).
  selectTeam: (team: number) => void;
  setReady: (ready: boolean) => void;
  // 3v3 lobby: the skill the opposing bots will play at (see SKIRMISH_SKILL).
  setSkill: (skill: number) => void;
  forceStart: () => void;
  // Chef d'équipe : changer la classe d'un bot de son équipe.
  setBotClass: (botId: string, classId: ClassId) => void;
  // Cibler un joueur (clic dans la fenêtre de groupe).
  selectTarget: (playerId: string) => void;
  // Se cibler soi-même (clic sur son propre cadre, comme F1).
  selectSelf: () => void;
  // Tutoriel : passer à l'étape suivante (bouton « Suivant » d'une explication).
  trainingNext: () => void;
  // Tutorial, move step: each movement key was pressed (on touch, right away); the circles come out.
  trainingKeysDone: () => void;
  // Tutoriel : le joueur en sort par un bouton (« Passer le tutoriel », ou « Jouer une partie » à la fin).
  trainingEnd: (reason: TrainingEndReason) => void;
  // Lancer une compétence (clic sur la barre d'action).
  castAbility: (abilityId: string) => void;
  // Aiming an aimed ability with the thumb (the Ice Wall, see TouchActionPad): pressed, dragged (px from where it
  // pressed), lifted (cast, or given up).
  aimStart: (abilityId: string) => void;
  aimDrag: (dx: number, dy: number) => void;
  aimEnd: (cast: boolean) => void;
  // Boutons du tactile (voir TouchActionPad) : attaque automatique (R), ennemi suivant (Tab), lâcher la cible
  // (Échap).
  toggleAttack: () => void;
  nextTarget: () => void;
  clearTarget: () => void;
  // Appui sur le bouton des ordres (tactile) : ouvre la roue des ordres, voir OrderWheel.openTouch.
  openOrderWheel: (pointerId: number, x: number, y: number) => void;
}

const ERROR_DISPLAY_MS = 2000;

let errorTimeout: ReturnType<typeof setTimeout> | undefined;
// Conseil ponctuel (voir showHint) : affiché plus longtemps qu'une erreur, le temps de le lire.
const HINT_DISPLAY_MS = 6000;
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
  victimName: string;
  victimAlly: boolean;
  victimClass: string;
  killerName: string;
  killerClass: string;
  killerAlly: boolean;
  abilityId: string;
  lastStanding?: { name: string; ally: boolean };
}

interface HudState {
  // Le joueur a demandé à rejoindre une partie (sinon : écran d'accueil).
  inGame: boolean;
  // La « partie » en cours est le tutoriel, sur l'arène d'entraînement (voir server/src/TrainingRoom.ts).
  training: boolean;
  // Comment le tutoriel a été lancé (pour l'entonnoir du tutoriel, voir server/src/TrainingRoom.ts).
  trainingOrigin: TrainingOrigin;
  // The match is of the 3v3 format, in the gladiator arena (see server/src/SkirmishRoom.ts).
  skirmish: boolean;
  joinSkirmish: () => void;
  // Experience, kept by the browser for now (no account yet): the total, and what the match that just ended brought.
  xp: number;
  xpGain: XpEvent | null;
  gainXp: (event: XpEvent) => void;
  // Difficulty of the opposing bots in the 3v3 format (see SKIRMISH_SKILL), kept by the browser: the level picked in
  // the lobby ("auto" by default) and the adaptive skill, which follows the results of the matches played on auto.
  skirmishDifficulty: SkirmishDifficulty;
  skirmishSkill: number;
  setSkirmishDifficulty: (difficulty: SkirmishDifficulty) => void;
  // Étape du tutoriel en cours (annoncée par la salle), null avant la première.
  trainingStep: TrainingStepId | null;
  // La flèche du tutoriel vise un point du monde (le soleil à ramasser) visible à l'écran ; sa position est posée par
  // le jeu à chaque image dans les variables CSS --training-aim-x et --training-aim-y de <html>.
  trainingAim: boolean;
  // Move step: the player has started moving (the key and thumb hints are hidden from then on).
  trainingMoved: boolean;
  setTrainingMoved: (moved: boolean) => void;
  // Move step: the circles are out (each movement key was pressed, see TRAINING_KEYS_DONE_MESSAGE).
  trainingCircles: boolean;
  setTrainingCircles: (circles: boolean) => void;
  setTrainingAim: (aim: boolean) => void;
  setTrainingStep: (step: TrainingStepId) => void;
  // Change à chaque nouvelle partie pour reconnecter proprement le jeu.
  gameKey: number;
  // Pseudo saisi à l'accueil, envoyé au serveur en rejoignant une partie.
  playerName: string;
  // Lien d'invitation ouvert, utilisé par la prochaine partie rejointe (null : partie ordinaire).
  invite: Invite | null;
  // Partie en cours (identifiant de la salle), pour le lien d'invitation du lobby.
  roomId: string | null;
  setRoomId: (roomId: string | null) => void;
  // Message de l'accueil après un retour forcé (invitation refusée), null sinon.
  homeNotice: string | null;
  // Invitation refusée par le serveur : retour à l'accueil avec ce message.
  // keep: the invite is still good (the map did not download), Join tries again.
  inviteFailed: (message: string, keep?: boolean) => void;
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
  // Roue des ordres aux bots, ouverte tant que la molette est enfoncée (null si fermée).
  orderWheel: OrderWheelFrame | null;
  setOrderWheel: (wheel: OrderWheelFrame | null) => void;
  // Message bref affiché au centre de l'écran ("Cible hors de portée"...).
  flashMessage: string | null;
  // Didacticiel « Comment jouer ? » ouvert : le clavier sert au didacticiel, plus au personnage.
  tutorialOpen: boolean;
  setTutorialOpen: (open: boolean) => void;
  actions: GameActions | null;
  joinGame: () => void;
  // Lance le tutoriel (?tutorial en développement ; l'accueil ne le propose plus, voir HomeScreen).
  startTraining: (origin: TrainingOrigin) => void;
  leaveGame: () => void;
  setStatus: (status: ConnectionStatus, error?: string) => void;
  setMatch: (match: MatchFrame, teammates: TeammateFrame[]) => void;
  setLoading: (loading: LoadingFrame[], loaded: boolean) => void;
  setFrames: (self: SelfFrame | null, target: TargetFrame | null, group: GroupMemberFrame[], foes: GroupMemberFrame[]) => void;
  setActions: (actions: GameActions | null) => void;
  // Éliminations de la partie, la plus récente en premier (annonce au centre et fil à droite).
  kills: KillFrame[];
  addKill: (kill: Omit<KillFrame, "id" | "at">) => void;
  minimap: MinimapFrame | null;
  setMinimap: (minimap: MinimapFrame | null) => void;
  // Dernière zone prise ou neutralisée (annonce sous le bandeau des zones).
  zoneNotice: ZoneNotice | null;
  setZoneNotice: (notice: Omit<ZoneNotice, "at">) => void;
  bossNotice: BossNotice | null;
  setBossNotice: (notice: Omit<BossNotice, "at">) => void;
  // Encadré de l'arrivée du Kraken (au début de la pause, voir game/bossIntro.ts).
  bossAnnounce: boolean;
  setBossAnnounce: (shown: boolean) => void;
  // Ping rouge sur la minicarte (arrivée du Kraken) : où, et quand (performance.now).
  minimapPing: { x: number; z: number; at: number } | null;
  setMinimapPing: (ping: { x: number; z: number }) => void;
  // 3v3 format: the last blows received in the round, and the life given back (see game/wounds.ts).
  wounds: Wounds | null;
  setWounds: (wounds: Wounds) => void;
  // Récap envoyé par le serveur à la fin de la partie (null avant).
  summary: SummaryFrame | null;
  setSummary: (summary: SummaryFrame) => void;
  // resync: a running cooldown moved (hastened by Second Wind): only its end changes.
  startCooldown: (abilityId: string, durationSeconds: number, resync?: boolean, shared?: boolean) => void;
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
  trainingStep: null,
  trainingAim: false,
  trainingMoved: false,
  trainingCircles: false,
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
  flashMessage: null,
  hint: null,
  orderWheel: null,
  kills: [],
  zoneNotice: null,
  bossNotice: null,
  bossAnnounce: false,
  minimapPing: null,
  minimap: null,
  summary: null,
  wounds: null,
  xpGain: null,
  roomId: null,
};

// Le dernier pseudo saisi est retenu par le navigateur ; à la première visite, un pseudo par défaut est proposé.
const NAME_STORAGE_KEY = "arena.playerName";

// Experience earned in the 3v3 format.
const XP_STORAGE_KEY = "arena.xp";
// Difficulty of the 3v3 opponents: the level picked, and the adaptive skill.
const DIFFICULTY_STORAGE_KEY = "arena.skirmishDifficulty";
const SKILL_STORAGE_KEY = "arena.skirmishSkill";
// Set while a 3v3 match is under way, cleared by its end (the "xp" message): still set when the player is back, they
// left before the end (button, closed tab, lost connection), which counts as a defeat (and brings no experience).
const PENDING_STORAGE_KEY = "arena.skirmishPending";
// Where the current 3v3 match stands for that mark: "open" (not begun or marked yet), "marked", or "settled" (its end
// came: a last frame of the fight arriving after the "xp" message must not mark it again).
let skirmishMatch: "open" | "marked" | "settled" = "open";

function initialDifficulty(): SkirmishDifficulty {
  const stored = readItem(DIFFICULTY_STORAGE_KEY);
  return isSkirmishDifficulty(stored) ? stored : "auto";
}

function storedSkill(): number {
  const stored = readItem(SKILL_STORAGE_KEY);
  return clampSkill(stored === null || stored === "" ? undefined : Number(stored));
}

// The adaptive skill, after the defeat of a match left before its end (on auto only).
function settledSkill(difficulty: SkirmishDifficulty): number {
  const skill = storedSkill();
  if (readItem(PENDING_STORAGE_KEY) !== "1") return skill;
  writeItem(PENDING_STORAGE_KEY, "");
  if (difficulty !== "auto") return skill;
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

export const useHudStore = create<HudState>((set) => ({
  inGame: false,
  training: false,
  skirmish: false,
  xp: initialXp(),
  gainXp: (event) =>
    set((s) => {
      const xp = s.xp + Math.max(0, Math.floor(event.gained));
      writeItem(XP_STORAGE_KEY, String(xp));
      // On auto, the opponents follow the results: easier after a defeat, harder after a victory.
      // From the stored skill (another tab may have changed it since).
      const skirmishSkill = s.skirmishDifficulty === "auto" ? nextSkill(storedSkill(), event.won) : storedSkill();
      writeItem(SKILL_STORAGE_KEY, String(skirmishSkill));
      writeItem(PENDING_STORAGE_KEY, "");
      skirmishMatch = "settled";
      return { xp, xpGain: event, skirmishSkill };
    }),
  skirmishDifficulty: initialDifficulty(),
  skirmishSkill: settledSkill(initialDifficulty()),
  setSkirmishDifficulty: (skirmishDifficulty) => {
    writeItem(DIFFICULTY_STORAGE_KEY, skirmishDifficulty);
    set({ skirmishDifficulty });
  },
  joinSkirmish: () =>
    set((s) => {
      skirmishMatch = "open";
      return { ...freshGame, inGame: true, training: false, skirmish: true, homeNotice: null, gameKey: s.gameKey + 1 };
    }),
  trainingOrigin: "button",
  setTrainingStep: (trainingStep) => set({ trainingStep }),
  setTrainingAim: (trainingAim) => set({ trainingAim }),
  setTrainingMoved: (trainingMoved) => set({ trainingMoved }),
  setTrainingCircles: (trainingCircles) => set({ trainingCircles }),
  gameKey: 0,
  playerName: initialPlayerName(),
  tutorialOpen: false,
  setTutorialOpen: (tutorialOpen) => set({ tutorialOpen }),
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
  ...freshGame,
  invite: takeInviteFromUrl(),
  roomId: null,
  setRoomId: (roomId) => set({ roomId }),
  homeNotice: null,
  inviteFailed: (message, keep = false) => set((s) => ({ ...freshGame, inGame: false, skirmish: false, invite: keep ? s.invite : null, homeNotice: message })),
  joinGame: () => set((s) => ({ ...freshGame, inGame: true, training: false, skirmish: false, homeNotice: null, gameKey: s.gameKey + 1 })),
  startTraining: (trainingOrigin) => set((s) => ({ ...freshGame, inGame: true, training: true, skirmish: false, trainingOrigin, homeNotice: null, gameKey: s.gameKey + 1 })),
  // L'invitation ne sert qu'à la première partie : ensuite, partie ordinaire.
  leaveGame: () => set((s) => ({ ...freshGame, inGame: false, training: false, skirmish: false, invite: null, skirmishSkill: settledSkill(s.skirmishDifficulty) })),
  // Remplacé par un bot : plus de partie (la musique revient à celle des menus).
  setStatus: (status, error) => set(status === "replaced" ? { status, error: null, match: null } : { status, error: error ?? null }),
  setMatch: (match, teammates) =>
    set((s) => {
      // A 3v3 match has begun (past the lobby): left before its end, it will count as a defeat.
      if (s.skirmish && skirmishMatch === "open" && (match.phase === "loading" || match.phase === "preparation" || match.phase === "fighting")) {
        writeItem(PENDING_STORAGE_KEY, "1");
        skirmishMatch = "marked";
      }
      return { match, teammates };
    }),
  setSummary: (summary) => set({ summary }),
  setWounds: (wounds) => set({ wounds }),
  setMinimap: (minimap) => set({ minimap }),
  setZoneNotice: (notice) => set({ zoneNotice: { ...notice, at: performance.now() } }),
  setBossNotice: (notice) => set({ bossNotice: { ...notice, at: performance.now() } }),
  setBossAnnounce: (bossAnnounce) => set({ bossAnnounce }),
  setMinimapPing: (ping) => set({ minimapPing: { ...ping, at: performance.now() } }),
  addKill: (kill) => set((s) => ({ kills: [{ ...kill, id: (s.kills[0]?.id ?? 0) + 1, at: performance.now() }, ...s.kills].slice(0, KILLS_KEPT) })),
  setLoading: (loading, loaded) => set({ loading, loaded }),
  setPing: (ping) => set({ ping }),
  setFrames: (self, target, group, foes) => set({ self, target, group, foes }),
  setActions: (actions) => set({ actions }),
  setOrderWheel: (orderWheel) => set({ orderWheel }),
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
  clearCooldowns: () => set({ cooldownEnds: {}, cooldownDurations: {}, cooldownShared: {} }),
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

// The class as the local player plays it: in the 3v3 format its bar holds only what the player has (see skirmishClass).
export function playedClass(classId: string): ClassDef | undefined {
  const team = useHudStore.getState().match?.team ?? 0;
  return useHudStore.getState().skirmish && isSkirmishClass(classId, team) ? skirmishClass(classId, team) : getClass(classId);
}
