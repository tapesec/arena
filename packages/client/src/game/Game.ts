import { ZONE_DAMAGE_ID, strikeOf } from "../hud/killMove";
import { addBlow, noWounds } from "./wounds";
import "@babylonjs/core/Culling/ray"; // Effet de bord : active scene.pick() pour le ciblage au clic.
import { Engine } from "@babylonjs/core/Engines/engine";
import { PointerEventTypes, type PointerInfo } from "@babylonjs/core/Events/pointerEvents";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Ray } from "@babylonjs/core/Culling/ray";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { CreateDashedLines } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { Scene } from "@babylonjs/core/scene";
import { Callbacks, type Room } from "@colyseus/sdk";
import {
  ARENA, SHOP, crowdReaches, crowdSeat, shopItem, type CrowdThrow,
  ARENA_SIZE,
  TAB_TARGET_RANGE,
  terrainHeight,
  distance,
  getAbility,
  getClass,
  barAbilities,
  chainRoot,
  COMBO_WINDOW,
  canSee,
  dynamiteOf,
  netOf,
  NET_FOOT,
  netPlace,
  netTapped,
  hasClearPath,
  wallBlocks,
  pillarOf,
  tunnelOf,
  tunnelExit,
  digs,
  fallenLine,
  wallHolds,
  isFacing,
  facingTowards,
  isMagic,
  isOffensive,
  spellRange,
  type AbilityDef,
  forwardOf,
  inputToDirection,
  rightOf,
  NO_INPUT,
  startZoneOf,
  confineToZone,
  type AbilityUsedEvent,
  type CombatEvent,
  type CooldownEvent,
  type GameErrorCode,
  type GameErrorMessage,
  type InterruptEvent,
  type KillEvent,
  type MatchSummary,
  type MatchPhase,
  type MoveInput,
  SKIRMISH,
  SKIRMISH_CLASSES,
  keepOutOfPen,
  type Position,
  iceWallOf,
  riftLine,
  riftOf,
  placeMirrorOf,
  boomerangOf,
  ballistaOf,
  storeReadyAt,
  trapOf,
  minecartOf,
  tornadoOf,
  MIRROR_RADIUS,
  type Body,
  umbrellaReach,
  wallCenter,
  type UmbrellaThrown,
  isIncapacitated,
  type GroundAim,
  type WallLine,
  type XpEvent,
} from "@arena/shared";
import { attackHeld, resistsChange, ROUND_RUNNING, type ChatMessage } from "@arena/shared";
import { type MatchSeat, playedClass, useHudStore, type ConnectionStatus } from "../store";
import { CameraController } from "./CameraController";
import type { Wanted } from "./wantedPoster";
import { REDUCED_MOTION, WorldOverlay, type StatusIndicator, type TargetMark } from "./WorldOverlay";
import { ScreenProjector } from "./screenProjection";
import type { IceWallView, MatchStateView } from "./matchState";
import {
  askingUs,
  buildFoes, buildShop, withPurses,
  buildGroup,
  buildLoading,
  buildMatchFrame,
  buildSelfFrame,
  buildTargetFrame, hiddenBySmoke,
  buildTeammates, buildWatched,
  lostLife,
} from "./hudFrames";
import { PerfBench } from "./perfBench";
import { audio } from "../audio/AudioManager";
import { Shadows } from "./shadows";
import type { ArenaKit } from "./arenaKit";
import { gameSounds } from "./gameSounds";
import type { MapStage } from "../mapStage";
import { SpellEffects } from "./SpellEffects";
import { IceWallFx } from "./iceWallFx";
import { CrowdFx } from "./crowdFx";
import { WorksFx } from "./worksFx";
import { rehearse } from "./rehearsal";
import { RiftFx } from "./riftFx";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { GameAudio } from "./GameAudio";
import { ABILITY_FX, outcomeDelay, shootsBolts } from "./spellFx";
import { skyArenaHours } from "./skyHour";
import { HOLY_CASTS } from "./holyFx";
import { FIREBALL_SPELLS } from "./fireballFx";
import { SandDust } from "./sandDust";
import { SpellLighting } from "./spellLighting";
import { Announcer, wordFor } from "./announcer";
import { ARENA_SOUND_RECIPES, ArenaAudio, WAR_HORN } from "./arenaAudio";
import { UI_SOUNDS } from "./commonSounds";
import { callBack } from "./departure";
import type { SpellLight } from "./spellLights";
import { errorText } from "../abilityStatus";
import { abilityName, characterName, classTitle, effectLabel, keyLabel, t, type TextKey } from "../i18n";
import { keyBindings } from "../keyBindings";
import { KeyboardInput, type KeyAction } from "./KeyboardInput";
import { TouchJoystick, type StickVector } from "./TouchJoystick";
import { IS_TOUCH } from "../touch";
import { DOT_STRENGTH, HitGlow, hitDirection, hitStrength } from "./HitGlow";
import { TargetPointer, edgePoint } from "./TargetPointer";
import {
  MAGNET_RADIUS,
  TOUCH_MAGNET_RADIUS,
  bestCandidate,
  rankEnemies,
  tabTarget,
  type EnemyCandidate,
  type EnemyRanking,
  type TargetCandidate,
  enemyTowards,
} from "./targeting";
import { CharacterAssets } from "./characterAssets";
import { LoadingTracker } from "./loading";
import { prefetchFromLobby, stopArenaPrefetch } from "./arenaPrefetch";
import { lobbyReady, waitForLobby } from "./lobbyPriority";
import { MovementPredictor, VelocityTracker } from "./prediction";
import { PlayerVisual, type PlayerView } from "./PlayerVisual";
import { holdBackgroundDownloads } from "./loadGate";
import { RenderScale } from "./renderScale";

// Tab presses closer than this (ms) go on down the list of enemies instead of starting again from the nearest.
const TAB_CHAIN_MS = 1500;

// Distance au bord de l'écran de la flèche vers une cible hors champ, au doigt (48 px à la souris, voir TargetPointer).
const TOUCH_EDGE_MARGIN = 80;

// Textes flottants des événements de combat : contrôles et affaiblissements affichés (nom de l'effet), et
// issues d'un coup. Pas de texte pour l'Oubli : la cible ne doit pas le voir venir.
const FLOATING_EFFECTS = new Set(["mez", "stun", "root", "nearSight", "silenced", "poisoned", "gangrene", "openWound", "armorBroken", "blinded", "pacified", "entranced", "toad", "feared", "blighted", "withered", "heldUp"]);
const INFO_LABELS: Partial<Record<CombatEvent["kind"], TextKey>> = {
  blocked: "float.blocked",
  evaded: "float.evaded",
  parried: "float.parried",
  sheltered: "float.sheltered",
  absorbed: "float.absorbed",
  intercepted: "float.intercepted",
  reflected: "float.reflected",
  missed: "float.missed",
  immune: "float.immune",
  taunt: "float.taunted",
};

// Provocation : durée de l'effet, et durée d'affichage des points d'exclamation au-dessus de la cible.
const TAUNT_DURATION = getAbility("taunt")?.effects.find((e) => e.type === "taunt")?.duration ?? 6;
const TAUNT_MARK_DURATION = 2.5;

// Speed at which the display catches up with the facing received from the server (higher = more responsive).
const SMOOTHING = 15;

// Fréquence de mise à jour de l'interface React (inutile de la recalculer à chaque frame).
const HUD_REFRESH_MS = 100;
const HOVER_REFRESH_MS = 100;
// Arène cachée derrière un écran opaque (choix de classe, chargement) : la dessiner à pleine cadence ne sert à rien et
// prenait autant que le combat. On la dessine quand même quelques fois par seconde, pour que les matériaux se compilent
// pendant l'attente plutôt qu'au premier instant de la préparation.
const HIDDEN_RENDER_MS = 250;
// Mesure de l'aller-retour avec le serveur (affiché à côté du son).
const PING_INTERVAL_MS = 2000;
// Attente maximale de l'écran de choix avant de lancer le préchargement du jeu (voir lobbyPriority).
const LOBBY_PRIORITY_MAX_MS = 10_000;
// 3v3 arena: the camera looks across the arena, from one long side to the other (the pens are at the two ends).
const SIDE_VIEW = Math.PI / 2;
// How far from the centre the camera follows a character towards a pen (meters, see keepArenaInView).
const SIDE_VIEW_REACH = 13;
// End of the match: the results show this long after the last death (ms), at the least, and at the most.
const END_MIN_MS = 2000;
const END_MAX_MS = 11_000;
// Opening of the match, during the welcome of the announcer: the whole arena and its stands, from `from` to `to` meters
// away; tilt of the camera (radians from the vertical), height looked at (m), seconds to glide back to the game view.
const WELCOME_SHOT = { beta: 1.1, from: 46, to: 38, height: 2, back: 1.1 };
// Aiming what the crowd throws with the thumb: how far a full drag goes (m).
const CROWD_DRAG_REACH = 13;
// Largest gap (s) between the opening seen here and the server's.
const OPENING_DRIFT = 0.3;
const smoothstep = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
// 3v3 format: the classes one can play are the only characters the loading screen waits for.
const SKIRMISH_FIRST_CLASSES: ReadonlySet<string> = new Set(SKIRMISH_CLASSES);
// War horn at the start of a match in a private room.
const LAUNCH_VOLUME = 0.75;
// Private room: least time between two bells for requests of the same player.
const SWAP_BELL_MS = 10_000;
// Who watches: the camera on their seat (s), then on its way to the arena.
const SEAT_SHOT = { hold: 2.2, slide: 1.4 };
// Lobby: a sign of life at most this often.
const ACTIVE_EVERY_MS = 10_000;
// How often the wait for the end of the lobby looks again (ms, see arenaTurn).
const ARENA_CHECK_MS = 250;

// Quand la caméra tourne pendant un déplacement, on renvoie la direction au plus 20 fois par seconde.
const YAW_RESEND_MS = 50;
const YAW_RESEND_THRESHOLD = 0.02;

// En développement, ?lag=150 dans l'adresse retarde l'envoi des déplacements (en ms) : simule un joueur éloigné pour
// essayer la prédiction.
const DEV_INPUT_LAG = import.meta.env.DEV ? Number(new URLSearchParams(location.search).get("lag")) || 0 : 0;

// Contour des personnages survolés à la souris : rouge pour un ennemi, bleu pour un allié (comme leurs pseudos).
const HOVER_ENEMY = new Color3(1, 0.36, 0.32);
const HOVER_ALLY = new Color3(0.61, 0.78, 1);
// Point visé par l'aimant : le milieu du corps.
const BODY_CENTER = new Vector3(0, 1.1, 0);
// Anneau de la cible : rouge pour un ennemi, vert pour un allié (décidé le 2026-11-20), gris quand un obstacle la cache ;
// pointillé de ligne de vue, à mi-jambe.
const TARGET_MARKER_COLOR = new Color3(1, 0.2, 0.2);
const TARGET_MARKER_ALLY = new Color3(0.3, 0.95, 0.4);
const SELF_MARKER_COLOR = new Color3(1, 0.8, 0.3);
const TARGET_MARKER_BLOCKED = new Color3(0.45, 0.45, 0.45);
// Auto attack on against the targeted enemy: the ring pulses (ATTACK_PULSE_HZ times a second), grows by up to
// ATTACK_PULSE_GROW and goes from its red to ATTACK_MARKER_BRIGHT, so it reads apart from a mere target.
const ATTACK_PULSE_HZ = 1.6;
const ATTACK_PULSE_GROW = 0.12;
const ATTACK_MARKER_BRIGHT = new Color3(1, 0.62, 0.3);
const SIGHT_LINE_COLOR = new Color3(1, 0.25, 0.25);
const SIGHT_LINE_ALLY = new Color3(0.3, 0.95, 0.4);
const SIGHT_LINE_HEIGHT = new Vector3(0, 0.5, 0);
// Cadrage de combat (décidé le 2026-11-19) : avec un ennemi visé à moins de FRAMING_RANGE mètres, la caméra vise un
// point décalé du joueur vers lui (FRAMING_SHARE de l'écart, FRAMING_MAX_OFFSET mètres au plus), pour garder les deux
// à l'écran ; le décalage s'installe et disparaît en douceur (FRAMING_RATE).
const FRAMING_RANGE = 30;
const FRAMING_SHARE = 0.35;
const FRAMING_MAX_OFFSET = 8;
const FRAMING_RATE = 3;
const FRAMING_FADE = 6;

// Vitesse de la caméra libre en mode spectateur, en mètres par seconde.
const SPECTATOR_SPEED = 18;
// Development-only filming mode ("?tournage", for trailers): the camera is free from the start and follows the action
// by itself (the densest fight); the player's character stays idle at spawn.
// Record the canvas only: the HUD and the name labels are HTML, so they stay out of the footage.
const FILMING = import.meta.env.DEV && typeof location !== "undefined" && new URLSearchParams(location.search).has("tournage");
// Filming: how often the followed point is chosen again (s), radius of a fight (m), how fast the camera catches up.
const FILMING_PICK_EVERY = 3;
const FILMING_FIGHT_RADIUS = 15;
const FILMING_EASE = 1.2;
// Filming: camera distance (m; 37.4 in play), slow sweep around the action (radians, period in s).
const FILMING_RADIUS = 21;
const FILMING_SWEEP = 0.35;
const FILMING_SWEEP_PERIOD = 24;

// Identifiant donné par le serveur aux coups d'auto-attaque dans les événements de combat.
const AUTO_ATTACK_ID = "auto";
// Told like an ability, but nobody makes a gesture for it: the bead goes on, the cart crashes, the trap snaps…
const HAPPENS = new Set(["bananaSlip", "ricochetBounce", "minecartCrash", "wolfTrapSnap", "ravenTheft", "ballistaBolt"]);
// What the crowd throws, in place of an aimed ability (see aiming).
const CROWD = "crowd";
// How far the way of a minecart is shown (m): it goes on to the first obstacle.
const CART_SHOWN = 16;
// Issues possibles d'un coup d'auto-attaque (le coup est porté, qu'il touche ou non).
const SWING_EVENTS = new Set<CombatEvent["kind"]>(["damage", "blocked", "parried", "evaded", "absorbed", "intercepted", "missed"]);
// Point visé pour savoir si une maison cache le joueur : le milieu de son corps.
// Au-delà de ces dégâts (ou sur un critique), la réaction est plus marquée.
const HEAVY_HIT = 200;

// Distance au point regardé (m) au-delà de laquelle le sable soulevé par les autres personnages n'est plus dessiné.
const STEPS_RANGE = 45;
// Light of a cast in progress (see updateSpellLight): height above the feet, reach (m), strength.
const CAST_LIGHT = { height: 1.3, radius: 3.5, intensity: 0.7 };
// Hauteur du point visé sur le personnage pour savoir si un bâtiment le cache.
const OCCLUDER_FOCUS_HEIGHT = new Vector3(0, 1.2, 0);

// A thumb dragged less than this (px) from where it pressed an aimed ability casts it straight ahead.
const AIM_DEAD_ZONE = 14;
// Length (m) of the strip shown when the thumb drags the attack where nobody stands.
const THUMB_STRIP = 6;
// Aiming at a mirror (Passage): how far the pointer or the thumb reaches (m); the disc shown under a mirror (m).
const PASSAGE_REACH = 40;
const MIRROR_MARK = 1.3;
// Dragged this far (px) or more, it is cast as far as it goes.
const AIM_FULL_DRAG = 95;
// A pillar placed with the thumb waits this long (ms) for the way it falls.
const PLACE_KEPT_MS = 5000;
// Aiming may begin this long before the end of the cooldown (ms).
const AIM_EARLY_MS = 500;

// Once a match under way is loaded, the time its works and golems stay silent (ms).
const QUIET_ON_ARRIVAL = 500;

