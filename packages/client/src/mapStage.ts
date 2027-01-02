import type { Camera } from "@babylonjs/core/Cameras/camera";
import { IS_TOUCH } from "./touch";
import { HideablePieces, mergeStaticDecor, type HideablePiece, type MergeItem } from "./decorMerge";
import { mapDecorLibraries, mapDecorPath } from "./mapAssets";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Ray } from "@babylonjs/core/Culling/ray";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { Engine } from "@babylonjs/core/Engines/engine";
import { GizmoManager } from "@babylonjs/core/Gizmos/gizmoManager";
import { PointerEventTypes, type PointerInfo } from "@babylonjs/core/Events/pointerEvents";
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Material } from "@babylonjs/core/Materials/material";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Axis } from "@babylonjs/core/Maths/math.axis";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { Geometry } from "@babylonjs/core/Meshes/geometry";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { UtilityLayerRenderer } from "@babylonjs/core/Rendering/utilityLayerRenderer";
import { Scene } from "@babylonjs/core/scene";
import { GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF/glTFFileLoader";
import { registerBuiltInLoaders } from "@babylonjs/loaders/dynamic";
import { ARENA, CLASSES, terrainHeight, SOUND_MIX_KEYS, WALK_NONE, WALK_RESOLUTION, encodeBase64, type MapPlay, type MapSoundMix, type MapEmitterKind, decodeGrids, encodeHeights, type MapStart, mapHeight, type GameMap, type MapCollision, type MapGrids, type MapObject } from "@arena/shared";
import catalogJson from "./mapCatalog.json";
import { assetUrl } from "./assets";
import { createLights, createSky } from "./game/environment";
import { GROUND_LAMPS, GroundPaintMaterial, type GroundLamp } from "./game/groundPaintMaterial";
import { GroundPaintGrid } from "./groundPaint";
import { HeightGrid, unionRect, type HeightPatch, type HeightRect, type SculptBrush } from "./terrainSculpt";
import { centerOf, MapDocument, round, type Change, type MapDraft } from "./mapEditing";
import { CharacterAssets } from "./game/characterAssets";
import { HOUR_SUNSET, LEVEL_HOURS, applySkyArenaLight, darkness, hourGrade, type SkyHours } from "./game/skyHour";
import { type ArenaAwnings, createArenaAwnings, isPaintedAwning } from "./game/arenaAwnings";
import { type ArenaCarvings, createArenaCarvings, isCarved, isCarving, keptByCarving } from "./game/arenaCarvings";
import { type ArenaStone, createArenaStone, stoneTurn } from "./game/arenaStone";
import { type ArenaDrapes, createArenaDrapes, PAINTED_DRAPES } from "./game/arenaDrapes";
import { enableHalfLight, type HalfGrade } from "./game/halfLight";
import { spellsFirst, type SpellLight } from "./game/spellLights";
import { Ambience, type AmbienceSource } from "./ambience";
import { createArenaDressing, type ArenaDressing } from "./game/arenaDressing";
import { AmbienceAudio } from "./ambienceAudio";
import { Spectators } from "./spectators";
import { lightArena, type HaloSpot } from "./game/arenaGlow";
import { TrapSand } from "./trapSand";
import { audio } from "./audio/AudioManager";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { Light } from "@babylonjs/core/Lights/light";
import { Shadows } from "./game/shadows";
import { MapPlayer } from "./mapPlay";
import { decorBoxes, walkObstacles, WALK_RADIUS, type CollisionPart, type WalkObstacle } from "./mapWalk";

// Onglet « Carte » de animation-lab.html : l'arène (packages/shared/src/maps/arene3v3.json) en 3D, avec une
// caméra libre, un compteur de charge, et l'édition des décors :
// sélection (Maj + clic pour en ajouter), poignées de déplacement et de rotation, pose depuis le catalogue, copier-coller,
// duplication, suppression, groupes, annuler et rétablir, collisions affichées, enregistrement ; et le relief du sol.

export interface CatalogItem {
  id: string;
  pack: string;
  name: string;
  category: string;
  min: number[];
  max: number[];
  collision: string;
  // Blocking parts, for a piece whose own box would block too much (see mapWalk.ts).
  parts?: CollisionPart[];
}
interface DecorCatalog {
  libraries: { pack: string; file: string }[];
  items: CatalogItem[];
}
export const CATALOG = catalogJson as DecorCatalog;
// Mode jeu : une surface de décor praticable est un mur si sa normale monte de moins que ça (pente de plus de 60°).
const WALL_NORMAL_Y = 0.5;
// Lampes qui éclairent le personnage du mode jeu (les plus proches de lui).
const CHARACTER_LAMPS = 4;
export const EMITTER_LABELS: Record<MapEmitterKind, string> = { smoke: "fumée", embers: "braises", ashes: "cendres ardentes", leaves: "feuilles mortes", spray: "bruine" };
// Force des lampes sur le personnage (au plus fort, la nuit), contre la lune et le ciel.
const LAMP_ON_CHARACTER = 2.4;
// Deux clics plus rapprochés (ms) : un double-clic.
const DOUBLE_CLICK_MS = 400;
const TOUCH_EVENTS = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const;

// Partie d'un décor placée par rapport à lui (lumière, émetteur de particules).
type HandlePart = "light" | "emitter";

// Glow of a decor that burns: its width, in widths of its flame.
const FLAME_GLOW = 3.4;

// Phase of the flicker of a decor that burns, from its place: neighbors do not waver together.
function flamePhase(object: MapObject): number {
  return ((object.x * 12.9898 + object.z * 78.233) % 1) * 40;
}

// Wavering of a fire, between 0 and 1: slow swells with quicker shivers.
function flameFlicker(time: number, phase: number): number {
  const t = time + phase;
  return 0.5 + 0.28 * Math.sin(t * 5.3) + 0.14 * Math.sin(t * 11.7 + 1.3) + 0.08 * Math.sin(t * 23.1 + 0.4);
}

// Colors of the particles of an emitter that has its own: that color and a paler one.
function emitterColors(color: string | undefined): Color3[] | undefined {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return undefined;
  const base = Color3.FromHexString(color);
  return [base, Color3.Lerp(base, Color3.White(), 0.45)];
}

// Position de la lumière d'un décor allumé : décalage (x, hauteur, z) dans les axes du décor (il tourne avec lui).
function lampPosition(object: MapObject): { x: number; y: number; z: number } {
  return partPosition(object, "light");
}

// Position de la lumière ou de l'émetteur d'un décor. Hauteur absente : près du sommet pour une lumière, au sommet pour
// un émetteur (aux trois quarts pour des feuilles qui tombent du feuillage).
function partPosition(object: MapObject, part: HandlePart): { x: number; y: number; z: number } {
  const spot = part === "light" ? object.light! : object.emitter!;
  const item = CATALOG_ITEMS.get(object.asset);
  const top = item ? item.max[1] * object.scale : 1.5;
  const height = spot.height ?? (part === "light" ? top * 0.88 : object.emitter!.kind === "leaves" ? top * 0.75 : top);
  const dx = spot.x ?? 0;
  const dz = spot.z ?? 0;
  const c = Math.cos(object.ry);
  const s = Math.sin(object.ry);
  // Rotation de Babylon autour de y : x local vers (cos, -sin), z local vers (sin, cos).
  return { x: object.x + dx * c + dz * s, y: object.y + height, z: object.z - dx * s + dz * c };
}

// En jeu, un décor qui coupe la vue et dépasse cette hauteur (m) s'estompe quand il cache le personnage, jusqu'à cette
// opacité, à cette vitesse.
const FADE_MIN_HEIGHT = 2.5;
const FADED = 0.2;
const FADE_SPEED = 8;

// Images à attendre avant de préparer de nouveau le matériau d'une pièce qui vient d'être assombrie (voir tick).
const SHADE_REFRESH_FRAMES = 5;
// Couleurs des zones de préparation dans l'éditeur (première, deuxième).
export const START_COLORS = [Color3.FromHexString("#3b7bff"), Color3.FromHexString("#ff4a3b")];
// Zone de préparation par défaut : rayon des zones du jeu aujourd'hui (START_ZONES).
export const START_RADIUS = 8;
// Personnages du mode jeu, dans l'ordre de l'écran de choix.
export const CLASS_LIST = Object.values(CLASSES);
export const CATALOG_ITEMS = new Map(CATALOG.items.map((item) => [item.id, item]));

// Noms des packs dans le menu des décors.
export const PACK_LABELS: Record<string, string> = {
  village: "Village (Quaternius)",
  nature: "Nature (Quaternius)",
  props: "Accessoires (Quaternius)",
  "hf-village": "Village (Hearthfold)",
  "hf-market": "Marché (Hearthfold)",
  "hf-building": "Bâtiments modulaires (Hearthfold)",
  "hf-castle": "Château (Hearthfold)",
  "hf-temple": "Temple et cimetière (Hearthfold)",
  "hf-harbor": "Port (Hearthfold)",
  "hf-nature": "Nature (Hearthfold)",
  "hf-dungeon": "Donjon (Hearthfold)",
  "kk-hex": "Médiéval hexagonal (KayKit)",
  tripo: "Créations (Tripo)",
  "arena-kit": "Arène (structure)",
  "lp-env": "Nature low poly (LowPoly Environment)",
};

export const COLLISION_LABELS: Record<MapCollision, string> = {
  none: "Rien (on passe et on voit à travers)",
  move: "Le passage (on voit par-dessus)",
  sight: "La vue (on passe à travers)",
  both: "Le passage et la vue",
};
// Couleurs des boîtes de collision affichées.
const COLLISION_COLORS: Record<Exclude<MapCollision, "none">, Color3> = {
  both: new Color3(1, 0.25, 0.2),
  move: new Color3(1, 0.65, 0.1),
  sight: new Color3(0.3, 0.6, 1),
};

// Caméra libre : vitesse de base (m par image à 60 i/s environ) et multiplicateur avec Maj.
const CAMERA_SPEED = 0.6;
const CAMERA_BOOST = 4;
// Un clic : le pointeur a bougé de moins de tant de pixels entre l'appui et le relâchement (au-delà : la caméra tourne).
const CLICK_SLOP = 5;
// Écran tactile : un doigt bouge davantage qu'une souris pendant un appui.
const TOUCH_SLOP = 12;
// Doigt posé en mode Relief : le geste attend ce délai (ms), le temps qu'un deuxième doigt se pose pour
// déplacer la caméra sans marquer le sol.
const TOUCH_DELAY = 120;
// Gestes tactiles de la caméra : radians par pixel pour regarder autour.
const TOUCH_LOOK = 0.004;
// Décalage des copies faites par « Dupliquer » (m).
const DUPLICATE_OFFSET = 2;
// The map the editor opens, the arena of the 3v3 (packages/shared/src/maps/arene3v3.json), and its draft kept in the
// browser.
export const DRAFT_KEY = "arena.mapDraft.arene3v3";
export const MAP_FILE = "/__dev-file/arene3v3";

export interface MapStats {
  fps: number;
  drawCalls: number;
  activeMeshes: number;
  objects: number;
  focus: { x: number; z: number; height: number } | null;
}

// Ce que l'interface affiche de l'édition en cours.
export interface EditState {
  selection: MapObject[];
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  placing: string | null;
  clipboard: number;
  // Zones de préparation des deux équipes.
  starts: MapStart[];
  // Volumes de l'ambiance sonore.
  soundMix: MapSoundMix;
  // Lumière ou émetteur du décor choisi déplacé aux poignées (double-clic sur un décor allumé), ou null.
  moving: HandlePart | null;
}

export type GizmoMode = "position" | "rotation" | "scale";
// Outil de la souris : les décors (choisir, poser) ou le relief du sol.
export type MapTool = "decor" | "relief";
// Geste annulable autre qu'une modification de décors.
type GroundPatch =
  | { kind: "relief"; patch: HeightPatch }
  | { kind: "starts"; before: MapStart[]; after: MapStart[] }
  | { kind: "soundMix"; before: MapSoundMix; after: MapSoundMix };
// Pinceau de relief par défaut, et bornes de son rayon (m).
export const DEFAULT_SCULPT: SculptBrush = { mode: "raise", radius: 4, hardness: 0.3, strength: 0.5 };
export const BRUSH_MIN = 0.25;
export const BRUSH_MAX = 20;

// Scène hôte (le jeu) : la carte s'y affiche en lecture seule (voir MapStage, mode « viewer »), avec ses lumières et
// ses ombres.
import { createSkyArena, type PlatformShape, type SkyArenaScenery } from "./skyArena";
import { Flames } from "./flames";

// Hours of a sky arena (see game/skyHour.ts): how fast they move towards those asked (share per second, the light
// takes a few seconds to change between two rounds), and the half width of the blend between the halves (m).
const HOUR_RATE = 0.5;
const HALF_BLEND = 5;
// Where the stands of a sky arena begin, inwards from the edge of its platform (m), and over how much the change shows.
const STANDS_INSET = 9;
// Decors that cast a shadow: up to this far behind the wall of the track (m).
const SHADING_DEPTH = 1.5;
// Height of what receives shadows there: the stands and what stands on them (m).
const SHADED_HEIGHT = 14;
const STANDS_BLEND = 1.6;
// Ground lamps kept for the light of spells (the others go to the nearest lamps of the map), and how much a spell
// lights the ground by day and at night.
const SPELL_LAMPS = 6;
const SPELL_GLOW_DAY = 0.35;
const SPELL_GLOW_NIGHT = 1.1;
// Great trapdoor: seconds its leaves take to slide open or shut, and how far the cut in the ground goes beyond the
// opening of the pit, to the outer edge of its curb (m, for a decor at scale 1).
const TRAPDOOR_TIME = 3.5;
const TRAPDOOR_SOUND = "chaine_ancre_deroule";
// Part of a windlass that turns (a node of the piece, see MapObject.winch).
const WINCH_PART = /_Treuil$/;
const PIT_MARGIN = 0.298;
// Strength of the lamps of a sky arena (glows, halos on the ground, light on the characters): by day, and added at
// night.
const SKY_ARENA_LAMPS_DAY = 0.3;
const SKY_ARENA_LAMPS_NIGHT = 0.75;

// Color multiplied to a decor: its brightness (shade) times its tint.
function decorColor(shade: number, tint?: string): [number, number, number] {
  const color = tint && /^#[0-9a-f]{6}$/i.test(tint) ? Color3.FromHexString(tint) : null;
  return color ? [color.r * shade, color.g * shade, color.b * shade] : [shade, shade, shade];
}

export interface MapStageHost {
  scene: Scene;
  sun: DirectionalLight;
  skyLight: HemisphericLight;
  shadows: Shadows;
}

// Personnage éclairé par les lampes proches (le joueur, en jeu) : position et maillages.
export interface LitCharacter {
  position: { x: number; y: number; z: number };
  meshes: AbstractMesh[];
}

export class MapStage {
  // Lecture seule (dans le jeu) : ni caméra libre, ni poignées, ni écouteurs ; le jeu donne le point regardé (focus) et
  // appelle viewTick à chaque image.
  readonly viewer: boolean;
  // En jeu : personnage que les lampes proches éclairent.
  litCharacter: LitCharacter | null = null;
  private fadersBuilt = false;
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: UniversalCamera;
  private grids: MapGrids | null = null;
  private map: GameMap | null = null;
  private instrumentation: SceneInstrumentation | null;
  private disposed = false;
  focus: { x: number; z: number } | null = null;

  // Édition.
  doc: MapDocument | null = null;
  // Peinture du sol : ses poids (bruits de pas, sable soulevé) et son matériau.
  private paint: GroundPaintGrid | null = null;
  private groundMaterial: GroundPaintMaterial | null = null;
  tool: MapTool = "decor";
  // Relief : grille des hauteurs (celle de this.grids), pinceau, hauteur fixe pour aplanir (null : celle du point
  // cliqué), geste en cours (hauteurs au départ, points touchés, hauteur visée, Maj : monter et creuser inversés).
  private heightGrid: HeightGrid | null = null;
  sculptBrush: SculptBrush = { ...DEFAULT_SCULPT };
  flattenHeight: number | null = null;
  private sculpting: { start: Float32Array; rect: HeightRect | null; target: number; invert: boolean } | null = null;
  private reliefChanged = false;
  private reliefRevision = 0;
  private groundMesh: Mesh | null = null;
  private templates = new Map<string, { node: TransformNode; root: TransformNode }>();
  private holder: TransformNode;
  private anchors = new Map<string, TransformNode>();
  private selection = new Set<string>();
  private pivot: TransformNode | null = null;
  private pivotStart = { position: Vector3.Zero(), rotation: 0 };
  private gizmos!: GizmoManager;
  private gizmoLayer!: UtilityLayerRenderer;
  private dragging = false;
  gizmoMode: GizmoMode = "position";
  gridStep = 0;
  angleStep = 0;
  stickToGround = true;
  private showCollisions = false;
  private boxSources = new Map<string, Mesh>();
  private placing: { asset: string; ghost: TransformNode; ry: number } | null = null;
  // Taille des décors posés depuis le menu.
  placeScale = 1;
  private clipboard: MapObject[] = [];
  private pointerDown: { x: number; y: number } | null = null;
  private pointerGround: { x: number; z: number } | null = null;
  // Clic sur un décor : l'ajoute à la sélection (ou l'en retire) comme Maj + clic (écran tactile, sans clavier).
  addToSelection = false;
  // Doigts posés sur la scène ; deux doigts déplacent la caméra, et plus rien d'autre jusqu'au dernier doigt levé.
  private touches = new Map<number, { x: number; y: number }>();
  private touchCamera = false;
  // Geste sur le sol en attente (voir TOUCH_DELAY).
  private pendingTouch: number | null = null;
  onEdit: () => void = () => {};
  // Mode jeu : personnage jouable (null : édition), et personnages du jeu chargés une fois.
  private player: MapPlayer | null = null;
  private characters: CharacterAssets | null = null;
  private sun: DirectionalLight;
  private skyLight: HemisphericLight;
  private shadows: Shadows;
  night = 0;
  // Sky arena: the hour of each half asked (see game/skyHour.ts; the game sets it from the score, null: both at sunset),
  // and the hours shown, which move towards them.
  skyHours: SkyHours | null = null;
  hours: SkyHours = { ...LEVEL_HOURS };
  // Light of each half (see halfLight.ts), read by the materials at each frame; and the darkness of each half.
  private halfGrade: HalfGrade = { axis: { x: 1, z: 0 }, blend: HALF_BLEND, dawn: [1, 1, 1], dusk: [1, 1, 1] };
  private halfNight = { dawn: darkness(HOUR_SUNSET), dusk: darkness(HOUR_SUNSET) };
  private stopHalfLight: (() => void) | null = null;
  // Light of the spells under way (given by the game each frame): pools of light on the ground.
  spellLights: SpellLight[] = [];
  private spellLampsShown = false;
  private lightApplied = false;
  // Lampes qui éclairent le sol (les plus proches du point regardé), recalculées si les décors changent ou si l'on bouge.
  // flicker: the phase of a lamp that burns with a flame (its halo wavers), absent for a steady one.
  private lamps: (GroundLamp & { flicker?: number })[] = [];
  // Glows of the decors that burn: they waver around their base size.
  private flickers = new Map<string, { glow: Mesh; base: number; phase: number }>();
  private flickerTime = 0;
  // Great trapdoor: the decors with a pit (the first one cuts the ground), its leaves (decors that slide), whether
  // it is asked open, how far it is (0 closed, 1 open) and the travel last given to the leaves.
  private pits = new Set<string>();
  private sliders = new Set<string>();
  private trapOpen = false;
  private trapTravel = 0;
  private trapApplied = -1;
  // Sand covers the trapdoor until it has opened once: the ground is then cut only over the gap between the leaves,
  // and sand pours from its edges (see TrapSand). sandAgain: asked to be covered again, once shut (editor).
  private trapSanded = true;
  private sandAgain = false;
  private spectators: Spectators | null = null;
  private stopGlow: (() => void) | null = null;
  // Fallen stones, plants and crystals at the foot of its walls, their wear, and the seats of its stands.
  private dressing: ArenaDressing | null = null;
  private drapes: ArenaDrapes | null = null;
  private awnings: ArenaAwnings | null = null;
  private stone: ArenaStone | null = null;
  private carvings: ArenaCarvings | null = null;
  private trapSand: TrapSand | null = null;
  private trapChain: { stop(): void } | null = null;
  // Gates of the starting pens (decors that are hauled up): whether they are asked open, how far they are (0 down,
  // 1 up) and the travel last given to them.
  private lifters = new Set<string>();
  // Their windlasses (decors with a part that turns as the gates move).
  private winches = new Set<string>();
  private gatesOpen = false;
  private gatesTravel = 0;
  private gatesApplied = -1;
  private gatesChain: { stop(): void } | null = null;
  private lampsAt: { x: number; z: number } | null = null;
  private lampsStale = true;
  private lampsDirty = true;
  private lampStrength = -1;
  // Lueurs des lampes (un panneau tourné vers la caméra par décor allumé), et leurs matériaux par couleur.
  private glows = new Map<string, Mesh>();
  private flames: Flames | null = null;
  private glowMaterials = new Map<string, StandardMaterial>();
  private glowTexture: DynamicTexture | null = null;
  // Particules des émetteurs (cendres des braseros…) et du sable sous les pas, autour du point regardé.
  private ambience: Ambience | null = null;
  ambienceEnabled = true;
  // Émetteurs des décors à renvoyer à l'ambiance (décors changés).
  private emittersStale = true;
  private emitterCache: AmbienceSource[] | null = null;
  // Sons d'ambiance (foule, braseros).
  private ambienceAudio: AmbienceAudio | null = null;
  // Centre de la zone ombrée (vecteur réutilisé à chaque image).
  private shadowFocus = new Vector3();

  constructor(target: HTMLCanvasElement | MapStageHost) {
    registerBuiltInLoaders();
    this.viewer = !(target instanceof HTMLCanvasElement);
    if (!(target instanceof HTMLCanvasElement)) {
      this.scene = target.scene;
      this.engine = target.scene.getEngine() as Engine;
      this.sun = target.sun;
      this.skyLight = target.skyLight;
      this.shadows = target.shadows;
      this.holder = new TransformNode("map-objects", this.scene);
      // Caméra jamais active (le jeu a la sienne) : le code d'édition la lit sans test.
      const active = this.scene.activeCamera;
      this.camera = new UniversalCamera("map-camera", Vector3.Zero(), this.scene);
      this.scene.activeCamera = active;
      this.instrumentation = null;
      return;
    }
    const canvas = target;
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: true });
    this.scene = new Scene(this.engine);
    // Pas de recherche de l'objet sous la souris à chaque mouvement (des milliers de décors) : seulement au clic.
    this.scene.skipPointerMovePicking = true;
    // Ombres portées du jeu (soleil) : décors et personnage les projettent, le sol et les décors les reçoivent.
    this.sun = createLights(this.scene);
    this.skyLight = this.scene.lights.find((light) => light.getClassName() === "HemisphericLight") as HemisphericLight;
    this.shadows = new Shadows(this.sun);
    createSky(this.scene);
    // Pas de brume de l'horizon : on voit toute la carte.
    this.scene.fogMode = Scene.FOGMODE_NONE;
    this.camera = new UniversalCamera("map-camera", new Vector3(0, 70, -120), this.scene);
    // Vue de départ, avant celle de load.
    this.camera.setTarget(new Vector3(0, 0, -5));
    this.camera.minZ = 0.3;
    this.camera.maxZ = 2000;
    this.camera.speed = CAMERA_SPEED;
    this.camera.angularSensibility = 1500;
    this.setCameraKeys(true);
    // Écran tactile : les gestes de onTouch remplacent ceux de Babylon (glisser fait avancer, le doigt fait la souris).
    this.camera.inputs.removeByType("FreeCameraTouchInput");
    (this.camera.inputs.attached.mouse as unknown as { touchEnabled: boolean }).touchEnabled = false;
    this.camera.attachControl(true);
    // Ctrl relâché hors de la page : les touches de la caméra reviennent quand la page reprend la main.
    window.addEventListener("blur", this.onBlur);
    this.instrumentation = new SceneInstrumentation(this.scene);
    this.holder = new TransformNode("map-objects", this.scene);

    // Poignées (comme l'onglet Placement), sur un pivot qui porte la sélection.
    this.gizmoLayer = new UtilityLayerRenderer(this.scene);
    const depthLayer = new UtilityLayerRenderer(this.scene);
    depthLayer.utilityLayerScene.autoClearDepthAndStencil = false;
    this.gizmos = new GizmoManager(this.scene, 1, this.gizmoLayer, depthLayer);
    this.gizmos.usePointerToAttachGizmos = false;
    // Poignées plus grandes sous le doigt.
    if (IS_TOUCH) this.gizmos.scaleRatio = 1.6;
    this.gizmos.positionGizmoEnabled = true;
    this.gizmos.rotationGizmoEnabled = true;
    this.gizmos.scaleGizmoEnabled = true;
    const position = this.gizmos.gizmos.positionGizmo!;
    const rotation = this.gizmos.gizmos.rotationGizmo!;
    const scale = this.gizmos.gizmos.scaleGizmo!;
    // Agrandir : seulement d'un bloc (le cube central), les décors gardent leurs proportions.
    scale.xGizmo.isEnabled = false;
    scale.yGizmo.isEnabled = false;
    scale.zGizmo.isEnabled = false;
    scale.sensitivity = 3;
    position.planarGizmoEnabled = true;
    // Les décors ne tournent qu'autour de la verticale.
    rotation.xGizmo.isEnabled = false;
    rotation.zGizmo.isEnabled = false;
    for (const gizmo of [position, rotation, scale]) {
      gizmo.onDragStartObservable.add(() => {
        this.dragging = true;
        this.camera.detachControl();
      });
      gizmo.onDragEndObservable.add(() => {
        this.camera.attachControl(true);
        this.endDrag();
        // Le relâchement de la poignée n'est pas un clic dans la scène.
        window.setTimeout(() => (this.dragging = false), 0);
      });
    }
    // Lumière déplacée : sa lueur suit la poignée pendant le geste.
    position.onDragObservable.add(() => {
      const handle = this.lightHandle;
      if (handle?.part === "light") this.glows.get(handle.id)?.position.copyFrom(handle.node.position);
    });
    this.setGizmoMode("position");
    this.gizmos.attachToNode(null);

    this.scene.onPointerObservable.add((info) => this.onPointer(info));
    canvas.addEventListener("contextmenu", this.onContextMenu);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    // En capture : un deuxième doigt est compté avant que onPointer (Babylon) ne voie son appui.
    for (const type of TOUCH_EVENTS) canvas.addEventListener(type, this.onTouch, true);
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
    window.addEventListener("resize", this.resize);
    // Relâchement du bouton où qu'il ait lieu : le geste sur le sol s'arrête (le relief, sinon, continuerait de monter).
    window.addEventListener("pointerup", this.onWindowPointerUp);
    this.scene.onBeforeRenderObservable.add(() => this.tick());
    this.engine.runRenderLoop(() => this.scene.render());
  }

  private resize = () => this.engine.resize();
  private onWindowPointerUp = (event: PointerEvent) => {
    if (event.button === 0 && this.sculpting) this.endStroke();
  };
  private onBlur = () => {
    this.setCameraKeys(true);
    this.endStroke();
  };

  setShadows(enabled: boolean) {
    this.sun.shadowEnabled = enabled;
    this.refreshTemplates();
  }

  // Pièces sources sorties de la scène (voir loadTemplates) : un réglage global (ombres, lumières…) ne marque que
  // les maillages de la scène à recompiler ; leurs copies s'affichent avec les réglages de la source, à marquer ici.
  private refreshTemplates() {
    for (const mesh of this.detachedTemplates) {
      mesh._markSubMeshesAsMiscDirty();
      mesh._markSubMeshesAsLightDirty();
    }
  }

  // Maj enfoncée : la caméra va plus vite. Ctrl enfoncé : la caméra ne bouge pas (Ctrl + Z, Ctrl + S, Ctrl + D… sont des
  // raccourcis de l'éditeur, pas des déplacements).
  private onKey = (event: KeyboardEvent) => {
    if (event.key === "Shift") this.camera.speed = CAMERA_SPEED * (event.type === "keydown" ? CAMERA_BOOST : 1);
    if (event.key === "Control") this.setCameraKeys(event.type !== "keydown");
  };

  private setCameraKeys(enabled: boolean) {
    const camera = this.camera;
    // Clavier AZERTY et QWERTY : Z/W avancer, S reculer, Q/A gauche, D droite ; E et Espace montent, C descend.
    camera.keysUp = enabled ? [90, 87] : [];
    camera.keysDown = enabled ? [83] : [];
    camera.keysLeft = enabled ? [81, 65] : [];
    camera.keysRight = enabled ? [68] : [];
    camera.keysUpward = enabled ? [69, 32] : [];
    camera.keysDownward = enabled ? [67] : [];
  }

  // Clic droit (sans glisser : un glissement fait tourner la caméra) : arrête la pose de décors.
  private onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    const down = this.rightDown;
    this.rightDown = null;
    if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > CLICK_SLOP) return;
    if (this.placing) this.stopPlacing();
  };
  private rightDown: { x: number; y: number } | null = null;

  // La souris a quitté la scène : coller et poser se font au point regardé.
  private onPointerLeave = () => {
    this.pointerGround = null;
    this.groundMaterial?.setBrush(0, 0, 0, 0);
  };

  async load(map: GameMap, draft: MapDraft | null) {
    this.starts = draft?.starts ?? map.starts ?? [];
    if (draft?.starts) this.startsEdited = true;
    this.soundMix = draft?.soundMix ?? map.soundMix ?? {};
    if (draft?.soundMix) this.soundMixEdited = true;
    // Relief repris d'un brouillon : il diffère du fichier, le brouillon suivant doit le garder.
    const grids = decodeGrids(draft?.heights ? { ...map, heights: draft.heights } : map);
    if (draft?.heights) this.reliefRevision = 1;
    this.heightGrid = new HeightGrid(map.size, grids.heights);
    this.grids = grids;
    this.map = map;
    this.paint = await GroundPaintGrid.fromMap(map.size, map.paint);
    if (this.disposed) return;
    // Nothing around the map: the usual sky gives way to the split one.
    this.scene.getMeshByName("sky")?.setEnabled(false);
    this.skyArena = createSkyArena(this.scene);
    this.skyArena.setAxis(this.starts[0], this.starts[1]);
    this.halfGrade.axis = this.skyAxis();
    this.halfGrade.nearCut = this.viewer;
    this.stopHalfLight = enableHalfLight(this.scene, this.halfGrade);
    this.skyArena.setEdge(map.size, (x, z) => mapHeight(grids, x, z), this.platformShape());
    // Overview of the whole platform from the side: the day on one hand, the night on the other.
    if (!this.viewer) {
      this.camera.position.set(-map.size * 0.8, map.size * 0.5, 0);
      this.camera.setTarget(new Vector3(0, 0, 0));
    }
    this.buildGround(map, grids);
    await this.loadTemplates();
    if (this.disposed) return;
    // Brouillon repris : la carte en cours d'édition, marquée comme non enregistrée (l'historique d'annulation, lui, ne
    // survit pas au rechargement).
    const objects = draft?.objects ?? map.objects;
    this.doc = new MapDocument(objects, !!draft, (patch, side) => this.applyPatch(patch as GroundPatch, side));
    for (const object of objects) this.createAnchor(object);
    if (!this.viewer) this.drawStarts();
    // In game the starts are not drawn: the ground of a sky arena is cut and shaded here.
    else if (this.skyArena) this.applySkyGround();
    const supports = (piece: RegExp) => objects.filter((object) => piece.test(object.asset)).map((object) => ({ key: faderKey(object), x: object.x, z: object.z }));
    this.dressing = createArenaDressing(this.scene, supports(TRACK_WALL), supports(/\/Gradin_/));
    if (this.viewer && MERGE_DECOR) this.mergeDecor();
    // The stands of a sky arena fill with spectators.
    this.spectators = new Spectators(this.scene, objects);
    // Light around the flames, the crystals and the spells: on computers only.
    if (this.viewer && !IS_TOUCH) this.stopGlow = lightArena(this.scene, this.haloSpots());
    this.onEdit();
  }

  // En jeu : le décor qui ne bouge ni ne change jamais est fusionné (voir decorMerge). Restent à part : les décors
  // praticables et ceux qui bougent (trappe, grilles, treuils). Those that fade in front of the character are merged too, tagged by their fader
  // (see buildFaders): their triangles are hidden in the merged decor while their transparent copy stands in.
  private hideable: HideablePieces | null = null;
  private mergeDecor() {
    const items: MergeItem[] = [];
    for (const object of this.doc?.list() ?? []) {
      if (object.walkable || object.slide || object.pit || object.lift || object.winch) continue;
      const anchor = this.anchors.get(object.id);
      if (!anchor?.isEnabled()) continue;
      // A drape hung on the wall of the track fades with it.
      const bearer = /\/Drape_/.test(object.asset) ? this.wallBehind(object) : object;
      const tag = bearer && fades(bearer) ? faderKey(bearer) : undefined;
      items.push({ meshes: anchor.getChildMeshes(false), color: decorColor(object.shade ?? 1, object.tint), castsShadow: this.casts(anchor, object), tag, shift: this.stone ? (material) => stoneTurn(object.id, material) : undefined, colorOf: (material) => (isCarving(material) ? decorColor(object.shade ?? 1, undefined) : undefined) });
    }
    // The dressing of a sky arena, each part with the wall or the seats that carry it.
    for (const { key, mesh } of this.dressing?.parts ?? []) items.push({ meshes: [mesh], color: [1, 1, 1], castsShadow: false, tag: key || undefined });
    const { merged, casters, hideable } = mergeStaticDecor(this.scene, items);
    this.hideable = hideable;
    this.shadows.cast(casters);
    this.releaseDecorData(merged.filter((mesh) => !hideable.has(mesh)));
    hideable.releaseVertices();
  }

  private wallBehind(object: MapObject): MapObject | undefined {
    const far = (wall: MapObject) => Math.hypot(wall.x - object.x, wall.z - object.z);
    const walls = (this.doc?.list() ?? []).filter((other) => TRACK_WALL.test(other.asset));
    return walls.reduce<MapObject | undefined>((best, wall) => (!best || far(wall) < far(best) ? wall : best), undefined);
  }

  // Mémoire (2026-12-01) : en jeu, le décor ne change plus une fois chargé. La copie JavaScript de ses maillages (environ
  // 90 Mo, la carte graphique a la sienne) est libérée : seul l'éditeur en a besoin (relief, déplacements).
  private releaseDecorData(merged: Mesh[]) {
    const released = new Set<Geometry>();
    const release = (mesh: AbstractMesh) => {
      const source = mesh instanceof InstancedMesh ? mesh.sourceMesh : mesh;
      const geometry = (source as Mesh).geometry;
      if (!geometry || source.skeleton || released.has(geometry)) return;
      released.add(geometry);
      geometry.clearCachedData();
    };
    for (const anchor of this.anchors.values()) for (const mesh of anchor.getChildMeshes(false)) release(mesh);
    for (const mesh of merged) release(mesh);
  }

  // Sol sous les pieds pour les bruits de pas : pavés et dalles, terre (chemins, sable, terre battue), ou
  // herbe (le reste), d'après la couche de peinture la plus présente.
  groundKind(x: number, z: number): "stone" | "dirt" | "grass" {
    const paint = this.paint;
    if (!paint) return "grass";
    if (this.viewer && ARENA.walkTop(x, z) !== null && ARENA.walkTop(x, z)! > terrainHeight(x, z) - 0.05) return "dirt";
    let best = "";
    let weight = 0;
    paint.layers.forEach((id, i) => {
      const w = paint.weightSum(x, z, [i]);
      if (w > weight) {
        weight = w;
        best = id;
      }
    });
    if (/paving|stone|flagstone/.test(best)) return "stone";
    if (/path|earth|dirt|sand/.test(best)) return "dirt";
    return "grass";
  }

  // --- Son en jeu ---

  // Caméra du jeu (côté gauche ou droit des sources entendues) ; le personnage entendu est litCharacter.
  listenerCamera: Camera | null = null;

  // Sons d'ambiance autour de son personnage (le jeu les lance à la préparation).
  // Vrai une fois lancés (faux tant que la carte n'est pas chargée : à redemander).
  startAudio(): boolean {
    if (this.ambienceAudio) return true;
    if (!this.paint) return false;
    this.steps.clear();
    this.ambienceAudio = new AmbienceAudio(audio.output);
    this.ambienceAudio.setMix(this.soundMix);
    return true;
  }

  // --- Bâtiments qui cachent le personnage (en jeu) ---

  // Décors hauts qui coupent la vue (maisons, châteaux, murs) : quand l'un d'eux se trouve entre la caméra et le
  // personnage, il devient transparent. Les décors sont des instances (une transparence commune à toutes les copies) :
  // le décor caché est remplacé, le temps du fondu, par des copies ordinaires de ses pièces.
  // meshes: its pieces still drawn as copies; merged: its pieces merged into the decor (see mergeDecor), hidden there
  // by key while it is faded; shades: its copies cast a shadow, as it does (see casts).
  private faders: { key: string; meshes: InstancedMesh[]; merged: HideablePiece[]; ghosts: Mesh[] | null; opacity: number; hidden: boolean; shades: boolean }[] = [];
  private occluderRay = new Ray(Vector3.Zero(), Vector3.Forward(), 1);

  private buildFaders() {
    this.faders = [];
    const groups = new Map<string, InstancedMesh[]>();
    const shading = new Set<string>();
    for (const object of this.doc?.list() ?? []) {
      if (!fades(object)) continue;
      if (!this.behindStands(object) && !this.shadowDrawn(object)) shading.add(faderKey(object));
      const meshes = (this.anchors.get(object.id)?.getChildMeshes(false) ?? []).filter((m): m is InstancedMesh => m instanceof InstancedMesh);
      const key = faderKey(object);
      groups.set(key, [...(groups.get(key) ?? []), ...meshes]);
    }
    for (const [key, meshes] of groups) {
      const merged = this.hideable?.pieces.get(key) ?? [];
      if (meshes.length || merged.length) this.faders.push({ key, meshes, merged, ghosts: null, opacity: 1, hidden: false, shades: shading.has(key) });
    }
  }

  // eye : position de la caméra ; focus : le personnage (à hauteur de poitrine), ou null (rien n'est estompé).
  updateOccluders(eye: Vector3, focus: Vector3 | null, dt: number) {
    const ray = this.occluderRay;
    if (focus) {
      ray.origin.copyFrom(eye);
      focus.subtractToRef(eye, ray.direction);
      ray.length = ray.direction.length();
      ray.direction.normalize();
    }
    const step = Math.min(1, dt * FADE_SPEED);
    for (const fader of this.faders) {
      if (!fader.merged.length && fader.meshes.every((mesh) => mesh.parent && !mesh.parent.isEnabled())) {
        if (fader.ghosts) for (const ghost of fader.ghosts) ghost.setEnabled(false);
        if (fader.opacity !== 1) for (const mesh of fader.meshes) mesh.setEnabled(true);
        fader.opacity = 1;
        continue;
      }
      // Boîte en coordonnées du monde (intersectsBox lit la boîte dans le repère de la pièce).
      const hides =
        !!focus &&
        (fader.meshes.some((mesh) => {
          const box = mesh.getBoundingInfo().boundingBox;
          return this.occludes(box.minimumWorld, box.maximumWorld);
        }) ||
          fader.merged.some((piece) => this.occludes(piece.min, piece.max)));
      const target = hides ? FADED : 1;
      if (Math.abs(target - fader.opacity) < 1e-3 && (target === 1 ? !fader.ghosts?.[0]?.isEnabled() : true)) continue;
      fader.opacity += (target - fader.opacity) * step;
      const faded = fader.opacity < 0.99;
      if (faded && !fader.ghosts) {
        fader.ghosts = [
          ...fader.meshes.map((mesh) => this.ghostOf(mesh.sourceMesh, mesh.computeWorldMatrix(true), mesh.name, fader.shades)),
          ...fader.merged.map((piece) => this.ghostOf(piece.source, piece.world, `${fader.key}-${piece.source.name}`, fader.shades, piece)),
        ];
      }
      for (const mesh of fader.meshes) mesh.setEnabled(!faded);
      if (faded !== fader.hidden) {
        fader.hidden = faded;
        this.hideable?.setHidden(fader.key, faded);
      }
      for (const ghost of fader.ghosts ?? []) {
        ghost.setEnabled(faded);
        ghost.visibility = fader.opacity;
      }
    }
    this.hideable?.flush();
  }

  // Whether a box (in the world) is between the camera and the character, along occluderRay: only in front of the
  // character (not behind him), the centre of the box before him on the ray.
  private occludes(min: Vector3, max: Vector3): boolean {
    const ray = this.occluderRay;
    const cx = (min.x + max.x) / 2 - ray.origin.x;
    const cy = (min.y + max.y) / 2 - ray.origin.y;
    const cz = (min.z + max.z) / 2 - ray.origin.z;
    const along = cx * ray.direction.x + cy * ray.direction.y + cz * ray.direction.z;
    return along < ray.length && ray.intersectsBoxMinMax(min, max);
  }

  // Copie ordinaire d'une pièce (copie légère ou fusionnée), à sa place (pour la rendre transparente seule). look: how the
  // piece was merged, so that its copy looks the same (see MergeItem); on a sky arena, whose few tints ask for few materials.
  private ghostOf(source: Mesh, world: Matrix, name: string, shades: boolean, look?: { shift: number; color: [number, number, number] }): Mesh {
    const ghost = source.clone(`${name}-fade`, null, true, false);
    const scaling = new Vector3();
    const rotation = new Quaternion();
    const position = new Vector3();
    world.decompose(scaling, rotation, position);
    ghost.parent = null;
    ghost.position.copyFrom(position);
    ghost.rotationQuaternion = rotation;
    ghost.scaling.copyFrom(scaling);
    ghost.isPickable = false;
    ghost.receiveShadows = true;
    // Matériau transparent (ceux du chargeur glTF sont réglés opaques : visibility n'y ferait rien), et l'ombre gardée
    // pendant le fondu (l'instance, cachée, n'en projette plus).
    ghost.material = this.fadeMaterial(source.material, look?.shift, look?.color);
    if (shades) this.shadows.cast([ghost]);
    ghost.setEnabled(false);
    return ghost;
  }

  private fadeMaterials = new Map<string, Material>();
  private fadeMaterial(material: Material | null, shift = 0, color: [number, number, number] = [1, 1, 1]): Material | null {
    if (!material) return null;
    const key = `${material.uniqueId}|${shift}|${color}`;
    let faded = this.fadeMaterials.get(key);
    if (!faded) {
      faded = material.clone(`${material.name}-fade`) ?? material;
      (faded as Material & { transparencyMode: number | null }).transparencyMode = Material.MATERIAL_ALPHABLEND;
      // Profondeur d'abord : on ne voit pas les faces intérieures du bâtiment à travers lui.
      faded.needDepthPrePass = true;
      if (faded instanceof PBRMaterial && faded !== material) {
        faded.albedoColor = faded.albedoColor.multiply(new Color3(...color));
        const picture = faded.albedoTexture;
        // (Its own copy of the texture, not that of the wall.)
        if (shift && picture instanceof Texture && picture !== (material as PBRMaterial).albedoTexture) picture.uOffset += shift * picture.uScale;
      }
      this.fadeMaterials.set(key, faded);
    }
    return faded;
  }

  // Mesure du temps de chaque partie de viewTick (encadré ?stats du jeu, voir RenderScale.time) : null hors mesure.
  profile: ((name: string, since: number) => number) | null = null;
  private profileAt = 0;
  private mark(name: string) {
    if (this.profile) this.profileAt = this.profile(name, this.profileAt);
  }

  viewTick(dt: number) {
    this.profileAt = performance.now();
    for (const [source, frames] of this.shadedSources) {
      if (frames > 0) {
        this.shadedSources.set(source, frames - 1);
        continue;
      }
      (source as unknown as { _markSubMeshesAsAttributesDirty(): void })._markSubMeshesAsAttributesDirty();
      this.shadedSources.delete(source);
    }
    if (!this.fadersBuilt && this.doc && this.templatesReady) {
      this.fadersBuilt = true;
      this.buildFaders();
    }
    this.mark("carte·préparation");
    this.updateLight(Math.min(dt, 0.1));
    if (this.ambienceAudio) {
      this.updateAmbienceAudio();
      this.mark("carte·sons");
      this.updateSteps(Math.min(dt, 0.1));
      this.mark("carte·pas");
    }
  }

  // Surface où poser ce qui flotte au-dessus du sol (marques des sorts).
  surfaceAt(x: number, z: number): number {
    // En jeu, le sol des règles (dessus des décors praticables compris) ; dans l'éditeur, le relief en cours d'édition.
    return this.viewer ? terrainHeight(x, z) : this.grids ? mapHeight(this.grids, x, z) : 0;
  }

  private buildGround(map: GameMap, grids: MapGrids) {
    const size = map.size;
    const ground = CreateGround("map-ground", { width: size, height: size, subdivisions: size }, this.scene);
    const positions = ground.getVerticesData(VertexBuffer.PositionKind)!;
    for (let i = 0; i < positions.length; i += 3) positions[i + 1] = mapHeight(grids, positions[i], positions[i + 2]);
    // Modifiables : le relief se modèle dans l'éditeur.
    ground.setVerticesData(VertexBuffer.PositionKind, positions, true);
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, ground.getIndices(), normals);
    ground.setVerticesData(VertexBuffer.NormalKind, normals, true);
    ground.refreshBoundingInfo();
    ground.isPickable = false;
    ground.receiveShadows = true;
    this.groundMesh = ground;

    // Peinture du sol : jusqu'à 8 textures mêlées case par case.
    const paint = this.paint!;
    this.groundMaterial = new GroundPaintMaterial(this.scene, size, paint.side, paint.layers, paint.mix);
    this.groundMaterial.setHalfGrade(this.halfGrade);
    ground.material = this.groundMaterial.material;
  }
  // Sky and underside of the arena, null until the map is loaded.
  private skyArena: SkyArenaScenery | null = null;

  // --- Outils ---

  setTool(tool: MapTool) {
    this.tool = tool;
    this.endStroke();
    if (tool !== "decor") {
      this.stopPlacing();
      this.selectIds([]);
    }
    // En relief, le clic gauche agit sur le sol : la caméra ne tourne qu'au clic droit.
    const mouse = this.camera.inputs.attached.mouse as unknown as { buttons: number[] } | undefined;
    if (mouse) mouse.buttons = tool === "decor" ? [0, 1, 2] : [2];
    this.showBrush();
  }

  private showBrush() {
    const at = this.pointerGround;
    if (this.tool === "decor" || !at || !this.grids) {
      this.groundMaterial?.setBrush(0, 0, 0, 0);
      return;
    }
    // Trait d'environ 2 pixels à l'écran, quelle que soit la distance de la caméra.
    const distance = Vector3.Distance(this.camera.position, new Vector3(at.x, mapHeight(this.grids, at.x, at.z), at.z));
    const pixel = (2 * distance * Math.tan(this.camera.fov / 2)) / Math.max(1, this.engine.getRenderHeight());
    this.groundMaterial?.setBrush(at.x, at.z, this.sculptBrush.radius, Math.max(0.05, 2 * pixel));
  }

  private strokePointer: number | null = null;

  private capturePointer(pointerId: number) {
    try {
      this.engine.getRenderingCanvas()?.setPointerCapture(pointerId);
    } catch {
      // Pointeur déjà relâché : le geste se fermera au prochain mouvement.
    }
  }

  private endStroke() {
    this.cancelPendingTouch();
    if (this.strokePointer !== null) {
      const canvas = this.engine.getRenderingCanvas();
      if (canvas?.hasPointerCapture(this.strokePointer)) canvas.releasePointerCapture(this.strokePointer);
      this.strokePointer = null;
    }
    this.endSculpt();
  }

  private applyPatch(ground: GroundPatch, side: "before" | "after") {
    if (ground.kind === "relief") {
      this.heightGrid?.restore(ground.patch.rect, ground.patch[side]);
      this.markRelief();
    } else if (ground.kind === "starts") {
      this.applyStarts(ground[side]);
    } else {
      this.applySoundMix(ground[side]);
    }
  }

  // --- Relief ---

  private startSculpt(at: { x: number; z: number }, pointerId: number, invert: boolean) {
    this.endStroke();
    if (!this.heightGrid || !this.grids) return;
    this.capturePointer(pointerId);
    this.strokePointer = pointerId;
    const target = this.flattenHeight ?? mapHeight(this.grids, at.x, at.z);
    this.sculpting = { start: this.heightGrid.heights.slice(), rect: null, target, invert };
    this.lastSculpt = performance.now();
  }
  private lastSculpt = 0;

  // À chaque image tant que le clic est maintenu : le relief se modèle sous le pinceau.
  private sculptStep() {
    const sculpting = this.sculpting;
    const at = this.pointerGround;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastSculpt) / 1000);
    this.lastSculpt = now;
    if (!sculpting || !at || !this.heightGrid || dt <= 0) return;
    let brush = this.sculptBrush;
    if (sculpting.invert && (brush.mode === "raise" || brush.mode === "lower")) brush = { ...brush, mode: brush.mode === "raise" ? "lower" : "raise" };
    sculpting.rect = unionRect(sculpting.rect, this.heightGrid.sculpt(at.x, at.z, brush, dt, sculpting.target));
    this.markRelief();
  }

  private endSculpt() {
    const sculpting = this.sculpting;
    this.sculpting = null;
    if (!sculpting?.rect || !this.heightGrid || !this.grids || !this.doc) return;
    const rect = sculpting.rect;
    const patch: HeightPatch = { rect, before: this.heightGrid.snapshot(rect, sculpting.start), after: this.heightGrid.snapshot(rect) };
    // Les décors posés sur la zone suivent le sol (même écart qu'avant).
    const before: MapGrids = { ...this.grids, heights: sculpting.start };
    const half = this.grids.half;
    const moved = this.doc.list().flatMap((object) => {
      const gx = object.x + half;
      const gz = object.z + half;
      if (gx < rect.x0 - 1 || gx > rect.x1 || gz < rect.z0 - 1 || gz > rect.z1) return [];
      const delta = mapHeight(this.grids!, object.x, object.z) - mapHeight(before, object.x, object.z);
      return Math.abs(delta) > 1e-4 ? [{ ...object, y: round(object.y + delta) }] : [];
    });
    this.sync(this.doc.commitPaint({ kind: "relief", patch } satisfies GroundPatch, this.doc.updates(moved)));
  }

  private markRelief() {
    this.reliefChanged = true;
    this.reliefRevision++;
  }

  // Le relief a changé : le sol suit.
  private refreshRelief() {
    const grids = this.grids;
    const map = this.map;
    const mesh = this.groundMesh;
    if (!grids || !map || !mesh) return;
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
    for (let i = 0; i < positions.length; i += 3) positions[i + 1] = mapHeight(grids, positions[i], positions[i + 2]);
    mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, mesh.getIndices(), normals);
    mesh.updateVerticesData(VertexBuffer.NormalKind, normals);
    mesh.refreshBoundingInfo();
    this.skyArena?.setEdge(map.size, (x, z) => mapHeight(grids, x, z), this.platformShape());
    // Anneaux des zones : redessinés une fois le geste fini (pas à chaque image d'un modelage).
    this.startsStale = true;
  }

  // Le relief diffère-t-il de celui du fichier chargé ?
  get reliefEdited(): boolean {
    return this.reliefRevision !== 0;
  }

  heightsData(): string | null {
    return this.grids ? encodeHeights(this.grids.heights) : null;
  }

  // --- Volumes de l'ambiance sonore ---

  private soundMix: MapSoundMix = {};
  private soundMixEdited = false;
  // Volumes au début du geste de réglette en cours (null : aucun geste).
  private soundMixStart: MapSoundMix | null = null;

  // Réglette en mouvement : le son change tout de suite, sans entrée dans l'historique (voir commitSoundMix).
  previewSoundMix(mix: MapSoundMix) {
    this.soundMixStart ??= this.soundMix;
    this.setSoundMixNow(mix);
  }

  private setSoundMixNow(mix: MapSoundMix) {
    this.soundMix = mix;
    this.ambienceAudio?.setMix(mix);
    this.onEdit();
  }

  // Réglette relâchée : un seul geste annulable, depuis les volumes du début du geste.
  commitSoundMix() {
    const before = this.soundMixStart;
    this.soundMixStart = null;
    if (!this.doc || !before || SOUND_MIX_KEYS.every((key) => (before[key] ?? 1) === (this.soundMix[key] ?? 1))) return;
    this.soundMixEdited = true;
    this.doc.commitPaint({ kind: "soundMix", before, after: this.soundMix } satisfies GroundPatch);
    this.onEdit();
  }

  // Annuler, rétablir : un geste de réglette en cours s'arrête là (il repartira des volumes rétablis).
  private applySoundMix(mix: MapSoundMix) {
    this.soundMixEdited = true;
    this.soundMixStart = null;
    this.setSoundMixNow(mix);
  }

  get draftSoundMix(): MapSoundMix | undefined {
    return this.soundMixEdited ? this.soundMix : undefined;
  }

  // --- Zones de préparation ---

  private starts: MapStart[] = [];
  private startsEdited = false;
  private startRings: Mesh[] = [];
  private startsStale = false;

  // Zones de préparation des deux équipes (cercles), annulables.
  setStarts(starts: MapStart[]) {
    if (!this.doc || JSON.stringify(starts) === JSON.stringify(this.starts)) return;
    const before = this.starts;
    this.applyStarts(starts);
    this.doc.commitPaint({ kind: "starts", before, after: starts } satisfies GroundPatch);
    this.onEdit();
  }

  private applyStarts(starts: MapStart[]) {
    this.starts = starts;
    this.startsEdited = true;
    this.drawStarts();
  }

  // Zones à garder dans le brouillon (si elles ont changé), ou undefined.
  get draftStarts(): MapStart[] | undefined {
    return this.startsEdited ? this.starts : undefined;
  }

  // Chaque zone : un anneau coloré posé sur le sol (seulement dans l'éditeur, caché en mode jeu).
  private drawStarts() {
    this.startsStale = false;
    for (const ring of this.startRings) ring.dispose(false, true);
    this.startRings = [];
    const grids = this.grids;
    if (!grids) return;
    this.starts.forEach((start, team) => {
      const segments = Math.max(48, Math.ceil(start.radius * 8));
      const width = 0.35;
      const positions: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        for (const r of [start.radius - width, start.radius]) {
          const x = start.x + Math.cos(a) * r;
          const z = start.z + Math.sin(a) * r;
          positions.push(x, mapHeight(grids, x, z) + 0.12, z);
        }
        if (i < segments) {
          const k = i * 2;
          indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
      }
      const ring = new Mesh(`start-zone-${team}`, this.scene);
      const data = new VertexData();
      data.positions = positions;
      data.indices = indices;
      data.applyToMesh(ring);
      const material = new StandardMaterial(`start-zone-${team}-material`, this.scene);
      material.disableLighting = true;
      material.emissiveColor = START_COLORS[team % START_COLORS.length];
      material.backFaceCulling = false;
      ring.material = material;
      ring.isPickable = false;
      ring.setEnabled(!this.player);
      this.startRings.push(ring);
    });
    // The sun and the moon of a sky arena stand along the axis between the starts: their light follows, and the halves.
    this.skyArena?.setAxis(this.starts[0], this.starts[1]);
    this.halfGrade.axis = this.skyAxis();
    this.lightApplied = false;
    if (!this.skyArena) return;
    // The starts may have moved: the platform and the night follow their line.
    this.applySkyGround();
    this.skyArena.setEdge(this.map?.size ?? 0, (x, z) => mapHeight(grids, x, z), this.platformShape());
  }

  // Outline of the platform of a sky arena (GameMap.skyPlatform), stretched along the line of the starts; null when
  // the map has none (its whole square is ground).
  private platformShape(): PlatformShape | null {
    const platform = this.map?.skyPlatform;
    const [first, second] = this.starts;
    if (!platform || !first || !second) return null;
    const length = Math.hypot(second.x - first.x, second.z - first.z);
    if (length < 0.01) return null;
    return { ux: (second.x - first.x) / length, uz: (second.z - first.z) / length, radius: platform.radius, stretch: platform.stretch };
  }

  // Darkness at a point (0 day, 1 night): that of its half, blended across the middle.
  nightAt(x: number, z: number): number {
    if (!this.skyArena) return this.night;
    const { axis, blend } = this.halfGrade;
    const t = Math.min(1, Math.max(0, ((x * axis.x + z * axis.z) / blend + 1) / 2));
    const side = t * t * (3 - 2 * t);
    return this.halfNight.dawn + (this.halfNight.dusk - this.halfNight.dawn) * side;
  }

  // Sky arena: from the first start (Dawn) towards the second (Dusk), on the ground, unit.
  private skyAxis(): { x: number; z: number } {
    const [first, second] = this.starts;
    if (!first || !second) return { x: 1, z: 0 };
    const length = Math.hypot(second.x - first.x, second.z - first.z);
    return length < 0.01 ? { x: 1, z: 0 } : { x: (second.x - first.x) / length, z: (second.z - first.z) / length };
  }

  // Ground of a sky arena: cut along its platform, its night half shaded.
  private applySkyGround() {
    const platform = this.platformShape();
    this.groundMaterial?.setClip(platform);
    if (platform) {
      const center = new Vector3(0, this.grids ? mapHeight(this.grids, 0, 0) : 0, 0);
      this.shadows.fitTo({ center, ux: platform.ux, uz: platform.uz, along: platform.stretch + platform.radius, across: platform.radius, height: SHADED_HEIGHT });
    } else this.shadows.fitTo(null);
    this.groundMaterial?.setFloor(platform && { baked: this.viewer });
  }

  // Bibliothèques de décors : chaque pièce est un enfant direct de la racine de sa bibliothèque (cachée), copiée en
  // instances partagées pour chaque objet de la carte.
  // Toutes les pièces du catalogue chargées.
  private templatesReady = false;
  private detachedTemplates: AbstractMesh[] = [];
  private async loadTemplates() {
    const options = { pluginOptions: { gltf: { animationStartMode: GLTFLoaderAnimationStartMode.NONE } } };
    // Une bibliothèque en échec n'empêche pas les autres.
    await Promise.allSettled(
      // En jeu : seulement les bibliothèques des pièces de la carte.
      (this.viewer && this.map ? mapDecorLibraries(this.map) : CATALOG.libraries).map(async ({ pack, file }) => {
        // Published game: the libraries reduced to this map's pieces (models/decor/<map>/, see build-map-decor);
        // otherwise the editor's.
        const url = this.viewer && this.map && import.meta.env.PROD ? assetUrl(mapDecorPath(file)) : `/dev-models/decor/${file}`;
        const container = await LoadAssetContainerAsync(url, this.scene, options);
        if (this.disposed) return;
        container.addAllToScene();
        for (const group of container.animationGroups) group.stop();
        const root = container.rootNodes[0] as TransformNode;
        root.setEnabled(false);
        // Pièces sources retirées de la liste des maillages de la scène : cachées, elles y étaient quand même passées en revue
        // à chaque image (1 500 environ, 2 ms) ; leurs copies (instances) s'affichent sans elles. Libérées avec la scène.
        for (const mesh of [...(root instanceof Mesh ? [root] : []), ...root.getChildMeshes(false)]) {
          this.scene.removeMesh(mesh);
          this.detachedTemplates.push(mesh);
        }
        // Les pièces sont les enfants directs de la racine (un nœud intérieur peut porter le même nom).
        if (pack === "arena-kit") (this.stone ??= createArenaStone(this.scene)).repaint(container.materials);
        for (const node of root.getChildren()) this.templates.set(`${pack}/${node.name}`, { node: node as TransformNode, root });
      }),
    );
    this.templatesReady = true;
  }

  // Un décor à sa place : une ancre (position, rotation, taille), puis la conversion de repère du chargeur glTF (comme
  // le village du jeu), puis les instances de la pièce.
  // Pièces sources qui viennent de recevoir un tampon de couleur (luminosité) : matériau à recompiler.
  private shadedSources = new Map<Mesh, number>();

  private createVisual(asset: string, name: string, shade = 1, tint?: string): TransformNode | null {
    const [r, g, b] = decorColor(shade, tint);
    const colored = r < 1 || g < 1 || b < 1;
    const template = this.templates.get(asset);
    if (!template) return null;
    const anchor = new TransformNode(name, this.scene);
    const frame = new TransformNode("frame", this.scene);
    frame.parent = anchor;
    frame.rotationQuaternion = template.root.rotationQuaternion?.clone() ?? null;
    frame.scaling.copyFrom(template.root.scaling);
    template.node.instantiateHierarchy(frame);
    for (const mesh of anchor.getChildMeshes(false)) {
      mesh.setEnabled(true);
      // Luminosité de la pièce : une couleur par copie (tampon « instanceColor », multipliée aux couleurs de sommets des
      // pièces qui en ont ; le tampon « color » les remplacerait). La pièce source ne reçoit ce tampon de couleur qu'à la première
      // copie assombrie (ses autres copies passent en blanc) ; son matériau est recompilé dès que le moteur a créé le
      // tampon (voir tick), sinon il l'ignore.
      if (mesh instanceof InstancedMesh) {
        const source = mesh.sourceMesh;
        const registered = !!source.instancedBuffers?.[VertexBuffer.ColorInstanceKind];
        if (colored && !registered) {
          source.registerInstancedBuffer(VertexBuffer.ColorInstanceKind, 4);
          source.instancedBuffers[VertexBuffer.ColorInstanceKind] = new Color4(1, 1, 1, 1);
          for (const other of source.instances) other.instancedBuffers[VertexBuffer.ColorInstanceKind] = new Color4(1, 1, 1, 1);
          this.shadedSources.set(source, SHADE_REFRESH_FRAMES);
        }
        if (colored || registered) mesh.instancedBuffers[VertexBuffer.ColorInstanceKind] = new Color4(r, g, b, 1);
      }
    }
    return anchor;
  }

  // Sky arena: what stands behind the stands (statues, pillars, awnings, outer wall) casts no shadow. The low sun laid
  // them in great blocks across the sand, over the emblem and the fighters (2026-12-23).
  private casts(anchor: TransformNode, object: MapObject): boolean {
    return !this.behindStands(object) && !this.shadowDrawn(object) && castsShadow(anchor);
  }

  // In game the shadows of the decors of the sky arena are drawn on its sand (see arenaLight.ts), but for the trapdoor,
  // whose pit is shaded by its own walls once open.
  private shadowDrawn(object: MapObject): boolean {
    return this.viewer && !object.pit && !object.slide;
  }

  private behindStands(object: MapObject): boolean {
    if (!this.map?.skyPlatform) return false;
    const { radius, stretch } = this.map.skyPlatform;
    const axis = this.skyAxis();
    const along = object.x * axis.x + object.z * axis.z;
    const across = object.z * axis.x - object.x * axis.z;
    return Math.hypot(across, Math.max(Math.abs(along) - stretch, 0)) > radius - STANDS_INSET + SHADING_DEPTH;
  }

  private createAnchor(object: MapObject) {
    const anchor = this.createVisual(object.asset, object.id, object.shade ?? 1, object.tint);
    if (!anchor) return;
    anchor.parent = this.holder;
    anchor.metadata = { objectId: object.id };
    placeAnchor(anchor, object);
    // The drapes of the 3v3 arena that face the camera are painted: a cloth of their own instead of the model.
    const painted = /\/Drape_/.test(object.asset) ? PAINTED_DRAPES.indexOf(object.id) : -1;
    if (painted >= 0) {
      for (const mesh of anchor.getChildMeshes(false)) mesh.dispose();
      (this.drapes ??= createArenaDrapes(this.scene)).hang(painted, anchor);
    }
    // So are its awnings, with all that holds them.
    if (isPaintedAwning(object.asset)) {
      for (const mesh of anchor.getChildMeshes(false)) mesh.dispose();
      (this.awnings ??= createArenaAwnings(this.scene)).hang(object.asset, anchor);
    }
    // So are its pillars, the surrounds of its gates, its braziers and its statues; the grilles and the blocks of the gates stay.
    if (isCarved(object.asset)) {
      for (const mesh of anchor.getChildMeshes(false)) if (!keptByCarving(object.asset, mesh.material?.name ?? "")) mesh.dispose();
      (this.carvings ??= createArenaCarvings(this.scene)).hang(object.asset, anchor, object.z < 0);
    }
    const meshes = anchor.getChildMeshes(false);
    for (const mesh of meshes) {
      // En jeu, les décors ne se choisissent pas à la souris (pas de recherche inutile à chaque clic).
      mesh.isPickable = !this.viewer;
      mesh.metadata = { objectId: object.id };
    }
    if (this.casts(anchor, object)) this.shadows.cast(meshes);
    // Ombres reçues : réglées sur la pièce source (une copie légère ne peut pas les recevoir à part).
    for (const mesh of meshes) {
      const source = mesh instanceof InstancedMesh ? mesh.sourceMesh : mesh;
      if (!source.receiveShadows) source.receiveShadows = true;
    }
    if (this.showCollisions && object.collision !== "none") this.addBox(anchor, object, `collision-${object.collision}`);
    this.anchors.set(object.id, anchor);
    this.createGlow(object);
    this.createFlame(object);
    this.lampsStale = true;
    this.lampsDirty = true;
    this.litCache = null;
    this.emitterCache = null;
    this.emittersStale = true;
    if (object.pit) {
      this.pits.add(object.id);
      this.trapApplied = -1;
    }
    if (object.slide) {
      // A leaf of the trapdoor moves: its matrices stay free.
      this.sliders.add(object.id);
      this.trapApplied = -1;
      return;
    }
    if (object.lift || object.winch) {
      // So does a gate that is hauled up, and the windlass that hauls it.
      (object.lift ? this.lifters : this.winches).add(object.id);
      this.gatesApplied = -1;
      return;
    }
    // Les décors ne bougent pas : matrices figées, moins de calculs à chaque image.
    freeze(anchor, true);
  }

  // Opens or closes the great trapdoor of the map: its leaves slide away over a few seconds.
  setTrapdoor(open: boolean) {
    if (open === this.trapOpen) return;
    this.trapOpen = open;
    // Opened again before the sand asked for was laid: that request is over.
    if (open) this.sandAgain = false;
    // Whoever stands on the leaves rolls out of the way as they start to move; so does who is on the stairs when
    // they shut.
    const feet = this.player?.root.position;
    const exit = feet && this.sliders.size ? this.pitExit(feet.x, feet.z) : null;
    if (exit) this.player?.rollTo(exit.x, exit.z);
    // The chain that hauls the leaves, slowed down to last as long as they move; one at a time (a reversal cuts
    // the one still running).
    this.trapChain?.stop();
    this.trapChain = null;
    if (!this.sliders.size) return;
    const started = audio.playTrack(TRAPDOOR_SOUND, { volume: 0.9, rate: 0.6 });
    void started.then((chain) => {
      if (!this.disposed && this.trapOpen === open && !this.trapChain) this.trapChain = chain;
      else chain?.stop();
    });
  }

  // Raises or lowers the gates of the starting pens, hauled by their chains over a few seconds.
  setGates(open: boolean) {
    if (open === this.gatesOpen) return;
    this.gatesOpen = open;
    // The same chain as the trapdoor, one at a time (a reversal cuts the one still running).
    this.gatesChain?.stop();
    this.gatesChain = null;
    if (!this.lifters.size) return;
    const started = audio.playTrack(TRAPDOOR_SOUND, { volume: 0.9, rate: 0.6 });
    void started.then((chain) => {
      if (!this.disposed && this.gatesOpen === open && !this.gatesChain) this.gatesChain = chain;
      else chain?.stop();
    });
  }

  // Gates of the pens, at every frame: on their way up or down, slow to start and to stop. A gate rises inside its
  // anchor (its "frame" moves), so that the anchor stays where the map says, as for the leaves of the trapdoor.
  private updateGates(dt: number) {
    if (!this.lifters.size) return;
    const target = this.gatesOpen ? 1 : 0;
    if (this.gatesTravel !== target) this.gatesTravel = Math.max(0, Math.min(1, this.gatesTravel + Math.sign(target - this.gatesTravel) * (dt / TRAPDOOR_TIME)));
    if (this.gatesTravel === this.gatesApplied) return;
    this.gatesApplied = this.gatesTravel;
    const eased = this.gatesTravel * this.gatesTravel * (3 - 2 * this.gatesTravel);
    // The windlasses turn with the chains: the side the chains hang from goes up as the gates rise.
    for (const id of this.winches) {
      const turns = this.doc?.get(id)?.winch ?? 0;
      // The node of the part (its meshes, one per material, hang from it).
      for (const node of (this.anchors.get(id)?.getDescendants(false) ?? []) as TransformNode[]) {
        if (WINCH_PART.test(node.name)) node.rotationQuaternion = Quaternion.RotationAxis(Axis.X, -turns * 2 * Math.PI * eased);
      }
    }
    for (const id of this.lifters) {
      const object = this.doc?.get(id);
      const anchor = this.anchors.get(id);
      const frame = anchor?.getChildren((node) => node.name === "frame", true)[0] as TransformNode | undefined;
      if (!object?.lift || !anchor || !frame) continue;
      frame.position.y = object.lift.height * eased;
      this.groundMaterial?.setGatesRise(object.lift.height * object.scale * eased);
      if (object.lift.cap === undefined) continue;
      // What has gone wholly above the cap is no longer shown: the chains, wound in as the gate rises.
      const cap = anchor.getAbsolutePosition().y + object.lift.cap * object.scale - 0.01;
      for (const mesh of anchor.getChildMeshes(false)) {
        if (!mesh.metadata?.objectId) continue;
        mesh.computeWorldMatrix(true);
        mesh.setEnabled(mesh.getBoundingInfo().boundingBox.minimumWorld.y < cap);
      }
    }
  }

  // For who walks there: the trapdoor is shut (or the map has no pit: one walks over it), wide open (its stairs
  // are used; so is a pit without leaves), or its leaves are moving (nobody steps on its opening).
  private trapState(): "shut" | "moving" | "open" {
    if (!this.pits.size) return "shut";
    if (!this.sliders.size || this.trapTravel === 1) return "open";
    return this.trapOpen || this.trapTravel > 0 ? "moving" : "shut";
  }

  // The pit that cuts the ground: the first decor that has one.
  private pitObject(): MapObject | null {
    for (const id of this.pits) {
      const pit = this.doc?.get(id);
      if (pit?.pit) return pit;
    }
    return null;
  }

  // Open trapdoor: how far below the ground one stands at (x, z), on the stairs of its pit (0 outside its opening
  // and when it is shut). The stairs go down from the -x end of the decor on the map (the loader mirrors the +x of
  // the kit); past the steps one may reach, the last of them.
  private pitDrop(x: number, z: number): number {
    if (this.trapState() !== "open") return 0;
    const pit = this.pitObject();
    const stairs = pit?.pit?.stairs;
    if (!pit?.pit || !stairs) return 0;
    const cos = Math.cos(pit.ry);
    const sin = Math.sin(pit.ry);
    const lx = ((x - pit.x) * cos - (z - pit.z) * sin) / pit.scale;
    const lz = ((x - pit.x) * sin + (z - pit.z) * cos) / pit.scale;
    if (Math.abs(lx) > pit.pit.length / 2 || Math.abs(lz) > pit.pit.width / 2) return 0;
    const step = Math.min(stairs.reach, Math.floor((pit.pit.length / 2 + lx) / stairs.tread) + 1);
    return step * stairs.rise * pit.scale;
  }

  // Where a character standing at (x, z) goes to clear the trapdoor: just past the nearest side of its opening
  // (null: it is not on it).
  private pitExit(x: number, z: number): { x: number; z: number } | null {
    const pit = this.pitObject();
    if (!pit?.pit) return null;
    const cos = Math.cos(pit.ry);
    const sin = Math.sin(pit.ry);
    const halfL = (pit.pit.length / 2) * pit.scale + WALK_RADIUS;
    const halfW = (pit.pit.width / 2) * pit.scale + WALK_RADIUS;
    let lx = (x - pit.x) * cos - (z - pit.z) * sin;
    let lz = (x - pit.x) * sin + (z - pit.z) * cos;
    if (Math.abs(lx) >= halfL || Math.abs(lz) >= halfW) return null;
    const clear = 0.25;
    if (halfW - Math.abs(lz) <= halfL - Math.abs(lx)) lz = (lz < 0 ? -1 : 1) * (halfW + clear);
    else lx = (lx < 0 ? -1 : 1) * (halfL + clear);
    return { x: pit.x + lx * cos + lz * sin, z: pit.z - lx * sin + lz * cos };
  }

  // Open trapdoor: what stops the passage around its pit. Its two long sides and the end at the foot of the stairs
  // (one does not fall in), and the stairs themselves beyond the steps one may reach; the end at their top is free.
  private pitObstacles(): WalkObstacle[] {
    const pit = this.pitObject();
    if (!pit?.pit) return [];
    const s = pit.scale;
    const halfL = (pit.pit.length / 2) * s;
    const halfW = (pit.pit.width / 2) * s;
    const stairs = pit.pit.stairs;
    // Without stairs, or while the leaves move, the whole opening is closed off.
    const deep = stairs && this.trapState() === "open" ? halfL - stairs.reach * stairs.tread * s - WALK_RADIUS : halfL;
    const wall = 0.05;
    const boxes = [
      { minX: -halfL, maxX: halfL, minZ: halfW - wall, maxZ: halfW + wall },
      { minX: -halfL, maxX: halfL, minZ: -halfW - wall, maxZ: -halfW + wall },
      { minX: Math.min(halfL - wall, -deep), maxX: halfL + wall, minZ: -halfW, maxZ: halfW },
    ];
    return boxes.map((box) => ({
      ...box,
      x: pit.x,
      z: pit.z,
      cos: Math.cos(pit.ry),
      sin: Math.sin(pit.ry),
      bottom: pit.y - 100,
      top: pit.y + 100,
      reach: Math.hypot(halfL + wall, halfW + wall),
    }));
  }

  // Editor: shuts the trapdoor and covers it with sand again, as before its first opening.
  sandTrapdoor() {
    this.setTrapdoor(false);
    this.sandAgain = true;
  }

  // Great trapdoor, at every frame: the ground cut over its pit (the pit may have moved in the editor), and its
  // leaves on their way, slow to start and to stop. A leaf slides inside its anchor (its "frame" moves, in the axes
  // of the decor), so that the anchor stays where the map says: the editor reads it to move, turn and save the decor.
  private updateTrapdoor(dt: number) {
    if (this.sliders.size) {
      const target = this.trapOpen ? 1 : 0;
      if (this.trapTravel !== target) this.trapTravel = Math.max(0, Math.min(1, this.trapTravel + Math.sign(target - this.trapTravel) * (dt / TRAPDOOR_TIME)));
      // Wide open: its sand has all fallen. Shut again in the editor: covered anew if asked.
      if (this.trapTravel === 1) this.trapSanded = false;
      if (this.trapTravel === 0 && this.sandAgain) {
        this.sandAgain = false;
        this.trapSanded = true;
        this.trapApplied = -1;
      }
    }
    // A pit without leaves has nothing to hold sand.
    const sanded = this.trapSanded && this.sliders.size > 0;
    const eased = this.trapTravel * this.trapTravel * (3 - 2 * this.trapTravel);
    if (this.pits.size) {
      let hole: Parameters<GroundPaintMaterial["setHole"]>[0] = null;
      for (const id of this.pits) {
        const pit = this.doc?.get(id);
        if (!pit?.pit) continue;
        // Under its sand, the ground is cut only over the gap between the leaves.
        const open = sanded ? eased : 1;
        const length = (pit.pit.length + 2 * PIT_MARGIN) * pit.scale * open;
        const width = (pit.pit.width + 2 * PIT_MARGIN) * pit.scale;
        const ux = Math.cos(pit.ry);
        const uz = -Math.sin(pit.ry);
        hole = { x: pit.x, z: pit.z, length, width, ux, uz };
        const pouring = sanded && this.trapOpen && this.trapTravel > 0;
        if (pouring) this.trapSand ??= new TrapSand(this.scene);
        this.trapSand?.update({ x: pit.x, y: pit.y, z: pit.z, half: length / 2, width: (pit.pit.width / 2) * pit.scale, ux, uz }, pouring);
        break;
      }
      this.groundMaterial?.setHole(hole);
    }
    if (this.trapTravel === this.trapApplied) return;
    this.trapApplied = this.trapTravel;
    // In play, what the sand hides is not drawn: so close under the ground, it would flicker through it. The whole
    // trapdoor while it is shut under its sand, and its leaves once they have slid away. The editor keeps them, to
    // pick and move them.
    const playing = this.viewer || !!this.player;
    const buried = playing && sanded && this.trapTravel === 0;
    for (const id of this.pits) this.anchors.get(id)?.setEnabled(!buried);
    for (const id of this.sliders) this.anchors.get(id)?.setEnabled(!buried && !(playing && this.trapTravel === 1));
    for (const id of this.sliders) {
      const slide = this.doc?.get(id)?.slide;
      const anchor = this.anchors.get(id);
      const frame = anchor?.getChildren((node) => node.name === "frame", true)[0] as TransformNode | undefined;
      if (!slide || !anchor || !frame) continue;
      frame.position.set(slide.x * eased, 0, slide.z * eased);
      // Under the sand, a leaf is not picked through it.
      if (!this.viewer) for (const mesh of anchor.getChildMeshes(false)) if (mesh.metadata?.objectId) mesh.isPickable = this.trapTravel === 0;
    }
  }

  private removeAnchor(id: string) {
    this.anchors.get(id)?.dispose(false, false);
    this.anchors.delete(id);
    this.glows.get(id)?.dispose();
    this.glows.delete(id);
    this.flickers.delete(id);
    this.flames?.remove(id);
    this.sliders.delete(id);
    this.lifters.delete(id);
    this.winches.delete(id);
    this.trapApplied = -1;
    if (this.pits.delete(id) && !this.pits.size) {
      this.groundMaterial?.setHole(null);
      this.trapSand?.stop();
    }
    this.lampsStale = true;
    this.lampsDirty = true;
    this.litCache = null;
    this.emitterCache = null;
    this.emittersStale = true;
  }

  // --- Lumière et lampes ---

  // Flame of a decor that burns (see flames.ts): its foot above that of the decor, both sized with it.
  private createFlame(object: MapObject) {
    const flame = object.flame;
    if (!flame || !/^#[0-9a-f]{6}$/i.test(flame.color)) return;
    const item = CATALOG_ITEMS.get(object.asset);
    const height = flame.height ?? (item ? item.max[1] * 0.9 : 1);
    this.flames ??= new Flames(this.scene);
    this.flames.set(object.id, { x: object.x, y: object.y + height * object.scale, z: object.z, color: flame.color, size: (flame.size ?? 1) * object.scale });
  }

  // Where the painted halos of a sky arena go (see game/arenaGlow.ts): its flames, and its crystals.
  private haloSpots(): HaloSpot[] {
    const flames = [...(this.flames?.spots.values() ?? [])].map(({ x, y, z, color, size }) => ({ x, y: y + size * 0.7, z, color: HALO_TONES[color] ?? color, size: size * 6.5, power: 0.75 }));
    const crystals = (this.dressing?.crystals ?? []).map(({ x, z }) => ({ x, y: 0.4, z, color: "#7d5cff", size: 3.4, power: 0.8 }));
    return [...flames, ...crystals];
  }

  // Lueur d'un décor allumé : un panneau tourné vers la caméra, dégradé radial additif, à la hauteur de la lampe.
  private createGlow(object: MapObject) {
    const light = object.light;
    if (!light || !this.grids) return;
    if (!this.glowTexture) {
      const texture = new DynamicTexture("map-glow", 64, this.scene, false);
      const ctx = texture.getContext() as CanvasRenderingContext2D;
      const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      gradient.addColorStop(0, "rgba(255,255,255,1)");
      gradient.addColorStop(0.35, "rgba(255,255,255,0.45)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 64, 64);
      texture.update();
      texture.hasAlpha = true;
      this.glowTexture = texture;
    }
    let material = this.glowMaterials.get(light.color);
    if (!material) {
      material = new StandardMaterial(`map-glow-${light.color}`, this.scene);
      material.disableLighting = true;
      material.emissiveColor = Color3.FromHexString(light.color);
      material.opacityTexture = this.glowTexture;
      material.alphaMode = 1; // ALPHA_ADD
      material.disableDepthWrite = true;
      this.glowMaterials.set(light.color, material);
    }
    const glow = CreatePlane(`glow-${object.id}`, { size: 1.4 }, this.scene);
    glow.billboardMode = Mesh.BILLBOARDMODE_ALL;
    glow.material = material;
    glow.isPickable = false;
    const at = lampPosition(object);
    glow.position.set(at.x, at.y, at.z);
    this.glows.set(object.id, glow);
    // A decor that burns: its glow is sized with its flame, and wavers (see updateFlicker).
    if (object.flame) {
      const base = ((object.flame.size ?? 1) * object.scale * FLAME_GLOW) / 1.4;
      glow.scaling.setAll(base);
      this.flickers.set(object.id, { glow, base, phase: flamePhase(object) });
    }
  }

  // Lumières qui éclairent le personnage du mode jeu : posées chaque image sur les lampes les plus proches de lui ; elles
  // n'éclairent que lui (rien d'autre ne change de calcul, leur nombre est fixe : pas de recompilation).
  private characterLights: PointLight[] = [];
  private litMeshes: AbstractMesh[] | null = null;
  private updateCharacterLights(strength: number) {
    const player: LitCharacter | null = this.player ? { position: this.player.root.position, meshes: this.player.meshes } : this.litCharacter;
    if (!player) return;
    // Pas de personnage chargé (en cours, ou introuvable) : pas de lumière. Une liste vide de maillages éclairés voudrait
    // dire « tous » pour Babylon : les lumières ne sont créées qu'avec le personnage.
    const meshes = player.meshes;
    if (!meshes.length) return;
    if (!this.characterLights.length) {
      for (let i = 0; i < CHARACTER_LAMPS; i++) {
        const light = new PointLight(`lamp-light-${i}`, Vector3.Zero(), this.scene);
        light.intensity = 0;
        light.specular = Color3.Black();
        // Baisse linéaire jusqu'à la portée, comme les halos au sol : les matériaux PBR des personnages diviseraient
        // sinon par le carré de la distance (à 2 ou 3 m d'une lampe, il ne resterait presque rien).
        light.falloffType = Light.FALLOFF_STANDARD;
        light.includedOnlyMeshes = [...meshes];
        this.characterLights.push(light);
      }
      this.litMeshes = null;
    }
    // Personnage chargé (ou changé) : les lumières ne visent que lui ; ses matériaux en acceptent assez.
    // Comparé par identité : un autre modèle (changement de classe) peut avoir autant de maillages.
    if (meshes !== this.litMeshes) {
      this.litMeshes = meshes;
      for (const light of this.characterLights) light.includedOnlyMeshes = [...meshes];
      for (const mesh of meshes) {
        const material = mesh.material as unknown as { maxSimultaneousLights?: number } | null;
        if (material && (material.maxSimultaneousLights ?? 4) < 2 + CHARACTER_LAMPS) material.maxSimultaneousLights = 2 + CHARACTER_LAMPS;
      }
    }
    const p = player.position;
    const near = this.litObjects()
      .map((l) => ({ ...l, d: Math.hypot(l.at.x - p.x, l.at.z - p.z) }))
      .filter((l) => l.d < l.radius * 1.6)
      .sort((a, b) => a.d - b.d);
    this.characterLights.forEach((light, i) => {
      const lamp = near[i];
      if (!lamp) {
        light.intensity = 0;
        return;
      }
      light.position.set(lamp.at.x, lamp.at.y, lamp.at.z);
      light.diffuse = lamp.color;
      light.range = lamp.radius * 1.6;
      light.intensity = LAMP_ON_CHARACTER * strength;
    });
  }

  // Décors allumés (position de la lumière, rayon, couleur), gardés tant que les décors ne changent pas.
  private litCache: { at: { x: number; y: number; z: number }; radius: number; color: Color3 }[] | null = null;
  private litObjects() {
    this.litCache ??= (this.doc?.list().filter((o) => o.light) ?? []).map((o) => ({ at: lampPosition(o), radius: o.light!.radius, color: Color3.FromHexString(o.light!.color) }));
    return this.litCache;
  }

  private disposeCharacterLights() {
    for (const light of this.characterLights) light.dispose();
    this.characterLights = [];
    this.litMeshes = null;
  }

  // Light of the two halves, which moves towards the hours asked; lamps, glows and particles follow.
  private updateLight(dt: number) {
    if (!this.paint || !this.map || !this.groundMaterial) return;
    const at = this.player ? { x: this.player.root.position.x, z: this.player.root.position.z } : this.focus;
    this.skyArena?.update(dt);
    this.flames?.update(dt);
    if (this.skyArena) {
      const asked = this.skyHours ?? LEVEL_HOURS;
      if (!this.lightApplied || Math.abs(asked.dawn - this.hours.dawn) > 1e-3 || Math.abs(asked.dusk - this.hours.dusk) > 1e-3) {
        // Each half moves at a steady pace (at most HOUR_RATE per second), eased at the end.
        const toward = (from: number, to: number) => {
          const step = (to - from) * (1 - Math.exp(-3 * dt));
          return from + Math.sign(step) * Math.min(Math.abs(step), HOUR_RATE * dt);
        };
        this.hours = this.lightApplied ? { dawn: toward(this.hours.dawn, asked.dawn), dusk: toward(this.hours.dusk, asked.dusk) } : { ...asked };
        // The scene is lit by the sunset (its low sun, its long shadows); each half is graded towards its hour.
        if (!this.lightApplied) applySkyArenaLight(this.scene, this.skyLight, this.sun, HOUR_SUNSET, this.skyAxis());
        this.lightApplied = true;
        this.halfGrade.dawn = hourGrade(this.hours.dawn);
        this.halfGrade.dusk = hourGrade(this.hours.dusk);
        this.halfNight = { dawn: darkness(this.hours.dawn), dusk: darkness(this.hours.dusk) };
        this.halfGrade.night = this.halfNight;
        const platform = this.platformShape();
        const from = platform ? platform.radius - STANDS_INSET : 0;
        this.halfGrade.stands = platform ? { from, to: from + STANDS_BLEND, stretch: platform.stretch } : undefined;
        this.skyArena.setHours(this.hours.dawn, this.hours.dusk);
        // The halos of the lamps follow the darkness of their half.
        this.lampsDirty = true;
      }
      // The darkness where one looks (the lamps on one's character, the halos of the spells, the particles).
      this.night = at ? this.nightAt(at.x, at.z) : (this.halfNight.dawn + this.halfNight.dusk) / 2;
    }
    // Lampes les plus proches du point regardé : leur halo au sol, plus fort de nuit. La liste n'est refaite que si les
    // décors ont changé ou si le point regardé a bougé de plus de 2 m.
    const strength = SKY_ARENA_LAMPS_DAY + SKY_ARENA_LAMPS_NIGHT * this.night;
    const moved = at && (!this.lampsAt || Math.hypot(at.x - this.lampsAt.x, at.z - this.lampsAt.z) > 2);
    if (this.lampsStale || moved) {
      this.lampsStale = false;
      if (at) this.lampsAt = { ...at };
      const lit = this.doc?.list().filter((o) => o.light) ?? [];
      if (at) lit.sort((a, b) => Math.hypot(lampPosition(a).x - at.x, lampPosition(a).z - at.z) - Math.hypot(lampPosition(b).x - at.x, lampPosition(b).z - at.z));
      // Nouvelles lampes : leurs halos sont renvoyés au sol ci-dessous (avec leur intensité).
      this.lampsDirty = true;
      this.lamps = lit.slice(0, GROUND_LAMPS).map((o) => {
        const p = lampPosition(o);
        return { x: p.x, z: p.z, radius: o.light!.radius, intensity: 0, color: Color3.FromHexString(o.light!.color), flicker: o.flame ? flamePhase(o) : undefined };
      });
    }
    this.mark("carte·lumière");
    this.updateCharacterLights(strength);
    this.mark("carte·lampes");
    if (this.ambienceEnabled && this.grids) {
      this.ambience ??= new Ambience(this.scene);
      if (this.emittersStale) {
        this.emittersStale = false;
        this.ambience.setSources(this.emitterSources());
      }
      const grids = this.grids;
      this.ambience.update(at, dt, (x, z) => mapHeight(grids, x, z));
    }
    this.mark("carte·particules");
    this.updateTrapdoor(dt);
    this.updateGates(dt);
    this.spectators?.update(dt, this.halfNight.dusk);
    // Fires waver: their glow at every frame, and their halo on the ground with it.
    this.flickerTime += dt;
    for (const flicker of this.flickers.values()) flicker.glow.scaling.setAll(flicker.base * (0.9 + 0.2 * flameFlicker(this.flickerTime, flicker.phase)));
    const wavering = this.lamps.some((lamp) => lamp.flicker !== undefined);
    const spells = this.spellLights.length > 0;
    if (Math.abs(strength - this.lampStrength) > 1e-3 || this.lampsDirty || wavering || spells || this.spellLampsShown) {
      this.lampStrength = strength;
      this.lampsDirty = false;
      this.spellLampsShown = spells;
      // A sky arena: each lamp as strong as its half is dark.
      for (const lamp of this.lamps) {
        const own = SKY_ARENA_LAMPS_DAY + SKY_ARENA_LAMPS_NIGHT * this.nightAt(lamp.x, lamp.z);
        lamp.intensity = 0.55 * own * (lamp.flicker === undefined ? 1 : 0.8 + 0.4 * flameFlicker(this.flickerTime, lamp.flicker));
      }
      // The spells under way, the strongest first, light the ground more where it is dark.
      const glow = (x: number, z: number) => SPELL_GLOW_DAY + (SPELL_GLOW_NIGHT - SPELL_GLOW_DAY) * this.nightAt(x, z);
      const lit = spells
        ? this.spellLights
            .sort(spellsFirst)
            .slice(0, SPELL_LAMPS)
            .map((light) => ({ x: light.x, z: light.z, radius: light.radius, intensity: light.intensity * glow(light.x, light.z), color: light.color }))
        : [];
      // Spells take the places of the farthest lamps of the map, only while they shine.
      const lamps = lit.length ? [...this.lamps.slice(0, GROUND_LAMPS - lit.length), ...lit] : this.lamps;
      this.groundMaterial.setLamps(lamps);
      for (const material of this.glowMaterials.values()) material.alpha = strength;
    }
  }

  // Émetteurs posés sur les décors, dans le monde (gardés tant que les décors ne changent pas).
  private emitterSources(): AmbienceSource[] {
    this.emitterCache ??= (this.doc?.list() ?? []).filter((o) => o.emitter).map((o) => ({ kind: o.emitter!.kind, colors: emitterColors(o.emitter!.color), ...partPosition(o, "emitter") }));
    return this.emitterCache;
  }

  // Characters walking on the sand: each step stirs it and kicks up a few grains (its dust: game/sandDust.ts). In game,
  // the other living characters are given by the game (walkers).
  walkers: { id: string; position: { x: number; y: number; z: number } }[] = [];
  private steps = new Map<string, { last: { x: number; z: number } | null; step: number; speed: number }>();
  private updateSteps(dt: number) {
    const ambience = this.ambience;
    if (!ambience || dt <= 0) return;
    const self = this.player?.root.position ?? this.litCharacter?.position;
    const seen = new Set<string>();
    if (self) this.stepOnSand("self", self, dt, ambience, seen);
    for (const walker of this.walkers) this.stepOnSand(walker.id, walker.position, dt, ambience, seen);
    for (const id of this.steps.keys()) if (!seen.has(id)) this.steps.delete(id);
  }

  private stepOnSand(id: string, p: { x: number; y: number; z: number }, dt: number, ambience: Ambience, seen: Set<string>) {
    seen.add(id);
    let state = this.steps.get(id);
    if (!state) this.steps.set(id, (state = { last: null, step: 0, speed: 0 }));
    const last = state.last;
    state.last = { x: p.x, z: p.z };
    const speed = last ? Math.hypot(p.x - last.x, p.z - last.z) / dt : 0;
    state.speed += (Math.min(speed, 20) - state.speed) * (1 - Math.exp(-6 * dt));
    state.step -= dt;
    if (state.speed <= 0.5 || state.step > 0 || !this.onSand(p.x, p.z)) return;
    state.step = 0.3;
    ambience.emit("sand-print", p.x, p.y + 0.03, p.z);
    ambience.emit("sand-kick", p.x, p.y + 0.05, p.z, 7);
  }

  // Sand under the feet at (x, z): painted there, and not the stairs of the open trapdoor.
  onSand(x: number, z: number): boolean {
    const paint = this.paint;
    const layer = paint?.layers.indexOf("flat-sand") ?? -1;
    return !!paint && layer >= 0 && paint.weightSum(x, z, [layer]) > 127 && this.pitDrop(x, z) === 0;
  }

  get crowdPainted(): boolean {
    return !!this.spectators?.painted;
  }

  // Head of the one who sits in this place given to a viewer (see Spectators.headOf).
  watcherHead(place: number) {
    return this.spectators?.headOf(place) ?? null;
  }

  // A fighter fell: the spectators of a sky arena roar, those of the camp that struck (0 Dawn, 1 Dusk) most of all.
  crowdCheer(camp?: number) {
    this.ambienceAudio?.cheer();
    this.spectators?.cheer(camp);
  }

  // Someone of the first rows, near this point, throws something: from where.
  crowdThrow(x: number, z: number) {
    return this.spectators?.throwFrom(x, z) ?? null;
  }

  // An ability used at the right moment: a short "whoa!".
  crowdGasp(afterWord: boolean) {
    this.ambienceAudio?.gasp(afterWord);
  }

  // Ce que le personnage entend : le brasero le plus proche et son côté vu de la caméra.
  private updateAmbienceAudio() {
    const sound = this.ambienceAudio;
    const p = this.player?.root.position ?? this.litCharacter?.position;
    const camera = this.player?.camera ?? this.listenerCamera;
    if (!p || !camera || !sound) return;
    const right = camera.getDirection(Vector3.Right());
    let brazier = { distance: Infinity, pan: 0 };
    for (const source of this.emitterSources()) {
      if (source.kind !== "embers" && source.kind !== "ashes") continue;
      const dx = source.x - p.x;
      const dz = source.z - p.z;
      const distance = Math.hypot(dx, dz);
      if (distance < brazier.distance) brazier = { distance, pan: distance > 0.5 ? (dx * right.x + dz * right.z) / distance : 0 };
    }
    // Case « Ambiance » décochée : silence.
    sound.update({ brazier, volume: this.ambienceEnabled ? 1 : 0 });
  }

  setAmbience(enabled: boolean) {
    this.ambienceEnabled = enabled;
    this.ambience?.setEnabled(enabled);
  }

  // Met la scène à jour après des modifications du document.
  private sync(changes: Change[]) {
    const touched = new Set(changes.map((c) => c.id));
    const reselect = [...this.selection].filter((id) => !touched.has(id) || this.doc?.get(id));
    const moving = this.lightHandle;
    this.releaseSelection();
    for (const id of touched) {
      this.removeAnchor(id);
      const object = this.doc?.get(id);
      if (object) this.createAnchor(object);
    }
    this.selectIds(reselect);
    // Lumière en cours de déplacement (geste, annuler, rétablir) : la poignée revient sur elle.
    if (moving && this.selection.has(moving.id)) this.moveLight(true, moving.part);
  }

  // Boîtes en fil de fer (collisions, sélection) : une pièce source cachée par sorte, copiée en instances (un appel de
  // dessin par sorte), à la taille de la pièce du catalogue.
  private boxSource(kind: string): Mesh {
    let source = this.boxSources.get(kind);
    if (source) return source;
    source = CreateBox(`box-${kind}`, { size: 1 }, this.scene);
    const material = new StandardMaterial(`box-${kind}-material`, this.scene);
    const color = kind === "selection" ? new Color3(1, 0.9, 0.2) : COLLISION_COLORS[kind.replace("collision-", "") as keyof typeof COLLISION_COLORS];
    material.emissiveColor = color;
    material.diffuseColor = Color3.Black();
    material.specularColor = Color3.Black();
    material.disableLighting = true;
    material.wireframe = true;
    source.material = material;
    source.isPickable = false;
    source.isVisible = false;
    this.boxSources.set(kind, source);
    return source;
  }

  private addBox(anchor: TransformNode, object: MapObject, kind: string) {
    const item = CATALOG_ITEMS.get(object.asset);
    if (!item) return;
    const box = this.boxSource(kind).createInstance(`${kind}-${object.id}`);
    box.isPickable = false;
    box.parent = anchor;
    // Les dimensions du catalogue sont dans le repère où la pièce est affichée (celui de l'ancre).
    box.position.set((item.min[0] + item.max[0]) / 2, (item.min[1] + item.max[1]) / 2, (item.min[2] + item.max[2]) / 2);
    box.scaling.set(Math.max(0.05, item.max[0] - item.min[0]), Math.max(0.05, item.max[1] - item.min[1]), Math.max(0.05, item.max[2] - item.min[2]));
  }

  // Ajoute ou retire les boîtes de collision (choisi pendant le chargement : appliqué à la création des ancres).
  setShowCollisions(show: boolean) {
    if (show === this.showCollisions) return;
    this.showCollisions = show;
    const doc = this.doc;
    if (!doc) return;
    for (const [id, anchor] of this.anchors) {
      if (!show) {
        for (const child of anchor.getChildMeshes(true)) if (child.name.startsWith("collision-")) child.dispose();
        continue;
      }
      const object = doc.get(id);
      if (!object || object.collision === "none") continue;
      const frozen = anchor.isWorldMatrixFrozen;
      if (frozen) freeze(anchor, false);
      this.addBox(anchor, object, `collision-${object.collision}`);
      if (frozen) freeze(anchor, true);
    }
  }

  // --- Sélection ---

  // --- Lumière d'un décor déplacée aux poignées ---

  // Poignée posée sur la lumière du décor « id », tournée comme lui : les flèches suivent ses axes (x de côté, y en haut,
  // z vers l'avant), ceux des champs « Lumière x / Hauteur / Lumière z ».
  private lightHandle: { id: string; part: HandlePart; node: TransformNode; start: Vector3 } | null = null;

  // Poignées sur la lumière (ou l'émetteur, « part ») du décor choisi ; on = false : retour au décor.
  moveLight(on: boolean, part: HandlePart = "light") {
    this.stopMovingLight();
    const object = on && this.selection.size === 1 ? this.doc?.get([...this.selection][0]) : null;
    if (object?.[part]) {
      const node = new TransformNode("map-light-handle", this.scene);
      const at = partPosition(object, part);
      node.position.set(at.x, at.y, at.z);
      node.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), object.ry);
      this.lightHandle = { id: object.id, part, node, start: node.position.clone() };
      // Seules les flèches de déplacement, sur la poignée (le pivot de la sélection ne bouge pas).
      const gizmos = this.gizmos.gizmos;
      gizmos.rotationGizmo!.attachedNode = null;
      gizmos.scaleGizmo!.attachedNode = null;
      this.gizmos.positionGizmoEnabled = true;
      this.gizmos.rotationGizmoEnabled = false;
      this.gizmos.scaleGizmoEnabled = false;
      this.gizmos.attachToNode(node);
    }
    this.onEdit();
  }

  private stopMovingLight() {
    if (!this.lightHandle) return;
    this.lightHandle.node.dispose();
    this.lightHandle = null;
    this.setGizmoMode(this.gizmoMode);
  }

  // Fin d'un geste sur la poignée de la lumière : son décalage dans les axes du décor.
  private endLightDrag(handle: { id: string; part: HandlePart; node: TransformNode; start: Vector3 }) {
    const doc = this.doc;
    const object = doc?.get(handle.id);
    const spot = object?.[handle.part];
    // Un clic sur une flèche sans la bouger n'est pas un geste (la hauteur par défaut, qui suit la taille, reste).
    if (!doc || !object || !spot || Vector3.Distance(handle.node.position, handle.start) < 1e-4) return;
    const dx = handle.node.position.x - object.x;
    const dz = handle.node.position.z - object.z;
    const c = Math.cos(object.ry);
    const s = Math.sin(object.ry);
    // Inverse de lampPosition : monde → axes du décor.
    const x = round(dx * c - dz * s);
    const z = round(dx * s + dz * c);
    const height = round(handle.node.position.y - object.y);
    const moved = { ...spot, x: x || undefined, height, z: z || undefined };
    this.sync(doc.commit(doc.updates([{ ...object, [handle.part]: moved }])));
  }

  private releaseSelection() {
    this.stopMovingLight();
    for (const id of this.selection) {
      const anchor = this.anchors.get(id);
      if (!anchor) continue;
      for (const child of anchor.getChildMeshes(true)) if (child.name.startsWith("selection-")) child.dispose();
      anchor.setParent(this.holder);
      const object = this.doc?.get(id);
      if (object) placeAnchor(anchor, object);
      // A leaf of the trapdoor keeps moving.
      if (!this.sliders.has(id) && !this.lifters.has(id) && !this.winches.has(id)) freeze(anchor, true);
    }
    this.selection.clear();
    this.gizmos.attachToNode(null);
    this.pivot?.dispose();
    this.pivot = null;
  }

  private selectIds(ids: string[]) {
    this.releaseSelection();
    const objects = ids.flatMap((id) => {
      const object = this.doc?.get(id);
      return object && this.anchors.has(id) ? [object] : [];
    });
    if (!objects.length) {
      this.onEdit();
      return;
    }
    // Pivot au centre de la sélection, au niveau du plus bas : les poignées le déplacent ou le tournent, la sélection suit.
    const center = centerOf(objects);
    const pivot = new TransformNode("map-selection", this.scene);
    pivot.position.set(center.x, Math.min(...objects.map((o) => o.y)), center.z);
    pivot.rotationQuaternion = Quaternion.Identity();
    for (const object of objects) {
      const anchor = this.anchors.get(object.id)!;
      freeze(anchor, false);
      anchor.setParent(pivot);
      this.addBox(anchor, object, "selection");
      this.selection.add(object.id);
    }
    this.pivot = pivot;
    this.pivotStart = { position: pivot.position.clone(), rotation: 0 };
    this.gizmos.attachToNode(pivot);
    this.onEdit();
  }

  select(ids: string[]) {
    this.selectIds(ids);
  }

  // Une poignée est tenue : les gestes du clavier attendent qu'elle soit relâchée.
  get busy(): boolean {
    return this.dragging;
  }

  selected(): MapObject[] {
    return [...this.selection].flatMap((id) => this.doc?.get(id) ?? []);
  }

  setGizmoMode(mode: GizmoMode) {
    this.gizmoMode = mode;
    // Déplacer, tourner, agrandir : on quitte la lumière pour revenir au décor.
    if (this.lightHandle) {
      this.stopMovingLight();
      this.onEdit();
      return;
    }
    const position = this.gizmos.gizmos.positionGizmo!;
    const rotation = this.gizmos.gizmos.rotationGizmo!;
    const scale = this.gizmos.gizmos.scaleGizmo!;
    // Les trois poignées restent créées (leurs réglages tiennent) ; seule celle du mode est accrochée.
    position.attachedNode = mode === "position" ? this.pivot : null;
    rotation.attachedNode = mode === "rotation" ? this.pivot : null;
    scale.attachedNode = mode === "scale" ? this.pivot : null;
    this.gizmos.positionGizmoEnabled = mode === "position";
    this.gizmos.rotationGizmoEnabled = mode === "rotation";
    this.gizmos.scaleGizmoEnabled = mode === "scale";
    if (this.pivot) this.gizmos.attachToNode(this.pivot);
  }

  setSnaps(gridStep: number, angleStep: number) {
    this.gridStep = gridStep;
    this.angleStep = angleStep;
    this.gizmos.gizmos.positionGizmo!.snapDistance = gridStep;
    this.gizmos.gizmos.rotationGizmo!.snapDistance = (angleStep * Math.PI) / 180;
  }

  // Fin d'un geste sur une poignée : chaque objet sélectionné prend la place où le pivot l'a emmené.
  private endDrag() {
    if (this.lightHandle) {
      this.endLightDrag(this.lightHandle);
      return;
    }
    const pivot = this.pivot;
    const doc = this.doc;
    if (!pivot || !doc) return;
    const moved = pivot.position.subtract(this.pivotStart.position);
    const turned = Math.abs(Quaternion.Dot(pivot.rotationQuaternion ?? Quaternion.Identity(), Quaternion.Identity())) < 1 - 1e-9;
    const scaled = Math.abs(pivot.scaling.x - 1) > 1e-4;
    // Poignée d'échelle tirée trop loin : la sélection s'est retournée (ou presque effacée) ; le geste est annulé.
    if (pivot.computeWorldMatrix(true).determinant() <= 0 || pivot.scaling.x < 0.05) {
      this.selectIds([...this.selection]);
      return;
    }
    // Un clic sur une poignée sans la bouger n'est pas un geste.
    if (!turned && !scaled && moved.length() < 1e-4) {
      this.selectIds([...this.selection]);
      return;
    }
    const climbed = Math.abs(moved.y) > 1e-4;
    const next: MapObject[] = [];
    for (const id of this.selection) {
      const anchor = this.anchors.get(id);
      const object = doc.get(id);
      if (!anchor || !object) continue;
      // Simple déplacement : l'orientation enregistrée ne change pas (pas de réécriture des angles).
      if (!turned && !scaled) next.push(this.grounded(moved.x, moved.z, !climbed)({ ...object, x: round(object.x + moved.x), y: round(object.y + moved.y), z: round(object.z + moved.z) }));
      else next.push(this.withWorldTransform(object, anchor, !climbed, scaled ? pivot.scaling.x : 1));
    }
    this.sync(doc.commit(doc.updates(next)));
  }

  // État d'un objet d'après la place de son ancre ; posé au sol si demandé (même hauteur au-dessus du sol qu'avant).
  // « heightFactor » : agrandissement de la sélection (la hauteur au-dessus du sol grandit avec elle : un toit reste
  // sur ses murs).
  private withWorldTransform(object: MapObject, anchor: TransformNode, toGround: boolean, heightFactor = 1): MapObject {
    const scaling = new Vector3();
    const rotation = new Quaternion();
    const position = new Vector3();
    anchor.computeWorldMatrix(true).decompose(scaling, rotation, position);
    const euler = rotation.toEulerAngles();
    let y = position.y;
    if (toGround && this.stickToGround && this.grids)
      y = mapHeight(this.grids, position.x, position.z) + (object.y - mapHeight(this.grids, object.x, object.z)) * heightFactor;
    const next: MapObject = {
      ...object,
      x: round(position.x),
      y: round(y),
      z: round(position.z),
      ry: round(wrapAngle(euler.y)),
      scale: Math.max(0.01, round(scaling.x)),
    };
    if (Math.abs(euler.x) > 1e-4) next.rx = round(euler.x);
    else delete next.rx;
    if (Math.abs(euler.z) > 1e-4) next.rz = round(euler.z);
    else delete next.rz;
    return next;
  }

  // --- Clics dans la scène ---

  private onPointer(info: PointerInfo) {
    // Mode jeu : la souris est à la caméra du jeu.
    if (this.player) return;
    const event = info.event as PointerEvent;
    const touch = event.pointerType === "touch";
    // Deux doigts : la caméra seulement (voir onTouch).
    if (touch && this.touchCamera) return;
    // Un doigt n'a pas survolé la scène avant de se poser : le point du sol sous lui est pris à l'appui.
    if (touch && info.type === PointerEventTypes.POINTERDOWN) {
      this.pointerGround = this.groundAtPointer();
      if (this.placing && this.pointerGround) this.moveGhost(this.pointerGround);
    }
    const slop = touch ? TOUCH_SLOP : CLICK_SLOP;
    if (info.type === PointerEventTypes.POINTERMOVE) {
      this.pointerGround = this.groundAtPointer();
      if (this.placing && this.pointerGround) this.moveGhost(this.pointerGround);
      if (this.tool !== "decor") {
        // Bouton relâché sans que la scène l'ait su : le geste s'arrête.
        if (this.sculpting && !(event.buttons & 1)) this.endStroke();
        this.showBrush();
      }
      return;
    }
    if (this.tool !== "decor") {
      if (event.button !== 0) return;
      if (info.type === PointerEventTypes.POINTERDOWN) {
        // Un geste est déjà en cours (Babylon peut signaler deux fois le même appui) : il continue.
        if (this.sculpting || this.pendingTouch !== null) return;
        const pointerId = event.pointerId;
        const invert = event.shiftKey;
        if (!touch) this.startGroundGesture(pointerId, invert);
        else
          this.pendingTouch = window.setTimeout(() => {
            this.pendingTouch = null;
            this.startGroundGesture(pointerId, invert);
          }, TOUCH_DELAY);
      } else if (info.type === PointerEventTypes.POINTERUP) {
        // Toucher bref : le geste part quand même.
        if (this.pendingTouch !== null) {
          this.cancelPendingTouch();
          this.startGroundGesture(event.pointerId, event.shiftKey);
        }
        this.endStroke();
      }
      return;
    }
    if (info.type === PointerEventTypes.POINTERDOWN && event.button === 2) this.rightDown = { x: event.clientX, y: event.clientY };
    if (info.type === PointerEventTypes.POINTERDOWN && event.button === 0) {
      this.pointerDown = { x: event.clientX, y: event.clientY };
      return;
    }
    if (info.type !== PointerEventTypes.POINTERUP || event.button !== 0 || !this.pointerDown) return;
    const moved = Math.hypot(event.clientX - this.pointerDown.x, event.clientY - this.pointerDown.y);
    this.pointerDown = null;
    if (moved > slop || this.dragging) return;
    // Un clic sur une poignée n'est pas un clic dans la scène.
    if (this.gizmoLayer.utilityLayerScene.pick(this.scene.pointerX, this.scene.pointerY)?.hit) return;
    if (this.placing) {
      this.placeHere(event.shiftKey);
      return;
    }
    // Maj + clic, ou la case « ajouter à la sélection ».
    const additive = event.shiftKey || this.addToSelection;
    // Le décor le plus proche sous la souris.
    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (mesh) => mesh.isPickable && !!objectIdOf(mesh));
    const id = pick?.hit && pick.pickedMesh ? objectIdOf(pick.pickedMesh) : null;
    if (!id || !this.doc) {
      if (!additive) this.selectIds([]);
      return;
    }
    // Lumière en cours de déplacement : un clic sur son décor (souvent autour de la lampe) ne la quitte pas.
    if (!additive && this.lightHandle?.id === id) return;
    // Double-clic sur un décor allumé : sa lumière se déplace aux poignées (deux clics simples, sans Maj).
    const last = this.lastClick;
    this.lastClick = additive ? null : { id, time: performance.now() };
    const target = this.doc.get(id);
    if (!additive && last?.id === id && performance.now() - last.time < DOUBLE_CLICK_MS && (target?.light || target?.emitter)) {
      this.lastClick = null;
      this.selectIds([id]);
      this.moveLight(true, target.light ? "light" : "emitter");
      return;
    }
    const ids = this.doc.pickSelection(id, event.altKey);
    if (!additive) {
      this.selectIds(ids);
      return;
    }
    // Maj : ajoute à la sélection, ou retire si tout y est déjà.
    const all = ids.every((i) => this.selection.has(i));
    const next = new Set(this.selection);
    for (const i of ids) {
      if (all) next.delete(i);
      else next.add(i);
    }
    this.selectIds([...next]);
  }

  private lastClick: { id: string; time: number } | null = null;

  private startGroundGesture(pointerId: number, invert: boolean) {
    const at = this.groundAtPointer();
    if (at) this.startSculpt(at, pointerId, invert);
  }

  private cancelPendingTouch() {
    if (this.pendingTouch === null) return;
    window.clearTimeout(this.pendingTouch);
    this.pendingTouch = null;
  }

  // --- Écran tactile ---
  // Un doigt : l'outil (modeler, choisir ou poser un décor), et en mode Décors, glisser fait regarder autour.
  // Deux doigts : glisser déplace la caméra au-dessus du sol, pincer avance ou recule, tourner fait pivoter la vue.
  private onTouch = (event: PointerEvent) => {
    if (event.pointerType !== "touch" || this.player) return;
    const point = { x: event.clientX, y: event.clientY };
    if (event.type === "pointerdown") {
      this.touches.set(event.pointerId, point);
      if (this.touches.size === 2) {
        // Le premier doigt ne peint pas et ne choisit rien : le geste devient celui de la caméra.
        this.touchCamera = true;
        this.endStroke();
        this.pointerDown = null;
        this.lastClick = null;
      }
      return;
    }
    const last = this.touches.get(event.pointerId);
    if (!last) return;
    if (event.type === "pointermove") {
      if (this.touches.size >= 2) this.moveTouchCamera(event.pointerId, point);
      else if (!this.touchCamera && this.tool === "decor" && !this.dragging) this.lookBy(point.x - last.x, point.y - last.y);
      this.touches.set(event.pointerId, point);
      return;
    }
    this.touches.delete(event.pointerId);
    if (!this.touches.size) this.touchCamera = false;
  };

  // Regarder autour : on tire la vue (le monde suit le doigt).
  private lookBy(dx: number, dy: number) {
    const rotation = this.camera.rotation;
    rotation.y -= dx * TOUCH_LOOK;
    rotation.x = Math.max(-1.5, Math.min(1.5, rotation.x - dy * TOUCH_LOOK));
  }

  private moveTouchCamera(id: number, point: { x: number; y: number }) {
    const [a, b] = [...this.touches.entries()];
    const before = [a[1], b[1]];
    const after = [a[0] === id ? point : a[1], b[0] === id ? point : b[1]];
    const mid = (p: { x: number; y: number }[]) => ({ x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 });
    const spread = (p: { x: number; y: number }[]) => Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y);
    const angle = (p: { x: number; y: number }[]) => Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x);
    const camera = this.camera;
    // Mètres par pixel au niveau du sol sous la caméra : le geste suit le doigt, de près comme de haut.
    const ground = this.grids ? mapHeight(this.grids, camera.position.x, camera.position.z) : 0;
    const height = Math.max(3, camera.position.y - ground);
    const canvas = this.engine.getRenderingCanvas();
    const meters = (2 * height * Math.tan(camera.fov / 2)) / Math.max(1, canvas?.clientHeight ?? 1);
    const m0 = mid(before);
    const m1 = mid(after);
    const yaw = camera.rotation.y;
    const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const forward = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    camera.position.addInPlace(right.scaleInPlace(-(m1.x - m0.x) * meters)).addInPlace(forward.scaleInPlace((m1.y - m0.y) * meters));
    camera.position.addInPlace(camera.getDirection(Vector3.Forward()).scaleInPlace((spread(after) - spread(before)) * meters * 2));
    let turn = angle(after) - angle(before);
    if (turn > Math.PI) turn -= 2 * Math.PI;
    if (turn < -Math.PI) turn += 2 * Math.PI;
    camera.rotation.y -= turn;
    const floor = this.grids ? mapHeight(this.grids, camera.position.x, camera.position.z) + 1 : -Infinity;
    if (camera.position.y < floor) camera.position.y = floor;
  }

  private groundAtPointer(): { x: number; z: number } | null {
    if (!this.grids) return null;
    const ray = this.scene.createPickingRay(this.scene.pointerX, this.scene.pointerY, Matrix.Identity(), this.camera);
    return groundUnderRay(this.grids, ray.origin, ray.direction);
  }

  private snap(value: number): number {
    return this.gridStep > 0 ? Math.round(value / this.gridStep) * this.gridStep : value;
  }

  // --- Pose de décors depuis le catalogue ---

  startPlacing(asset: string) {
    this.stopPlacing();
    // Pendant la pose, rien n'est choisi : un clic pose, il ne déplace pas la sélection.
    this.selectIds([]);
    const ghost = this.createVisual(asset, "map-ghost");
    if (!ghost) return;
    const ghostMeshes = ghost.getChildMeshes(false);
    for (const mesh of ghostMeshes) mesh.isPickable = false;
    // Son ombre montre où il touchera le sol.
    this.shadows.cast(ghostMeshes);
    this.placing = { asset, ghost, ry: 0 };
    const at = this.pointerGround ?? this.focus;
    if (at) this.moveGhost(at);
    else ghost.setEnabled(false);
    this.onEdit();
  }

  stopPlacing() {
    if (!this.placing) return;
    this.placing.ghost.dispose();
    this.placing = null;
    this.onEdit();
  }

  // Tourne le décor à poser (pas d'angle choisi, ou 15°).
  turnGhost(direction: 1 | -1) {
    if (!this.placing) return;
    this.placing.ry = wrapAngle(this.placing.ry + direction * (((this.angleStep || 15) * Math.PI) / 180));
    this.placing.ghost.rotation.y = this.placing.ry;
  }

  private moveGhost(at: { x: number; z: number }) {
    const placing = this.placing;
    if (!placing || !this.grids) return;
    const x = this.snap(at.x);
    const z = this.snap(at.z);
    placing.ghost.setEnabled(true);
    placing.ghost.position.set(x, mapHeight(this.grids, x, z), z);
    placing.ghost.rotation.y = placing.ry;
    placing.ghost.scaling.setAll(this.placeScale);
  }

  // Pose le décor sous la souris ; Maj : une seule pose, puis retour à la sélection du décor posé.
  private placeHere(once: boolean) {
    const placing = this.placing;
    const doc = this.doc;
    if (!placing || !doc || !this.pointerGround || !this.grids) return;
    const x = this.snap(this.pointerGround.x);
    const z = this.snap(this.pointerGround.z);
    const item = CATALOG_ITEMS.get(placing.asset);
    const object: MapObject = {
      id: doc.newId(),
      asset: placing.asset,
      x: round(x),
      y: round(mapHeight(this.grids, x, z)),
      z: round(z),
      ry: round(placing.ry),
      scale: round(this.placeScale),
      collision: (item?.collision ?? "both") as MapCollision,
    };
    this.sync(doc.commit([{ id: object.id, before: null, after: object }]));
    if (once) {
      this.stopPlacing();
      this.selectIds([object.id]);
    }
  }

  // --- Gestes sur la sélection ---

  private edit(next: MapObject[]) {
    if (!this.doc) return;
    this.sync(this.doc.commit(this.doc.updates(next)));
  }

  editSelected(change: (object: MapObject) => MapObject) {
    this.edit(this.selected().map((o) => change({ ...o })));
  }

  // Agrandit la sélection autour de son centre (positions, hauteur au-dessus du sol et tailles), comme la poignée.
  scaleSelection(factor: number) {
    const grids = this.grids;
    const objects = this.selected();
    if (!grids || !objects.length) return;
    const center = centerOf(objects);
    this.edit(
      objects.map((o) => {
        const x = center.x + (o.x - center.x) * factor;
        const z = center.z + (o.z - center.z) * factor;
        const y = mapHeight(grids, x, z) + (o.y - mapHeight(grids, o.x, o.z)) * factor;
        return { ...o, x: round(x), y: round(y), z: round(z), scale: Math.max(0.01, round(o.scale * factor)) };
      }),
    );
  }

  // Remet les objets sélectionnés au sol (leur point d'origine sur le relief).
  dropToGround() {
    const grids = this.grids;
    if (!grids) return;
    this.editSelected((o) => ({ ...o, y: round(mapHeight(grids, o.x, o.z)) }));
  }

  deleteSelection() {
    if (!this.doc || !this.selection.size) return;
    const ids = [...this.selection];
    this.releaseSelection();
    this.sync(this.doc.commit(this.doc.removals(ids)));
  }

  // Lie les objets sélectionnés en un groupe (ils se choisiront ensemble), ou les délie.
  link() {
    if (!this.doc || this.selection.size < 2) return;
    const group = this.doc.newGroup();
    this.editSelected((o) => ({ ...o, group }));
  }

  unlink() {
    this.editSelected((o) => {
      delete o.group;
      return o;
    });
  }

  // Objets déplacés de (dx, dz) posés sur le sol (même hauteur au-dessus du sol qu'avant le déplacement).
  private grounded(dx: number, dz: number, enabled = true) {
    return (object: MapObject): MapObject => {
      const grids = this.grids;
      if (!grids || !this.stickToGround || !enabled) return object;
      const above = object.y - mapHeight(grids, object.x - dx, object.z - dz);
      return { ...object, y: round(mapHeight(grids, object.x, object.z) + above) };
    };
  }

  duplicate() {
    const doc = this.doc;
    const sources = this.selected();
    if (!doc || !sources.length) return;
    const copies = doc.copies(sources, DUPLICATE_OFFSET, DUPLICATE_OFFSET, this.grounded(DUPLICATE_OFFSET, DUPLICATE_OFFSET));
    this.releaseSelection();
    this.sync(doc.commit(copies.map((c) => ({ id: c.id, before: null, after: c }))));
    this.selectIds(copies.map((c) => c.id));
  }

  copy() {
    this.clipboard = this.selected().map((o) => ({ ...o }));
    this.onEdit();
  }

  // Colle sous la souris (ou au point regardé) : le centre de ce qui a été copié y vient.
  paste() {
    const doc = this.doc;
    const at = this.pointerGround ?? this.focus;
    if (!doc || !this.clipboard.length || !at) return;
    const center = centerOf(this.clipboard);
    const dx = this.snap(at.x) - center.x;
    const dz = this.snap(at.z) - center.z;
    const copies = doc.copies(this.clipboard, dx, dz, this.grounded(dx, dz));
    this.releaseSelection();
    this.sync(doc.commit(copies.map((c) => ({ id: c.id, before: null, after: c }))));
    this.selectIds(copies.map((c) => c.id));
  }

  undo() {
    this.endStroke();
    if (!this.doc) return;
    this.sync(this.doc.undo());
  }

  redo() {
    this.endStroke();
    if (!this.doc) return;
    this.sync(this.doc.redo());
  }

  editState(): EditState {
    const doc = this.doc;
    return {
      selection: this.selected(),
      dirty: doc?.dirty ?? false,
      canUndo: doc?.canUndo ?? false,
      canRedo: doc?.canRedo ?? false,
      placing: this.placing?.asset ?? null,
      clipboard: this.clipboard.length,
      starts: this.starts,
      soundMix: this.soundMix,
      moving: this.lightHandle?.part ?? null,
    };
  }

  // Carte à enregistrer : la carte chargée avec les objets édités.
  mapToSave(): GameMap | null {
    if (!this.map || !this.doc) return null;
    const objects = this.doc.list();
    const heights = this.reliefEdited ? this.heightsData() : this.map.heights;
    if (heights === null) return null;
    const saved: GameMap = { ...this.map, heights, objects };
    saved.starts = this.starts;
    if (Object.keys(this.soundMix).length) saved.soundMix = this.soundMix;
    else delete saved.soundMix;
    // Géométrie de jeu (serveur et client) : boîtes des décors, dessus des décors praticables.
    saved.play = this.playData(objects);
    return saved;
  }

  // Ce que le jeu sait des décors (voir MapPlay) : la boîte de ceux qui bloquent, à la taille du catalogue, et le dessus de
  // ceux qui se marchent, relevé par des rayons jetés vers le bas sur leurs formes (une case de 1 / WALK_RESOLUTION m).
  private playData(objects: MapObject[]): MapPlay {
    const play: MapPlay = { boxes: [], walk: [] };
    for (const o of objects) {
      const box = CATALOG_ITEMS.get(o.asset);
      if (!box) continue;
      const s = o.scale;
      if (o.walkable) {
        const meshes = (this.anchors.get(o.id)?.getChildMeshes(false) ?? []).filter((m) => m.metadata?.objectId);
        // Sans ses formes (pièce pas encore chargée), le décor disparaîtrait des données de jeu : on n'enregistre pas.
        if (!meshes.length) throw new Error(`décor praticable « ${o.asset} » pas encore chargé, réessayez dans un instant`);
        // Emprise au sol : coins de la boîte tournée.
        const cos = Math.cos(o.ry);
        const sin = Math.sin(o.ry);
        const corners = [
          [box.min[0], box.min[2]],
          [box.max[0], box.min[2]],
          [box.min[0], box.max[2]],
          [box.max[0], box.max[2]],
        ].map(([lx, lz]) => [o.x + lx * s * cos + lz * s * sin, o.z - lx * s * sin + lz * s * cos]);
        const cell = 1 / WALK_RESOLUTION;
        const x0 = Math.floor(Math.min(...corners.map((c) => c[0])) / cell) * cell;
        const z0 = Math.floor(Math.min(...corners.map((c) => c[1])) / cell) * cell;
        const width = Math.ceil((Math.max(...corners.map((c) => c[0])) - x0) / cell);
        const depth = Math.ceil((Math.max(...corners.map((c) => c[1])) - z0) / cell);
        const top = o.y + box.max[1] * s + 1;
        const heights = new Int16Array(width * depth).fill(WALK_NONE);
        const ray = new Ray(Vector3.Zero(), Vector3.Down(), 400);
        for (let j = 0; j < depth; j++)
          for (let i = 0; i < width; i++) {
            ray.origin.set(x0 + (i + 0.5) * cell, top, z0 + (j + 0.5) * cell);
            const hit = ray.intersectsMeshes(meshes)[0];
            if (hit) heights[j * width + i] = Math.round((top - hit.distance) * 100);
          }
        play.walk.push({ x: x0, z: z0, width, depth, heights: encodeBase64(new Uint8Array(heights.buffer)) });
        continue;
      }
      play.boxes.push(...decorBoxes(o, (asset) => CATALOG_ITEMS.get(asset)));
    }
    return play;
  }

  // Point regardé : le sol au centre de l'écran, recalculé seulement quand la caméra bouge.
  private tick() {
    // Luminosité des décors : quelques images après l'arrivée du tampon de couleur (le temps que le moteur ait dessiné la
    // pièce avec lui), son matériau est préparé de nouveau ; plus tôt, l'affichage garderait l'ancienne préparation, sans
    // la couleur.
    for (const [source, frames] of this.shadedSources) {
      if (frames > 0) {
        this.shadedSources.set(source, frames - 1);
        continue;
      }
      (source as unknown as { _markSubMeshesAsAttributesDirty(): void })._markSubMeshesAsAttributesDirty();
      this.shadedSources.delete(source);
    }
    if (this.startsStale && !this.sculpting) this.drawStarts();
    this.updateLight(Math.min(this.engine.getDeltaTime() / 1000, 0.1));
    // Ombres refaites seulement quand elles changent, sauf en mode jeu (personnages animés).
    this.shadows.setOnDemand(!this.player);
    if (this.player) {
      // La zone ombrée suit le personnage.
      this.shadows.update(this.shadowFocus.copyFrom(this.player.root.position));
      this.player.step(Math.min(this.engine.getDeltaTime() / 1000, 0.1));
      this.updateAmbienceAudio();
      this.updateSteps(Math.min(this.engine.getDeltaTime() / 1000, 0.1));
      // Le point affiché suit le personnage.
      this.focus = { x: this.player.root.position.x, z: this.player.root.position.z };
      return;
    }
    const camera = this.camera;
    const moved = !camera.position.equalsWithEpsilon(this.lastCamera.position, 1e-3) || !camera.rotation.equalsWithEpsilon(this.lastCamera.rotation, 1e-4);
    if (moved && this.grids) {
      this.lastCamera.position.copyFrom(camera.position);
      this.lastCamera.rotation.copyFrom(camera.rotation);
      this.focus = groundUnderRay(this.grids, camera.position, camera.getDirection(Vector3.Forward())) ?? this.focus;
    }
    this.sculptStep();
    if (this.reliefChanged) {
      this.reliefChanged = false;
      this.refreshRelief();
      // Le point regardé et le cercle du pinceau suivent le nouveau sol.
      this.lastCamera.position.set(NaN, NaN, NaN);
      this.showBrush();
    }
    // La zone ombrée suit le point regardé, sauf sur la plateforme de l'arène, ombrée en entier (voir applySkyGround).
    if (this.focus && this.grids) this.shadows.update(this.shadowFocus.set(this.focus.x, mapHeight(this.grids, this.focus.x, this.focus.z), this.focus.z));
  }
  private lastCamera = { position: new Vector3(NaN, NaN, NaN), rotation: new Vector3(NaN, NaN, NaN) };

  // --- Mode jeu ---

  get playing(): boolean {
    return !!this.player;
  }

  // Un personnage du jeu (classe et camp) apparaît au point regardé, tourné comme la caméra libre ; la caméra du jeu le
  // suit. onExit : Échap ; onLoaded : personnage affiché (ou introuvable).
  // Renvoie faux si la carte n'est pas prête.
  startPlay(classId: string, camp: number, onExit: () => void, onLoaded: (ok: boolean) => void): boolean {
    const grids = this.grids;
    const map = this.map;
    const canvas = this.engine.getRenderingCanvas();
    if (this.player || !grids || !map || !this.doc || !canvas) return false;
    this.endStroke();
    this.stopPlacing();
    this.selectIds([]);
    this.groundMaterial?.setBrush(0, 0, 0, 0);
    this.camera.detachControl();
    if (!this.characters) {
      this.characters = new CharacterAssets(this.scene);
      this.characters.shadows = this.shadows;
    }
    const half = map.size / 2;
    const at = this.focus ?? { x: 0, z: 0 };
    const look = this.camera.getDirection(Vector3.Forward());
    const start = { x: Math.max(-half, Math.min(half, at.x)), z: Math.max(-half, Math.min(half, at.z)), facing: Math.atan2(look.x, look.z) };
    // Décors praticables : leurs formes, touchées par des rayons (le dessous des pieds, devant soi).
    const walkable = this.doc.list().flatMap((o) => (o.walkable ? (this.anchors.get(o.id)?.getChildMeshes(false) ?? []) : [])).filter((m) => m.metadata?.objectId);
    const ray = new Ray(Vector3.Zero(), Vector3.Down(), 1);
    const cast = (x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number) => {
      ray.origin.set(x, y, z);
      ray.direction.set(dx, dy, dz);
      ray.length = length;
      return ray.intersectsMeshes(walkable);
    };
    const world = {
      height: (x: number, z: number) => mapHeight(grids, x, z) - this.pitDrop(x, z),
      obstacles: [] as readonly WalkObstacle[],
      half,
      surface: (x: number, z: number, top: number) => {
        if (!walkable.length) return null;
        const hit = cast(x, top, z, 0, -1, 0, 200)[0];
        return hit ? top - hit.distance : null;
      },
      // Un mur : une paroi presque verticale (une rampe ou le dessus d'une marche, qui regarde vers le haut, se monte).
      hits: (x: number, y: number, z: number, dx: number, dz: number, length: number) =>
        walkable.length > 0 && cast(x, y, z, dx, 0, dz, length).some((hit) => Math.abs(hit.getNormal(true)?.y ?? 0) < WALL_NORMAL_Y),
    };
    // The trapdoor, once open, adds its own obstacles to those of the decors.
    // So do the gates of the pens, until they are all the way up.
    const bounds = (asset: string) => CATALOG_ITEMS.get(asset);
    const decorObstacles = walkObstacles(this.doc.list(), bounds);
    const gateObstacles = walkObstacles(this.doc.list(), bounds, true);
    Object.defineProperty(world, "obstacles", {
      get: () => [...decorObstacles, ...(this.gatesTravel === 1 ? [] : gateObstacles), ...(this.trapState() === "shut" ? [] : this.pitObstacles())],
    });
    // In play, what the sand buries is not drawn (see updateTrapdoor).
    this.trapApplied = -1;
    this.player = new MapPlayer(this.scene, canvas, this.characters, classId, camp, start, world, onExit, onLoaded);
    // Sons d'ambiance (le clic sur « Jouer » autorise le son).
    audio.unlock();
    this.steps.clear();
    this.ambienceAudio = new AmbienceAudio(audio.output);
    this.ambienceAudio.setMix(this.soundMix);
    this.scene.activeCamera = this.player.camera;
    // Les zones de préparation sont invisibles en jeu.
    for (const ring of this.startRings) ring.setEnabled(false);
    return true;
  }

  // Retour à l'édition : la caméra libre reprend là où était celle du jeu.
  stopPlay() {
    const player = this.player;
    if (!player) return;
    this.player = null;
    this.trapApplied = -1;
    const camera = player.camera;
    this.camera.position.copyFrom(camera.globalPosition);
    this.camera.setTarget(player.root.position.clone());
    this.scene.activeCamera = this.camera;
    this.disposeCharacterLights();
    this.ambienceAudio?.dispose();
    this.ambienceAudio = null;
    player.dispose();
    for (const ring of this.startRings) ring.setEnabled(true);
    this.camera.attachControl(true);
    this.setCameraKeys(true);
    this.lastCamera.position.set(NaN, NaN, NaN);
  }

  stats(): MapStats {
    const focus = this.focus && this.grids ? { ...this.focus, height: mapHeight(this.grids, this.focus.x, this.focus.z) } : null;
    return {
      fps: this.engine.getFps(),
      drawCalls: this.instrumentation?.drawCallsCounter.current ?? 0,
      activeMeshes: this.scene.getActiveMeshes().length,
      objects: this.doc?.size ?? 0,
      focus,
    };
  }

  dispose() {
    this.skyArena?.dispose();
    this.stopHalfLight?.();
    this.flames?.dispose();
    this.trapSand?.dispose();
    this.spectators?.dispose();
    this.stopGlow?.();
    this.dressing?.dispose();
    this.drapes?.dispose();
    this.awnings?.dispose();
    this.stone?.dispose();
    this.carvings?.dispose();
    this.disposed = true;
    this.trapChain?.stop();
    this.gatesChain?.stop();
    if (this.viewer) {
      this.ambience?.dispose();
      this.ambienceAudio?.dispose();
      this.disposeCharacterLights();
      this.groundMaterial?.dispose();
      for (const mesh of this.detachedTemplates) mesh.dispose(false, true);
      this.detachedTemplates = [];
      this.camera.dispose();
      return;
    }
    this.player?.dispose();
    this.ambienceAudio?.dispose();
    this.ambience?.dispose();
    this.engine.getRenderingCanvas()?.removeEventListener("contextmenu", this.onContextMenu);
    this.engine.getRenderingCanvas()?.removeEventListener("pointerleave", this.onPointerLeave);
    for (const type of TOUCH_EVENTS) this.engine.getRenderingCanvas()?.removeEventListener(type, this.onTouch, true);
    this.cancelPendingTouch();
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    window.removeEventListener("resize", this.resize);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("pointerup", this.onWindowPointerUp);
    this.groundMaterial?.dispose();
    this.shadows.dispose();
    for (const mesh of this.detachedTemplates) mesh.dispose(false, true);
    this.detachedTemplates = [];
    // GizmoManager libère aussi les couches qu'on lui a données.
    this.gizmos.dispose();
    this.instrumentation?.dispose();
    this.engine.dispose();
  }
}

