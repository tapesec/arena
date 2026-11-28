import { useEffect, useMemo, useRef, useState } from "react";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Ray } from "@babylonjs/core/Culling/ray";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { Engine } from "@babylonjs/core/Engines/engine";
import { GizmoManager } from "@babylonjs/core/Gizmos/gizmoManager";
import { PointerEventTypes, type PointerInfo } from "@babylonjs/core/Events/pointerEvents";
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { Material } from "@babylonjs/core/Materials/material";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
// Instances légères (végétation dispersée) : ajoute thinInstanceSetBuffer aux maillages.
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { UtilityLayerRenderer } from "@babylonjs/core/Rendering/utilityLayerRenderer";
import { Scene } from "@babylonjs/core/scene";
import { GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF/glTFFileLoader";
import { registerBuiltInLoaders } from "@babylonjs/loaders/dynamic";
import { CLASSES, MAP_EMITTER_KINDS, SOUND_MIX_KEYS, MAP_ZONE, WALK_NONE, WALK_RESOLUTION, decodeBase64, encodeBase64, type MapPlay, type MapMusic, type MapSoundMix, type MapEmitterKind, decodeGrids, encodeHeights, type MapStart, mapHeight, NO_WATER, type ScatterRule, type GameMap, type MapCollision, type MapGrids, type MapObject } from "@arena/shared";
import catalogJson from "./mapCatalog.json";
import { assetUrl } from "./assets";
import { createLights, createSky, GROUND_TEXTURES } from "./game/environment";
import { GROUND_PAINT_TEXTURES, GroundPaintMaterial, type GroundLamp } from "./game/groundPaintMaterial";
import { GroundPaintGrid, unionRect, type Brush, type PaintPatch, type PaintRect } from "./groundPaint";
import { MAX_SCATTER, rimScatterItems, scatter } from "./scatter";
import { HeightGrid, MAX_HEIGHT, unionHeightRect, type HeightPatch, type HeightRect, type SculptBrush } from "./terrainSculpt";
import { centerOf, fingerprint, MapDocument, round, type Change, type MapDraft } from "./mapEditing";
import { CharacterAssets } from "./game/characterAssets";
import { applyBankLight, BANK, bankAt, computeBanks } from "./bankLighting";
import { Ambience, type AmbienceSource } from "./ambience";
import { digRiverBed, MAX_DEPTH, riverField, type RiverField } from "./riverWater";
import { BANK_ASSETS, bankProps, paintBanks, shoreDistance, waterCells } from "./riverBanks";
import { extendPaint, nearestEdge, RIM_WIDTH, rimHeight, rimPaintWeight, rimProps, rimWet, type RimEdge, type RimPaint } from "./mapRim";
import { AmbienceAudio, availableMusic, BankMusic, MUSIC_TRACKS } from "./ambienceAudio";
import { audio } from "./audio/AudioManager";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { Light } from "@babylonjs/core/Lights/light";
import { Shadows } from "./game/shadows";
import { MapPlayer } from "./mapPlay";
import { walkObstacles } from "./mapWalk";
import { PATH_STYLES, paintPath, pathProps, type PathPoint, type PathStyle } from "./pathTrace";
import { CreateLines } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";

// Onglet « Carte » de animation-lab.html : l'arène (packages/shared/src/maps/arene.json) en 3D, avec une
// caméra libre, l'aperçu du brouillard de guerre à rayon réglable, un compteur de charge, et l'édition des décors :
// sélection (Maj + clic pour en ajouter), poignées de déplacement et de rotation, pose depuis le catalogue, copier-coller,
// duplication, suppression, groupes, annuler et rétablir, collisions affichées, enregistrement ; et la peinture du sol
// (mode « Sol » : pinceau de textures).

interface CatalogItem {
  id: string;
  pack: string;
  name: string;
  category: string;
  min: number[];
  max: number[];
  collision: string;
}
interface DecorCatalog {
  libraries: { pack: string; file: string }[];
  items: CatalogItem[];
}
const CATALOG = catalogJson as DecorCatalog;
// Mode jeu : une surface de décor praticable est un mur si sa normale monte de moins que ça (pente de plus de 60°).
const WALL_NORMAL_Y = 0.5;
// Lampes qui éclairent le personnage du mode jeu (les plus proches de lui).
const CHARACTER_LAMPS = 4;
// Volume d'un pas dans l'eau (réglette « Pas dans l'eau » : multiplicateur).
const WADE_VOLUME = 0.5;
const EMITTER_LABELS: Record<MapEmitterKind, string> = { smoke: "fumée", embers: "braises", leaves: "feuilles mortes", spray: "bruine" };
// Force des lampes sur le personnage (au plus fort, la nuit), contre la lune et le ciel.
const LAMP_ON_CHARACTER = 2.4;
// Deux clics plus rapprochés (ms) : un double-clic.
const DOUBLE_CLICK_MS = 400;

// Partie d'un décor placée par rapport à lui (lumière, émetteur de particules).
type HandlePart = "light" | "emitter";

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

// Images à attendre avant de préparer de nouveau le matériau d'une pièce qui vient d'être assombrie (voir tick).
const SHADE_REFRESH_FRAMES = 5;
// Couleurs des zones de préparation dans l'éditeur (première, deuxième).
const START_COLORS = [Color3.FromHexString("#3b7bff"), Color3.FromHexString("#ff4a3b")];
// Zone de préparation par défaut : rayon des zones du jeu aujourd'hui (START_ZONES).
const START_RADIUS = 8;
// Personnages du mode jeu, dans l'ordre de l'écran de choix.
const CLASS_LIST = Object.values(CLASSES);
const CATALOG_ITEMS = new Map(CATALOG.items.map((item) => [item.id, item]));

// Noms des packs dans le menu des décors.
const PACK_LABELS: Record<string, string> = {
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
  "lp-env": "Nature low poly (LowPoly Environment)",
};

const COLLISION_LABELS: Record<MapCollision, string> = {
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
const FOG_DEFAULT = 35;
const FOG_MIN = 10;
const FOG_MAX = 150;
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
// Décalage des copies faites par « Dupliquer » (m).
const DUPLICATE_OFFSET = 2;
// Brouillon d'édition gardé dans le navigateur.
const DRAFT_KEY = "arena.mapDraft";
const MAP_FILE = "/__dev-file/arene";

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
  | { kind: "music"; before: MapMusic; after: MapMusic }
  | { kind: "soundMix"; before: MapSoundMix; after: MapSoundMix };
// Pinceau de relief par défaut.
export const DEFAULT_SCULPT: SculptBrush = { mode: "raise", radius: 4, hardness: 0.3, strength: 0.5 };
// Pinceau par défaut, et bornes de son rayon (m).
const DEFAULT_BRUSH: Brush = { layer: 2, radius: 2, hardness: 0.5, strength: 1 };
export const BRUSH_MIN = 0.25;
export const BRUSH_MAX = 20;
// Écart entre deux touches du pinceau le long d'un trait (part du rayon).
const BRUSH_SPACING = 0.25;

class MapStage {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: UniversalCamera;
  private grids: MapGrids | null = null;
  private map: GameMap | null = null;
  private fogTexture: DynamicTexture | null = null;
  private fogMesh: Mesh | null = null;
  private instrumentation: SceneInstrumentation;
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
  private gizmos: GizmoManager;
  private gizmoLayer: UtilityLayerRenderer;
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
  private lightApplied = false;
  // Lampes qui éclairent le sol (les plus proches du point regardé), recalculées si les décors changent ou si l'on bouge.
  private lamps: GroundLamp[] = [];
  private lampsAt: { x: number; z: number } | null = null;
  private lampsStale = true;
  private lampsDirty = true;
  private lampStrength = -1;
  // Lueurs des lampes (un panneau tourné vers la caméra par décor allumé), et leurs matériaux par couleur.
  private glows = new Map<string, Mesh>();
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

  constructor(canvas: HTMLCanvasElement) {
    registerBuiltInLoaders();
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
    this.buildGround(map, grids);
    this.buildWater(map);
    this.buildFog(map, grids);
    await this.loadTemplates();
    if (this.disposed) return;
    // Brouillon repris : la carte en cours d'édition, marquée comme non enregistrée (l'historique d'annulation, lui, ne
    // survit pas au rechargement).
    const objects = draft?.objects ?? map.objects;
    this.doc = new MapDocument(objects, !!draft, (patch, side) => this.applyPatch(patch as GroundPatch, side));
    for (const object of objects) this.createAnchor(object);
    this.rebuildScatter();
    this.drawStarts();
    this.onEdit();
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
    ground.material = this.groundMaterial.material;

    // Sol plat autour de la carte (quatre bandes, sans recouvrir la carte), au niveau moyen de son bord ; remplacé par la
    // couronne hors-jeu quand elle est construite.
    const outsideMaterial = new StandardMaterial("map-outside-material", this.scene);
    this.outsideMaterial = outsideMaterial;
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
  private outsideMaterial: StandardMaterial | null = null;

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
    for (const prop of rimProps(half, edge, seed)) {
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
    sculpting.rect = unionHeightRect(sculpting.rect, this.heightGrid.sculpt(at.x, at.z, brush, dt, sculpting.target));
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
  private instanceScatter(byAsset: Map<string, number[]>, tint: string | undefined, out: Mesh[]): number {
    let total = 0;
    const placed = new Matrix();
    const combined = new Matrix();
    for (const [asset, placements] of byAsset) {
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
      CATALOG.libraries.map(async ({ pack, file }) => {
        const container = await LoadAssetContainerAsync(`/dev-models/decor/${file}`, this.scene, options);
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
        for (const node of root.getChildren()) this.templates.set(`${pack}/${node.name}`, { node: node as TransformNode, root });
      }),
    );
    this.templatesReady = true;
  }

  // Un décor à sa place : une ancre (position, rotation, taille), puis la conversion de repère du chargeur glTF (comme
  // le village du jeu), puis les instances de la pièce.
  // Pièces sources qui viennent de recevoir un tampon de couleur (luminosité) : matériau à recompiler.
  private shadedSources = new Map<Mesh, number>();

  private createVisual(asset: string, name: string, shade = 1): TransformNode | null {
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
        if (shade < 1 && !registered) {
          source.registerInstancedBuffer(VertexBuffer.ColorInstanceKind, 4);
          source.instancedBuffers[VertexBuffer.ColorInstanceKind] = new Color4(1, 1, 1, 1);
          for (const other of source.instances) other.instancedBuffers[VertexBuffer.ColorInstanceKind] = new Color4(1, 1, 1, 1);
          this.shadedSources.set(source, SHADE_REFRESH_FRAMES);
        }
        if (shade < 1 || registered) mesh.instancedBuffers[VertexBuffer.ColorInstanceKind] = new Color4(shade, shade, shade, 1);
      }
    }
    return anchor;
  }

  private createAnchor(object: MapObject) {
    const anchor = this.createVisual(object.asset, object.id, object.shade ?? 1);
    if (!anchor) return;
    anchor.parent = this.holder;
    anchor.metadata = { objectId: object.id };
    placeAnchor(anchor, object);
    const meshes = anchor.getChildMeshes(false);
    for (const mesh of meshes) {
      mesh.isPickable = true;
      mesh.metadata = { objectId: object.id };
    }
    this.shadows.cast(meshes);
    // Ombres reçues : réglées sur la pièce source (une copie légère ne peut pas les recevoir à part).
    for (const mesh of meshes) {
      const source = mesh instanceof InstancedMesh ? mesh.sourceMesh : mesh;
      if (!source.receiveShadows) source.receiveShadows = true;
    }
    if (this.showCollisions && object.collision !== "none") this.addBox(anchor, object, `collision-${object.collision}`);
    this.anchors.set(object.id, anchor);
    this.createGlow(object);
    this.lampsStale = true;
    this.lampsDirty = true;
    this.litCache = null;
    this.emitterCache = null;
    this.emittersStale = true;
    // Les décors ne bougent pas : matrices figées, moins de calculs à chaque image.
    freeze(anchor, true);
  }

  private removeAnchor(id: string) {
    this.anchors.get(id)?.dispose(false, false);
    this.anchors.delete(id);
    this.glows.get(id)?.dispose();
    this.glows.delete(id);
    this.lampsStale = true;
    this.lampsDirty = true;
    this.litCache = null;
    this.emitterCache = null;
    this.emittersStale = true;
  }

  // --- Lumière des rives et lampes ---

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
  }

  // Lumières qui éclairent le personnage du mode jeu : posées chaque image sur les lampes les plus proches de lui ; elles
  // n'éclairent que lui (rien d'autre ne change de calcul, leur nombre est fixe : pas de recompilation).
  private characterLights: PointLight[] = [];
  private litMeshes = 0;
  private updateCharacterLights(strength: number) {
    const player = this.player;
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
      this.litMeshes = -1;
    }
    // Personnage chargé (ou changé) : les lumières ne visent que lui ; ses matériaux en acceptent assez.
    if (meshes.length !== this.litMeshes) {
      this.litMeshes = meshes.length;
      for (const light of this.characterLights) light.includedOnlyMeshes = [...meshes];
      for (const mesh of meshes) {
        const material = mesh.material as unknown as { maxSimultaneousLights?: number } | null;
        if (material && (material.maxSimultaneousLights ?? 4) < 2 + CHARACTER_LAMPS) material.maxSimultaneousLights = 2 + CHARACTER_LAMPS;
      }
    }
    const p = player.root.position;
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
    this.litMeshes = 0;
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
    if (!this.bankLighting) target = 0;
    else if (this.banks && at) {
      const bank = bankAt(this.banks, this.map.size, at.x, at.z);
      if (bank !== BANK.water) target = bank === BANK.crepuscule ? 1 : 0;
    }
    if (!this.lightApplied || Math.abs(target - this.night) > 1e-3) {
      this.lightApplied = true;
      this.night += (target - this.night) * (1 - Math.exp(-1.8 * dt));
      applyBankLight(this.scene, this.skyLight, this.sun, this.night);
    }
    // Lampes les plus proches du point regardé : leur halo au sol, plus fort de nuit. La liste n'est refaite que si les
    // décors ont changé ou si le point regardé a bougé de plus de 2 m.
    const strength = 0.25 + 0.75 * this.night;
    const moved = at && (!this.lampsAt || Math.hypot(at.x - this.lampsAt.x, at.z - this.lampsAt.z) > 2);
    if (this.lampsStale || moved) {
      this.lampsStale = false;
      if (at) this.lampsAt = { ...at };
      const lit = this.doc?.list().filter((o) => o.light) ?? [];
      if (at) lit.sort((a, b) => Math.hypot(lampPosition(a).x - at.x, lampPosition(a).z - at.z) - Math.hypot(lampPosition(b).x - at.x, lampPosition(b).z - at.z));
      this.lamps = lit.slice(0, 16).map((o) => {
        const p = lampPosition(o);
        return { x: p.x, z: p.z, radius: o.light!.radius, intensity: 0, color: Color3.FromHexString(o.light!.color) };
      });
    }
    this.updateCharacterLights(strength);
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
        bank: (x, z) => (rim && outside(x, z) ? (rimWet(x, z, rim.half, rim.edge) > 0.05 ? BANK.water : rim.edge.bank(onEdge(x), onEdge(z))) : banks ? bankAt(banks, map.size, x, z) : BANK.aube),
        // Rivière peinte, ou plan d'eau de la carte s'il y en a un.
        waterSurface: (x, z) => Math.max(this.waterSurface(x, z), map.waterLevel > NO_WATER ? map.waterLevel : -Infinity),
        half: rim ? size + 18 : size,
      });
    }
    if (Math.abs(strength - this.lampStrength) > 1e-3 || this.lampsDirty) {
      this.lampStrength = strength;
      this.lampsDirty = false;
      for (const lamp of this.lamps) lamp.intensity = 0.55 * strength;
      this.groundMaterial.setLamps(this.lamps);
      this.rimGround?.setLamps(this.lamps);
      for (const material of this.glowMaterials.values()) material.alpha = strength;
    }
  }

  // Émetteurs posés sur les décors, dans le monde (gardés tant que les décors ne changent pas).
  private emitterSources(): AmbienceSource[] {
    this.emitterCache ??= (this.doc?.list() ?? []).filter((o) => o.emitter).map((o) => ({ kind: o.emitter!.kind, ...partPosition(o, "emitter") }));
    return this.emitterCache;
  }

  // Personnage dans l'eau : un rond autour des jambes de temps en temps à l'arrêt, à la suite en marchant (le sillage),
  // et des éclaboussures à chaque pas en courant.
  private wadeLast: { x: number; z: number } | null = null;
  private wadeRing = 0;
  private wadeStep = 0;
  // Vitesse lissée (m/s) : une image sans mouvement ne coupe pas le sillage.
  private wadeSpeed = 0;
  private updateWading(dt: number) {
    const player = this.player;
    const ambience = this.ambience;
    if (!player || !ambience || dt <= 0) return;
    const p = player.root.position;
    const last = this.wadeLast;
    this.wadeLast = { x: p.x, z: p.z };
    // Rivière peinte, ou plan d'eau de la carte.
    const level = this.map && this.map.waterLevel > NO_WATER ? this.map.waterLevel : -Infinity;
    const surface = Math.max(this.waterSurface(p.x, p.z), level);
    // Les pieds sous l'eau (pas sur le pont, pas sur la berge).
    if (!(p.y < surface - 0.05)) {
      this.wadeRing = this.wadeStep = this.wadeSpeed = 0;
      return;
    }
    const speed = last ? Math.hypot(p.x - last.x, p.z - last.z) / dt : 0;
    this.wadeSpeed += (Math.min(speed, 20) - this.wadeSpeed) * (1 - Math.exp(-6 * dt));
    const moving = this.wadeSpeed > 0.5;
    // En se mettant à marcher : le prochain rond ne se fait pas attendre.
    if (moving) this.wadeRing = Math.min(this.wadeRing, 0.28);
    this.wadeRing -= dt;
    if (this.wadeRing <= 0) {
      this.wadeRing = moving ? 0.28 : 1.1;
      ambience.emit("wade-ring", p.x, surface + 0.02, p.z);
    }
    this.wadeStep -= dt;
    if (moving && this.wadeStep <= 0) {
      this.wadeStep = 0.32;
      ambience.emit("wade-splash", p.x, surface + 0.05, p.z, 7);
      // Bruit du pas dans l'eau : une des 8 prises du catalogue (Fantasy Sound Library), au hasard, un peu variée.
      const volume = WADE_VOLUME * Math.max(0, this.soundMix.wade ?? 1);
      void audio.playTrack(`Footstep_Water_0${Math.floor(Math.random() * 8)}`, { volume, rate: 0.94 + Math.random() * 0.12 });
    }
  }

  // Ce que le personnage entend : nuit, distance à l'eau (refaite 3 fois par seconde), fontaine et brasero les plus
  // proches et leur côté vu de la caméra.
  private updateAmbienceAudio(dt: number) {
    const player = this.player;
    const sound = this.ambienceAudio;
    if (!player || !sound) return;
    const p = player.root.position;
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
    const right = player.camera.getDirection(Vector3.Right());
    const nearest = (kind: string) => {
      let found = { distance: Infinity, pan: 0 };
      for (const source of this.emitterSources()) {
        if (source.kind !== kind) continue;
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
      brazier: mute ? nearest("embers") : far,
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
      freeze(anchor, true);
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
        if (moved <= CLICK_SLOP && at) this.addPathPoint(at);
      }
      return;
    }
    if (this.tool !== "decor") {
      if (event.button !== 0) return;
      if (info.type === PointerEventTypes.POINTERDOWN) {
        // Un geste est déjà en cours (Babylon peut signaler deux fois le même appui) : il continue.
        if (this.stroke || this.sculpting || this.erasingDecor) return;
        const at = this.groundAtPointer();
        if (at && this.tool === "erase") {
          this.erasingDecor = new Map();
          this.eraseAt(at);
        } else if (at && this.tool === "paint") this.startStroke(at, event.pointerId);
        else if (at) this.startSculpt(at, event.pointerId, event.shiftKey);
      } else if (info.type === PointerEventTypes.POINTERUP) {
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
    if (moved > CLICK_SLOP || this.dragging) return;
    // Un clic sur une poignée n'est pas un clic dans la scène.
    if (this.gizmoLayer.utilityLayerScene.pick(this.scene.pointerX, this.scene.pointerY)?.hit) return;
    if (this.placing) {
      this.placeHere(event.shiftKey);
      return;
    }
    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (mesh) => mesh.isPickable && !!objectIdOf(mesh));
    const id = pick?.hit && pick.pickedMesh ? objectIdOf(pick.pickedMesh) : null;
    if (!id || !this.doc) {
      if (!event.shiftKey) this.selectIds([]);
      return;
    }
    // Lumière en cours de déplacement : un clic sur son décor (souvent autour de la lampe) ne la quitte pas.
    if (!event.shiftKey && this.lightHandle?.id === id) return;
    // Double-clic sur un décor allumé : sa lumière se déplace aux poignées (deux clics simples, sans Maj).
    const last = this.lastClick;
    this.lastClick = event.shiftKey ? null : { id, time: performance.now() };
    const target = this.doc.get(id);
    if (!event.shiftKey && last?.id === id && performance.now() - last.time < DOUBLE_CLICK_MS && (target?.light || target?.emitter)) {
      this.lastClick = null;
      this.selectIds([id]);
      this.moveLight(true, target.light ? "light" : "emitter");
      return;
    }
    const ids = this.doc.pickSelection(id, event.altKey);
    if (!event.shiftKey) {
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
      waterLevel: this.map?.waterLevel ?? NO_WATER,
      scatter: this.scatterRules,
      starts: this.starts,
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
      if (o.collision === "none") continue;
      play.boxes.push({
        x: o.x,
        z: o.z,
        ry: o.ry,
        minX: box.min[0] * s,
        maxX: box.max[0] * s,
        minZ: box.min[2] * s,
        maxZ: box.max[2] * s,
        bottom: o.y + box.min[1] * s,
        top: o.y + box.max[1] * s,
        move: o.collision === "move" || o.collision === "both",
        sight: o.collision === "sight" || o.collision === "both",
      });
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
      height: (x: number, z: number) => mapHeight(grids, x, z),
      obstacles: walkObstacles(this.doc.list(), (asset) => CATALOG_ITEMS.get(asset)),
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
    this.player = new MapPlayer(this.scene, canvas, this.characters, classId, camp, start, world, onExit, onLoaded);
    // Sons d'ambiance (le clic sur « Jouer » autorise le son).
    audio.unlock();
    this.hearWater = world.water;
    this.riverDistance = Infinity;
    this.riverCheck = 0;
    this.heardNight = this.night;
    this.wadeLast = null;
    this.wadeSpeed = 0;
    this.ambienceAudio = new AmbienceAudio(audio.output);
    this.bankMusic = new BankMusic(audio.output, this.music);
    this.ambienceAudio.setMix(this.soundMix);
    this.bankMusic.setMix(this.soundMix);
    this.scene.activeCamera = this.player.camera;
    // Les zones de préparation et le tracé de chemin en cours sont invisibles en jeu.
    for (const ring of this.startRings) ring.setEnabled(false);
    this.pathLine?.setEnabled(false);
    return true;
  }

  // Retour à l'édition : la caméra libre reprend là où était celle du jeu.
  stopPlay() {
    const player = this.player;
    if (!player) return;
    this.player = null;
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
    this.pathLine?.setEnabled(this.tool === "path");
    this.camera.attachControl(true);
    this.setCameraKeys(true);
    this.lastCamera.position.set(NaN, NaN, NaN);
  }

  stats(): MapStats {
    const focus = this.focus && this.grids ? { ...this.focus, height: mapHeight(this.grids, this.focus.x, this.focus.z) } : null;
    return {
      fps: this.engine.getFps(),
      drawCalls: this.instrumentation.drawCallsCounter.current,
      activeMeshes: this.scene.getActiveMeshes().length,
      objects: this.doc?.size ?? 0,
      scattered: this.scatterCount,
      focus,
    };
  }

  dispose() {
    this.disposed = true;
    this.player?.dispose();
    this.ambienceAudio?.dispose();
    this.bankMusic?.dispose();
    this.ambience?.dispose();
    this.engine.getRenderingCanvas()?.removeEventListener("contextmenu", this.onContextMenu);
    this.engine.getRenderingCanvas()?.removeEventListener("pointerleave", this.onPointerLeave);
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
    this.instrumentation.dispose();
    this.engine.dispose();
  }
}

// Part de l'empreinte de la carte due à la végétation dispersée et aux zones de préparation (rien sans elles : les
// brouillons d'avant restent valables).
function scatterKey(map: GameMap): string {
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
function wrapAngle(angle: number): number {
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

function readDraft(): MapDraft | null {
  try {
    const text = window.localStorage.getItem(DRAFT_KEY);
    return text ? (JSON.parse(text) as MapDraft) : null;
  } catch {
    return null;
  }
}

// Brouillon de l'édition en cours (objets, et peinture du sol si elle a changé), ou rien si tout est enregistré.
async function saveDraft(base: string, stage: MapStage, notify: (text: string) => void) {
  if (!stage.doc?.dirty) {
    writeDraft(null);
    return;
  }
  const paint = stage.paintEdited ? ((await stage.paintData()) ?? undefined) : undefined;
  const heights = stage.reliefEdited ? (stage.heightsData() ?? undefined) : undefined;
  if (!writeDraft({ base, objects: stage.doc.list(), paint, heights, waterLevel: stage.draftWaterLevel, scatter: stage.draftScatter, starts: stage.draftStarts, music: stage.draftMusic, soundMix: stage.draftSoundMix })) notify("Brouillon trop gros pour le navigateur : pensez à enregistrer.");
}

function writeDraft(draft: MapDraft | null): boolean {
  try {
    if (draft) window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else window.localStorage.removeItem(DRAFT_KEY);
    return true;
  } catch {
    // Stockage indisponible ou plein : l'ancien brouillon est retiré (il ne doit pas être repris à la place).
    try {
      window.localStorage.removeItem(DRAFT_KEY);
    } catch {
      // Stockage indisponible.
    }
    return false;
  }
}

// Une saisie de texte ou de nombre a le clavier : les raccourcis de l'éditeur ne s'appliquent pas (les cases à cocher,
// listes et boutons, si).
function typing(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (!target) return false;
  if (target.isContentEditable || target.tagName === "TEXTAREA") return true;
  return target.tagName === "INPUT" && ["text", "number", "search"].includes((target as HTMLInputElement).type);
}

function releaseFocus(target: HTMLElement) {
  const input = target as HTMLInputElement;
  if (target.tagName === "BUTTON" || target.tagName === "SELECT" || (target.tagName === "INPUT" && input.type === "checkbox")) target.blur();
}

const GRID_STEPS = [0, 0.25, 0.5, 1, 2];
const ANGLE_STEPS = [0, 5, 15, 45, 90];
const EMPTY_EDIT: EditState = { selection: [], dirty: false, canUndo: false, canRedo: false, placing: null, clipboard: 0, waterLevel: NO_WATER, scatter: [], starts: [], music: {}, soundMix: {}, pathPoints: 0, moving: null };

export function MapEditor() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<MapStage | null>(null);
  const baseRef = useRef<string | null>(null);
  const [message, setMessage] = useState("Chargement de la carte…");
  const [notice, setNotice] = useState("");
  const [stats, setStats] = useState<MapStats | null>(null);
  const [fogRadius, setFogRadius] = useState(FOG_DEFAULT);
  const [fogEnabled, setFogEnabled] = useState(true);
  const [mapName, setMapName] = useState("");
  const [haze, setHaze] = useState(false);
  const [shadows, setShadows] = useState(true);
  const [bankLight, setBankLight] = useState(true);
  const [ambience, setAmbience] = useState(true);
  const [rim, setRim] = useState(true);
  const [edit, setEdit] = useState<EditState>(EMPTY_EDIT);
  const [mode, setMode] = useState<GizmoMode>("position");
  const [tool, setTool] = useState<MapTool>("decor");
  const [eraseRadius, setEraseRadius] = useState(1.5);
  const [eraseAll, setEraseAll] = useState(false);
  const [placeScale, setPlaceScale] = useState(1);
  const [brush, setBrush] = useState<Brush>(DEFAULT_BRUSH);
  const [erasing, setErasing] = useState(false);
  const [sculpt, setSculpt] = useState<SculptBrush>(DEFAULT_SCULPT);
  const [flattenHeight, setFlattenHeight] = useState<number | null>(null);
  const [gridStep, setGridStep] = useState(0);
  const [angleStep, setAngleStep] = useState(0);
  const [stickToGround, setStickToGround] = useState(true);
  const [collisions, setCollisions] = useState(false);
  const [saving, setSaving] = useState(false);
  // Mode jeu : classe et camp du personnage, partie en cours, chargement du personnage.
  const [playClass, setPlayClass] = useState<string>(CLASS_LIST[0].id);
  const [playCamp, setPlayCamp] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playLoading, setPlayLoading] = useState(false);

  useEffect(() => {
    const stage = new MapStage(canvasRef.current!);
    stageRef.current = stage;
    // Accès depuis la console du navigateur (essais) : window.mapStage.
    (window as unknown as { mapStage?: MapStage }).mapStage = stage;
    let draftTimer = 0;
    stage.onEdit = () => {
      const state = stage.editState();
      setEdit(state);
      // Brouillon gardé dans le navigateur tant que la carte n'est pas enregistrée.
      window.clearTimeout(draftTimer);
      draftTimer = window.setTimeout(() => {
        const base = baseRef.current;
        if (!base || !stage.doc) return;
        void saveDraft(base, stage, setNotice);
      }, 400);
    };
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(MAP_FILE);
        const map = (await response.json()) as GameMap | null;
        if (!map) throw new Error("carte introuvable (packages/shared/src/maps/arene.json)");
        if (cancelled) return;
        setMapName(map.name);
        const base = fingerprint(map.objects, map.paint.data + map.heights + map.waterLevel + scatterKey(map));
        baseRef.current = base;
        const draft = readDraft();
        // Brouillon d'avant le réglage de l'eau : son empreinte ne comptait pas le niveau de l'eau.
        const legacy = fingerprint(map.objects, map.paint.data + map.heights);
        const usable = draft && (draft.base === base || (draft.waterLevel === undefined && draft.base === legacy)) ? draft : null;
        if (draft && !usable) {
          writeDraft(null);
          setNotice("Un brouillon d'une version précédente de la carte a été écarté (la carte enregistrée a changé).");
        }
        await stage.load(map, usable);
        if (cancelled) return;
        setMessage("");
        if (usable) setNotice("Modifications non enregistrées reprises (brouillon du navigateur).");
      } catch (error) {
        if (!cancelled) setMessage(`Impossible de charger la carte : ${String(error)}`);
      }
    })();
    const timer = window.setInterval(() => setStats(stage.stats()), 500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.clearTimeout(draftTimer);
      // Dernier état gardé en brouillon (changement d'onglet).
      if (baseRef.current && stage.doc) void saveDraft(baseRef.current, stage, setNotice);
      const global = window as unknown as { mapStage?: MapStage };
      if (global.mapStage === stage) delete global.mapStage;
      stage.dispose();
      stageRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (stageRef.current) stageRef.current.fogRadius = fogRadius;
  }, [fogRadius]);
  useEffect(() => {
    if (stageRef.current) stageRef.current.fogEnabled = fogEnabled;
  }, [fogEnabled]);
  useEffect(() => stageRef.current?.setHaze(haze), [haze]);
  useEffect(() => stageRef.current?.setShadows(shadows), [shadows]);
  useEffect(() => stageRef.current?.setBankLighting(bankLight), [bankLight]);
  useEffect(() => stageRef.current?.setAmbience(ambience), [ambience]);
  useEffect(() => stageRef.current?.setRim(rim), [rim]);
  useEffect(() => stageRef.current?.setGizmoMode(mode), [mode]);
  useEffect(() => stageRef.current?.setSnaps(gridStep, angleStep), [gridStep, angleStep]);
  useEffect(() => {
    if (stageRef.current) stageRef.current.stickToGround = stickToGround;
  }, [stickToGround]);
  useEffect(() => stageRef.current?.setShowCollisions(collisions), [collisions]);
  useEffect(() => stageRef.current?.setTool(tool), [tool]);
  useEffect(() => {
    if (!stageRef.current) return;
    stageRef.current.eraseRadius = eraseRadius;
    stageRef.current.eraseAll = eraseAll;
  }, [eraseRadius, eraseAll]);
  useEffect(() => {
    if (stageRef.current) stageRef.current.placeScale = placeScale;
  }, [placeScale]);
  useEffect(() => {
    if (!stageRef.current) return;
    stageRef.current.brush = { ...brush };
    stageRef.current.erasing = erasing;
  }, [brush, erasing]);
  useEffect(() => {
    if (!stageRef.current) return;
    stageRef.current.sculptBrush = { ...sculpt };
    stageRef.current.flattenHeight = flattenHeight;
  }, [sculpt, flattenHeight]);

  const save = async () => {
    const stage = stageRef.current;
    if (!stage || saving) return;
    // État envoyé : un geste fait pendant l'envoi reste à enregistrer.
    const revision = stage.doc?.revision;
    setSaving(true);
    try {
      const map = await stage.mapToSave();
      if (!map) throw new Error("carte non chargée");
      const response = await fetch(MAP_FILE, { method: "POST", body: JSON.stringify(map) });
      if (!response.ok) throw new Error(await response.text());
      stage.doc?.markSaved(revision);
      baseRef.current = fingerprint(map.objects, map.paint.data + map.heights + map.waterLevel + scatterKey(map));
      void saveDraft(baseRef.current, stage, setNotice);
      setNotice("Carte enregistrée.");
      stage.onEdit();
    } catch (error) {
      setNotice(`Enregistrement impossible : ${String(error)}`);
    } finally {
      setSaving(false);
    }
  };
  const startPlay = () => {
    const stage = stageRef.current;
    if (!stage) return;
    const started = stage.startPlay(playClass, playCamp, stopPlay, (ok) => {
      setPlayLoading(false);
      if (!ok) setNotice("Personnage introuvable : la caméra du jeu suit un point invisible.");
    });
    setPlaying(started);
    setPlayLoading(started);
  };
  const stopPlay = () => {
    stageRef.current?.stopPlay();
    setPlaying(false);
    setPlayLoading(false);
  };

  const saveRef = useRef(save);
  saveRef.current = save;

  // Raccourcis clavier de l'éditeur (pas pendant une saisie).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const stage = stageRef.current;
      if (!stage || typing(event) || stage.busy) return;
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      // Mode jeu : le clavier est au personnage (Échap revient à l'édition, voir MapPlayer) ; seul Ctrl + S enregistre
      // encore (sans ouvrir l'enregistrement de la page du navigateur).
      if (stage.playing) {
        if (command && key === "s") {
          event.preventDefault();
          void saveRef.current();
        }
        return;
      }
      if (command && key === "z") {
        event.preventDefault();
        if (event.shiftKey) stage.redo();
        else stage.undo();
      } else if (command && key === "y") {
        event.preventDefault();
        stage.redo();
      } else if (command && stage.tool !== "decor" && ["c", "v", "d", "g"].includes(key)) {
        // Modes Sol et Relief : pas de copier-coller ni de groupes de décors.
        event.preventDefault();
      } else if (command && key === "c") {
        stage.copy();
      } else if (command && key === "v") {
        event.preventDefault();
        stage.paste();
      } else if (command && key === "d") {
        event.preventDefault();
        stage.duplicate();
      } else if (command && key === "s") {
        event.preventDefault();
        void saveRef.current();
      } else if (command && key === "g") {
        event.preventDefault();
        if (event.shiftKey) stage.unlink();
        else stage.link();
      } else if (command) {
        return;
      } else if (stage.tool === "path" && ["Delete", "Backspace", "Escape", "Enter"].includes(event.key)) {
        // Mode Chemin : retirer le dernier point, effacer le tracé, tracer.
        event.preventDefault();
        if (event.key === "Escape") stage.clearPath();
        else if (event.key === "Enter") stage.applyPath();
        else stage.removeLastPathPoint();
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        stage.deleteSelection();
      } else if (event.key === "Escape") {
        if (stage.editState().placing) stage.stopPlacing();
        else if (stage.editState().moving) stage.moveLight(false);
        else stage.select([]);
      } else if (stage.tool !== "decor" && stage.tool !== "path" && (event.key === "[" || event.key === "]")) {
        // Taille du pinceau : [ plus petit, ] plus grand.
        const factor = event.key === "]" ? 1.25 : 0.8;
        const resize = <T extends { radius: number }>(b: T): T => ({ ...b, radius: Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, round(b.radius * factor))) });
        if (stage.tool === "paint") setBrush(resize);
        else if (stage.tool === "relief") setSculpt(resize);
        else setEraseRadius((r) => Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, round(r * factor))));
      } else if (stage.tool !== "decor") {
        return;
      } else if (key === "r") {
        if (stage.editState().placing) stage.turnGhost(event.shiftKey ? -1 : 1);
        else setMode("rotation");
      } else if (key === "g") {
        setMode("position");
      } else if (key === "t") {
        setMode("scale");
      } else if (stage.editState().selection.length && ["+", "=", "-"].includes(event.key)) {
        // + (ou =, sa touche sans Maj) et - : sélection agrandie ou réduite de 10 %.
        stage.scaleSelection(event.key === "-" ? 1 / 1.1 : 1.1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Avertit avant de quitter la page avec des modifications non enregistrées (le brouillon les garde aussi).
  useEffect(() => {
    if (!edit.dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [edit.dirty]);

  const stage = stageRef.current;
  return (
    <>
      <div className="anim-stage">
        <canvas ref={canvasRef} className="anim-canvas" />
        {message && <div className="lab-loading">{message}</div>}
      </div>
      <div
        className="fx-side map-side"
        // Un bouton, une case ou une liste du panneau rend le clavier à la scène après usage (Espace ne le relance pas,
        // les raccourcis de l'éditeur marchent tout de suite).
        onClick={(e) => releaseFocus(e.target as HTMLElement)}
        onChange={(e) => releaseFocus(e.target as HTMLElement)}
      >
        <div className="map-head">
          <strong>{mapName || "Carte"}</strong>
          <button className={edit.dirty ? "lab-save" : ""} disabled={!edit.dirty || saving} onClick={() => void save()} title="Ctrl + S">
            {saving ? "Enregistrement…" : edit.dirty ? "Enregistrer" : "Tout est enregistré"}
          </button>
        </div>
        {notice && <p className="lab-note">{notice}</p>}
        <p className="lab-note">
          Caméra libre : clic maintenu pour regarder, Z/Q/S/D (ou W/A/S/D) pour avancer, E ou Espace pour monter, C pour descendre, Maj pour aller plus vite.
        </p>

        <h4>Mode jeu</h4>
        <label className="appearance-row">
          Personnage
          <select value={playClass} disabled={playing} onChange={(e) => setPlayClass(e.target.value)}>
            {CLASS_LIST.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select value={playCamp} disabled={playing} onChange={(e) => setPlayCamp(Number(e.target.value))}>
            <option value={0}>camp 1</option>
            <option value={1}>camp 2</option>
          </select>
        </label>
        <div className="map-buttons">
          <button className={playing ? "lab-tab-active" : ""} disabled={!stage || !!message} onClick={() => (playing ? stopPlay() : startPlay())} title="Échap pour revenir à l'édition">
            {playing ? "Revenir à l'édition" : "Jouer"}
          </button>
        </div>
        {stage && <SoundMixPanel stage={stage} mix={edit.soundMix} playing={playing} />}
        {playing && (
          <p className="lab-note">
            {playLoading ? "Chargement du personnage… " : ""}
            Z/Q/S/D (ou W/A/S/D) pour courir, clic droit maintenu pour tourner la caméra, molette pour zoomer, V pour la replacer, Échap pour revenir à l'édition. Les décors qui bloquent le passage arrêtent le personnage ; il monte sur ceux marqués praticables.
          </p>
        )}

        {!playing && (
        <div className="map-buttons">
          <button className={tool === "decor" ? "lab-tab-active" : ""} onClick={() => setTool("decor")}>
            Décors
          </button>
          <button className={tool === "paint" ? "lab-tab-active" : ""} onClick={() => setTool("paint")}>
            Sol
          </button>
          <button className={tool === "relief" ? "lab-tab-active" : ""} onClick={() => setTool("relief")}>
            Relief
          </button>
          <button className={tool === "path" ? "lab-tab-active" : ""} onClick={() => setTool("path")}>
            Chemin
          </button>
          <button className={tool === "erase" ? "lab-tab-active" : ""} onClick={() => setTool("erase")} title="Retirer au pinceau des touffes de l'habillage des berges">
            Gomme
          </button>
          <button disabled={!edit.canUndo} onClick={() => stage?.undo()} title="Ctrl + Z">
            Annuler
          </button>
          <button disabled={!edit.canRedo} onClick={() => stage?.redo()} title="Ctrl + Maj + Z">
            Rétablir
          </button>
        </div>
        )}
        {!playing && tool === "path" && stage && <PathPanel stage={stage} points={edit.pathPoints} />}
        {!playing && tool === "erase" && (
          <>
            <h4>Gomme à décors</h4>
            <label className="appearance-row">
              Taille
              <input type="range" min={BRUSH_MIN} max={BRUSH_MAX} step={0.25} value={eraseRadius} onChange={(e) => setEraseRadius(Number(e.target.value))} />
              <span>{(eraseRadius * 2).toLocaleString("fr-FR")} m</span>
            </label>
            <label className="appearance-row">
              <input type="checkbox" checked={eraseAll} onChange={(e) => setEraseAll(e.target.checked)} />
              Tous les décors (sinon : l'habillage des berges seulement)
            </label>
            <p className="lab-note">
              Clic gauche maintenu : retire les décors sous le pinceau (un geste, annulable). [ et ] : pinceau plus petit ou plus grand. Le pont et les décors
              praticables ne s'effacent pas.
            </p>
          </>
        )}
        {!playing && tool === "paint" && <PaintPanel layers={stage?.paintLayers() ?? []} brush={brush} setBrush={setBrush} erasing={erasing} setErasing={setErasing} />}
        {!playing && tool === "paint" && stage && <ScatterPanel stage={stage} rules={edit.scatter} layers={stage.paintLayers()} count={stats?.scattered ?? 0} />}
        {!playing && tool === "relief" && (
          <ReliefPanel
            brush={sculpt}
            setBrush={setSculpt}
            flattenHeight={flattenHeight}
            setFlattenHeight={setFlattenHeight}
            focusHeight={stats?.focus?.height ?? 0}
            waterLevel={edit.waterLevel}
            setWaterLevel={(level) => stage?.setWaterLevel(level)}
            digRiver={() => stage?.digRiver() ?? 0}
            paintRiverBanks={(width) => stage?.paintRiverBanks(width) ?? false}
            dressRiverBanks={() => stage?.dressRiverBanks() ?? 0}
          />
        )}
        {!playing && tool === "decor" && (
        <>
        <h4>Édition</h4>
        <div className="map-buttons">
          <button className={mode === "position" ? "lab-tab-active" : ""} onClick={() => setMode("position")} title="G">
            Déplacer
          </button>
          <button className={mode === "rotation" ? "lab-tab-active" : ""} onClick={() => setMode("rotation")} title="R">
            Tourner
          </button>
          <button className={mode === "scale" ? "lab-tab-active" : ""} onClick={() => setMode("scale")} title="T (ou + et - sur la sélection)">
            Agrandir
          </button>
        </div>
        <label className="appearance-row">
          Pas de grille
          <select value={gridStep} onChange={(e) => setGridStep(Number(e.target.value))}>
            {GRID_STEPS.map((step) => (
              <option key={step} value={step}>
                {step ? `${step.toLocaleString("fr-FR")} m` : "libre"}
              </option>
            ))}
          </select>
        </label>
        <label className="appearance-row">
          Pas d'angle
          <select value={angleStep} onChange={(e) => setAngleStep(Number(e.target.value))}>
            {ANGLE_STEPS.map((step) => (
              <option key={step} value={step}>
                {step ? `${step}°` : "libre"}
              </option>
            ))}
          </select>
        </label>
        <label className="appearance-row">
          <input type="checkbox" checked={stickToGround} onChange={(e) => setStickToGround(e.target.checked)} />
          Suivre le relief en déplaçant
        </label>
        <label className="appearance-row">
          <input type="checkbox" checked={collisions} onChange={(e) => setCollisions(e.target.checked)} />
          Afficher les collisions
        </label>
        {collisions && (
          <p className="lab-note">
            <span style={{ color: "#ff4033" }}>■</span> passage et vue · <span style={{ color: "#ffa61a" }}>■</span> passage · <span style={{ color: "#4d99ff" }}>■</span> vue
          </p>
        )}
        <p className="lab-note">
          Clic : choisir un décor (et son groupe ; Alt + clic : la pièce seule). Maj + clic : en ajouter ou en retirer. Suppr : effacer. Ctrl + D : dupliquer.
          Agrandir (T) : tirer le cube central ; + et - : 10 % de plus ou de moins.
          Ctrl + C / Ctrl + V : copier, coller sous la souris. Ctrl + G : lier en groupe (Ctrl + Maj + G : délier). Échap : rien choisir.
        </p>

        {stage && <StartsPanel stage={stage} starts={edit.starts} />}
        {stage && <MusicPanel stage={stage} music={edit.music} />}
        <SelectionPanel stage={stage} edit={edit} />
        <DecorMenu stage={stage} placing={edit.placing} placeScale={placeScale} setPlaceScale={setPlaceScale} />
        </>
        )}

        <h4>Brouillard de guerre</h4>
        <label className="appearance-row">
          <input type="checkbox" checked={fogEnabled} onChange={(e) => setFogEnabled(e.target.checked)} />
          Afficher
        </label>
        <label className="appearance-row">
          Rayon
          <input type="range" min={FOG_MIN} max={FOG_MAX} step={1} value={fogRadius} onChange={(e) => setFogRadius(Number(e.target.value))} />
          <span>{fogRadius} m</span>
        </label>
        <p className="lab-note">Autour du point du sol au centre de l'écran (35 m dans le jeu aujourd'hui).</p>
        <label className="appearance-row">
          <input type="checkbox" checked={haze} onChange={(e) => setHaze(e.target.checked)} />
          Brume de l'horizon (comme en jeu, à partir de 90 m)
        </label>
        <label className="appearance-row" title="Soleil du matin sur la rive de l'Aube, clair de lune sur celle du Crépuscule, selon la rive du point regardé">
          <input type="checkbox" checked={bankLight} onChange={(e) => setBankLight(e.target.checked)} />
          Lumière des rives (jour à l'Aube, nuit au Crépuscule)
        </label>
        <label className="appearance-row" title="Pollen, papillons et reflets sur l'eau à l'Aube ; lucioles et brume basse au Crépuscule">
          <input type="checkbox" checked={ambience} onChange={(e) => setAmbience(e.target.checked)} />
          Ambiance des rives (particules)
        </label>
        <label className="appearance-row" title="Au-delà du bord : sol qui remonte en collines et forêt selon la rive (hors-jeu, calculés, pas enregistrés dans la carte)">
          <input type="checkbox" checked={rim} onChange={(e) => setRim(e.target.checked)} />
          Couronne hors-jeu (collines et forêt autour de la carte)
        </label>
        <label className="appearance-row">
          <input type="checkbox" checked={shadows} onChange={(e) => setShadows(e.target.checked)} />
          Ombres (comme en jeu, sur 86 m autour du point regardé)
        </label>
        <h4>Charge</h4>
        {stats && (
          <dl className="map-stats">
            <dt>Images/s</dt>
            <dd>{stats.fps.toFixed(0)}</dd>
            <dt>Appels de dessin</dt>
            <dd>{stats.drawCalls}</dd>
            <dt>Maillages affichés</dt>
            <dd>{stats.activeMeshes}</dd>
            <dt>Touffes dispersées</dt>
            <dd>{stats.scattered}</dd>
            <dt>Objets de la carte</dt>
            <dd>{stats.objects}</dd>
            <dt>Point regardé</dt>
            <dd>{stats.focus ? `${stats.focus.x.toFixed(0)}, ${stats.focus.z.toFixed(0)} · ${stats.focus.height.toFixed(1)} m` : "—"}</dd>
          </dl>
        )}
      </div>
    </>
  );
}

const SCULPT_MODES: { mode: SculptBrush["mode"]; label: string; title: string }[] = [
  { mode: "raise", label: "Monter", title: "Élève le sol tant que le clic est maintenu (Maj : creuser)" },
  { mode: "lower", label: "Creuser", title: "Abaisse le sol tant que le clic est maintenu (Maj : monter)" },
  { mode: "flatten", label: "Aplanir", title: "Ramène le sol à une hauteur : celle du point cliqué, ou une hauteur fixe" },
  { mode: "smooth", label: "Adoucir", title: "Lisse les bosses et les marches" },
];

// Mode « Relief » : outil (monter, creuser, aplanir, adoucir), taille, dureté, force, hauteur pour aplanir.
function ReliefPanel({
  brush,
  setBrush,
  flattenHeight,
  setFlattenHeight,
  focusHeight,
  waterLevel,
  setWaterLevel,
  digRiver,
  paintRiverBanks,
  dressRiverBanks,
}: {
  brush: SculptBrush;
  setBrush: (update: (brush: SculptBrush) => SculptBrush) => void;
  flattenHeight: number | null;
  setFlattenHeight: (height: number | null) => void;
  focusHeight: number;
  waterLevel: number;
  setWaterLevel: (level: number) => void;
  digRiver: () => number;
  paintRiverBanks: (width: number) => boolean;
  dressRiverBanks: () => number;
}) {
  const [bankWidth, setBankWidth] = useState(1.5);
  const [banksDone, setBanksDone] = useState<string | null>(null);
  const water = waterLevel > NO_WATER;
  const [dug, setDug] = useState<number | null>(null);
  const change = (patch: Partial<SculptBrush>) => setBrush((b) => ({ ...b, ...patch }));
  return (
    <>
      <h4>Relief</h4>
      <div className="map-buttons">
        {SCULPT_MODES.map(({ mode, label, title }) => (
          <button key={mode} className={brush.mode === mode ? "lab-tab-active" : ""} onClick={() => change({ mode })} title={title}>
            {label}
          </button>
        ))}
      </div>
      <label className="appearance-row">
        Taille
        <input type="range" min={BRUSH_MIN} max={BRUSH_MAX} step={0.25} value={brush.radius} onChange={(e) => change({ radius: Number(e.target.value) })} />
        <span>{(brush.radius * 2).toLocaleString("fr-FR")} m</span>
      </label>
      <label className="appearance-row">
        Dureté
        <input type="range" min={0} max={1} step={0.05} value={brush.hardness} onChange={(e) => change({ hardness: Number(e.target.value) })} />
        <span>{Math.round(brush.hardness * 100)} %</span>
      </label>
      <label className="appearance-row">
        Force
        <input type="range" min={0.05} max={1} step={0.05} value={brush.strength} onChange={(e) => change({ strength: Number(e.target.value) })} />
        <span>{Math.round(brush.strength * 100)} %</span>
      </label>
      {brush.mode === "flatten" && (
        <>
          <label className="appearance-row">
            <input type="checkbox" checked={flattenHeight !== null} onChange={(e) => setFlattenHeight(e.target.checked ? round(focusHeight) : null)} />
            Hauteur fixe (prise au centre de l'écran ; sinon : celle du point cliqué)
          </label>
          {flattenHeight !== null && <NumberField label="Hauteur (m)" value={flattenHeight} step={0.25} onChange={setFlattenHeight} />}
        </>
      )}
      <p className="lab-note">
        Clic gauche maintenu : modeler (Maj + clic : creuser au lieu de monter, et l'inverse). Clic droit maintenu : regarder. [ et ] : pinceau plus petit ou plus
        grand. Les décors posés sur la zone suivent le sol. Un point de relief par mètre : pour des marches ou un mur, posez des décors.
      </p>
      <h4>Rivière</h4>
      <p className="lab-note">
        L'eau peinte (outil Sol, couche d'eau) a une vraie surface, posée à la hauteur des berges. Creuser le lit abaisse le sol sous l'eau : 12 cm au bord
        (chevilles), {MAX_DEPTH * 100} cm à partir de 3,5 m du bord (genoux). Sans effet sur ce qui est déjà assez creux ; à refaire après avoir peint de
        l'eau. Annulable. Les décors posés au fond suivent le sol ; le pont et les décors praticables restent.
      </p>
      <div className="map-buttons">
        <button onClick={() => setDug(digRiver())}>Creuser le lit de la rivière</button>
        {dug !== null && <span className="lab-note">{dug ? `${dug} points abaissés` : "Rien à creuser"}</span>}
      </div>
      <h4>Berges</h4>
      <p className="lab-note">
        Une berge par rive : sable clair, roseaux, nénuphars et galets à l'Aube ; terre sombre, roseaux fanés, souches, bois flotté, ossements et champignons
        lumineux au Crépuscule. Les chemins et le pont sont épargnés. Les décors n'ont pas de collision et forment un groupe par rive (à retoucher ou à effacer
        d'un clic). Chaque bouton s'annule ; le relancer tire un autre hasard.
      </p>
      <label className="appearance-row">
        Largeur
        <input type="range" min={0.5} max={3} step={0.25} value={bankWidth} onChange={(e) => setBankWidth(Number(e.target.value))} />
        <span>{bankWidth.toLocaleString("fr-FR")} m</span>
      </label>
      <div className="map-buttons">
        <button onClick={() => setBanksDone(paintRiverBanks(bankWidth) ? "Berges peintes" : "Pas d'eau peinte")}>Peindre les berges</button>
        <button
          onClick={() => {
            const n = dressRiverBanks();
            setBanksDone(n ? `${n} décors posés` : "Aucun décor posé");
          }}
        >
          Habiller les berges
        </button>
        {banksDone && <span className="lab-note">{banksDone}</span>}
      </div>
      <h4>Plan d'eau</h4>
      <label className="appearance-row">
        <input type="checkbox" checked={water} onChange={(e) => setWaterLevel(e.target.checked ? Math.max(NO_WATER + 0.5, round(focusHeight - 0.5)) : NO_WATER)} />
        Plan d'eau (remplit tout ce qui est plus bas)
      </label>
      {water && <NumberField label="Niveau de l'eau (m)" value={waterLevel} step={0.1} onChange={setWaterLevel} />}
      <p className="lab-note">
        Coché, l'eau se pose 50 cm sous le sol au centre de l'écran : creusez sous ce niveau pour faire une rivière ou un étang, peignez le fond en sable. L'eau
        n'est qu'un aspect pour l'instant (elle ne ralentit pas).
      </p>
    </>
  );
}

// Petite végétation proposée pour la dispersion : herbes, plantes basses et cailloux des kits.
const SCATTER_ASSETS = CATALOG.items.filter((item) => item.max[1] - item.min[1] < 0.8 && (item.category === "herbes et fleurs" || /^(Plant|Stone|Grass)_/.test(item.name)));
const DEFAULT_SCATTER: ScatterRule = {
  assets: SCATTER_ASSETS.filter((item) => item.pack === "lp-env" && /^Grass_/.test(item.name)).map((item) => item.id),
  density: 0.5,
  seed: 1,
  minScale: 0.8,
  maxScale: 1.4,
  layers: [0, 1],
};

// Végétation dispersée au hasard sur toute la carte (une règle) : pièces, densité, tailles, couches du sol où elle pousse.
function ScatterPanel({ stage, rules, layers, count }: { stage: MapStage; rules: ScatterRule[]; layers: string[]; count: number }) {
  // Règle affichée (plusieurs règles : une par rive, par exemple).
  const [index, setIndex] = useState(0);
  const current = Math.min(index, Math.max(0, rules.length - 1));
  const rule = rules[current] ?? null;
  const withRule = (next: ScatterRule) => rules.map((r, i) => (i === current ? next : r));
  // Réglage en cours (curseur), appliqué un instant après le dernier mouvement : une seule annulation par réglage.
  const [draft, setDraft] = useState<ScatterRule | null>(rule);
  useEffect(() => setDraft(rule), [rule]);
  useEffect(() => {
    if (!draft || !rule || JSON.stringify(draft) === JSON.stringify(rule)) return;
    const timer = window.setTimeout(() => stage.setScatter(withRule(draft)), 350);
    return () => window.clearTimeout(timer);
  });
  // Réglage en attente quand le panneau disparaît (changement de mode) : appliqué tout de suite.
  const pending = useRef<ScatterRule[] | null>(null);
  pending.current = draft && rule && JSON.stringify(draft) !== JSON.stringify(rule) ? withRule(draft) : null;
  useEffect(
    () => () => {
      if (pending.current) stage.setScatter(pending.current);
    },
    [stage],
  );
  // Au-delà, le plafond de touffes (MAX_SCATTER) est atteint : la densité ne changerait plus rien.
  const maxDensity = Math.floor((Math.min(4, MAX_SCATTER / (stage.mapSize * stage.mapSize)) / 0.05)) * 0.05;
  const change = (patch: Partial<ScatterRule>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  return (
    <>
      <h4>Végétation dispersée</h4>
      <p className="lab-note">{rules.length ? `${count} touffes, ${rules.length} règle${rules.length > 1 ? "s" : ""}.` : "Aucune végétation dispersée."}</p>
      <div className="map-buttons">
        {rules.map((_, i) => (
          <button
            key={i}
            className={i === current ? "lab-tab-active" : ""}
            onClick={() => {
              // Réglage de la règle affichée encore en attente : appliqué avant de changer de règle.
              if (pending.current) stage.setScatter(pending.current);
              setIndex(i);
            }}
          >
            Règle {i + 1}
          </button>
        ))}
        <button
          onClick={() => {
            stage.setScatter([...(pending.current ?? rules), { ...DEFAULT_SCATTER, seed: Math.floor(Math.random() * 1e9) }]);
            setIndex(rules.length);
          }}
        >
          Ajouter une règle
        </button>
        {rule && (
          <button
            onClick={() => {
              stage.setScatter(rules.filter((_, i) => i !== current));
              setIndex(Math.max(0, current - 1));
            }}
          >
            Retirer cette règle
          </button>
        )}
      </div>
      {draft && (
        <>
          <label className="appearance-row">
            Densité
            <input type="range" min={0.05} max={maxDensity} step={0.05} value={Math.min(draft.density, maxDensity)} onChange={(e) => change({ density: Number(e.target.value) })} />
            <span>{draft.density.toLocaleString("fr-FR")} / m²</span>
          </label>
          <div className="map-fields">
            <NumberField label="Taille min" value={draft.minScale} step={0.1} min={0.05} onChange={(minScale) => change({ minScale: round(minScale), maxScale: Math.max(draft.maxScale, round(minScale)) })} />
            <NumberField label="Taille max" value={draft.maxScale} step={0.1} min={0.05} onChange={(maxScale) => change({ maxScale: round(maxScale), minScale: Math.min(draft.minScale, round(maxScale)) })} />
          </div>
          <label className="appearance-row" title="Près d'un sol où rien ne pousse (pavés, chemin, terre…), la végétation se raréfie : rien au bord, toute la densité à cette distance">
            Lisière
            <input type="range" min={0} max={15} step={0.5} value={draft.fade ?? 0} onChange={(e) => change({ fade: Number(e.target.value) || undefined })} />
            <span>{draft.fade ? `${draft.fade.toLocaleString("fr-FR")} m` : "aucune"}</span>
          </label>
          <label className="appearance-row" title="Couleur multipliée à celles des pièces (herbes sèches, ternes…)">
            <input type="checkbox" checked={!!draft.tint} onChange={(e) => change({ tint: e.target.checked ? "#b8a878" : undefined })} />
            Teinte
            {draft.tint && <input type="color" value={draft.tint} onChange={(e) => change({ tint: e.target.value })} />}
          </label>
          <p className="lab-note">Pièces :</p>
          <div className="map-paint-layers">
            {SCATTER_ASSETS.map((item) => (
              <label key={item.id} className="appearance-row">
                <input type="checkbox" checked={draft.assets.includes(item.id)} onChange={() => change({ assets: toggle(draft.assets, item.id) })} />
                {item.name} ({PACK_LABELS[item.pack]?.split(" (")[0] ?? item.pack})
              </label>
            ))}
          </div>
          <p className="lab-note">Pousse sur :</p>
          <div className="map-paint-layers">
            {layers.map((id, index) => (
              <label key={id} className="appearance-row">
                <input type="checkbox" checked={draft.layers.includes(index)} onChange={() => change({ layers: toggle(draft.layers, index).sort() })} />
                {GROUND_PAINT_TEXTURES[id]?.label ?? id}
              </label>
            ))}
          </div>
          <div className="map-buttons">
            <button onClick={() => change({ seed: Math.floor(Math.random() * 1e9) })}>Nouveau tirage</button>
          </div>
          <p className="lab-note">
            Rien ne pousse sous l'eau ni hors des couches cochées : peignez un chemin, les touffes s'en retirent. Les touffes ne bloquent rien.
          </p>
        </>
      )}
    </>
  );
}

// Mode « Sol » : couche à peindre (vignettes des textures), gomme, taille, dureté et force du pinceau.
function PaintPanel({
  layers,
  brush,
  setBrush,
  erasing,
  setErasing,
}: {
  layers: string[];
  brush: Brush;
  setBrush: (update: (brush: Brush) => Brush) => void;
  erasing: boolean;
  setErasing: (erasing: boolean) => void;
}) {
  const change = (patch: Partial<Brush>) => setBrush((b) => ({ ...b, ...patch }));
  return (
    <>
      <h4>Peinture du sol</h4>
      <div className="map-paint-layers">
        {layers.map((id, index) => {
          const texture = GROUND_PAINT_TEXTURES[id];
          const active = !erasing && brush.layer === index;
          return (
            <button
              key={id}
              className={active ? "map-paint-layer lab-tab-active" : "map-paint-layer"}
              onClick={() => {
                setErasing(false);
                change({ layer: index });
              }}
              title={texture?.label ?? id}
            >
              <span className="map-paint-swatch" style={{ backgroundImage: texture ? `url(${assetUrl(`models/ground/${texture.file}`)})` : undefined }} />
              {texture?.label ?? id}
            </button>
          );
        })}
      </div>
      <label className="appearance-row">
        <input type="checkbox" checked={erasing} onChange={(e) => setErasing(e.target.checked)} />
        Gomme (remet {GROUND_PAINT_TEXTURES[layers[0]]?.label.toLowerCase() ?? "le fond"})
      </label>
      <label className="appearance-row">
        Taille
        <input type="range" min={BRUSH_MIN} max={BRUSH_MAX} step={0.25} value={brush.radius} onChange={(e) => change({ radius: Number(e.target.value) })} />
        <span>{(brush.radius * 2).toLocaleString("fr-FR")} m</span>
      </label>
      <label className="appearance-row">
        Dureté
        <input type="range" min={0} max={1} step={0.05} value={brush.hardness} onChange={(e) => change({ hardness: Number(e.target.value) })} />
        <span>{Math.round(brush.hardness * 100)} %</span>
      </label>
      <label className="appearance-row">
        Force
        <input type="range" min={0.05} max={1} step={0.05} value={brush.strength} onChange={(e) => change({ strength: Number(e.target.value) })} />
        <span>{Math.round(brush.strength * 100)} %</span>
      </label>
      <p className="lab-note">
        Clic gauche maintenu : peindre. Clic droit maintenu : regarder. [ et ] : pinceau plus petit ou plus grand. Dureté : bord net (100 %) ou fondu (0 %). Force
        basse : mélanger doucement avec ce qui est déjà peint.
      </p>
    </>
  );
}

// Réglages de la sélection : position, orientation, taille, collision, groupe ; plusieurs objets : ce qui leur est commun.
function SelectionPanel({ stage, edit }: { stage: MapStage | null; edit: EditState }) {
  const selection = edit.selection;
  if (!stage) return null;
  if (!selection.length) {
    return (
      <>
        <h4>Sélection</h4>
        <p className="lab-note">Aucun décor choisi.</p>
      </>
    );
  }
  const single = selection.length === 1 ? selection[0] : null;
  const collisions = new Set(selection.map((o) => o.collision));
  const groups = new Set(selection.map((o) => o.group ?? ""));
  const walkables = new Set(selection.map((o) => !!o.walkable));
  // Luminosité affichée : la plus sombre de la sélection (taper une autre valeur l'applique à toutes).
  const shades = new Set(selection.map((o) => o.shade ?? 1));
  const item = single ? CATALOG_ITEMS.get(single.asset) : null;
  const set = (change: Partial<MapObject>) => stage.editSelected((o) => ({ ...o, ...change }));
  const emitterKinds = new Set(selection.map((o) => o.emitter?.kind ?? "none"));
  return (
    <>
      <h4>Sélection</h4>
      <p className="lab-note">
        {single ? (
          <>
            <b>{item?.name ?? single.asset}</b> · {PACK_LABELS[item?.pack ?? ""] ?? item?.pack} · {single.id}
            {single.group ? ` · groupe ${single.group}` : ""}
          </>
        ) : (
          <>
            {selection.length} décors
            {groups.size === 1 && [...groups][0] ? ` · groupe ${[...groups][0]}` : ""}
          </>
        )}
      </p>
      {single && (
        <div className="map-fields">
          <NumberField label="x" value={single.x} step={0.5} onChange={(x) => set({ x })} />
          <NumberField label="y" value={single.y} step={0.1} onChange={(y) => set({ y })} />
          <NumberField label="z" value={single.z} step={0.5} onChange={(z) => set({ z })} />
          <NumberField label="Rotation (°)" value={Math.round((single.ry * 180) / Math.PI)} step={5} onChange={(deg) => set({ ry: round(wrapAngle((deg * Math.PI) / 180)) })} />
          <NumberField label="Taille" value={single.scale} step={0.05} min={0.05} onChange={(scale) => set({ scale })} />
        </div>
      )}
      {!single && (
        <div className="map-buttons">
          <button onClick={() => stage.scaleSelection(0.9)}>Taille × 0,9</button>
          <button onClick={() => stage.scaleSelection(1.1)}>Taille × 1,1</button>
        </div>
      )}
      <label className="appearance-row">
        Bloque
        <select value={collisions.size === 1 ? [...collisions][0] : ""} onChange={(e) => e.target.value && set({ collision: e.target.value as MapCollision })}>
          {collisions.size > 1 && <option value="">(différents)</option>}
          {(Object.keys(COLLISION_LABELS) as MapCollision[]).map((c) => (
            <option key={c} value={c}>
              {COLLISION_LABELS[c]}
            </option>
          ))}
        </select>
      </label>
      <div className="map-fields">
        <NumberField
          label="Luminosité"
          value={Math.min(...shades)}
          step={0.05}
          min={0.1}
          onChange={(v) => set({ shade: v >= 1 ? undefined : round(Math.max(0.1, v)) })}
        />
      </div>
      <label className="appearance-row" title="Lanterne, brasero… : une lueur et un halo au sol, plus visibles de nuit (rive du Crépuscule)">
        <input
          type="checkbox"
          checked={selection.every((o) => o.light)}
          onChange={(e) => set({ light: e.target.checked ? (selection.find((o) => o.light)?.light ?? { color: "#8fd0ff", radius: 6 }) : undefined })}
        />
        Lumière
        {single?.light && <ColorField value={single.light.color} onChange={(color) => set({ light: { ...single.light!, color } })} />}
      </label>
      {single?.light && (
        <div className="map-fields">
          <NumberField label="Halo (m)" value={single.light.radius} step={0.5} min={1} onChange={(radius) => set({ light: { ...single.light!, radius } })} />
          <button type="button" className={edit.moving === "light" ? "active" : undefined} title="Les flèches déplacent la lumière dans les axes du décor (aussi : double-clic sur le décor ; Échap pour finir)" onClick={() => stage.moveLight(edit.moving !== "light", "light")}>
            {edit.moving === "light" ? "Finir" : "Déplacer la lumière"}
          </button>
        </div>
      )}
      <label className="appearance-row" title="Particules qui sortent du décor, visibles près du point regardé (cheminée, brasero, arbre, fontaine)">
        Émetteur
        <select
          value={emitterKinds.size === 1 ? [...emitterKinds][0] : ""}
          onChange={(e) => {
            const kind = e.target.value as MapEmitterKind | "none";
            // Chaque décor garde la position de son émetteur.
            stage.editSelected((o) => ({ ...o, emitter: kind === "none" ? undefined : { ...o.emitter, kind } }));
          }}
        >
          {emitterKinds.size > 1 && <option value="">(plusieurs)</option>}
          <option value="none">aucun</option>
          {MAP_EMITTER_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {EMITTER_LABELS[kind]}
            </option>
          ))}
        </select>
      </label>
      {single?.emitter && (
        <div className="map-fields">
          <button type="button" className={edit.moving === "emitter" ? "active" : undefined} title="Les flèches déplacent l'émetteur dans les axes du décor (Échap pour finir)" onClick={() => stage.moveLight(edit.moving !== "emitter", "emitter")}>
            {edit.moving === "emitter" ? "Finir" : "Déplacer l'émetteur"}
          </button>
        </div>
      )}
      <label className="appearance-row" title="Mode jeu : on marche dessus et on monte ses marches (60 cm au plus) ; ses formes, et non sa boîte, arrêtent le passage">
        <input
          type="checkbox"
          checked={selection.every((o) => o.walkable)}
          ref={(input) => {
            if (input) input.indeterminate = walkables.size > 1;
          }}
          onChange={(e) => set({ walkable: e.target.checked || undefined })}
        />
        Praticable (on marche dessus)
      </label>
      <div className="map-buttons">
        <button onClick={() => stage.dropToGround()}>Poser au sol</button>
        <button onClick={() => stage.duplicate()}>Dupliquer</button>
        <button onClick={() => stage.copy()}>Copier</button>
        <button disabled={!edit.clipboard} onClick={() => stage.paste()} title="Colle sous la souris, ou au point regardé">
          Coller{edit.clipboard ? ` (${edit.clipboard})` : ""}
        </button>
        {selection.length > 1 && <button onClick={() => stage.link()}>Lier</button>}
        {selection.some((o) => o.group) && <button onClick={() => stage.unlink()}>Délier</button>}
        <button onClick={() => stage.deleteSelection()}>Supprimer</button>
      </div>
    </>
  );
}

// Mode « Chemin » : style, largeur et décors du chemin à tracer ; le tracé se clique sur la carte.
function PathPanel({ stage, points }: { stage: MapStage; points: number }) {
  const [style, setStyle] = useState<PathStyle>(stage.pathStyle);
  const [width, setWidth] = useState(stage.pathWidth);
  const [decor, setDecor] = useState(stage.pathDecor);
  const [spread, setSpread] = useState(stage.pathSpread);
  const [done, setDone] = useState("");
  useEffect(() => {
    stage.pathStyle = style;
    stage.pathWidth = width;
    stage.pathDecor = decor;
    stage.pathSpread = spread;
  }, [stage, style, width, decor, spread]);
  useEffect(() => {
    stage.onPathApplied = (count) => setDone(count < 0 ? "Rien à tracer ici (eau ou sable)." : `Chemin tracé${count ? `, ${count} décors semés (liés en un groupe)` : ""}.`);
    return () => {
      stage.onPathApplied = () => {};
    };
  }, [stage]);
  const apply = () => stage.applyPath();
  return (
    <>
      <h4>Tracer un chemin</h4>
      <p className="lab-note">
        Clic gauche : ajouter un point ; Retour arrière : retirer le dernier ; Entrée : tracer ; Échap : effacer le tracé. Le chemin s'arrête au bord de
        l'eau et du sable (le pont fait le passage). Un tracé s'annule d'un Ctrl + Z.
      </p>
      <label className="appearance-row">
        Style
        <select value={style} onChange={(e) => setStyle(e.target.value as PathStyle)}>
          {(Object.keys(PATH_STYLES) as PathStyle[]).map((id) => (
            <option key={id} value={id}>
              {PATH_STYLES[id]}
            </option>
          ))}
        </select>
      </label>
      <label className="appearance-row">
        Largeur
        <input type="range" min={1.5} max={8} step={0.5} value={width} onChange={(e) => setWidth(Number(e.target.value))} />
        <span>{width.toLocaleString("fr-FR")} m</span>
      </label>
      <label className="appearance-row">
        <input type="checkbox" checked={decor} onChange={(e) => setDecor(e.target.checked)} />
        Semer des décors le long (traversables ou bas : rien ne coupe la vue)
      </label>
      {decor && (
        <label className="appearance-row">
          Espacement
          <input type="range" min={0.5} max={3} step={0.25} value={spread} onChange={(e) => setSpread(Number(e.target.value))} />
          <span>× {spread.toLocaleString("fr-FR")}</span>
        </label>
      )}
      <div className="map-buttons">
        <button disabled={points < 2} onClick={apply} title="Entrée">
          Tracer le chemin ({points} points)
        </button>
        <button disabled={!points} onClick={() => stage.removeLastPathPoint()} title="Retour arrière">
          Retirer le dernier point
        </button>
        <button disabled={!points} onClick={() => stage.clearPath()} title="Échap">
          Effacer
        </button>
      </div>
      {done && <p className="lab-note">{done}</p>}
    </>
  );
}

// Volumes de l'ambiance sonore : une réglette par catégorie (100 % : le volume prévu), entendue tout de suite en mode
// jeu ; chaque réglette relâchée est un geste annulable, enregistré dans la carte.
const SOUND_MIX_LABELS: Record<keyof MapSoundMix, string> = {
  music: "Musique des rives",
  bed: "Fond de rive",
  river: "Rivière",
  fountain: "Fontaine",
  brazier: "Brasero",
  calls: "Cris (chouette, corbeau, cloche)",
  wade: "Pas dans l'eau",
};
function SoundMixPanel({ stage, mix, playing }: { stage: MapStage; mix: MapSoundMix; playing: boolean }) {
  const set = (key: keyof MapSoundMix, percent: number) => {
    const next = { ...mix };
    if (percent === 100) delete next[key];
    else next[key] = percent / 100;
    stage.previewSoundMix(next);
  };
  const release = () => stage.commitSoundMix();
  // Relâchée à la souris : la réglette rend le clavier (sinon les flèches du mode jeu la bougeraient aussi).
  const releasePointer = (e: React.PointerEvent<HTMLInputElement>) => {
    release();
    e.currentTarget.blur();
  };
  return (
    <>
      <h4>Volumes de l'ambiance</h4>
      <p className="lab-note">{playing ? "Le son change pendant que tu bouges la réglette." : "Lance le mode jeu pour entendre les réglages en direct."} 100 % : le volume prévu.</p>
      {(Object.keys(SOUND_MIX_LABELS) as (keyof MapSoundMix)[]).map((key) => {
        const percent = Math.round((mix[key] ?? 1) * 100);
        return (
          <label key={key} className="appearance-row">
            <span style={{ minWidth: "11em" }}>{SOUND_MIX_LABELS[key]}</span>
            <input
              type="range"
              min={0}
              max={200}
              step={5}
              value={percent}
              onChange={(e) => set(key, Number(e.target.value))}
              onPointerUp={releasePointer}
              onPointerCancel={releasePointer}
              onKeyUp={release}
              onBlur={release}
            />
            <span style={{ minWidth: "3em", textAlign: "right" }}>{percent} %</span>
          </label>
        );
      })}
    </>
  );
}

// Musiques des rives : un morceau du jeu pour chacune ; en mode jeu, on passe de l'une à l'autre en fondu en traversant
// la rivière.
function MusicPanel({ stage, music }: { stage: MapStage; music: MapMusic }) {
  const [tracks, setTracks] = useState<string[]>(MUSIC_TRACKS);
  useEffect(() => {
    void availableMusic().then(setTracks);
  }, []);
  const choose = (bank: keyof MapMusic, id: string) => stage.setMusic({ ...music, [bank]: id || undefined });
  return (
    <>
      <h4>Musiques des rives</h4>
      <p className="lab-note">En mode jeu, la musique suit la rive du personnage, avec un fondu de quelques secondes en traversant la rivière.</p>
      <div className="map-fields">
        {(["aube", "crepuscule"] as const).map((bank) => (
          <label key={bank}>
            {bank === "aube" ? "Aube" : "Crépuscule"}
            <select value={music[bank] ?? ""} onChange={(e) => choose(bank, e.target.value)}>
              <option value="">aucune</option>
              {[...new Set([...tracks, ...(music[bank] ? [music[bank]!] : [])])].map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </>
  );
}

// Zones de préparation des deux équipes : un cercle chacune, placé au point regardé puis réglé au mètre près.
function StartsPanel({ stage, starts }: { stage: MapStage; starts: MapStart[] }) {
  const place = (team: number) => {
    const at = stage.focus;
    if (!at) return;
    const next = [...starts];
    const radius = next[team]?.radius ?? START_RADIUS;
    next[team] = { x: round(at.x), z: round(at.z), radius, name: next[team]?.name ?? `Zone ${team + 1}` };
    stage.setStarts(next);
  };
  const change = (team: number, values: Partial<MapStart>) => stage.setStarts(starts.map((s, i) => (i === team ? { ...s, ...values } : s)));
  return (
    <>
      <h4>Zones de préparation</h4>
      <p className="lab-note">Une par équipe : les joueurs y attendent le début du combat. Les cercles ne se voient que dans l'éditeur.</p>
      {[0, 1].map((team) => {
        const start = starts[team];
        // La deuxième zone vient après la première (l'ordre des zones est celui du fichier).
        const disabled = team > starts.length;
        return (
          <div key={team}>
            <div className="map-buttons">
              <span className="map-start-label" style={{ color: START_COLORS[team].toHexString() }}>
                Zone {team + 1}
              </span>
              <button disabled={disabled || !stage.focus} onClick={() => place(team)} title="Centre de la zone au point du sol au centre de l'écran">
                {start ? "Déplacer au point regardé" : "Placer au point regardé"}
              </button>
            </div>
            {start && (
              <div className="map-fields">
                <NumberField label="x" value={start.x} step={1} onChange={(x) => change(team, { x })} />
                <NumberField label="z" value={start.z} step={1} onChange={(z) => change(team, { z })} />
                <NumberField label="Rayon (m)" value={start.radius} step={1} min={2} onChange={(radius) => change(team, { radius })} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

// Couleur validée à la fermeture du sélecteur (pas un geste à chaque mouvement de la souris dans la palette).
function ColorField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [color, setColor] = useState(value);
  useEffect(() => setColor(value), [value]);
  const commit = () => {
    if (color !== value) onChange(color);
  };
  return <input type="color" value={color} onChange={(e) => setColor(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />;
}

// Champ numérique validé à la sortie du champ ou avec Entrée (pas un geste par touche tapée).
function NumberField({ label, value, step, min, onChange }: { label: string; value: number; step: number; min?: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  // Champ vide ou invalide : la valeur reste celle d'avant.
  const commit = () => {
    const clean = text.trim().replace(",", ".");
    const next = Number(clean);
    if (clean && Number.isFinite(next) && next !== value && (min === undefined || next >= min)) onChange(next);
    // Valeur refusée, ou arrondie par l'éditeur à la même valeur : le champ reprend la valeur retenue.
    setText(String(value));
  };
  return (
    <label className="fx-field">
      {label}
      <input
        type="number"
        step={step}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
}

// Menu de tous les décors : recherche, pack, catégories ; un clic choisit le décor à poser (clic dans la scène : poser ;
// Maj + clic : poser une fois et le choisir ; R / Maj + R : tourner ; clic droit ou Échap : arrêter).
function DecorMenu({
  stage,
  placing,
  placeScale,
  setPlaceScale,
}: {
  stage: MapStage | null;
  placing: string | null;
  placeScale: number;
  setPlaceScale: (scale: number) => void;
}) {
  const [search, setSearch] = useState("");
  const [pack, setPack] = useState("");
  const groups = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    const items = CATALOG.items.filter((item) => (!pack || item.pack === pack) && words.every((w) => `${item.name} ${item.category}`.toLowerCase().includes(w)));
    const byCategory = new Map<string, CatalogItem[]>();
    for (const item of items) {
      const key = pack ? item.category : `${PACK_LABELS[item.pack] ?? item.pack} · ${item.category}`;
      byCategory.set(key, [...(byCategory.get(key) ?? []), item]);
    }
    return [...byCategory.entries()];
  }, [search, pack]);
  const count = groups.reduce((n, [, items]) => n + items.length, 0);
  return (
    <>
      <h4>Décors</h4>
      {placing && (
        <p className="lab-note">
          Pose de <b>{CATALOG_ITEMS.get(placing)?.name ?? placing}</b> : clic pour poser (Maj + clic : une fois puis le choisir), R / Maj + R pour tourner,
          clic droit ou Échap pour arrêter.
        </p>
      )}
      <NumberField label="Taille des décors posés" value={placeScale} step={0.25} min={0.05} onChange={(v) => setPlaceScale(round(v))} />
      <div className="map-buttons">
        <input type="text" placeholder="Rechercher (maison, arbre, Fence…)" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={pack} onChange={(e) => setPack(e.target.value)}>
          <option value="">Tous les packs</option>
          {CATALOG.libraries.map(({ pack: p }) => (
            <option key={p} value={p}>
              {PACK_LABELS[p] ?? p}
            </option>
          ))}
        </select>
      </div>
      <div className="map-catalog">
        {groups.map(([category, items]) => (
          <details key={category} open={!!search}>
            <summary>
              {category} ({items.length})
            </summary>
            {items.map((item) => {
              const size = item.max.map((v, i) => v - item.min[i]);
              return (
                <button
                  key={item.id}
                  className={placing === item.id ? "lab-tab-active" : ""}
                  onClick={() => (placing === item.id ? stage?.stopPlacing() : stage?.startPlacing(item.id))}
                  title={`${item.id} · ${size.map((v) => v.toFixed(1)).join(" × ")} m · bloque : ${COLLISION_LABELS[item.collision as MapCollision] ?? item.collision}`}
                >
                  {item.name}
                </button>
              );
            })}
          </details>
        ))}
        {!count && <p className="lab-note">Aucun décor.</p>}
      </div>
    </>
  );
}