export class Game {
  private engine: Engine;
  private scene: Scene;
  private camera: CameraController;
  private overlay: WorldOverlay;
  private projector: ScreenProjector;
  private spellEffects: SpellEffects;
  // The Arcanist's ice walls (synced from the room's state, see iceWallFx.ts).
  private iceWalls: IceWallFx;
  // The Guardians' rifts, in the same list (see riftFx.ts).
  private rifts: RiftFx;
  // Pillars and nets, in the same list, and the dynamite (see worksFx.ts).
  private works: WorksFx;
  private crowdFx: CrowdFx;
  // The light of the spells on the characters (see SpellLighting), and the list gathered each frame.
  private spellLighting: SpellLighting;
  // Sand kicked up on the arena's sand: steps, the Charge, sudden stops (see SandDust).
  private sandDust: SandDust;
  // Sounds of the 3v3 rounds (stinger of one's camp, war drums, horns).
  private arenaAudio = new ArenaAudio();
  private announcer = new Announcer();
  private spellLights: SpellLight[] = [];
  // La carte de l'éditeur (arene3v3.json), affichée comme dans l'éditeur, en lecture seule.
  private mapStage: MapStage | null = null;
  private mapAudioStarted = false;
  private shadows: Shadows | null = null;
  private gameAudio: GameAudio;
  private keyboard: KeyboardInput;
  // Écrans tactiles : joystick flottant à gauche (voir TouchJoystick) ; sa direction, dans le repère de l'écran.
  private joystick: TouchJoystick | null = null;
  private stick: StickVector | null = null;
  // Dernières touches de déplacement et orientation de caméra envoyées au serveur.
  private moveKeys: MoveInput = NO_INPUT;
  private sentYaw = 0;
  // Dernière commande de déplacement envoyée.
  private sentInput: MoveInput = NO_INPUT;
  // Ennemi visé au lancement de l'incantation en cours (le personnage lui fait face).
  private castTargetId: string | null = null;
  private lastMoveSent = 0;
  // Point suivi par la caméra en mode spectateur (null quand on suit son personnage).
  private spectatorFocus: Vector3 | null = null;
  private players = new Map<string, PlayerVisual>();
  private characterAssets: CharacterAssets;
  private targetId: string | null = null;
  // Cible ennemie vivante à l'image précédente : sa mort déclenche un nouveau ciblage (voir retargetAfterDeath).
  private aliveEnemyTarget: string | null = null;
  private targetMarker!: Mesh;
  // Anneau doré permanent sous son propre personnage (pour le repérer dans la mêlée).
  private selfMarker!: Mesh;
  private targetMarkerMaterial!: StandardMaterial;
  // Colour of the ring while auto-attacking, updated in place (the other ring colours are shared constants).
  private attackMarkerColor = new Color3();
  // Cible cachée par un obstacle : pointillé (rouge ou vert) du joueur à la cible (voir updateTargetMarker).
  private sightLine: LinesMesh | null = null;
  private sightLineDashes = 0;
  // Flèche au bord de l'écran vers la cible hors champ.
  private targetPointer: TargetPointer;
  private hitGlow: HitGlow;
  // Cadrage de combat : décalage actuel du point visé par la caméra par rapport au joueur.
  private framingOffset = new Vector3();
  private lastHudRefresh = 0;
  private lastHiddenRender = 0;
  private lastHudSnapshot = "";
  // Chargement du jeu, suivi pour l'écran de chargement ; dernier pourcentage envoyé au serveur.
  private loading: LoadingTracker;
  private sentLoadPercent = -1;
  // Opens the gate of the downloads that wait for the loading screen (see loadGate.ts).
  private releaseBackgroundDownloads: () => void;
  // The page was hidden at some point while loading (other app, locked screen): its loading time includes that pause.
  private hiddenWhileLoading = typeof document !== "undefined" && document.visibilityState === "hidden";
  // Private room: stops the title of the tab from calling the player back.
  private stopCalling = () => {};
  // Names of the players who ask to trade places with us (private room).
  private swapAskers: string[] = [];
  // When the bell last rang for each of them (ms).
  private swapRang = new Map<string, number>();
  private readonly onVisibility = () => {
    if (document.visibilityState === "hidden" && this.loading.progress < 1) this.hiddenWhileLoading = true;
  };
  private pingTimer: ReturnType<typeof setInterval>;
  // Prédiction du déplacement de son propre personnage.
  private predictor = new MovementPredictor();
  private targetVelocity = new VelocityTracker();
  // Instant d'envoi de la mesure en cours (null si elle a répondu) ; jeu arrêté (réponses ignorées).
  private pingSentAt: number | null = null;
  private disposed = false;
  private perfBench: PerfBench | null = null;
  // Personnage survolé par la souris (contour), et souris au-dessus du canvas.
  private hoveredId: string | null = null;
  private hoveredColor: Color3 | null = null;
  // Dernier calcul du survol : souris immobile, il n'est refait que HOVER_REFRESH_MS plus tard (les personnages bougent).
  private hoverCheck = { x: NaN, y: NaN, at: 0, active: false };
  private pointerInside = false;

  private canvas: HTMLCanvasElement;

  // (See QUIET_ON_ARRIVAL.)
  private quietUntil = 0;

  constructor(
    // Canvas, engine, scene, map, characters: possibly made ready on the home screen (see arenaKit.ts).
    private kit: ArenaKit,
    overlayElement: HTMLElement,
    private room: Room,
  ) {
    const canvas = (this.canvas = kit.canvas);
    this.engine = kit.engine;
    // The canvas was not in the page until now.
    this.engine.resize();
    this.renderScale = new RenderScale(this.engine, () => {
      const phase = this.matchState.phase;
      // Pas derrière l'écran de chargement : l'arène n'y est presque pas dessinée, les images/s n'y voudraient rien dire.
      return (phase === "preparation" || phase === "fighting") && this.loading.progress >= 1;
    });
    this.scene = kit.scene;
    this.renderScale.attachScene(this.scene);
    // Banc de mesure des performances (?bench) : résultats affichés à l'écran.
    if (new URLSearchParams(location.search).has("bench")) {
      this.perfBench = new PerfBench(this.engine, this.scene, canvas);
    }
    // Le chargement commence dès la salle d'attente ; le serveur attend que chacun ait fini avant la préparation.
    this.loading = new LoadingTracker(() => this.sendLoadProgress());
    this.releaseBackgroundDownloads = holdBackgroundDownloads();

    this.camera = new CameraController(this.scene, canvas);
    this.projector = new ScreenProjector(this.scene, canvas);
    this.overlay = new WorldOverlay(overlayElement, this.projector);
    this.targetPointer = new TargetPointer(overlayElement);
    this.hitGlow = new HitGlow(overlayElement);
    // Marques des sorts posées sur le sol.
    this.spellEffects = new SpellEffects(this.scene, (x, z) => this.mapStage?.surfaceAt(x, z) ?? terrainHeight(x, z));
    this.spellEffects.fireball.pillars = () => this.pillars();
    this.iceWalls = new IceWallFx(this.scene, this.spellEffects.bolts, this.spellEffects.fxMarks);
    this.rifts = new RiftFx(this.scene, this.spellEffects.bolts, this.spellEffects.fxMarks);
    this.spellLighting = kit.spellLighting;
    this.sandDust = new SandDust(this.scene);
    // An enemy thrown back by a Holy Shockwave lands: its crown of dust.
    this.spellEffects.holy.onLanding = (actor) => {
      const player = this.players.get(actor.sessionId);
      if (player) this.sandDust.landing(player, this.sandAt());
    };
    // Le chargement attend que l'écran de choix ait affiché ses personnages (voir lobbyPriority) : préchargement, mais
    // aussi les personnages des joueurs déjà connus (bots, coéquipiers), qui passent par les mêmes fichiers. L'attente
    // compte dans le chargement : la barre n'atteint pas 100 % avant que le reste soit lancé (le serveur croirait sinon
    // que le joueur a fini).
    const lobbyFirst = waitForLobby(LOBBY_PRIORITY_MAX_MS).then(async () => {
      if (!this.disposed && this.matchState.phase === "classSelect") void prefetchFromLobby();
      await this.arenaTurn();
      // (A game already left must not stop the download of the home screen, or of the next lobby.)
      if (!this.disposed) stopArenaPrefetch();
    });
    this.characterAssets = kit.assets;
    this.characterAssets.gate = lobbyFirst;
    this.works = new WorksFx(this.scene, this.spellEffects.bolts, this.characterAssets, (at, towards, puffs, scale) => this.spellEffects.marksman.dust(at, towards, puffs, scale));
    this.spellEffects.melee.onDouble = (striker, target, at) => {
      const [from, to] = [this.players.get(striker.sessionId), this.players.get(target.sessionId)];
      if (from && to) this.spellEffects.gloves.land(from, to, at);
    };
    this.crowdFx = new CrowdFx(this.scene, this.spellEffects.bolts, this.spellEffects.fxMarks, (at, towards, puffs, scale) => this.spellEffects.marksman.dust(at, towards, puffs, scale));
    void this.loading.track(
      lobbyFirst.then(() => {
        if (this.disposed) return;
        const track = <T>(task: Promise<T>, weight?: number) => this.loading.track(task, weight);
        // Chaque lancement à part : une erreur dans l'un ne doit pas empêcher de déclarer les suivants (la barre
        // atteindrait sinon 100 % sans eux).
        const launches = [
          () => this.characterAssets.preload(track, SKIRMISH_FIRST_CLASSES),
          // With the replaced common sounds (elimination announcement…), so they play on time the first time.
          () => audio.preloadGame(gameSounds(ARENA_SOUND_RECIPES), [], track),
          // La carte : sol, décors (même géométrie que celle du serveur).
          () => void track(this.loadMap(), 30),
          () => void track(rehearse(this.scene, [...this.spellEffects.rehearsals(), () => this.iceWalls.rehearse(), () => this.rifts.rehearse(), () => this.works.rehearse(), () => this.crowdFx.rehearse()], () => this.disposed), 10),
        ];
        for (const launch of launches) {
          try {
            launch();
          } catch (error) {
            console.error(error);
          }
        }
      }),
    );
    this.gameAudio = new GameAudio(this.camera, this.room.sessionId);
    // Les pistes de sons des compétences réglées passent par l'audio du jeu (spatialisé).
    this.spellEffects.scenery.sounds = this.gameAudio.sink;
    this.spellEffects.siege.assets = this.spellEffects.trap.assets = this.characterAssets;
    this.works.sounds = this.spellEffects.grave.sounds = this.spellEffects.craftSounds = (cue, at) => {
      // (One who comes into a match under way: what already stands there makes no sound.)
      if (this.visiting && this.loading.progress < 1) this.quietUntil = performance.now() + QUIET_ON_ARRIVAL;
      return performance.now() < this.quietUntil ? null : this.gameAudio.heard(cue, at);
    };

    this.shadows = this.kit.shadows;
    this.mapStage = this.kit.stage;
    this.createTargetMarker();
    this.bindState();
    this.bindMessages();
    this.sendLoadProgress();
    document.addEventListener("visibilitychange", this.onVisibility);

    this.keyboard = new KeyboardInput(
      (keys) => {
        this.moveKeys = keys;
        // En mode spectateur, les touches déplacent la caméra, pas le personnage.
        if (!this.isSpectating) this.sendMove();
      },
      (action) => this.handleAction(action),
    );
    if (IS_TOUCH) {
      this.joystick = new TouchJoystick(canvas.parentElement!, (vector) => {
        this.stick = vector;
        // Le pouce bouge sans cesse : resendMoveIfChanged limite les envois (YAW_RESEND_*), sauf départ et arrêt.
        if (!this.isSpectating) this.resendMoveIfChanged();
      }, (clientX, clientY) => {
        // Toucher bref sur la moitié gauche (zone du joystick) : ciblage, comme ailleurs à l'écran.
        const rect = canvas.getBoundingClientRect();
        const sessionId = this.playerUnderPointer(clientX - rect.left, clientY - rect.top);
        if (sessionId) this.setTarget(sessionId);
      });
    }
    this.scene.onPointerObservable.add((info) => this.handlePointer(info));
    // Survol et clic sont calculés par le jeu (zones de clic seulement, voir playerUnderPointer) : pas de lancer de
    // rayon automatique, et le jeu gère lui-même le curseur.
    this.scene.skipPointerMovePicking = true;
    this.scene.skipPointerDownPicking = true;
    this.scene.doNotHandleCursors = true;
    canvas.addEventListener("pointerenter", this.handlePointerEnter);
    canvas.addEventListener("pointerleave", this.handlePointerLeave);

    // Commandes accessibles depuis l'interface React (choix de classe, lancement anticipé).
    useHudStore.getState().setActions({
      selectClass: (classId) => this.room.send("selectClass", { classId }),
      selectTeam: (team) => this.room.send("selectTeam", { team }),
      setReady: (ready) => this.room.send("ready", { ready }),
      launch: () => this.room.send("launch"),
      announce: (on) => this.room.send("announce", { on }),
      setAccess: (locked, password) => this.room.send("access", { locked, password }),
      kick: (id) => this.room.send("kick", { id }),
      chat: (message) => this.room.send("chat", message),
      enterMatch: () => this.room.send("enterMatch"),
      askSwap: (id) => this.room.send("askSwap", { id: id ?? "" }),
      answerSwap: (id, accept) => this.room.send("answerSwap", { id, accept }),
      setSkill: (skill) => this.room.send("skill", { skill }),
      setBars: (bars) => this.room.send("bars", { bars }),
      forceStart: () => this.room.send("forceStart"),
      buy: (item) => this.room.send("buy", { item }),
      shopReady: (ready) => this.room.send("shopReady", { ready }),
      drink: () => this.drink(),
      aimCrowd: () => this.aimCrowd(),
      selectTarget: (playerId) => this.setTarget(playerId),
      selectSelf: () => this.setTarget(this.room.sessionId),
      castAbility: (abilityId) => this.castAbility(abilityId),
      aimStart: (abilityId) => this.startAim(abilityId, true),
      aimDrag: (abilityId, dx, dy) => {
        const touch = this.aiming?.abilityId === abilityId && this.aiming.touch;
        if (!touch) return;
        touch.dx = dx;
        touch.dy = dy;
        if (Math.hypot(dx, dy) >= AIM_DEAD_ZONE) touch.dragged = true;
      },
      aimEnd: (abilityId, cast) => {
        if (this.aiming?.abilityId !== abilityId) return;
        if (cast) this.confirmAim();
        else this.cancelAim();
      },
      attack: () => this.handleAction("toggleAttack"),
      attackStart: () => this.attackStart(),
      attackDrag: (dx, dy) => {
        if (!this.thumbAttack) return;
        this.thumbAttack.dx = dx;
        this.thumbAttack.dy = dy;
      },
      attackEnd: (lifted) => this.attackEnd(lifted),
    });

    useHudStore.getState().setMatchTold(false);

    // En développement : scène et joueurs accessibles depuis la console du navigateur.
    if (import.meta.env.DEV) {
      Object.assign(window, { scene: this.scene, players: this.players, characterAssets: this.characterAssets, mapStage: () => this.mapStage, audio, announcer: this.announcer, spellEffects: this.spellEffects });
    }

    this.measurePing();
    this.pingTimer = setInterval(() => this.measurePing(), PING_INTERVAL_MS);

    this.engine.runRenderLoop(() => this.renderFrame());
    window.addEventListener("resize", this.handleResize);
  }

  dispose() {
    this.listeners.abort();
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.stopCalling();
    this.disposed = true;
    this.releaseBackgroundDownloads();
    this.perfBench?.dispose();
    this.targetPointer.dispose();
    this.hitGlow.dispose();
    clearInterval(this.pingTimer);
    useHudStore.getState().setActions(null);
    window.removeEventListener("resize", this.handleResize);
    this.canvas.removeEventListener("pointerenter", this.handlePointerEnter);
    this.canvas.removeEventListener("pointerleave", this.handlePointerLeave);
    this.keyboard.dispose();
    this.joystick?.dispose();
    this.camera.dispose();
    this.overlay.dispose();
    this.projector.dispose();
    this.iceWalls.dispose();
    this.rifts.dispose();
    this.works.dispose();
    this.crowdFx.dispose();
    this.spellEffects.dispose();
    this.sandDust.dispose();
    this.gameAudio.dispose();
    this.arenaAudio.dispose();
    this.announcer.dispose();
    this.endingTimers.forEach(clearTimeout);
    this.room.leave();
    this.renderScale.dispose();
    this.kit.dispose();
  }

  private listeners = new AbortController();
  private renderScale: RenderScale;
  private handleResize = () => this.engine.resize();
  private handlePointerEnter = () => (this.pointerInside = true);
  private handlePointerLeave = () => (this.pointerInside = false);

  // Une mesure à la fois : tant que la précédente n'a pas répondu, on affiche le temps déjà écoulé (le SDK ne garde
  // qu'un envoi en mémoire, une nouvelle mesure ferait passer une réponse tardive pour une réponse rapide).
  // Connexion perdue : plus de chiffre.
  private measurePing() {
    const hud = useHudStore.getState();
    if (!this.room.connection.isOpen) {
      hud.setPing(null);
      return;
    }
    if (this.pingSentAt !== null) {
      hud.setPing(Math.max(hud.ping ?? 0, Math.round(performance.now() - this.pingSentAt)));
      return;
    }
    this.pingSentAt = performance.now();
    this.room.ping((ms) => {
      this.pingSentAt = null;
      if (!this.disposed) useHudStore.getState().setPing(ms);
    });
  }

  // Once the loading screen has all it waits for: what the game only needs later downloads in the background (it was
  // kept out of the loading screen, see loadGate.ts).
  private loadedLater = false;
  private loadLater() {
    if (this.loadedLater || this.disposed) return;
    this.loadedLater = true;
    this.kit.releaseModels();
    this.releaseBackgroundDownloads();
  }

  // Envoie l'avancement du chargement au serveur, à chaque point de pourcentage gagné.
  private sendLoadProgress() {
    const percent = Math.floor(this.loading.progress * 100);
    if (percent === this.sentLoadPercent) return;
    this.sentLoadPercent = percent;
    if (percent >= 100) this.loadLater();
    this.room.send("loadProgress", { progress: percent, ...(this.hiddenWhileLoading && { hidden: true }) });
  }

  // Envoie la commande de déplacement (voir moveInput).
  private sendMove() {
    // Tant que le jeu charge (écran de chargement), le joueur ne voit pas son personnage : pas de commandes.
    if (this.loading.progress < 1) return;
    const input = this.moveInput();
    this.sentInput = input;
    this.sentYaw = input.yaw ?? this.camera.yaw;
    this.lastMoveSent = performance.now();
    const message = { ...input, seq: this.predictor.send(input) };
    if (DEV_INPUT_LAG > 0) setTimeout(() => this.room.send("input", message), DEV_INPUT_LAG);
    else this.room.send("input", message);
  }

