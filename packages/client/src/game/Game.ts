import { krakenPicture } from "../pictures";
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
  ARENA_SIZE,
  TAB_TARGET_RANGE,
  terrainHeight,
  distance,
  getAbility,
  getClass,
  barAbilities,
  chainRoot,
  COMBO_WINDOW,
  hasLineOfSight,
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
  campOfTeam, startZoneOf,
  confineToZone,
  isIncapacitated,
  type ClassId,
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
  ORDERS,
  orderAvailable,
  ordersFor,
  type BotReplyMessage,
  type OrderSituation,
  type OrderId,
  SKIRMISH,
  SKIRMISH_CLASSES,
  keepOutOfPen,
  type Position,
  iceWallOf,
  type GroundAim,
  type WallLine,
  type XpEvent,
} from "@arena/shared";
import { ARENA_BOSS, ARENA_MAP, BOSS_ID, CONTROL_RULES, moveWaypoints, normalizeControl, ROUND_RUNNING, startFacingOf, TRAINING_KEYS_DONE_MESSAGE, TRAINING_WAYPOINT_MESSAGE, type BossIntroEvent, type BossSlainEvent, type SpoutEvent } from "@arena/shared";
import { ControlVisuals } from "./controlVisuals";
import { playedClass, useHudStore } from "../store";
import { CameraController } from "./CameraController";
import { REDUCED_MOTION, WorldOverlay, type StatusIndicator, type TargetMark } from "./WorldOverlay";
import { ScreenProjector } from "./screenProjection";
import type { MatchStateView } from "./matchState";
import {
  buildFoes,
  buildGroup,
  buildLoading,
  buildControlFrame,
  buildMatchFrame,
  buildSelfFrame,
  buildTargetFrame,
  buildTeammates,
  finalPhase,
} from "./hudFrames";
import { PerfBench } from "./perfBench";
import { BossIntro } from "./bossIntro";
import { KrakenSpouts } from "./krakenSpout";
import { CATALOG_SOUNDS, FINAL_STINGER_VOLUMES, FINAL_STINGERS, KRAKEN_SOUND_VOLUMES, KRAKEN_SOUNDS, MUSIC, PING_GAP, PING_REPEAT } from "./commonSounds";
import { audio } from "../audio/AudioManager";
import { Shadows } from "./shadows";
import type { ArenaKit } from "./arenaKit";
import { gameSounds } from "./gameSounds";
import type { MapStage } from "../mapStage";
import { BANK } from "../bankLighting";
import { StartMarkers } from "./startMarkers";
import { CampFlag } from "./campFlag";
import {
  TRAINING_CAPTURE_RADIUS,
  TRAINING_END_MESSAGE,
  TRAINING_NEXT_MESSAGE,
  TRAINING_ORDERS,
  TRAINING_STELE,
  TRAINING_STEP_MESSAGE,
  TRAINING_STEPS,
  trainingAbilities,
  trainingDusk,
  trainingStele,
  type TrainingStepId,
} from "@arena/shared";
import { FogOfWar, type FogWatcher } from "./FogOfWar";
import { SpellEffects } from "./SpellEffects";
import { IceWallFx } from "./iceWallFx";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { GameAudio } from "./GameAudio";
import { ABILITY_FX, PROJECTILE_TRAVEL_TIME, isProjectile, shootsBolts } from "./spellFx";
import { skyArenaHours } from "./skyHour";
import { HOLY_CASTS } from "./holyFx";
import { FIREBALL_SPELLS } from "./fireballFx";
import { SandDust } from "./sandDust";
import { SpellLighting } from "./spellLighting";
import { ARENA_SOUND_RECIPES, ArenaAudio } from "./arenaAudio";
import type { SpellLight } from "./spellLights";
import { errorText } from "../abilityStatus";
import { abilityName, className, effectLabel, keyLabel, t, type TextKey } from "../i18n";
import { keyBindings } from "../keyBindings";
import { KeyboardInput, type KeyAction } from "./KeyboardInput";
import { TouchJoystick, type StickVector } from "./TouchJoystick";
import { IS_TOUCH } from "../touch";
import { flyToScore } from "../hud/resourceFlight";
import { OrderWheel } from "./OrderWheel";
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
} from "./targeting";
import { CharacterAssets } from "./characterAssets";
import { LoadingTracker } from "./loading";
import { prefetchFromLobby, stopArenaPrefetch } from "./arenaPrefetch";
import { lobbyReady, waitForLobby } from "./lobbyPriority";
import { prefetchArenaDecor } from "./arenaPrefetch";
import { TrainingWaypoints } from "./trainingWaypoints";
import { MovementPredictor, VelocityTracker } from "./prediction";
import { PlayerVisual, type PlayerView } from "./PlayerVisual";
import { preloadKraken } from "./bossModel";
import { holdBackgroundDownloads } from "./loadGate";
import { RenderScale } from "./renderScale";

// Tab presses closer than this (ms) go on down the list of enemies instead of starting again from the nearest (3v3).
const TAB_CHAIN_MS = 1500;

// Distance au bord de l'écran de la flèche vers une cible hors champ, au doigt (48 px à la souris, voir TargetPointer).
const TOUCH_EDGE_MARGIN = 80;