// Part de l'empreinte de la carte due aux zones de préparation et aux volumes de l'ambiance.
export function settingsKey(map: GameMap): string {
  return JSON.stringify(map.starts) + JSON.stringify(map.soundMix ?? {});
}

function placeAnchor(anchor: TransformNode, object: MapObject) {
  anchor.position.set(object.x, object.y, object.z);
  anchor.rotationQuaternion = null;
  anchor.rotation.set(object.rx ?? 0, object.ry, object.rz ?? 0);
  anchor.scaling.setAll(object.scale);
}

// The wall around the sand of a sky arena.
const TRACK_WALL = /\/Mur_Piste_/;

// Décor haut qui coupe la vue : estompé quand il cache le personnage (voir buildFaders).
// Decors faded together: those of a group, or one alone.
function faderKey(object: MapObject): string {
  return object.group ?? object.id;
}

function fades(object: MapObject): boolean {
  // A gate that is hauled up shows and hides its own parts as it moves: it never fades.
  if (object.lift) return false;
  if (object.collision !== "sight" && object.collision !== "both") return false;
  const item = CATALOG_ITEMS.get(object.asset);
  return !!item && (item.max[1] - item.min[1]) * object.scale >= FADE_MIN_HEIGHT;
}

// Halo of a golden flame: more orange than the flame, or its sum with the sand turns yellow.
const HALO_TONES: Record<string, string> = { "#ffa52e": "#ff7a1a" };