  // Commande de déplacement : les touches font courir dans les directions de l'écran (haut, bas, gauche, droite et
  // diagonales, à pleine vitesse), le personnage tourné dans le sens de sa course. À l'arrêt, pendant une incantation
  // ou une attaque, il fait face à sa cible ennemie. Le serveur reçoit « avancer, orienté dans telle direction »
  // (commande « steer »).
  private moveInput(): MoveInput {
    const dir = this.moveDirection();
    if (dir.x !== 0 || dir.z !== 0) return { ...NO_INPUT, up: true, steer: true, yaw: Math.atan2(dir.x, dir.z) };
    const self = this.self;
    if (!self) return NO_INPUT;
    // En incantation : la cible du début du sort ; en attaque : la cible actuelle.
    const casting = self.state.castAbility !== "";
    const targetId = casting ? this.castTargetId : self.state.attacking ? this.targetId : null;
    const target = targetId ? this.players.get(targetId) : undefined;
    if (target?.isAlive && target.state.team !== self.state.team) {
      return { ...NO_INPUT, steer: true, yaw: facingTowards(self.state, target.state) };
    }
    return NO_INPUT;
  }

  // Direction voulue dans le monde : le joystick s'il est tenu (toutes les directions), sinon les touches. Les deux sont
  // dans le repère de l'écran : haut de l'écran = direction où regarde la caméra.
  // 3v3 format, during the opening shot (and the glide back), the controls keep the game view's directions.
  private moveDirection(): { x: number; z: number } {
    const stick = this.stick;
    const yaw = this.openingShot > 0 ? SIDE_VIEW : this.camera.yaw;
    if (!stick) return inputToDirection({ ...this.moveKeys, yaw });
    const f = forwardOf(yaw);
    const r = rightOf(yaw);
    return { x: f.x * stick.y + r.x * stick.x, z: f.z * stick.y + r.z * stick.x };
  }

  // La commande change sans que le joueur touche au clavier (cible qui se déplace, attaque lancée, incantation) : on
  // la renvoie, sans dépasser une commande toutes les YAW_RESEND_MS.
  private resendMoveIfChanged() {
    const next = this.moveInput();
    const sent = this.sentInput;
    const sameKeys = next.up === sent.up && next.down === sent.down && next.left === sent.left && next.right === sent.right && !!next.steer === !!sent.steer;
    if (!sameKeys) return this.sendMove();
    const yaw = next.yaw ?? this.sentYaw;
    const turned = Math.abs(Math.atan2(Math.sin(yaw - this.sentYaw), Math.cos(yaw - this.sentYaw)));
    if (next.steer && turned > YAW_RESEND_THRESHOLD && performance.now() - this.lastMoveSent > YAW_RESEND_MS) this.sendMove();
  }