// Textes flottants des événements de combat : contrôles et affaiblissements affichés (nom de l'effet), et
// issues d'un coup. Pas de texte pour l'Oubli : la cible ne doit pas le voir venir.
const FLOATING_EFFECTS = new Set(["mez", "stun", "root", "nearSight", "silenced", "poisoned", "gangrene", "armorBroken", "blinded", "pacified"]);
const INFO_LABELS: Partial<Record<CombatEvent["kind"], TextKey>> = {
  blocked: "float.blocked",
  evaded: "float.evaded",
  parried: "float.parried",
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
const PERF_REPORT_MS = 30_000;
// Attente maximale de l'écran de choix avant de lancer le préchargement du jeu (voir lobbyPriority).
const LOBBY_PRIORITY_MAX_MS = 10_000;
// Camera facing of a match: towards +z, the top of the minimap (see Minimap, z up).
const NORTH_UP = 0;
// 3v3 arena: the camera looks across the arena, from one long side to the other (the pens are at the two ends).
const SIDE_VIEW = Math.PI / 2;
// How far from the centre the camera follows a character towards a pen (meters, see keepArenaInView).
const SIDE_VIEW_REACH = 13;
// Shot on the gate of one's pen at the first round: tilt of the camera (radians from the vertical), distance, height
// looked at (meters), and seconds to glide back to the game view.
const GATE_SHOT = { beta: 1.32, radius: 17, height: 2.2 };
const GATE_SHOT_RETURN = 1.1;
// 3v3 format: the classes one can play are the only characters the loading screen waits for.
const SKIRMISH_FIRST_CLASSES: ReadonlySet<string> = new Set(SKIRMISH_CLASSES);
// Share of the reach gap (CameraController.reachGap) the north camp's view moves south: 1 would mirror the south camp.
const NORTH_CAMP_SHIFT = 0.5;
// Préchargement de l'arène pendant le choix de classe (décidé le 2026-11-25) : il faisait saccader les personnages du
// lobby pendant 8 s. Il part ARENA_AFTER_CHOICE_MS après le choix (le geste du personnage a le temps de se jouer), au
// plus tard quand il reste ARENA_LATEST_SECONDS au compte à rebours, et tout de suite si la partie démarre plus tôt.
// Il lui faut une dizaine de secondes.
// Since the 10 s solo lobby (2026-12-10), the countdown starts below ARENA_LATEST_SECONDS: preloading then starts right
// after the lobby screen loads, unless the player picks a class first. The loading phase (up to 60 s) leaves it time.
const ARENA_AFTER_CHOICE_MS = 2000;
// Tutorial: classes of the characters on the ground at the first step (the player's Guardian and Brakk, the Blade he
// fights). The others (class changes, wounded ally, bots) come minutes later: they load behind the game.
const TRAINING_FIRST_CLASSES: ReadonlySet<string> = new Set([TRAINING_STEPS[0].classId, "lame"]);
const ARENA_LATEST_SECONDS = 8;
const ARENA_CHECK_MS = 250;

// Quand la caméra tourne pendant un déplacement, on renvoie la direction au plus 20 fois par seconde.
const YAW_RESEND_MS = 50;
const YAW_RESEND_THRESHOLD = 0.02;

// En développement, ?lag=150 dans l'adresse retarde l'envoi des déplacements (en ms) : simule un joueur éloigné pour
// essayer la prédiction.
// ?bots : intentions des bots au-dessus de leur tête (le serveur ne les envoie qu'en développement).
const SHOW_BOT_INTENTS = new URLSearchParams(location.search).has("bots");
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
// by itself (the densest fight, or the Kraken while someone fights it); the player's character stays idle at spawn.
// Record the canvas only: the HUD and the name labels are HTML, so they stay out of the footage.
const FILMING = import.meta.env.DEV && typeof location !== "undefined" && new URLSearchParams(location.search).has("tournage");
// "?tournage=aube" or "?tournage=crepuscule": only the fights on that bank are filmed.
const FILMING_BANK = FILMING ? ({ aube: BANK.aube, crepuscule: BANK.crepuscule } as Record<string, number>)[new URLSearchParams(location.search).get("tournage") ?? ""] : undefined;
// Filming: how often the followed point is chosen again (s), radius of a fight (m), how fast the camera catches up.
const FILMING_PICK_EVERY = 3;
const FILMING_FIGHT_RADIUS = 15;
const FILMING_EASE = 1.2;
// Filming: camera distance (m; 37.4 in play), slow sweep around the action (radians, period in s), and at most this
// long on the Kraken before going back to the players' fights for FILMING_BOSS_REST seconds.
const FILMING_RADIUS = 21;
const FILMING_SWEEP = 0.35;
const FILMING_SWEEP_PERIOD = 24;
const FILMING_BOSS_MAX = 15;
const FILMING_BOSS_REST = 30;

// Identifiant donné par le serveur aux coups d'auto-attaque dans les événements de combat.
const AUTO_ATTACK_ID = "auto";
// Musique du Kraken : il attaque à moins de sa portée d'aggro + BOSS_MUSIC_MARGIN m de nous.
const BOSS_MUSIC_MARGIN = 10;
// Portée d'aggro du Kraken sur la carte (m).
const BOSS_RANGE = ARENA_BOSS.range;
// Pied du drapeau de l'Aube de l'arène d'entraînement : au nord, entre les mannequins et la palissade.
const TRAINING_FLAG = { x: 0, z: 17.6 };
// Elle s'arrête quand on est mort, ou à plus de sa portée + BOSS_MUSIC_LEAVE m pendant BOSS_MUSIC_LEAVE_SECONDS s.
const BOSS_MUSIC_LEAVE = 20;
const BOSS_MUSIC_LEAVE_SECONDS = 3;
// Issues possibles d'un coup d'auto-attaque (le coup est porté, qu'il touche ou non).
const SWING_EVENTS = new Set<CombatEvent["kind"]>(["damage", "blocked", "parried", "evaded", "absorbed", "intercepted", "missed"]);
// Point visé pour savoir si une maison cache le joueur : le milieu de son corps.
// Au-delà de ces dégâts (ou sur un critique), la réaction est plus marquée.
const HEAVY_HIT = 200;

// Distance au point regardé (m) au-delà de laquelle le sillage des autres personnages n'est plus dessiné.
const WADE_RANGE = 45;
// Light of a cast in progress (see updateSpellLight): height above the feet, reach (m), strength.
const CAST_LIGHT = { height: 1.3, radius: 3.5, intensity: 0.7 };
// Hauteur du point visé sur le personnage pour savoir si un bâtiment le cache.
const OCCLUDER_FOCUS_HEIGHT = new Vector3(0, 1.2, 0);

// A thumb dragged less than this (px) from where it pressed an aimed ability casts it straight ahead.
const AIM_DEAD_ZONE = 14;
// Dragged this far (px) or more, it is cast as far as it goes.
const AIM_FULL_DRAG = 95;
// Aiming may begin this long before the end of the cooldown (ms).
const AIM_EARLY_MS = 500;

export class Game {
  private engine: Engine;
  private scene: Scene;
  private camera: CameraController;
  private overlay: WorldOverlay;
  private projector: ScreenProjector;
  private spellEffects: SpellEffects;
  // The Arcanist's ice walls (synced from the room's state, see iceWallFx.ts).
  private iceWalls: IceWallFx;
  // The light of the spells on the characters (see SpellLighting), and the list gathered each frame.
  private spellLighting: SpellLighting;
  // Sand kicked up on the arena's sand: steps, the Charge, sudden stops (see SandDust).
  private sandDust: SandDust;
  // Sounds of the 3v3 rounds (stinger of one's camp, war drums, horns); null elsewhere.
  private arenaAudio: ArenaAudio | null = null;
  private spellLights: SpellLight[] = [];
  // La carte de l'éditeur (arene.json), affichée comme dans l'éditeur, en lecture seule.
  private mapStage: MapStage | null = null;
  // Repères des zones de départ (anneau, bannières) jusqu'au début du combat.
  private startMarkers: StartMarkers | null = null;
  // Contrôle de zones : stèles, drapeaux, cercles de prise, soleils et lunes au sol ; camps des zones déjà appliqués à
  // la végétation et à la lumière de la carte.
  private controlVisuals: ControlVisuals | null = null;
  // Tutoriel : le drapeau de l'Aube, planté derrière les mannequins de l'arène d'entraînement.
  private trainingFlag: CampFlag | null = null;
  // Tutorial, move step: the circles to walk into (see TrainingWaypoints) and where they are.
  private trainingWaypoints: TrainingWaypoints | null = null;
  private waypointSpots: { x: number; z: number }[] = [];
  private zoneSceneryKey = ",,";
  private minimapKey = "";
  private mapAudioStarted = false;
  private shadows: Shadows | null = null;
  private fog: FogOfWar;
  private gameAudio: GameAudio;
  private keyboard: KeyboardInput;
  // Écrans tactiles : joystick flottant à gauche (voir TouchJoystick) ; sa direction, dans le repère de l'écran.
  private joystick: TouchJoystick | null = null;
  private stick: StickVector | null = null;
  private orderWheel: OrderWheel;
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
  // Premier clic sur une classe de l'écran de choix (le serveur attribue d'office la première à l'arrivée).
  private classChosenAt: number | null = null;
  private lastHudSnapshot = "";
  // Chargement du jeu, suivi pour l'écran de chargement ; dernier pourcentage envoyé au serveur.
  private loading: LoadingTracker;
  private sentLoadPercent = -1;
  // Opens the gate of the downloads that wait for the loading screen (see loadGate.ts).
  private releaseBackgroundDownloads: () => void;
  // The page was hidden at some point while loading (other app, locked screen): its loading time includes that pause.
  private hiddenWhileLoading = typeof document !== "undefined" && document.visibilityState === "hidden";
  private readonly onVisibility = () => {
    if (document.visibilityState === "hidden" && this.loading.progress < 1) this.hiddenWhileLoading = true;
  };
  private pingTimer: ReturnType<typeof setInterval>;
  private perfTimer: ReturnType<typeof setInterval>;
  // Prédiction du déplacement de son propre personnage.
  private predictor = new MovementPredictor();
  private targetVelocity = new VelocityTracker();
  // Instant d'envoi de la mesure en cours (null si elle a répondu) ; jeu arrêté (réponses ignorées).
  private pingSentAt: number | null = null;
  private disposed = false;
  // Arrivée du Kraken en cours (voir bossIntro.ts).
  private bossIntro: BossIntro | null = null;
  // Colonnes d'eau du Fracas des abysses (voir krakenSpout.ts).
  private spouts = new KrakenSpouts({
    surface: (x, z) => this.mapStage?.surfaceAt(x, z) ?? terrainHeight(x, z),
    emit: (name, x, y, z, count, scale) => this.mapStage?.emitWater(name, x, y, z, count, scale),
  });
  private perfBench: PerfBench | null = null;
  // Finale dont la musique a été lancée (camps qui réapparaissent encore, -1 : pas de finale ; undefined : pas encore vu
  // le combat), et musique de la finale déjà lancée.
  private finalAudioKey: number | undefined;
  private finalMusicStarted = false;
  // Musique du combat contre le Kraken en cours (de l'engagement à sa mort ou son retour au fond).
  private bossMusic = false;
  private bossAwayTime = 0;
  // Son d'annonce de la finale en cours : sa musique ne partira qu'après lui.
  private finalStingerPending = false;
  // Remous de son arrivée en train de jouer (coupés quand la caméra revient).
  private stirSound: { stop(): void } | null = null;
  // Personnage survolé par la souris (contour), et souris au-dessus du canvas.
  private hoveredId: string | null = null;
  private hoveredColor: Color3 | null = null;
  // Dernier calcul du survol : souris immobile, il n'est refait que HOVER_REFRESH_MS plus tard (les personnages bougent).
  private hoverCheck = { x: NaN, y: NaN, at: 0, active: false };
  private pointerInside = false;

  private canvas: HTMLCanvasElement;

  constructor(
    // Canvas, engine, scene, map, characters: possibly made ready on the home screen (see arenaKit.ts).
    private kit: ArenaKit,
    overlayElement: HTMLElement,
    private room: Room,
    // Tutoriel, sur l'arène d'entraînement : ni contrôle de zones, ni Kraken, ni brouillard de guerre (le joueur et le PNJ
    // sont seuls, le serveur montre tout).
    private training = false,
    // 3v3 format, in the gladiator arena (see server/src/SkirmishRoom.ts): rounds to the death, no zone control, no
    // Kraken, no fog of war (everyone sees everyone), no orders to the bots.
    private skirmish = false,
  ) {
    const canvas = (this.canvas = kit.canvas);
    this.engine = kit.engine;
    // The canvas was not in the page until now.
    this.engine.resize();
    this.renderScale = new RenderScale(this.engine, () => {
      const phase = this.matchState.phase;
      // Pas derrière l'écran de chargement : l'arène n'y est presque pas dessinée, les images/s n'y voudraient rien dire.
      return (phase === "preparation" && this.loading.progress >= 1) || phase === "fighting";
    });
    this.scene = kit.scene;
    this.renderScale.attachScene(this.scene);
    // Illustration de l'encadré d'arrivée du Kraken : chargée d'avance (l'encadré ne dure que quelques secondes).
    new Image().src = krakenPicture();
    // Banc de mesure des performances (?bench) : résultats envoyés au serveur pour la télémétrie.
    if (new URLSearchParams(location.search).has("bench")) {
      this.perfBench = new PerfBench(this.engine, this.scene, canvas, (results) => this.room.send("bench", { results }));
    }
    // Le chargement commence dès la salle d'attente ; le serveur attend que chacun ait fini avant la préparation.
    this.loading = new LoadingTracker(() => this.sendLoadProgress());
    this.releaseBackgroundDownloads = holdBackgroundDownloads();

    this.camera = new CameraController(this.scene, canvas);
    this.projector = new ScreenProjector(this.scene, canvas);
    this.overlay = new WorldOverlay(overlayElement, this.projector);
    this.targetPointer = new TargetPointer(overlayElement);
    this.hitGlow = new HitGlow(overlayElement);
    // Marques des sorts posées sur le sol, ou sur l'eau qui le recouvre.
    this.spellEffects = new SpellEffects(this.scene, (x, z) => this.mapStage?.surfaceAt(x, z) ?? terrainHeight(x, z));
    this.iceWalls = new IceWallFx(this.scene, this.spellEffects.bolts, this.spellEffects.fxMarks);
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
      if (this.skirmish && !this.disposed && this.matchState.phase === "classSelect") void prefetchFromLobby();
      await this.arenaTurn();
      // (A game already left must not stop the download of the home screen, or of the next lobby.)
      if (this.skirmish && !this.disposed) stopArenaPrefetch();
    });
    this.characterAssets = kit.assets;
    this.characterAssets.gate = lobbyFirst;
    void this.loading.track(
      lobbyFirst.then(() => {
        if (this.disposed) return;
        const track = <T>(task: Promise<T>, weight?: number) => this.loading.track(task, weight);
        // Chaque lancement à part : une erreur dans l'un ne doit pas empêcher de déclarer les suivants (la barre
        // atteindrait sinon 100 % sans eux).
        const launches = [
          // Tutorial: only the characters there from the first step are waited for (see TRAINING_FIRST_CLASSES).
          () => this.characterAssets.preload(track, this.training ? TRAINING_FIRST_CLASSES : this.skirmish ? SKIRMISH_FIRST_CLASSES : undefined),
          // With the replaced common sounds (elimination announcement…), so they play on time the first time. The
          // tutorial has no Kraken: neither its sounds nor its music.
          () =>
            audio.preloadGame(
              gameSounds(this.skirmish ? ARENA_SOUND_RECIPES : []),
              [],
              track,
            ),
          // La carte : sol peint, décors (même géométrie que celle du serveur), rivière, couronne.
          () => void track(this.loadMap(), 30),
          () => void track(this.controlVisuals?.load() ?? Promise.resolve(), 3),
          // The Kraken's model is ready when it rises (taken over by BossModel). It stays in the loading screen: parsed
          // behind the game, it froze the first seconds of the match for half a second (Safari, 2026-12-13), for
          // 0.4 MB saved. Its sounds and its music wait (see loadLater).
          () => void track(this.training || this.skirmish ? Promise.resolve() : preloadKraken(this.scene), 10),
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
    this.fog = new FogOfWar(this.scene);
    this.gameAudio = new GameAudio(this.camera, this.room.sessionId);
    this.gameAudio.fightStartSound = !this.skirmish;
    this.arenaAudio = this.skirmish ? new ArenaAudio() : null;
    // Les pistes de sons des compétences réglées passent par l'audio du jeu (spatialisé).
    this.spellEffects.scenery.sounds = this.gameAudio.sink;

    this.createEnvironment();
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
    this.orderWheel = new OrderWheel(canvas, () => this.orderWheelItems(), (order) => this.giveOrder(order));

    // Commandes accessibles depuis l'interface React (choix de classe, lancement anticipé).
    useHudStore.getState().setActions({
      selectClass: (classId) => {
        this.classChosenAt ??= performance.now();
        this.room.send("selectClass", { classId });
      },
      selectTeam: (team) => this.room.send("selectTeam", { team }),
      setReady: (ready) => this.room.send("ready", { ready }),
      setSkill: (skill) => this.room.send("skill", { skill }),
      forceStart: () => this.room.send("forceStart"),
      setBotClass: (botId, classId) => this.room.send("setBotClass", { botId, classId }),
      selectTarget: (playerId) => this.setTarget(playerId),
      selectSelf: () => this.setTarget(this.room.sessionId),
      trainingNext: () => this.room.send(TRAINING_NEXT_MESSAGE),
      trainingKeysDone: () => this.room.send(TRAINING_KEYS_DONE_MESSAGE),
      trainingEnd: (reason) => this.room.send(TRAINING_END_MESSAGE, { reason }),
      castAbility: (abilityId) => this.castAbility(abilityId),
      aimStart: (abilityId) => this.startAim(abilityId, true),
      aimDrag: (dx, dy) => {
        const touch = this.aiming?.touch;
        if (!touch) return;
        touch.dx = dx;
        touch.dy = dy;
        if (Math.hypot(dx, dy) >= AIM_DEAD_ZONE) touch.dragged = true;
      },
      aimEnd: (cast) => (cast ? this.confirmAim() : this.cancelAim()),
      toggleAttack: () => this.handleAction("toggleAttack"),
      nextTarget: () => this.handleAction("nextTarget"),
      clearTarget: () => this.handleAction("clearTarget"),
      openOrderWheel: (pointerId, x, y) => this.orderWheel.openTouch(pointerId, x, y),
    });

    // En développement : scène et joueurs accessibles depuis la console du navigateur.
    if (import.meta.env.DEV) {
      Object.assign(window, { scene: this.scene, players: this.players, characterAssets: this.characterAssets, mapStage: () => this.mapStage, controlVisuals: () => this.controlVisuals, audio, spellEffects: this.spellEffects });
    }

    this.measurePing();
    this.pingTimer = setInterval(() => this.measurePing(), PING_INTERVAL_MS);
    // Images/s et résolution, pour la télémétrie : le serveur garde le dernier envoi et le joint au résultat du joueur.
    this.perfTimer = setInterval(() => this.sendPerf(), PERF_REPORT_MS);

    this.engine.runRenderLoop(() => this.renderFrame());
    window.addEventListener("resize", this.handleResize);
  }

  dispose() {
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.disposed = true;
    this.releaseBackgroundDownloads();
    this.stirSound?.stop();
    document.documentElement.classList.remove("final-pause");
    this.perfBench?.dispose();
    this.targetPointer.dispose();
    this.hitGlow.dispose();
    clearInterval(this.pingTimer);
    clearInterval(this.perfTimer);
    useHudStore.getState().setActions(null);
    window.removeEventListener("resize", this.handleResize);
    this.canvas.removeEventListener("pointerenter", this.handlePointerEnter);
    this.canvas.removeEventListener("pointerleave", this.handlePointerLeave);
    this.keyboard.dispose();
    this.joystick?.dispose();
    this.orderWheel.dispose();
    this.camera.dispose();
    this.overlay.dispose();
    this.projector.dispose();
    this.iceWalls.dispose();
    this.spellEffects.dispose();
    this.sandDust.dispose();
    this.fog.dispose();
    this.startMarkers?.dispose();
    this.controlVisuals?.dispose();
    this.trainingFlag?.dispose();
    this.trainingWaypoints?.dispose();
    this.gameAudio.dispose();
    this.arenaAudio?.dispose();
    this.sendPerf();
    this.room.leave();
    this.renderScale.dispose();
    this.kit.dispose();
  }

  private renderScale: RenderScale;
  private sendPerf() {
    const stats = this.renderScale.stats();
    if (stats) this.room.send("perf", stats);
  }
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
  // kept out of the loading screen, see loadGate.ts). The Kraken rises minutes into the match: its sounds and its
  // music (decoded off the main thread); the tutorial has no Kraken, but characters that join at later steps.
  private loadedLater = false;
  private loadLater() {
    if (this.loadedLater || this.disposed) return;
    this.loadedLater = true;
    this.kit.releaseModels();
    this.releaseBackgroundDownloads();
    // A failed download is not an error here: the sound or the music is asked for again when it plays.
    const quiet = <T>(task: Promise<T>) => {
      task.catch(() => undefined);
      return task;
    };
    if (this.training) {
      void this.characterAssets.preloadRest();
      return;
    }
    // No Kraken in the 3v3 arena.
    if (this.skirmish) return;
    audio.preloadGame(new Set([...Object.values(KRAKEN_SOUNDS), ...CATALOG_SOUNDS.krakenDeath]), [MUSIC.kraken], quiet, false);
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
    // Tutorial, move step: the first move hides the key and thumb hints.
    if (this.training && input.up && !useHudStore.getState().trainingMoved) useHudStore.getState().setTrainingMoved(true);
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
  // 3v3 format, during the shot on the gates (and the glide back), the controls keep the game view's directions.
  private moveDirection(): { x: number; z: number } {
    const stick = this.stick;
    const yaw = this.skirmish && this.gateShot > 0 ? SIDE_VIEW : this.camera.yaw;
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

  // Tutoriel, étapes pickup et capture : la flèche de la bulle vise le soleil posé au sol, ou la stèle. Sa position à l'écran passe par deux
  // variables CSS, posées à chaque image sans redessiner la bulle (comme WorldOverlay) ; le store ne sait que si elle
  // est à montrer.
  private aimTrainingArrow(step: TrainingStepId) {
    const hud = useHudStore.getState();
    // Le soleil à ramasser, ou la stèle à prendre (la flèche au-dessus de son sommet).
    const point = step === "pickup" ? this.matchState.pickups?.values().next().value : step === "capture" ? TRAINING_STELE : undefined;
    const lift = step === "capture" ? 3.5 : 1.5;
    const screen = point ? this.projector.project(point.x, terrainHeight(point.x, point.z) + lift, point.z) : null;
    const aim = !!screen?.visible;
    if (screen && aim) {
      const style = document.documentElement.style;
      style.setProperty("--training-aim-x", `${Math.round(screen.x)}px`);
      style.setProperty("--training-aim-y", `${Math.round(screen.y) - 8}px`);
    }
    if (hud.trainingAim !== aim) hud.setTrainingAim(aim);
  }

  // Tutoriel, partie « objectifs » : la stèle apparaît au centre de l'arène ; la nuit du Crépuscule tombe, et le jour
  // revient tant que l'Aube tient la stèle.
  private updateTrainingScene() {
    const step = useHudStore.getState().trainingStep;
    if (!step) return;
    if (!this.controlVisuals && trainingStele(step)) {
      this.controlVisuals = new ControlVisuals(
        this.scene,
        { cuts: [0.323, 0.61], steles: [TRAINING_STELE] },
        this.spellEffects.particleFactory,
        (x, z) => terrainHeight(x, z),
        (meshes) => this.shadows?.cast(meshes),
        TRAINING_CAPTURE_RADIUS,
      );
      void this.controlVisuals.load();
    }
    this.aimTrainingArrow(step);
    const owner = this.matchState.zones?.[0]?.owner;
    if (this.mapStage) this.mapStage.forcedNight = trainingDusk(step) && owner !== 0 ? 1 : null;
  }

  // Contrôle de zones : la végétation et la lumière de chaque zone suivent le camp qui la tient (voir
  // MapStage.previewZones), mises à jour seulement quand une zone change de camp.
  private updateZoneScenery() {
    const zones = this.matchState.zones;
    const stage = this.mapStage;
    if (!zones || !stage) return;
    const owners = Array.from(zones, (zone) => (zone.owner === 0 || zone.owner === 1 ? zone.owner : null));
    const key = owners.join(",");
    if (key === this.zoneSceneryKey) return;
    this.zoneSceneryKey = key;
    stage.previewZones(owners);
  }

  // 3v3 format: the gates of the pens follow the server, the cooldowns shown start afresh with each round, and the wall
  // of the zone that closes in at the end of a long round.
  private shownRound = 0;
  private shrinkWall: Mesh | null = null;
  private updateSkirmishScene() {
    const state = this.matchState;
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

  // Mort, son camp réapparaît encore (contrôle de zones) : il revient après respawnInterval secondes.
  private get awaitingRespawn(): boolean {
    const self = this.self;
    const state = this.matchState;
    if (!self || self.isAlive || !state.zones?.length) return false;
    // Also the last wave of a camp wiped when the other reached the threshold.
    if ((self.state.respawnIn ?? 0) > 0) return true;
    return ((state.respawning ?? 0) & (1 << campOfTeam(self.state.team, state.campSwap))) !== 0;
  }

  // Mort pendant le combat : la caméra devient libre et le brouillard de guerre disparaît (côté serveur).
  private get isSpectating(): boolean {
    const self = this.self;
    return !!self && (FILMING || (!self.isAlive && this.matchState.phase === "fighting"));
  }

  // Filming mode: the point the camera eases towards, chosen again every FILMING_PICK_EVERY seconds.
  private filmingGoal: Vector3 | null = null;
  private filmingPickIn = 0;
  private filmingTime = 0;
  private filmingStarted = false;
  // Camera heading when filming started: the sweep swings around it.
  private filmingAlpha = 0;
  // Time spent on the Kraken in a row, and how long it stays off the menu.
  private filmingOnBoss = 0;
  private filmingBossRest = 0;

  private followAction(focus: Vector3, dt: number) {
    this.filmingTime += dt;
    if (!this.filmingStarted) {
      this.filmingStarted = true;
      // Hooks for the recording script run in the page: the game's sound effects, and the filming player's camp
      // (0: Dawn, 1: Dusk) to know which bank's side the match put them on.
      (window as Window & { filming?: unknown }).filming = {
        sound: () => audio.filmingCapture(),
        camp: () => (this.self ? campOfTeam(this.self.state.team, this.matchState.campSwap) : null),
      };
      this.camera.camera.radius = FILMING_RADIUS;
      this.filmingAlpha = this.camera.camera.alpha;
    }
    this.camera.camera.alpha = this.filmingAlpha + Math.sin((this.filmingTime / FILMING_SWEEP_PERIOD) * Math.PI * 2) * FILMING_SWEEP;
    this.filmingBossRest -= dt;
    this.filmingPickIn -= dt;
    if (!this.filmingGoal || this.filmingPickIn <= 0) {
      this.filmingPickIn = FILMING_PICK_EVERY;
      const boss = this.players.get(BOSS_ID);
      const alive = [...this.players.values()].filter((p) => p.isAlive && p !== boss && p !== this.self);
      const busy = (p: PlayerVisual) => p.state.attacking || p.state.castAbility !== "";
      const near = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z) <= FILMING_FIGHT_RADIUS * 2;
      const onBoss = this.filmingBossRest <= 0 && boss?.isAlive && alive.some((p) => busy(p) && near(p.root.position, boss.root.position));
      this.filmingOnBoss = onBoss ? this.filmingOnBoss + FILMING_PICK_EVERY : 0;
      if (this.filmingOnBoss >= FILMING_BOSS_MAX) {
        this.filmingOnBoss = 0;
        this.filmingBossRest = FILMING_BOSS_REST;
      }
      // Not on the pick that reaches the cap: the rest has just started.
      if (onBoss && boss && this.filmingBossRest <= 0) {
        this.filmingGoal = boss.root.position.clone();
      } else {
        const onBank = FILMING_BANK === undefined ? alive : alive.filter((p) => this.mapStage?.bankAtPosition(p.root.position.x, p.root.position.z) === FILMING_BANK);
        const active = onBank.filter(busy);
        const pool = active.length ? active : onBank.length ? onBank : alive;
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
    }
    if (!this.filmingGoal) return;
    const ease = 1 - Math.exp(-FILMING_EASE * dt);
    focus.x += (this.filmingGoal.x - focus.x) * ease;
    focus.z += (this.filmingGoal.z - focus.z) * ease;
  }

  // Combat contre le Kraken (2026-12-08) : sa musique part quand on le frappe, ou qu'il attaque alors qu'on est à portée de
  // ses tirs (nearby : vérifier la distance) ; elle remplace celle des rives (ou de la finale) jusqu'à sa mort, son
  // retour au fond, notre mort, ou qu'on s'éloigne (voir updateBossMusic), puis la musique d'avant revient en fondu ;
  // elle repart si on y retourne.
  private engageBoss(nearby = false) {
    if (this.bossMusic) return;
    const self = this.self;
    const boss = this.players.get(BOSS_ID);
    if (!self?.isAlive || !boss?.isAlive) return;
    // Il attaque : à moins de sa portée + BOSS_MUSIC_MARGIN ; on le frappe : à moins de la distance où elle s'arrête.
    const distance = this.bossDistance(self, boss);
    if (distance > BOSS_RANGE + (nearby ? BOSS_MUSIC_MARGIN : BOSS_MUSIC_LEAVE)) return;
    this.bossMusic = true;
    this.mapStage?.stopMusic();
    void audio.playMusic(MUSIC.kraken, "normal");
  }

  // Distance au sol (m) entre nous et le Kraken.
  private bossDistance(self: PlayerVisual, boss: PlayerVisual): number {
    return Math.hypot(self.root.position.x - boss.root.position.x, self.root.position.z - boss.root.position.z);
  }

  private updateBossMusic(dt: number) {
    if (!this.bossMusic) return;
    const boss = this.players.get(BOSS_ID);
    const self = this.self;
    // Loin de lui (au-delà de sa portée + BOSS_MUSIC_LEAVE m) pendant BOSS_MUSIC_LEAVE_SECONDS : le combat est quitté (un
    // aller-retour au bord ne coupe pas la musique).
    const far =
      !!boss && !!self && this.bossDistance(self, boss) > BOSS_RANGE + BOSS_MUSIC_LEAVE;
    // (Une image très en retard, onglet en arrière-plan, ne compte pas plus qu'une image normale.)
    this.bossAwayTime = far ? this.bossAwayTime + Math.min(dt, 0.1) : 0;
    if (boss?.isAlive && self?.isAlive && this.bossAwayTime < BOSS_MUSIC_LEAVE_SECONDS && this.matchState.phase === "fighting") return;
    this.bossMusic = false;
    this.bossAwayTime = 0;
    // Partie finie : la musique de l'écran de fin s'en occupe.
    if (this.matchState.phase !== "fighting") return;
    // Annonce de la finale en cours : sa musique partira à la fin du son (voir updateFinalAudio).
    if (this.finalStingerPending) audio.stopMusic();
    else if (this.finalMusicStarted) void audio.playMusic(MUSIC.final, "final");
    else {
      audio.stopMusic();
      this.mapStage?.resumeMusic();
    }
  }

  // Arrivée du Kraken : remous, colonne d'eau, il sort de l'eau (en temps réel : le combat est en pause) ; à la fin, la
  // pause levée, un ping rouge sur la minicarte à sa place.
  private updateBossIntro(dt: number) {
    const intro = this.bossIntro;
    if (!intro) return;
    // Sons : les remous jusqu'au retour de la caméra (coupés en douceur), le jaillissement de la colonne d'eau.
    // Une image très en retard (onglet en arrière-plan) peut franchir tous les moments d'un coup : rien ne joue.
    const cues = intro.update(dt);
    for (const cue of cues.includes("back") ? ["back"] : cues) {
      if (cue === "stir") {
        // Le son peut finir de charger après le retour de la caméra : il est alors coupé aussitôt.
        void audio.playTrack(KRAKEN_SOUNDS.stir, { volume: KRAKEN_SOUND_VOLUMES.stir }).then((sound) => {
          if (this.bossIntro === intro && !intro.past("back")) this.stirSound = sound;
          else sound?.stop();
        });
      }
      if (cue === "rise") void audio.playTrack(KRAKEN_SOUNDS.rise, { volume: KRAKEN_SOUND_VOLUMES.rise });
      if (cue === "back") {
        this.stirSound?.stop();
        this.stirSound = null;
      }
    }
    const boss = this.players.get(BOSS_ID);
    boss?.setBossIntro(intro.emergence, intro.stain);
    if (intro.banner !== useHudStore.getState().bossAnnounce) useHudStore.getState().setBossAnnounce(intro.banner);
    // Fini de notre côté, mais la levée de la pause n'est pas encore arrivée du serveur : on attend (sinon l'image se
    // décolorerait un instant, comme pour une finale).
    if (!intro.done || this.paused) return;
    boss?.setBossIntro(1, 1);
    useHudStore.getState().setMinimapPing({ x: intro.x, z: intro.z });
    // Le ping sonne à chaque cercle qui part sur la minicarte.
    for (let i = 0; i < PING_REPEAT; i++) {
      setTimeout(() => {
        if (!this.disposed) void audio.playTrack(KRAKEN_SOUNDS.ping, { volume: KRAKEN_SOUND_VOLUMES.ping, priority: true });
      }, i * PING_GAP * 1000);
    }
    this.bossIntro = null;
  }

  // Suit son personnage, ou en mode spectateur un point que l'on déplace avec ZQSD (pendant l'arrivée du Kraken, la
  // caméra file vers l'étang et revient).
  private updateCamera(dt: number) {
    const self = this.self;
    if (!self) return;
    // Fixed camera, alive or spectating, set every frame. Matches (decided 2026-12-13): north up for both camps, like
    // the minimap, so the screen and the minimap always agree (Dawn sees itself top left, Dusk bottom right). The
    // tutorial keeps it behind the spawn facing (towards the centre of its small arena, which is north there too).
    // The 3v3 arena is seen from the side, the same for both camps: each has the other as far across the screen (Dawn
    // on the left, Dusk on the right), so neither sees further ahead than the other.
    this.camera.faceTowards(this.training ? startFacingOf(self.state.team, this.matchState.campSwap) : this.skirmish ? SIDE_VIEW : NORTH_UP);
    if (this.updateGateShot(self, dt)) return;
    if (!this.isSpectating) {
      // Retour à la vie (Résurrection) : la caméra revient sur le personnage et les touches lui sont rendues.
      if (this.spectatorFocus) {
        this.spectatorFocus = null;
        this.sendMove();
      }
      // La caméra suit le sol sous le personnage : projeté en l'air, on le voit s'envoler.
      const followed = self.root.position.clone();
      followed.y = self.groundY;
      followed.addInPlace(this.updateFraming(self, dt));
      if (this.skirmish) this.keepArenaInView(followed, self.state.team);
      // North up (see above): the camp starting in the north has the enemy towards the bottom of the screen, where the
      // tilted view reaches about half as far. The view moves south by part of the gap: further towards the enemy, the
      // character a little higher on screen (the full gap put it too high, hiding the north; decided 2026-12-13).
      const shift = !this.training && !this.skirmish && startZoneOf(self.state.team, this.matchState.campSwap).z > 0 ? this.camera.reachGap() * NORTH_CAMP_SHIFT : 0;
      this.camera.follow(this.bossIntro ? this.bossIntro.camera(followed) : followed, shift, self.root.position);
      this.resendMoveIfChanged();
      return;
    }
    // Le cadrage de combat ne sert plus : le point libre part de là où regardait la caméra (pas de saut), et le
    // décalage est oublié (pas de retour vers l'ancienne cible à la résurrection).
    if (!this.spectatorFocus) {
      this.spectatorFocus = this.camera.camera.target.clone();
      this.framingOffset.setAll(0);
    }
    const dir = this.moveDirection();
    const limit = ARENA_SIZE / 2;
    if (FILMING) this.followAction(this.spectatorFocus, dt);
    this.spectatorFocus.x = Math.max(-limit, Math.min(limit, this.spectatorFocus.x + dir.x * SPECTATOR_SPEED * dt));
    this.spectatorFocus.z = Math.max(-limit, Math.min(limit, this.spectatorFocus.z + dir.z * SPECTATOR_SPEED * dt));
    this.spectatorFocus.y = terrainHeight(this.spectatorFocus.x, this.spectatorFocus.z);
    this.camera.follow(this.bossIntro ? this.bossIntro.camera(this.spectatorFocus) : this.spectatorFocus);
  }

  // 3v3 arena: near a pen, at an end of the arena, a camera centred on the character would show as much sky as sand. The
  // point followed stays within SIDE_VIEW_REACH of the centre along the line of the pens (the same for both camps); the
  // character then stands off the middle of the screen, towards its end.
  private keepArenaInView(followed: Vector3, team: number) {
    const zone = startZoneOf(team, this.matchState.campSwap);
    const length = Math.hypot(zone.x, zone.z);
    if (!length) return;
    const axis = { x: zone.x / length, z: zone.z / length };
    const along = followed.x * axis.x + followed.z * axis.z;
    const excess = Math.abs(along) - SIDE_VIEW_REACH;
    if (excess <= 0) return;
    followed.x -= axis.x * Math.sign(along) * excess;
    followed.z -= axis.z * Math.sign(along) * excess;
  }

  // 3v3 format, first round: the camera shows the gates rising, from the sand, that of one's pen for the first half of
  // the opening, that of the other camp for the second half, then comes back above the character. True while the shot
  // holds the camera.
  private gateShot = 0;
  private gateShotTeam = 0;
  private updateGateShot(self: PlayerVisual, dt: number): boolean {
    if (!this.skirmish) return false;
    const shown = !!this.matchState.intro && this.matchState.phase === "preparation";
    // Straight into the shot (the loading screen was hiding the arena), then a glide back to the game view.
    this.gateShot = shown ? 1 : Math.max(0, this.gateShot - dt / GATE_SHOT_RETURN);
    const blend = this.gateShot * this.gateShot * (3 - 2 * this.gateShot);
    if (shown) {
      const elapsed = SKIRMISH.intro - (this.matchState.phaseTimeLeft - SKIRMISH.countdown);
      this.gateShotTeam = elapsed < SKIRMISH.intro / 2 ? self.state.team : 1 - self.state.team;
    }
    const zone = startZoneOf(this.gateShotTeam, this.matchState.campSwap);
    this.camera.shot(blend, Math.atan2(zone.x, zone.z), GATE_SHOT.beta, GATE_SHOT.radius);
    if (blend <= 0) return false;
    const followed = self.root.position.clone();
    followed.y = self.groundY;
    this.keepArenaInView(followed, self.state.team);
    // The gate stands at the edge of the pen, towards the centre of the arena.
    const length = Math.hypot(zone.x, zone.z) || 1;
    const reach = length - zone.radius;
    const gate = new Vector3((zone.x / length) * reach, GATE_SHOT.height, (zone.z / length) * reach);
    this.camera.follow(Vector3.Lerp(followed, gate, blend), 0, self.root.position);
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

  private createEnvironment() {
    this.shadows = this.kit.shadows;
    this.mapStage = this.kit.stage;
    if (this.training) {
      this.trainingWaypoints = new TrainingWaypoints(this.scene, (x, z) => this.mapStage?.surfaceAt(x, z) ?? terrainHeight(x, z));
      // Same circles as the room's (the tutorial map is the current one, see GameCanvas).
      this.waypointSpots = moveWaypoints(startZoneOf(0, false), startFacingOf(0, false));
      this.trainingFlag = new CampFlag(this.scene, 0, TRAINING_FLAG.x, terrainHeight(TRAINING_FLAG.x, TRAINING_FLAG.z), TRAINING_FLAG.z, Math.PI, (meshes) => this.shadows?.cast(meshes));
      return;
    }
    // 3v3 format: neither start rings (the pens are walled) nor zones to take.
    if (this.skirmish) return;
    this.startMarkers = new StartMarkers(this.scene);
    this.controlVisuals = new ControlVisuals(this.scene, normalizeControl(ARENA_MAP.control), this.spellEffects.particleFactory, (x, z) => terrainHeight(x, z), (meshes) => this.shadows?.cast(meshes));
  }

  // Décor de la carte : chargé avec le reste ; le voile du brouillard passe ensuite au-dessus de l'eau.
  private async loadMap() {
    const stage = this.mapStage;
    if (!stage) return;
    await this.kit.loadMap();
    if (this.disposed) return;
    this.gameAudio.groundAt = (x, z) => stage.groundKind(x, z);
    // La rivière (sa surface) se calcule aux images suivantes : le voile passera au-dessus de l'eau quand elle sera là,
    // sans retenir le chargement (onglet en arrière-plan : plus d'images).
    void (async () => {
      while (!stage.riverReady) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (this.disposed) return;
      }
      this.fog.setSurface((x, z) => stage.surfaceAt(x, z));
    })();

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
      visual.surfaceAt = (x, z) => this.mapStage?.surfaceAt(x, z) ?? terrainHeight(x, z);
      visual.water = {
        surface: (x, z) => this.mapStage?.waterAt(x, z) ?? -Infinity,
        emit: (name, x, y, z, count, scale) => this.mapStage?.emitWater(name, x, y, z, count, scale),
        prop: (asset) => this.mapStage?.spawnProp(asset) ?? null,
        propsLoaded: () => this.mapStage?.propsLoaded ?? false,
        open: (x, z, radius) => this.mapStage?.openWater(x, z, radius) ?? false,
      };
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
    if (!isProjectile(event.abilityId)) {
      target.flashHit(strong, !!event.killed);
      return;
    }
    setTimeout(() => {
      if (!this.disposed) target.flashHit(strong, !!event.killed);
    }, PROJECTILE_TRAVEL_TIME * 1000);
  }

  // Coup reçu : lueur rouge au bord de l'écran, du côté de l'attaquant pour un coup de mêlée qu'on voit venir, tout
  // autour sinon (sort, dégât sur la durée, attaquant caché) ; un sort à projectile s'allume à son arrivée.
  private showHitGlow(event: CombatEvent) {
    const self = this.self;
    if (!self || !event.amount) return;
    const source = event.melee ? this.players.get(event.sourceId) : undefined;
    const relative = source && source !== self ? hitDirection(source.root.position.subtract(self.root.position), this.camera.yaw) : null;
    const delay = isProjectile(event.abilityId) && event.sourceId !== event.targetId ? PROJECTILE_TRAVEL_TIME : 0;
    this.hitGlow.hit(relative, event.dot ? DOT_STRENGTH : hitStrength(event.amount, self.state.maxHp), delay * 1000);
  }

  private bindMessages() {
    const hud = useHudStore.getState();
    // Tutoriel : l'étape en cours (voir server/src/TrainingRoom.ts).
    if (this.training)
      this.room.onMessage(TRAINING_STEP_MESSAGE, ({ step }: { step: TrainingStepId }) => {
        hud.setTrainingStep(step);
        // Touch: a thumb already on the joystick through the intro moves the player, no ghost thumb then.
        if (step === "move") {
          hud.setTrainingMoved(!!this.sentInput.up);
          hud.setTrainingCircles(false);
        }
        // The circles come out with the room's first waypoint message (after the movement keys).
        this.trainingWaypoints?.show(null);
        // The tutorial is playing: the arena decor goes into the cache in the background (see arenaPrefetch.ts).
        prefetchArenaDecor();
      });
    // Move step: the circles come out (index 0), or one was reached (index: the next one, past the end once all are
    // done).
    if (this.training)
      this.room.onMessage(TRAINING_WAYPOINT_MESSAGE, ({ index }: { index: number }) => {
        if (index === 0) useHudStore.getState().setTrainingCircles(true);
        const reached = this.waypointSpots[index - 1];
        if (reached) this.trainingWaypoints?.burst(reached);
        // Chime: a circle reached, or the four keys pressed (on touch the circles come out at once: no chime).
        if (index > 0 || !IS_TOUCH) audio.play("abilityReady");
        this.trainingWaypoints?.show(this.waypointSpots[index] ?? null);
      });
    this.room.onMessage("combat", (event: CombatEvent) => {
      // On frappe le Kraken : son combat commence (sa musique).
      // (Pas les tics d'un effet sur la durée : posé de près, il continuerait de relancer la musique de loin.)
      if (event.targetId === BOSS_ID && event.sourceId === this.room.sessionId && !event.dot) this.engageBoss();
      if (this.skirmish && event.targetId === this.room.sessionId) this.noteWound(event);
      this.showCombatText(event);
      this.gameAudio.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId));
      // Auto-attaque : le personnage qui frappe joue son coup (a caster's bolt played its gesture when thrown).
      if (event.abilityId === AUTO_ATTACK_ID && SWING_EVENTS.has(event.kind)) {
        const striker = this.players.get(event.sourceId);
        if (striker && !shootsBolts(striker.state.classId)) striker.playAttack();
      }
      this.spellEffects.targets.onCombat(event);
      this.spellEffects.holy.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId));
      this.spellEffects.melee.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId));
      this.spellEffects.guard.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId), (id) => this.players.get(id));
      this.spellEffects.blood.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId));
      if (event.kind === "parried") this.spellEffects.fireball.onParried(event.abilityId, this.players.get(event.sourceId), this.players.get(event.targetId));
      this.spellEffects.dawn.onCombat(event, this.players.get(event.sourceId), this.players.get(event.targetId));
      this.playReaction(event);
      // La bulle de l'Arcaniste absorbe un coup : elle éclate. A Divine Shield only bursts once used up.
      if (event.kind === "absorbed" && event.detail !== "shield") {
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
      if (event.kind === "resurrect") {
        const target = this.players.get(event.targetId);
        if (target) this.spellEffects.revived(event.abilityId, target.root);
      }
    });
    this.room.onMessage("kill", (event: KillEvent) => {
      this.mapStage?.crowdCheer(campOfTeam(1 - event.victimTeam, this.matchState.campSwap));
      const myTeam = this.self?.state.team;
      if (myTeam === undefined) return;
      hud.addKill({
        victimName: event.victimName,
        victimAlly: event.victimTeam === myTeam,
        victimClass: event.victimClass,
        killerName: event.killerName,
        killerClass: event.killerClass ?? "",
        killerAlly: event.killerTeam === myTeam,
        abilityId: this.skirmish ? strikeOf(event.abilityId) : event.abilityId,
        ...(event.lastStanding && !this.skirmish && { lastStanding: { name: event.lastStanding, ally: event.victimTeam === myTeam } }),
      });
    });
    // Le Kraken (boss neutre) : son arrivée (combat en pause, voir bossIntro.ts), son retour au fond quand la zone le
    // rattrape, sa défaite (faveur du camp qui l'a achevé).
    this.room.onMessage("bossIntro", (event: BossIntroEvent) => {
      this.bossIntro = new BossIntro(event.x, event.z, {
        surface: (x, z) => this.mapStage?.waterAt(x, z) ?? -Infinity,
        emit: (name, x, y, z, count, scale) => this.mapStage?.emitWater(name, x, y, z, count, scale),
      });
      hud.setBossAnnounce(true);
      // Le son de l'encadré, jusqu'au bout (il déborde un peu sur le départ de la caméra).
      void audio.playToEnd(KRAKEN_SOUNDS.announce, KRAKEN_SOUND_VOLUMES.announce);
    });
    this.room.onMessage("bossRetreat", () => hud.setBossNotice({ text: t("boss.retreat"), tone: "boss" }));
    // Fracas des abysses : ronds au pied des cibles, puis colonnes d'eau (et les joueurs touchés partent en l'air).
    this.room.onMessage("krakenSpout", (event: SpoutEvent) => {
      if (event.phase === "warn") this.spouts.warn(event.spots, event.seconds ?? CONTROL_RULES.bossSlamWarning);
      else {
        this.spouts.erupt(event.spots);
        for (const id of event.hit ?? []) this.players.get(id)?.lift(CONTROL_RULES.bossSlamLift);
      }
    });
    this.room.onMessage("bossSlain", (event: BossSlainEvent) => {
      this.gameAudio.onBossSlain();
      const ally = event.team === this.self?.state.team;
      const values = { percent: CONTROL_RULES.bossBuffPercent, minutes: Math.round((CONTROL_RULES.bossBuffSeconds / 60) * 10) / 10 };
      hud.setBossNotice({ text: t(ally ? "boss.slain.ally" : "boss.slain.enemy", values), tone: ally ? "ally" : "enemy" });
    });
    // Ressource ramassée par son camp : elle file vers son compteur (voir resourceFlight.ts).
    this.room.onMessage("pickup", (event: { x: number; z: number; camp: number; by?: string }) => {
      if (event.by === this.room.sessionId) this.gameAudio.onPickup();
      const self = this.self;
      if (!self || event.camp !== campOfTeam(self.state.team, this.matchState.campSwap)) return;
      const screen = this.projector.project(event.x, terrainHeight(event.x, event.z) + 1, event.z);
      if (!screen.visible) return;
      const rect = this.canvas.getBoundingClientRect();
      flyToScore(rect.left + screen.x, rect.top + screen.y, event.camp);
    });
    // Zone prise ou ramenée à neutre : annonce sous le bandeau des zones.
    this.room.onMessage("zone", (event: { zone: number; owner: number; by: number }) => {
      const self = this.self;
      if (!self) return;
      const myCamp = campOfTeam(self.state.team, this.matchState.campSwap);
      hud.setZoneNotice({ zone: event.zone, taken: event.owner !== -1, ally: event.by === myCamp });
    });
    this.room.onMessage("summary", (summary: MatchSummary) => hud.setSummary({ ...summary, selfId: this.room.sessionId }));
    this.room.onMessage("xp", (event: XpEvent) => hud.gainXp(event));
    this.room.onMessage("interrupt", (event: InterruptEvent) => {
      const caster = this.players.get(event.casterId);
      if (caster) this.overlay.addText(caster.root, t("float.interrupted"), "info");
      caster?.interruptCast();
    });
    this.room.onMessage("ability", (event: AbilityUsedEvent) => {
      // Le Kraken attaque près de nous : son combat commence (sa musique).
      if (event.casterId === BOSS_ID) this.engageBoss(true);
      // A caster's basic attack: the bolt leaves its free hand (not an ability: no ability gesture, effect or mark).
      if (event.abilityId === AUTO_ATTACK_ID) {
        const shooter = this.players.get(event.casterId);
        const target = this.players.get(event.targetId);
        if (!shooter || !target) return;
        const hand = shooter.playShot(target);
        this.spellEffects.basicBolt(shooter.state.classId, hand, target.root, shooter.camp);
        this.gameAudio.onShot(shooter);
        return;
      }
      // A fire elemental's fireball: a bolt of fire from its face (no gesture: it has no body to play one).
      if (event.abilityId === "elementalBolt") {
        const shooter = this.players.get(event.casterId);
        const target = this.players.get(event.targetId);
        if (shooter && target) this.spellEffects.basicBolt("flamme", () => shooter.elementalMouth, target.root, shooter.camp);
        return;
      }
      this.players.get(event.casterId)?.playAbility(event.abilityId);
      // L'Arcaniste lance sa bulle : elle se montre un instant.
      if (event.abilityId === "bubble") this.spellEffects.statuses.bubbleWasApplied(event.casterId);
      const casterPlayer = this.players.get(event.casterId);
      const targetPlayer = this.players.get(event.targetId);
      const myTeam = this.self?.state.team;
      // Repère des sorts ennemis : leurs zones, et leurs sorts (pas les coups de mêlée) qui atteignent un allié.
      const enemyCaster = !!casterPlayer && myTeam !== undefined && casterPlayer.state.team !== myTeam;
      const ability = getAbility(event.abilityId);
      const mark = {
        // Seules les zones offensives : un Soin de groupe ou un Cri de ralliement ennemi ne menace personne.
        enemyZone: enemyCaster && !!ability && isOffensive(ability),
        enemyHit: enemyCaster && !!ability && isMagic(ability) && targetPlayer?.state.team === myTeam,
      };
      // Un projectile part du point de tir du lanceur (la pointe de la tentacule du Kraken) ; une zone autour de lui reste
      // centrée sur lui.
      const from = isProjectile(event.abilityId) ? casterPlayer?.launchAnchor : casterPlayer?.root;
      this.spellEffects.play(
        event.abilityId,
        from,
        targetPlayer?.root,
        undefined,
        mark,
        casterPlayer?.character ?? null,
        casterPlayer
          ? () => casterPlayer.isAlive && !(["mez", "stun", "rampart", "pacified"] as const).some((kind) => casterPlayer.hasEffect(kind))
          : undefined,
      );
      if (getAbility(event.abilityId)?.effects.some((e) => e.type === "blink")) this.players.get(event.casterId)?.expectBlink();
      this.spellEffects.targets.onAbility(event.casterId, event.abilityId, event.targetId, this.players);
      this.spellEffects.holy.onAbility(event.abilityId, casterPlayer, targetPlayer, this.players.values());
      this.spellEffects.fireball.onAbility(event.abilityId, casterPlayer, targetPlayer);
      this.spellEffects.melee.onAbility(event.abilityId, casterPlayer, targetPlayer);
      this.spellEffects.guard.onAbility(event.abilityId, casterPlayer);
      this.spellEffects.blood.onAbility(event.abilityId, casterPlayer);
      this.spellEffects.dawn.onAbility(event.abilityId, casterPlayer, targetPlayer);
      if (event.abilityId === "chargeImpact" && casterPlayer) this.sandDust.chargeEnd(casterPlayer, this.sandAt());
      this.gameAudio.onAbility(event.abilityId, this.players.get(event.casterId), this.players.get(event.targetId));
    });
    this.room.onMessage("cooldown", (event: CooldownEvent) => {
      hud.startCooldown(event.abilityId, event.duration, event.resync, event.shared);
      // A hastened cooldown (Second Wind) moves its "ready" sound instead of adding one.
      if (!event.shared) this.gameAudio.onCooldown(event.abilityId, event.duration, event.resync);
    });
    this.room.onMessage("error", (event: GameErrorMessage) => hud.flash(errorText(event.code, event.abilityId)));
    // Réponse d'un bot à un ordre : une bulle au-dessus de sa tête.
    this.room.onMessage("botReply", (message: BotReplyMessage) => {
      const bot = this.players.get(message.botId);
      if (bot) this.overlay.say(bot.sessionId, bot.root, t(`reply.${message.reply}` satisfies TextKey));
    });
    // Chargement trop long : un bot a pris notre place, le serveur nous déconnecte. Le jeu s'arrête derrière l'écran.
    this.room.onMessage("replacedByBot", () => {
      this.disposed = true;
      // The loading never ends: what waited for it (the menu music) goes on.
      this.releaseBackgroundDownloads();
      clearInterval(this.pingTimer);
      clearInterval(this.perfTimer);
      this.renderScale.dispose();
      hud.setPing(null);
      this.engine.stopRenderLoop();
      this.keyboard.dispose();
      this.joystick?.dispose();
      this.orderWheel.dispose();
      hud.setStatus("replaced");
    });
  }

  // Indicateur au-dessus de la tête. Le stun est montré en 3D (étoiles autour de la tête, voir StatusFx) ; le mez
  // garde ses « Zzz » ; une cible provoquée porte des points d'exclamation rouges pendant les premières secondes ;
  // Near sight : deux yeux fermés tant que dure l'effet ; Rempart : une tour au-dessus des joueurs protégés, bleue
  // dans son camp, rouge chez l'adversaire. Un mez ou une provocation dont les effets sont réglés (page de réglage)
  // a son propre affichage.
  private indicatorOf(player: PlayerVisual): StatusIndicator | null {
    if (!player.isAlive) return null;
    const own = (kind: string) => this.spellEffects.targets.hasTunedStatus(player.sessionId, kind);
    const enemy = !!this.self && player.state.team !== this.self.state.team;
    const taunted = player.effectRemaining("taunted") > TAUNT_DURATION - TAUNT_MARK_DURATION;
    if (player.hasEffect("mez")) return own("mez") ? null : "mez";
    if (taunted) return own("taunted") ? null : "taunt";
    if (player.hasEffect("nearSight")) return "nearSight";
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
      const heavy = event.crit || event.amount >= HEAVY_HIT;
      this.players.get(event.targetId)?.playReaction(heavy ? "heavy" : "light");
    } else if (event.kind === "cc" && event.detail === "stun") {
      this.players.get(event.targetId)?.playReaction("stun");
    } else if (event.kind === "blocked" && event.detail) {
      // detail : celui qui a bloqué (la cible elle-même, ou le Gardien qui la protège).
      this.players.get(event.detail)?.playReaction("block");
    }
  }

  private showCombatText(event: CombatEvent) {
    const target = this.players.get(event.targetId);
    if (!target) return;
    const anchor = target.root;
    // Le texte d'un sort à projectile attend que le projectile arrive.
    const delay = isProjectile(event.abilityId) && event.sourceId !== event.targetId ? PROJECTILE_TRAVEL_TIME : 0;
    // Dealt, healed or received by the local player: its number pops.
    const own = event.sourceId === this.room.sessionId || event.targetId === this.room.sessionId;
    switch (event.kind) {
      case "damage": {
        // Rouge quand ça touche son équipe, clair quand ça touche l'adversaire.
        const ally = target.state.team === this.self?.state.team;
        // The local player's own hits stand out: bigger, with a pop (see WorldOverlay).
        const mine = event.sourceId === this.room.sessionId;
        this.overlay.addText(anchor, `-${event.amount}`, ally ? "damageTaken" : mine ? "damageMine" : "damageDealt", event.crit, delay, own);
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

  // Ordres de la roue (molette) : pendant le combat, vivant (même sous contrôle). Un ordre impossible sur le moment
  // est grisé (aucun bot pour l'exécuter, pas de cible, déjà à pleine vie…).
  private orderWheelItems() {
    const self = this.self;
    const phase = this.matchState.phase;
    if (!self || !self.isAlive || phase !== "fighting" || this.loading.progress < 1 || this.skirmish) return null;
    // Tutoriel : la roue ne sert qu'aux étapes qui la font utiliser, et seul l'ordre demandé y est possible.
    const step = this.training ? useHudStore.getState().trainingStep : null;
    const trainingOrder = step ? TRAINING_ORDERS[step] : undefined;
    if (this.training && !trainingOrder) return null;
    const kinds = (p: PlayerVisual) => new Set([...p.state.effects].map((e) => e.kind));
    const state = self.state;
    const selfEffects = kinds(self);
    const target = this.targetId ? this.players.get(this.targetId) : undefined;
    const orderBot = (p: PlayerVisual) => ({
      classId: p.state.classId as ClassId,
      song: p.state.song,
      incapacitated: isIncapacitated(p.state.effects),
    });
    const targetBot = this.targetBot();
    const situation: OrderSituation = {
      issuer: {
        // En combat, chacun a sa classe (attribuée d'office au plus tard au chargement).
        classId: state.classId as ClassId,
        hurt: state.hp < state.maxHp,
        mezzed: selfEffects.has("mez"),
        cooling: this.cooling(),
        effects: selfEffects,
      },
      hasEnemyTarget: !!target && target.isAlive && target.state.team !== state.team,
      bots: [...this.players.values()].filter((p) => p.state.isBot && p.isAlive && p.state.team === state.team).map(orderBot),
      targetBot: targetBot && orderBot(targetBot),
      zones: this.matchState.zones?.length ? buildControlFrame(this.matchState, campOfTeam(state.team, this.matchState.campSwap)).zones.map((zone) => zone.owner) : undefined,
      boss: !!this.players.get(BOSS_ID)?.isAlive && !this.matchState.final,
    };
    // Bot de son équipe en cible : seulement les ordres que sa classe sait exécuter, pour lui seul (son nom au centre).
    const orders = targetBot ? ordersFor(targetBot.state.classId as ClassId) : ORDERS;
    return orders.map((id) => ({
      id,
      label: this.orderLabel(id),
      // « Prenez A » du tutoriel : à un bot allié en cible.
      enabled: orderAvailable(id, situation) && (!trainingOrder || (id === trainingOrder && (id !== "takeA" || !!targetBot))),
      ...(targetBot && { recipient: targetBot.state.name }),
    }));
  }

  // Bot de son équipe, vivant, en cible : seul destinataire des ordres (voir ordersFor).
  private targetBot(): PlayerVisual | undefined {
    const self = this.self;
    const target = this.targetId ? this.players.get(this.targetId) : undefined;
    if (!self || !target || target === self || !target.state.isBot || !target.isAlive || target.state.team !== self.state.team) return undefined;
    return target;
  }

  // One of its abilities is cooling down (shared cooldowns alone do not count: Second Wind does not hasten them).
  private cooling(): boolean {
    const { cooldownEnds, cooldownShared } = useHudStore.getState();
    const now = performance.now();
    return Object.entries(cooldownEnds).some(([id, end]) => end > now && !cooldownShared[id]);
  }

  private orderLabel(order: OrderId): string {
    return t(`order.${order}`);
  }

  // Envoie l'ordre aux bots et l'affiche dans une bulle au-dessus de son personnage. La roue a pu rester ouverte
  // pendant que la situation changeait (mort, fin du combat, bot tombé) : on revérifie.
  private giveOrder(order: OrderId) {
    if (!this.orderWheelItems()?.find((item) => item.id === order)?.enabled) return;
    const bot = this.targetBot();
    this.room.send("order", bot ? { order, botId: bot.sessionId } : { order });
    const self = this.self;
    if (self) this.overlay.say(self.sessionId, self.root, this.orderLabel(order));
  }

  // Combat en pause pour l'annonce de la finale (voir FINAL_PAUSE).
  private get paused(): boolean {
    return this.matchState.phase === "fighting" && (this.matchState.pauseLeft ?? 0) > 0;
  }

  // Annonce de la finale : la musique des rives s'arrête, le son de l'annonce (Lever du jour, Tombée de la nuit ou
  // Éclipse) est joué jusqu'au bout, puis la musique de la finale, la même pour les deux camps, tourne jusqu'à la fin de
  // la partie. Arrivé en pleine finale (reconnexion) : directement la musique. Une seconde annonce (Éclipse après un
  // Lever du jour) joue son son par-dessus la musique de la finale.
  private updateFinalAudio() {
    const match = this.matchState;
    if (match.phase !== "fighting") return;
    const key = match.final ? (match.respawning ?? 0) : -1;
    const first = this.finalAudioKey === undefined;
    if (key === this.finalAudioKey) return;
    this.finalAudioKey = key;
    if (key === -1) return;
    this.mapStage?.stopMusic();
    const startMusic = () => {
      // Combat contre le Kraken en cours : sa musique continue, celle de la finale viendra après lui.
      if (this.disposed || this.matchState.phase !== "fighting" || this.bossMusic) return;
      void audio.playMusic(MUSIC.final, "final");
    };
    const stinger = FINAL_STINGERS[finalPhase(key)];
    if (first) {
      this.finalMusicStarted = true;
      startMusic();
    } else if (this.finalMusicStarted) {
      void audio.playToEnd(stinger, FINAL_STINGER_VOLUMES[stinger]);
    } else {
      this.finalMusicStarted = true;
      this.finalStingerPending = true;
      void audio.playToEnd(stinger, FINAL_STINGER_VOLUMES[stinger]).then(() => {
        this.finalStingerPending = false;
        startMusic();
      });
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
        // Escape gives up aiming first.
        if (this.aiming) this.cancelAim();
        else this.setTarget(null);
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
        this.room.send("toggleAttack");
        this.restoreMove();
        break;
      }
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

  // Contour léger sur le personnage que la souris vise (celui qu'un clic ciblerait), et curseur en main. Pas pendant
  // la roue des ordres.
  private updateHover() {
    const active = this.pointerInside && !useHudStore.getState().orderWheel;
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
  // puis ceux cachés par un obstacle. In the 3v3, nearest first: a press after a pause targets the nearest (the next if
  // it is already the target), quick presses go on down the list (tabTarget).
  private lastTabAt = -Infinity;
  private cycleTarget() {
    const now = performance.now();
    const chaining = !this.skirmish || now - this.lastTabAt < TAB_CHAIN_MS;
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
    if (aim === null && getAbility(abilityId)?.aimed && !this.aiming?.touch) {
      if (this.aiming?.abilityId === abilityId) this.confirmAim();
      else this.startAim(abilityId, false);
      return;
    }
    // Another ability while aiming: the aim is given up.
    if (aim === null && this.aiming && !this.aiming.touch) this.cancelAim();
    // Tutoriel : une compétence pas encore présentée (sa case est vide) ne part pas, ni aucune pendant le titre d'arrivée.
    const step = this.training ? useHudStore.getState().trainingStep : null;
    if (this.training && (!step || trainingAbilities(step)?.has(abilityId) === false)) return;
    PlayerVisual.nextFrame();
    this.autoTarget(abilityId);
    const ability = getAbility(abilityId);
    // Le personnage fera face à cette cible pendant toute l'incantation, même après un Tab (le serveur
    // vérifie à la fin qu'il fait face à la cible du début). Pas pour un sort sur un allié.
    if (ability && ability.castTime > 0) this.castTargetId = ability.target === "enemy" ? this.targetId : null;
    this.room.send("cast", aim === null ? { abilityId } : { abilityId, aim: aim.angle, at: aim.at });
    this.restoreMove();
  }

  // --- Aiming (the Ice Wall, decided on 2026-12-20) ---
  // The wall always stands across the aim; the player chooses how far, up to its reach (2026-12-28). On desktop, the
  // key (or the bar) shows its footprint under the mouse and the line curving to it; a left click (or the key again)
  // casts it there, Escape gives up. On a touch screen, the thumb held on the button drags it, further for a longer
  // drag, lifting it casts; a tap without dragging casts it straight ahead, a few meters away.
  // at: where its middle would be. dragged: the thumb has left the dead zone at least once (then lifting it casts at
  // the last direction, even back over the button). stage: the phase and round it began in (a new one gives it up).
  private aiming: { abilityId: string; angle: number; at: Position; touch: { dx: number; dy: number; dragged: boolean } | null; stage: string } | null = null;
  private readonly aimTrace = { from: new Vector3(), at: new Vector3(), angle: 0, length: 10, thickness: 0.8 };
  private readonly aimRay = new Ray(Vector3.Zero(), Vector3.Forward(), 1);
  private readonly identity = Matrix.Identity();

  private aimStage(): string {
    return `${this.matchState.phase}|${this.matchState.round ?? 0}|${this.self?.state.classId ?? ""}`;
  }

  private startAim(abilityId: string, touch: boolean) {
    const self = this.self;
    const ability = getAbility(abilityId);
    if (!self?.isAlive || !ability) return;
    // Not ready (its cooldown, a stun…): said here, never sent. The server may already have it ready, and would raise the
    // wall straight ahead before the player has aimed it.
    const refusal = this.aimRefusal(ability);
    if (refusal) return useHudStore.getState().flash(errorText(refusal));
    this.aiming = { abilityId, angle: self.root.rotation.y, at: { x: self.root.position.x, z: self.root.position.z }, touch: touch ? { dx: 0, dy: 0, dragged: false } : null, stage: this.aimStage() };
    this.updateAim();
  }

  // Why an ability cannot be aimed yet (null: it can). It can a little early, and during a cast: the time to place it,
  // it will be ready; confirmed too soon, the server refuses it and nothing is spent.
  private aimRefusal(ability: AbilityDef): GameErrorCode | null {
    const self = this.self;
    if (!self || self.hasEffect("mez") || self.hasEffect("stun") || self.hasEffect("rampart")) return "incapacitated";
    if (isMagic(ability) && self.hasEffect("silenced")) return "silenced";
    const { cooldownEnds, cooldownShared } = useHudStore.getState();
    const left = cooldownShared[ability.id] ? 0 : (cooldownEnds[ability.id] ?? 0) - performance.now();
    return left > AIM_EARLY_MS ? "cooldown" : null;
  }

  private confirmAim() {
    // (The mouse or the thumb may have moved since the last frame.)
    this.updateAim();
    const aiming = this.aiming;
    if (!aiming) return;
    this.cancelAim();
    // A tap without dragging: no point, the server takes the usual distance from where the character is then.
    const tapped = aiming.touch && !aiming.touch.dragged;
    this.castAbility(aiming.abilityId, { angle: aiming.angle, at: tapped ? null : aiming.at });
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
    // Dead, or the round (or the phase) has moved on since: given up.
    if (!self?.isAlive || aiming.stage !== this.aimStage()) return this.cancelAim();
    const wall = iceWallOf(getAbility(aiming.abilityId));
    if (!wall) return this.cancelAim();
    const from = self.root.position;
    let distance = wall.reach.usual;
    if (!aiming.touch) {
      const point = this.groundUnder(this.scene.pointerX, this.scene.pointerY, from.y);
      // (Above the horizon: as far as it goes.)
      distance = point ? Math.hypot(point.x - from.x, point.z - from.z) : wall.reach.max;
      if (point && distance > 0.3) aiming.angle = Math.atan2(point.x - from.x, point.z - from.z);
    } else if (aiming.touch.dragged) {
      const { dx, dy } = aiming.touch;
      const drag = Math.hypot(dx, dy);
      distance = wall.reach.min + (wall.reach.max - wall.reach.min) * Math.max(0, (drag - AIM_DEAD_ZONE) / (AIM_FULL_DRAG - AIM_DEAD_ZONE));
      if (drag >= AIM_DEAD_ZONE) {
        const center = this.projector.project(from.x, from.y, from.z);
        const point = this.groundUnder(center.x + (dx / drag) * 120, center.y + (dy / drag) * 120, from.y);
        if (point) aiming.angle = Math.atan2(point.x - from.x, point.z - from.z);
      }
    } else {
      aiming.angle = self.root.rotation.y;
    }
    const kept = Math.min(wall.reach.max, Math.max(wall.reach.min, distance));
    aiming.at = { x: from.x + Math.sin(aiming.angle) * kept, z: from.z + Math.cos(aiming.angle) * kept };
    const trace = this.aimTrace;
    trace.from.copyFrom(from);
    trace.at.set(aiming.at.x, this.mapStage?.surfaceAt(aiming.at.x, aiming.at.z) ?? terrainHeight(aiming.at.x, aiming.at.z), aiming.at.z);
    trace.angle = aiming.angle;
    trace.length = wall.length;
    trace.thickness = wall.thickness;
    this.iceWalls.showAim(trace);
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

  // Ennemis vivants que l'équipe voit (le serveur n'envoie pas les autres), à moins de TAB_TARGET_RANGE. range et
  // minRange : portées de la compétence à lancer (range 0 : sans objet).
  private enemyCandidates(range = 0, minRange = 0): EnemyCandidate[] {
    const self = this.self;
    if (!self) return [];
    const candidates: EnemyCandidate[] = [];
    for (const p of this.players.values()) {
      if (p.state.team === self.state.team || !p.isAlive) continue;
      const d = distance(self.state, p.state);
      if (d > TAB_TARGET_RANGE) continue;
      candidates.push({
        id: p.sessionId,
        distance: d,
        lineOfSight: hasLineOfSight(self.state, p.state),
        inRange: (range <= 0 || d <= range) && d >= minRange,
        inFront: isFacing(self.state, p.state),
        controlled: p.hasEffect("mez") || p.hasEffect("root"),
      });
    }
    return candidates;
  }

  // Meilleur ennemi selon ranking, ou null.
  private bestEnemy(ranking: EnemyRanking, range = 0, minRange = 0): string | null {
    return rankEnemies(this.enemyCandidates(range, minRange), ranking)[0] ?? null;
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
    const best = this.bestEnemy({ preferFree: true, preferInRange: true, preferFront: true }, range, ability.minRange ?? 0);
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
    if (self.hasEffect("mez") || self.hasEffect("stun") || self.hasEffect("rampart")) return false;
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
    for (const player of this.players.values()) if (!player.state.owner) yield player;
  }

  // The ice walls standing, as lines on the ground (what the predicted movement is held behind). Rebuilt only when the
  // walls change.
  private wallLines(): readonly WallLine[] {
    const walls = this.matchState.iceWalls;
    // Same ids as last time (compared without allocating): the lines are kept.
    let same = (walls?.size ?? 0) === this.wallIds.length;
    if (same && walls) {
      let i = 0;
      for (const id of walls.keys()) if (id !== this.wallIds[i++]) same = false;
    }
    if (!same) {
      this.wallIds = walls ? [...walls.keys()] : [];
      this.wallCache = walls ? [...walls.values()].map(({ x1, z1, x2, z2, half }) => ({ x1, z1, x2, z2, half })) : [];
    }
    return this.wallCache;
  }
  private wallIds: string[] = [];
  private wallCache: WallLine[] = [];

  // État de la partie synchronisé par le serveur, typé (voir MatchStateView).
  private get matchState(): MatchStateView {
    return this.room.state as MatchStateView;
  }

  // Moment de lancer le préchargement de l'arène (voir ARENA_AFTER_CHOICE_MS).
  private arenaTurn(): Promise<void> {
    return new Promise((resolve) => {
      const check = () => {
        const state = this.matchState;
        const chosenAt = this.classChosenAt;
        const now = performance.now();
        const go =
          this.disposed ||
          (!!state.phase && state.phase !== "classSelect") ||
          // (3v3: only then. Parsing the arena froze the lobby for 2 s on a fast computer, 8 s on a slow one, right after
          // a pick; its files are downloaded meanwhile, see arenaPrefetch.)
          (!this.skirmish && (
          (state.phaseTimeLeft ?? Infinity) <= ARENA_LATEST_SECONDS ||
          (chosenAt !== null && now - chosenAt >= ARENA_AFTER_CHOICE_MS)));
        if (!go) return;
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
    // Annonce de la finale : le combat est en pause sur le serveur ; les animations s'arrêtent et l'image se décolore
    // (styles.css, .final-pause).
    const paused = this.paused;
    this.scene.animationTimeScale = paused ? 0 : 1;
    // L'arrivée du Kraken est aussi une pause, mais en couleurs : c'est un spectacle.
    document.documentElement.classList.toggle("final-pause", paused && !this.bossIntro);
    this.predictSelf(dt);
    const currentTarget = this.targetId ? this.players.get(this.targetId) : undefined;
    const targetBlocked = this.targetBlocked(this.self, currentTarget);
    const campSwap = this.matchState.campSwap;
    for (const player of this.players.values()) {
      player.update(dt, smoothing, campSwap, this.self?.state.team ?? null);
      const enemy = !!this.self && player.state.team !== this.self.state.team;
      const classId = player.state.classId;
      // Un allié se reconnaît à son pseudo, un ennemi à sa classe (au tutoriel, Brakk à son nom, celui des textes).
      const name = enemy && !this.training ? (classId ? className(classId) : "") : player.state.name;
      // Avec ?bots (serveur de développement) : l'objectif de chaque bot et l'action qu'il vient de choisir.
      const label = SHOW_BOT_INTENTS && player.state.intent ? `${name} ‹ ${player.state.intent} ›` : name;
      const side = enemy ? "enemy" : player === this.self ? "self" : "ally";
      // Le Kraken encore sous l'eau pendant son arrivée : pas de nom au-dessus de l'étang vide.
      if (player.sessionId === BOSS_ID && this.bossIntro && this.bossIntro.emergence < 0.6) continue;
      // A summoned elemental, of either side: no nameplate (three of them would hide the fight), unless it is our target.
      const quiet = !!player.state.owner && player.sessionId !== this.targetId;
      this.overlay.setBadge(player.sessionId, player.root, quiet ? "" : classId, label, side, player.isAlive, player.sessionId === this.targetId ? this.targetMark(player, targetBlocked) : null);
      // Incantation d'un ennemi, sous son nom (la sienne et celle d'un allié se lisent dans les cadres).
      const casting = enemy && player.isAlive ? player.state.castAbility : "";
      this.overlay.setCast(player.sessionId, player.root, casting, player.state.castElapsed, player.state.castDuration, player.state.castSeq);
    }
    this.updateTargetBar(currentTarget);
    this.retargetAfterDeath();
    t = perf.time("persos", t);
    this.orderWheel.update();
    this.updateHover();
    this.updateAim();
    t = perf.time("étiquettes", t);
    this.spellEffects.update(dt);
    this.iceWalls.sync(this.matchState.iceWalls, (x, z) => this.mapStage?.surfaceAt(x, z) ?? terrainHeight(x, z));
    this.iceWalls.update(dt);
    this.spellEffects.holy.update(dt, this.players.values(), (id) => this.players.get(id));
    this.spellEffects.fireball.update(dt, this.players.values());
    this.spellEffects.melee.update(dt, this.players.values());
    this.spellEffects.guard.update(dt, this.players.values());
    this.spellEffects.blood.update(dt, this.players.values());
    this.spellEffects.dawn.update(dt, this.players.values());
    // Les effets d'état réglés d'abord : ils décident si les particules d'état du code sont jouées.
    this.spellEffects.targets.update(dt, this.players, this.self?.state.team ?? null);
    this.spellEffects.statuses.update(dt, this.players.values(), this.self?.state.team ?? null);
    // Marques, objets et affichages 2D après les effets qui les déplacent (sinon ils suivent avec une image de retard).
    this.spellEffects.updateScenery(dt);
    // Indicateurs au-dessus des têtes, après les effets réglés (un état réglé a son propre affichage).
    for (const player of this.players.values()) this.overlay.setIndicator(player.sessionId, player.root, this.indicatorOf(player));
    this.updateSpellLight();
    // (Not the flying elementals: they stir no sand.)
    this.sandDust.update(dt, this.walkers(), this.sandAt(), this.spellLighting.active);
    t = perf.time("effets", t);
    this.shadows?.update(this.camera.camera.target);
    t = perf.time("ombres", t);
    if (this.mapStage) {
      // Lumière des rives et particules d'ambiance autour du point regardé ; lampes proches sur son personnage.
      const target = this.camera.camera.target;
      this.mapStage.focus = { x: target.x, z: target.z };
      // Son personnage vivant (mort : ni lampes ni ronds dans l'eau sur son corps).
      this.mapStage.litCharacter = this.self?.isAlive ? { position: this.self.root.position, meshes: this.self.meshes } : null;
      // Les autres personnages vivants et visibles, à portée de la caméra : leur sillage dans l'eau.
      const waders: { id: string; position: Vector3 }[] = [];
      for (const player of this.players.values()) {
        if (player === this.self || !player.isAlive || !player.root.isEnabled()) continue;
        if (Math.hypot(player.root.position.x - target.x, player.root.position.z - target.z) > WADE_RANGE) continue;
        waders.push({ id: player.sessionId, position: player.root.position });
      }
      this.mapStage.waders = waders;
      // Détaillé par viewTick lui-même (rives·…, voir MapStage.profile).
      t = perf.time("carte·autres", t);
      this.mapStage.profile ??= (name, since) => perf.time(name, since);
      this.mapStage.viewTick(dt);
      t = performance.now();
      // Un bâtiment entre la caméra et son personnage s'estompe.
      const chest = this.self?.isAlive ? this.self.root.position.add(OCCLUDER_FOCUS_HEIGHT) : null;
      this.mapStage.updateOccluders(this.camera.camera.globalPosition, chest, dt);
    }
    t = perf.time("bâtiments", t);
    // Zone de son camp en bleu, l'autre en rouge ; plus rien une fois le combat commencé.
    const phase = this.matchState.phase;
    // Sons de la carte (ambiance des rives, musique de la rive, pas dans l'eau) dès la préparation.
    if (this.mapStage && !this.mapAudioStarted && (phase === "preparation" || phase === "fighting")) {
      this.mapStage.listenerCamera = this.camera.camera;
      // Carte pas encore chargée (joueur lent) : on réessaie à l'image suivante.
      this.mapAudioStarted = this.mapStage.startAudio();
    }
    this.mapStage?.setMusicCombat(phase === "fighting");
    this.updateFinalAudio();
    const myCamp = this.self ? campOfTeam(this.self.state.team, this.matchState.campSwap) : -1;
    this.controlVisuals?.update(dt, this.matchState.zones, this.matchState.pickups, myCamp);
    this.trainingFlag?.update(dt);
    this.trainingWaypoints?.update(dt);
    // Tutoriel : une seule stèle, sans le décor par zone d'une partie (la nuit vient de updateTrainingScene).
    if (this.training) this.updateTrainingScene();
    else if (this.skirmish) this.updateSkirmishScene();
    else this.updateZoneScenery();
    if (!this.training) this.controlVisuals?.updateArena(phase === "fighting", this.matchState.shrinkRadius ?? 0, myCamp);
    this.startMarkers?.update(this.self ? campOfTeam(this.self.state.team, this.matchState.campSwap) : -1, phase !== "fighting" && phase !== "ended");
    const match = this.matchState;
    // Arrivée après le choix de classe (pas d'écran de choix) : le préchargement n'a rien à attendre.
    if (match.phase && match.phase !== "classSelect") lobbyReady();
    this.gameAudio.update(dt, this.players.values(), this.self, match.phase, match.phaseTimeLeft, match.winner);
    this.arenaAudio?.update(dt, match.phase, match.roundWinner ?? ROUND_RUNNING, this.self?.state.team ?? 0);
    this.perfBench?.update(dt, match.phase === "fighting" && !this.paused);
    this.updateBossIntro(dt);
    this.updateBossMusic(dt);
    this.spouts.update(this.paused ? 0 : dt);

    t = perf.time("zones", t);
    const self = this.self;
    this.updateCamera(dt);
    t = perf.time("caméra", t);
    // Names, bars and floating texts, once the camera is where this image will be drawn from: placed before, they
    // trailed one image behind the characters (a name shook above a running character whenever its pace changed).
    this.overlay.update(dt);
    t = perf.time("étiquettes", t);
    this.fog.profile ??= (name, since) => perf.time(name, since);
    this.updateFog(dt, self, match.phase);
    t = perf.time("brouillard", t);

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
    return phase === "classSelect" || phase === "loading" || (phase === "preparation" && this.loading.progress < 1);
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

  // The local player's auto attack is on against this enemy (alive, both of them).
  private autoAttacking(self: PlayerVisual, target: PlayerVisual): boolean {
    return self.isAlive && self.state.attacking && target.isAlive && target !== self && target.state.team !== self.state.team;
  }

  // Health bar above the current target (Warcraft 3 style), not above oneself.
  private updateTargetBar(target: PlayerVisual | undefined) {
    const self = this.self;
    const shown = !!target && target !== self && target.isAlive && target.root.isEnabled();
    const enemy = !!self && !!target && target.state.team !== self.state.team;
    this.overlay.setTargetBar(shown ? target!.sessionId : null, target?.state.hp ?? 0, target?.state.maxHp ?? 0, enemy ? "enemy" : "ally");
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
      !hasLineOfSight(self.state, target.state)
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
      !this.isSpectating &&
      !this.paused &&
      // Tutoriel, titre d'arrivée : la salle ne fait pas bouger le personnage avant la première étape.
      !(this.training && !useHudStore.getState().trainingStep) &&
      this.loading.progress >= 1;
    const target = this.targetId && this.targetId !== this.room.sessionId ? this.players.get(this.targetId) : undefined;
    const zone = startZoneOf(self.state.team, this.matchState.campSwap);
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
        confine: phase === "preparation" && zone ? (pos) => confineToZone(pos, zone) : this.penGuard(phase),
        serverTime: this.matchState.time,
        walls: this.wallLines(),
      },
      active,
      { x: root.position.x, z: root.position.z, facing: root.rotation.y },
    );
    // Reprise (fin de charge…) : les touches tenues sont renvoyées pour être prédites.
    if (this.predictor.takeRestart()) this.sendMove();
  }

  // 3v3 format, gates down during the fight: nobody walks into a pen (same rule as the server, see SkirmishRoom).
  private penGuard(phase: MatchPhase): ((pos: Position) => Position) | null {
    if (!this.skirmish || phase !== "fighting" || this.matchState.gatesOpen) return null;
    const zones = [startZoneOf(0, this.matchState.campSwap), startZoneOf(1, this.matchState.campSwap)];
    return (pos) => zones.reduce((held, zone) => keepOutOfPen(held, zone), pos);
  }

  // Le brouillard s'affiche quand le serveur l'applique : en préparation et en combat, sauf en spectateur.
  private updateFog(dt: number, self: PlayerVisual | undefined, phase: MatchPhase) {
    // Mort en attendant son retour (contrôle de zones) : on garde la vue de son équipe.
    const active = !this.training && !this.skirmish && !!self && (phase === "preparation" || phase === "fighting") && (!this.isSpectating || this.awaitingRespawn);
    this.fog.setEnabled(active);
    if (!active) return;
    const watchers: FogWatcher[] = [];
    for (const player of this.players.values()) {
      if (player.isAlive && player.state.team === self.state.team) {
        watchers.push({ id: player.sessionId, x: player.state.x, z: player.state.z });
      }
    }
    this.fog.update(dt, watchers);
  }

  // 3v3 format: what one's character goes through in the round, told once it has fallen.
  private noteWound(event: CombatEvent) {
    if ((event.kind !== "damage" && event.kind !== "heal") || !event.amount) return;
    const hud = useHudStore.getState();
    const round = this.matchState.round ?? 0;
    const wounds = hud.wounds?.round === round ? hud.wounds : noWounds(round);
    if (event.kind === "heal") return hud.setWounds({ ...wounds, healed: wounds.healed + Math.round(event.amount) });
    const source = event.abilityId === ZONE_DAMAGE_ID ? undefined : this.players.get(event.sourceId)?.state;
    // The blows of the elementals are their Arcanist's.
    const striker = source?.owner ? this.players.get(source.owner)?.state : source;
    hud.setWounds(
      addBlow(wounds, {
        name: striker?.name ?? "",
        classId: striker?.classId ?? "",
        ally: !!striker && striker.team === this.self?.state.team,
        abilityId: strikeOf(event.abilityId),
        amount: Math.round(event.amount),
        dot: !!event.dot,
      }),
    );
  }

  private refreshHud(self: PlayerVisual | undefined, target: PlayerVisual | undefined) {
    const now = performance.now();
    if (now - this.lastHudRefresh < HUD_REFRESH_MS) return;
    this.lastHudRefresh = now;
    this.refreshMinimap(self);
    const nameOf = (id: string) => this.players.get(id)?.state.name ?? "";

    const selfFrame = self ? buildSelfFrame(self, target, nameOf) : null;
    const targetFrame = self && target ? buildTargetFrame(self, target, nameOf) : null;
    // Soi en premier (F1), puis les coéquipiers dans l'ordre de leurs touches (F2 à F8).
    const group = self ? buildGroup(self, this.groupMembers(), target, nameOf) : [];
    const foes = self && this.skirmish ? buildFoes(self, this.players.values(), target, nameOf) : [];
    const matchFrame = buildMatchFrame(this.matchState, self?.state.team ?? 0, self?.state.respawnIn ?? 0, (id) => this.players.get(id)?.state);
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

  // Minicarte : positions arrondies au demi-mètre, l'orientation au degré près ; le store n'est prévenu que si elles
  // ont changé.
  private refreshMinimap(self: PlayerVisual | undefined) {
    const round = (v: number) => Math.round(v * 2) / 2;
    const team = self?.state.team;
    // (Not the summoned units: three elementals would clutter it.)
    const others = [...this.players.values()].filter((p) => p !== self && p.isAlive && p.root.isEnabled() && !p.state.owner);
    const frame = {
      self: self?.isAlive ? { x: round(self.root.position.x), z: round(self.root.position.z), facing: Math.round(self.root.rotation.y * 57.3) / 57.3 } : null,
      allies: others.filter((p) => p.state.team === team).map((p) => ({ x: round(p.root.position.x), z: round(p.root.position.z) })),
      enemies: others.filter((p) => p.state.team !== team).map((p) => ({ x: round(p.root.position.x), z: round(p.root.position.z) })),
    };
    const key = JSON.stringify(frame);
    if (key === this.minimapKey) return;
    this.minimapKey = key;
    useHudStore.getState().setMinimap(frame);
  }
}