// Fusion du décor en jeu (voir decorMerge) ; ?nomerge dans l'adresse la désactive, pour comparer.
const MERGE_DECOR = typeof window === "undefined" || !new URLSearchParams(window.location.search).has("nomerge");

// Téléphone et tablette : les petits décors (cailloux, plantes…) ne projettent pas d'ombre.
// Leur ombre ne se voit presque pas, mais chacun redessinait la carte d'ombres : près de la moitié des dessins de chaque
// image sur iPhone (mesuré le 2026-11-30 : 195 dessins pour les ombres, 185 pour la scène).
const MIN_CASTER_HEIGHT = IS_TOUCH ? 0.8 : 0;

function castsShadow(anchor: TransformNode): boolean {
  if (MIN_CASTER_HEIGHT <= 0) return true;
  anchor.computeWorldMatrix(true);
  const { min, max } = anchor.getHierarchyBoundingVectors(true);
  return max.y - min.y >= MIN_CASTER_HEIGHT;
}

// Fige (ou libère) les matrices d'une ancre et de tout ce qu'elle porte.
function freeze(anchor: TransformNode, frozen: boolean) {
  for (const node of [anchor, ...anchor.getDescendants(false)] as TransformNode[]) {
    if (frozen) node.freezeWorldMatrix?.();
    else node.unfreezeWorldMatrix?.();
  }
}

function objectIdOf(mesh: AbstractMesh): string | null {
  return (mesh.metadata as { objectId?: string } | null)?.objectId ?? null;
}

// Angle ramené entre -π et π.
export function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

// Premier point où un rayon passe sous le relief : pas de 1 m jusqu'à 1 km, puis affiné par dichotomie.
function groundUnderRay(grids: MapGrids, origin: Vector3, direction: Vector3): { x: number; z: number } | null {
  const above = (t: number) => origin.y + direction.y * t - mapHeight(grids, origin.x + direction.x * t, origin.z + direction.z * t);
  if (above(0) < 0) return null;
  let previous = 0;
  for (let t = 1; t < 1000; t += 1) {
    if (above(t) > 0) {
      previous = t;
      continue;
    }
    let low = previous;
    let high = t;
    for (let i = 0; i < 12; i++) {
      const middle = (low + high) / 2;
      if (above(middle) > 0) low = middle;
      else high = middle;
    }
    return { x: origin.x + direction.x * high, z: origin.z + direction.z * high };
  }
  return null;
}