  // 3v3 format: the gates of the pens follow the server, the cooldowns shown start afresh with each round, and the wall
  // of the zone that closes in at the end of a long round.
  private shownRound = 0;
  private openingCheered = false;
  // Seconds since the opening of the match began.
  private openingElapsed(): number {
    return SKIRMISH.intro - (this.matchState.phaseTimeLeft - SKIRMISH.countdown);
  }
  private shrinkWall: Mesh | null = null;
  private updateSkirmishScene() {
    const state = this.matchState;
    // The opening: the announcer's welcome, then the crowd roars as the gates rise for the first time.
    const hidden = this.arenaHidden(state.phase);
    if (state.round === 1 && state.phase === "preparation" && !hidden) {
      if (state.intro) this.announcer.opening(this.openingElapsed());
      else if (!state.gatesOpen) this.openingCheered = false;
      else if (!this.openingCheered) {
        this.openingCheered = true;
        this.mapStage?.crowdCheer();
      }
    }
    this.mapStage?.setGates(!!state.gatesOpen);
    const round = state.round ?? 0;
    if (round !== this.shownRound) {
      this.shownRound = round;
      useHudStore.getState().clearCooldowns();
      this.gameAudio.clearReadySounds();
      // The server forgot the keys held when it put everyone back in the pens: say them again.
      this.sendMove();
    }
    const radius = state.phase === "fighting" ? (state.shrinkRadius ?? 0) : 0;
    if (radius <= 0) {
      this.shrinkWall?.setEnabled(false);
      return;
    }
    let wall = this.shrinkWall;
    if (!wall) {
      wall = this.shrinkWall = CreateCylinder("shrink-wall", { diameter: 2, height: 6, tessellation: 64, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      const material = new StandardMaterial("shrink-wall", this.scene);
      material.emissiveColor = new Color3(1, 0.25, 0.15);
      material.disableLighting = true;
      material.alpha = 0.22;
      wall.material = material;
      wall.isPickable = false;
      wall.position.y = 3;
    }
    wall.setEnabled(true);
    wall.scaling.set(radius, 1, radius);
  }

  // Private room, come during the match: one watches until the next round.
  private get entrant() {
    return this.matchState.entrants?.get(this.room.sessionId);
  }

  // One only watches, from the stands.
  private get watcher() {
    return this.matchState.watchers?.get(this.room.sessionId);
  }

  // Without a character in the match: come in the middle of it, or only to watch.
  private get visiting(): boolean {
    return !!this.entrant || !!this.watcher;
  }

  // One's team, that of one's character or the one it will come in (none for who watches).
  private get team(): number | undefined {
    return this.self?.state.team ?? this.entrant?.team;
  }

  private isEnemy(player: PlayerVisual): boolean {
    const team = this.team;
    return team !== undefined && player.state.team !== team;
  }

  // Mort pendant le combat : la caméra devient libre.
  private get isSpectating(): boolean {
    const self = this.self;
    if (!self) return this.visiting;
    return !!self && (FILMING || (!self.isAlive && this.matchState.phase === "fighting"));
  }

  // Filming mode: the point the camera eases towards, chosen again every FILMING_PICK_EVERY seconds.
  private filmingGoal: Vector3 | null = null;
  private filmingPickIn = 0;
  private filmingTime = 0;
  private filmingStarted = false;
  // Camera heading when filming started: the sweep swings around it.
  private filmingAlpha = 0;
  private followAction(focus: Vector3, dt: number) {
    this.filmingTime += dt;
    if (!this.filmingStarted) {
      this.filmingStarted = true;
      // Hooks for the recording script run in the page: the game's sound effects, and the filming player's camp
      // (0: Dawn, 1: Dusk).
      (window as Window & { filming?: unknown }).filming = {
        sound: () => audio.filmingCapture(),
        camp: () => this.self?.state.team ?? null,
      };
      this.camera.camera.radius = FILMING_RADIUS;
      this.filmingAlpha = this.camera.camera.alpha;
    }
    this.camera.camera.alpha = this.filmingAlpha + Math.sin((this.filmingTime / FILMING_SWEEP_PERIOD) * Math.PI * 2) * FILMING_SWEEP;
    this.filmingPickIn -= dt;
    if (!this.filmingGoal || this.filmingPickIn <= 0) {
      this.filmingPickIn = FILMING_PICK_EVERY;
      const alive = [...this.players.values()].filter((p) => p.isAlive && p !== this.self);
      const active = alive.filter((p) => p.state.attacking || p.state.castAbility !== "");
      const pool = active.length ? active : alive;
      let best: PlayerVisual[] = [];
      for (const p of pool) {
        const group = pool.filter((o) => Math.hypot(o.root.position.x - p.root.position.x, o.root.position.z - p.root.position.z) <= FILMING_FIGHT_RADIUS);
        if (group.length > best.length) best = group;
      }
      if (best.length) {
        const goal = new Vector3();
        for (const p of best) goal.addInPlace(p.root.position);
        this.filmingGoal = goal.scaleInPlace(1 / best.length);
      }
    }
    if (!this.filmingGoal) return;
    const ease = 1 - Math.exp(-FILMING_EASE * dt);
    focus.x += (this.filmingGoal.x - focus.x) * ease;
    focus.z += (this.filmingGoal.z - focus.z) * ease;
  }

  // Suit son personnage, ou en mode spectateur un point que l'on déplace avec ZQSD.
  private updateCamera(dt: number) {
    const self = this.self;
    if (!self && !this.visiting) return;
    // Fixed camera, alive or spectating, set every frame. The arena is seen from the side, the same for both camps: each
    // has the other as far across the screen (Dawn on the left, Dusk on the right), so neither sees further ahead than
    // the other.
    this.camera.faceTowards(SIDE_VIEW);
    if (self && this.updateOpeningShot(self, dt)) return;
    if (self && !this.isSpectating) {
      // Retour à la vie (Résurrection) : la caméra revient sur le personnage et les touches lui sont rendues.
      if (this.spectatorFocus) {
        this.spectatorFocus = null;
        this.sendMove();
      }
      // La caméra suit le sol sous le personnage : projeté en l'air, on le voit s'envoler.
      const followed = self.root.position.clone();
      followed.y = self.groundY;
      followed.addInPlace(this.updateFraming(self, dt));
      this.keepArenaInView(followed, self.state.team);
      this.camera.follow(followed, self.root.position);
      this.resendMoveIfChanged();
      return;
    }
    // Le cadrage de combat ne sert plus : le point libre part de là où regardait la caméra (pas de saut), et le
    // décalage est oublié (pas de retour vers l'ancienne cible à la résurrection).
    if (!this.spectatorFocus) {
      // (Who waits to come in: the middle of the arena.)
      this.spectatorFocus = self ? this.camera.camera.target.clone() : Vector3.Zero();
      this.framingOffset.setAll(0);
    }
    if (this.showOwnSeat(dt)) return;
    const dir = this.moveDirection();
    const limit = ARENA_SIZE / 2;
    if (FILMING) this.followAction(this.spectatorFocus, dt);
    this.spectatorFocus.x = Math.max(-limit, Math.min(limit, this.spectatorFocus.x + dir.x * SPECTATOR_SPEED * dt));
    this.spectatorFocus.z = Math.max(-limit, Math.min(limit, this.spectatorFocus.z + dir.z * SPECTATOR_SPEED * dt));
    this.spectatorFocus.y = terrainHeight(this.spectatorFocus.x, this.spectatorFocus.z);
    this.camera.follow(this.spectatorFocus);
  }

  // Who comes to watch first sees their seat in the stands, then the camera slides to the arena. True meanwhile.
  private seatShot = 0;
  private showOwnSeat(dt: number): boolean {
    if (!this.watcher || this.seatShot >= SEAT_SHOT.hold + SEAT_SHOT.slide || this.arenaHidden(this.matchState.phase)) return false;
    const head = this.mapStage?.watcherHead(this.watcher.place);
    if (!head) return false;
    // (The first images of the arena are slow: they do not count for more.)
    this.seatShot += Math.min(dt, 0.05);
    const away = Math.min(1, Math.max(0, (this.seatShot - SEAT_SHOT.hold) / SEAT_SHOT.slide));
    this.camera.follow(Vector3.Lerp(new Vector3(head.x, head.y - 1, head.z), this.spectatorFocus!, away * away * (3 - 2 * away)));
    return true;
  }

  // Names of those who watch, above their seats.
  private updateWatchers() {
    const { watchers } = this.matchState;
    const painted = !!this.mapStage?.crowdPainted;
    this.overlay.keepWatchers(watchers);
    watchers?.forEach(({ name, place }, id) => this.overlay.setWatcher(id, name, id === this.room.sessionId, (painted && this.mapStage?.watcherHead(place)) || null));
  }

  // 3v3 arena: near a pen, at an end of the arena, a camera centred on the character would show as much sky as sand. The
  // point followed stays within SIDE_VIEW_REACH of the centre along the line of the pens (the same for both camps); the
  // character then stands off the middle of the screen, towards its end.
  private keepArenaInView(followed: Vector3, team: number) {
    const zone = startZoneOf(team);
    const length = Math.hypot(zone.x, zone.z);
    if (!length) return;
    const axis = { x: zone.x / length, z: zone.z / length };
    const along = followed.x * axis.x + followed.z * axis.z;
    const excess = Math.abs(along) - SIDE_VIEW_REACH;
    if (excess <= 0) return;
    followed.x -= axis.x * Math.sign(along) * excess;
    followed.z -= axis.z * Math.sign(along) * excess;
  }

  // 3v3 format, first round: the camera comes slowly closer over the whole arena while the announcer welcomes everyone, then
  // glides back above the character as the gates rise. True while the shot holds the camera.
  private openingShot = 0;
  private openingClock = 0;
  private updateOpeningShot(self: PlayerVisual, dt: number): boolean {
    const shown = !!this.matchState.intro && this.matchState.phase === "preparation";
    // Straight into the shot: the loading screen was hiding the arena.
    this.openingShot = shown ? 1 : Math.max(0, this.openingShot - dt / WELCOME_SHOT.back);
    const blend = smoothstep(this.openingShot);
    if (shown) {
      // (Our own clock between the updates of the server, for a smooth travel.)
      const told = this.openingElapsed();
      this.openingClock += dt;
      if (Math.abs(told - this.openingClock) > OPENING_DRIFT) this.openingClock = told;
    }
    const travel = Math.max(0, Math.min(1, this.openingClock / SKIRMISH.intro));
    const zone = startZoneOf(self.state.team);
    this.camera.shot(blend, Math.atan2(zone.x, zone.z), WELCOME_SHOT.beta, WELCOME_SHOT.from + (WELCOME_SHOT.to - WELCOME_SHOT.from) * travel);
    if (blend <= 0) return false;
    const followed = self.root.position.clone();
    followed.y = self.groundY;
    this.keepArenaInView(followed, self.state.team);
    this.camera.follow(Vector3.Lerp(followed, new Vector3(0, WELCOME_SHOT.height, 0), blend), self.root.position);
    this.resendMoveIfChanged();
    return true;
  }

  // Cadrage de combat : décalage vers l'ennemi visé proche (voir FRAMING_*), lissé.
  private updateFraming(self: PlayerVisual, dt: number): Vector3 {
    const target = this.targetId ? this.players.get(this.targetId) : undefined;
    const goal = new Vector3();
    if (target && target.isAlive && target.root.isEnabled() && target.state.team !== self.state.team) {
      const dx = target.root.position.x - self.root.position.x;
      const dz = target.root.position.z - self.root.position.z;
      const length = Math.hypot(dx, dz);
      if (length <= FRAMING_RANGE && length > 0) {
        // Le décalage s'efface progressivement sur les 6 derniers mètres, pour ne pas sauter à la limite.
        const fade = Math.min(1, (FRAMING_RANGE - length) / FRAMING_FADE);
        const offset = Math.min(length * FRAMING_SHARE, FRAMING_MAX_OFFSET) * fade;
        goal.set((dx / length) * offset, 0, (dz / length) * offset);
      }
    }
    this.framingOffset.addInPlace(goal.subtract(this.framingOffset).scale(1 - Math.exp(-FRAMING_RATE * dt)));
    return this.framingOffset;
  }

  // Décor de la carte : chargé avec le reste.
  private async loadMap() {
    const stage = this.mapStage;
    if (!stage) return;
    await this.kit.loadMap();
    if (this.disposed) return;
    this.gameAudio.groundAt = (x, z) => stage.groundKind(x, z);
  }

  // Anneau (rouge, vert ou gris) affiché sous la cible actuelle.
  private createTargetMarker() {
    this.targetMarker = CreateTorus("targetMarker", { diameter: 1.9, thickness: 0.11, tessellation: 48 }, this.scene);
    const material = new StandardMaterial("targetMarkerMat", this.scene);
    material.emissiveColor = TARGET_MARKER_COLOR;
    material.disableLighting = true;
    this.targetMarker.material = material;
    this.targetMarkerMaterial = material;

    this.selfMarker = CreateTorus("selfMarker", { diameter: 1.5, thickness: 0.07, tessellation: 48 }, this.scene);
    const selfMaterial = new StandardMaterial("selfMarkerMat", this.scene);
    selfMaterial.emissiveColor = SELF_MARKER_COLOR;
    selfMaterial.disableLighting = true;
    this.selfMarker.material = selfMaterial;
    this.selfMarker.isPickable = false;
    this.selfMarker.setEnabled(false);
    // Inside the thin ring, a soft glow that fades towards the feet.
    const glow = CreateDisc("selfMarkerGlow", { radius: 0.75, tessellation: 48 }, this.scene);
    const fade = new DynamicTexture("selfMarkerFade", 128, this.scene, true);
    const pen = fade.getContext();
    const ramp = pen.createRadialGradient(64, 64, 26, 64, 64, 64);
    ramp.addColorStop(0, "rgba(255,255,255,0)");
    ramp.addColorStop(1, "rgba(255,255,255,0.5)");
    pen.fillStyle = ramp;
    pen.fillRect(0, 0, 128, 128);
    fade.update();
    fade.hasAlpha = true;
    const glowMaterial = new StandardMaterial("selfMarkerGlowMat", this.scene);
    glowMaterial.emissiveColor = SELF_MARKER_COLOR;
    glowMaterial.disableLighting = true;
    glowMaterial.opacityTexture = fade;
    glowMaterial.backFaceCulling = false;
    glow.material = glowMaterial;
    glow.rotation.x = Math.PI / 2;
    glow.position.y = -0.04;
    glow.isPickable = false;
    glow.parent = this.selfMarker;
    this.targetMarker.isPickable = false;
    this.targetMarker.setEnabled(false);
  }

  private bindState() {
    const callbacks = Callbacks.get(this.room);

    callbacks.onAdd("players", (player, sessionId) => {
      const key = sessionId as string;
      const visual = new PlayerVisual(this.scene, player as PlayerView, key, this.characterAssets);
      visual.bolts = this.spellEffects.bolts;
      this.players.set(key, visual);
    });

    callbacks.onRemove("players", (_player, sessionId) => {
      const key = sessionId as string;
      this.players.get(key)?.dispose();
      this.overlay.removePlayer(key);
      this.players.delete(key);
      if (this.targetId === key) this.setTarget(null);
      if (this.hoveredId === key) {
        this.hoveredId = null;
        this.hoveredColor = null;
        this.hoverCheck.at = 0;
      }
    });
  }

  // The local player's attack or ability lands (not a damage over time tick): the target flashes, at the projectile's
  // arrival for a projectile spell.
  private flashHit(event: CombatEvent, target: PlayerVisual) {
    if (event.sourceId !== this.room.sessionId || event.targetId === event.sourceId || !event.amount || event.dot) return;
    const strong = !!event.crit || event.amount >= HEAVY_HIT;
    const delay = outcomeDelay(event.abilityId);
    if (!delay) {
      target.flashHit(strong, !!event.killed);
      return;
    }
    setTimeout(() => {
      if (!this.disposed) target.flashHit(strong, !!event.killed);
    }, delay * 1000);
  }

  // Coup reçu : lueur rouge au bord de l'écran, du côté de l'attaquant pour un coup de mêlée qu'on voit venir, tout
  // autour sinon (sort, dégât sur la durée, attaquant caché) ; un sort à projectile s'allume à son arrivée.
  private showHitGlow(event: CombatEvent) {
    const self = this.self;
    if (!self || !event.amount) return;
    const source = event.melee ? this.players.get(event.sourceId) : undefined;
    const relative = source && source !== self ? hitDirection(source.root.position.subtract(self.root.position), this.camera.yaw) : null;
    const delay = event.sourceId !== event.targetId ? outcomeDelay(event.abilityId) : 0;
    this.hitGlow.hit(relative, event.dot ? DOT_STRENGTH : hitStrength(event.amount, self.state.maxHp), delay * 1000);
  }

  private bindMessages() {
    const hud = useHudStore.getState();
    // Come during the match, the arena still loading: the fight is neither seen nor heard.
    const behindLoading = () => this.visiting && this.loading.progress < 1;
    this.room.onMessage("combat", (event: CombatEvent) => {
      if (behindLoading()) return;
      // (An enemy out of our sight: a number, a sound or a spark on her would tell where she is.)
      if (event.kind !== "wellTimed" && this.players.get(event.targetId)?.unseen) return;
      if (event.targetId === this.room.sessionId) this.noteWound(event);
      this.showCombatText(event);
      this.gameAudio.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId));
      // Auto-attaque : le personnage qui frappe joue son coup (a caster's bolt played its gesture when thrown).
      if (event.abilityId === AUTO_ATTACK_ID && SWING_EVENTS.has(event.kind)) {
        const striker = this.players.get(event.sourceId);
        if (striker && !shootsBolts(striker.state.classId)) striker.playAttack(this.players.get(event.targetId));
      }
      if (event.double) this.struckDouble(event);
      this.spellEffects.targets.onCombat(event);
      this.spellEffects.bale.onCombat(event);
      this.spellEffects.holy.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId));
      this.spellEffects.melee.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId));
      this.spellEffects.guard.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId), (id) => this.players.get(id));
      this.spellEffects.blood.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId));
      if (event.kind === "damage" || event.kind === "absorbed") this.spellEffects.fireball.onHit(event.abilityId, this.players.get(event.sourceId), this.players.get(event.targetId));
      if (event.abilityId === "contract" && (event.kind === "damage" || event.kind === "absorbed")) {
        const prey = this.players.get(event.targetId);
        if (prey) this.spellEffects.marksman.onPaid(prey);
      }
      if (event.kind === "parried") this.spellEffects.fireball.onParried(event.abilityId, this.players.get(event.sourceId), this.players.get(event.targetId));
      this.spellEffects.dawn.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId));
      if (event.kind === "sheltered") {
        const [shooter, target] = [this.players.get(event.sourceId), this.players.get(event.targetId)];
        if (shooter && target) this.spellEffects.sheltered(event.abilityId, shooter, target);
      }
      this.spellEffects.grave.onCombat(event, this.players.get(event.targetId));
      this.playReaction(event);
      this.spellEffects.arcane.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId));
      // A Divine Shield bursts once used up.
      if (event.kind === "absorbed" && event.detail === "shieldBroken") {
        const target = this.players.get(event.targetId);
        if (target) this.spellEffects.bubblePop(target.root);
      }
      if (event.kind === "damage" && event.targetId === this.room.sessionId) this.showHitGlow(event);
      if (event.kind === "damage") {
        const target = this.players.get(event.targetId);
        // Coup critique : gerbe d'étincelles dorées ; sort de feu : la cible brûle un instant.
        if (target && event.crit) this.spellEffects.critHit(target.root);
        if (target) this.spellEffects.magicHit(event.abilityId, target.root);
        if (target) this.flashHit(event, target);
      }
      // An ability used at the right moment. By oneself: its slot lights up, with a word on the portrait that the announcer
      // says. By anyone: the whole arena saw it, the crowd reacts.
      if (event.kind === "wellTimed") {
        let said = false;
        if (event.sourceId === this.room.sessionId) {
          const word = wordFor(event);
          useHudStore.getState().showWellTimed(event.abilityId, word);
          said = this.announcer.wellTimed(word);
        }
        this.mapStage?.crowdGasp(said);
      }
      if (event.kind === "resurrect") {
        const target = this.players.get(event.targetId);
        if (target) this.spellEffects.revived(event.abilityId, target.root);
      }
    });
    this.room.onMessage("umbrella", (message: UmbrellaThrown) => {
      if (!behindLoading()) this.spellEffects.dawn.onThrown(message, this.players.get(message.casterId));
    });
    this.room.onMessage("crowdThrow", (message: CrowdThrow) => {
      if (behindLoading()) return;
      const hand = this.mapStage?.crowdThrow(message.from.x, message.from.z) ?? message.from;
      this.crowdFx.throw(message, hand);
      this.gameAudio.onCrowdThrow(message);
      const payer = this.players.get(message.playerId)?.state;
      if (payer) hud.showCrowdSide({ item: message.item, classId: payer.classId, camp: payer.team, mine: message.playerId === this.room.sessionId, ally: payer.team === (this.team ?? 0) });
      this.announcer.crowd(message.item);
    });
    this.room.onMessage("kill", (event: KillEvent) => {
      if (behindLoading()) return;
      this.mapStage?.crowdCheer(1 - event.victimTeam);
      this.announcer.kill(event);
      const myTeam = this.team ?? (this.watcher ? 0 : undefined);
      if (myTeam === undefined) return;
      hud.addKill({
        victimName: this.playedBy(event.victimName),
        victimAlly: event.victimTeam === myTeam,
        victimClass: event.victimClass,
        victimCamp: event.victimTeam,
        killerName: this.playedBy(event.killerName),
        killerClass: event.killerClass ?? "",
        killerAlly: event.killerTeam === myTeam,
        killerCamp: event.killerTeam,
        abilityId: strikeOf(event.abilityId),
      });
    });
    this.room.onMessage("summary", (summary: MatchSummary) => hud.setSummary({ ...summary, selfId: this.room.sessionId }));
    this.room.onMessage("xp", (event: XpEvent) => hud.gainXp(event));
    this.room.onMessage("interrupt", (event: InterruptEvent) => {
      const caster = this.players.get(event.casterId);
      if (caster) this.overlay.addText(caster.root, t("float.interrupted"), "info");
      caster?.interruptCast();
    });
    this.room.onMessage("ability", (event: AbilityUsedEvent) => {
      if (behindLoading()) return;
      // A caster's basic attack: the bolt leaves its free hand (not an ability: no ability gesture, effect or mark).
      if (event.abilityId === AUTO_ATTACK_ID) {
        const shooter = this.players.get(event.casterId);
        const target = this.players.get(event.targetId);
        if (!shooter || !target) return;
        const hand = shooter.playShot(target);
        this.spellEffects.basicBolt(shooter.state.classId, hand, target.root, shooter.camp, shooter.sessionId);
        if (event.double) this.spellEffects.gloves.onShot(shooter, target.root, hand);
        this.gameAudio.onShot(shooter);
        return;
      }
      // A fire elemental's fireball: a bolt of fire from its face (no gesture: it has no body to play one).
      if (event.abilityId === "elementalBolt") {
        const shooter = this.players.get(event.casterId);
        const target = this.players.get(event.targetId);
        if (shooter && target) this.spellEffects.basicBolt("flamme", () => shooter.elementalMouth, target.root, shooter.camp, shooter.sessionId);
        return;
      }
      if (shopItem(event.abilityId)) {
        const drinker = this.players.get(event.casterId);
        if (!drinker || drinker.unseen) return;
        this.crowdFx.drink(event.abilityId, drinker);
        return this.gameAudio.onDrink(event.abilityId, drinker.root.position);
      }
      // (Each of her specters strikes, the ballista shoots: no gesture of an ability for what only happens to someone.)
      if (!HAPPENS.has(event.abilityId)) this.players.get(event.casterId)?.playAbility(event.abilityId, this.players.get(event.targetId));
      if (event.abilityId === "dynamiteBlast") this.works.blast(event.casterId);
      if (event.abilityId === "tunnel") this.works.dugThrough(event.casterId);
      const casterPlayer = this.players.get(event.casterId);
      const targetPlayer = this.players.get(event.targetId);
      const myTeam = this.team;
      // Repère des sorts ennemis : leurs zones, et leurs sorts (pas les coups de mêlée) qui atteignent un allié.
      const enemyCaster = !!casterPlayer && myTeam !== undefined && casterPlayer.state.team !== myTeam;
      const ability = getAbility(event.abilityId);
      const mark = {
        // Seules les zones offensives : un Soin de groupe ou un Cri de ralliement ennemi ne menace personne.
        enemyZone: enemyCaster && !!ability && isOffensive(ability),
        enemyHit: enemyCaster && !!ability && isMagic(ability) && targetPlayer?.state.team === myTeam,
        zoneAt: targetPlayer && { x: targetPlayer.state.x, z: targetPlayer.state.z },
      };
      this.spellEffects.play(
        event.abilityId,
        casterPlayer?.root,
        targetPlayer?.root,
        undefined,
        mark,
        casterPlayer?.character ?? null,
        casterPlayer
          ? () => casterPlayer.isAlive && !(["mez", "stun", "rampart", "pacified", "entranced", "toad", "feared"] as const).some((kind) => casterPlayer.hasEffect(kind))
          : undefined,
      );
      if (event.abilityId === "mirrorReturn" || getAbility(event.abilityId)?.effects.some((e) => e.type === "blink" || e.type === "ambush" || e.type === "swapMirror" || e.type === "tunnel")) this.players.get(event.casterId)?.expectBlink();
      // The mirror she trades places with jumps too.
      if (event.abilityId === "passage") for (const unit of this.mirrorsOf(event.casterId)) unit.expectBlink();
      this.spellEffects.targets.onAbility(event.casterId, event.abilityId, event.targetId, this.players);
      this.spellEffects.holy.onAbility(event.abilityId, casterPlayer, targetPlayer, this.players.values());
      this.spellEffects.fireball.onAbility(event.abilityId, casterPlayer, targetPlayer);
      this.spellEffects.melee.onAbility(event.abilityId, casterPlayer, targetPlayer);
      this.spellEffects.guard.onAbility(event.abilityId, casterPlayer);
      this.spellEffects.blood.onAbility(event.abilityId, casterPlayer, targetPlayer);
      this.spellEffects.dawn.onAbility(event.abilityId, casterPlayer, targetPlayer);
      this.spellEffects.arcane.onAbility(event.abilityId, casterPlayer, targetPlayer);
      this.spellEffects.marksman.onAbility(event.abilityId, casterPlayer, targetPlayer);
      this.spellEffects.grave.onAbility(event.abilityId, casterPlayer, targetPlayer);
      this.spellEffects.onCraft(event.abilityId, casterPlayer, targetPlayer);
      if (event.abilityId === "chargeImpact" && casterPlayer) this.sandDust.chargeEnd(casterPlayer, this.sandAt());
      this.gameAudio.onAbility(event.abilityId, this.players.get(event.casterId), this.players.get(event.targetId));
    });
    this.room.onMessage("cooldown", (event: CooldownEvent) => {
      hud.startCooldown(event.abilityId, event.duration, event.resync, event.shared);
      if (event.charges) hud.setCharges(event.abilityId, event.charges);
      // A hastened cooldown (Second Wind) moves its "ready" sound instead of adding one.
      if (!event.shared) this.gameAudio.onCooldown(event.abilityId, event.duration, event.resync);
    });
    this.room.onMessage("error", (event: GameErrorMessage) => hud.flash(errorText(event.code, event.abilityId)));
    // Chargement trop long : un bot a pris notre place, le serveur nous déconnecte. Le jeu s'arrête derrière l'écran.
    this.room.onMessage("replacedByBot", () => this.stopBehind("replaced"));
    // Private room: its host starts the match. Heard and seen from another tab too.
    this.room.onMessage("launch", () => {
      void audio.playTrack(WAR_HORN, { volume: LAUNCH_VOLUME, priority: true });
      this.stopCalling();
      this.swapAskers = [];
      this.stopCalling = callBack(t("party.starting"));
    });
    // Private room: someone asks to trade places with us. (Read here, as the display stops in a hidden tab.)
    this.room.onStateChange(() => {
      const names = this.disposed ? [] : askingUs(this.matchState, this.room.sessionId);
      const before = this.swapAskers;
      if (names.join() === before.join()) return;
      this.swapAskers = names;
      this.stopCalling();
      // The one who has just asked, or one still waiting.
      const name = names.find((n) => !before.includes(n)) ?? names[0];
      if (!name) return;
      const ring = () => audio.play(UI_SOUNDS.call, { priority: true });
      // (Not for one still waiting, nor for one who asks again and again.)
      const now = performance.now();
      if (!before.includes(name) && now - (this.swapRang.get(name) ?? -Infinity) >= SWAP_BELL_MS) {
        this.swapRang.set(name, now);
        ring();
      }
      this.stopCalling = callBack(t("party.swapCall", { name }), ring);
    });
    // Private room: the way into the match being played.
    this.room.onMessage("matchSeat", (seat: MatchSeat) => {
      if (!this.disposed) hud.enterMatch(seat);
    });
    // Lobby: a message, or one of ours refused, sent too soon after the others.
    this.room.onMessage("chat", (message: ChatMessage) => {
      if (this.disposed) return;
      hud.addChat(message);
      const own = this.matchState.partyMembers?.get(message.from)?.session === this.room.sessionId;
      if (!own && !useHudStore.getState().chatMuted.includes(message.from)) audio.play(UI_SOUNDS.click, { volume: 0.5 });
    });
    this.room.onMessage("chatSlow", () => useHudStore.setState((s) => ({ chatSlow: s.chatSlow + 1 })));
    // Private room: the same place taken from another tab.
    this.room.onMessage("elsewhere", () => this.stopBehind("elsewhere"));
    // Turned out by its host, or closed: nobody had touched anything for a while.
    this.room.onMessage("kicked", () => this.stopBehind("kicked"));
    this.room.onMessage("idle", () => this.stopBehind("idle"));
    // The last player has left the match one watches: on to the next one, or the news that they are gone.
    this.room.onMessage("abandoned", () => {
      const { watching, watch } = useHudStore.getState();
      if (!this.disposed && watching) watch(watching);
    });
    // In the lobby, the server is told that someone is there.
    let told = 0;
    const active = () => {
      const now = performance.now();
      if (this.disposed || this.matchState.phase !== "classSelect" || now - told < ACTIVE_EVERY_MS) return;
      told = now;
      this.room.send("active");
    };
    for (const type of ["pointermove", "pointerdown", "keydown"]) window.addEventListener(type, active, { capture: true, passive: true, signal: this.listeners.signal });
    // A lost connection must show: the link opens the lobby again, and leads back into the match.
    this.room.onLeave(() => {
      if (!this.disposed && this.matchState.party && this.matchState.phase !== "ended") this.stopBehind("lost");
    });
  }

  // The match goes on without us, or not at all: everything stops behind the screen that says why.
  private stopBehind(status: ConnectionStatus) {
    if (this.disposed) return;
    this.listeners.abort();
    this.stopCalling();
    // (Its music would go on under the menu's.)
    this.arenaAudio.dispose();
    this.disposed = true;
    // The loading never ends: what waited for it (the menu music) goes on.
    this.releaseBackgroundDownloads();
    clearInterval(this.pingTimer);
    this.renderScale.dispose();
    const hud = useHudStore.getState();
    hud.setPing(null);
    this.engine.stopRenderLoop();
    this.keyboard.dispose();
    this.joystick?.dispose();
    hud.setStatus(status);
  }

  // Indicateur au-dessus de la tête. Le stun est montré en 3D (étoiles autour de la tête, voir StatusFx) ; le mez
  // garde ses « Zzz » ; une cible provoquée porte des points d'exclamation rouges pendant les premières secondes ;
  // Rempart : une tour au-dessus des joueurs protégés, bleue
  // dans son camp, rouge chez l'adversaire. Un mez ou une provocation dont les effets sont réglés (page de réglage)
  // a son propre affichage.
  private indicatorOf(player: PlayerVisual): StatusIndicator | null {
    if (!player.isAlive) return null;
    const own = (kind: string) => this.spellEffects.targets.hasTunedStatus(player.sessionId, kind);
    const enemy = this.isEnemy(player);
    const taunted = player.effectRemaining("taunted") > TAUNT_DURATION - TAUNT_MARK_DURATION;
    if (player.hasEffect("mez")) return own("mez") ? null : "mez";
    if (taunted) return own("taunted") ? null : "taunt";
    if (player.hasEffect("meleeImmune")) return enemy ? "rampartEnemy" : "rampartAlly";
    return null;
  }

  // Texte flottant au-dessus de la cible d'un événement de combat.
  // Le personnage touché réagit : léger recul, coup marqué, projection quand il est stun, parade quand il bloque.
  private playReaction(event: CombatEvent) {
    // Réaction réglée pour l'impact de la compétence (jouée à l'impact par TargetVisuals).
    if (event.kind === "damage" && this.spellEffects.targets.handlesReaction(event.targetId, event.abilityId)) return;
    // Damage over time ticks are not hits: no reaction (it would cut a melee fighter's swing at every tick).
    if (event.kind === "damage" && event.amount && !event.dot) {
      const heavy = event.crit || event.double || event.amount >= HEAVY_HIT;
      this.players.get(event.targetId)?.playReaction(heavy ? "heavy" : "light");
    } else if (event.kind === "cc" && event.detail === "stun") {
      this.players.get(event.targetId)?.playReaction("stun");
    } else if (event.kind === "blocked" && event.detail) {
      // detail : celui qui a bloqué (la cible elle-même, ou le Gardien qui la protège).
      this.players.get(event.detail)?.playReaction("block");
    }
  }

  // A basic attack that the gloves of the shop made double: from afar it has just landed; a blade is followed to where it
  // does (see MeleeFx).
  private struckDouble(event: CombatEvent) {
    const [striker, target] = [this.players.get(event.sourceId), this.players.get(event.targetId)];
    if (!striker || !target) return;
    const { gloves } = this.spellEffects;
    if (!event.melee) gloves.land(striker, target, null, false);
    else if (striker.state.classId === "batisseur") gloves.onPickaxe(striker, target);
    else gloves.onBlow(striker, 0.6);
  }

  private showCombatText(event: CombatEvent) {
    const target = this.players.get(event.targetId);
    if (!target) return;
    const anchor = target.root;
    // Le texte d'un sort à projectile attend que le projectile arrive.
    const delay = event.sourceId !== event.targetId ? outcomeDelay(event.abilityId) : 0;
    // Dealt, healed or received by the local player: its number pops.
    const own = event.sourceId === this.room.sessionId || event.targetId === this.room.sessionId;
    switch (event.kind) {
      case "damage": {
        // Rouge quand ça touche son équipe, clair quand ça touche l'adversaire.
        const ally = target.state.team === this.team;
        // The local player's own hits stand out: bigger, with a pop (see WorldOverlay).
        const mine = event.sourceId === this.room.sessionId;
        // Each bead of a volley has its own number; the rays of the mirrors add up as usual.
        const bead = !!getAbility(event.abilityId)?.bolt?.volley && !this.players.get(event.sourceId)?.state.owner;
        this.overlay.addText(anchor, `-${event.amount}`, ally ? "damageTaken" : mine ? "damageMine" : "damageDealt", event.crit, delay, own, bead, event.double);
        break;
      }
      case "heal":
        if (event.amount) this.overlay.addText(anchor, `+${event.amount}`, "heal", false, delay, own);
        break;
      case "resurrect":
        this.overlay.addText(anchor, t("float.resurrected"), "heal");
        break;
      case "cc":
      case "debuff": {
        if (FLOATING_EFFECTS.has(event.detail ?? "")) this.overlay.addText(anchor, effectLabel(event.detail!), "control", false, delay);
        break;
      }
      default:
        if (INFO_LABELS[event.kind]) this.overlay.addText(anchor, t(INFO_LABELS[event.kind]!), "info", false, delay);
    }
  }

  private get self(): PlayerVisual | undefined {
    return this.players.get(this.room.sessionId);
  }

  private handleAction(action: KeyAction) {
    if (this.loading.progress < 1) return;
    // Entre deux images : relire les effets (le serveur a pu en retirer un depuis la dernière image).
    PlayerVisual.nextFrame();
    if (action.startsWith("group")) {
      const member = this.groupMembers()[Number(action.slice(5)) - 1];
      if (member) this.setTarget(member.sessionId);
      return;
    }
    if (action.startsWith("slot")) {
      const slot = Number(action.slice(4)) - 1;
      const classDef = this.self && playedClass(this.self.state.classId);
      const abilityId = classDef ? barAbilities(classDef)[slot] : undefined;
      if (abilityId) this.castAbility(abilityId);
      return;
    }
    switch (action) {
      case "nextTarget":
        this.cycleTarget();
        break;
      case "clearTarget":
        // Escape gives up aiming. (It no longer drops the target: one always fights somebody, 2027-01-02.)
        if (this.aiming) this.cancelAim();
        break;
      case "targetSelf":
        this.setTarget(this.room.sessionId);
        break;
      case "toggleAttack": {
        // Activer l'attaque sans ennemi vivant en cible : le jeu en choisit un, comme pour une compétence (décidé le
        // 2026-12-12).
        const self = this.self;
        const current = this.targetId ? this.players.get(this.targetId) : undefined;
        if (self?.isAlive && !self.state.attacking && !(current?.isAlive && current.state.team !== self.state.team)) {
          const best = this.bestEnemy({ preferFree: true, preferInRange: true, preferFront: true });
          if (best) this.setTarget(best);
        }
        this.room.send("attack");
        this.restoreMove();
        break;
      }
      case "potion":
        this.drink();
        break;
      case "crowd":
        this.aimCrowd();
        break;
      case "resetCamera":
        this.camera.resetZoom();
        // En mode spectateur, V ramène aussi la caméra sur son corps.
        if (this.spectatorFocus && this.self) this.spectatorFocus.copyFrom(this.self.root.position);
        break;
    }
  }

  // Clic gauche sur un personnage (allié, ennemi ou mort) : il devient la cible.
  private handlePointer(info: PointerInfo) {
    // Tout événement de souris refait le survol à l'image suivante.
    this.hoverCheck.at = 0;
    // Aiming the Ice Wall: a left click casts it (the right button still turns the camera; Escape gives up).
    if (this.aiming && !this.aiming.touch && info.type === PointerEventTypes.POINTERDOWN && info.event.button === 0) {
      this.confirmAim();
      return;
    }
    if (info.type !== PointerEventTypes.POINTERDOWN || info.event.button !== 0) return;
    const sessionId = this.playerUnderPointer(this.scene.pointerX, this.scene.pointerY);
    if (sessionId) this.setTarget(sessionId);
  }

  // Personnage visé par la souris : parmi ceux dont la zone de clic est sous le curseur, sinon (aimant) parmi ceux
  // dont le milieu du corps est à moins de MAGNET_RADIUS pixels du curseur. Jamais soi-même (F1 le fait) : son
  // personnage est toujours au milieu de l'écran et masquerait ce qui est derrière lui, un corps à ressusciter par
  // exemple. Priorité : vivant, puis ennemi, puis le plus proche.
  // Coordonnées en pixels CSS dans le canvas.
  private playerUnderPointer(x: number, y: number): string | null {
    const self = this.self;
    const describe = (player: PlayerVisual, distance: number): TargetCandidate => ({
      id: player.sessionId,
      alive: player.isAlive,
      enemy: !!self && player.state.team !== self.state.team,
      distance,
    });
    const hits = this.scene.multiPick(x, y, (mesh) => mesh.metadata?.hitbox === true && mesh.isEnabled()) ?? [];
    const touched: TargetCandidate[] = [];
    for (const hit of hits) {
      const player = this.players.get(hit.pickedMesh?.metadata?.sessionId);
      if (player && player !== self && !touched.some((c) => c.id === player.sessionId)) touched.push(describe(player, hit.distance));
    }
    if (touched.length > 0) return bestCandidate(touched);

    const near: TargetCandidate[] = [];
    for (const player of this.players.values()) {
      if (player === self || !player.root.isEnabled()) continue;
      const position = player.root.position;
      const screen = this.projector.project(position.x + BODY_CENTER.x, position.y + BODY_CENTER.y, position.z + BODY_CENTER.z);
      if (!screen.visible) continue;
      const distance = Math.hypot(screen.x - x, screen.y - y);
      if (distance <= (IS_TOUCH ? TOUCH_MAGNET_RADIUS : MAGNET_RADIUS)) near.push(describe(player, distance));
    }
    return bestCandidate(near);
  }

  // Contour léger sur le personnage que la souris vise (celui qu'un clic ciblerait), et curseur en main.
  private updateHover() {
    const active = this.pointerInside;
    // Lancer de rayon et projection des joueurs : refaits à chaque mouvement de souris, sinon quelques fois par seconde.
    const now = performance.now();
    const check = this.hoverCheck;
    const x = this.scene.pointerX;
    const y = this.scene.pointerY;
    if (active === check.active && x === check.x && y === check.y && now - check.at < HOVER_REFRESH_MS) return;
    Object.assign(check, { x, y, at: now, active });
    const id = active ? this.playerUnderPointer(this.scene.pointerX, this.scene.pointerY) : null;
    const player = id ? this.players.get(id) : undefined;
    const enemy = !!player && !!this.self && player.state.team !== this.self.state.team;
    const color = player ? (enemy ? HOVER_ENEMY : HOVER_ALLY) : null;
    // Même personnage, même couleur (l'équipe peut changer au lancement de la partie) : rien à refaire.
    if (id !== this.hoveredId || color !== this.hoveredColor) {
      if (this.hoveredId) this.players.get(this.hoveredId)?.setHovered(null);
      player?.setHovered(color);
      this.hoveredId = id;
      this.hoveredColor = color;
    }
    const cursor = player ? "pointer" : "";
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
  }

  // Tab : passe à l'ennemi vivant et visible suivant : ceux en ligne de vue d'abord, du plus proche au plus éloigné,
  // puis ceux cachés par un obstacle. Nearest first: a press after a pause targets the nearest (the next if
  // it is already the target), quick presses go on down the list (tabTarget).
  private lastTabAt = -Infinity;
  private cycleTarget() {
    const now = performance.now();
    const chaining = now - this.lastTabAt < TAB_CHAIN_MS;
    this.lastTabAt = now;
    const target = tabTarget(rankEnemies(this.enemyCandidates()), this.targetId, chaining);
    if (target) this.setTarget(target);
  }

  // Whether there is sand at a point of the map (null: no map).
  private sandAt(): ((x: number, z: number) => boolean) | null {
    const stage = this.mapStage;
    return stage ? (x, z) => stage.onSand(x, z) : null;
  }

  // Light of the spells (decided on 2026-12-20): the hours of the halves of a sky arena from the score (sunset when
  // level, the camp ahead wins its half: day for Dawn, night for Dusk), the spells under way and the casts in progress
  // lighting the ground and the characters, more where it is dark.
  private updateSpellLight() {
    const night = this.mapStage?.night ?? 0;
    this.spellEffects.night = night;
    const lights = this.spellLights;
    lights.length = 0;
    this.spellEffects.lights(lights);
    this.iceWalls.lights(lights);
    this.rifts.lights(lights);
    this.works.lights(lights);
    this.crowdFx.lights(lights);
    const characters: AbstractMesh[] = [];
    for (const player of this.players.values()) {
      // The dead too: taking a character out of the lights at its death would rebuild its shaders right then.
      for (const mesh of player.meshes) characters.push(mesh);
      // What shows the night on a character (its glows, its moon); none on the dead.
      const at = player.root.position;
      player.character?.setNight(player.isAlive ? (this.mapStage ? this.mapStage.nightAt(at.x, at.z) : night) : 0);
      if (!player.isAlive) continue;
      player.elementalLights(lights);
      // The light of what it wears (its moon, its crook).
      player.character?.lights(lights);
      // A cast in progress: the caster's hands glow with the color of the spell, throbbing.
      // (Not the Priest's Smite: its flame in the hand gives its own light, see HolyFx.)
      const cast = player.state.castAbility;
      const color = cast && !HOLY_CASTS.has(cast) && !FIREBALL_SPELLS.has(cast) && !player.character?.moon && !player.character?.starHorn && player.root.isEnabled() ? ABILITY_FX[cast]?.color : undefined;
      if (color) {
        const p = player.root.position;
        const throb = 0.75 + 0.25 * Math.sin(performance.now() / 90);
        lights.push({ x: p.x, y: p.y + CAST_LIGHT.height, z: p.z, radius: CAST_LIGHT.radius, intensity: CAST_LIGHT.intensity * throb, color });
      }
    }
    if (this.mapStage) {
      this.mapStage.skyHours = skyArenaHours(this.matchState);
      this.mapStage.spellLights = lights;
    }
    const stage = this.mapStage;
    this.spellLighting.update(lights, this.camera.camera.target, characters, stage ? (x, z) => stage.nightAt(x, z) : () => night);
  }

  // Touche de la barre ou clic sur une case : ciblage automatique si besoin, puis lancement.
  private castAbility(abilityId: string, aim: GroundAim | null = null) {
    // An aimed ability (the Ice Wall) pressed on the keyboard or the bar: where it would rise is shown first, a click (or the
    // key again) casts it there (see startAim). On a touch screen the button is dragged instead (aimStart…).
    if (aim === null && getAbility(abilityId)?.aimed && (!this.aiming?.touch || this.aiming.place) && !this.commands(abilityId)) {
      if (this.aiming?.abilityId === abilityId) this.confirmAim();
      else this.startAim(abilityId, false);
      return;
    }
    // Another ability while aiming: the aim is given up.
    if (aim === null && this.aiming && (!this.aiming.touch || this.aiming.place)) this.cancelAim();
    PlayerVisual.nextFrame();
    this.autoTarget(abilityId);
    const ability = getAbility(abilityId);
    // Le personnage fera face à cette cible pendant toute l'incantation, même après un Tab (le serveur
    // vérifie à la fin qu'il fait face à la cible du début). Pas pour un sort sur un allié.
    if (ability && ability.castTime > 0) this.castTargetId = ability.target === "enemy" ? this.targetId : null;
    this.room.send("cast", aim === null ? { abilityId } : { abilityId, aim: aim.angle, at: aim.at, fall: aim.fall });
    this.restoreMove();
  }

  // --- Aiming (the Ice Wall, decided on 2026-12-20) ---
  // The wall always stands across the aim; the player chooses how far, up to its reach (2026-12-28). On desktop, the
  // key (or the bar) shows its footprint under the mouse and the line curving to it; a left click (or the key again)
  // casts it there, Escape gives up. On a touch screen, the thumb held on the button drags it, further for a longer
  // drag, lifting it casts; a tap without dragging casts it straight ahead, a few meters away.
  // at: where its middle would be. dragged: the thumb has left the dead zone at least once (then lifting it casts at
  // the last direction, even back over the button). stage: the phase and round it began in (a new one gives it up).
  // A pillar is aimed in two steps (2026-12-31): the first click (or the thumb lifted) chooses its place, kept here with
  // the way it falls, which the second one chooses. until: left alone by the thumb, it is given up then (ms). A tap on a phone: straight ahead, falling away from him.
  private aiming: { abilityId: string; angle: number; at: Position; place?: { at: Position; fall: number; until: number }; touch: { dx: number; dy: number; dragged: boolean } | null; stage: string } | null = null;
  private readonly aimTrace = { from: new Vector3(), at: new Vector3(), angle: 0, length: 10, thickness: 0.8, rift: false, disc: false, refused: false };
  private readonly aimRay = new Ray(Vector3.Zero(), Vector3.Forward(), 1);
  private readonly identity = Matrix.Identity();

  private aimStage(): string {
    return `${this.matchState.phase}|${this.matchState.round ?? 0}|${this.self?.state.classId ?? ""}`;
  }

  // --- What was bought in the shop ---

  private get purse() {
    return this.matchState.phase === "fighting" ? this.matchState.purses?.get(this.room.sessionId) : undefined;
  }

  private drink() {
    if (this.purse?.potion) this.room.send("useItem", { slot: "potion" });
  }

  // Key, or click on its button: shows where it would fall, then throws it (a click does too). Dead, one still may.
  private aimCrowd() {
    if (this.aiming?.abilityId === CROWD) return this.confirmAim();
    this.startCrowd(false);
  }

  private startCrowd(touch: boolean) {
    const self = this.self;
    if (!self || !this.purse?.crowd) return;
    if (this.aiming) this.cancelAim();
    this.aiming = { abilityId: CROWD, angle: 0, at: { x: self.state.x, z: self.state.z }, touch: touch ? { dx: 0, dy: 0, dragged: false } : null, stage: this.aimStage() };
    this.updateAim();
  }

  // Under the mouse; under a thumb, from oneself (from what one looks at, once dead) the way it is dragged. A tap: on the
  // target, or the nearest enemy.
  private updateCrowdAim(aiming: NonNullable<Game["aiming"]>, self: PlayerVisual) {
    const { state } = self;
    const item = this.purse?.crowd;
    if (!item || aiming.stage !== this.aimStage()) return this.cancelAim();
    const from = !self.isAlive && this.spectatorFocus ? this.spectatorFocus : self.root.position;
    if (!aiming.touch) {
      aiming.at = this.groundUnder(this.scene.pointerX, this.scene.pointerY, from.y) ?? aiming.at;
    } else if (aiming.touch.dragged) {
      const { dx, dy } = aiming.touch;
      const drag = Math.hypot(dx, dy);
      const angle = drag > 0 ? this.dragged(from, dx / drag, dy / drag) : null;
      const far = CROWD_DRAG_REACH * Math.max(0, Math.min(1, (drag - AIM_DEAD_ZONE) / (AIM_FULL_DRAG - AIM_DEAD_ZONE)));
      if (angle !== null) aiming.at = { x: from.x + Math.sin(angle) * far, z: from.z + Math.cos(angle) * far };
    } else {
      const gap = (p: PlayerVisual) => Math.hypot(p.state.x - from.x, p.state.z - from.z) - (p.sessionId === this.targetId ? 100 : 0);
      const [prey] = [...this.players.values()].filter((p) => p.isAlive && p.state.team !== state.team && !p.state.owner && !p.unseen && crowdReaches(state.team, p.state)).sort((a, b) => gap(a) - gap(b));
      aiming.at = prey ? { x: prey.state.x, z: prey.state.z } : { x: from.x, z: from.z };
    }
    // (Further than the crowd throws: as far as it does, that way.)
    const seat = crowdSeat(state.team, aiming.at);
    const away = Math.hypot(aiming.at.x - seat.x, aiming.at.z - seat.z);
    const kept = Math.min(1, (SHOP.reach - 0.05) / Math.max(away, 1e-3));
    aiming.at = { x: seat.x + (aiming.at.x - seat.x) * kept, z: seat.z + (aiming.at.z - seat.z) * kept };
    const { x, z } = aiming.at;
    const trace = this.aimTrace;
    trace.from.set(seat.x, seat.y, seat.z);
    trace.at.set(x, this.mapStage?.surfaceAt(x, z) ?? terrainHeight(x, z), z);
    trace.angle = 0;
    trace.length = trace.thickness = 2 * (item === "stone" ? SHOP.stone.radius : SHOP.banana.radius);
    trace.rift = false;
    trace.disc = true;
    trace.refused = !crowdReaches(state.team, aiming.at) || ARENA.blocked(aiming.at, 0);
    this.iceWalls.showAim(trace);
  }

  private startAim(abilityId: string, touch: boolean) {
    if (abilityId === CROWD) return this.startCrowd(touch);
    const self = this.self;
    const ability = getAbility(abilityId);
    if (!self?.isAlive || !ability) return;
    if (this.commands(abilityId)) return this.castAbility(abilityId);
    // The thumb back on the button of a pillar already placed: now the way it falls.
    if (touch && this.aiming?.touch && this.aiming.place && this.aiming.abilityId === abilityId) {
      this.aiming.touch = { dx: 0, dy: 0, dragged: false };
      this.aiming.place.until = Infinity;
      return;
    }
    // (Another button: that pillar is given up, even if this ability is refused.)
    if (this.aiming?.touch) this.cancelAim();
    // Not ready (its cooldown, a stun…): said here, never sent. The server may already have it ready, and would raise the
    // wall straight ahead before the player has aimed it.
    const refusal = this.aimRefusal(ability);
    if (refusal) return useHudStore.getState().flash(errorText(refusal));
    this.aiming = { abilityId, angle: self.root.rotation.y, at: { x: self.root.position.x, z: self.root.position.z }, touch: touch ? { dx: 0, dy: 0, dragged: false } : null, stage: this.aimStage() };
    this.updateAim();
  }

  // The second press of a dynamite already laid sets it off: nothing to aim.
  private commands(abilityId: string): boolean {
    if (!dynamiteOf(getAbility(abilityId))) return false;
    for (const laid of this.matchState.dynamites?.values() ?? []) if (laid.owner === this.room.sessionId) return true;
    return false;
  }

  // Why an ability cannot be aimed yet (null: it can). It can a little early, and during a cast: the time to place it,
  // it will be ready; confirmed too soon, the server refuses it and nothing is spent.
  private aimRefusal(ability: AbilityDef): GameErrorCode | null {
    const self = this.self;
    if (!self || isIncapacitated(self.state.effects)) return "incapacitated";
    if ((ability.weapon || ability.melee) && self.hasEffect("disarmed")) return "disarmed";
    if (isMagic(ability) && self.hasEffect("silenced")) return "silenced";
    if ((ability.weapon || ability.melee) && self.hasEffect("weaponAway")) return "weaponAway";
    if (ability.needsMirror && !this.mirrorsOf(self.sessionId).length) return "needMirror";
    const trap = trapOf(ability);
    const laid = trap ? [...(this.matchState.traps?.values() ?? [])].filter((t) => t.owner === self.sessionId).length : 0;
    if (trap && laid >= trap.count) return "trapsLaid";
    const { cooldownEnds, cooldownShared, chargesReady } = useHudStore.getState();
    if (trap && (storeReadyAt(ability, (chargesReady[ability.id] ?? -Infinity) / 1000, laid) - performance.now() / 1000) * 1000 > AIM_EARLY_MS) return "cooldown";
    const left = cooldownShared[ability.id] ? 0 : (cooldownEnds[ability.id] ?? 0) - performance.now();
    return left > AIM_EARLY_MS ? "cooldown" : null;
  }

  private confirmAim() {
    // (The mouse or the thumb may have moved since the last frame.)
    this.updateAim();
    const aiming = this.aiming;
    if (!aiming) return;
    if (aiming.abilityId === CROWD) {
      // (Into a wall: with the mouse, it is still aimed.)
      if (this.aimTrace.refused) {
        useHudStore.getState().flash(errorText("crowdReach"));
        if (aiming.touch) this.cancelAim();
        return;
      }
      this.cancelAim();
      return this.room.send("useItem", { slot: "crowd", at: aiming.at });
    }
    if (aiming.place) {
      this.cancelAim();
      return this.castAbility(aiming.abilityId, { angle: aiming.angle, at: aiming.at, fall: aiming.place.fall });
    }
    // A tap without dragging: no point, the server takes the usual distance from where the character is then.
    const tapped = aiming.touch && !aiming.touch.dragged;
    if (!tapped && pillarOf(getAbility(aiming.abilityId))) {
      aiming.place = { at: aiming.at, fall: aiming.angle, until: aiming.touch ? performance.now() + PLACE_KEPT_MS : Infinity };
      if (aiming.touch) aiming.touch = { dx: 0, dy: 0, dragged: false };
      return this.updateAim();
    }
    this.cancelAim();
    this.castAbility(aiming.abilityId, { angle: aiming.angle, at: tapped ? null : aiming.at });
  }

  // --- The attack button under the thumb (2027-01-02) ---

  // pick: whom the thumb points at once dragged. sent: the attack is already on its way, from the press.
  private thumbAttack: { dx: number; dy: number; pick: string | null; sent: boolean; stage: string } | null = null;

  // An enemy already targeted: struck from the press. Otherwise the thumb may be about to point at one: once it is lifted.
  private attackStart() {
    const target = this.targetId ? this.players.get(this.targetId) : undefined;
    const sent = !!target?.isAlive && target.state.team !== this.self?.state.team;
    this.thumbAttack = { dx: 0, dy: 0, pick: null, sent, stage: this.aimStage() };
    if (sent) this.handleAction("toggleAttack");
  }

  private attackEnd(lifted: boolean) {
    this.updateThumbAttack();
    const thumb = this.thumbAttack;
    if (!thumb) return;
    this.dropThumbAttack();
    if (!lifted) return;
    if (thumb.pick && thumb.pick !== this.targetId) this.setTarget(thumb.pick);
    else if (thumb.sent) return;
    this.handleAction("toggleAttack");
  }

  private dropThumbAttack() {
    this.thumbAttack = null;
    if (!this.aiming) this.iceWalls.showAim(null);
  }

  // Whom it points at, and the strip on the ground that shows it: to the enemy, or a short one when nobody is that way.
  private updateThumbAttack() {
    const thumb = this.thumbAttack;
    if (!thumb) return;
    const self = this.self;
    if (!self?.isAlive || thumb.stage !== this.aimStage()) return this.dropThumbAttack();
    thumb.pick = null;
    // (An ability is being aimed: its mark is the one on the ground, and nobody is picked unseen.)
    if (this.aiming) return;
    const from = self.root.position;
    const drag = Math.hypot(thumb.dx, thumb.dy);
    const angle = drag >= AIM_DEAD_ZONE ? this.dragged(from, thumb.dx / drag, thumb.dy / drag) : null;
    if (angle !== null) {
      const enemies = this.enemyCandidates().flatMap(({ id, distance }) => {
        const enemy = this.players.get(id);
        if (!enemy) return [];
        // (The Arcanist's image counts as a fighter: nothing here gives it away.)
        const summoned = !!enemy.state.owner && (enemy.state.classId as string) !== "mirrorImage";
        return [{ id, distance, summoned, angle: Math.atan2(enemy.root.position.x - from.x, enemy.root.position.z - from.z) }];
      });
      thumb.pick = enemyTowards(angle, enemies);
    }
    if (angle === null) return this.iceWalls.showAim(null);
    const enemy = thumb.pick ? this.players.get(thumb.pick)?.root.position : undefined;
    const to = enemy ? { x: enemy.x, z: enemy.z } : { x: from.x + Math.sin(angle) * THUMB_STRIP, z: from.z + Math.cos(angle) * THUMB_STRIP };
    const middle = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
    const trace = this.aimTrace;
    trace.from.copyFrom(from);
    trace.at.set(middle.x, this.mapStage?.surfaceAt(middle.x, middle.z) ?? terrainHeight(middle.x, middle.z), middle.z);
    trace.angle = Math.atan2(to.x - from.x, to.z - from.z) - Math.PI / 2;
    trace.length = Math.max(1, Math.hypot(to.x - from.x, to.z - from.z));
    trace.thickness = 0.5;
    trace.rift = true;
    trace.disc = false;
    trace.refused = !enemy;
    this.iceWalls.showAim(trace);
  }

  private cancelAim() {
    this.aiming = null;
    this.iceWalls.showAim(null);
  }

  // Where the wall would rise (from the mouse, or from the thumb's drag), and what shows it.
  private updateAim() {
    const aiming = this.aiming;
    if (!aiming) return;
    const self = this.self;
    if (self && aiming.abilityId === CROWD) return this.updateCrowdAim(aiming, self);
    // Dead, or the round (or the phase) has moved on since: given up.
    if (!self?.isAlive || aiming.stage !== this.aimStage() || (aiming.place && performance.now() > aiming.place.until)) return this.cancelAim();
    const wall = iceWallOf(getAbility(aiming.abilityId));
    const rift = riftOf(getAbility(aiming.abilityId));
    const pillar = pillarOf(getAbility(aiming.abilityId));
    const tunnel = tunnelOf(getAbility(aiming.abilityId));
    const [cart, tornado] = [minecartOf(getAbility(aiming.abilityId)), tornadoOf(getAbility(aiming.abilityId))];
    // (What goes straight on from the feet.)
    const thrown = boomerangOf(getAbility(aiming.abilityId)) ?? (cart && { length: CART_SHOWN, radius: cart.radius }) ?? (tornado && { length: tornado.speed * tornado.duration, radius: tornado.radius });
    const mirror = placeMirrorOf(getAbility(aiming.abilityId)) ?? pillar ?? dynamiteOf(getAbility(aiming.abilityId)) ?? ballistaOf(getAbility(aiming.abilityId)) ?? trapOf(getAbility(aiming.abilityId));
    const net = netOf(getAbility(aiming.abilityId));
    const swaps = !!getAbility(aiming.abilityId)?.effects.some((e) => e.type === "swapMirror");
    if (!wall && !rift && !thrown && !mirror && !net && !tunnel && !swaps) return this.cancelAim();
    const from = self.root.position;
    if (pillar && aiming.place) return this.aimFall(aiming, aiming.place, pillar);
    // (A rift, or an umbrella thrown, always goes from the feet: only its direction is aimed.)
    const reach = wall?.reach ?? mirror?.reach ?? net?.reach ?? tunnel?.reach ?? (swaps ? { min: 0, max: PASSAGE_REACH, usual: 0 } : { min: 0, max: 1, usual: 1 });
    let distance = reach.usual;
    if (!aiming.touch) {
      const point = this.groundUnder(this.scene.pointerX, this.scene.pointerY, from.y);
      // (Above the horizon: as far as it goes.)
      distance = point ? Math.hypot(point.x - from.x, point.z - from.z) : reach.max;
      if (point && distance > 0.3) aiming.angle = Math.atan2(point.x - from.x, point.z - from.z);
    } else if (aiming.touch.dragged) {
      const { dx, dy } = aiming.touch;
      const drag = Math.hypot(dx, dy);
      distance = reach.min + (reach.max - reach.min) * Math.max(0, (drag - AIM_DEAD_ZONE) / (AIM_FULL_DRAG - AIM_DEAD_ZONE));
      if (drag >= AIM_DEAD_ZONE) aiming.angle = this.dragged(from, dx / drag, dy / drag) ?? aiming.angle;
    } else {
      aiming.angle = self.root.rotation.y;
      // (As the server places it.)
      if (net) distance = netTapped(from, aiming.angle, net, this.netPrey());
    }
    const kept = Math.min(reach.max, Math.max(reach.min, distance));
    aiming.at = { x: from.x + Math.sin(aiming.angle) * kept, z: from.z + Math.cos(aiming.angle) * kept };
    const trace = this.aimTrace;
    trace.from.copyFrom(from);
    const heightAt = (x: number, z: number) => this.mapStage?.surfaceAt(x, z) ?? terrainHeight(x, z);
    trace.at.set(aiming.at.x, heightAt(aiming.at.x, aiming.at.z), aiming.at.z);
    trace.angle = aiming.angle;
    trace.rift = !!rift || !!thrown;
    trace.disc = !!mirror || !!tunnel || swaps;
    trace.refused = false;
    if (rift || thrown) {
      const clear = (at: { x: number; z: number }) => canSee(from, at, this.pillars());
      const reach = thrown ? umbrellaReach(from, aiming.angle, thrown.length, clear) : 0;
      const line = rift ? riftLine(from, aiming.angle, rift, clear) : { x1: from.x, z1: from.z, x2: from.x + Math.sin(aiming.angle) * reach, z2: from.z + Math.cos(aiming.angle) * reach };
      const middle = { x: (line.x1 + line.x2) / 2, z: (line.z1 + line.z2) / 2 };
      trace.at.set(middle.x, heightAt(middle.x, middle.z), middle.z);
      // (The zone's length runs a quarter turn from its angle.)
      trace.angle = aiming.angle - Math.PI / 2;
      trace.length = Math.hypot(line.x2 - line.x1, line.z2 - line.z1);
      trace.thickness = rift ? rift.thickness : thrown!.radius * 2;
    } else if (wall) {
      trace.length = wall.length;
      trace.thickness = wall.thickness;
    } else if (net) {
      // (As the server stretches it: not past what is in the way, narrower beside a wall.)
      const solid = this.solidLines();
      const { line, walks } = netPlace(from, { angle: aiming.angle, at: aiming.at }, net, (a, b) => hasClearPath(a, b, NET_FOOT) && !solid.some((wall) => wallBlocks(a, b, wall, NET_FOOT)));
      const [x, z] = [(line.x1 + line.x2) / 2, (line.z1 + line.z2) / 2];
      trace.at.set(x, heightAt(x, z), z);
      trace.length = Math.max(1, Math.hypot(line.x2 - line.x1, line.z2 - line.z1));
      trace.refused = !walks;
      trace.thickness = 0.6;
    } else if (mirror) {
      // (Against the first wall on the way, as the server has it.)
      const reached = umbrellaReach(from, aiming.angle, kept, (at) => canSee(from, at, placeMirrorOf(getAbility(aiming.abilityId)) ? this.pillars() : []));
      const [x, z] = [from.x + Math.sin(aiming.angle) * reached, from.z + Math.cos(aiming.angle) * reached];
      trace.at.set(x, heightAt(x, z), z);
      trace.length = trace.thickness = MIRROR_MARK;
    } else if (tunnel) {
      // (Where he will really come out: before a wall if the point is on it, out of a closed pen.)
      const free = tunnelExit(from, aiming.at, tunnel.reach.min, this.confinement());
      if (free) trace.at.set(free.x, heightAt(free.x, free.z), free.z);
      trace.refused = !free;
      trace.length = trace.thickness = MIRROR_MARK;
    } else {
      // Passage: the mirror she would go to, the nearest to the pointer; without a point, the farthest from her.
      const free = aiming.touch && !aiming.touch.dragged;
      const goal = free ? from : aiming.at;
      const gap = ({ state }: PlayerVisual) => Math.hypot(state.x - goal.x, state.z - goal.z);
      const [chosen] = this.mirrorsOf(self.sessionId).sort((a, b) => (free ? gap(b) - gap(a) : gap(a) - gap(b)));
      if (!chosen) return this.cancelAim();
      trace.at.copyFrom(chosen.root.position);
      trace.length = trace.thickness = MIRROR_MARK;
    }
    this.iceWalls.showAim(trace);
  }

  // A pillar whose place is chosen: the strip it will fall on, turned by the mouse or the thumb around its foot.
  private aimFall(aiming: NonNullable<Game["aiming"]>, place: NonNullable<NonNullable<Game["aiming"]>["place"]>, pillar: NonNullable<ReturnType<typeof pillarOf>>) {
    const from = this.self!.root.position;
    // (He may walk meanwhile: it stays where it was chosen, as far as he reaches.)
    aiming.angle = Math.atan2(place.at.x - from.x, place.at.z - from.z);
    aiming.at = wallCenter(from, { angle: aiming.angle, at: place.at }, pillar.reach);
    const reached = umbrellaReach(from, aiming.angle, Math.hypot(aiming.at.x - from.x, aiming.at.z - from.z), (at) => canSee(from, at, []));
    const foot = { x: from.x + Math.sin(aiming.angle) * reached, z: from.z + Math.cos(aiming.angle) * reached };
    const heightAt = (x: number, z: number) => this.mapStage?.surfaceAt(x, z) ?? terrainHeight(x, z);
    const ground = new Vector3(foot.x, heightAt(foot.x, foot.z), foot.z);
    if (!aiming.touch) {
      const point = this.groundUnder(this.scene.pointerX, this.scene.pointerY, ground.y);
      if (point && Math.hypot(point.x - foot.x, point.z - foot.z) > 0.5) place.fall = Math.atan2(point.x - foot.x, point.z - foot.z);
    } else {
      const { dx, dy } = aiming.touch;
      const drag = Math.hypot(dx, dy);
      if (drag >= AIM_DEAD_ZONE) place.fall = this.dragged(ground, dx / drag, dy / drag) ?? place.fall;
    }
    // (From its foot to its tip, stopped by a wall as on the server.)
    const line = fallenLine(foot, place.fall, pillar, (at) => canSee(foot, at, []));
    const middle = { x: (line.x1 + line.x2) / 2, z: (line.z1 + line.z2) / 2 };
    const trace = this.aimTrace;
    trace.from.copyFrom(from);
    trace.at.set(middle.x, heightAt(middle.x, middle.z), middle.z);
    trace.angle = place.fall - Math.PI / 2;
    trace.length = Math.hypot(line.x2 - line.x1, line.z2 - line.z1);
    trace.thickness = line.half * 2;
    trace.rift = true;
    trace.disc = trace.refused = false;
    this.iceWalls.showAim(trace);
  }

  // The way on the ground, around that point, of a thumb dragged that way on the screen.
  private dragged(around: Vector3, x: number, y: number): number | null {
    const center = this.projector.project(around.x, around.y, around.z);
    const point = this.groundUnder(center.x + x * 120, center.y + y * 120, around.y);
    return point && Math.atan2(point.x - around.x, point.z - around.z);
  }

  // The enemies a net would take, where they stand (see CombatSystem.netTakes).
  private netPrey(): { x: number; z: number }[] {
    const team = this.self?.state.team;
    return [...this.players.values()].filter((p) => p.isAlive && p.state.team !== team && !p.state.forced && (!p.state.owner || (p.state.classId as string) === "golem") && !p.hasEffect("batSwarm") && !p.unseen).map((p) => p.root.position);
  }

  private mirrorsOf(ownerId: string): PlayerVisual[] {
    return [...this.players.values()].filter((p) => p.isAlive && p.state.owner === ownerId && (p.state.classId as string) === "mirror");
  }

  // Where a point of the screen (CSS pixels in the canvas) falls on the level ground at this height (null above the
  // horizon).
  private groundUnder(x: number, y: number, height: number): { x: number; z: number } | null {
    const ray = this.aimRay;
    this.scene.createPickingRayToRef(x, y, this.identity, ray, this.camera.camera);
    if (Math.abs(ray.direction.y) < 1e-6) return null;
    const t = (height - ray.origin.y) / ray.direction.y;
    if (t <= 0) return null;
    return { x: ray.origin.x + ray.direction.x * t, z: ray.origin.z + ray.direction.z * t };
  }

  // Le serveur vient de tourner le personnage vers l'ennemi visé, et avec lui la direction de course
  // (une commande « steer » impose l'orientation). On renvoie aussitôt la commande : la compétence instantanée est
  // déjà partie face à l'ennemi, et le personnage reprend sa course (on peut ainsi tirer en fuyant).
  private restoreMove() {
    if (!this.isSpectating) this.sendMove();
  }

  // Ennemis vivants à moins de TAB_TARGET_RANGE. range et
  // minRange : portées de la compétence à lancer (range 0 : sans objet).
  private enemyCandidates(range = 0, minRange = 0): EnemyCandidate[] {
    const self = this.self;
    if (!self) return [];
    const candidates: EnemyCandidate[] = [];
    for (const p of this.players.values()) {
      if (p.state.team === self.state.team || !p.isAlive || p.unseen) continue;
      const d = distance(self.state, p.state);
      if (d > TAB_TARGET_RANGE) continue;
      candidates.push({
        id: p.sessionId,
        distance: d,
        lineOfSight: this.canAimAt(self, p),
        inRange: (range <= 0 || d <= range) && d >= minRange,
        inFront: isFacing(self.state, p.state),
        controlled: p.hasEffect("mez") || p.hasEffect("root") || p.hasEffect("toad"),
      });
    }
    return candidates;
  }

  // Meilleur ennemi selon ranking, ou null. (Never an idol, an image nor a mirror: it is struck on purpose, chosen by a click or Tab.)
  // ability: for whom it can take on.
  private bestEnemy(ranking: EnemyRanking, range = 0, minRange = 0, ability?: AbilityDef): string | null {
    const candidates = this.enemyCandidates(range, minRange).filter((c) => {
      const classId = this.players.get(c.id)?.state.classId ?? "";
      return !["idol", "mirrorImage", "mirror", "ballista"].includes(classId) && !(ability && resistsChange(ability, classId));
    });
    // Bite, Stalk, Call of Blood: one that bleeds from the player, if any.
    const bleeding = ability?.needsBleed
      ? candidates.filter((c) => [...(this.players.get(c.id)?.state.effects ?? [])].some((e) => e.kind === "bleeding" && e.source === this.room.sessionId))
      : [];
    return rankEnemies(bleeding.length ? bleeding : candidates, ranking)[0] ?? null;
  }

  // Compétence dirigée contre un ennemi lancée sans ennemi vivant en cible : le jeu en choisit un (en ligne de vue,
  // libre de mez et de root, à portée, devant soi, le plus proche). Une cible ennemie choisie par le joueur est gardée,
  // même hors de vue : il voit alors pourquoi le sort refuse. Rien ne change si la compétence ne peut pas partir de
  // toute façon (mort, contrôlé, en recharge, déjà en incantation) : la cible du joueur est gardée.
  private autoTarget(abilityId: string) {
    const ability = getAbility(abilityId);
    const self = this.self;
    // A melee technique still recharging waits for its end stuck to the enemy (see CombatSystem.useAbility): it picks
    // one all the same.
    if (!ability || !self || (ability.target !== "enemy" && ability.target !== "otherAnyone") || !this.canStart(ability, !!ability.melee)) return;
    const current = this.targetId ? this.players.get(this.targetId) : undefined;
    // An ability for an enemy or an ally: the ally chosen is kept.
    if (ability.target === "otherAnyone" && current && current !== self && current.isAlive) return;
    if (current && current.isAlive && current.state.team !== self.state.team) return;
    // Near sight : la portée des sorts est réduite (comme sur le serveur).
    const range = spellRange(ability, self.hasEffect("nearSight"));
    const best = this.bestEnemy({ preferFree: true, preferInRange: true, preferFront: true }, range, ability.minRange ?? 0, ability);
    if (!best) return;
    this.setTarget(best);
    // La première fois, en combat : comment choisir soi-même sa cible.
    if (this.matchState.phase === "fighting") useHudStore.getState().showHint("autoTarget", t(IS_TOUCH ? "hint.autoTargetTouch" : "hint.autoTarget", { key: keyLabel(keyBindings().nextTarget) }));
  }

  // Vrai si rien chez le joueur n'empêche la compétence de partir (la cible mise à part).
  // ignoreCooldown: its own cooldown left out.
  private canStart(ability: AbilityDef, ignoreCooldown = false): boolean {
    const self = this.self;
    if (!self?.isAlive || self.state.castAbility) return false;
    if (isIncapacitated(self.state.effects)) return false;
    if (isMagic(ability) && self.hasEffect("silenced")) return false;
    // A shared cooldown (the global cooldown) does not stop it: the press waits for it on the server.
    const { cooldownEnds, cooldownShared } = useHudStore.getState();
    return ignoreCooldown || cooldownShared[ability.id] || (cooldownEnds[ability.id] ?? 0) <= performance.now();
  }

  // Cible ennemie qui meurt sous les yeux du joueur : une autre est choisie aussitôt, de préférence ni mez ni root
  // (sinon n'importe laquelle). Seulement au moment de la mort : un corps ennemi ciblé ensuite au clic reste ciblé, et
  // sans candidat la cible morte reste (la prochaine compétence offensive en choisira une).
  private retargetAfterDeath() {
    const self = this.self;
    const target = this.targetId ? this.players.get(this.targetId) : undefined;
    const enemy = !!self && !!target && target.state.team !== self.state.team;
    if (enemy && target!.isAlive) {
      this.aliveEnemyTarget = target!.sessionId;
      return;
    }
    const died = enemy && this.aliveEnemyTarget === target!.sessionId;
    this.aliveEnemyTarget = null;
    if (!died || !self!.isAlive) return;
    const best = this.bestEnemy({ preferFree: true, preferFront: true });
    if (best) this.setTarget(best);
  }

  // Le serveur ignore une cible sur soi-même : sans cible, soins et buffs s'appliquent au lanceur.
  private setTarget(targetId: string | null) {
    // (Without a character yet, the server would not know the target once in play.)
    if (targetId && !this.self) return;
    this.targetId = targetId;
    this.room.send("target", { targetId: targetId === this.room.sessionId ? null : targetId });
  }

  // Coéquipiers hors soi-même, dans un ordre stable (celui d'arrivée dans la partie).
  private groupMembers(): PlayerVisual[] {
    const self = this.self;
    if (!self) return [];
    return [...this.players.values()].filter((p) => p !== self && p.state.team === self.state.team && !p.state.owner);
  }

  // The characters walking (not the summoned elementals, who fly).
  private *walkers(): Iterable<PlayerVisual> {
    for (const player of this.players.values()) if (!player.state.owner && !player.unseen) yield player;
  }

  // What stands in our way, round (as CombatSystem.bodiesAgainst has it): the enemy golems, and every mirror.
  private standingBodies(): Body[] {
    const bodies: Body[] = [];
    for (const unit of this.players.values()) {
      if (!unit.isAlive) continue;
      const classId = unit.state.classId as string;
      if (classId === "mirror") bodies.push({ x: unit.state.x, z: unit.state.z, radius: MIRROR_RADIUS });
      else if (classId === "golem" && this.isEnemy(unit)) bodies.push(unit.state);
    }
    return bodies;
  }

  // The pillars standing: they cut the sight.
  // What stops everyone, a net included.
  private solidLines(): readonly WallLine[] {
    this.wallLines();
    return this.solidCache;
  }

  private pillars(): readonly WallLine[] {
    this.wallLines();
    return this.pillarCache;
  }

  // What the fighters raised, as lines on the ground (what the predicted movement is held behind): the ice walls, the rifts, the
  // pillars, and the nets of the other camp. Rebuilt only when they change, or while a net walks.
  private wallLines(): readonly WallLine[] {
    const walls = this.matchState.iceWalls;
    // Same ids as last time (compared without allocating): the lines are kept.
    let same = (walls?.size ?? 0) === this.wallIds.length && !this.netWalks;
    if (same && walls) {
      let i = 0;
      for (const id of walls.keys()) if (id !== this.wallIds[i++]) same = false;
    }
    if (!same) {
      this.wallIds = walls ? [...walls.keys()] : [];
      const standing = walls ? [...walls.values()] : [];
      const line = ({ x1, z1, x2, z2, half }: IceWallView) => ({ x1, z1, x2, z2, half });
      this.netWalks = standing.some((wall) => wall.kind === "net");
      this.wallCache = standing.filter((wall) => wallHolds(wall, this.team ?? 0)).map(line);
      this.solidCache = standing.filter((wall) => wall.kind !== "shadow" && wall.kind !== "net").map(line);
      this.pillarCache = standing.filter((wall) => wall.kind === "pillar").map(line);
    }
    return this.wallCache;
  }
  private wallIds: string[] = [];
  private wallCache: WallLine[] = [];
  private pillarCache: WallLine[] = [];
  private solidCache: WallLine[] = [];
  private netWalks = false;

  // État de la partie synchronisé par le serveur, typé (voir MatchStateView).
  private get matchState(): MatchStateView {
    return this.room.state as MatchStateView;
  }

  // Waits for the end of the lobby before building the arena: parsing it froze the lobby for 2 s on a fast computer, 8 s
  // on a slow one, right after a pick. Its files are downloaded meanwhile (see arenaPrefetch).
  private arenaTurn(): Promise<void> {
    return new Promise((resolve) => {
      const check = () => {
        const { phase } = this.matchState;
        if (!this.disposed && (!phase || phase === "classSelect")) return;
        clearInterval(timer);
        resolve();
      };
      const timer = setInterval(check, ARENA_CHECK_MS);
      check();
    });
  }

  private renderFrame() {
    const dt = this.engine.getDeltaTime() / 1000;
    PlayerVisual.nextFrame();
    // Mesure du temps de chaque partie de l'image (encadré ?stats, voir RenderScale.time).
    const perf = this.renderScale;
    let t = performance.now();
    // Exponential smoothing of the facing received from the server, which only sends 20 updates a second (the
    // positions have their own display, at constant speed: see ServerGlide).
    const smoothing = 1 - Math.exp(-SMOOTHING * dt);
    this.predictSelf(dt);
    const currentTarget = this.targetId ? this.players.get(this.targetId) : undefined;
    const targetBlocked = this.targetBlocked(this.self, currentTarget);
    const watching = !!this.watcher;
    for (const player of this.players.values()) {
      player.update(dt, smoothing, this.team ?? null);
      player.showSails(this.players.values());
      const enemy = this.isEnemy(player);
      const classId = player.state.classId;
      // An ally is known by the name of their player, everyone else by their character; an enemy, with the class in small.
      const name = !enemy && !player.state.isBot ? player.state.name : classId ? characterName(classId, player.state.team) : "";
      const role = enemy && classId && !player.state.owner ? classTitle(classId) : "";
      // (From the stands: each camp in its colour, see html.watching in styles.css.)
      const side = enemy || (watching && player.state.team === 1) ? "enemy" : player === this.self ? "self" : "ally";
      // A summoned elemental, of either side: no nameplate (three of them would hide the fight), unless it is our target.
      const quiet = !!player.state.owner && player.sessionId !== this.targetId;
      this.overlay.setBadge(player.sessionId, player.root, quiet || player.unseen ? "" : classId, name, role, side, player.isAlive, player.sessionId === this.targetId ? this.targetMark(player, targetBlocked) : null);
      // Incantation d'un ennemi, sous son nom (la sienne et celle d'un allié se lisent dans les cadres).
      const casting = (enemy || watching) && player.isAlive && !player.unseen ? player.state.castAbility : "";
      this.overlay.setCast(player.sessionId, player.root, casting, player.state.castElapsed, player.state.castDuration, player.state.castSeq);
    }
    // An enemy gone from our sight is no longer our target.
    if (currentTarget?.unseen) this.setTarget(null);
    this.updateTargetBar(currentTarget);
    this.retargetAfterDeath();
    t = perf.time("persos", t);
    this.updateHover();
    this.updateAim();
    this.updateThumbAttack();
    t = perf.time("étiquettes", t);
    this.spellEffects.update(dt);
    const heightAt = (x: number, z: number) => this.mapStage?.surfaceAt(x, z) ?? terrainHeight(x, z);
    this.iceWalls.sync(this.matchState.iceWalls, heightAt);
    this.iceWalls.update(dt);
    this.rifts.sync(this.matchState.iceWalls, heightAt);
    this.rifts.update(dt, this.mapStage?.night ?? 0);
    const seen = [...this.players.values()].filter((player) => !player.unseen);
    this.works.sync(this.matchState.iceWalls, this.matchState.dynamites, this.team ?? 0, heightAt, this.matchState.time);
    this.works.update(dt, seen);
    this.crowdFx.sync(this.matchState.peels, heightAt);
    this.crowdFx.update(dt);
    this.spellEffects.holy.update(dt, seen, (id) => this.players.get(id));
    this.spellEffects.fireball.update(dt, seen);
    this.spellEffects.melee.update(dt, seen);
    this.spellEffects.gloves.update(dt);
    this.spellEffects.guard.update(dt, seen);
    this.spellEffects.blood.update(dt, seen);
    this.spellEffects.dawn.sync(this.matchState.shelters);
    this.spellEffects.dawn.update(dt, seen);
    this.spellEffects.arcane.update(dt, seen);
    this.spellEffects.marksman.update(dt, seen, this.matchState.smokes);
    this.spellEffects.grave.update(dt, seen);
    this.spellEffects.siege.sync(this.matchState.iceWalls);
    this.spellEffects.dune.sync(this.matchState.tornadoes, this.team ?? 0);
    this.spellEffects.trap.sync(this.matchState.traps, this.team ?? 0, this.matchState.time);
    this.spellEffects.updateCrafts(dt, this.players.values());
    // Les effets d'état réglés d'abord : ils décident si les particules d'état du code sont jouées.
    this.spellEffects.targets.update(dt, this.players, this.team ?? null);
    this.spellEffects.statuses.update(dt, seen, this.team ?? null, this.room.sessionId);
    // Marques, objets et affichages 2D après les effets qui les déplacent (sinon ils suivent avec une image de retard).
    this.spellEffects.updateScenery(dt);
    // Indicateurs au-dessus des têtes, après les effets réglés (un état réglé a son propre affichage).
    for (const player of this.players.values()) {
      this.overlay.setIndicator(player.sessionId, player.root, player.unseen ? null : this.indicatorOf(player));
      this.overlay.setWanted(player.sessionId, player.root, player.unseen ? null : wantedOf(player));
    }
    this.updateSpellLight();
    // (Not the flying elementals: they stir no sand.)
    this.sandDust.update(dt, this.walkers(), this.sandAt(), this.spellLighting.active);
    t = perf.time("effets", t);
    this.shadows?.update(this.camera.camera.target);
    t = perf.time("ombres", t);
    if (this.mapStage) {
      // Lumière et particules de la carte autour du point regardé ; lampes proches sur son personnage.
      const target = this.camera.camera.target;
      this.mapStage.focus = { x: target.x, z: target.z };
      // Son personnage vivant (mort : pas de lampes sur son corps).
      this.mapStage.litCharacter = this.self?.isAlive ? { position: this.self.root.position, meshes: this.self.meshes } : null;
      // Les autres personnages vivants et visibles, à portée de la caméra : le sable remué par leurs pas.
      const walkers: { id: string; position: Vector3 }[] = [];
      for (const player of this.players.values()) {
        if (player === this.self || !player.isAlive || !player.root.isEnabled()) continue;
        if (Math.hypot(player.root.position.x - target.x, player.root.position.z - target.z) > STEPS_RANGE) continue;
        walkers.push({ id: player.sessionId, position: player.root.position });
      }
      this.mapStage.walkers = walkers;
      // Détaillé par viewTick lui-même (carte·…, voir MapStage.profile).
      t = perf.time("carte·autres", t);
      this.mapStage.profile ??= (name, since) => perf.time(name, since);
      this.mapStage.viewTick(dt);
      t = performance.now();
      // Un bâtiment entre la caméra et son personnage s'estompe.
      const chest = this.self?.isAlive ? this.self.root.position.add(OCCLUDER_FOCUS_HEIGHT) : null;
      this.mapStage.updateOccluders(this.camera.camera.globalPosition, chest, dt);
    }
    t = perf.time("bâtiments", t);
    const phase = this.matchState.phase;
    // Sons de la carte (foule, braseros) dès la préparation.
    if (this.mapStage && !this.mapAudioStarted && (phase === "preparation" || phase === "fighting")) {
      this.mapStage.listenerCamera = this.camera.camera;
      // Carte pas encore chargée (joueur lent) : on réessaie à l'image suivante.
      this.mapAudioStarted = this.mapStage.startAudio();
    }
    this.updateSkirmishScene();
    this.announcer.update();
    const match = this.matchState;
    // Arrivée après le choix de classe (pas d'écran de choix) : le préchargement n'a rien à attendre.
    if (match.phase && match.phase !== "classSelect") lobbyReady();
    this.gameAudio.update(dt, this.players.values(), this.self, match.phase, match.phaseTimeLeft);
    if (match.phase === "ended") this.endMatch();
    this.arenaAudio.update(dt, this.arenaHidden(match.phase) ? "loading" : match.phase, match.roundWinner ?? ROUND_RUNNING, this.team ?? 0);
    this.perfBench?.update(dt, match.phase === "fighting");

    t = perf.time("zones", t);
    const self = this.self;
    this.updateCamera(dt);
    t = perf.time("caméra", t);
    // Names, bars and floating texts, once the camera is where this image will be drawn from: placed before, they
    // trailed one image behind the characters (a name shook above a running character whenever its pace changed).
    this.overlay.update(dt);
    this.updateWatchers();
    t = perf.time("étiquettes", t);

    const target = this.targetId ? this.players.get(this.targetId) : undefined;
    this.selfMarker.setEnabled(!!self && self.isAlive);
    // High enough for the ring and its glow not to sink into the ground.
    if (self) this.selfMarker.position.set(self.root.position.x, self.groundY + 0.08, self.root.position.z);
    this.updateTargetMarker(self, target, targetBlocked);
    this.updateTargetPointer(self, target);

    this.refreshHud(self, target);
    perf.time("hud", t);
    perf.frameDone();
    if (this.arenaHidden(match.phase)) {
      const now = performance.now();
      if (now - this.lastHiddenRender < HIDDEN_RENDER_MS) return;
      this.lastHiddenRender = now;
    }
    this.scene.render();
  }

  // Écrans opaques au-dessus du canvas : choix de classe, chargement (et préparation tant que tout n'est pas chargé).
  private arenaHidden(phase: MatchPhase): boolean {
    return phase === "classSelect" || phase === "loading" || ((phase === "preparation" || this.visiting) && this.loading.progress < 1);
  }

  // Marque de la cible au-dessus de son pseudo (même couleur que son anneau).
  // Se cibler soi-même : pas de chevron de cible, le chevron doré du joueur reste.
  private targetMark(target: PlayerVisual, blocked: boolean): TargetMark | null {
    const self = this.self;
    if (target === self) return null;
    // Auto attack on: the crossed swords stay, even out of line of sight (the ring and the dotted line show that).
    if (self && this.autoAttacking(self, target)) return "attack";
    if (blocked) return "blocked";
    if (!self || target.state.team === self.state.team) return "ally";
    return "enemy";
  }

  // The local player's auto attack is on against this enemy (alive, both of them), and not holding itself back.
  private autoAttacking(self: PlayerVisual, target: PlayerVisual): boolean {
    return self.isAlive && self.state.attacking && target.isAlive && target !== self && target.state.team !== self.state.team && !attackHeld(self.state.effects, target.state.effects);
  }

  // Health bar above the current target (Warcraft 3 style), not above oneself.
  private updateTargetBar(target: PlayerVisual | undefined) {
    const self = this.self;
    const shown = !!target && target !== self && target.isAlive && target.root.isEnabled();
    const enemy = !!self && !!target && target.state.team !== self.state.team;
    this.overlay.setTargetBar(shown ? target!.sessionId : null, target?.state.hp ?? 0, target?.state.maxHp ?? 0, target ? lostLife(target.state) : 0, enemy ? "enemy" : "ally");
  }

  // Neither obstacle nor smoke between them, as the server judges it.
  private canAimAt(self: PlayerVisual, target: PlayerVisual): boolean {
    return canSee(self.state, target.state, this.pillars()) && !hiddenBySmoke(self, target, this.matchState.smokes?.values());
  }

  // Ligne de vue coupée entre le joueur (vivant) et sa cible (vivante) : calculée une fois par image.
  private targetBlocked(self: PlayerVisual | undefined, target: PlayerVisual | undefined): boolean {
    return (
      !!self &&
      self.isAlive &&
      !!target &&
      target !== self &&
      target.isAlive &&
      target.root.isEnabled() &&
      !this.canAimAt(self, target)
    );
  }

  // Anneau sous la cible ; si un obstacle la cache (ligne de vue coupée), l'anneau passe en gris et un pointillé
  // la relie au joueur : il voit pourquoi ses sorts refusent et qu'il doit contourner (décidé le 2026-11-19).
  private updateTargetMarker(self: PlayerVisual | undefined, target: PlayerVisual | undefined, blocked: boolean) {
    this.targetMarker.setEnabled(!!target);
    if (target) this.targetMarker.position.set(target.root.position.x, target.groundY + 0.06, target.root.position.z);
    const enemy = !!self && !!target && target.state.team !== self.state.team;
    if (!blocked && self && target && this.autoAttacking(self, target)) {
      // Auto attack on: the ring pulses, bigger and brighter.
      const pulse = 0.5 + 0.5 * Math.sin((performance.now() / 1000) * ATTACK_PULSE_HZ * 2 * Math.PI);
      this.targetMarker.scaling.setAll(REDUCED_MOTION ? 1 + ATTACK_PULSE_GROW : 1 + ATTACK_PULSE_GROW * pulse);
      Color3.LerpToRef(TARGET_MARKER_COLOR, ATTACK_MARKER_BRIGHT, pulse, this.attackMarkerColor);
      this.targetMarkerMaterial.emissiveColor = this.attackMarkerColor;
    } else {
      this.targetMarker.scaling.setAll(1);
      this.targetMarkerMaterial.emissiveColor = blocked ? TARGET_MARKER_BLOCKED : enemy ? TARGET_MARKER_COLOR : TARGET_MARKER_ALLY;
    }
    if (!blocked) {
      this.sightLine?.setEnabled(false);
      return;
    }
    const points = [self!.root.position.add(SIGHT_LINE_HEIGHT), target!.root.position.add(SIGHT_LINE_HEIGHT)];
    // Un tiret tous les 0,8 m environ, arrondi par paliers de 5 : le maillage n'est recréé que de loin en loin.
    const dashNb = Math.max(5, Math.round(Vector3.Distance(points[0], points[1]) / 4) * 5);
    // Le nombre de tirets fixe la taille du maillage : on le recrée quand il change, sinon on le met à jour.
    if (this.sightLine && this.sightLineDashes === dashNb) {
      CreateDashedLines("sightLine", { points, dashNb, instance: this.sightLine });
    } else {
      this.sightLine?.dispose();
      this.sightLine = CreateDashedLines("sightLine", { points, dashNb, dashSize: 3, gapSize: 2, updatable: true }, this.scene);
      this.sightLine.isPickable = false;
      // Mis à jour sans recalculer son volume englobant : toujours dessiné (sinon éliminé hors de sa place d'origine).
      this.sightLine.alwaysSelectAsActiveMesh = true;
      this.sightLineDashes = dashNb;
    }
    // Rouge pour un ennemi, vert pour un allié (comme l'anneau et la flèche au bord de l'écran).
    this.sightLine.color = target!.state.team !== self!.state.team ? SIGHT_LINE_COLOR : SIGHT_LINE_ALLY;
    this.sightLine.setEnabled(true);
  }

  // Cible hors champ : flèche au bord de l'écran dans sa direction, avec sa distance.
  private updateTargetPointer(self: PlayerVisual | undefined, target: PlayerVisual | undefined) {
    const camera = this.scene.activeCamera;
    if (!self || !self.isAlive || !target || target === self || !target.root.isEnabled() || !camera) {
      this.targetPointer.update(null, false, 0);
      return;
    }
    // La caméra vient de bouger (follow) : matrices de cette image, pas de la précédente.
    this.scene.updateTransformMatrix(true);
    const position = target.root.position;
    const screen = this.projector.project(position.x + BODY_CENTER.x, position.y + BODY_CENTER.y, position.z + BODY_CENTER.z);
    // Au doigt, plus loin du bord : les boutons (ordres, joystick, arc de compétences) bordent l'écran.
    const point = edgePoint(screen.x, screen.y, !screen.visible, this.projector.width, this.projector.height, IS_TOUCH ? TOUCH_EDGE_MARGIN : undefined);
    this.targetPointer.update(point, target.state.team !== self.state.team, distance(self.state, target.state));
  }

  // Son personnage bouge tout de suite, sans attendre le serveur (voir MovementPredictor) : en préparation et en combat,
  // vivant, hors charge (le serveur la mène seul).
  private predictSelf(dt: number) {
    const self = this.self;
    if (!self) return;
    const phase = this.matchState.phase;
    const active =
      (phase === "preparation" || phase === "fighting") &&
      self.isAlive &&
      !self.state.charging &&
      // Thrown, hauled or leaping: the server leads too.
      !self.state.forced &&
      // Digging: he does not move whatever the keys.
      !digs(self.state.castAbility) &&
      // Caught by an idol: walked to it.
      !self.hasEffect("entranced") &&
      !self.hasEffect("feared") &&
      // Changed into a toad: it wanders.
      !self.hasEffect("toad") &&
      !this.isSpectating &&
      this.loading.progress >= 1;
    const target = this.targetId && this.targetId !== this.room.sessionId ? this.players.get(this.targetId) : undefined;
    const root = self.root;
    self.predicted = this.predictor.update(
      dt,
      self.state,
      {
        target: target ? target.state : null,
        targetVelocity: this.targetVelocity.update(
          target ? target.sessionId : null,
          target ? target.state : null,
          this.matchState.time,
        ),
        targetAlive: !!target?.isAlive,
        confine: this.confinement(),
        serverTime: this.matchState.time,
        walls: this.wallLines(),
        bodies: this.standingBodies(),
      },
      active,
      { x: root.position.x, z: root.position.z, facing: root.rotation.y },
    );
    // Reprise (fin de charge…) : les touches tenues sont renvoyées pour être prédites.
    if (this.predictor.takeRestart()) this.sendMove();
  }

  // Where one's own character is held: its pen before the fight, out of the pens once the gates are down.
  private confinement(): ((pos: Position) => Position) | null {
    const { phase } = this.matchState;
    const zone = this.self && startZoneOf(this.self.state.team);
    return phase === "preparation" && zone ? (pos) => confineToZone(pos, zone) : this.penGuard(phase);
  }

  // 3v3 format, gates down during the fight: nobody walks into a pen (same rule as the server, see SkirmishRoom).
  private penGuard(phase: MatchPhase): ((pos: Position) => Position) | null {
    if (phase !== "fighting" || this.matchState.gatesOpen) return null;
    const zones = [startZoneOf(0), startZoneOf(1)];
    return (pos) => zones.reduce((held, zone) => keepOutOfPen(held, zone), pos);
  }

  // 3v3 format: what one's character goes through in the round, told once it has fallen.
  private noteWound(event: CombatEvent) {
    if ((event.kind !== "damage" && event.kind !== "heal") || !event.amount) return;
    const hud = useHudStore.getState();
    const round = this.matchState.round ?? 0;
    const wounds = hud.wounds?.round === round ? hud.wounds : noWounds(round);
    if (event.kind === "heal") return hud.setWounds({ ...wounds, healed: wounds.healed + Math.round(event.amount) });
    // (The price of the Blood Pact is no blow received.)
    if (event.abilityId === "bloodPact" && event.sourceId === event.targetId) return;
    const source = event.abilityId === ZONE_DAMAGE_ID ? undefined : this.players.get(event.sourceId)?.state;
    // The blows of the elementals are their Arcanist's.
    const striker = source?.owner ? this.players.get(source.owner)?.state : source;
    hud.setWounds(
      addBlow(wounds, {
        name: striker?.name ?? "",
        isBot: !!striker?.isBot,
        classId: striker?.classId ?? "",
        ally: !!striker && striker.team === this.self?.state.team,
        abilityId: strikeOf(event.abilityId),
        amount: Math.round(event.amount),
        dot: !!event.dot,
      }),
    );
  }

  // The name of a player, "" for a bot: next to the name of its character, a bot's says nothing.
  private playedBy(name: string): string {
    return [...this.players.values()].some((p) => p.state.name === name && p.state.isBot) ? "" : name;
  }

  // The end of the match, in order: the last death, said by an announcer, the camp that wins, said too, then the jingle of
  // victory or defeat with the table of the results.
  private ending = false;
  private endingTimers: ReturnType<typeof setTimeout>[] = [];
  private endMatch() {
    if (this.ending) return;
    this.ending = true;
    let told = false;
    const tell = () => {
      if (told || this.disposed) return;
      told = true;
      const { self } = this;
      if (self) this.gameAudio.matchTold(this.matchState.winner === self.state.team);
      useHudStore.getState().setMatchTold(true);
    };
    // (Still on the loading screen: nothing of the fight is heard there.)
    if (this.visiting && this.loading.progress < 1) return tell();
    const start = performance.now();
    // (Without sound, the picture of the last death still takes its time.)
    this.announcer.matchWon(this.matchState.winner, () => this.endingTimers.push(setTimeout(tell, Math.max(0, start + END_MIN_MS - performance.now()))));
    // (In a hidden tab, nothing moves on by itself.)
    this.endingTimers.push(setTimeout(() => {
      if (!told) this.announcer.hush();
      tell();
    }, END_MAX_MS));
  }

  private refreshHud(self: PlayerVisual | undefined, target: PlayerVisual | undefined) {
    const now = performance.now();
    if (now - this.lastHudRefresh < HUD_REFRESH_MS) return;
    this.lastHudRefresh = now;
    const nameOf = (id: string) => this.players.get(id)?.state.name ?? "";
    this.announcer.prepare([...this.players.values()].filter((p) => !p.state.owner).map((p) => p.state));

    const selfFrame = self ? buildSelfFrame(self, target, nameOf, this.players.values(), this.matchState.iceWalls, this.matchState.traps) : null;
    const targetFrame = self && target ? buildTargetFrame(self, target, nameOf, this.matchState.smokes?.values(), this.pillars()) : null;
    // Soi en premier (F1), puis les coéquipiers dans l'ordre de leurs touches (F2 à F8).
    const watched = (team: number) => (this.watcher ? buildWatched(this.players.values(), team, nameOf) : []);
    const { purses } = this.matchState;
    const group = withPurses(self ? buildGroup(self, this.groupMembers(), target, nameOf, this.pillars()) : watched(0), purses);
    const foes = withPurses(self ? buildFoes(self, this.players.values(), target, nameOf, this.pillars()) : watched(1), purses);
    const matchFrame = {
      ...buildMatchFrame(this.matchState, this.team ?? 0, (id) => this.players.get(id)?.state, this.room.sessionId),
      ...(self && buildShop(this.matchState, self, self.sessionId, this.players.values())),
    };
    const teammates = self ? buildTeammates(self, this.players.values()) : [];
    const loading = buildLoading(this.matchState.loading, this.room.sessionId, this.sentLoadPercent);
    const loaded = this.loading.progress >= 1;

    // On ne prévient React que si quelque chose a réellement changé.
    const snapshot = JSON.stringify([selfFrame, targetFrame, group, foes, matchFrame, teammates, loading, loaded]);
    if (snapshot === this.lastHudSnapshot) return;
    this.lastHudSnapshot = snapshot;
    const hud = useHudStore.getState();
    hud.setFrames(selfFrame, targetFrame, group, foes);
    // Premier combo ouvert : quelle case appuyer pour enchaîner (une seule fois, voir showHint).
    const combo = selfFrame?.comboAbility;
    if (combo && self && getClass(self.state.classId)?.abilities.some((id) => getAbility(id)?.after === combo)) {
      hud.showHint("combo", t(IS_TOUCH ? "hint.comboTouch" : "hint.combo", { ability: abilityName(chainRoot(combo)), s: COMBO_WINDOW }));
    }
    hud.setMatch(matchFrame, teammates);
    hud.setLoading(loading, loaded);
  }
}

// The prey of a Contract, seen by all.
function wantedOf(player: PlayerVisual): Wanted | null {
  if (!player.isAlive) return null;
  for (const effect of player.state.effects) {
    if (effect.kind === "contract") return { classId: player.state.classId, camp: player.state.team, left: effect.duration > 0 ? effect.remaining / effect.duration : 0 };
  }
  return null;
}
