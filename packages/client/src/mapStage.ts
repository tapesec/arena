import type { Camera } from "@babylonjs/core/Cameras/camera";
import { IS_TOUCH, LOW_POWER } from "./touch";
import { HideablePieces, mergeStaticDecor, type HideablePiece, type MergeItem } from "./decorMerge";
import { mapDecorLibraries, mapDecorPath } from "./mapAssets";
import { zoneCounterpart } from "./zonePlants";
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
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Axis } from "@babylonjs/core/Maths/math.axis";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { Geometry } from "@babylonjs/core/Meshes/geometry";
// Instances légères (végétation dispersée) : ajoute thinInstanceSetBuffer aux maillages.
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { BOSS_FLINCH_EVERY, BossModel, type BossPose } from "./game/bossModel";
import { BossIntro } from "./game/bossIntro";
import { KrakenSpouts } from "./game/krakenSpout";
import { UtilityLayerRenderer } from "@babylonjs/core/Rendering/utilityLayerRenderer";
import { Scene } from "@babylonjs/core/scene";
import { GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF/glTFFileLoader";
import { registerBuiltInLoaders } from "@babylonjs/loaders/dynamic";
import { ARENA, BOSS_INTRO_SECONDS, BOLT_GAP, BOLTS_PER_VOLLEY, bossFacing, BOSS_HEIGHT_MAX, BOSS_HEIGHT_MIN, CLASSES, CONTROL_RULES, terrainHeight, SOUND_MIX_KEYS, MAP_ZONE, WALK_NONE, WALK_RESOLUTION, decodeBase64, encodeBase64, type MapPlay, type MapMusic, type MapSoundMix, type MapEmitterKind, decodeGrids, encodeHeights, type MapStart, type MapControl, normalizeControl, controlFrame, controlZoneAt, mapHeight, NO_WATER, type ScatterRule, type GameMap, type MapCollision, type MapGrids, type MapObject } from "@arena/shared";
import catalogJson from "./mapCatalog.json";
import { assetUrl } from "./assets";
import { createLights, createSky, GROUND_TEXTURES } from "./game/environment";
import { GROUND_LAMPS, GROUND_PAINT_TEXTURES, GroundPaintMaterial, type GroundLamp } from "./game/groundPaintMaterial";
import { GroundPaintGrid, unionRect, type Brush, type PaintPatch, type PaintRect } from "./groundPaint";
import { rimScatterItems, scatter } from "./scatter";
import { HeightGrid, MAX_HEIGHT, type HeightPatch, type HeightRect, type SculptBrush } from "./terrainSculpt";
import { centerOf, MapDocument, round, type Change, type MapDraft } from "./mapEditing";
import { CharacterAssets } from "./game/characterAssets";
import { applyBankLight, BANK, bankAt, computeBanks } from "./bankLighting";
import { HOUR_SUNSET, LEVEL_HOURS, applySkyArenaLight, darkness, hourGrade, type SkyHours } from "./game/skyHour";
import { type ArenaAwnings, createArenaAwnings, isPaintedAwning } from "./game/arenaAwnings";
import { type ArenaCarvings, createArenaCarvings, isCarved, isCarving, keptByCarving } from "./game/arenaCarvings";
import { type ArenaStone, createArenaStone, stoneTurn } from "./game/arenaStone";
import { type ArenaDrapes, createArenaDrapes, PAINTED_DRAPES } from "./game/arenaDrapes";
import { enableHalfLight, type HalfGrade } from "./game/halfLight";
import type { SpellLight } from "./game/spellLights";
import { Ambience, type AmbienceSource } from "./ambience";
import { digRiverBed, riverField, type RiverField } from "./riverWater";
import { createArenaDressing, type ArenaDressing } from "./game/arenaDressing";
import { BANK_ASSETS, bankProps, paintBanks, shoreDistance, waterCells } from "./riverBanks";
import { extendPaint, nearestEdge, RIM_WIDTH, rimHeight, rimPaintWeight, rimProps, rimWet, type RimEdge, type RimPaint } from "./mapRim";
import { AmbienceAudio, BankMusic } from "./ambienceAudio";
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
import { paintPath, pathProps, type PathPoint, type PathStyle } from "./pathTrace";
import { CreateLines } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";

// Onglet « Carte » de animation-lab.html : l'arène (packages/shared/src/maps/arene.json) en 3D, avec une
// caméra libre, l'aperçu du brouillard de guerre à rayon réglable, un compteur de charge, et l'édition des décors :
// sélection (Maj + clic pour en ajouter), poignées de déplacement et de rotation, pose depuis le catalogue, copier-coller,
// duplication, suppression, groupes, annuler et rétablir, collisions affichées, enregistrement ; et la peinture du sol
// (mode « Sol » : pinceau de textures).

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
// Volume d'un pas dans l'eau (réglette « Pas dans l'eau » : multiplicateur).
const WADE_VOLUME = 0.5;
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
// Repères des zones de contrôle dans l'éditeur : A (côté de l'Aube), B (centre), C (côté du Crépuscule).
export const CONTROL_COLORS = [Color3.FromHexString("#ffc845"), Color3.FromHexString("#e8e8e8"), Color3.FromHexString("#a874ff")];
// Rayon du cercle de prise montré autour de chaque stèle (proposition du croquis, à régler en jeu).
const CONTROL_CAPTURE_PREVIEW = 8;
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

// Herbe autour d'une carte sans texture de fond connue : taille d'une répétition (m), comme dans le jeu.
const GRASS_TILE = 8;
// Bande d'herbe plate autour de la carte, jusqu'à l'horizon.
const MARGIN = 700;
// Brouillard de guerre : rayon par défaut (celui du jeu), bornes du réglage, et assombrissement hors de la vue.
export const FOG_DEFAULT = 35;
export const FOG_MIN = 10;
export const FOG_MAX = 150;
const FOG_DARKNESS = 0.55;
// Résolution de la carte du brouillard (pixels pour toute la carte).
const FOG_RESOLUTION = 512;
// Déplacement du point regardé (m) au-delà duquel le voile est redessiné.
const FOG_REDRAW = 1;
// Caméra libre : vitesse de base (m par image à 60 i/s environ) et multiplicateur avec Maj.
const CAMERA_SPEED = 0.6;
const CAMERA_BOOST = 4;
// Un clic : le pointeur a bougé de moins de tant de pixels entre l'appui et le relâchement (au-delà : la caméra tourne).
const CLICK_SLOP = 5;
// Écran tactile : un doigt bouge davantage qu'une souris pendant un appui.
const TOUCH_SLOP = 12;
// Doigt posé en peinture, relief ou gomme : le geste attend ce délai (ms), le temps qu'un deuxième doigt se pose pour
// déplacer la caméra sans marquer le sol.
const TOUCH_DELAY = 120;
// Gestes tactiles de la caméra : radians par pixel pour regarder autour.
const TOUCH_LOOK = 0.004;
// Décalage des copies faites par « Dupliquer » (m).
const DUPLICATE_OFFSET = 2;
// Maps the editor can open: the arena (by default), the training arena of the tutorial (?carte=entrainement) and the
// small arena of the 3v3 format (?carte=arene3v3). Each has its file in packages/shared/src/maps.
export const EDITABLE_MAPS = { arene: "Arène", entrainement: "Entraînement", arene3v3: "Arène 3v3" } as const;
export type EditableMap = keyof typeof EDITABLE_MAPS;
const askedMap = new URLSearchParams(window.location.search).get("carte") ?? "";
export const EDITED_MAP: EditableMap = Object.hasOwn(EDITABLE_MAPS, askedMap) ? (askedMap as EditableMap) : "arene";
// Brouillon d'édition gardé dans le navigateur, un par carte.
export const DRAFT_KEY = EDITED_MAP === "arene" ? "arena.mapDraft" : `arena.mapDraft.${EDITED_MAP}`;
export const MAP_FILE = `/__dev-file/${EDITED_MAP}`;

export interface MapStats {
  fps: number;
  drawCalls: number;
  activeMeshes: number;
  objects: number;
  // Touffes de végétation dispersée affichées.
  scattered: number;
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
  // Niveau de l'eau (m ; NO_WATER ou moins : pas d'eau).
  waterLevel: number;
  scatter: ScatterRule[];
  // Zones de préparation des deux équipes.
  starts: MapStart[];
  // Zones de contrôle et leurs stèles.
  control: MapControl;
  // Musiques des rives.
  music: MapMusic;
  // Volumes de l'ambiance sonore.
  soundMix: MapSoundMix;
  // Mode Chemin : points du tracé en cours.
  pathPoints: number;
  // Lumière ou émetteur du décor choisi déplacé aux poignées (double-clic sur un décor allumé), ou null.
  moving: HandlePart | null;
}

export type GizmoMode = "position" | "rotation" | "scale";
// Outil de la souris : les décors (choisir, poser) ou la peinture du sol.
export type MapTool = "decor" | "paint" | "relief" | "path" | "erase";
// Geste annulable sur le sol : peinture ou relief.
type GroundPatch =
  | { kind: "paint"; patch: PaintPatch }
  | { kind: "relief"; patch: HeightPatch }
  | { kind: "water"; before: number; after: number }
  | { kind: "scatter"; before: ScatterRule[]; after: ScatterRule[] }
  | { kind: "starts"; before: MapStart[]; after: MapStart[] }
  | { kind: "control"; before: MapControl; after: MapControl }
  | { kind: "music"; before: MapMusic; after: MapMusic }
  | { kind: "soundMix"; before: MapSoundMix; after: MapSoundMix };
// Pinceau de relief par défaut.
export const DEFAULT_SCULPT: SculptBrush = { mode: "raise", radius: 4, hardness: 0.3, strength: 0.5 };
// Pinceau par défaut, et bornes de son rayon (m).
export const DEFAULT_BRUSH: Brush = { layer: 2, radius: 2, hardness: 0.5, strength: 1 };
export const BRUSH_MIN = 0.25;
export const BRUSH_MAX = 20;
// Écart entre deux touches du pinceau le long d'un trait (part du rayon).
const BRUSH_SPACING = 0.25;

// Essai des zones de contrôle : teinte du sol et des herbes selon le camp qui tient la zone (l'Aube, le Crépuscule,
// neutre), plantes de chaque camp.
const ZONE_TINTS: [number, number, number][] = [
  [1.1, 1.03, 0.82],
  [0.68, 0.66, 0.86],
  [1, 1, 1],
];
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
// Bank of a map without banks (a sky arena), for the particles: that of none of them.
const NO_BANK = -2;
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
  private fogTexture: DynamicTexture | null = null;
  private fogMesh: Mesh | null = null;
  private instrumentation: SceneInstrumentation | null;
  private disposed = false;
  fogRadius = FOG_DEFAULT;
  fogEnabled = true;
  private fogDrawn = { x: NaN, z: NaN, radius: NaN, enabled: true };
  focus: { x: number; z: number } | null = null;

  // Édition.
  doc: MapDocument | null = null;
  // Peinture du sol : poids, matériau, pinceau, trait en cours (poids au départ, cases touchées, dernier point).
  private paint: GroundPaintGrid | null = null;
  private groundMaterial: GroundPaintMaterial | null = null;
  private paintChanged = false;
  // Numéro de la peinture (0 : celle du fichier) et dernière peinture encodée, pour ne l'encoder qu'une fois par état.
  private paintRevision = 0;
  private encoded: { revision: number; data: string } | null = null;
  tool: MapTool = "decor";
  brush: Brush = { ...DEFAULT_BRUSH };
  // Gomme : peint la couche de fond (la première).
  erasing = false;
  private stroke: { start: [Uint8Array, Uint8Array]; rect: PaintRect | null; last: { x: number; z: number } } | null = null;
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
  // Lumière des rives (voir bankLighting.ts) : rive de chaque case du sol, part de nuit actuelle (0 : l'Aube, 1 : le
  // Crépuscule), à recalculer quand la peinture change.
  private banks: Uint8Array | null = null;
  private banksStale = true;
  night = 0;
  bankLighting = true;
  // Part de nuit imposée (tutoriel : la nuit du Crépuscule tombe sur l'arène d'entraînement), null : celle des rives.
  forcedNight: number | null = null;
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
  // Particules d'ambiance des rives (pollen, papillons, lucioles, brume…), autour du point regardé.
  private ambience: Ambience | null = null;
  ambienceEnabled = true;
  // Émetteurs des décors à renvoyer à l'ambiance (décors changés).
  private emittersStale = true;
  private emitterCache: AmbienceSource[] | null = null;
  // Sons d'ambiance du mode jeu, et l'eau peinte qu'il entend (rivière).
  private ambienceAudio: AmbienceAudio | null = null;
  private bankMusic: BankMusic | null = null;
  private hearWater: ((x: number, z: number) => boolean) | null = null;
  private riverDistance = Infinity;
  private riverCheck = 0;
  private heardNight = 0;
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
    // Brume de l'horizon du jeu : coupée par défaut dans l'éditeur, pour voir toute la carte.
    this.setHaze(false);
    this.camera = new UniversalCamera("map-camera", new Vector3(0, 70, -120), this.scene);
    // Vue d'ensemble de l'arène (150 m), depuis le sud.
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
      if (this.bossHandle) this.followBoss();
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
    if (event.button === 0 && (this.stroke || this.sculpting || this.erasingDecor)) this.endStroke();
  };
  private onBlur = () => {
    this.setCameraKeys(true);
    this.endStroke();
  };

  setShadows(enabled: boolean) {
    this.sun.shadowEnabled = enabled;
    this.refreshTemplates();
  }

  setHaze(enabled: boolean) {
    this.scene.fogMode = enabled ? Scene.FOGMODE_LINEAR : Scene.FOGMODE_NONE;
    this.refreshTemplates();
  }

  // Pièces sources sorties de la scène (voir loadTemplates) : un réglage global (brume, ombres, lumières…) ne marque que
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
    if (event.key === "Escape" && event.type === "keydown") this.releaseBoss();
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
    // Copie : le niveau de l'eau se règle dans l'éditeur.
    map = { ...map };
    this.starts = draft?.starts ?? map.starts ?? [];
    if (draft?.starts) this.startsEdited = true;
    this.control = normalizeControl(draft?.control ?? map.control);
    if (draft?.control) this.controlEdited = true;
    this.music = draft?.music ?? map.music ?? {};
    if (draft?.music) this.musicEdited = true;
    this.soundMix = draft?.soundMix ?? map.soundMix ?? {};
    if (draft?.soundMix) this.soundMixEdited = true;
    this.scatterRules = draft?.scatter ?? map.scatter ?? [];
    if (draft?.scatter) this.scatterEdited = true;
    if (draft?.waterLevel !== undefined) {
      map.waterLevel = draft.waterLevel;
      this.waterEdited = true;
    }
    // Relief repris d'un brouillon : il diffère du fichier, le brouillon suivant doit le garder.
    const grids = decodeGrids(draft?.heights ? { ...map, heights: draft.heights } : map);
    if (draft?.heights) this.reliefRevision = 1;
    this.heightGrid = new HeightGrid(map.size, grids.heights);
    this.grids = grids;
    this.map = map;
    this.paint = await GroundPaintGrid.fromMap(map.size, draft?.paint ? { ...map.paint, data: draft.paint } : map.paint);
    if (this.disposed) return;
    // Peinture reprise d'un brouillon : elle diffère du fichier, le brouillon suivant doit la garder.
    if (draft?.paint) this.paintRevision = 1;
    if (map.skyArena) {
      // Nothing around the map: no surroundings to compute, and the usual sky gives way to the split one.
      this.rimEnabled = false;
      this.rimStale = false;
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
    }
    this.buildGround(map, grids);
    this.buildWater(map);
    if (!this.viewer && !map.skyArena) this.buildFog(map, grids);
    await this.loadTemplates();
    if (this.disposed) return;
    // Brouillon repris : la carte en cours d'édition, marquée comme non enregistrée (l'historique d'annulation, lui, ne
    // survit pas au rechargement).
    const objects = draft?.objects ?? map.objects;
    this.doc = new MapDocument(objects, !!draft, (patch, side) => this.applyPatch(patch as GroundPatch, side));
    for (const object of objects) this.createAnchor(object);
    this.rebuildScatter();
    if (!this.viewer) this.drawStarts();
    // In game the starts are not drawn: the ground of a sky arena is cut and shaded here.
    else if (this.skyArena) this.applySkyGround();
    // Camps des zones reçus pendant le chargement (contrôle de zones) : appliqués maintenant que tout est là.
    if (this.zoneOwners.some((owner) => owner !== null)) this.previewZones(this.zoneOwners);
    if (map.skyArena) {
      const supports = (piece: RegExp) => objects.filter((object) => piece.test(object.asset)).map((object) => ({ key: faderKey(object), x: object.x, z: object.z }));
      this.dressing = createArenaDressing(this.scene, supports(TRACK_WALL), supports(/\/Gradin_/));
    }
    if (this.viewer && MERGE_DECOR) this.mergeDecor();
    // The stands of a sky arena fill with spectators.
    if (map.skyArena) {
      this.spectators = new Spectators(this.scene, objects);
      // Light around the flames, the crystals and the spells: on computers only.
      if (this.viewer && !IS_TOUCH) this.stopGlow = lightArena(this.scene, this.haloSpots());
    }
    this.onEdit();
  }

  // En jeu : le décor qui ne bouge ni ne change jamais est fusionné (voir decorMerge). Restent à part : les décors
  // praticables (ponts), ceux qui bougent (trappe, grilles, treuils) et les plantes qui changent avec le camp qui tient
  // leur zone (voir previewZones). Those that fade in front of the character are merged too, tagged by their fader
  // (see buildFaders): their triangles are hidden in the merged decor while their transparent copy stands in.
  // A sky arena, small and all of it in view, is merged in one piece per material (no squares).
  private hideable: HideablePieces | null = null;
  private mergeDecor() {
    const items: MergeItem[] = [];
    for (const object of this.doc?.list() ?? []) {
      if (object.walkable || object.slide || object.pit || object.lift || object.winch) continue;
      if (zoneCounterpart(object.asset, 0, object.id) || zoneCounterpart(object.asset, 1, object.id)) continue;
      const anchor = this.anchors.get(object.id);
      if (!anchor?.isEnabled()) continue;
      // A drape hung on the wall of the track fades with it.
      const bearer = /\/Drape_/.test(object.asset) ? this.wallBehind(object) : object;
      const tag = bearer && fades(bearer) ? faderKey(bearer) : undefined;
      items.push({ meshes: anchor.getChildMeshes(false), x: object.x, z: object.z, color: decorColor(object.shade ?? 1, object.tint), castsShadow: this.casts(anchor, object), tag, shift: this.stone ? (material) => stoneTurn(object.id, material) : undefined, colorOf: (material) => (isCarving(material) ? decorColor(object.shade ?? 1, undefined) : undefined) });
    }
    // The dressing of a sky arena, each part with the wall or the seats that carry it.
    for (const { key, mesh } of this.dressing?.parts ?? []) items.push({ meshes: [mesh], x: 0, z: 0, color: [1, 1, 1], castsShadow: false, tag: key || undefined });
    const { merged, casters, hideable } = mergeStaticDecor(this.scene, items, this.skyArena ? Infinity : undefined);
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
  // 90 Mo, la carte graphique a la sienne) est libérée : seul l'éditeur en a besoin (relief, déplacements). Les plantes
  // échangées au changement de camp d'une zone se créent en copies légères, sans relire ces données.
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

  // En jeu, à chaque image : décors refaits si besoin (rivière, couronne, touffes), lumière des rives, lampes, particules
  // d'ambiance autour du point regardé (focus, donné par le jeu).
  // Sol sous les pieds pour les bruits de pas : pavés et dalles, terre (chemins, sable, terre battue, pont), eau, ou
  // herbe (le reste), d'après la couche de peinture la plus présente.
  groundKind(x: number, z: number): "stone" | "dirt" | "water" | "grass" {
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
    // L'eau : seulement les pieds dedans (sur la berge peinte qui la dépasse, la terre).
    if (/water/.test(best)) return this.waterSurface(x, z) > terrainHeight(x, z) + 0.05 ? "water" : "dirt";
    if (/paving|stone|flagstone/.test(best)) return "stone";
    if (/path|earth|dirt|sand/.test(best)) return "dirt";
    return "grass";
  }

  // --- Son en jeu ---

  // Caméra du jeu (côté gauche ou droit des sources entendues) ; le personnage entendu est litCharacter.
  listenerCamera: Camera | null = null;

  // Sons d'ambiance, pas dans l'eau et musique des rives autour de son personnage (le jeu les lance à la préparation).
  // Vrai une fois lancés (faux tant que la carte n'est pas chargée : à redemander).
  startAudio(): boolean {
    if (this.ambienceAudio) return true;
    if (!this.paint) return false;
    const paint = this.paint;
    const layer = paint.layers.indexOf("flat-water");
    this.hearWater = (x, z) => layer >= 0 && paint.weightSum(x, z, [layer]) > 127;
    this.riverDistance = Infinity;
    this.riverCheck = 0;
    this.heardNight = this.night;
    this.wading.clear();
    this.ambienceAudio = new AmbienceAudio(audio.output, !!this.map?.skyArena);
    this.bankMusic = new BankMusic(audio.musicOutput, this.music);
    this.ambienceAudio.setMix(this.soundMix);
    this.bankMusic.setMix(this.soundMix);
    return true;
  }

  // Finale annoncée : la musique des rives s'arrête (la musique de la finale la remplace jusqu'à la fin de la partie).
  stopMusic() {
    this.bankMusic?.dispose();
    this.bankMusic = null;
  }

  // La musique des rives reprend (fin du combat contre le Kraken, hors finale), si les sons de la carte tournent.
  resumeMusic() {
    if (this.bankMusic || !this.ambienceAudio) return;
    this.bankMusic = new BankMusic(audio.musicOutput, this.music);
    this.bankMusic.setMix(this.soundMix);
  }

  // Combat en cours : la musique des rives monte (les coups et les sorts la couvriraient).
  setMusicCombat(combat: boolean) {
    this.bankMusic?.setCombat(combat);
  }

  // --- Zones de contrôle : végétation et lumière selon le camp qui tient chaque zone ---

  // Camp qui tient chaque zone (0 : l'Aube, 1 : le Crépuscule, null : neutre). Trois zones séparées par deux droites
  // perpendiculaires à l'axe qui relie les deux départs (limites : MapControl.cuts).
  private zoneOwners: (0 | 1 | null)[] = [null, null, null];
  private scatterSpots = new Map<Mesh, Float32Array>();
  private zoneSwaps = new Map<string, { asset: string; node: TransformNode }>();

  private zoneFrame() {
    return controlFrame(this.starts, this.control);
  }

  zoneAt(x: number, z: number): number {
    return controlZoneAt(this.zoneFrame(), x, z);
  }

  // Zone de contrôle d'un point de la carte, ou -1 hors de la carte.
  controlZoneOf(point: { x: number; z: number }): number {
    const half = (this.map?.size ?? 0) / 2;
    if (Math.abs(point.x) > half || Math.abs(point.z) > half) return -1;
    return this.zoneAt(point.x, point.z);
  }

  // La végétation de chaque zone suit le camp qui la tient (sol teinté, herbes et fleurs teintées, plantes posées
  // remplacées par celles de l'autre camp), et la lumière aussi (voir updateBanks). En jeu : à chaque changement de camp
  // d'une zone ; dans l'éditeur : l'aperçu « Essai : zones prises ».
  previewZones(owners: (0 | 1 | null)[]) {
    this.zoneOwners = [...owners];
    // A sky arena has no zones: its floor is painted whole (see arenaFloor.ts).
    if (this.skyArena) return;
    const f = this.zoneFrame();
    if (!f) return;
    const tints = this.zoneOwners.map((owner) => ZONE_TINTS[owner === null ? 2 : owner]);
    const zones = { axis: [f.ax, f.az, f.ux, f.uz] as [number, number, number, number], cuts: f.cuts, blend: 4, tints };
    this.groundMaterial?.setZones(zones);
    this.rimGround?.setZones(zones);
    // Herbes et fleurs dispersées : une couleur par touffe, celle de sa zone.
    for (const [mesh, spots] of this.scatterSpots) {
      if (mesh.isDisposed()) {
        this.scatterSpots.delete(mesh);
        continue;
      }
      const count = spots.length / 2;
      const colors = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        const t = tints[this.zoneAt(spots[i * 2], spots[i * 2 + 1])];
        colors.set([t[0], t[1], t[2], 1], i * 4);
      }
      mesh.thinInstanceSetBuffer("color", colors, 4);
    }
    // Plantes posées : leur équivalent dans le camp qui tient la zone.
    for (const object of this.doc?.list() ?? []) {
      const owner = this.zoneOwners[this.zoneAt(object.x, object.z)];
      const target = owner === null ? null : zoneCounterpart(object.asset, owner, object.id);
      const anchor = this.anchors.get(object.id);
      const swap = this.zoneSwaps.get(object.id);
      if (!target) {
        anchor?.setEnabled(true);
        swap?.node.setEnabled(false);
        continue;
      }
      if (!swap || swap.asset !== target) {
        swap?.node.dispose();
        const node = this.createVisual(target, `${object.id}-zone`, object.shade ?? 1, object.tint);
        if (!node) continue;
        node.parent = this.holder;
        placeAnchor(node, object);
        const meshes = node.getChildMeshes(false);
        for (const mesh of meshes) mesh.isPickable = false;
        // Ombres portées et reçues, comme la plante qu'elle remplace (voir createAnchor).
        this.shadows.cast(meshes);
        for (const mesh of meshes) {
          const source = mesh instanceof InstancedMesh ? mesh.sourceMesh : mesh;
          if (!source.receiveShadows) source.receiveShadows = true;
        }
        freeze(node, true);
        this.zoneSwaps.set(object.id, { asset: target, node });
      }
      anchor?.setEnabled(false);
      this.zoneSwaps.get(object.id)!.node.setEnabled(true);
    }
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
      // Décor caché (plante remplacée par celle du camp qui tient la zone) : rien à estomper, ses copies de fondu
      // disparaissent avec lui.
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
          ...fader.merged.map((piece) => this.ghostOf(piece.source, piece.world, `${fader.key}-${piece.source.name}`, fader.shades, this.skyArena ? piece : undefined)),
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

  get riverReady(): boolean {
    return !this.riverStale && !!this.banks;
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
    if (this.scatterStale) this.rebuildScatter();
    if (!this.fadersBuilt && this.doc && this.templatesReady) {
      this.fadersBuilt = true;
      this.buildFaders();
    }
    if (this.riverStale && this.banks && !this.banksStale) this.rebuildRiver();
    if (this.rimStale && this.banks && !this.banksStale && !this.riverStale && this.templatesReady) {
      this.rebuildRim();
      // Sol de la couronne recréé : il reprend la teinte des zones prises.
      if (this.zoneOwners.some((owner) => owner !== null)) this.previewZones(this.zoneOwners);
    }
    this.mark("rives·préparation");
    this.updateBanks(Math.min(dt, 0.1));
    if (this.ambienceAudio) {
      this.updateAmbienceAudio(Math.min(dt, 0.1));
      this.mark("rives·sons");
      this.updateWading(Math.min(dt, 0.1));
      this.mark("rives·eau");
    }
  }

  // Surface de l'eau en (x, z) : rivière peinte ou plan d'eau de la carte (-Infinity : pas d'eau).
  waterAt(x: number, z: number): number {
    const level = this.map && this.map.waterLevel > NO_WATER ? this.map.waterLevel : -Infinity;
    return Math.max(this.waterSurface(x, z), level);
  }

  // Point dans l'eau (assez profonde pour y faire jaillir une colonne), pas sur la berge ni sur un ponton : le relief en
  // cours d'édition, et le dessus des décors praticables de la carte publiée (ARENA : un ponton ajouté ou retiré dans le
  // brouillon n'y est pas encore ; ce n'est qu'un aperçu).
  private inWater(x: number, z: number): boolean {
    const ground = Math.max(this.grids ? mapHeight(this.grids, x, z) : 0, ARENA.walkTop(x, z) ?? -Infinity);
    return this.waterSurface(x, z) > ground + 0.3;
  }

  // De l'eau (inWater) au point et à r mètres de lui dans les quatre directions.
  private waterAround(x: number, z: number, r: number): boolean {
    return [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dz]) => this.inWater(x + dx, z + dz));
  }

  // Décors chargés (ou en échec) : une pièce absente ne viendra plus.
  get propsLoaded(): boolean {
    return this.templatesReady;
  }

  // Place libre sur l'eau pour un objet de rayon radius (les nénuphars du Kraken) : de l'eau tout autour (ni berge ni
  // ponton), et l'emprise au sol d'aucun décor de la carte (barque, ponton…) à moins de radius. Mesuré sur les décors
  // affichés, seulement pour quelques essais (le parcours des décors proches coûte).
  openWater(x: number, z: number, radius: number): boolean {
    if (!this.waterAround(x, z, radius)) return false;
    for (const anchor of this.anchors.values()) {
      const p = anchor.position;
      // Décors loin du point : écartés sans mesurer (le plus grand fait une trentaine de mètres).
      if (Math.abs(p.x - x) > 40 || Math.abs(p.z - z) > 40) continue;
      const box = this.footprint(anchor);
      const dx = Math.max(box.minX - x, 0, x - box.maxX);
      const dz = Math.max(box.minZ - z, 0, z - box.maxZ);
      if (Math.hypot(dx, dz) < radius) return false;
    }
    return true;
  }

  // Emprise au sol d'un décor (boîte de toute sa hiérarchie), gardée tant que sa matrice ne change pas (updateFlag : un
  // décor déplacé dans l'éditeur la recalcule ; un décor remplacé a une nouvelle ancre).
  private footprints = new WeakMap<TransformNode, { flag: number; minX: number; maxX: number; minZ: number; maxZ: number }>();

  private footprint(anchor: TransformNode) {
    const flag = anchor.computeWorldMatrix().updateFlag;
    let box = this.footprints.get(anchor);
    if (!box || box.flag !== flag) {
      const { min, max } = anchor.getHierarchyBoundingVectors(true);
      box = { flag, minX: min.x, maxX: max.x, minZ: min.z, maxZ: max.z };
      this.footprints.set(anchor, box);
    }
    return box;
  }

  // Une pièce de décor posée par le jeu (les nénuphars du Kraken), hors de la carte : null si sa bibliothèque n'est pas
  // chargée. À libérer par l'appelant (dispose).
  spawnProp(asset: string): TransformNode | null {
    const anchor = this.createVisual(asset, `prop-${asset}`);
    for (const mesh of anchor?.getChildMeshes(false) ?? []) mesh.isPickable = false;
    return anchor;
  }

  // Particules d'eau lancées par le jeu (le Kraken) : ronds, écume, gerbes (voir ambience.ts), si l'ambiance est active.
  emitWater(name: string, x: number, y: number, z: number, count = 1, scale = 1) {
    this.ambience?.emit(name, x, y, z, count, scale);
  }

  // Bank at a ground position (BANK.aube when the banks are not computed yet).
  bankAtPosition(x: number, z: number): number {
    return this.banks && this.map ? bankAt(this.banks, this.map.size, x, z) : BANK.aube;
  }

  // Surface où poser ce qui flotte au-dessus du sol (marques des sorts, brouillard de guerre) : le sol, ou l'eau qui le
  // recouvre.
  surfaceAt(x: number, z: number): number {
    // En jeu, le sol des règles (tablier du pont compris) ; dans l'éditeur, le relief en cours d'édition.
    const ground = this.viewer ? terrainHeight(x, z) : this.grids ? mapHeight(this.grids, x, z) : 0;
    return Math.max(ground, this.waterSurface(x, z));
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
    if (map.skyArena) this.groundMaterial.setHalfGrade(this.halfGrade);
    ground.material = this.groundMaterial.material;

    // Sol plat autour de la carte (quatre bandes, sans recouvrir la carte), au niveau moyen de son bord ; remplacé par la
    // couronne hors-jeu quand elle est construite.
    if (map.skyArena) return;
    const outsideMaterial = new StandardMaterial("map-outside-material", this.scene);
    // Texture de fond de la carte (première couche de la peinture), comme le sol qui la borde.
    const background = GROUND_PAINT_TEXTURES[paint.layers[0]] ?? { file: GROUND_TEXTURES.grass, tile: GRASS_TILE };
    outsideMaterial.diffuseTexture = this.tiled(background.file, (size + MARGIN * 2) / background.tile);
    outsideMaterial.specularColor = Color3.Black();
    const full = size + MARGIN * 2;
    const bands: [number, number, number, number][] = [
      [0, (size + MARGIN) / 2, full, MARGIN],
      [0, -(size + MARGIN) / 2, full, MARGIN],
      [(size + MARGIN) / 2, 0, MARGIN, size],
      [-(size + MARGIN) / 2, 0, MARGIN, size],
    ];
    const edge = edgeHeight(grids, size);
    for (const [x, z, width, height] of bands) {
      const band = CreateGround("map-outside", { width, height, subdivisions: 1 }, this.scene);
      band.position.set(x, edge, z);
      band.material = outsideMaterial;
      band.isPickable = false;
      this.outsideBands.push(band);
    }
  }
  private outsideBands: Mesh[] = [];
  // Sky and underside of a sky arena (GameMap.skyArena), null on the other maps.
  private skyArena: SkyArenaScenery | null = null;

  // --- Couronne hors-jeu (voir mapRim.ts) ---

  rimEnabled = true;
  private rimStale = true;
  private rimMeshes: Mesh[] = [];
  private rimTrees: TransformNode[] = [];
  private rimWater: Mesh | null = null;
  private rimWaterMaterial: StandardMaterial | null = null;
  // Sol de la couronne : le matériau de la carte sur la peinture prolongée (voir extendPaint).
  private rimGround: GroundPaintMaterial | null = null;
  private rimGroundSide = 0;
  private rimPaint: RimPaint | null = null;
  private rimScatter: Mesh[] = [];
  private rimContext: { edge: RimEdge; half: number; seed: number } | null = null;

  setRim(enabled: boolean) {
    if (this.skyArena) return;
    this.rimEnabled = enabled;
    for (const mesh of this.rimMeshes) mesh.setEnabled(enabled);
    for (const tree of this.rimTrees) tree.setEnabled(enabled);
    this.rimWater?.setEnabled(enabled);
    for (const mesh of this.rimScatter) mesh.setEnabled(enabled);
    for (const band of this.outsideBands) band.setEnabled(!enabled || !this.rimMeshes.length);
  }

  // Bord de la carte vu de la couronne : hauteur, part d'eau (sur 8 m de bord), rive.
  private rimEdge(): RimEdge | null {
    const grids = this.grids;
    const paint = this.paint;
    const map = this.map;
    const banks = this.banks;
    if (!grids || !paint || !map || !banks) return null;
    const half = map.size / 2;
    const water = [paint.layers.indexOf("flat-water")].filter((i) => i >= 0);
    const inside = (v: number) => Math.max(-half + 0.3, Math.min(half - 0.3, v));
    const onEdge = (v: number) => Math.max(-half, Math.min(half, v));
    const wetCache = new Map<number, number>();
    const pathCache = new Map<number, { share: number; layer: number }>();
    // Couches des chemins (pas la terre battue des bordures : elle se fond dans le sol de la couronne).
    const pathLayers = ["flat-paving", "flat-stone", "flat-path"].map((id) => paint.layers.indexOf(id)).filter((i) => i >= 0);
    return {
      // Hauteur exactement au bord (celle des sommets du bord de la carte : pas de marche au raccord).
      height: (cx, cz) => mapHeight(grids, onEdge(cx), onEdge(cz)),
      wet: (cx, cz) => {
        if (!water.length) return 0;
        // Gardée par point du bord (au quart de mètre) : la couronne la redemande des dizaines de milliers de fois.
        const key = Math.round(cx * 4) * 100000 + Math.round(cz * 4);
        const known = wetCache.get(key);
        if (known !== undefined) return known;
        // Part d'eau peinte le long du bord (dans le sens du bord), moyenne pondérée sur ±4 m : elle passe en douceur de 0
        // à 1 au bord de la rivière (berges en pente, pas en marches).
        const alongX = Math.abs(Math.abs(cz) - half) < 1e-3;
        let wet = 0;
        let total = 0;
        for (let k = -4; k <= 4; k += 0.5) {
          const x = inside(alongX ? cx + k : cx);
          const z = inside(alongX ? cz : cz + k);
          const weight = 1 - Math.abs(k) / 4.5;
          wet += weight * Math.min(1, paint.weightSum(x, z, water) / 200);
          total += weight;
        }
        const value = Math.min(1, Math.max(0, (wet / total - 0.15) / 0.6));
        wetCache.set(key, value);
        return value;
      },
      path: (cx, cz) => {
        const key = Math.round(cx * 4) * 100000 + Math.round(cz * 4);
        const known = pathCache.get(key);
        if (known) return known;
        // Comme l'eau : moyenne pondérée le long du bord sur ±3 m, et couche la plus présente.
        const alongX = Math.abs(Math.abs(cz) - half) < 1e-3;
        const sums = pathLayers.map(() => 0);
        let total = 0;
        for (let k = -3; k <= 3; k += 0.5) {
          const x = inside(alongX ? cx + k : cx);
          const z = inside(alongX ? cz : cz + k);
          const weight = 1 - Math.abs(k) / 3.5;
          pathLayers.forEach((layer, i) => (sums[i] += weight * Math.min(1, paint.weightSum(x, z, [layer]) / 200)));
          total += weight;
        }
        const best = sums.indexOf(Math.max(...sums, 0));
        let share = best >= 0 ? Math.min(1, Math.max(0, (sums.reduce((a, b) => a + b, 0) / total - 0.15) / 0.5)) : 0;
        // Seuls les passages étroits continuent : une place pavée qui touche le bord (le pavé encore là à 6 m de chaque
        // côté) ne se prolonge pas dans la forêt.
        if (share > 0) {
          const covered = (k: number) => {
            const x = inside(alongX ? cx + k : cx);
            const z = inside(alongX ? cz : cz + k);
            return paint.weightSum(x, z, pathLayers) > 127 ? 1 : 0;
          };
          const wide = covered(-6) + covered(6) + covered(-8) + covered(8);
          share *= Math.max(0, 1 - wide / 2);
        }
        const value = { share, layer: best >= 0 && share > 0 ? pathLayers[best] : -1 };
        pathCache.set(key, value);
        return value;
      },
      bank: (cx, cz) => {
        // Au bord même, la rive de la terre la plus proche en rentrant un peu dans la carte.
        for (const step of [0.5, 3, 6, 10]) {
          const b = bankAt(banks, map.size, inside(cx - Math.sign(cx) * step * (Math.abs(cx) >= half - 1e-3 ? 1 : 0)), inside(cz - Math.sign(cz) * step * (Math.abs(cz) >= half - 1e-3 ? 1 : 0)));
          if (b !== BANK.water) return b;
        }
        return BANK.aube;
      },
    };
  }

  // Sol et forêt de la couronne (refaits à la demande ; pas enregistrés dans la carte).
  private rebuildRim() {
    this.rimStale = false;
    if (this.skyArena) return;
    // Bandes seules : leur matériau (la peinture prolongée) est gardé et mis à jour.
    for (const mesh of this.rimMeshes) mesh.dispose();
    this.rimWater?.dispose();
    this.rimWater = null;
    this.rimContext = null;
    for (const mesh of this.rimScatter) mesh.dispose();
    this.rimScatter = [];
    for (const tree of this.rimTrees) tree.dispose(false, false);
    this.rimMeshes = [];
    this.rimTrees = [];
    const edge = this.rimEdge();
    const map = this.map;
    if (!edge || !map) return;
    const half = map.size / 2;
    const seed = 4242;
    const W = RIM_WIDTH;
    // Peinture de la carte prolongée sur toute la couronne, dans le même matériau que le sol de la carte.
    const paint = this.paint;
    if (paint) {
      this.rimPaint = extendPaint(paint.mix, map.size, paint.layers, W, edge, seed);
      if (this.rimGround && this.rimGroundSide === this.rimPaint.side) this.rimGround.updateMix(this.rimPaint.mix);
      else {
        this.rimGround?.dispose();
        this.rimGround = new GroundPaintMaterial(this.scene, this.rimPaint.size, this.rimPaint.side, paint.layers, this.rimPaint.mix);
        this.rimGroundSide = this.rimPaint.side;
      }
    }
    // Quatre bandes (nord, sud, est, ouest).
    const bands: [number, number, number, number][] = [
      [0, half + W / 2, map.size + 2 * W, W],
      [0, -half - W / 2, map.size + 2 * W, W],
      [half + W / 2, 0, W, map.size],
      [-half - W / 2, 0, W, map.size],
    ];
    for (const [bx, bz, width, height] of bands) {
      // Un sommet par mètre sur les deux axes : alignés sur ceux de la carte et d'une bande à l'autre (pas de fente).
      const mesh = CreateGround("map-rim", { width, height, subdivisionsX: width, subdivisionsY: height, updatable: true }, this.scene);
      mesh.position.set(bx, 0, bz);
      const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
      for (let i = 0; i < positions.length; i += 3) positions[i + 1] = rimHeight(positions[i] + bx, positions[i + 2] + bz, half, edge, seed);
      mesh.setVerticesData(VertexBuffer.PositionKind, positions);
      const normals: number[] = [];
      VertexData.ComputeNormals(positions, mesh.getIndices(), normals);
      mesh.setVerticesData(VertexBuffer.NormalKind, normals);
      mesh.refreshBoundingInfo();
      if (this.rimGround) mesh.material = this.rimGround.material;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      this.rimMeshes.push(mesh);
    }
    let n = 0;
    const waterLayer = paint?.layers.indexOf("flat-water") ?? -1;
    // En jeu, sur téléphone et dans Safari : un arbre de la couronne sur deux (chaque copie est recalculée et renvoyée à la
    // carte graphique à chaque image ; mesuré le 2026-12-06 : 183 copies examinées par image, la moitié du tri des objets).
    const thin = this.viewer && LOW_POWER;
    let index = 0;
    for (const prop of rimProps(half, edge, seed)) {
      if (thin && index++ % 2 === 1) continue;
      // Pas sous une eau peinte prolongée (un plan d'eau qui touche le bord sans que la rivière sorte).
      if (this.rimPaint && waterLayer >= 0 && rimPaintWeight(this.rimPaint, prop.x, prop.z, [waterLayer]) > 4) continue;
      const anchor = this.createVisual(prop.asset, `rim-${n++}`);
      if (!anchor) continue;
      anchor.position.set(prop.x, rimHeight(prop.x, prop.z, half, edge, seed) - 0.05, prop.z);
      anchor.rotation.y = prop.ry;
      anchor.scaling.setAll(prop.scale);
      for (const mesh of anchor.getChildMeshes(false)) mesh.isPickable = false;
      freeze(anchor, true);
      this.rimTrees.push(anchor);
    }
    this.buildRimWater(edge, half);
    this.rimContext = { edge, half, seed };
    this.buildRimScatter();
    this.setRim(this.rimEnabled);
  }


  // La rivière continue hors de la carte : une surface d'eau sur le lit de la couronne, à la hauteur de l'eau au bord,
  // de la couleur de la rive, qui s'efface en douceur sur les berges.
  private buildRimWater(edge: RimEdge, half: number) {
    const W = RIM_WIDTH;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const index = new Map<string, number>();
    const aube = new Color3(0.2, 0.42, 0.55);
    const crepuscule = new Color3(0.07, 0.16, 0.2);
    const inside = (v: number) => Math.max(-half + 0.5, Math.min(half - 0.5, v));
    const waterLayer = this.paint?.layers.indexOf("flat-water") ?? -1;
    const at = (x: number, z: number) => {
      const key = `${x},${z}`;
      let i = index.get(key);
      if (i !== undefined) return i;
      const cx = Math.max(-half, Math.min(half, x));
      const cz = Math.max(-half, Math.min(half, z));
      const wet = rimWet(x, z, half, edge);
      const surface = this.waterSurface(inside(cx), inside(cz));
      const y = Number.isFinite(surface) ? surface : edge.height(cx, cz) + 0.05;
      positions.push(x, y, z);
      // Couleur de la rivière au point du bord (même dégradé Aube → Crépuscule que dans la carte : pas de marche au raccord).
      const grid = this.river?.side ?? 0;
      const night =
        this.riverNight && grid
          ? this.riverNight[Math.round(Math.max(0, Math.min(grid - 1, cz + half))) * grid + Math.round(Math.max(0, Math.min(grid - 1, cx + half)))]
          : edge.bank(cx, cz) === BANK.crepuscule
            ? 1
            : 0;
      const c = Color3.Lerp(aube, crepuscule, night);
      // Comme la rivière : 0.9, fois la part d'eau peinte (prolongée) ; le fond peint d'eau dessous, comme dans la carte.
      const painted = this.rimPaint && waterLayer >= 0 ? rimPaintWeight(this.rimPaint, x, z, [waterLayer]) / 255 : Math.min(1, Math.max(0, (wet - 0.1) / 0.4));
      colors.push(c.r, c.g, c.b, 0.9 * painted);
      i = positions.length / 3 - 1;
      index.set(key, i);
      return i;
    };
    // Cases d'un mètre de la couronne où l'eau sort (part d'eau au bord le plus proche).
    for (let z = -half - W; z < half + W; z++)
      for (let x = -half - W; x < half + W; x++) {
        if (Math.abs(x + 0.5) < half && Math.abs(z + 0.5) < half) continue;
        // Là où l'eau est peinte (prolongée), ou à défaut là où elle sort.
        const painted = this.rimPaint && waterLayer >= 0 ? rimPaintWeight(this.rimPaint, x + 0.5, z + 0.5, [waterLayer]) > 4 : false;
        if (!painted && rimWet(x + 0.5, z + 0.5, half, edge) <= 0.05) continue;
        const a = at(x, z);
        const b = at(x + 1, z);
        const c = at(x, z + 1);
        const d = at(x + 1, z + 1);
        indices.push(a, c, b, b, c, d);
      }
    if (!indices.length) return;
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.colors = colors;
    data.normals = positions.map((_, k) => (k % 3 === 1 ? 1 : 0));
    const mesh = new Mesh("map-rim-water", this.scene);
    data.applyToMesh(mesh);
    mesh.hasVertexAlpha = true;
    mesh.isPickable = false;
    mesh.alphaIndex = 0;
    mesh.receiveShadows = true;
    // Même aspect que la rivière, sans son masque de bord (la transparence vient des sommets) ; un matériau gardé.
    if (!this.rimWaterMaterial) {
      const material = new StandardMaterial("map-rim-water", this.scene);
      material.diffuseColor = Color3.White();
      material.specularColor = new Color3(0.25, 0.25, 0.25);
      material.specularPower = 64;
      material.backFaceCulling = false;
      material.zOffset = -6;
      this.rimWaterMaterial = material;
    }
    mesh.material = this.rimWaterMaterial;
    this.rimWater = mesh;
  }

  // --- Peinture du sol ---

  setTool(tool: MapTool) {
    this.tool = tool;
    // Le tracé en cours reste affiché seulement en mode Chemin (redessiné : le relief a pu changer entre-temps).
    if (tool === "path") this.drawPathLine();
    else this.pathLine?.setEnabled(false);
    this.endStroke();
    if (tool !== "decor") {
      this.stopPlacing();
      this.selectIds([]);
    }
    // En peinture et en relief, le clic gauche agit sur le sol : la caméra ne tourne qu'au clic droit.
    const mouse = this.camera.inputs.attached.mouse as unknown as { buttons: number[] } | undefined;
    if (mouse) mouse.buttons = tool === "decor" ? [0, 1, 2] : [2];
    this.showBrush();
  }

  private showBrush() {
    const at = this.pointerGround;
    if (this.tool === "decor" || this.tool === "path" || !at || !this.grids) {
      this.groundMaterial?.setBrush(0, 0, 0, 0);
      return;
    }
    // Trait d'environ 2 pixels à l'écran, quelle que soit la distance de la caméra.
    const distance = Vector3.Distance(this.camera.position, new Vector3(at.x, mapHeight(this.grids, at.x, at.z), at.z));
    const pixel = (2 * distance * Math.tan(this.camera.fov / 2)) / Math.max(1, this.engine.getRenderHeight());
    const radius = this.tool === "relief" ? this.sculptBrush.radius : this.tool === "erase" ? this.eraseRadius : this.brush.radius;
    this.groundMaterial?.setBrush(at.x, at.z, radius, Math.max(0.05, 2 * pixel));
  }

  private paintBrush(): Brush {
    return this.erasing ? { ...this.brush, layer: 0 } : this.brush;
  }

  private startStroke(at: { x: number; z: number }, pointerId: number) {
    this.endStroke();
    if (!this.paint) return;
    // Le relâchement arrive à la scène même hors du canevas (sinon le trait resterait ouvert).
    this.capturePointer(pointerId);
    this.strokePointer = pointerId;
    this.stroke = { start: this.paint.copyMix(), rect: null, last: at };
    this.stroke.rect = this.paint.dab(at.x, at.z, this.paintBrush());
    this.markPainted();
  }
  private strokePointer: number | null = null;

  private capturePointer(pointerId: number) {
    try {
      this.engine.getRenderingCanvas()?.setPointerCapture(pointerId);
    } catch {
      // Pointeur déjà relâché : le geste se fermera au prochain mouvement.
    }
  }

  private markPainted() {
    this.paintChanged = true;
    this.paintRevision++;
    this.scatterStale = true;
    this.banksStale = true;
    this.riverStale = true;
    this.rimStale = true;
  }

  // --- Rivière en profondeur (voir riverWater.ts) ---

  private river: RiverField | null = null;
  // Part de nuit lissée de chaque point de la rivière (couleur Aube → Crépuscule), reprise par l'eau de la couronne.
  private riverNight: Float32Array | null = null;
  private riverStale = true;
  private riverMesh: Mesh | null = null;
  private riverMaterial: StandardMaterial | null = null;

  // Surface et profondeur de l'eau peinte, sur la grille du relief (null : pas d'eau peinte).
  private computeRiver(): RiverField | null {
    const paint = this.paint;
    const grids = this.grids;
    if (!paint || !grids) return null;
    const layer = paint.layers.indexOf("flat-water");
    if (layer < 0) return null;
    const side = this.heightGrid?.side ?? 0;
    const half = grids.half;
    return riverField(grids.heights, side, (ix, iz) => paint.weightSum(ix - half, iz - half, [layer]) > 127);
  }

  // Surface de l'eau en (x, z) (-Infinity : pas d'eau ici), interpolée entre les points de la grille.
  waterSurface = (x: number, z: number): number => {
    const river = this.river;
    const grids = this.grids;
    if (!river || !grids) return -Infinity;
    const fx = x + grids.half;
    const fz = z + grids.half;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const side = river.side;
    if (ix < 0 || iz < 0 || ix >= side - 1 || iz >= side - 1) return -Infinity;
    const i = iz * side + ix;
    if (!river.water[i] && !river.water[i + 1] && !river.water[i + side] && !river.water[i + side + 1]) return -Infinity;
    const tx = fx - ix;
    const tz = fz - iz;
    const s = river.surface;
    return (s[i] * (1 - tx) + s[i + 1] * tx) * (1 - tz) + (s[i + side] * (1 - tx) + s[i + side + 1] * tx) * tz;
  };

  // Rives à jour (elles servent aux berges) : recalculées tout de suite si la peinture a changé.
  private freshBanks(): Uint8Array | null {
    if (!this.paint) return null;
    if (this.banksStale || !this.banks) {
      this.banksStale = false;
      this.banks = computeBanks(this.paint, this.starts[0] ?? { x: 0, z: 0 });
    }
    return this.banks;
  }

  // Peint la bande de berge (sable à l'Aube, terre au Crépuscule) sur « width » m depuis l'eau ; geste annulable.
  // Renvoie vrai si quelque chose a changé.
  paintRiverBanks(width: number): boolean {
    const paint = this.paint;
    const doc = this.doc;
    const banks = this.freshBanks();
    if (!paint || !doc || !banks) return false;
    const start = paint.copyMix();
    const rect = paintBanks(paint, banks, shoreDistance(waterCells(paint), paint.side, Math.ceil((width + 1.8) * 4)), width, Math.floor(Math.random() * 1e9));
    if (!rect) return false;
    const patch: PaintPatch = { rect, before: paint.snapshot(rect, start), after: paint.snapshot(rect) };
    this.sync(doc.commitPaint({ kind: "paint", patch } satisfies GroundPatch, []));
    this.markPainted();
    this.onEdit();
    return true;
  }

  // Pose les décors des deux berges (un groupe par rive, sans collision : ils ne gênent ni le passage ni la vue) ;
  // geste annulable. Renvoie le nombre de décors posés.
  dressRiverBanks(): number {
    const paint = this.paint;
    const doc = this.doc;
    const grids = this.grids;
    const map = this.map;
    const banks = this.freshBanks();
    if (!paint || !doc || !grids || !map || !banks) return 0;
    const keep = ["flat-path", "flat-paving", "flat-stone"].map((id) => paint.layers.indexOf(id)).filter((i) => i >= 0);
    const objects = doc.list();
    // Loin du pont et des décors praticables (selon leur taille), des décors qui bloquent, des zones de préparation.
    const clear = objects.flatMap((o) => {
      const item = CATALOG_ITEMS.get(o.asset);
      // Décors de berge déjà posés : relancer l'habillage n'en empile pas d'autres dessus.
      if (BANK_ASSETS.has(o.asset)) return [{ x: o.x, z: o.z, r: 1.2 }];
      if (!o.walkable && o.collision === "none") return [];
      const extent = item ? (Math.max(item.max[0] - item.min[0], item.max[2] - item.min[2]) * o.scale) / 2 : 1;
      return [{ x: o.x, z: o.z, r: extent + (o.walkable ? 1.5 : 0.8) }];
    });
    const half = map.size / 2 - 1;
    const allowed = (x: number, z: number) =>
      Math.abs(x) < half &&
      Math.abs(z) < half &&
      !(keep.length && paint.weightSum(x, z, keep) > 127) &&
      !clear.some((c) => Math.hypot(c.x - x, c.z - z) < c.r) &&
      !this.starts.some((zone) => Math.hypot(zone.x - x, zone.z - z) < zone.radius + 1);
    const props = bankProps(banks, shoreDistance(waterCells(paint), paint.side, 16), paint.side, map.size, Math.floor(Math.random() * 1e9), allowed);
    if (!props.length) return 0;
    // Surface de l'eau à jour (nénuphars), plan d'eau de la carte compris.
    if (this.riverStale) this.river = this.computeRiver();
    const level = map.waterLevel > NO_WATER ? map.waterLevel : -Infinity;
    const groups = new Map<number, string>();
    const changes: Change[] = props.map((prop) => {
      let group = groups.get(prop.bank);
      if (!group) groups.set(prop.bank, (group = doc.newGroup()));
      const ground = mapHeight(grids, prop.x, prop.z);
      const surface = Math.max(this.waterSurface(prop.x, prop.z), level);
      const object: MapObject = {
        id: doc.newId(),
        asset: prop.asset,
        x: round(prop.x),
        y: round(prop.floats && Number.isFinite(surface) ? surface + 0.01 : ground),
        z: round(prop.z),
        ry: round(wrapAngle(prop.ry)),
        scale: round(prop.scale),
        collision: "none",
        group,
      };
      if (prop.shade) object.shade = prop.shade;
      return { id: object.id, before: null, after: object };
    });
    this.sync(doc.commit(changes));
    this.onEdit();
    return changes.length;
  }

  // Creuse le lit sous l'eau peinte (geste annulable) ; renvoie le nombre de points abaissés.
  digRiver(): number {
    const grids = this.grids;
    const heightGrid = this.heightGrid;
    const doc = this.doc;
    const field = this.computeRiver();
    if (!grids || !heightGrid || !doc || !field) return 0;
    const start = new Float32Array(grids.heights);
    const changed = digRiverBed(grids.heights, field);
    if (!changed) return 0;
    const rect = { x0: 0, z0: 0, x1: heightGrid.side, z1: heightGrid.side };
    const patch: HeightPatch = { rect, before: heightGrid.snapshot(rect, start), after: heightGrid.snapshot(rect) };
    // Les décors posés au fond suivent le sol ; ceux qui ne touchent pas le sol (pont, décors praticables) restent.
    const before: MapGrids = { ...grids, heights: start };
    const moved = doc.list().flatMap((object) => {
      if (object.walkable) return [];
      const was = mapHeight(before, object.x, object.z);
      if (Math.abs(object.y - was) > 0.15) return [];
      const delta = mapHeight(grids, object.x, object.z) - was;
      return Math.abs(delta) > 1e-4 ? [{ ...object, y: round(object.y + delta) }] : [];
    });
    this.markRelief();
    this.sync(doc.commitPaint({ kind: "relief", patch } satisfies GroundPatch, doc.updates(moved)));
    this.onEdit();
    return changed;
  }

  // Surface de l'eau : un maillage sur les cases d'eau, à la hauteur de la surface (sous le sol sur la terre voisine :
  // la berge le coupe). Couleur de la rive la plus proche (claire à l'Aube, sombre au Crépuscule), écume au bord.
  private rebuildRiver() {
    this.riverStale = false;
    // La surface de l'eau change : le Kraken (placé par rapport à elle) est replacé.
    this.startsStale = true;
    this.riverMesh?.dispose();
    this.riverMesh = null;
    const river = (this.river = this.computeRiver());
    const grids = this.grids;
    const map = this.map;
    if (!river || !grids || !map) return;
    const side = river.side;
    const index = new Int32Array(side * side).fill(-1);
    const positions: number[] = [];
    const colors: number[] = [];
    const uv2: number[] = [];
    const indices: number[] = [];
    const aube = new Color3(0.2, 0.42, 0.55);
    const crepuscule = new Color3(0.07, 0.16, 0.2);
    // Part de nuit de chaque point (0 : Aube, 1 : Crépuscule) d'après la terre la plus proche, puis lissée : la couleur
    // passe en dégradé d'une rive à l'autre (sans lissage, la frontière au milieu de l'eau faisait un escalier).
    const nightAt = new Float32Array(side * side);
    for (let i = 0; i < side * side; i++) {
      const land = river.nearestLand[i];
      const lx = (land >= 0 ? land % side : i % side) - grids.half;
      const lz = (land >= 0 ? (land / side) | 0 : (i / side) | 0) - grids.half;
      nightAt[i] = this.banks && bankAt(this.banks, map.size, lx, lz) === BANK.crepuscule ? 1 : 0;
    }
    const blurred = new Float32Array(side * side);
    for (let pass = 0; pass < 12; pass++) {
      blurred.set(nightAt);
      for (let iz = 1; iz < side - 1; iz++)
        for (let ix = 1; ix < side - 1; ix++) {
          const i = iz * side + ix;
          if (!river.water[i]) continue;
          nightAt[i] = (blurred[i] * 2 + blurred[i - 1] + blurred[i + 1] + blurred[i - side] + blurred[i + side]) / 6;
        }
    }
    this.riverNight = nightAt;
    const vertex = (i: number) => {
      if (index[i] >= 0) return index[i];
      const ix = i % side;
      const iz = (i / side) | 0;
      const x = ix - grids.half;
      const z = iz - grids.half;
      const water = river.water[i] === 1;
      // Sur la terre voisine, l'eau passe juste au-dessus du sol : c'est la peinture de l'eau (cases de 25 cm, voir
      // riverMask) qui dessine le bord, pas la grille d'un mètre (elle ferait des dents de scie le long des berges).
      positions.push(x, water ? river.surface[i] : grids.heights[i] + 0.05, z);
      const base = Color3.Lerp(aube, crepuscule, nightAt[i]);
      // Une couleur par rive, sans variation selon la profondeur (sur la grille d'un mètre, elle dessinait des dents de
      // scie) ; le bord vient de la peinture.
      colors.push(base.r, base.g, base.b, 0.9);
      uv2.push(ix / (side - 1), iz / (side - 1));
      index[i] = positions.length / 3 - 1;
      return index[i];
    };
    // Cases couvertes : l'eau et deux mètres autour (l'eau peinte déborde des points classés « eau » ; la peinture, plus
    // fine que la grille, dessine le vrai bord).
    const near = new Uint8Array(side * side);
    for (let i = 0; i < side * side; i++) {
      if (!river.water[i]) continue;
      const ix = i % side;
      const iz = (i / side) | 0;
      for (let dz = -2; dz <= 2; dz++)
        for (let dx = -2; dx <= 2; dx++) {
          const nx = ix + dx;
          const nz = iz + dz;
          if (nx >= 0 && nz >= 0 && nx < side && nz < side) near[nz * side + nx] = 1;
        }
    }
    for (let iz = 0; iz < side - 1; iz++)
      for (let ix = 0; ix < side - 1; ix++) {
        const i = iz * side + ix;
        if (!near[i] || !near[i + 1] || !near[i + side] || !near[i + side + 1]) continue;
        const a = vertex(i);
        const b = vertex(i + 1);
        const c = vertex(i + side);
        const d = vertex(i + side + 1);
        indices.push(a, c, b, b, c, d);
      }
    if (!indices.length) return;
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.colors = colors;
    // Une seule coordonnée de texture : le bord peint (voir riverMask), en seconde place comme le veut le masque.
    data.uvs = uv2;
    data.uvs2 = uv2;
    // Normales vers le haut : éclairée comme un plan d'eau (les petites pentes du bord, sur la grille d'un mètre,
    // dessinaient sinon des dents de scie de lumière).
    data.normals = positions.map((_, k) => (k % 3 === 1 ? 1 : 0));
    const mesh = new Mesh("river-water", this.scene);
    data.applyToMesh(mesh);
    mesh.hasVertexAlpha = true;
    mesh.isPickable = false;
    mesh.alphaIndex = 0;
    mesh.receiveShadows = true;
    const material = this.riverSurfaceMaterial();
    material.opacityTexture = this.riverMask();
    mesh.material = material;
    this.riverMesh = mesh;
  }

  // Bord de l'eau : la couche d'eau peinte (une case de 25 cm par texel), en transparence de la surface.
  private riverMaskTexture: RawTexture | null = null;
  private riverMask(): RawTexture | null {
    const paint = this.paint;
    if (!paint) return null;
    const layer = paint.layers.indexOf("flat-water");
    const side = paint.side;
    const data = new Uint8Array(side * side * 4);
    const plane = paint.mix[layer >> 2];
    const channel = layer & 3;
    for (let c = 0; c < side * side; c++) {
      data[c * 4] = data[c * 4 + 1] = data[c * 4 + 2] = 255;
      data[c * 4 + 3] = plane[c * 4 + channel];
    }
    if (this.riverMaskTexture) this.riverMaskTexture.update(data);
    else {
      this.riverMaskTexture = RawTexture.CreateRGBATexture(data, side, side, this.scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
      this.riverMaskTexture.wrapU = this.riverMaskTexture.wrapV = Texture.CLAMP_ADDRESSMODE;
      this.riverMaskTexture.coordinatesIndex = 1;
    }
    return this.riverMaskTexture;
  }

  private riverSurfaceMaterial(): StandardMaterial {
    if (this.riverMaterial) return this.riverMaterial;
    const material = new StandardMaterial("river-water", this.scene);
    material.diffuseColor = Color3.White();
    material.specularColor = new Color3(0.25, 0.25, 0.25);
    material.specularPower = 64;
    material.backFaceCulling = false;
    // Dessinée devant le sol de la berge (décalage de profondeur) : c'est la peinture de l'eau qui borne la surface ; sans
    // cela, la berge la coupait en dents de scie (grille d'un mètre).
    material.zOffset = -6;
    this.riverMaterial = material;
    return material;
  }

  // Le trait suit la souris : touches espacées d'une part du rayon.
  private continueStroke(at: { x: number; z: number }) {
    const stroke = this.stroke;
    if (!stroke || !this.paint) return;
    const brush = this.paintBrush();
    const step = Math.max(0.05, brush.radius * BRUSH_SPACING);
    const distance = Math.hypot(at.x - stroke.last.x, at.z - stroke.last.z);
    if (distance < step) return;
    const count = Math.floor(distance / step);
    for (let i = 1; i <= count; i++) {
      const t = (i * step) / distance;
      const x = stroke.last.x + (at.x - stroke.last.x) * t;
      const z = stroke.last.z + (at.z - stroke.last.z) * t;
      stroke.rect = unionRect(stroke.rect, this.paint.dab(x, z, brush));
    }
    const t = (count * step) / distance;
    stroke.last = { x: stroke.last.x + (at.x - stroke.last.x) * t, z: stroke.last.z + (at.z - stroke.last.z) * t };
    this.markPainted();
  }

  // --- Gomme à décors : retire au pinceau l'habillage des berges (ou tous les décors) ---

  eraseRadius = 1.5;
  // Tous les décors (sinon : seulement ceux de l'habillage des berges ; le pont et les décors praticables restent).
  eraseAll = false;
  // Geste en cours : décors retirés (cachés jusqu'au relâchement, puis effacés en un seul geste annulable).
  private erasingDecor: Map<string, MapObject> | null = null;

  private eraseAt(at: { x: number; z: number }) {
    const doc = this.doc;
    const removed = this.erasingDecor;
    if (!doc || !removed) return;
    for (const object of doc.list()) {
      if (removed.has(object.id) || object.walkable) continue;
      if (!this.eraseAll && !BANK_ASSETS.has(object.asset)) continue;
      if (Math.hypot(object.x - at.x, object.z - at.z) > this.eraseRadius) continue;
      removed.set(object.id, object);
      this.anchors.get(object.id)?.setEnabled(false);
      this.glows.get(object.id)?.setEnabled(false);
      this.flames?.setEnabled(object.id, false);
    }
  }

  private endErase() {
    const removed = this.erasingDecor;
    this.erasingDecor = null;
    if (!removed?.size || !this.doc) return;
    this.sync(this.doc.commit([...removed.values()].map((object) => ({ id: object.id, before: object, after: null }))));
    this.onEdit();
  }

  private endStroke() {
    this.cancelPendingTouch();
    this.endErase();
    const stroke = this.stroke;
    this.stroke = null;
    if (this.strokePointer !== null) {
      const canvas = this.engine.getRenderingCanvas();
      if (canvas?.hasPointerCapture(this.strokePointer)) canvas.releasePointerCapture(this.strokePointer);
      this.strokePointer = null;
    }
    this.endSculpt();
    if (!stroke?.rect || !this.paint || !this.doc) return;
    const patch: PaintPatch = { rect: stroke.rect, before: this.paint.snapshot(stroke.rect, stroke.start), after: this.paint.snapshot(stroke.rect) };
    this.doc.commitPaint({ kind: "paint", patch } satisfies GroundPatch);
    if (this.scatterStale) this.rebuildScatter();
    this.onEdit();
  }

  private applyPatch(ground: GroundPatch, side: "before" | "after") {
    if (ground.kind === "paint") {
      this.paint?.restore(ground.patch.rect, ground.patch[side]);
      this.markPainted();
    } else if (ground.kind === "relief") {
      this.heightGrid?.restore(ground.patch.rect, ground.patch[side]);
      this.markRelief();
    } else if (ground.kind === "water") {
      this.applyWater(ground[side]);
    } else if (ground.kind === "starts") {
      this.applyStarts(ground[side]);
    } else if (ground.kind === "control") {
      this.applyControl(ground[side]);
    } else if (ground.kind === "music") {
      this.applyMusic(ground[side]);
    } else if (ground.kind === "soundMix") {
      this.applySoundMix(ground[side]);
    } else {
      this.applyScatter(ground[side]);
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
    if (this.scatterStale) this.rebuildScatter();
  }

  private markRelief() {
    this.riverStale = true;
    this.rimStale = true;
    this.reliefChanged = true;
    this.reliefRevision++;
    this.scatterStale = true;
  }

  // Le relief a changé : sol et voile du brouillard suivent.
  private refreshRelief() {
    const grids = this.grids;
    const map = this.map;
    if (!grids || !map) return;
    for (const mesh of [this.groundMesh, this.fogMesh]) {
      if (!mesh) continue;
      const fog = mesh === this.fogMesh;
      const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
      for (let i = 0; i < positions.length; i += 3) {
        const h = mapHeight(grids, positions[i], positions[i + 2]);
        positions[i + 1] = fog ? Math.max(h, waterSurface(map)) + 0.08 : h;
      }
      mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
      if (!fog) {
        const normals: number[] = [];
        VertexData.ComputeNormals(positions, mesh.getIndices(), normals);
        mesh.updateVerticesData(VertexBuffer.NormalKind, normals);
      }
      mesh.refreshBoundingInfo();
    }
    const edge = edgeHeight(grids, map.size);
    for (const band of this.outsideBands) band.position.y = edge;
    this.skyArena?.setEdge(map.size, (x, z) => mapHeight(grids, x, z), this.platformShape());
    // Anneaux des zones : redessinés une fois le geste fini (pas à chaque image d'un modelage). Le tracé de chemin en cours
    // suit le relief lui aussi.
    this.startsStale = true;
    if (this.tool === "path") this.drawPathLine();
  }

  // Le relief diffère-t-il de celui du fichier chargé ?
  get reliefEdited(): boolean {
    return this.reliefRevision !== 0;
  }

  heightsData(): string | null {
    return this.grids ? encodeHeights(this.grids.heights) : null;
  }

  paintLayers(): string[] {
    return this.paint?.layers ?? [];
  }

  // Peinture encodée (GroundPaint.data), gardée tant qu'elle ne change pas.
  async paintData(): Promise<string | null> {
    if (!this.paint) return null;
    const revision = this.paintRevision;
    if (this.encoded?.revision !== revision) this.encoded = { revision, data: (await this.paint.toMap()).data };
    return this.encoded.data;
  }

  // La peinture diffère-t-elle de celle du fichier chargé (à garder dans le brouillon) ?
  get paintEdited(): boolean {
    return this.paintRevision !== 0;
  }

  private tiled(file: string, repeat: number): Texture {
    const texture = new Texture(assetUrl(`models/ground/${file}`), this.scene);
    texture.uScale = texture.vScale = repeat;
    return texture;
  }

  private buildWater(map: GameMap) {
    const water = CreateGround("map-water", { width: map.size, height: map.size, subdivisions: 1 }, this.scene);
    water.position.y = map.waterLevel;
    water.isVisible = map.waterLevel > NO_WATER;
    const material = new StandardMaterial("map-water-material", this.scene);
    // Eau en aplat, sans éclairage (la lumière forte du jeu la saturerait), du bleu de l'eau peinte (palette KayKit), un
    // peu transparente : le lit se devine au fond.
    material.disableLighting = true;
    material.emissiveColor = Color3.FromHexString("#5590c8");
    material.alpha = 0.85;
    water.material = material;
    water.isPickable = false;
    // Premier des objets transparents dessinés (reflets, brume, lueurs passent par-dessus), quelle que soit la caméra.
    water.alphaIndex = 0;
    this.waterMesh = water;
  }
  private waterMesh: Mesh | null = null;
  private waterEdited = false;

  // Niveau de l'eau (NO_WATER : pas d'eau), annulable.
  setWaterLevel(level: number) {
    const map = this.map;
    if (!map || !this.doc) return;
    const before = map.waterLevel;
    const after = level <= NO_WATER ? NO_WATER : Math.min(MAX_HEIGHT, round(level));
    if (before === after) return;
    this.applyWater(after);
    this.doc.commitPaint({ kind: "water", before, after } satisfies GroundPatch);
    this.onEdit();
  }

  private applyWater(level: number) {
    if (!this.map) return;
    this.map.waterLevel = level;
    this.waterEdited = true;
    if (this.waterMesh) {
      this.waterMesh.position.y = level;
      this.waterMesh.isVisible = level > NO_WATER;
    }
    // Le voile du brouillard se pose sur l'eau ; la végétation ne pousse pas dessous.
    this.reliefChanged = true;
    this.scatterStale = true;
  }

  // --- Tracé de chemin ---

  private pathPoints: PathPoint[] = [];
  private pathLine: LinesMesh | null = null;
  pathStyle: PathStyle = "aube";
  pathWidth = 3;
  // Décors semés le long du chemin, et leur espacement (× celui du style).
  pathDecor = true;
  pathSpread = 1;

  private addPathPoint(at: { x: number; z: number }) {
    this.pathPoints.push({ x: round(at.x), z: round(at.z) });
    this.drawPathLine();
    this.onEdit();
  }

  removeLastPathPoint() {
    this.pathPoints.pop();
    this.drawPathLine();
    this.onEdit();
  }

  clearPath() {
    this.pathPoints = [];
    this.drawPathLine();
    this.onEdit();
  }

  // Ligne du tracé en cours, posée sur le sol (un point tous les 50 cm, pour suivre le relief).
  private drawPathLine() {
    this.pathLine?.dispose();
    this.pathLine = null;
    const grids = this.grids;
    if (!grids || this.pathPoints.length === 0) return;
    const line: Vector3[] = [];
    const points = this.pathPoints.length === 1 ? [this.pathPoints[0], { x: this.pathPoints[0].x + 0.01, z: this.pathPoints[0].z }] : this.pathPoints;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
      for (let k = 0; k <= steps; k++) {
        const x = a.x + ((b.x - a.x) * k) / steps;
        const z = a.z + ((b.z - a.z) * k) / steps;
        line.push(new Vector3(x, mapHeight(grids, x, z) + 0.2, z));
      }
    }
    this.pathLine = CreateLines("map-path-line", { points: line }, this.scene);
    this.pathLine.color = new Color3(1, 0.85, 0.2);
    this.pathLine.isPickable = false;
  }

  // Prévenu après chaque tracé (nombre de décors posés, -1 : rien), quel que soit le moyen (bouton ou Entrée).
  onPathApplied: (count: number) => void = () => {};

  // Trace le chemin (un seul geste annulable : la peinture et les décors semés, liés en un groupe). Renvoie le nombre de
  // décors posés (-1 : rien n'a été tracé).
  applyPath(): number {
    const doc = this.doc;
    const paint = this.paint;
    const grids = this.grids;
    const map = this.map;
    if (!doc || !paint || !grids || !map || this.pathPoints.length < 2) return -1;
    const seed = Math.floor(Math.random() * 1e9);
    const start = paint.copyMix();
    const rect = paintPath(paint, this.pathPoints, this.pathStyle, this.pathWidth, seed);
    // Décors : ni sur l'eau ou le sable, ni contre un décor qui bloque, ni dans une zone de préparation.
    const wet = ["flat-sand", "flat-water"].map((id) => paint.layers.indexOf(id)).filter((i) => i >= 0);
    const surface = waterSurface(map);
    const blockers = doc.list().filter((o) => o.collision !== "none");
    const half = map.size / 2 - 1;
    const group = doc.newGroup();
    const changes: Change[] = [];
    if (this.pathDecor) {
      for (const prop of pathProps(this.pathPoints, this.pathStyle, this.pathWidth, seed, this.pathSpread)) {
        const item = CATALOG_ITEMS.get(prop.asset);
        if (!item || Math.abs(prop.x) > half || Math.abs(prop.z) > half) continue;
        const ground = mapHeight(grids, prop.x, prop.z);
        if (ground <= surface + 0.05 || (wet.length && paint.weightSum(prop.x, prop.z, wet) > 127)) continue;
        if (blockers.some((o) => Math.hypot(o.x - prop.x, o.z - prop.z) < 1.5 + 1.5 * o.scale)) continue;
        if (this.starts.some((zone) => Math.hypot(zone.x - prop.x, zone.z - prop.z) < zone.radius + 1.5)) continue;
        const object: MapObject = {
          id: doc.newId(),
          asset: prop.asset,
          x: round(prop.x),
          y: round(ground + (prop.above ?? 0)),
          z: round(prop.z),
          ry: round(wrapAngle(prop.ry)),
          scale: prop.scale,
          collision: prop.collision ?? (item.collision as MapCollision),
          group,
        };
        changes.push({ id: object.id, before: null, after: object });
      }
    }
    if (!rect && !changes.length) {
      this.onPathApplied(-1);
      return -1;
    }
    if (rect) {
      const patch: PaintPatch = { rect, before: paint.snapshot(rect, start), after: paint.snapshot(rect) };
      this.sync(doc.commitPaint({ kind: "paint", patch } satisfies GroundPatch, changes));
      this.markPainted();
      this.scatterStale = true;
    } else this.sync(doc.commit(changes));
    this.pathPoints = [];
    this.drawPathLine();
    this.onEdit();
    this.onPathApplied(changes.length);
    return changes.length;
  }

  // --- Musiques des rives ---

  private music: MapMusic = {};
  private musicEdited = false;

  // Musique de l'Aube et du Crépuscule (identifiants des morceaux du jeu), annulable.
  setMusic(music: MapMusic) {
    if (!this.doc || JSON.stringify(music) === JSON.stringify(this.music)) return;
    const before = this.music;
    this.applyMusic(music);
    this.doc.commitPaint({ kind: "music", before, after: music } satisfies GroundPatch);
    this.onEdit();
  }

  private applyMusic(music: MapMusic) {
    this.music = music;
    this.musicEdited = true;
  }

  get draftMusic(): MapMusic | undefined {
    return this.musicEdited ? this.music : undefined;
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
    this.bankMusic?.setMix(mix);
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
    // Les rives se comptent depuis la zone de l'Aube.
    this.banksStale = true;
    this.startsEdited = true;
    this.drawStarts();
    // Les zones de contrôle se mesurent le long de l'axe entre les départs : l'aperçu des zones prises suit.
    if (this.zoneOwners.some((owner) => owner !== null)) this.previewZones(this.zoneOwners);
  }

  // Zones à garder dans le brouillon (si elles ont changé), ou undefined.
  get draftStarts(): MapStart[] | undefined {
    return this.startsEdited ? this.starts : undefined;
  }

  private control: MapControl = normalizeControl(undefined);
  private controlEdited = false;

  // Zones de contrôle (limites, stèles), annulables.
  setControl(control: MapControl) {
    if (!this.doc || JSON.stringify(control) === JSON.stringify(this.control)) return;
    const before = this.control;
    this.applyControl(control);
    this.doc.commitPaint({ kind: "control", before, after: control } satisfies GroundPatch);
    this.onEdit();
  }

  private applyControl(control: MapControl) {
    this.control = control;
    this.controlEdited = true;
    this.drawStarts();
    // Kraken choisi, déplacé par un champ ou une annulation : son point de départ du prochain geste suit.
    if (this.bossHandle && this.bossPreview) {
      this.bossHandle.start.copyFrom(this.bossPreview.anchor.position);
      this.bossHandle.ry = this.bossSpot.ry;
    }
    if (this.zoneOwners.some((owner) => owner !== null)) this.previewZones(this.zoneOwners);
  }

  // Zones de contrôle à garder dans le brouillon (si elles ont changé), ou undefined.
  get draftControl(): MapControl | undefined {
    return this.controlEdited ? this.control : undefined;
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
    this.drawControl(grids);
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

  // Ground of a sky arena: cut along its platform, its night half shaded.
  // Darkness at a point (0 day, 1 night): in a sky arena that of its half, blended across the middle; elsewhere that of
  // the point looked at.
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

  private applySkyGround() {
    const platform = this.platformShape();
    this.groundMaterial?.setClip(platform);
    if (platform) {
      const center = new Vector3(0, this.grids ? mapHeight(this.grids, 0, 0) : 0, 0);
      this.shadows.fitTo({ center, ux: platform.ux, uz: platform.uz, along: platform.stretch + platform.radius, across: platform.radius, height: SHADED_HEIGHT });
    } else this.shadows.fitTo(null);
    this.groundMaterial?.setFloor(platform && { baked: this.viewer });
  }

  // Zones de contrôle (seulement dans l'éditeur, comme les zones de préparation) : les deux limites, tracées d'un bord à
  // l'autre de la carte, et chaque stèle (un poteau et le cercle de prise), aux couleurs de sa zone.
  private drawControl(grids: MapGrids) {
    // A sky arena has neither zones nor objectives; its sky follows the starts.
    this.skyArena?.setAxis(this.starts[0], this.starts[1]);
    // The sun and the moon stand along the axis between the starts: their light follows, and the halves.
    this.halfGrade.axis = this.skyAxis();
    this.lightApplied = false;
    if (this.skyArena) {
      // The starts may have moved: the platform and the night follow their line.
      this.applySkyGround();
      this.skyArena.setEdge(this.map?.size ?? 0, (x, z) => mapHeight(grids, x, z), this.platformShape());
      return;
    }
    const frame = this.zoneFrame();
    const size = this.map?.size ?? 0;
    if (!frame || !size) return;
    const half = size / 2;
    const add = (name: string, positions: number[], indices: number[], color: Color3) => {
      const mesh = new Mesh(name, this.scene);
      const data = new VertexData();
      data.positions = positions;
      data.indices = indices;
      data.applyToMesh(mesh);
      const material = new StandardMaterial(`${name}-material`, this.scene);
      material.disableLighting = true;
      material.emissiveColor = color;
      material.backFaceCulling = false;
      mesh.material = material;
      mesh.isPickable = false;
      mesh.setEnabled(!this.player);
      this.startRings.push(mesh);
    };
    // Limites : un ruban posé sur le sol, en tirets, le long de la perpendiculaire à l'axe.
    frame.cuts.forEach((cut, index) => {
      const cx = frame.ax + frame.ux * cut;
      const cz = frame.az + frame.uz * cut;
      const positions: number[] = [];
      const indices: number[] = [];
      const width = 0.3;
      for (let t = -size; t < size; t += 3) {
        const points: [number, number][] = [];
        for (const along of [t, t + 1.8]) points.push([cx - frame.uz * along, cz + frame.ux * along]);
        if (points.some(([x, z]) => Math.abs(x) > half || Math.abs(z) > half)) continue;
        const k = positions.length / 3;
        for (const [x, z] of points) {
          const y = mapHeight(grids, x, z) + 0.15;
          positions.push(x - frame.ux * width, y, z - frame.uz * width, x + frame.ux * width, y, z + frame.uz * width);
        }
        indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
      if (indices.length) add(`control-cut-${index}`, positions, indices, CONTROL_COLORS[1]);
    });
    // Stèles : un poteau et le cercle de prise.
    this.control.steles.forEach((stele, zone) => {
      const color = CONTROL_COLORS[zone] ?? CONTROL_COLORS[1];
      const ground = mapHeight(grids, stele.x, stele.z);
      const positions: number[] = [];
      const indices: number[] = [];
      const segments = 64;
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        for (const r of [CONTROL_CAPTURE_PREVIEW - 0.25, CONTROL_CAPTURE_PREVIEW]) {
          const x = stele.x + Math.cos(a) * r;
          const z = stele.z + Math.sin(a) * r;
          positions.push(x, mapHeight(grids, x, z) + 0.12, z);
        }
        if (i < segments) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      }
      add(`control-ring-${zone}`, positions, indices, color);
      const post = CreateBox(`control-stele-${zone}`, { width: 0.8, depth: 0.8, height: 3 }, this.scene);
      post.position.set(stele.x, ground + 1.5, stele.z);
      const material = new StandardMaterial(`control-stele-${zone}-material`, this.scene);
      material.disableLighting = true;
      material.emissiveColor = color;
      post.material = material;
      post.isPickable = false;
      post.setEnabled(!this.player);
      this.startRings.push(post);
    });
    // Le Kraken : son modèle à son point d'apparition (il ne bouge pas) et le cercle de sa portée d'aggro.
    const boss = this.bossSpot;
    const bossColor = new Color3(0.55, 1, 0.25);
    const ring: number[] = [];
    const ringIndices: number[] = [];
    const ringSegments = 96;
    for (let i = 0; i <= ringSegments; i++) {
      const a = (i / ringSegments) * Math.PI * 2;
      for (const r of [boss.range - 0.3, boss.range]) {
        const x = boss.x + Math.cos(a) * r;
        const z = boss.z + Math.sin(a) * r;
        ring.push(x, mapHeight(grids, x, z) + 0.12, z);
      }
      if (i < ringSegments) ringIndices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    add("control-boss-ring", ring, ringIndices, bossColor);
    this.bossRing = this.startRings[this.startRings.length - 1];
    if (!this.bossPreview) {
      const anchor = new TransformNode("map-kraken", this.scene);
      // Boîte invisible pour le choisir d'un clic (le modèle, lui, n'est pas cliquable).
      const pick = CreateCylinder("map-kraken-pick", { diameter: 7, height: 8 }, this.scene);
      pick.parent = anchor;
      pick.position.y = 3;
      pick.visibility = 0;
      pick.isPickable = true;
      const model = new BossModel(this.scene, anchor);
      model.water = {
        surface: (x, z) => this.waterAt(x, z),
        emit: (name, x, y, z, count, scale) => this.emitWater(name, x, y, z, count, scale),
        prop: (asset) => this.spawnProp(asset),
        propsLoaded: () => this.propsLoaded,
        open: (x, z, radius) => this.openWater(x, z, radius),
      };
      this.bossPreview = { anchor, model };
    }
    this.bossPreview.anchor.position.set(boss.x, this.surfaceAt(boss.x, boss.z) + boss.y, boss.z);
    this.bossPreview.anchor.rotationQuaternion = null;
    this.bossPreview.anchor.rotation.set(0, boss.ry, 0);
    this.bossPreview.anchor.setEnabled(!this.player);
  }

  // --- Kraken (aperçu dans l'éditeur et dans l'onglet NPC) ---

  private bossPreview: { anchor: TransformNode; model: BossModel } | null = null;
  // Geste montré (onglet NPC) et temps écoulé dans ce geste.
  private bossPose: BossPose = "idle";
  private bossPoseTime = 0;

  // Point d'apparition et portée d'aggro du Kraken sur cette carte.
  get bossSpot(): { x: number; z: number; range: number; y: number; ry: number } {
    const boss = normalizeControl(this.control).boss;
    return { x: boss.x, z: boss.z, range: boss.range, y: boss.y, ry: bossFacing(boss) };
  }

  // Kraken choisi : les flèches de déplacement (comme un décor) sont sur lui ; à la fin du geste, son point d'apparition
  // est enregistré (au sol sous lui). Un clic sur lui le choisit (outil Décors), un clic ailleurs ou Échap le quitte.
  private bossHandle: { start: Vector3; ry: number } | null = null;
  // Cercle de sa portée : il suit le Kraken pendant le geste.
  private bossRing: Mesh | null = null;
  onBossSelected: ((selected: boolean) => void) | null = null;

  get bossSelected(): boolean {
    return this.bossHandle !== null;
  }

  selectBoss() {
    const preview = this.bossPreview;
    if (!preview || this.player || this.disposed) return;
    this.stopPlacing();
    this.selectIds([]);
    this.bossHandle = { start: preview.anchor.position.clone(), ry: this.bossSpot.ry };
    // Flèches (déplacer) ou anneau (tourner, autour de la verticale), selon le mode des poignées.
    const turning = this.gizmoMode === "rotation";
    const gizmos = this.gizmos.gizmos;
    gizmos.rotationGizmo!.attachedNode = null;
    gizmos.scaleGizmo!.attachedNode = null;
    gizmos.positionGizmo!.attachedNode = null;
    this.gizmos.positionGizmoEnabled = !turning;
    this.gizmos.rotationGizmoEnabled = turning;
    this.gizmos.scaleGizmoEnabled = false;
    this.gizmos.attachToNode(preview.anchor);
    this.onBossSelected?.(true);
  }

  releaseBoss() {
    if (!this.bossHandle || this.disposed) return;
    this.bossHandle = null;
    this.gizmos.attachToNode(null);
    this.setGizmoMode(this.gizmoMode);
    this.onBossSelected?.(false);
  }

  // Pendant le geste : le cercle de portée suit.
  private followBoss() {
    const preview = this.bossPreview;
    if (!preview) return;
    const spot = this.bossSpot;
    this.bossRing?.position.set(preview.anchor.position.x - spot.x, 0, preview.anchor.position.z - spot.z);
  }

  // Fin du geste : le point d'apparition va où il a été posé, sa hauteur comptée depuis la surface de l'eau.
  private endBossDrag(handle: { start: Vector3; ry: number }) {
    const anchor = this.bossPreview?.anchor;
    if (!anchor) return;
    const at = anchor.position;
    const ry = wrapAngle(anchor.rotationQuaternion ? anchor.rotationQuaternion.toEulerAngles().y : anchor.rotation.y);
    if (Vector3.Distance(at, handle.start) > 1e-4 || Math.abs(wrapAngle(ry - handle.ry)) > 1e-4) {
      const y = Math.min(BOSS_HEIGHT_MAX, Math.max(BOSS_HEIGHT_MIN, at.y - this.surfaceAt(at.x, at.z)));
      // Orientation écrite seulement si elle a été tournée (absente : face au centre de la carte, où qu'il soit).
      const turned = Math.abs(wrapAngle(ry - handle.ry)) > 1e-4;
      this.setControl({ ...this.control, boss: { ...this.bossSpot, x: round(at.x), z: round(at.z), y: Math.round(y * 10) / 10, ry: turned ? round(ry) : this.control.boss?.ry } });
    }
    // Recalé (hauteur bornée), et le cercle redessiné à sa place.
    this.drawStarts();
    handle.start.copyFrom(this.bossPreview!.anchor.position);
    handle.ry = this.bossSpot.ry;
  }

  // Le Kraken se choisit d'un clic (sa boîte invisible), sauf dans l'onglet NPC (rien ne s'y enregistre).
  bossEditable = true;

  setBossPose(pose: BossPose) {
    this.bossPose = pose;
    this.bossPoseTime = 0;
    this.previewSpouts.clear();
  }

  // Caméra placée face au Kraken, à quelques dizaines de mètres, un peu au-dessus de l'eau.
  focusBoss() {
    const boss = this.bossSpot;
    const ground = this.grids ? mapHeight(this.grids, boss.x, boss.z) : 0;
    const target = new Vector3(boss.x, ground + 3, boss.z);
    this.camera.position.set(boss.x, ground + 9, boss.z - 20);
    this.camera.setTarget(target);
  }

  // Colonnes d'eau du Fracas montrées dans l'onglet NPC.
  private previewSpots: { x: number; z: number }[] = [];
  private previewIntro: BossIntro | null = null;
  private previewSpouts = new KrakenSpouts({
    surface: (x, z) => this.surfaceAt(x, z),
    emit: (name, x, y, z, count, scale) => this.emitWater(name, x, y, z, count, scale),
  });

  // Colonnes de l'aperçu du Fracas : trois points devant lui, à portée de son Fracas (40, 65 et 90 % de bossSlamReach),
  // dans l'eau autant que possible (l'étang est petit).
  private previewSlamSpots(): { x: number; z: number }[] {
    const boss = this.bossSpot;
    return [-0.5, 0, 0.5].map((side, i) => {
      const reach = CONTROL_RULES.bossSlamReach * (0.4 + i * 0.25);
      // D'abord à peu près devant lui (jusqu'à ±0,75 rad) en se rapprochant, puis plus sur les côtés.
      for (const [from, to] of [
        [0, 6],
        [7, 12],
      ]) {
        for (let distance = reach; distance >= 2; distance -= 1) {
          for (let k = from; k <= to; k++) {
            const angle = boss.ry + side + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.25;
            const x = boss.x + Math.sin(angle) * distance;
            const z = boss.z + Math.cos(angle) * distance;
            // Toute la colonne dans l'eau, pas seulement son centre.
            if (this.waterAround(x, z, CONTROL_RULES.bossSlamRadius)) return { x, z };
          }
        }
      }
      const angle = boss.ry + side;
      return { x: boss.x + Math.sin(angle) * reach, z: boss.z + Math.cos(angle) * reach };
    });
  }

  private updateBoss(dt: number) {
    const preview = this.bossPreview;
    if (!preview || this.player) return;
    const pose = this.bossPose;
    const before = this.bossPoseTime;
    this.bossPoseTime += dt;
    const time = this.bossPoseTime;
    this.previewSpouts.update(dt);
    let slamming = 0;
    // Tir : une salve du Jet des abysses toutes les bossBoltInterval s, ses bolts à BOLT_GAP s d'écart (comme
    // BossBrain).
    if (pose === "shot") {
      const interval = CONTROL_RULES.bossBoltInterval;
      // Décalé de presque un intervalle : la première salve part tout de suite.
      const lead = interval - 0.1;
      for (let shot = 0; shot < BOLTS_PER_VOLLEY; shot++) {
        const offset = shot * BOLT_GAP;
        if (Math.floor((time - offset + lead) / interval) !== Math.floor((before - offset + lead) / interval)) preview.model.shoot();
      }
    }
    // Fracas : l'incantation (préavis), puis 1,5 s de repos, en boucle.
    if (pose === "slam") {
      const cycle = CONTROL_RULES.bossSlamWarning + 1.5;
      const at = time % cycle;
      slamming = at < CONTROL_RULES.bossSlamWarning ? at / CONTROL_RULES.bossSlamWarning : 0;
      // Ronds pendant le préavis, puis les colonnes jaillissent ; leurs points sont choisis une fois par cycle.
      const cycleBefore = Math.floor(before / cycle);
      const cycleNow = Math.floor(time / cycle);
      const fresh = cycleNow !== cycleBefore || before === 0;
      if (fresh) this.previewSpots = this.previewSlamSpots();
      const spots = this.previewSpots;
      if (fresh) this.previewSpouts.warn(spots, CONTROL_RULES.bossSlamWarning);
      const atBefore = before % cycle;
      if (atBefore < CONTROL_RULES.bossSlamWarning && at >= CONTROL_RULES.bossSlamWarning && cycleNow === cycleBefore) this.previewSpouts.erupt(spots);
    }
    // Arrivée : celle du jeu (remous, eau verte, colonne, sortie de l'eau), rejouée toutes les BOSS_INTRO_SECONDS + 2 s.
    if (pose === "intro") {
      const cycle = BOSS_INTRO_SECONDS + 2;
      if (before === 0 || Math.floor(time / cycle) !== Math.floor(before / cycle)) {
        this.previewIntro = new BossIntro(this.bossSpot.x, this.bossSpot.z, {
          surface: (x, z) => this.waterAt(x, z),
          emit: (name, x, y, z, count, scale) => this.emitWater(name, x, y, z, count, scale),
        });
      }
      this.previewIntro?.update(dt);
      preview.model.emergence = this.previewIntro?.emergence ?? 1;
      preview.model.stain = this.previewIntro?.stain ?? 1;
    } else {
      this.previewIntro = null;
      preview.model.emergence = 1;
      preview.model.stain = 1;
    }
    preview.model.update(dt, pose !== "death", slamming);
    // Coups reçus : un sursaut toutes les BOSS_FLINCH_EVERY s (au plus vite, comme en jeu), de l'encre une fois sur trois. Après update,
    // qui ramène le modèle à la vie quand on quitte la pose Mort.
    if (pose === "hurt" && (before === 0 || Math.floor(time / BOSS_FLINCH_EVERY) !== Math.floor(before / BOSS_FLINCH_EVERY))) {
      preview.model.flinch();
      if (Math.floor(time / BOSS_FLINCH_EVERY) % 3 === 0) preview.model.ink();
    }
  }

  // --- Végétation dispersée ---

  private scatterRules: ScatterRule[] = [];
  private scatterEdited = false;
  private scatterMeshes: Mesh[] = [];
  scatterCount = 0;
  // Sol changé : la végétation sera retirée une fois le geste fini (pas à chaque image d'un trait).
  private scatterStale = false;

  get scatter(): ScatterRule[] {
    return this.scatterRules;
  }

  get mapSize(): number {
    return this.map?.size ?? 150;
  }

  // Règles de végétation dispersée, annulables.
  setScatter(rules: ScatterRule[]) {
    if (!this.doc || JSON.stringify(rules) === JSON.stringify(this.scatterRules)) return;
    const before = this.scatterRules;
    this.applyScatter(rules);
    this.doc.commitPaint({ kind: "scatter", before, after: rules } satisfies GroundPatch);
    this.onEdit();
  }

  private applyScatter(rules: ScatterRule[]) {
    this.scatterRules = rules;
    this.scatterEdited = true;
    this.rebuildScatter();
  }

  // Règles à garder dans le brouillon (si elles ont changé), ou undefined.
  get draftScatter(): ScatterRule[] | undefined {
    return this.scatterEdited ? this.scatterRules : undefined;
  }

  // Matériaux teintés de la végétation (copie du matériau de la pièce, couleur multipliée), par matériau et teinte.
  private tinted = new Map<string, Material>();
  private tintedMaterial(material: Material | null, tint: string): Material | null {
    if (!material) return null;
    const key = `${material.uniqueId}:${tint}`;
    let copy = this.tinted.get(key);
    if (!copy) {
      copy = material.clone(`${material.name}-${tint}`) ?? material;
      const color = Color3.FromHexString(tint);
      const pbr = copy as unknown as { albedoColor?: Color3 };
      const standard = copy as unknown as { diffuseColor?: Color3 };
      if (pbr.albedoColor) pbr.albedoColor = pbr.albedoColor.multiply(color);
      else if (standard.diffuseColor) standard.diffuseColor = standard.diffuseColor.multiply(color);
      this.tinted.set(key, copy);
    }
    return copy;
  }

  // Touffes affichées en instances légères : un maillage par pièce du décor, avec la matrice de chaque touffe.
  private rebuildScatter() {
    this.scatterStale = false;
    for (const mesh of this.scatterMeshes) mesh.dispose();
    this.scatterMeshes = [];
    this.scatterCount = 0;
    const grids = this.grids;
    const map = this.map;
    const paint = this.paint;
    if (!grids || !map || !paint) return;
    const surface = waterSurface(map);
    // Teintes encore utilisées : les matériaux teintés des autres sont libérés.
    const tints = new Set(this.scatterRules.map((rule) => rule.tint).filter(Boolean));
    for (const [key, material] of this.tinted) {
      if (tints.has(key.slice(key.indexOf(":") + 1))) continue;
      material.dispose(false, false);
      this.tinted.delete(key);
    }
    for (const rule of this.scatterRules) {
      // Lisière : la chance de pousser croît avec la distance aux sols nus.
      const fade = rule.fade ?? 0;
      const bare = fade > 0 ? paint.bareDistance(rule.layers) : null;
      const allowed = (x: number, z: number) => {
        if (paint.weightSum(x, z, rule.layers) <= 127 || mapHeight(grids, x, z) <= surface + 0.05) return 0;
        return bare ? Math.min(1, bare[paint.cellAt(x, z)] / fade) : 1;
      };
      // Matrice de placement de chaque touffe, rangées par pièce (16 nombres par touffe).
      const byAsset = new Map<string, number[]>();
      const placement = new Matrix();
      for (const item of scatter(rule, map.size, allowed)) {
        // Rotation autour de la verticale, taille, position : écrites directement (pas d'objet par touffe).
        const c = Math.cos(item.ry) * item.scale;
        const sn = Math.sin(item.ry) * item.scale;
        Matrix.FromValuesToRef(c, 0, -sn, 0, 0, item.scale, 0, 0, sn, 0, c, 0, item.x, mapHeight(grids, item.x, item.z), item.z, 1, placement);
        const list = byAsset.get(item.asset) ?? [];
        if (!list.length) byAsset.set(item.asset, list);
        for (let k = 0; k < 16; k++) list.push(placement.m[k]);
      }
      this.scatterCount += this.instanceScatter(byAsset, rule.tint, this.scatterMeshes);
    }
    // La couronne reprend les mêmes règles (ses touffes dépendent aussi de la peinture) ; si elle est à refaire, elle les
    // refera elle-même (sa peinture prolongée serait périmée).
    if (!this.rimStale) this.buildRimScatter();
  }

  // Touffes d'une règle en instances légères, ajoutées à « out » ; rend le nombre de touffes posées.
  // En jeu, sur téléphone et dans Safari : une touffe sur deux (mesuré le 2026-12-06 sur iPhone : sans l'herbe, 12 ms de
  // moins par image ; toutes les touffes de la carte sont dessinées à chaque image).
  private instanceScatter(byAsset: Map<string, number[]>, tint: string | undefined, out: Mesh[]): number {
    let total = 0;
    const placed = new Matrix();
    const combined = new Matrix();
    const thin = this.viewer && LOW_POWER;
    for (const [asset, all] of byAsset) {
      let placements = all;
      if (thin) {
        placements = [];
        for (let i = 0; i < all.length / 16; i += 2) for (let k = 0; k < 16; k++) placements.push(all[i * 16 + k]);
      }
      const count = placements.length / 16;
      const visual = this.createVisual(asset, "scatter-source");
      if (!visual) continue;
      // Matrices de toute la hiérarchie, des parents vers les enfants (un nœud neuf n'a pas encore celle de son parent).
      for (const node of [visual, ...visual.getDescendants(false)]) (node as TransformNode).computeWorldMatrix(true);
      for (const part of visual.getChildMeshes(false)) {
        const source = part instanceof InstancedMesh ? part.sourceMesh : (part as Mesh);
        if (!source.geometry) continue;
        const local = part.getWorldMatrix().clone();
        const mesh = new Mesh(`scatter-${asset}`, this.scene);
        source.geometry.applyToMesh(mesh);
        mesh.material = tint ? this.tintedMaterial(source.material, tint) : source.material;
        mesh.isPickable = false;
        // Les touffes reçoivent les ombres sans en projeter (des milliers : trop cher).
        mesh.receiveShadows = true;
        // Géométrie et orientation reprises telles quelles : ne pas copier source.sideOrientation (la racine glTF en
        // miroir est déjà dans « local »).
        const buffer = new Float32Array(placements.length);
        for (let i = 0; i < count; i++) {
          Matrix.FromArrayToRef(placements, i * 16, placed);
          local.multiplyToRef(placed, combined);
          combined.copyToArray(buffer, i * 16);
        }
        mesh.thinInstanceSetBuffer("matrix", buffer, 16, true);
        // Position de chaque touffe (teinte de la zone où elle pousse, voir previewZones).
        const spots = new Float32Array(count * 2);
        for (let i = 0; i < count; i++) {
          spots[i * 2] = placements[i * 16 + 12];
          spots[i * 2 + 1] = placements[i * 16 + 14];
        }
        this.scatterSpots.set(mesh, spots);
        // Les touffes couvrent la carte : le maillage n'est jamais écarté d'après sa boîte (celle d'une seule touffe).
        mesh.alwaysSelectAsActiveMesh = true;
        out.push(mesh);
      }
      visual.dispose();
      total += count;
    }
    return total;
  }

  // Touffes de la couronne : les règles de la carte sur la peinture prolongée, jusqu'à 24 m du bord, de plus en plus
  // clairsemées (pas dans l'eau, ni sur les chemins si la règle ne les vise pas).
  private buildRimScatter() {
    for (const mesh of this.rimScatter) mesh.dispose();
    this.rimScatter = [];
    const context = this.rimContext;
    const rimPaint = this.rimPaint;
    const map = this.map;
    if (!context || !rimPaint || !map) return;
    const { edge, half, seed } = context;
    const reach = 24;
    const waterLayer = this.paint?.layers.indexOf("flat-water") ?? -1;
    for (const rule of this.scatterRules) {
      const byAsset = new Map<string, number[]>();
      const placement = new Matrix();
      const allowed = (x: number, z: number) => {
        if (Math.abs(x) < half && Math.abs(z) < half) return 0;
        const { d } = nearestEdge(x, z, half);
        if (d > reach || rimPaintWeight(rimPaint, x, z, rule.layers) <= 127 || rimWet(x, z, half, edge) > 0.05) return 0;
        if (waterLayer >= 0 && rimPaintWeight(rimPaint, x, z, [waterLayer]) > 4) return 0;
        return 1 - Math.min(1, Math.max(0, (d - 10) / (reach - 10)));
      };
      for (const item of rimScatterItems(rule, half, reach, allowed)) {
        const c = Math.cos(item.ry) * item.scale;
        const sn = Math.sin(item.ry) * item.scale;
        Matrix.FromValuesToRef(c, 0, -sn, 0, 0, item.scale, 0, 0, sn, 0, c, 0, item.x, rimHeight(item.x, item.z, half, edge, seed), item.z, 1, placement);
        const list = byAsset.get(item.asset) ?? [];
        if (!list.length) byAsset.set(item.asset, list);
        for (let k = 0; k < 16; k++) list.push(placement.m[k]);
      }
      this.instanceScatter(byAsset, rule.tint, this.rimScatter);
    }
    for (const mesh of this.rimScatter) mesh.setEnabled(this.rimEnabled);
  }

  // Niveau de l'eau à garder dans le brouillon (s'il a changé), ou undefined.
  get draftWaterLevel(): number | undefined {
    return this.waterEdited && this.map ? this.map.waterLevel : undefined;
  }

  // Brouillard de guerre : un voile sombre sur le sol (et sur l'eau), troué autour du point regardé (rayon réglable).
  private buildFog(map: GameMap, grids: MapGrids) {
    const fog = CreateGround("map-fog", { width: map.size, height: map.size, subdivisions: map.size }, this.scene);
    const positions = fog.getVerticesData(VertexBuffer.PositionKind)!;
    for (let i = 0; i < positions.length; i += 3) positions[i + 1] = Math.max(mapHeight(grids, positions[i], positions[i + 2]), waterSurface(map)) + 0.08;
    fog.setVerticesData(VertexBuffer.PositionKind, positions, true);
    fog.isPickable = false;
    const texture = new DynamicTexture("map-fog-texture", FOG_RESOLUTION, this.scene, false);
    texture.hasAlpha = true;
    const material = new StandardMaterial("map-fog-material", this.scene);
    material.diffuseColor = Color3.Black();
    material.specularColor = Color3.Black();
    material.emissiveColor = new Color3(0.02, 0.03, 0.06);
    material.disableLighting = true;
    material.opacityTexture = texture;
    material.backFaceCulling = false;
    fog.material = material;
    this.fogTexture = texture;
    this.fogMesh = fog;
  }

  private drawFog() {
    const texture = this.fogTexture;
    const grids = this.grids;
    if (!texture || !grids || !this.fogMesh) return;
    const focus = this.focus;
    const drawn = this.fogDrawn;
    this.fogMesh.isVisible = this.fogEnabled;
    if (!this.fogEnabled) return;
    if (focus && Math.hypot(focus.x - drawn.x, focus.z - drawn.z) < FOG_REDRAW && drawn.radius === this.fogRadius && drawn.enabled) return;
    const ctx = texture.getContext() as CanvasRenderingContext2D;
    const scale = FOG_RESOLUTION / (grids.half * 2);
    ctx.clearRect(0, 0, FOG_RESOLUTION, FOG_RESOLUTION);
    ctx.fillStyle = `rgba(0, 0, 0, ${FOG_DARKNESS})`;
    ctx.fillRect(0, 0, FOG_RESOLUTION, FOG_RESOLUTION);
    if (focus) {
      // Du monde au pixel : x vers la droite, z vers le haut de l'image (la texture est retournée à l'affichage).
      const px = (focus.x + grids.half) * scale;
      const py = (grids.half - focus.z) * scale;
      const r = this.fogRadius * scale;
      ctx.globalCompositeOperation = "destination-out";
      const gradient = ctx.createRadialGradient(px, py, r * 0.85, px, py, r);
      gradient.addColorStop(0, "rgba(0, 0, 0, 1)");
      gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    }
    texture.update(true);
    this.fogDrawn = { x: focus?.x ?? NaN, z: focus?.z ?? NaN, radius: this.fogRadius, enabled: this.fogEnabled };
  }

  // Bibliothèques de décors : chaque pièce est un enfant direct de la racine de sa bibliothèque (cachée), copiée en
  // instances partagées pour chaque objet de la carte.
  // Toutes les pièces du catalogue chargées (la couronne attend).
  private templatesReady = false;
  private detachedTemplates: AbstractMesh[] = [];
  private async loadTemplates() {
    const options = { pluginOptions: { gltf: { animationStartMode: GLTFLoaderAnimationStartMode.NONE } } };
    // Une bibliothèque en échec n'empêche pas les autres (ni la couronne).
    await Promise.allSettled(
      // En jeu : seulement les bibliothèques des pièces de la carte.
      (this.viewer && this.map ? mapDecorLibraries(this.map) : CATALOG.libraries).map(async ({ pack, file }) => {
        // Published game: the libraries reduced to this map's pieces (models/decor/<map>/, see build-map-decor);
        // otherwise the editor's.
        const url = this.viewer && this.map && import.meta.env.PROD ? assetUrl(mapDecorPath(this.map, file)) : `/dev-models/decor/${file}`;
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
        if (this.map?.skyArena && pack === "arena-kit") (this.stone ??= createArenaStone(this.scene)).repaint(container.materials);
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
    return this.viewer && !!this.map?.skyArena && !object.pit && !object.slide;
  }

  private behindStands(object: MapObject): boolean {
    if (!this.map?.skyArena || !this.map.skyPlatform) return false;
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
    const painted = this.map?.skyArena && /\/Drape_/.test(object.asset) ? PAINTED_DRAPES.indexOf(object.id) : -1;
    if (painted >= 0) {
      for (const mesh of anchor.getChildMeshes(false)) mesh.dispose();
      (this.drapes ??= createArenaDrapes(this.scene)).hang(painted, anchor);
    }
    // So are its awnings, with all that holds them.
    if (this.map?.skyArena && isPaintedAwning(object.asset)) {
      for (const mesh of anchor.getChildMeshes(false)) mesh.dispose();
      (this.awnings ??= createArenaAwnings(this.scene)).hang(object.asset, anchor);
    }
    // So are its pillars, the surrounds of its gates, its braziers and its statues; the grilles and the blocks of the gates stay.
    if (this.map?.skyArena && isCarved(object.asset)) {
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

  // --- Lumière des rives et lampes ---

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

  // Rive du point regardé (ou du personnage) : la lumière glisse vers le jour ou la nuit ; lampes et lueurs suivent.
  private updateBanks(dt: number) {
    if (!this.paint || !this.map || !this.groundMaterial) return;
    if (this.banksStale && !this.stroke) {
      this.banksStale = false;
      this.banks = computeBanks(this.paint, this.starts[0] ?? { x: 0, z: 0 });
    }
    const at = this.player ? { x: this.player.root.position.x, z: this.player.root.position.z } : this.focus;
    let target = this.night;
    this.skyArena?.update(dt);
    this.flames?.update(dt);
    if (!this.bankLighting) target = 0;
    else if (this.forcedNight !== null) target = this.forcedNight;
    // Sky arena: both halves are in view at once, so the light does not switch from day to night with the point
    // looked at; it stays that of a clear day, slightly dimmed (the stone of the half of Dusk is dark by itself).
    else if (this.banks && at) {
      // Contrôle de zones : une zone tenue prend la lumière de son camp (jour de l'Aube, nuit du Crépuscule) ; une zone
      // neutre garde celle de sa rive.
      const owner = this.zoneOwners[this.zoneAt(at.x, at.z)];
      const bank = bankAt(this.banks, this.map.size, at.x, at.z);
      if (owner !== null && owner !== undefined) target = owner;
      else if (bank !== BANK.water) target = bank === BANK.crepuscule ? 1 : 0;
    }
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
    } else if (!this.lightApplied || Math.abs(target - this.night) > 1e-3) {
      this.lightApplied = true;
      this.night += (target - this.night) * (1 - Math.exp(-1.8 * dt));
      applyBankLight(this.scene, this.skyLight, this.sun, this.night);
    }
    // Lampes les plus proches du point regardé : leur halo au sol, plus fort de nuit. La liste n'est refaite que si les
    // décors ont changé ou si le point regardé a bougé de plus de 2 m.
    // In a sky arena the light is steady and rather bright: the fires keep a strength of their own.
    const strength = this.skyArena ? SKY_ARENA_LAMPS_DAY + SKY_ARENA_LAMPS_NIGHT * this.night : 0.25 + 0.75 * this.night;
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
    this.mark("rives·lumière");
    this.updateCharacterLights(strength);
    this.mark("rives·lampes");
    if (this.ambienceEnabled && this.grids) {
      this.ambience ??= new Ambience(this.scene);
      if (this.emittersStale) {
        this.emittersStale = false;
        this.ambience.setSources(this.emitterSources());
      }
      const { grids, map, banks } = this;
      const size = map.size / 2;
      // Couronne affichée : pollen, papillons et lucioles continuent sur ses 18 premiers mètres (sol et rive du bord).
      const rim = this.rimEnabled ? this.rimContext : null;
      const outside = (x: number, z: number) => Math.abs(x) >= size || Math.abs(z) >= size;
      const onEdge = (v: number) => Math.max(-size, Math.min(size, v));
      this.ambience.update(at, dt, this.night, {
        height: (x, z) => (rim && outside(x, z) ? rimHeight(x, z, rim.half, rim.edge, rim.seed) : mapHeight(grids, x, z)),
        // A sky arena has no banks: none of their particles (pollen, butterflies, fireflies, mist).
        bank: (x, z) => (this.skyArena ? NO_BANK : rim && outside(x, z) ? (rimWet(x, z, rim.half, rim.edge) > 0.05 ? BANK.water : rim.edge.bank(onEdge(x), onEdge(z))) : banks ? bankAt(banks, map.size, x, z) : BANK.aube),
        // Rivière peinte, ou plan d'eau de la carte s'il y en a un.
        waterSurface: (x, z) => Math.max(this.waterSurface(x, z), map.waterLevel > NO_WATER ? map.waterLevel : -Infinity),
        half: rim ? size + 18 : size,
      });
    }
    this.mark("rives·particules");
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
        const own = this.skyArena ? SKY_ARENA_LAMPS_DAY + SKY_ARENA_LAMPS_NIGHT * this.nightAt(lamp.x, lamp.z) : strength;
        lamp.intensity = 0.55 * own * (lamp.flicker === undefined ? 1 : 0.8 + 0.4 * flameFlicker(this.flickerTime, lamp.flicker));
      }
      // The spells under way, the strongest first, light the ground more where it is dark.
      const glow = (x: number, z: number) => SPELL_GLOW_DAY + (SPELL_GLOW_NIGHT - SPELL_GLOW_DAY) * this.nightAt(x, z);
      const lit = spells
        ? this.spellLights
            .sort((a, b) => b.intensity - a.intensity)
            .slice(0, SPELL_LAMPS)
            .map((light) => ({ x: light.x, z: light.z, radius: light.radius, intensity: light.intensity * glow(light.x, light.z), color: light.color }))
        : [];
      // Spells take the places of the farthest lamps of the map, only while they shine.
      const lamps = lit.length ? [...this.lamps.slice(0, GROUND_LAMPS - lit.length), ...lit] : this.lamps;
      this.groundMaterial.setLamps(lamps);
      this.rimGround?.setLamps(lamps);
      for (const material of this.glowMaterials.values()) material.alpha = strength;
    }
  }

  // Émetteurs posés sur les décors, dans le monde (gardés tant que les décors ne changent pas).
  private emitterSources(): AmbienceSource[] {
    this.emitterCache ??= (this.doc?.list() ?? []).filter((o) => o.emitter).map((o) => ({ kind: o.emitter!.kind, colors: emitterColors(o.emitter!.color), ...partPosition(o, "emitter") }));
    return this.emitterCache;
  }

  // Personnages dans l'eau : un rond autour des jambes de temps en temps à l'arrêt, à la suite en marchant (le sillage),
  // et des éclaboussures à chaque pas en courant ; sur le sable sec, du sable remué et un peu de poussière à chaque pas ; le bruit du pas dans l'eau pour son propre personnage seulement (les
  // autres ont leurs pas, voir GameAudio). En jeu, les autres personnages vivants sont donnés par le jeu (waders).
  waders: { id: string; position: { x: number; y: number; z: number } }[] = [];
  private wading = new Map<string, { last: { x: number; z: number } | null; ring: number; step: number; speed: number }>();
  private updateWading(dt: number) {
    const ambience = this.ambience;
    if (!ambience || dt <= 0) return;
    const self = this.player?.root.position ?? this.litCharacter?.position;
    const seen = new Set<string>();
    if (self) this.wade("self", self, true, dt, ambience, seen);
    for (const wader of this.waders) this.wade(wader.id, wader.position, false, dt, ambience, seen);
    for (const id of this.wading.keys()) if (!seen.has(id)) this.wading.delete(id);
  }

  // Sand under the feet at (x, z): painted there, and not the stairs of the open trapdoor.
  onSand(x: number, z: number): boolean {
    const paint = this.paint;
    const layer = paint?.layers.indexOf("flat-sand") ?? -1;
    return !!paint && layer >= 0 && paint.weightSum(x, z, [layer]) > 127 && this.pitDrop(x, z) === 0;
  }

  private wade(id: string, p: { x: number; y: number; z: number }, own: boolean, dt: number, ambience: Ambience, seen: Set<string>) {
    seen.add(id);
    let state = this.wading.get(id);
    if (!state) this.wading.set(id, (state = { last: null, ring: 0, step: 0, speed: 0 }));
    const last = state.last;
    state.last = { x: p.x, z: p.z };
    // Rivière peinte, ou plan d'eau de la carte.
    const level = this.map && this.map.waterLevel > NO_WATER ? this.map.waterLevel : -Infinity;
    const surface = Math.max(this.waterSurface(p.x, p.z), level);
    // Les pieds sous l'eau (pas sur le pont, pas sur la berge).
    const speed = last ? Math.hypot(p.x - last.x, p.z - last.z) / dt : 0;
    state.speed += (Math.min(speed, 20) - state.speed) * (1 - Math.exp(-6 * dt));
    const moving = state.speed > 0.5;
    if (!(p.y < surface - 0.05)) {
      state.ring = 0;
      // On dry sand (the arena): each step stirs the sand and kicks up a few grains.
      state.step -= dt;
      if (moving && state.step <= 0 && this.onSand(p.x, p.z)) {
        state.step = 0.3;
        ambience.emit("sand-print", p.x, p.y + 0.03, p.z);
        ambience.emit("sand-kick", p.x, p.y + 0.05, p.z, 7);
        // (Its dust is the puffs of SandDust, at each real step.)
      }
      return;
    }
    // En se mettant à marcher : le prochain rond ne se fait pas attendre.
    if (moving) state.ring = Math.min(state.ring, 0.28);
    state.ring -= dt;
    if (state.ring <= 0) {
      state.ring = moving ? 0.28 : 1.1;
      ambience.emit("wade-ring", p.x, surface + 0.02, p.z);
    }
    state.step -= dt;
    if (moving && state.step <= 0) {
      state.step = 0.32;
      ambience.emit("wade-splash", p.x, surface + 0.05, p.z, 7);
      if (!own) return;
      // Bruit du pas dans l'eau : une des 8 prises du catalogue (Fantasy Sound Library), au hasard, un peu variée.
      const volume = WADE_VOLUME * Math.max(0, this.soundMix.wade ?? 1);
      void audio.playTrack(`Footstep_Water_0${Math.floor(Math.random() * 8)}`, { volume, rate: 0.94 + Math.random() * 0.12 });
    }
  }

  // A fighter fell: the spectators of a sky arena roar, those of the camp that struck (0 Dawn, 1 Dusk) most of all.
  crowdCheer(camp?: number) {
    this.ambienceAudio?.cheer();
    this.spectators?.cheer(camp);
  }

  // Ce que le personnage entend : nuit, distance à l'eau (refaite 3 fois par seconde), fontaine et brasero les plus
  // proches et leur côté vu de la caméra.
  private updateAmbienceAudio(dt: number) {
    const sound = this.ambienceAudio;
    const p = this.player?.root.position ?? this.litCharacter?.position;
    const camera = this.player?.camera ?? this.listenerCamera;
    if (!p || !camera || !sound) return;
    this.riverCheck -= dt;
    const water = this.hearWater;
    if (this.riverCheck <= 0 && water) {
      this.riverCheck = 0.33;
      let best = Infinity;
      for (let dz = -22; dz <= 22; dz += 1)
        for (let dx = -22; dx <= 22; dx += 1) {
          const d = Math.hypot(dx, dz);
          if (d < best && d <= 22 && water(p.x + dx, p.z + dz)) best = d;
        }
      this.riverDistance = best;
    }
    const right = camera.getDirection(Vector3.Right());
    const nearest = (...kinds: string[]) => {
      let found = { distance: Infinity, pan: 0 };
      for (const source of this.emitterSources()) {
        if (!kinds.includes(source.kind)) continue;
        const dx = source.x - p.x;
        const dz = source.z - p.z;
        const distance = Math.hypot(dx, dz);
        if (distance < found.distance) found = { distance, pan: distance > 0.5 ? (dx * right.x + dz * right.z) / distance : 0 };
      }
      return found;
    };
    // Rive entendue : celle du personnage, même quand la lumière des rives est coupée (fondu d'environ une seconde).
    const bank = this.banks && this.map ? bankAt(this.banks, this.map.size, p.x, p.z) : BANK.aube;
    if (bank !== BANK.water) this.heardNight += ((bank === BANK.crepuscule ? 1 : 0) - this.heardNight) * (1 - Math.exp(-1.8 * dt));
    this.bankMusic?.update(this.heardNight);
    // Case « Ambiance des rives » décochée : silence (la musique, elle, suit le bouton « Son »).
    const mute = this.ambienceEnabled ? 1 : 0;
    const far = { distance: Infinity, pan: 0 };
    sound.update(dt, {
      night: this.heardNight,
      river: mute ? this.riverDistance : Infinity,
      fountain: mute ? nearest("spray") : far,
      brazier: mute ? nearest("embers", "ashes") : far,
      volume: mute,
    });
  }

  setAmbience(enabled: boolean) {
    this.ambienceEnabled = enabled;
    this.ambience?.setEnabled(enabled);
  }

  setBankLighting(enabled: boolean) {
    this.bankLighting = enabled;
    if (!enabled) {
      this.night = 0;
      applyBankLight(this.scene, this.skyLight, this.sun, 0);
    }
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
    // Les boîtes de collision comptent dans l'emprise des décors (openWater) : à remesurer.
    this.footprints = new WeakMap();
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
    this.releaseBoss();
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
    // Le Kraken se déplace ou se tourne, il ne s'agrandit pas.
    if (this.bossHandle) {
      if (mode === "scale") this.releaseBoss();
      else {
        this.selectBoss();
        return;
      }
    }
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
    if (this.bossHandle) {
      this.endBossDrag(this.bossHandle);
      return;
    }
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
        if ((this.stroke || this.sculpting || this.erasingDecor) && !(event.buttons & 1)) this.endStroke();
        if (this.stroke && this.pointerGround) this.continueStroke(this.pointerGround);
        if (this.erasingDecor && this.pointerGround) this.eraseAt(this.pointerGround);
        this.showBrush();
      }
      return;
    }
    if (this.tool === "path") {
      // Un clic (sans glisser) ajoute un point au tracé ; l'appui seul ne compte pas (Babylon peut le signaler deux fois).
      if (event.button !== 0) return;
      if (info.type === PointerEventTypes.POINTERDOWN) this.pointerDown = { x: event.clientX, y: event.clientY };
      else if (info.type === PointerEventTypes.POINTERUP && this.pointerDown) {
        const moved = Math.hypot(event.clientX - this.pointerDown.x, event.clientY - this.pointerDown.y);
        this.pointerDown = null;
        const at = this.groundAtPointer();
        if (moved <= slop && at) this.addPathPoint(at);
      }
      return;
    }
    if (this.tool !== "decor") {
      if (event.button !== 0) return;
      if (info.type === PointerEventTypes.POINTERDOWN) {
        // Un geste est déjà en cours (Babylon peut signaler deux fois le même appui) : il continue.
        if (this.stroke || this.sculpting || this.erasingDecor || this.pendingTouch !== null) return;
        const pointerId = event.pointerId;
        const invert = event.shiftKey;
        if (!touch) this.startGroundGesture(pointerId, invert);
        else
          this.pendingTouch = window.setTimeout(() => {
            this.pendingTouch = null;
            this.startGroundGesture(pointerId, invert);
          }, TOUCH_DELAY);
      } else if (info.type === PointerEventTypes.POINTERUP) {
        // Toucher bref : le geste part quand même (une touche de peinture).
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
    // Le plus proche sous la souris : un décor, ou le Kraken (sa boîte invisible ; ses poignées, un clic ailleurs le quitte).
    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (mesh) => mesh.isPickable && (!!objectIdOf(mesh) || (this.bossEditable && mesh.name === "map-kraken-pick")));
    if (pick?.hit && pick.pickedMesh?.name === "map-kraken-pick") {
      this.selectBoss();
      return;
    }
    this.releaseBoss();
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
    if (at && this.tool === "erase") {
      this.erasingDecor = new Map();
      this.eraseAt(at);
    } else if (at && this.tool === "paint") this.startStroke(at, pointerId);
    else if (at) this.startSculpt(at, pointerId, invert);
  }

  private cancelPendingTouch() {
    if (this.pendingTouch === null) return;
    window.clearTimeout(this.pendingTouch);
    this.pendingTouch = null;
  }

  // --- Écran tactile ---
  // Un doigt : l'outil (peindre, modeler, choisir ou poser un décor), et en mode Décors, glisser fait regarder autour.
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
    this.releaseBoss();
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
      waterLevel: this.map?.waterLevel ?? NO_WATER,
      scatter: this.scatterRules,
      starts: this.starts,
      control: this.control,
      music: this.music,
      soundMix: this.soundMix,
      pathPoints: this.pathPoints.length,
      moving: this.lightHandle?.part ?? null,
    };
  }

  // Carte à enregistrer : la carte chargée avec les objets édités.
  async mapToSave(): Promise<GameMap | null> {
    if (!this.map || !this.doc || !this.paint) return null;
    const objects = this.doc.list();
    const data = await this.paintData();
    if (data === null) return null;
    const heights = this.reliefEdited ? this.heightsData() : this.map.heights;
    if (heights === null) return null;
    const saved: GameMap = { ...this.map, heights, paint: { layers: [...this.paint.layers], data }, objects };
    if (this.scatterRules.length) saved.scatter = this.scatterRules;
    else delete saved.scatter;
    saved.starts = this.starts;
    if (saved.skyArena) delete saved.control;
    else saved.control = this.control;
    if (this.music.aube || this.music.crepuscule) saved.music = this.music;
    else delete saved.music;
    if (Object.keys(this.soundMix).length) saved.soundMix = this.soundMix;
    else delete saved.soundMix;
    // Géométrie de jeu (serveur et client) : boîtes des décors, dessus des décors praticables, eau.
    saved.play = this.playData(objects);
    saved.zones = this.zonesWithWater(saved);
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

  // Zones de la carte avec l'eau peinte (drapeau MAP_ZONE.water au point de grille dont la case est à plus de moitié en
  // « Eau ») ; les autres drapeaux restent.
  private zonesWithWater(map: GameMap): string {
    const zones = decodeBase64(map.zones);
    const paint = this.paint;
    const layer = paint?.layers.indexOf("flat-water") ?? -1;
    const side = map.size + 1;
    const half = map.size / 2;
    for (let iz = 0; iz < side; iz++)
      for (let ix = 0; ix < side; ix++) {
        const i = iz * side + ix;
        const wet = !!paint && layer >= 0 && paint.weightSum(Math.min(half - 0.01, ix - half), Math.min(half - 0.01, iz - half), [layer]) > 127;
        zones[i] = wet ? zones[i] | MAP_ZONE.water : zones[i] & ~MAP_ZONE.water;
      }
    return encodeBase64(zones);
  }

  // Point regardé : le sol au centre de l'écran, recalculé seulement quand la caméra bouge.
  private tick() {
    this.updateBoss(Math.min(0.1, this.engine.getDeltaTime() / 1000));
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
    // Poids peints depuis l'image précédente : renvoyés une fois à la carte graphique.
    if (this.paintChanged && this.paint) {
      this.paintChanged = false;
      this.groundMaterial?.updateMix(this.paint.mix);
    }
    if (this.scatterStale && !this.stroke && !this.sculpting) this.rebuildScatter();
    // Rivière : refaite quand la peinture ou le relief changent (pas pendant un geste).
    // Après les rives (sa couleur en dépend) : pas tant qu'elles restent à recalculer.
    if (this.riverStale && !this.stroke && !this.sculpting && this.banks && !this.banksStale) this.rebuildRiver();
    // Couronne : refaite après une retouche (pas pendant un geste : elle recrée quelque 700 décors).
    // Après la rivière (l'eau qui sort de la carte prend sa surface).
    if (this.rimStale && this.banks && !this.banksStale && !this.riverStale && this.templatesReady && !this.stroke && !this.sculpting) this.rebuildRim();
    if (this.startsStale && !this.sculpting) this.drawStarts();
    this.updateBanks(Math.min(this.engine.getDeltaTime() / 1000, 0.1));
    // Ombres refaites seulement quand elles changent, sauf en mode jeu (personnages animés).
    this.shadows.setOnDemand(!this.player);
    if (this.player) {
      // La zone ombrée suit le personnage.
      this.shadows.update(this.shadowFocus.copyFrom(this.player.root.position));
      this.player.step(Math.min(this.engine.getDeltaTime() / 1000, 0.1));
      this.updateAmbienceAudio(Math.min(this.engine.getDeltaTime() / 1000, 0.1));
      this.updateWading(Math.min(this.engine.getDeltaTime() / 1000, 0.1));
      // Le brouillard de vision et le point affiché suivent le personnage.
      this.focus = { x: this.player.root.position.x, z: this.player.root.position.z };
      this.drawFog();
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
    // La zone ombrée (86 m de côté, comme en jeu) suit le point regardé.
    if (this.focus && this.grids) this.shadows.update(this.shadowFocus.set(this.focus.x, mapHeight(this.grids, this.focus.x, this.focus.z), this.focus.z));
    this.drawFog();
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
    const paint = this.paint!;
    const waterLayer = paint.layers.indexOf("flat-water");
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
      water: (x: number, z: number) => waterLayer >= 0 && paint.weightSum(x, z, [waterLayer]) > 127,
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
    this.hearWater = world.water;
    this.riverDistance = Infinity;
    this.riverCheck = 0;
    this.heardNight = this.night;
    this.wading.clear();
    this.ambienceAudio = new AmbienceAudio(audio.output, !!this.map?.skyArena);
    this.bankMusic = new BankMusic(audio.musicOutput, this.music);
    this.ambienceAudio.setMix(this.soundMix);
    this.bankMusic.setMix(this.soundMix);
    this.scene.activeCamera = this.player.camera;
    // Les zones de préparation et le tracé de chemin en cours sont invisibles en jeu.
    for (const ring of this.startRings) ring.setEnabled(false);
    this.bossPreview?.anchor.setEnabled(false);
    this.pathLine?.setEnabled(false);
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
    this.bankMusic?.dispose();
    this.bankMusic = null;
    this.hearWater = null;
    player.dispose();
    for (const ring of this.startRings) ring.setEnabled(true);
    this.bossPreview?.anchor.setEnabled(true);
    this.pathLine?.setEnabled(this.tool === "path");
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
      scattered: this.scatterCount,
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
    this.bossHandle = null;
    this.disposed = true;
    this.trapChain?.stop();
    this.gatesChain?.stop();
    this.bossPreview?.model.dispose();
    this.bossPreview = null;
    if (this.viewer) {
      this.ambience?.dispose();
      this.ambienceAudio?.dispose();
      this.bankMusic?.dispose();
      this.disposeCharacterLights();
      this.groundMaterial?.dispose();
      for (const mesh of this.detachedTemplates) mesh.dispose(false, true);
      this.detachedTemplates = [];
      this.camera.dispose();
      return;
    }
    this.player?.dispose();
    this.ambienceAudio?.dispose();
    this.bankMusic?.dispose();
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

// Part de l'empreinte de la carte due à la végétation dispersée et aux zones de préparation (rien sans elles : les
// brouillons d'avant restent valables).
export function scatterKey(map: GameMap): string {
  // Zones de préparation : rien sans zones, pour la même raison.
  return (
    (map.scatter?.length ? JSON.stringify(map.scatter) : "") +
    (map.starts?.length ? JSON.stringify(map.starts) : "") +
    (map.music?.aube || map.music?.crepuscule ? JSON.stringify(map.music) : "") +
    (map.soundMix && Object.keys(map.soundMix).length ? JSON.stringify(map.soundMix) : "")
  );
}

// Surface de l'eau sur laquelle se pose le voile du brouillard (-∞ sans eau).
function waterSurface(map: GameMap): number {
  return map.waterLevel > NO_WATER ? map.waterLevel : -Infinity;
}

// Hauteur moyenne du bord de la carte (l'herbe plate autour s'y pose).
function edgeHeight(grids: MapGrids, size: number): number {
  const half = size / 2;
  let edge = 0;
  for (let i = 0; i <= size; i++) {
    const t = -half + i;
    edge += mapHeight(grids, t, -half) + mapHeight(grids, t, half) + mapHeight(grids, -half, t) + mapHeight(grids, half, t);
  }
  return edge / (4 * (size + 1));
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

// Téléphone et tablette : les petits décors (cailloux, touffes d'herbe, fleurs, nénuphars…) ne projettent pas d'ombre.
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

