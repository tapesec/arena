import { StrictMode, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { createRoot } from "react-dom/client";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Scene } from "@babylonjs/core/scene";
import { CLASS_LIST, CLASSES, EFFECTS, classCatalogue, getAbility, haloOf, strikesOf, zoneRadius, type CombatEvent, guardConeOf, guardZoneOf, knockbackArc, knockbackOf, leapArc, leapOf, pullOf, pullProgress, type ClassId, type EffectKind } from "@arena/shared";
import {
  MAX_RATE,
  MIN_RATE,
  castTimeOf,
  clampAbilityAnimation,
  clampMomentEffects,
  effectsOf,
  momentLength,
  statusDurationOf,
  statusKindsOf,
  targetsSelf,
  CASTER_AFTER,
  casterLength,
  clipAt,
  clipDuration,
  normalizeAbilityAnimation,
  normalizeTuning,
  sequenceLength,
  zoneCenterIsTarget,
  canHaveProjectile,
  tuningOf,
  type ProjectileVisual,
  type ProjectilePath,
  shiftEffect,
  suggestedAbilityAnimation,
  type AbilityAnimation,
  type AbilityClip,
  type AnimationEffect,
  type AnimationTuning,
  type EffectAnchor,
  type EffectKey,
  type ClassAnimationTuning,
  type TargetReaction,
} from "./game/abilityAnimations";
import { CharacterAnimator, framesPerSecond, type AnimationInput } from "./game/CharacterAnimator";
import { ABILITY_FX, isProjectile, flightTime, shootsBolts, launchDelay, projectileDelay, setGestureLengthLookup, setProjectileLookup } from "./game/spellFx";
import { SpellEffects } from "./game/SpellEffects";
import { GUARD_SPELLS, type GuardActor } from "./game/guardFx";
import { HOLY_SPELLS, type HolyActor } from "./game/holyFx";
import { FIREBALL_SPELLS, type FireballActor } from "./game/fireballFx";
import { ARCANE_SPELLS, type ArcaneActor } from "./game/arcaneFx";
import { MELEE_SPELLS, type MeleeActor } from "./game/meleeFx";
import { createShots, liveBonePosition, setShotTimeScale, type ShotGesture, type Shots } from "./game/shotGesture";
import { BODY_CENTER, codeImpact, codeProjectile, codeSoundTracks, codeStatus, codeZone } from "./game/codeVisuals";
import { ABILITY_SOUNDS, type Cue } from "./game/codeSounds";
import { COMMON_SOUND_CHOICES, audio, type CommonSoundChoice } from "./audio/AudioManager";
import samples from "./audio/samples.json";
import { SOUNDS as SYNTH_SOUNDS } from "./audio/sounds";
import { projectileDirection, projectilePosition } from "./game/projectilePaths";
import { CreateLines } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import {
  BUILTIN_MARKS,
  DEFAULT_MARK,
  groundMarkChoices,
  groundMarkDef,
  groundMarkLabel,
  setGroundMarkDefs,
  type GroundMark,
  type GroundMarkDef,
} from "./game/groundMarks";
import {
  BUILTIN_OBJECTS,
  DEFAULT_OBJECT,
  objectChoices,
  objectDef,
  objectLabel,
  setObjectDefs,
  type ObjectDef,
  type PlacedObject,
} from "./game/objects3d";
import { ObjectEditor, ObjectList } from "./objectLab";
import {
  BUILTIN_OVERLAYS,
  DEFAULT_OVERLAY,
  overlayChoices,
  overlayDef,
  overlayLabel,
  setOverlayDefs,
  type OverlayDef,
  type PlacedOverlay,
} from "./game/overlays2d";
import { OverlayEditor, OverlayList } from "./overlayLab";
import soundCatalog from "./audio/soundCatalog.json";
import { EMPTY_EDITS, GAME_SOUND, gameGroupIdsUsing, sameEdits, type CatalogSound, type SoundEdits } from "./audio/soundEdits";
import { SoundEditor, SoundList, SoundPending, soundPlayer } from "./soundLab";
import { CommonSoundsPane } from "./commonSoundsLab";
import {
  AppearancePanel,
  DEFAULT_PLACEMENT,
  PlacementPanel,
  placementAppearance,
  placementFor,
  charactersOf,
  placementKey,
  wearerOf,
  type PlacementSelection,
} from "./appearanceLab";
import { mountedItems, recolorsOf, sanitizedAppearance } from "./appearanceData";
import { EMPTY_APPEARANCES, PLAY_SLOT, type Appearance, type AppearanceFile } from "./game/appearance";
import { GameModeLab } from "./gameModeLab";
import { MapEditor } from "./mapLab";

// L'éditeur a sa propre sourdine : celle du jeu (même adresse, donc même stockage) ne le coupe pas.
audio.useMutedKey("arena.lab.muted");
soundPlayer.setMuted(audio.settings.muted);
import type { PlayerVisual } from "./game/PlayerVisual";
import { gameCharacter } from "./game/gameAppearances";
import { ANIMATION_EDITS, type AnimationEditFile } from "./game/animationEdits";
import { RetouchSession } from "./retouchSession";
import { RetouchPanel } from "./retouchLab";
import { CLASS_ANIMATIONS, CharacterAssets, INSTRUMENT_ANIMATIONS, outline, usedAnimations, type CharacterAnimationSet, type CharacterInstance } from "./game/characterAssets";
import { GAME_CAMERA } from "./game/CameraController";
import { applyLighting, GAME_LIGHTING, type Lighting } from "./game/gameLighting";
import { AbilityEffectPlayer, EFFECT_ANCHORS, effectPosition, type EffectTrack } from "./game/abilityEffects";
import {
  BUILTIN_DEFS,
  CODE_RECIPES,
  DEFAULT_DEF,
  createFromDef,
  particleEffectChoices,
  particleEffectLabel,
  setParticleEffectDefs,
  type ParticleEffectDef,
} from "./game/particleDefs";
import { EffectEditor, EffectList, RequestsPanel, newEffectDef, type EffectStatus, type ParticleRequest } from "./particleLab";
import { MarkEditor, MarkList } from "./markLab";
import { ParticleFactory, type Recipe } from "./game/particles";
import type { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import catalog from "./animationCatalog.json";
import "./styles.css";
import { rebaseDraft, readStorage, useDevFileDraft, writeStorage, type DevFileDraft, type StoredDraft } from "./labDrafts";
import { enableToonStyle, toonStyleRequested } from "./game/toonStyle";
import { IS_TOUCH } from "./touch";

// Page de réglage des animations de compétence (http://localhost:5173/animation-lab.html), en développement
// seulement. Pour chaque compétence d'une classe : l'animation, la portion jouée et la vitesse, sur une timeline.
// Les réglages sont gardés en brouillon dans le navigateur, puis enregistrés dans src/game/animationTuning.json,
// que le jeu lit (voir AbilityAnimation pour leur sens).

const LIBRARIES = ["/dev-models/animations/UAL1.glb", "/dev-models/animations/UAL2.glb"];
const DRAFT_KEY = "arena.animationLab.draft2";
const SELECTION_KEY = "arena.animationLab.selection";
const FX_DRAFT_KEY = "arena.animationLab.fxDraft2";
const MARKS_DRAFT_KEY = "arena.animationLab.marksDraft";
const OBJECTS_DRAFT_KEY = "arena.animationLab.objectsDraft";
const OVERLAYS_DRAFT_KEY = "arena.animationLab.overlaysDraft";
const SOUNDS_DRAFT_KEY = "arena.animationLab.soundsDraft";
const COMMON_DRAFT_KEY = "arena.animationLab.commonSoundsDraft";
const SOUNDS = soundCatalog as CatalogSound[];
type Tab = "animations" | "effets" | "sol" | "objets" | "2d" | "sons" | "communs" | "apparence" | "placement" | "retouche" | "carte" | "mode";
// Pause dans la pose normale entre deux lectures « comme en jeu ».
// Meters between the caster and its target.
const LAB_GAP = 6;
const IDLE_PAUSE = 0.8;
// Pas de la timeline : une image d'animation à 60 images/s.
const SNAP = 1 / 60;

// Animations chargées par le jeu (✓) : celles de ses bibliothèques, et celles des réglages enregistrés (ajoutées aux
// bibliothèques par « node scripts/build-assets.mjs --animations »).
const IN_GAME = new Set([...(catalog as { name: string; inGame: boolean }[]).filter((a) => a.inGame).map((a) => a.name), ...usedAnimations()]);

interface FrameInfo {
  // Position de lecture (secondes) dans l'animation du lanceur, ou depuis le début du moment réglé ; null si rien
  // ne joue.
  playhead: number | null;
  // Progression de l'incantation simulée (0 à 1), null hors incantation.
  cast: number | null;
  // Onglet des effets, en comparaison : position à l'écran (pixels CSS) des étiquettes des deux versions.
  labels?: { x: number; y: number; text: string }[];
  // Moment de l'impact : position dans l'animation de réaction de la cible (secondes), null hors réaction.
  reactionHead?: number | null;
}

// Moments d'une compétence réglés sur la page : le geste du lanceur, puis ce que subit la cible (impact, état) et
// la zone d'effet.
type Moment = "caster" | "projectile" | "impact" | "status" | "zone";

// Disque de portée d'une zone dans le jeu (SpellEffects.spawnArea) : durée de son expansion et transparence
// (seul, ou avec des particules).
const AREA_DURATION = 0.7;
const AREA_ALPHA = 0.45;
const AREA_ALPHA_WITH_PARTICLES = 0.22;

// Sol de la scène : gris neutre, ou couleur de la terre de l'arène en vue de jeu (banc de comparaison).
const LAB_FLOOR = new Color3(0.15, 0.16, 0.19);
const ARENA_GROUND = Color3.FromHexString("#3a2618");

// Preview of a guard cone on the ground: opacity.
const GUARD_CONE_ALPHA = 0.28;

// Preview of a knockback: time the thrown target stays where it landed before the next loop (seconds).
const KNOCKBACK_REST = 0.6;

// The two camps, in the order of the appearances (the Appearance tab calls them Camp 1 and Camp 2).
const CAMP_NAMES = ["Aube (camp 1)", "Crépuscule (camp 2)"];

// Floor detail (pebbles, grass tufts, darker patches): landmarks that show how far a character moves (charge, leap,
// knockback). One tile of FLOOR_TILE meters, drawn once and repeated over the floor disc (FLOOR_RADIUS); the floor
// color tints it.
const FLOOR_RADIUS = 40;
const FLOOR_TILE = 8;
const FLOOR_PIXELS = 1024;
// Shade of the bare ground in the tile: the tint is raised by as much, so the floor keeps its color.
const FLOOR_BASE = 0.72;

function floorTint(color: Color3): Color3 {
  return color.scale(1 / FLOOR_BASE);
}

function floorTexture(scene: Scene): DynamicTexture {
  const texture = new DynamicTexture("floor-detail", FLOOR_PIXELS, scene, true);
  const context = texture.getContext() as unknown as CanvasRenderingContext2D;
  const size = FLOOR_PIXELS;
  const meter = size / FLOOR_TILE;
  // Always the same floor: a small seeded generator instead of Math.random.
  let seed = 20261216;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const gray = (shade: number) => `rgb(${Math.round(shade * 255)},${Math.round(shade * 255)},${Math.round(shade * 255)})`;
  // Drawn nine times, shifted by one tile in each direction: what crosses an edge comes back on the other side, so
  // the tile repeats without a seam.
  const wrapped = (draw: () => void) => {
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        context.save();
        context.translate(dx, dy);
        draw();
        context.restore();
      }
    }
  };
  context.fillStyle = gray(FLOOR_BASE);
  context.fillRect(0, 0, size, size);
  // Soft patches, darker or lighter, about a meter wide.
  for (let i = 0; i < 26; i++) {
    const x = random() * size;
    const y = random() * size;
    const radius = (0.5 + random() * 0.9) * meter;
    const shade = random() < 0.6 ? "0,0,0" : "255,255,255";
    const strength = 0.1 + random() * 0.1;
    wrapped(() => {
      const patch = context.createRadialGradient(x, y, 0, x, y, radius);
      patch.addColorStop(0, `rgba(${shade},${strength})`);
      patch.addColorStop(1, `rgba(${shade},0)`);
      context.fillStyle = patch;
      context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    });
  }
  // Pebbles, 4 to 14 cm, light with a darker underside; a few in small groups.
  for (let i = 0; i < 46; i++) {
    const groupX = random() * size;
    const groupY = random() * size;
    const count = random() < 0.3 ? 3 : 1;
    for (let j = 0; j < count; j++) {
      const x = groupX + (random() - 0.5) * 0.4 * meter * (count - 1);
      const y = groupY + (random() - 0.5) * 0.4 * meter * (count - 1);
      const width = (0.04 + random() * 0.1) * meter;
      const height = width * (0.6 + random() * 0.3);
      const angle = random() * Math.PI;
      const shade = 0.86 + random() * 0.14;
      wrapped(() => {
        context.fillStyle = "rgba(0,0,0,0.35)";
        context.beginPath();
        context.ellipse(x + width * 0.12, y + width * 0.16, width / 2, height / 2, angle, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = gray(shade);
        context.beginPath();
        context.ellipse(x, y, width / 2, height / 2, angle, 0, Math.PI * 2);
        context.fill();
      });
    }
  }
  // Grass tufts: a few short blades fanning out from one point.
  context.lineCap = "round";
  for (let i = 0; i < 34; i++) {
    const x = random() * size;
    const y = random() * size;
    const blades = 5 + Math.floor(random() * 5);
    const green = 150 + Math.floor(random() * 70);
    const strokes: [number, number, number][] = [];
    for (let j = 0; j < blades; j++) strokes.push([random() * Math.PI * 2, (0.08 + random() * 0.12) * meter, 1.5 + random() * 2]);
    wrapped(() => {
      context.strokeStyle = `rgb(${Math.round(green * 0.55)},${green},${Math.round(green * 0.4)})`;
      for (const [angle, length, width] of strokes) {
        context.lineWidth = width;
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
        context.stroke();
      }
    });
  }
  texture.update();
  // A dynamic texture clamps at its edges by default: it has to wrap to repeat.
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.uScale = texture.vScale = (FLOOR_RADIUS * 2) / FLOOR_TILE;
  texture.anisotropicFilteringLevel = 8;
  return texture;
}
// Night of the comparison bench: the sky and the sun dimmed by these factors.
const NIGHT_DIM = { sky: 0.3, sun: 0.12 };

// Éclairage de l'éditeur (plus fort que celui du jeu, pour voir les détails) ; la Vue de jeu prend celui du jeu.
const LAB_LIGHTING: Lighting = {
  sky: { direction: new Vector3(0, 1, 0.3), intensity: 0.9, diffuse: Color3.White(), groundColor: Color3.Black() },
  sun: { direction: new Vector3(-0.4, -1, -0.6), intensity: 1.6, diffuse: Color3.White() },
};

// Speed (m/s) of the run played in place under the preview of a caster's bolt: the forward jog.
const BOLT_PREVIEW_RUN = 5.36;
// Radius of the run round a circle of the comparison bench (m).
const CIRCLE_RADIUS = 2.5;
// Slow motion of the bolt's preview (a quarter of the speed).
const BOLT_PREVIEW_SLOW = 0.25;

class Stage {
  private engine: Engine;
  private scene: Scene;
  private assets: CharacterAssets;
  private holder: TransformNode;
  private fx: ParticleFactory;
  private instance: CharacterInstance | null = null;
  private floorMaterial!: StandardMaterial;
  // Onglets Apparence et Placement : personnage assemblé à montrer à la place de celui de la classe (voir load).
  appearance: Appearance | null = null;
  private mounts: AppearanceFile["mounts"] = {};
  private animator: CharacterAnimator | null = null;
  private build = 0;
  // Réglage montré, partagé avec l'animateur (le même objet est modifié à chaque changement).
  private tuning: ClassAnimationTuning = {};
  private abilityId = "";
  private entry: AbilityAnimation | null = null;
  private mode: "play" | "scrub" = "scrub";
  // Pose d'attente en boucle, sans compétence (bouton « Idle » des onglets Apparence et Placement).
  private resting = false;
  // Pendant la pose d'attente : pose de jeu figée, l'instrument entre les mains (place « joué » de l'onglet Placement).
  private playPose = false;
  // Instant montré en pose figée, pour chaque moment (secondes depuis le début du geste du lanceur, ou depuis
  // l'impact, le début de l'état, l'apparition de la zone).
  private scrubTimes: Record<Moment, number> = { caster: 0, projectile: 0, impact: 0, status: 0, zone: 0 };
  private moment: Moment = "caster";
  private cycle: { phase: "idle" | "cast" | "after"; time: number } = { phase: "idle", time: 0 };
  // Animation figée pour la pose montrée (sans fondu), tant qu'on ne relance pas la lecture.
  private frozen: AnimationGroup | null = null;
  // La pose figée joue d'un instrument : le luth est replacé à chaque image (les os ne sont à jour qu'au rendu).
  private frozenPlaying = false;
  private effects: AbilityEffectPlayer;
  // Cible : mannequin face au lanceur, à distance réglable (le lanceur lui-même pour une compétence sur soi).
  private targetHolder: TransformNode;
  private target: CharacterInstance | null = null;
  private targetAnimator: CharacterAnimator | null = null;
  private targetBuild = 0;
  private targetFrozen: AnimationGroup | null = null;
  private targetFx: AbilityEffectPlayer;
  private zoneFx: AbilityEffectPlayer;
  private statusShown = 4;
  // Lecture comme en jeu : temps depuis le départ du sort, et réaction de la cible déjà lancée.
  private sequence: { time: number; reacted: boolean; from: Vector3 | null; seed: number } | null = null;
  // Projectile réglé : ses effets en vol, et son trajet dessiné en pose figée.
  private projectileFx: AbilityEffectPlayer;
  private pathLine: LinesMesh | null = null;
  private pathKey = "";
  private flightAt = new Vector3();
  private flightAim = new Vector3();
  // Visuels du code (projectile, impact, zone, état) joués comme en jeu pour les moments pas encore réglés.
  private codeFx: SpellEffects;
  // Mannequin vu par les visuels d'état du code (ce que StatusFx lit d'un joueur).
  private codeDummy = {
    sessionId: CODE_DUMMY,
    isAlive: true,
    root: null as TransformNode | null,
    character: null as CharacterInstance | null,
    state: { effects: [] as { kind: string; remaining: number; source: string }[], castAbility: "", song: "", charging: false, team: 1 },
    hasEffect: (_kind: string) => false,
    playingAbility: () => null,
    handsPosition: () => false,
  };
  private zoneDisc: Mesh;
  private zoneMaterial: StandardMaterial;
  // Onglet des effets à particules : effet réglé (et version du code à comparer, à droite du personnage), joué en
  // boucle sur le personnage au repos.
  private fxPreview: { def: ParticleEffectDef; anchor: EffectAnchor; compare: Recipe | null; key: string } | null = null;
  private fxRuns: { system: ParticleSystem | null; at: Vector3; created: number; compare: boolean }[] = [];
  // Onglet des marques au sol : marque réglée, rejouée en boucle sous le personnage au repos.
  private markPreview: { def: GroundMarkDef; key: string; mark: GroundMark | null; created: number; at: Vector3 } | null = null;
  // Onglet des objets 3D : objet réglé, rejoué en boucle à l'accroche choisie, sur le personnage au repos.
  // Onglet de l'affichage 2D : affichage réglé, rejoué en boucle à l'accroche choisie.
  private overlayPreview: { def: OverlayDef; anchor: EffectAnchor; key: string; overlay: PlacedOverlay | null; created: number; at: Vector3 } | null =
    null;
  private objectPreview: { def: ObjectDef; anchor: EffectAnchor; key: string; object: PlacedObject | null; created: number; at: Vector3 } | null =
    null;
  private clock = 0;
  private camera: ArcRotateCamera;
  onFrame: ((info: FrameInfo) => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    // Rendu à la densité de l'écran (Retina) : image nette, comme en jeu (voir renderScale.ts).
    this.engine = new Engine(canvas, true, { stencil: true }, true);
    this.scene = new Scene(this.engine);
    if (toonStyleRequested()) enableToonStyle(this.scene);
    this.scene.clearColor = new Color4(0.09, 0.1, 0.13, 1);
    this.sky = new HemisphericLight("sky", Vector3.Up(), this.scene);
    this.sun = new DirectionalLight("sun", Vector3.Down(), this.scene);
    applyLighting(this.sky, this.sun, LAB_LIGHTING);
    // Trois-quarts face (le personnage regarde vers +z) ; la souris tourne autour, la molette rapproche.
    const camera = new ArcRotateCamera("camera", Math.PI / 3, 1.25, 5.5, new Vector3(0, 1.1, 0), this.scene);
    this.camera = camera;
    camera.lowerRadiusLimit = 2;
    camera.upperRadiusLimit = 60;
    camera.wheelPrecision = 40;
    camera.attachControl(canvas, true);
    this.cameraKeys = { up: camera.keysUp, down: camera.keysDown, left: camera.keysLeft, right: camera.keysRight };
    const floor = CreateDisc("floor", { radius: FLOOR_RADIUS, tessellation: 96 }, this.scene);
    floor.rotation.x = Math.PI / 2;
    const material = new StandardMaterial("floor", this.scene);
    this.floorMaterial = material;
    material.diffuseTexture = floorTexture(this.scene);
    material.diffuseColor = floorTint(LAB_FLOOR);
    material.specularColor = Color3.Black();
    floor.material = material;
    this.holder = new TransformNode("holder", this.scene);
    // La cible regarde le lanceur.
    this.targetHolder = new TransformNode("targetHolder", this.scene);
    this.targetHolder.rotation.y = Math.PI;
    this.targetHolder.position.z = LAB_GAP;
    // Point aimed at by the preview of a caster's bolt at a target behind it (no dummy there).
    this.behindPoint = new TransformNode("behindPoint", this.scene);
    this.behindPoint.position.set(1.5, 0, -8);
    this.assets = new CharacterAssets(this.scene, LIBRARIES);
    // « Retouche » tab: the characters keep their clips as they were before their touch-ups, which come from the tab.
    this.assets.keepEditSources = true;
    this.assets.editsOf = (model) => this.edits.models[model];
    this.fx = new ParticleFactory(this.scene);
    // Le sol de la page est plat.
    this.codeFx = new SpellEffects(this.scene, () => 0);
    this.effects = new AbilityEffectPlayer(this.fx, this.codeFx.scenery);
    this.targetFx = new AbilityEffectPlayer(this.fx, this.codeFx.scenery);
    this.zoneFx = new AbilityEffectPlayer(this.fx, this.codeFx.scenery);
    this.projectileFx = new AbilityEffectPlayer(this.fx, this.codeFx.scenery);
    // Un état réglé dans le brouillon remplace les particules d'état du code.
    this.codeFx.statuses.isTuned = () => this.entry?.status !== undefined;
    // The source of the target's states (disarm) is the caster shown.
    this.codeFx.statuses.linkSource = () => this.holder;
    // Sons des pistes : joués au centre, un peu à gauche ou à droite selon leur place devant la caméra.
    this.codeFx.scenery.sounds = {
      play: (recipe, at, { volume, rate, loop, offset }) => {
        let stopped = false;
        let handle: { stop(): void } | null = null;
        audio
          .playTrack(recipe, { volume, rate, loop, offset, pan: Math.max(-1, Math.min(1, at.x / 6)) })
          .then((h) => {
            handle = h;
            if (stopped) handle?.stop();
          })
          .catch(() => undefined);
        return {
          stop: () => {
            stopped = true;
            handle?.stop();
          },
        };
      },
    };
    this.zoneDisc = CreateDisc("zone", { radius: 1, tessellation: 64 }, this.scene);
    this.zoneDisc.rotation.x = Math.PI / 2;
    this.zoneMaterial = new StandardMaterial("zone", this.scene);
    this.zoneMaterial.disableLighting = true;
    this.zoneMaterial.emissiveColor = new Color3(0.5, 0.7, 1);
    this.zoneMaterial.alpha = AREA_ALPHA;
    this.zoneDisc.material = this.zoneMaterial;
    this.zoneDisc.isVisible = false;
    this.scene.onBeforeRenderObservable.add(() => this.tick(Math.min(this.engine.getDeltaTime() / 1000, 0.1)));
    this.engine.runRenderLoop(() => this.scene.render());
    window.addEventListener("resize", this.resize);
  }

  // Onglet Carte : la scène des personnages s'arrête (la carte a sa propre scène, et ses images/s doivent être justes).
  setPaused(paused: boolean) {
    this.engine.stopRenderLoop();
    if (!paused) this.engine.runRenderLoop(() => this.scene.render());
  }

  private resize = () => this.engine.resize();

  // Touch-ups of the animations being made (« Retouche » tab), used by the characters created from now on.
  edits: AnimationEditFile = ANIMATION_EDITS;
  // « Retouche » tab: the clip played by hand and the skeleton (see RetouchSession), remade for each character.
  retouch: RetouchSession | null = null;
  private retouchPick: ((bone: string) => void) | null = null;
  // Where the tab was (clip, moment, bone…), found again when it is reopened or the character is created again.
  // Class the state was left on: another class starts on its own rest pose.
  private retouchClass = "";
  private retouchState: Partial<Pick<RetouchSession, "clip" | "time" | "playing" | "speed" | "boneMode" | "showFingers" | "ik" | "look" | "body" | "selected">> = {};

  startRetouch(onPick: (bone: string) => void) {
    this.retouchPick = onPick;
    this.placeCaster(null);
    if (!this.retouch && this.instance) this.openRetouch(this.instance);
  }

  stopRetouch() {
    this.retouchPick = null;
    this.closeRetouch();
    if (this.instance) this.restart();
  }

  private openRetouch(instance: CharacterInstance) {
    const session = new RetouchSession(this.scene, instance, this.engine.getRenderingCanvas()!, this.retouchPick ?? (() => undefined));
    const { clip: kept, ...rest } = this.retouchState;
    const clip = this.retouchClass === this.classId ? kept : undefined;
    // Else the rest pose of the class, paused (not the last pose left by another tab).
    const idle = CLASS_ANIMATIONS[this.classId].idle;
    const reopened = !!clip && instance.animations.has(clip);
    if (reopened) session.open(clip);
    else if (idle && instance.animations.has(idle)) session.open(idle);
    Object.assign(session, reopened ? rest : { ...rest, playing: false, time: 0 });
    this.retouch = session;
  }

  private closeRetouch() {
    const r = this.retouch;
    if (r) this.retouchClass = this.classId;
    if (r) this.retouchState = { clip: r.clip, time: r.time, playing: r.playing, speed: r.speed, boneMode: r.boneMode, showFingers: r.showFingers, ik: r.ik, look: r.look, body: r.body, selected: r.selected };
    r?.dispose();
    this.retouch = null;
  }

  async load(classId: string): Promise<CharacterInstance | null> {
    const build = ++this.build;
    this.closeRetouch();
    this.classId = classId;
    this.shots?.dispose();
    this.shots = null;
    this.shotOf = null;
    this.effects.stopAll();
    this.targetFx.stopAll();
    this.stopFx();
    this.resetRuns();
    this.animator = null;
    this.frozen = null;
    this.restoreMatte();
    this.instance?.dispose();
    this.instance = null;
    const appearance = this.appearance && sanitizedAppearance(this.appearance);
    // The appearance being edited (Appearance and Placement tabs), else the character the game shows for this class
    // and camp; the old model of the class only serves when a camp has no appearance yet.
    const custom = appearance
      ? { appearance, items: mountedItems(appearance), mounts: this.mounts[appearance.model] ?? {}, recolors: recolorsOf(appearance) }
      : gameCharacter(classId, this.camp);
    const instance = await this.assets.create(classId, this.holder, undefined, custom);
    if (build !== this.build) {
      instance?.dispose();
      return null;
    }
    if (!instance) return null;
    this.instance = instance;
    // (Its gestures before the arms laid on the blunderbuss, as in the game: each gives back what it found.)
    if (instance.guns) this.ensureShot(instance);
    this.refreshBench();
    this.restart();
    if (this.retouchPick) this.openRetouch(instance);
    return instance;
  }

  // Camp of the caster (0 or 1), as chosen in the class menu: the target dummy wears the other camp's appearance.
  camp = 0;

  // Target dummy, of the chosen class: in the other camp, or in the caster's for an ability cast on an ally.
  async loadTarget(classId: string, ally = false): Promise<void> {
    const build = ++this.targetBuild;
    this.targetFx.stopAll();
    this.targetAnimator = null;
    this.targetFrozen = null;
    this.restoreMatte();
    if (this.target) this.codeFx.disarms.restore(this.target);
    this.target?.dispose();
    this.target = null;
    const instance = await this.assets.create(classId, this.targetHolder, undefined, gameCharacter(classId, ally ? this.camp : 1 - this.camp));
    if (build !== this.targetBuild) {
      instance?.dispose();
      return;
    }
    if (!instance) return;
    this.target = instance;
    this.refreshBench();
    this.targetAnimator = new CharacterAnimator(instance.animations, instance.set, {});
    this.updateTargetVisibility();
    if (this.mode === "scrub") this.showFrame();
  }

  setDistance(distance: number) {
    this.distance = distance;
    this.placeTarget(null);
    if (this.moment !== "caster" || leapOf(getAbility(this.abilityId))) this.frameMoment();
  }

  // Distance between the caster and the target at rest (meters).
  private distance = 6;

  // Puts the caster where it is sinceRelease seconds after the ability left: at rest (null, or an ability without
  // leap), else along its jump towards the target, then landed next to it. The guard cone shows on the ground in
  // front of the caster from the landing on.
  private placeCaster(sinceRelease: number | null) {
    const ability = getAbility(this.abilityId);
    const leap = sinceRelease !== null && sinceRelease >= 0 ? leapOf(ability) : undefined;
    const arc = leap ? leapArc(leap, this.distance, sinceRelease!) : { travelled: 0, height: 0 };
    // A blink (Light Step): the caster is there at once, a moment after the release (as the server moves it).
    const blink = ability?.effects.find((effect) => effect.type === "blink");
    const blinked = blink && sinceRelease !== null && sinceRelease >= BLINK_PREVIEW_DELAY && sinceRelease < BLINK_PREVIEW_STAY ? blink.distance : 0;
    // The Guard's preview: the Guardian stands where it was moved to (see moveGuardian); at rest (Appearance,
    // Placement) and in the workshop tabs, at its place.
    const moved = GUARD_SPELLS.has(this.abilityId) && !this.resting && !this.workshop;
    const spot = moved ? this.guardSpot : Vector3.ZeroReadOnly;
    if (!moved) this.holder.rotation.y = 0;
    this.holder.position.x = spot.x;
    this.holder.position.z = spot.z + arc.travelled + blinked;
    this.holder.position.y = arc.height;
    const cone = leap && sinceRelease! >= leap.airTime ? guardConeOf(ability) : undefined;
    if (cone) {
      const key = `${cone.angle}/${cone.length}`;
      if (this.coneKey !== key) {
        this.coneMesh?.dispose(false, true);
        // A slice of disc laid on the ground, centered on the caster's front (+z).
        const mesh = CreateDisc("guardCone", { radius: cone.length, tessellation: 48, arc: cone.angle / 360 }, this.scene);
        mesh.rotation.x = Math.PI / 2;
        mesh.rotation.z = Math.PI / 2 - (cone.angle * Math.PI) / 360;
        mesh.position.y = 0.04;
        mesh.parent = this.holder;
        mesh.isPickable = false;
        const material = new StandardMaterial("guardCone", this.scene);
        material.disableLighting = true;
        material.backFaceCulling = false;
        // Blue, as in game (PlayerVisual.updateGuardCone).
        material.emissiveColor = new Color3(0.25, 0.55, 1);
        material.alpha = GUARD_CONE_ALPHA;
        mesh.material = material;
        this.coneMesh = mesh;
        this.coneKey = key;
      }
    }
    if (this.coneMesh) this.coneMesh.isVisible = !!cone;
  }

  private coneMesh: Mesh | null = null;
  private coneKey = "";

  // Puts the target where it is sinceImpact seconds after the hit: at rest (null, or an ability without knockback),
  // else thrown back along its arc, then lying where it landed until the sequence ends (see knockbackArc).
  private placeTarget(sinceImpact: number | null) {
    const knockback = sinceImpact !== null && sinceImpact >= 0 && !targetsSelf(this.abilityId) ? knockbackOf(getAbility(this.abilityId)) : undefined;
    const arc = knockback ? knockbackArc(knockback, sinceImpact!) : { travelled: 0, height: 0 };
    // A pulled target: hauled towards the caster in jerks once the hook has caught it.
    const pull = sinceImpact !== null && sinceImpact >= 0 ? pullOf(getAbility(this.abilityId)) : undefined;
    const hauled = pull ? Math.max(0, this.distance - pull.stop) * pullProgress(pull, sinceImpact!) : 0;
    // Guard: the dummy is an ally standing in its zone.
    const rest = GUARD_SPELLS.has(this.abilityId) ? Math.min(this.distance, LAB_GUARD_ALLY) : this.distance;
    this.targetHolder.position.z = rest + arc.travelled - hauled;
    this.targetHolder.position.y = arc.height;
  }

  setStatusShown(seconds: number) {
    this.statusShown = seconds;
  }

  setMoment(moment: Moment) {
    if (moment === this.moment) return;
    this.moment = moment;
    this.frameMoment();
    if (this.mode === "scrub") this.showFrame();
  }

  // Durée d'une animation, en secondes.
  clipLength(name: string): number {
    const group = this.instance?.animations.get(name);
    return group ? (group.to - group.from) / framesPerSecond(group) : 0;
  }

  select(abilityId: string, entry: AbilityAnimation | null) {
    const changed = abilityId !== this.abilityId || JSON.stringify(entry?.clips) !== JSON.stringify(this.entry?.clips);
    const switched = abilityId !== this.abilityId;
    this.abilityId = abilityId;
    this.entry = entry;
    for (const key of Object.keys(this.tuning)) delete this.tuning[key];
    if (entry) this.tuning[abilityId] = entry;
    if (switched) {
      this.updateTargetVisibility();
      this.frameMoment();
      // A Guard raised in the preview does not outlive it, and the Guardian goes back to its place.
      this.guardUntil = null;
      this.guardBlocks = [];
      this.guardSpot.setAll(0);
      this.guardKeys.clear();
      const guard = GUARD_SPELLS.has(abilityId);
      this.camera.keysUp = guard ? [] : this.cameraKeys.up;
      this.camera.keysDown = guard ? [] : this.cameraKeys.down;
      this.camera.keysLeft = guard ? [] : this.cameraKeys.left;
      this.camera.keysRight = guard ? [] : this.cameraKeys.right;
      this.holder.rotation.y = 0;
      this.placeCaster(null);
    }
    if (this.mode === "scrub") this.showFrame();
    else if (changed) this.restart();
  }

  // Lecture comme en jeu : pose normale, incantation, départ du sort, impact, état, puis on recommence.
  play() {
    this.mode = "play";
    this.resting = false;
    this.restart();
  }

  // Arrête la boucle de la compétence : le personnage reste dans sa pose d'attente.
  // Caster's basic attack (Animations tab, in the waiting pose): the gesture of the free hand and the bolt, at the
  // target dummy in front or at a point behind (the torso turns towards it).
  private classId = "";
  private behindPoint: TransformNode;
  private shots: Shots | null = null;
  private get shot(): ShotGesture | null {
    return this.shots?.basic ?? null;
  }
  private shotOf: CharacterInstance | null = null;
  // The caster runs in place meanwhile.
  boltRunning = false;
  // Slow motion of the gesture and the bolt (the run keeps its pace).
  setBoltSlow(slow: boolean) {
    const scale = slow ? BOLT_PREVIEW_SLOW : 1;
    setShotTimeScale(scale);
    this.codeFx.bolts.timeScale = scale;
    this.codeFx.fireball.timeScale = scale;
  }
  playBolt(behind: boolean) {
    const instance = this.instance;
    if (!instance || !shootsBolts(this.classId)) return;
    this.ensureShot(instance);
    const target = behind ? this.behindPoint : this.targetHolder;
    const aim = new Vector3();
    const at = () => aim.copyFrom(target.getAbsolutePosition());
    this.shot?.play(at);
    if (this.shot) {
      this.instance?.guns?.point(this.shot.side, at, this.shot.length, this.shot);
      if (this.shot.side === "r") this.instance?.sling?.throws(this.shot.length, this.shot.whip, this.shot.whirls);
      if (this.shot.side === "r") this.instance?.wand?.throws(this.shot.length, this.shot.whip);
    }
    const hand = this.shot?.hand;
    // Without a hand bone, from the caster's chest (as in the game).
    const chest = () => this.holder.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
    this.codeFx.basicBolt(this.classId, () => instance.guns?.muzzle("l", new Vector3()) ?? instance.wand?.tip(new Vector3()) ?? (hand ? liveBonePosition(hand) : chest()), target, this.camp, "");
  }

  private ensureShot(instance: CharacterInstance) {
    if (this.shotOf === instance) return;
    this.shots?.dispose();
    this.shots = createShots(this.scene, this.holder, instance.bones, instance.animations, instance.model, instance.throwsWith, instance.chestAside);
    this.shotOf = instance;
  }

  // The Priest's Smite and Light Step (HolyFx; in a match the game drives it): the caster and the dummy stand for its
  // characters, and the outcomes the server would send are played at their times.
  private holyCast: { elapsed: number; duration: number } | null = null;
  private holyActors: { caster: HolyActor & FireballActor; target: HolyActor & FireballActor } | null = null;
  private holyEvents: { at: number; event: CombatEvent }[] = [];
  private holyClock = 0;
  // When the last Holy Shockwave went off (its target is shown thrown for the flight).
  private holyThrownAt: number | null = null;
  // Number of the cast shown (one more at each cast), as the server's castSeq.
  holySeq = 0;

  private holy(): { caster: HolyActor & FireballActor; target: HolyActor & FireballActor } {
    if (this.holyActors) return this.holyActors;
    const lab = this;
    const caster: HolyActor & FireballActor = {
      get camp() {
        return lab.camp;
      },
      sessionId: "lab-caster",
      root: this.holder,
      isAlive: true,
      get state() {
        const cast = lab.holyCast && (HOLY_SPELLS.has(lab.abilityId) || lab.instance?.moon || lab.instance?.starHorn || FIREBALL_SPELLS.has(lab.abilityId)) ? lab.holyCast : null;
        return { castAbility: cast ? lab.abilityId : "", castElapsed: cast?.elapsed ?? 0, castDuration: cast?.duration ?? 0, castTarget: cast ? CODE_DUMMY : "", castSeq: lab.holySeq, team: 0, forced: "" };
      },
      // (Divine Shield is shown on its caster.)
      hasEffect: (kind) => kind === "divineShield" && lab.abilityId === kind && lab.holyThrownAt !== null && lab.holyClock - lab.holyThrownAt < 6,
      handPosition: (out, which = "free") => {
        if (this.instance && which === "free") this.ensureShot(this.instance);
        const hand = which === "free" ? this.shot?.hand : this.instance?.bones.get(this.instance.throwsWith === "r" ? "hand_l" : "hand_r");
        if (hand && !hand.isDisposed()) return out.copyFrom(liveBonePosition(hand));
        return out.copyFrom(this.holder.getAbsolutePosition()).addInPlaceFromFloats(0, BODY_CENTER, 0);
      },
      moonTop: (out) => this.instance?.moon?.top(out) ?? null,
      spellSource: (which, out) => this.instance?.starHorn?.[which](out) ?? null,
    };
    const target: HolyActor & FireballActor = {
      camp: 1,
      sessionId: CODE_DUMMY,
      root: this.targetHolder,
      isAlive: true,
      // Thrown by a Shockwave for its flight after the release (the server would say so).
      get state() {
        const knockback = getAbility(lab.abilityId)?.effects.find((effect) => effect.type === "knockback");
        const flying = knockback?.type === "knockback" && lab.holyThrownAt !== null && lab.holyClock - lab.holyThrownAt < knockback.airTime;
        // (Called over: the hand takes it, but it stays where it stands.)
        const rescue = getAbility(lab.abilityId)?.effects.find((effect) => effect.type === "rescue");
        const held = rescue?.type === "rescue" && lab.holyThrownAt !== null && lab.holyClock - lab.holyThrownAt < rescue.airTime;
        return { castAbility: "", castElapsed: 0, castDuration: 0, castTarget: "", castSeq: 0, team: 1, forced: flying ? "knockback" : held ? "rescue" : "" };
      },
      hasEffect: () => false,
      handPosition: (out) => out.copyFrom(this.targetHolder.getAbsolutePosition()).addInPlaceFromFloats(0, BODY_CENTER, 0),
    };
    this.holyActors = { caster, target };
    return this.holyActors;
  }

  // The Guardian's blows (MeleeFx; in a match the game drives it): the caster's weapon leaves its trail, and its blows
  // land on the dummy as the server's outcomes would.
  private meleeActors(): { caster: MeleeActor; target: MeleeActor } {
    const lab = this;
    return {
      caster: {
        sessionId: "lab-caster",
        root: this.holder,
        isAlive: true,
        get camp() {
          return lab.camp;
        },
        get character() {
          return lab.instance;
        },
        get state() {
          return { classId: lab.classId, charging: false };
        },
      },
      target: { sessionId: CODE_DUMMY, root: this.targetHolder, isAlive: true, camp: 1, character: null, state: { classId: "", charging: false } },
    };
  }

  // The Guard (GuardFx; in a match the game drives it): the dummy is an ally in its zone, struck by an enemy Blade.
  private guardActors(): { caster: GuardActor; ally: GuardActor; striker: GuardActor } {
    const lab = this;
    this.guardStriker ??= new TransformNode("labGuardStriker", this.scene);
    const up = () => lab.guardUntil !== null && lab.holyClock < lab.guardUntil;
    return {
      caster: {
        sessionId: "lab-caster",
        root: this.holder,
        isAlive: true,
        get camp() {
          return lab.camp;
        },
        get character() {
          return lab.instance;
        },
        state: { team: 0 },
        hasEffect: () => up(),
      },
      ally: { sessionId: CODE_DUMMY, root: this.targetHolder, isAlive: true, camp: this.camp, character: null, state: { team: 0 }, hasEffect: () => false },
      striker: { sessionId: "lab-striker", root: this.guardStriker, isAlive: true, camp: 1, character: null, state: { team: 1 }, hasEffect: () => false },
    };
  }
  private guardStriker: TransformNode | null = null;
  private guardUntil: number | null = null;
  private guardBlocks: number[] = [];

  private releaseGuard() {
    const { caster } = this.guardActors();
    const zone = guardZoneOf(getAbility("guard"));
    this.guardUntil = this.holyClock + (zone?.duration ?? 5);
    this.codeFx.guard.onAbility("guard", caster);
  }

  // The Guard's preview: the Guardian is moved with the arrows (or WASD / ZQSD), within LAB_GUARD_ROAM meters of its
  // place, to see allies come into its zone and leave it.
  private guardSpot = new Vector3();
  // The camera's arrow keys, taken from it while the Guard is shown (the arrows move the Guardian then).
  private cameraKeys: { up: number[]; down: number[]; left: number[]; right: number[] };
  private guardKeys = new Set<string>();
  private guardMoving = false;

  // A key pressed (down) or released; true when it moves the Guardian. A release always counts (it may come after a
  // change of tab or of focus).
  guardKey(code: string, down: boolean): boolean {
    if (!down) return this.guardKeys.delete(code);
    if (!GUARD_SPELLS.has(this.abilityId) || !(code in GUARD_MOVE_KEYS)) return false;
    this.guardKeys.add(code);
    return true;
  }

  // Every key let go (the window lost the focus: their release will not come).
  releaseGuardKeys() {
    this.guardKeys.clear();
  }

  // Another tab: no key held, and the Guardian at its place there (or back where it was moved to, back here).
  tabChanged() {
    this.guardKeys.clear();
    this.placeCaster(null);
  }

  // Moves the Guardian along the keys held, relative to the camera, facing where it goes.
  private moveGuardian(dt: number) {
    let forward = 0;
    let right = 0;
    for (const code of this.guardKeys) {
      const [f, r] = GUARD_MOVE_KEYS[code];
      forward += f;
      right += r;
    }
    this.guardMoving = GUARD_SPELLS.has(this.abilityId) && this.mode === "play" && !this.resting && !this.workshop && (forward !== 0 || right !== 0);
    if (!this.guardMoving) return;
    const camera = this.camera.getForwardRay().direction;
    const ahead = new Vector3(camera.x, 0, camera.z).normalize();
    const side = new Vector3(ahead.z, 0, -ahead.x);
    const step = ahead.scale(forward).addInPlace(side.scale(right)).normalize();
    this.guardSpot.addInPlace(step.scale(LAB_GUARD_SPEED * dt));
    const far = Math.hypot(this.guardSpot.x, this.guardSpot.z);
    if (far > LAB_GUARD_ROAM) this.guardSpot.scaleInPlace(LAB_GUARD_ROAM / far);
    this.holder.rotation.y = Math.atan2(step.x, step.z);
    this.holder.position.x = this.guardSpot.x;
    this.holder.position.z = this.guardSpot.z;
  }

  // The enemy Blade striking the ally in the Guard's preview (in the other camp), loaded once per camp.
  private striker: CharacterInstance | null = null;
  private strikerAnimator: CharacterAnimator | null = null;
  private strikerCamp = -1;
  private strikerBuild = 0;
  private nextStrike = 0;

  private ensureStriker(root: TransformNode) {
    const camp = 1 - this.camp;
    if (this.strikerCamp === camp) return;
    this.strikerCamp = camp;
    const build = ++this.strikerBuild;
    this.striker?.dispose();
    this.striker = null;
    this.strikerAnimator = null;
    void this.assets
      .create("lame", root, undefined, gameCharacter("lame", camp))
      .then((instance) => {
        if (!instance) return;
        // The camp changed meanwhile: another one is on its way.
        if (build !== this.strikerBuild || root.isDisposed()) {
          instance.dispose();
          return;
        }
        this.striker = instance;
        this.strikerAnimator = new CharacterAnimator(instance.animations, instance.set, {});
        this.refreshBench();
      })
      .catch(() => undefined);
  }

  // The Guard's preview: an enemy Blade behind the ally strikes it every LAB_STRIKE_EVERY seconds; while the Guard is
  // up its blows are blocked (as the server would say), else the ally takes them.
  private tickGuard(dt: number) {
    const { caster, ally, striker } = this.guardActors();
    const shown = GUARD_SPELLS.has(this.abilityId) && !this.workshop;
    striker.root.setEnabled(shown);
    if (shown) {
      this.ensureStriker(striker.root);
      const p = this.targetHolder.getAbsolutePosition();
      // On the ally's side, facing it (in view, not between it and the camera).
      striker.root.position.set(p.x + LAB_STRIKER_SIDE, 0, p.z + LAB_STRIKER_BACK);
      striker.root.rotation.y = Math.atan2(-LAB_STRIKER_SIDE, -LAB_STRIKER_BACK);
      this.strikerAnimator?.update(this.idleInput());
      // Blows only while the preview plays (not on a frozen frame, nor at rest in the Appearance or Placement tab).
      if (this.strikerAnimator && this.mode === "play" && !this.resting && this.holyClock >= this.nextStrike) {
        this.strikerAnimator.attack();
        this.guardBlocks.push(this.holyClock + LAB_STRIKE_CONTACT);
        this.nextStrike = this.holyClock + LAB_STRIKE_EVERY;
      }
    }
    for (let i = this.guardBlocks.length - 1; i >= 0; i--) {
      if (this.guardBlocks[i] > this.holyClock) continue;
      this.guardBlocks.splice(i, 1);
      if (!shown) continue;
      if (this.guardUntil !== null && this.holyClock < this.guardUntil) {
        const event: CombatEvent = { kind: "blocked", sourceId: striker.sessionId, targetId: ally.sessionId, abilityId: "auto", detail: caster.sessionId };
        this.codeFx.guard.onCombat(event, striker, ally, (id) => (id === caster.sessionId ? caster : undefined));
      } else this.targetAnimator?.react("light");
    }
    this.codeFx.guard.update(dt, shown ? [caster, ally] : []);
  }

  private releaseMelee() {
    const { caster, target } = this.meleeActors();
    this.codeFx.melee.onAbility(this.abilityId, caster, target);
    // (Only the techniques struck with a weapon or a foot wait for this.)
    this.codeFx.melee.onCombat({ kind: "damage", sourceId: caster.sessionId, targetId: target.sessionId, abilityId: this.abilityId, amount: 1, melee: true }, caster, target);
  }

  private arcane: { caster?: ArcaneActor; target?: ArcaneActor } = {};

  private tickHoly(dt: number) {
    const melee = this.meleeActors();
    this.codeFx.melee.update(dt, [melee.caster]);
    this.holyClock += dt;
    const { caster, target } = this.holy();
    const byId = (id: string) => (id === caster.sessionId ? caster : id === target.sessionId ? target : undefined);
    for (let i = this.holyEvents.length - 1; i >= 0; i--) {
      const due = this.holyEvents[i];
      if (due.at > this.holyClock) continue;
      this.holyEvents.splice(i, 1);
      this.codeFx.holy.onCombat(due.event, byId(due.event.sourceId), byId(due.event.targetId));
    }
    this.codeFx.holy.update(dt, [caster, target], byId);
    this.codeFx.fireball.update(dt, [caster, target]);
    // The Arcanist's Bubble, Mirror Image (its puff only) and Toad (the dummy keeps its shape). The same
    // objects from one image to the next: the Bubble follows its caster.
    const spell = this.abilityId;
    const casting = this.holyCast && ARCANE_SPELLS.has(spell) ? this.holyCast : null;
    const shown = this.holyThrownAt === null ? Infinity : this.holyClock - this.holyThrownAt;
    this.arcane.caster = Object.assign(this.arcane.caster ?? {}, {
      ...{ sessionId: caster.sessionId, root: caster.root, isAlive: true, camp: caster.camp, handPosition: caster.handPosition },
      state: { classId: this.classId, castAbility: casting ? spell : "", castElapsed: casting?.elapsed ?? 0, castDuration: casting?.duration ?? 0 },
      hasEffect: (kind) => kind === "bubble" && spell === kind && shown < 5,
      ownSpell: () => false,
    } satisfies ArcaneActor);
    this.arcane.target = Object.assign(this.arcane.target ?? {}, {
      ...{ sessionId: target.sessionId, root: target.root, isAlive: true, camp: target.camp, handPosition: target.handPosition },
      state: { classId: "", castAbility: "", castElapsed: 0, castDuration: 0 },
      hasEffect: (kind) => kind === "toad" && spell === kind && shown < 6,
      ownSpell: () => false,
    } satisfies ArcaneActor);
    this.codeFx.arcane.update(dt, [this.arcane.caster, this.arcane.target]);
    this.tickGuard(dt);
  }

  // The spell goes off: what the server would send next (Smite's strikes, Light Step's heals on the caster).
  private releaseHoly() {
    const { caster, target } = this.holy();
    const ability = getAbility(this.abilityId);
    // (The hermit throws its heals: to the dummy, to see them fly.)
    const onTarget = this.abilityId === "smite" || this.abilityId === "lightPillar" || this.abilityId === "faithCall" || (!!this.instance?.starHorn && !HOLY_SPELLS.has(this.abilityId));
    this.holyThrownAt = this.holyClock;
    this.codeFx.holy.onAbility(this.abilityId, caster, onTarget ? target : caster, [target]);
    const strikes = strikesOf(ability);
    const halo = haloOf(ability);
    const event = (kind: CombatEvent["kind"]): CombatEvent => ({ kind, sourceId: caster.sessionId, targetId: onTarget ? target.sessionId : caster.sessionId, abilityId: this.abilityId, amount: 1 });
    if (strikes) for (let i = 0; i < strikes.count; i++) this.holyEvents.push({ at: this.holyClock + i * strikes.interval, event: event("damage") });
    if (halo) for (let t = 0; t < halo.duration - 1e-3; t += halo.interval) this.holyEvents.push({ at: this.holyClock + BLINK_PREVIEW_DELAY + t, event: event("heal") });
  }

  rest() {
    if (this.resting) return;
    this.mode = "play";
    this.resting = true;
    this.restart();
  }

  // Pose de jeu figée (réglage de la place « joué » d'un instrument), à la place de la pose d'attente.
  setPlayPose(on: boolean) {
    if (this.playPose === on) return;
    this.playPose = on;
    if (this.resting) this.restart();
  }

  private showPlayPose(instance: CharacterInstance) {
    const group = [...INSTRUMENT_ANIMATIONS].map((name) => instance.animations.get(name)).find((g) => !!g);
    if (!group) return;
    for (const other of instance.animations.values()) other.stop();
    group.enableBlending = false;
    group.start(false, 1, group.from, group.to);
    group.pause();
    // Au milieu du morceau : les mains sont en place.
    group.goToFrame((group.from + group.to) / 2);
    this.frozen = group;
  }

  // Retour aux autres onglets : la pose figée habituelle.
  leaveRest() {
    if (!this.resting) return;
    this.resting = false;
    this.mode = "scrub";
    this.restart();
  }

  // Pose figée à un instant du moment réglé.
  scrub(time: number) {
    // Sur un moment de la cible, les effets actifs à l'instant montré sont relancés : une gerbe (impact, zone) émet
    // une seule fois à sa création, elle ne se reverrait pas sinon.
    if (this.moment !== "caster" && time !== this.scrubTimes[this.moment]) {
      this.targetFx.stopAll();
      this.zoneFx.stopAll();
      this.projectileFx.stopAll();
    }
    this.mode = "scrub";
    this.resting = false;
    this.scrubTimes[this.moment] = time;
    this.showFrame();
  }

  get babylonScene(): Scene {
    return this.scene;
  }

  get character(): CharacterInstance | null {
    return this.instance;
  }

  // Placements réglés des objets (onglet Placement), pris au prochain chargement.
  setMounts(mounts: AppearanceFile["mounts"]) {
    this.mounts = mounts;
  }

  // Banc de comparaison de la direction artistique (onglets Apparence et Placement, remis à zéro ailleurs) : vue de la
  // caméra de jeu (même angle, champ et distance qu'en partie, sol couleur de l'arène, éclairage du jeu), contour des
  // personnages, matériaux forcés en mat. Appliqué au personnage et à la cible d'en face.
  // run: the character at rest runs in place, at the speed of the game; circle: it runs round a small circle.
  readonly bench = { gameView: false, outline: true, matte: false, night: false, run: false, circle: false };
  private circleAngle = 0;
  // Caméra de l'éditeur avant la Vue de jeu, rendue en la quittant (le zoom choisi n'est pas perdu).
  private labView = { fov: 0.8, beta: 1.25, radius: 5.5 };
  private sky: HemisphericLight;
  private sun: DirectionalLight;
  // Valeurs d'origine des matériaux passés en mat (partagés entre personnages d'un même fichier).
  private matteBackup = new Map<PBRMaterial, { metallic: number | null; roughness: number | null }>();

  // Contour et Mat ne touchent pas à la caméra ; seule l'entrée dans la Vue de jeu (ou sa sortie) la change.
  setBench(changes: Partial<Stage["bench"]>) {
    const wasGameView = this.bench.gameView;
    const wasNight = this.bench.night;
    const wasCircling = this.bench.circle;
    Object.assign(this.bench, changes);
    // Back to its place, facing the camera.
    if (wasCircling && !this.bench.circle) this.placeCaster(null);
    if (!wasCircling && this.bench.circle) this.circleAngle = 0;
    if (this.bench.gameView && !wasGameView) {
      const { fov, beta, radius } = this.camera;
      this.labView = { fov, beta, radius };
      this.camera.fov = GAME_CAMERA.fov;
      this.camera.beta = GAME_CAMERA.beta;
      this.camera.radius = GAME_CAMERA.radius;
      this.applyGameView();
    }
    if (!this.bench.gameView && wasGameView) {
      this.floorMaterial.diffuseColor = floorTint(LAB_FLOOR);
      this.applyBenchLighting();
      this.frameMoment();
      this.camera.fov = this.labView.fov;
      this.camera.beta = this.labView.beta;
      this.camera.radius = this.labView.radius;
    }
    if (this.bench.night !== wasNight) this.applyBenchLighting();
    this.refreshBench();
  }

  // Vue de jeu : regard au sol, sol de l'arène et éclairage du jeu ; réappliquée après chaque cadrage de l'éditeur
  // (frameMoment). L'angle et le zoom, posés à l'entrée, restent ceux que l'on choisit ensuite.
  private applyGameView() {
    if (!this.bench.gameView) return;
    this.camera.target.y = 0;
    this.floorMaterial.diffuseColor = floorTint(ARENA_GROUND);
    this.applyBenchLighting();
  }

  // Night: the light dimmed (not the color of the arenas' night, only enough to see what glows), and what shows the
  // night on the characters (see refreshBench).
  private applyBenchLighting() {
    applyLighting(this.sky, this.sun, this.bench.gameView ? GAME_LIGHTING : LAB_LIGHTING);
    if (!this.bench.night) return;
    this.sky.intensity *= NIGHT_DIM.sky;
    this.sun.intensity *= NIGHT_DIM.sun;
  }

  // Remet les matériaux d'origine (avant de créer un personnage : ses copies de couleur partent des vraies valeurs).
  private restoreMatte() {
    for (const [material, backup] of this.matteBackup) {
      material.metallic = backup.metallic;
      material.roughness = backup.roughness;
    }
    this.matteBackup.clear();
  }

  // Contour et mat sur le personnage et la cible, selon le banc.
  private refreshBench() {
    this.restoreMatte();
    for (const instance of [this.instance, this.target, this.striker]) {
      if (!instance) continue;
      instance.setNight(this.bench.night ? 1 : 0);
      if (this.bench.outline) outline(instance.meshes);
      else for (const mesh of instance.meshes) mesh.renderOutline = false;
      if (!this.bench.matte) continue;
      for (const mesh of instance.meshes) {
        const material = mesh.material;
        if (!(material instanceof PBRMaterial)) continue;
        if (!this.matteBackup.has(material)) this.matteBackup.set(material, { metallic: material.metallic, roughness: material.roughness });
        material.metallic = 0;
        material.roughness = 1;
      }
    }
  }

  // Distance de la caméra au personnage (réglette de zoom des onglets Apparence et Placement).
  get zoom(): number {
    return this.camera.radius;
  }

  set zoom(radius: number) {
    this.camera.radius = radius;
  }

  get playing(): boolean {
    return this.mode === "play";
  }

  previewEffect(def: ParticleEffectDef | null, anchor: EffectAnchor, compare: Recipe | null) {
    const key = def ? `${JSON.stringify(def)}|${anchor}|${compare ? 1 : 0}` : "";
    if (key === (this.fxPreview?.key ?? "")) return;
    const switched = !!def !== !!this.fxPreview;
    this.stopFx();
    this.fxPreview = def ? { def, anchor, compare, key } : null;
    this.resetRuns();
    this.updateTargetVisibility();
    // Changement d'onglet : pose normale animée, ou retour à la pose figée de l'animation.
    if (switched) {
      this.frameMoment();
      this.restart();
    }
  }

  // Onglet d'atelier ouvert (effets à particules ou marques au sol) : le personnage est au repos.
  private get workshop(): boolean {
    return !!this.fxPreview || !!this.markPreview || !!this.objectPreview || !!this.overlayPreview;
  }

  previewMark(def: GroundMarkDef | null) {
    const key = def ? JSON.stringify(def) : "";
    if (key === (this.markPreview?.key ?? "")) return;
    const switched = !!def !== !!this.markPreview;
    // Un réglage qui change (curseur glissé) remplace la marque aussitôt, sans fondu (pas d'empilement).
    this.markPreview?.mark?.remove();
    this.markPreview = def ? { def, key, mark: null, created: -Infinity, at: new Vector3() } : null;
    this.updateTargetVisibility();
    if (switched) {
      this.frameMoment();
      this.restart();
    }
  }

  previewObject(def: ObjectDef | null, anchor: EffectAnchor) {
    const key = def ? `${JSON.stringify(def)}|${anchor}` : "";
    if (key === (this.objectPreview?.key ?? "")) return;
    const switched = !!def !== !!this.objectPreview;
    this.objectPreview?.object?.remove();
    this.objectPreview = def ? { def, anchor, key, object: null, created: -Infinity, at: new Vector3() } : null;
    this.updateTargetVisibility();
    if (switched) {
      this.frameMoment();
      this.restart();
    }
  }

  previewOverlay(def: OverlayDef | null, anchor: EffectAnchor) {
    const key = def ? `${JSON.stringify(def)}|${anchor}` : "";
    if (key === (this.overlayPreview?.key ?? "")) return;
    const switched = !!def !== !!this.overlayPreview;
    this.overlayPreview?.overlay?.remove();
    this.overlayPreview = def ? { def, anchor, key, overlay: null, created: -Infinity, at: new Vector3() } : null;
    this.updateTargetVisibility();
    if (switched) {
      this.frameMoment();
      this.restart();
    }
  }

  // Affichage rejoué en boucle comme un objet, accroché au personnage.
  private tickOverlay(instance: CharacterInstance) {
    const preview = this.overlayPreview!;
    effectPosition(instance, { recipe: "", start: 0, end: 0, anchor: preview.anchor, offset: [0, 0, 0] }, 0, preview.at);
    const hold = preview.def.duration > 0 ? preview.def.duration : MARK_HOLD * 1.6;
    const age = this.clock - preview.created;
    if (preview.overlay && preview.def.duration <= 0 && age >= hold) {
      preview.overlay.stop();
      preview.overlay = null;
    }
    const tail = preview.def.layout === "rise" ? preview.def.life : 0;
    if (age < hold + preview.def.fadeOut + tail + 0.6) return;
    preview.overlay?.stop();
    preview.overlay = this.codeFx.overlays.createFromDef(preview.def, preview.at);
    preview.created = this.clock;
  }

  // Objet rejoué en boucle comme une marque, accroché au personnage.
  private tickObject(instance: CharacterInstance) {
    const preview = this.objectPreview!;
    effectPosition(instance, { recipe: "", start: 0, end: 0, anchor: preview.anchor, offset: [0, 0, 0] }, 0, preview.at);
    const hold = preview.def.duration > 0 ? preview.def.duration : MARK_HOLD;
    const age = this.clock - preview.created;
    if (preview.object && preview.def.duration <= 0 && age >= hold) {
      preview.object.stop();
      preview.object = null;
    }
    if (age < hold + preview.def.fadeOut + 0.6) return;
    preview.object?.stop();
    preview.object = this.codeFx.objects.createFromDef(preview.def, preview.at);
    preview.created = this.clock;
  }

  // Marque rejouée en boucle : apparition, tenue (sa durée, sinon 2,5 s), disparition, une pause, puis on recommence.
  private tickMark() {
    const preview = this.markPreview!;
    const hold = preview.def.duration > 0 ? preview.def.duration : MARK_HOLD;
    const age = this.clock - preview.created;
    if (preview.mark && preview.def.duration <= 0 && age >= hold) {
      preview.mark.stop();
      preview.mark = null;
    }
    if (age < hold + preview.def.fadeOut + 0.6) return;
    preview.mark?.stop();
    preview.mark = this.codeFx.marks.createFromDef(preview.def, preview.at);
    preview.created = this.clock;
  }

  // La cible est dans le camp du lanceur (vu par le lanceur) : sur soi ou pour un sort sur un allié.
  private targetAlly(): boolean {
    return targetsSelf(this.abilityId) || !isOffensiveTarget(this.abilityId);
  }

  // Personnage qui subit la compétence : le mannequin, ou le lanceur pour une compétence sur soi.
  private targetCharacter(): CharacterInstance | null {
    return this.onCaster() ? this.instance : this.target;
  }

  // The impact and the state hang on the caster: an ability cast on oneself, or a guard cone (the state is the
  // Guardian's, landed next to the ally it jumped to).
  private onCaster(): boolean {
    return targetsSelf(this.abilityId) || !!guardConeOf(getAbility(this.abilityId));
  }

  private updateTargetVisibility() {
    // The Guard shows the dummy as an ally in its zone.
    this.targetHolder.setEnabled(!this.workshop && (!targetsSelf(this.abilityId) || GUARD_SPELLS.has(this.abilityId)));
  }

  // Centre de la zone d'effet : la cible d'un sort offensif, sinon le lanceur.
  private zoneCenter(out: Vector3): Vector3 {
    return zoneCenterIsTarget(this.abilityId) ? out.set(0, 0, this.targetHolder.position.z) : out.set(0, 0, 0);
  }

  // Caméra tournée vers ce que règle le moment : le lanceur, la cible ou toute la zone.
  private frameMoment() {
    // Vue de jeu : seul le point visé change, le zoom et les angles choisis sont gardés (setTarget les recalcule pour
    // garder la position de la caméra).
    const kept = this.bench.gameView ? { alpha: this.camera.alpha, beta: this.camera.beta, radius: this.camera.radius } : null;
    const moment = this.workshop ? "caster" : this.moment;
    if (moment === "zone") {
      const radius = zoneRadius(getAbility(this.abilityId)) || 5;
      this.camera.setTarget(this.zoneCenter(new Vector3()).addInPlace(new Vector3(0, 1, 0)));
      this.camera.radius = Math.max(8, radius * 2.2);
    } else if (moment === "projectile") {
      // Tout le trajet, vu de côté.
      const distance = this.distance;
      this.camera.setTarget(new Vector3(0, 1.4, distance / 2));
      this.camera.radius = Math.max(6, distance * 1.3);
    } else if (moment === "caster" && leapOf(getAbility(this.abilityId))) {
      // A leaping caster: the whole jump in view, from the take-off to the ally.
      this.camera.setTarget(new Vector3(0, 1.4, this.distance / 2));
      this.camera.radius = Math.max(6, this.distance * 1.3);
    } else if (moment === "caster" || targetsSelf(this.abilityId)) {
      this.camera.setTarget(new Vector3(0, 1.1, 0));
      this.camera.radius = 5.5;
    } else if (knockbackOf(getAbility(this.abilityId))) {
      // A thrown target: its whole flight in view, from where it stands to where it lands, up to the top of the arc.
      const knockback = knockbackOf(getAbility(this.abilityId))!;
      this.camera.setTarget(new Vector3(0, 1.1 + knockback.height / 3, this.distance + knockback.distance / 2));
      this.camera.radius = Math.max(5.5, knockback.distance * 1.5, knockback.height * 3);
    } else if (pullOf(getAbility(this.abilityId))) {
      // A pulled target: the whole haul in view, from where the hook catches it to the caster.
      this.camera.setTarget(new Vector3(0, 1.2, this.distance / 2));
      this.camera.radius = Math.max(6, this.distance * 1.3);
    } else {
      this.camera.setTarget(new Vector3(0, 1.1, this.distance));
      this.camera.radius = 5.5;
    }
    if (kept) {
      this.camera.alpha = kept.alpha;
      this.camera.beta = kept.beta;
      this.camera.radius = kept.radius;
    }
    this.applyGameView();
  }

  private resetRuns() {
    if (!this.fxPreview) return;
    this.fxRuns = [{ system: null, at: new Vector3(), created: -Infinity, compare: false }];
    if (this.fxPreview.compare) this.fxRuns.push({ system: null, at: new Vector3(), created: -Infinity, compare: true });
  }

  private stopFx() {
    for (const run of this.fxRuns) {
      if (!run.system) continue;
      run.system.emitter = run.at.clone();
      run.system.stop();
    }
    this.fxRuns = [];
  }

  // Effet du réglage : rejoué après sa fin s'il est bref (gerbe, durée limitée), entretenu sinon.
  private tickFx(instance: CharacterInstance) {
    const preview = this.fxPreview!;
    const def = preview.def;
    // Une main qui se referme est rejouée pour revoir la fermeture.
    const period =
      def.emission === "burst"
        ? def.life[1] + 1
        : def.duration > 0
          ? def.duration + def.life[1] + 1
          : def.shape === "fingers"
            ? def.closeTime + def.life[1] + 1.5
            : Infinity;
    for (const run of this.fxRuns) {
      // En comparaison, les deux versions de part et d'autre du personnage, un peu devant lui.
      const side = preview.compare ? (run.compare ? 0.8 : -0.8) : 0;
      const offset: [number, number, number] = [side, 0, preview.compare ? 0.4 : 0];
      effectPosition(instance, { recipe: "", start: 0, end: 0, anchor: preview.anchor, offset }, 0, run.at);
      if (this.clock - run.created < period) continue;
      if (run.system) {
        run.system.emitter = run.at.clone();
        run.system.stop();
      }
      run.system = run.compare ? preview.compare!(this.fx, run.at) : createFromDef(this.fx, run.at, def, "preview");
      run.created = this.clock;
    }
  }

  // Étiquettes « Réglages » et « Code » au-dessus des deux versions comparées.
  private fxLabels(): FrameInfo["labels"] {
    if (!this.fxPreview?.compare) return [];
    const width = this.engine.getRenderWidth();
    const height = this.engine.getRenderHeight();
    const canvas = this.engine.getRenderingCanvas();
    const ratio = (canvas?.clientWidth ?? width) / Math.max(1, width);
    const viewport = this.camera.viewport.toGlobal(width, height);
    return this.fxRuns.map((run) => {
      const above = run.at.add(new Vector3(0, 0.7, 0));
      const projected = Vector3.Project(above, Matrix.Identity(), this.scene.getTransformMatrix(), viewport);
      return { x: projected.x * ratio, y: projected.y * ratio, text: run.compare ? "Code" : "Réglages" };
    });
  }

  private restart() {
    // The Priest's spells shown by HolyFx stop with the rest: no cast left on, no strike still to come.
    this.holyCast = null;
    this.holyEvents = [];
    this.guardUntil = null;
    this.guardBlocks = [];
    this.holyThrownAt = null;
    const instance = this.instance;
    if (!instance) return;
    this.effects.stopAll();
    this.targetFx.stopAll();
    this.zoneFx.stopAll();
    this.sequence = null;
    this.placeTarget(null);
    this.placeCaster(null);
    this.codeFx.clearTransient();
    cancelCues();
    this.projectileFx.stopAll();
    this.drawPath(false);
    this.zoneDisc.isVisible = false;
    for (const group of instance.animations.values()) group.stop();
    this.frozen = null;
    this.frozenPlaying = false;
    instance.setStowed(false);
    instance.setPlaying(false, true);
    // Nouvel animateur : il remet les fondus que la pose figée retire.
    this.animator = new CharacterAnimator(instance.animations, instance.set, this.tuning);
    if (this.resting && this.playPose) this.showPlayPose(instance);
    this.unfreezeTarget();
    this.cycle = { phase: "idle", time: IDLE_PAUSE - 0.3 };
    if (this.mode === "scrub" && !this.workshop) this.showFrame();
  }

  private unfreezeTarget() {
    const target = this.target;
    if (!target || (!this.targetFrozen && this.targetAnimator)) return;
    for (const group of target.animations.values()) group.stop();
    this.targetFrozen = null;
    this.targetAnimator = new CharacterAnimator(target.animations, target.set, {});
  }

  private showFrame() {
    const instance = this.instance;
    if (!instance || this.workshop) return;
    if (this.entry) {
      // Sur le trajet, le lanceur est montré au départ du sort (d'où part le projectile, comme en jeu).
      const casterTime = this.moment === "projectile" ? castTimeOf(this.abilityId) : this.scrubTimes.caster;
      // L'animation du geste à cet instant ; hors des animations, la pose normale.
      const at = clipAt(this.entry, casterTime);
      const group = at ? instance.animations.get(at.clip.animation) : instance.animations.get(instance.set.idle);
      if (group) {
        if (this.frozen !== group) {
          for (const other of instance.animations.values()) other.stop();
          group.enableBlending = false;
          group.start(false, 1, group.from, group.to);
          group.pause();
          this.frozen = group;
        }
        group.goToFrame(group.from + (at ? at.clipTime : 0) * framesPerSecond(group));
      }
      instance.setStowed(!!at);
      this.frozenPlaying = !!at && INSTRUMENT_ANIMATIONS.has(at.clip.animation);
      // Pose figée : le luth est aussitôt à sa place (pas de retour en douceur).
      instance.setPlaying(this.frozenPlaying, true);
    } else {
      this.frozenPlaying = false;
      instance.setStowed(false);
      instance.setPlaying(false, true);
    }
    this.showTargetFrame();
    const time = this.scrubTimes[this.moment];
    const reaction = this.entry?.impact?.reaction;
    this.onFrame?.({
      playhead: time,
      cast: null,
      reactionHead: this.moment === "impact" && reaction ? reactionClipTime(reaction, time) : null,
    });
  }

  // Pose de la cible figée dans sa réaction, à l'instant montré de l'impact.
  private showTargetFrame() {
    this.placeTarget(this.moment === "impact" ? this.scrubTimes.impact : null);
    // The caster of a leap: along its jump on the caster and impact moments, landed while the state lasts.
    this.placeCaster(this.moment === "caster" ? this.scrubTimes.caster : this.moment === "impact" ? this.scrubTimes.impact : this.moment === "status" ? Infinity : null);
    const target = this.target;
    const reaction = this.entry?.impact?.reaction;
    const group = reaction && target?.animations.get(reaction.animation);
    if (!target || this.moment !== "impact" || !group || targetsSelf(this.abilityId)) {
      this.unfreezeTarget();
      return;
    }
    if (this.targetFrozen !== group) {
      for (const other of target.animations.values()) other.stop();
      group.enableBlending = false;
      group.start(false, 1, group.from, group.to);
      group.pause();
      this.targetFrozen = group;
    }
    group.goToFrame(group.from + reactionClipTime(reaction, this.scrubTimes.impact) * framesPerSecond(group));
  }

  private idleInput(): AnimationInput {
    return { alive: true, castAbility: "", castElapsed: 0, castDuration: 0, stunned: false, rooted: false, charging: false, rampart: false, forward: 0, right: 0 };
  }

  private tick(dt: number) {
    this.fx.update();
    this.codeFx.update(dt);
    // (In a match the game drives them.)
    this.codeFx.marksman.updateShots(dt * this.codeFx.bolts.timeScale);
    this.tickHoly(dt);
    this.codeFx.updateScenery(dt);
    this.tickCodeStatus(dt, this.mode === "play" && !this.workshop && this.sequence ? this.sequence.time : null);
    this.clock += dt;
    const instance = this.instance;
    const animator = this.animator;
    const entry = this.entry;
    if (!this.targetFrozen) this.targetAnimator?.update(this.idleInput());
    // « Retouche » tab: the clip is played by hand, nothing else moves the character.
    if (this.instance?.guns) this.instance.guns.oneHanded = !!this.retouch;
    if (this.retouch) {
      this.retouch.update(dt);
      this.onFrame?.({ playhead: null, cast: null });
      return;
    }
    if (this.workshop) {
      if (!instance || !animator) return;
      animator.update(this.idleInput());
      instance.setStowed(false);
      instance.setPlaying(false);
      if (this.fxPreview) this.tickFx(instance);
      if (this.markPreview) this.tickMark();
      if (this.objectPreview) this.tickObject(instance);
      if (this.overlayPreview) this.tickOverlay(instance);
      this.onFrame?.({ playhead: null, cast: null, labels: this.fxLabels() });
      return;
    }
    if (this.resting) {
      if (!instance || !animator) return;
      if (this.playPose && this.frozen) {
        // Les os ne sont à jour qu'au rendu : le luth est replacé à chaque image.
        instance.setPlaying(true, true);
        this.onFrame?.({ playhead: null, cast: null });
        return;
      }
      // At rest the staff is in the hand (and the model learns which end is its top, see watchTop).
      instance.setStowed(false);
      // Round a small circle (comparison bench): the character goes round its place, facing the way it runs.
      if (this.bench.circle) {
        this.circleAngle += (BOLT_PREVIEW_RUN / CIRCLE_RADIUS) * dt;
        const a = this.circleAngle;
        this.holder.position.set(CIRCLE_RADIUS * Math.cos(a), 0, CIRCLE_RADIUS * Math.sin(a));
        this.holder.rotation.y = Math.atan2(-Math.sin(a), Math.cos(a));
      }
      // Preview of a caster's bolt on the run, or the run of the comparison bench: the run plays in place.
      animator.update(this.boltRunning || this.bench.run || this.bench.circle ? { ...this.idleInput(), forward: BOLT_PREVIEW_RUN } : this.idleInput());
      this.onFrame?.({ playhead: null, cast: null });
      return;
    }
    // Pose figée : les effets actifs à cet instant sont montrés à leur place.
    if (this.mode === "scrub" && instance && entry) {
      // Pose figée : le luth est aussitôt à sa place (pas de retour en douceur).
      instance.setPlaying(this.frozenPlaying, true);
      const time = this.scrubTimes[this.moment];
      if (this.moment === "caster" && this.frozen) this.effects.update(instance, { abilityId: this.abilityId, entry, time }, true, true, this.camp);
      else this.effects.stopAll();
      this.showMoments(this.moment === "caster" || this.moment === "projectile" ? null : time, this.moment);
      // Trajet : le projectile à l'instant montré, et sa ligne.
      if (this.moment === "projectile") {
        this.showFlight(time, this.projectileStart(new Vector3()), PATH_SEED);
        this.drawPath(true);
      } else {
        this.projectileFx.stopAll();
        this.drawPath(false);
      }
      return;
    }
    if (this.mode !== "play" || !instance || !animator || !entry) return;
    const castTime = castTimeOf(this.abilityId);
    const cycle = this.cycle;
    cycle.time += dt;
    const release = () => {
      animator.ability(this.abilityId);
      cycle.phase = "after";
      this.sequence = { time: 0, reacted: false, from: entry.projectile?.enabled ? this.projectileStart(new Vector3()) : null, seed: Math.random() * 1000 };
      // Ce que le jeu joue lui-même : projectile, et impact et zone du code s'ils ne sont pas réglés.
      const target = targetsSelf(this.abilityId) ? this.holder : this.targetHolder;
      const tuned = {
        projectile: !!entry.projectile?.enabled,
        impact: entry.impact !== undefined,
        zone: entry.zone !== undefined,
        zoneParticles: !!entry.zone?.length,
      };
      this.codeFx.play(this.abilityId, this.holder, target, tuned, undefined, this.instance);
      // The moon on its caster's back sends the heals too.
      this.instance?.moon?.release(this.abilityId);
      this.instance?.starHorn?.release(this.abilityId);
      if (HOLY_SPELLS.has(this.abilityId) || this.instance?.moon || this.instance?.starHorn) this.releaseHoly();
      if (FIREBALL_SPELLS.has(this.abilityId)) {
        const actors = this.holy();
        this.codeFx.fireball.onAbility(this.abilityId, actors.caster, actors.target);
      }
      if (ARCANE_SPELLS.has(this.abilityId)) {
        this.holyThrownAt = this.holyClock;
        this.codeFx.arcane.onAbility(this.abilityId, this.arcane.caster, this.arcane.target);
      }
      if (MELEE_SPELLS.has(this.abilityId)) this.releaseMelee();
      if (GUARD_SPELLS.has(this.abilityId)) this.releaseGuard();
      // Résurrection de zone : le mannequin fait l'allié relevé (en jeu, à la réception de son événement de combat).
      this.codeFx.revived(this.abilityId, target, tuned.impact);
      if (getAbility(this.abilityId)?.effects.some((effect) => effect.type === "damage")) this.codeFx.magicHit(this.abilityId, target, tuned.impact);
      // Sons du code (comme GameAudio) pour les moments dont les sons ne sont pas réglés.
      const code = ABILITY_SOUNDS[this.abilityId];
      const hasSound = (effects: AnimationEffect[] | undefined) => !!effects?.some((effect) => effect.type === "sound");
      if (code?.cast && !hasSound(entry.effects)) for (const cue of code.cast) playCue(cue, 0);
      if (code?.impact && entry.impact === undefined) {
        for (const cue of code.impact) playCue(cue, isProjectile(this.abilityId) ? projectileDelay(this.abilityId, this.targetHolder.position.z) : 0);
      }
    };
    if (cycle.phase === "idle" && cycle.time >= IDLE_PAUSE) {
      cycle.time = 0;
      if (castTime > 0) cycle.phase = "cast";
      else release();
    } else if (cycle.phase === "cast" && cycle.time >= castTime) {
      cycle.time = 0;
      release();
    } else if (cycle.phase === "after" && cycle.time > 0.2 && ((!animator.performingAbility && !animator.playingAbility() && this.sequenceDone()) || cycle.time > 15)) {
      cycle.phase = "idle";
      cycle.time = 0;
      this.sequence = null;
      this.placeTarget(null);
      this.placeCaster(null);
      this.targetFx.stopAll();
      this.zoneFx.stopAll();
    }
    const casting = cycle.phase === "cast";
    if (casting && !this.holyCast) this.holySeq++;
    this.holyCast = casting ? { elapsed: cycle.time, duration: castTime } : null;
    for (const light of [instance.moon, instance.starHorn]) light?.update(casting ? this.abilityId : "", castTime > 0 ? cycle.time / castTime : 0, "");
    this.moveGuardian(dt);
    animator.update({ ...this.idleInput(), forward: this.guardMoving ? 1 : 0, castAbility: casting ? this.abilityId : "", castElapsed: casting ? cycle.time : 0, castDuration: castTime });
    instance.setStowed(casting || animator.performingAbility);
    instance.setPlaying(animator.performingAbility && INSTRUMENT_ANIMATIONS.has(animator.currentAnimation));
    this.effects.update(instance, animator.playingAbility(), true, false, this.camp);
    const impactTime = this.tickSequence(dt);
    if (this.moment === "caster") {
      // Temps du geste (secondes depuis son début) : l'horloge de l'animateur.
      const gesture = animator.playingAbility();
      this.onFrame?.({
        playhead: gesture && gesture.abilityId === this.abilityId ? gesture.time : casting ? cycle.time : null,
        cast: casting ? Math.min(1, cycle.time / castTime) : null,
      });
    } else {
      const reaction = entry.impact?.reaction;
      const reactionTime = reaction && impactTime !== null ? reactionClipTime(reaction, impactTime) : null;
      this.onFrame?.({
        playhead: impactTime,
        cast: casting ? Math.min(1, cycle.time / castTime) : null,
        reactionHead: this.moment === "impact" && reaction && impactTime !== null && reactionTime! < reaction.end ? reactionTime : null,
      });
    }
  }

  // Après le départ du sort : vol du projectile, puis impact (réaction et effets), état et zone. Rend le temps
  // depuis l'impact (null avant).
  private tickSequence(dt: number): number | null {
    const sequence = this.sequence;
    if (!sequence) return null;
    sequence.time += dt;
    const travel = isProjectile(this.abilityId) ? projectileDelay(this.abilityId, this.targetHolder.position.z) : 0;
    const time = sequence.time - travel;
    // Since the projectile left: a thrown weapon waits for the end of the gesture.
    const flown = sequence.time - launchDelay(this.abilityId);
    if (sequence.from && time < 0 && flown >= 0) this.showFlight(flown, sequence.from, sequence.seed);
    else this.projectileFx.stopAll();
    if (time >= 0) {
      const reaction = this.entry?.impact?.reaction;
      if (!sequence.reacted && reaction && !targetsSelf(this.abilityId)) this.targetAnimator?.reactTuned(reaction);
      sequence.reacted = true;
    }
    this.placeTarget(time);
    this.placeCaster(sequence.time);
    // L'état est posé par le serveur dès le départ du sort, sans attendre le projectile.
    this.showMoments(time, null, flown);
    return time >= 0 ? time : null;
  }

  private sequenceDone(): boolean {
    const sequence = this.sequence;
    if (!sequence) return true;
    const travel = isProjectile(this.abilityId) ? projectileDelay(this.abilityId, this.targetHolder.position.z) : 0;
    return sequence.time - travel > this.sequenceLength();
  }

  // Durée de ce qui suit l'impact dans la lecture comme en jeu.
  private sequenceLength(): number {
    const entry = this.entry;
    const radius = zoneRadius(getAbility(this.abilityId));
    const knockback = knockbackOf(getAbility(this.abilityId));
    const pull = pullOf(getAbility(this.abilityId));
    return Math.max(
      momentLength(this.impactEffects(), entry?.impact?.reaction),
      momentLength(this.zoneEffects()),
      // A thrown target has to land, and stays down a moment, before the next loop.
      knockback ? knockback.airTime + KNOCKBACK_REST : 0,
      leapOf(getAbility(this.abilityId))?.airTime ?? 0,
      pull ? pull.duration + KNOCKBACK_REST : 0,
      // L'état part du départ du sort, avant l'impact.
      statusKindsOf(this.abilityId).length ? this.statusShown - (isProjectile(this.abilityId) ? flightTime(this.abilityId, this.targetHolder.position.z) : 0) : 0,
      radius ? AREA_DURATION : 0,
    );
  }

  // Départ du projectile réglé : le point du lanceur choisi.
  private projectileStart(out: Vector3): Vector3 {
    const p = this.entry?.projectile;
    if (!p || !this.instance) return out.set(0, 1.1, 0);
    return effectPosition(this.instance, { recipe: "", start: 0, end: 0, anchor: p.from, offset: p.fromOffset }, 0, out);
  }

  // Arrivée : le point choisi de la cible.
  private projectileEnd(out: Vector3): Vector3 {
    const p = this.entry?.projectile;
    const target = this.targetCharacter();
    if (!p || !target) return out.set(0, 1.1, this.targetHolder.position.z);
    return effectPosition(target, { recipe: "", start: 0, end: 0, anchor: p.to, offset: [0, 0, 0] }, 0, out);
  }

  // Le projectile réglé à un instant de son vol (secondes depuis le départ).
  private showFlight(time: number, from: Vector3, seed: number) {
    const p = this.entry?.projectile;
    if (!p?.enabled) {
      this.projectileFx.stopAll();
      return;
    }
    const to = this.projectileEnd(new Vector3());
    const t = Math.min(1, time / flightTime(this.abilityId, this.targetHolder.position.z));
    projectilePosition(p, from, to, t, seed, this.flightAt);
    projectileDirection(p, from, to, t, seed, this.flightAim);
    this.projectileFx.updateTracks(null, [
      {
        id: "projectile",
        effects: p.effects,
        time,
        point: { center: this.flightAt, yaw: 0, aim: p.align ? this.flightAim : null },
        ally: true,
        camp: this.camp,
        silent: this.mode === "scrub",
      },
    ]);
  }

  // Trajet dessiné en pose figée, sur l'onglet du trajet.
  private drawPath(show: boolean) {
    const p = this.entry?.projectile;
    const from = this.projectileStart(new Vector3());
    const to = this.projectileEnd(new Vector3());
    // Redessiné seulement quand le trajet change.
    const key = show && p?.enabled ? `${JSON.stringify(p)}|${from.toString()}|${to.toString()}` : "";
    if (key === this.pathKey) return;
    this.pathKey = key;
    this.pathLine?.dispose();
    this.pathLine = null;
    if (!key || !p) return;
    const points: Vector3[] = [];
    for (let i = 0; i <= 60; i++) points.push(projectilePosition(p, from, to, i / 60, PATH_SEED, new Vector3()));
    this.pathLine = CreateLines("projectilePath", { points }, this.scene);
    this.pathLine.color = new Color3(1, 0.85, 0.4);
    this.pathLine.alpha = 0.6;
    this.pathLine.isPickable = false;
  }

  // Effets de chaque moment : ceux du réglage, sinon ceux du code convertis en effets.
  private impactEffects(): AnimationEffect[] {
    return this.entry?.impact?.effects ?? codeImpact(this.abilityId).effects;
  }

  private statusEffects(): AnimationEffect[] {
    return this.entry?.status ?? codeStatus(this.abilityId).effects;
  }

  private zoneEffects(): AnimationEffect[] {
    return this.entry?.zone ?? codeZone(this.abilityId);
  }

  // Visuels d'état du code (particules non réglées, étoiles, cristaux, bulle…) sur la cible, tant que l'état dure
  // dans la lecture (statusTime : depuis son début, null hors état).
  private tickCodeStatus(dt: number, statusTime: number | null) {
    const kinds = statusKindsOf(this.abilityId);
    const self = this.onCaster();
    const target = self ? this.instance : this.target;
    const root = self ? this.holder : this.targetHolder;
    if (statusTime === null || statusTime < 0 || statusTime >= this.statusShown || !kinds.length || !target) {
      this.codeFx.statuses.update(dt, [], 0);
      return;
    }
    // Toujours le même objet : StatusFx suit chaque joueur par identité (sinon tout repartirait à chaque image).
    const left = this.statusShown - statusTime;
    const dummy = this.codeDummy;
    dummy.root = root;
    dummy.character = target;
    // Un buff sur soi (Rempart) est dans le camp du lanceur.
    dummy.state.team = self ? 0 : 1;
    dummy.state.effects = kinds.map((kind) => ({ kind, remaining: left, source: "" }));
    dummy.hasEffect = (kind: string) => kinds.includes(kind);
    this.codeFx.statuses.update(dt, [dummy as unknown as PlayerVisual], 0);
  }

  // Effets de la cible et de la zone à un instant après l'impact (time, négatif pendant le vol du projectile) et
  // depuis le début de l'état (statusTime), ou d'un seul moment en pose figée (only).
  private showMoments(time: number | null, only: Moment | null, statusTime = time) {
    const entry = this.entry;
    const target = this.targetCharacter();
    const tracks: EffectTrack[] = [];
    const zoneTracks: EffectTrack[] = [];
    const radius = zoneRadius(getAbility(this.abilityId));
    let disc = 0;
    if (time !== null && entry) {
      // En lecture, les moments pas encore réglés sont joués par le code lui-même (codeFx) ; en pose figée, ils sont
      // montrés convertis en effets.
      const impact = only ? this.impactEffects() : (entry.impact?.effects ?? []);
      const status = only ? this.statusEffects() : (entry.status ?? []);
      const zoneEffects = only ? this.zoneEffects() : (entry.zone ?? []);
      if ((!only || only === "impact") && time >= 0 && time <= momentLength(impact, entry.impact?.reaction)) {
        tracks.push({ id: "impact", effects: impact, time, ally: this.targetAlly(), silent: !!only, camp: this.camp });
      }
      // Several strikes (Smite): in play, the impact is repeated for each of the following ones, as in the game.
      const strikes = only ? undefined : strikesOf(getAbility(this.abilityId));
      for (let i = 1; i < (strikes?.count ?? 0); i++) {
        const strikeTime = time - i * strikes!.interval;
        if (strikeTime >= 0 && strikeTime <= momentLength(impact)) {
          tracks.push({ id: `impact#${i}`, effects: impact, time: strikeTime, ally: this.targetAlly(), camp: this.camp });
        }
      }
      if ((!only || only === "status") && status.length && statusTime !== null && (only || statusTime < this.statusShown)) {
        tracks.push({ id: "status", effects: status, time: statusTime, ally: this.targetAlly(), silent: !!only, camp: this.camp });
      }
      if ((!only || only === "zone") && radius && time >= 0) {
        const zone = { center: this.zoneCenter(new Vector3()), yaw: 0, radius };
        if (zoneEffects.length && (only || time <= momentLength(zoneEffects))) zoneTracks.push({ id: "zone", effects: zoneEffects, time, zone, ally: true, silent: !!only, camp: this.camp });
        // Le disque de portée en pose figée (en lecture, c'est celui du jeu), plus discret avec des particules.
        if (only) {
          disc = zoneEffects.length ? AREA_ALPHA_WITH_PARTICLES : AREA_ALPHA;
          this.zoneDisc.scaling.setAll(radius);
          this.zoneDisc.position.copyFrom(zone.center).y += 0.03;
        }
      }
    }
    this.targetFx.updateTracks(target, tracks);
    this.zoneFx.updateTracks(null, zoneTracks);
    this.zoneDisc.isVisible = disc > 0;
    this.zoneMaterial.alpha = disc;
    const color = ABILITY_FX[this.abilityId]?.color;
    if (color) this.zoneMaterial.emissiveColor.copyFrom(color);
  }

  disposed = false;
  dispose() {
    this.disposed = true;
    this.closeRetouch();
    this.build++;
    this.targetBuild++;
    this.strikerBuild++;
    window.removeEventListener("resize", this.resize);
    this.instance?.dispose();
    this.target?.dispose();
    this.striker?.dispose();
    this.codeFx.dispose();
    this.fx.dispose();
    this.engine.dispose();
  }
}

// Longueur de la timeline du lanceur (secondes réelles) : les animations et l'incantation, puis CASTER_AFTER
// secondes ; au moins jusqu'au dernier effet.
function casterAxisOf(entry: AbilityAnimation, castTime: number): number {
  return Math.max(Math.max(sequenceLength(entry), castTime) + CASTER_AFTER, casterLength(entry));
}

// Réglage d'une posture tenue : pas d'animation (le jeu garde la posture), seulement des moments de la cible.
const STANCE_ENTRY: AbilityAnimation = { clips: [] };

// Sort qui vise un ennemi (le mannequin est alors dans l'autre camp).
function isOffensiveTarget(abilityId: string): boolean {
  const target = getAbility(abilityId)?.target;
  return target === "enemy" || target === "enemiesAround";
}

// Tirage du zigzag dessiné en pose figée (en lecture, chaque vol a le sien, comme en jeu).
const PATH_SEED = 7;

// Son du code (un « cue » de GameAudio), joué après delay secondes ; annulé si la lecture repart (cancelCues).
const cueTimers = new Set<ReturnType<typeof setTimeout>>();
function playCue(cue: Cue, delay: number) {
  const timer = setTimeout(
    () => {
      cueTimers.delete(timer);
      if (cue.track !== undefined) void audio.playTrack(cue.track, { volume: cue.volume ?? 1, rate: cue.rate ?? 1 });
      else audio.play(cue.sound, { volume: cue.volume ?? 1, rate: cue.rate ?? 1 });
    },
    (delay + (cue.delay ?? 0)) * 1000,
  );
  cueTimers.add(timer);
}

function cancelCues() {
  for (const timer of cueTimers) clearTimeout(timer);
  cueTimers.clear();
}

// Tenue d'une marque sans durée dans l'aperçu de l'atelier (secondes).
const MARK_HOLD = 2.5;

// Identifiant du mannequin pour les visuels d'état du code.
const CODE_DUMMY = "lab-target";
// Light Step in preview: the caster is moved this many seconds after the release, and back after BLINK_PREVIEW_STAY.
const BLINK_PREVIEW_DELAY = 0.05;
// Guard preview: where the ally dummy stands at most (m, inside the 8 m zone); the enemy Blade striking it, on its side
// and a little behind (m), a blow every LAB_STRIKE_EVERY seconds, landing LAB_STRIKE_CONTACT seconds into it.
const LAB_GUARD_ALLY = 7.5;
// The Guardian moved in the Guard's preview: how far from its place (m), how fast (m/s), and the keys (forward, right),
// by their position on the keyboard (WASD is ZQSD on a French one).
const LAB_GUARD_ROAM = 10;
const LAB_GUARD_SPEED = 4.5;
const GUARD_MOVE_KEYS: Record<string, [number, number]> = {
  ArrowUp: [1, 0],
  ArrowDown: [-1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  KeyW: [1, 0],
  KeyS: [-1, 0],
  KeyA: [0, -1],
  KeyD: [0, 1],
};
const LAB_STRIKER_SIDE = 1.2;
const LAB_STRIKER_BACK = 0.2;
const LAB_STRIKE_EVERY = 1.4;
const LAB_STRIKE_CONTACT = 0.35;
const BLINK_PREVIEW_STAY = 3.5;

// Instant de l'animation de réaction (secondes dans l'animation) à un instant après l'impact.
function reactionClipTime(reaction: TargetReaction, time: number): number {
  return Math.min(reaction.end, reaction.start + Math.max(0, time) * reaction.rate);
}

// Abilities of a class, in the order of its bar, then the ones to unlock (its catalogue), then the ones that are in
// neither but have an animation (the impact of the Charge).
function abilityIds(classId: ClassId, set: CharacterAnimationSet | null): string[] {
  const ids = classCatalogue(CLASSES[classId]);
  if (set) {
    for (const id of [...Object.keys(set.castGestures ?? {}), ...Object.keys(set.abilities)]) {
      if (id !== "default" && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

function abilityName(id: string): string {
  if (id === "chargeImpact") return "Charge (impact à l'arrivée)";
  return getAbility(id)?.name ?? id;
}

// What the ability does, shown when hovering its line in the list: its description, then range and cooldown.
function abilityTooltip(id: string): string | undefined {
  const ability = getAbility(id);
  if (!ability) return undefined;
  const details: string[] = [];
  if (ability.draft) details.push("en préparation, pas encore jouable");
  if (ability.target === "self" || ability.target === "enemiesAround") details.push(ability.radius ? `autour de soi, ${ability.radius} m` : "sur soi");
  else if (ability.minRange) details.push(`portée ${ability.minRange} à ${ability.range} m`);
  else details.push(ability.melee || ability.meleeStrike ? "au contact" : `portée ${ability.range} m`);
  if (ability.cooldown > 0) details.push(`recharge ${ability.cooldown} s`);
  return `${ability.description}\n${details.join(" · ")}`;
}

// Compétences jouées par une posture tenue pendant tout l'effet (course de la Charge, garde du Rempart).
function isStance(set: CharacterAnimationSet | null, id: string): boolean {
  return set?.abilities[id] === "";
}

// Compétences (et moment) qui utilisent un effet à particules, d'après les réglages.
function effectUses(tuning: AnimationTuning, recipe: string, type?: "ground" | "object" | "overlay"): string[] {
  const uses: string[] = [];
  for (const entries of Object.values(tuning)) {
    for (const [abilityId, entry] of Object.entries(entries)) {
      for (const [moment, effects] of momentEffects(entry)) {
        if (effects.some((effect) => effect.recipe === recipe && effect.type === type)) uses.push(`${abilityName(abilityId)} (${momentLabel(moment, abilityId)})`);
      }
    }
  }
  return uses;
}

// Effets de chaque moment d'un réglage.
function momentEffects(entry: AbilityAnimation): [Moment, AnimationEffect[]][] {
  return [
    ["caster", entry.effects ?? []],
    ["projectile", entry.projectile?.effects ?? []],
    ["impact", entry.impact?.effects ?? []],
    ["status", entry.status ?? []],
    ["zone", entry.zone ?? []],
  ];
}

// Nom d'un moment dans ses onglets.
function momentLabel(moment: Moment, abilityId: string): string {
  if (moment === "caster") return "Lanceur";
  if (moment === "projectile") return `Trajet (${seconds(flightTime(abilityId, LAB_GAP))})`;
  if (moment === "impact") return targetsSelf(abilityId) ? "Impact (sur soi)" : "Impact sur la cible";
  if (moment === "zone") return `Zone (${zoneRadius(getAbility(abilityId))} m)`;
  const kinds = statusKindsOf(abilityId).map((kind) => EFFECTS[kind as EffectKind]?.label ?? kind);
  const duration = statusDurationOf(abilityId);
  return `Pendant l'état : ${kinds.join(", ")}${Number.isFinite(duration) ? `, ${seconds(duration)}` : ", permanent"}`;
}

// Visuels du code d'un moment : effets à particules (convertibles) et le reste (objets, affichage 2D…).
function codeOf(moment: Moment, abilityId: string): { effects: AnimationEffect[]; extras: string[] } {
  if (moment === "projectile") return { effects: codeProjectile(abilityId).effects, extras: [] };
  if (moment === "impact") return codeImpact(abilityId);
  if (moment === "status") return codeStatus(abilityId);
  return { effects: codeZone(abilityId), extras: [] };
}

function listOf(effects: AnimationEffect[]): string {
  return [...new Set(effects.map((effect) => `« ${effectLabel(effect)} »`))].join(", ");
}

// Ce que fait le jeu pour un moment pas encore réglé.
function momentCodeNote(moment: Moment, abilityId: string): string {
  if (moment === "projectile") {
    if (!codeProjectile(abilityId).enabled) return "Pas encore réglé : en jeu, pas de projectile, l'effet est immédiat. « Régler ce moment » permet d'en ajouter un.";
    return `Pas encore réglé : en jeu, le code envoie un projectile en ligne droite en 0,3 s, avec les effets ${listOf(codeProjectile(abilityId).effects)} (montrés sur le mannequin). « Régler ce moment » part de ce projectile.`;
  }
  const { effects, extras } = codeOf(moment, abilityId);
  if (!effects.length && !extras.length) return "Pas encore réglé : en jeu, rien de particulier pour ce moment.";
  const parts = [effects.length && `les effets ${listOf(effects)}`, ...extras].filter(Boolean).join(" ; ");
  const reaction = moment === "impact" ? " La cible a sa réaction habituelle aux coups." : "";
  return `Pas encore réglé : en jeu, le code joue ${parts} (montrés sur le mannequin).${reaction} « Régler ce moment » part de ces effets.`;
}

// Ce que le code joue encore (ou ne joue plus) quand le moment est réglé : ce qui n'est pas fait de particules.
function momentExtrasNote(moment: Moment, abilityId: string): string | null {
  const { extras } = codeOf(moment, abilityId);
  if (!extras.length) return null;
  if (moment === "status") return `S'ajoutent en jeu (pas encore réglables) : ${extras.join(" ; ")}.`;
  return `Remplacés par ce réglage et pas encore réglables : ${extras.join(" ; ")}.`;
}

// Rappel du sens du temps 0 de chaque moment.
function momentHint(moment: Moment, abilityId: string): string {
  if (moment === "projectile") return "0 s : départ du sort · durée fixe de 0,3 s · les effets se placent autour du projectile";
  if (moment === "impact")
    return `0 s : ${isProjectile(abilityId) ? "arrivée du projectile" : "départ du sort"} · joué sur chaque cible touchée`;
  if (moment === "status") return "0 s : début de l'état (au départ du sort) · remplace les visuels d'état du code";
  return `Centre : ${zoneCenterIsTarget(abilityId) ? "la cible" : "le lanceur"} · joué une fois par lancement`;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function roundEffect(effect: AnimationEffect): AnimationEffect {
  return {
    ...(effect.type && { type: effect.type }),
    recipe: effect.recipe,
    start: round(effect.start),
    end: round(effect.end),
    anchor: effect.anchor,
    offset: effect.offset.map(round) as [number, number, number],
    ...(effect.keys && {
      keys: effect.keys.map((key) => ({
        time: round(key.time),
        anchor: key.anchor,
        offset: key.offset.map(round) as [number, number, number],
      })),
    }),
    ...(effect.untilEnd && { untilEnd: true }),
    ...(effect.movingOnly && { movingOnly: true }),
    ...(effect.fitZone && { fitZone: true }),
    ...(effect.tint && { tint: effect.tint }),
    ...(effect.teamColor && { teamColor: true }),
    ...(effect.camp !== undefined && { camp: effect.camp }),
    ...(effect.volume !== undefined && { volume: round(effect.volume) }),
    ...(effect.rate !== undefined && { rate: round(effect.rate) }),
    ...(effect.loop && { loop: true }),
    ...(effect.full && { full: true }),
    ...(effect.skip && { skip: round(effect.skip) }),
    ...(effect.scale !== undefined && effect.scale !== 1 && { scale: round(effect.scale) }),
  };
}

function roundEntry(entry: AbilityAnimation): AbilityAnimation {
  const rounded: AbilityAnimation = {
    clips: entry.clips.map((clip) => ({ animation: clip.animation, start: round(clip.start), end: round(clip.end), rate: round(clip.rate) })),
  };
  if (entry.effects) rounded.effects = entry.effects.map(roundEffect);
  if (entry.projectile) {
    const p = entry.projectile;
    rounded.projectile = {
      enabled: p.enabled,
      path: p.path,
      height: round(p.height),
      turns: p.turns,
      speed: p.speed,
      from: p.from,
      fromOffset: p.fromOffset.map(round) as [number, number, number],
      to: p.to,
      align: p.align,
      effects: (p.effects ?? []).map(roundEffect),
    };
  }
  if (entry.impact) {
    const reaction = entry.impact.reaction;
    rounded.impact = {
      ...(reaction && {
        reaction: { animation: reaction.animation, start: round(reaction.start), rate: round(reaction.rate), end: round(reaction.end) },
      }),
      effects: (entry.impact.effects ?? []).map(roundEffect),
    };
  }
  if (entry.status) rounded.status = entry.status.map(roundEffect);
  if (entry.zone) rounded.zone = entry.zone.map(roundEffect);
  return rounded;
}

// Réglages sans classe vide, dans un ordre stable (pour comparer et enregistrer).
function normalized(tuning: AnimationTuning): AnimationTuning {
  const result: AnimationTuning = {};
  for (const classId of Object.keys(tuning).sort()) {
    const entries = tuning[classId];
    const ids = Object.keys(entries).sort();
    if (ids.length) result[classId] = Object.fromEntries(ids.map((id) => [id, roundEntry(entries[id])]));
  }
  return result;
}

function sameEntry(a: AbilityAnimation | undefined, b: AbilityAnimation | undefined): boolean {
  return JSON.stringify(a && roundEntry(a)) === JSON.stringify(b && roundEntry(b));
}

// Brouillon de réglages enregistré à l'ancien format (une seule animation) : converti.
function normalizeStoredDraft(stored: StoredDraft<AbilityAnimation> | null): StoredDraft<AbilityAnimation> | null {
  if (!stored?.base || !stored.draft) return stored;
  const convert = (entries: Record<string, AbilityAnimation>) =>
    Object.fromEntries(Object.entries(entries).map(([id, entry]) => [id, normalizeAbilityAnimation(entry)]));
  return { base: convert(stored.base), draft: convert(stored.draft) };
}

// Calage des animations à plat (« classe/compétence ») pour reprendre un brouillon compétence par compétence.
function flatTuning(tuning: AnimationTuning): Record<string, AbilityAnimation> {
  const flat: Record<string, AbilityAnimation> = {};
  for (const [classId, entries] of Object.entries(tuning))
    for (const [id, entry] of Object.entries(entries)) flat[`${classId}/${id}`] = entry;
  return flat;
}

function nestedTuning(flat: Record<string, AbilityAnimation>): AnimationTuning {
  const tuning: AnimationTuning = {};
  for (const [key, entry] of Object.entries(flat)) {
    const [classId, id] = key.split("/");
    (tuning[classId] ??= {})[id] = entry;
  }
  return tuning;
}

const seconds = (value: number) => `${value.toFixed(2).replace(".", ",")} s`;

function AnimationLab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const castBarRef = useRef<HTMLDivElement>(null);
  const reactionHeadRef = useRef<HTMLDivElement>(null);
  // Tête de lecture dans la portion de l'animation du geste choisie : son début à l'écran et sa portion.
  const clipHeadRef = useRef<HTMLDivElement>(null);
  const clipHeadInfo = useRef<{ offset: number; clip: AbilityClip } | null>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const initial = readStorage<{
    classId: ClassId;
    abilityId: string;
    tab?: Tab;
    markId?: string;
    objectId?: string;
    objectAnchor?: EffectAnchor;
    overlayId?: string;
    overlayAnchor?: EffectAnchor;
    soundName?: string;
    fxId?: string;
    fxAnchor?: EffectAnchor;
    moment?: Moment;
    targetClass?: ClassId;
    retouchModel?: string;
    distance?: number;
    camp?: number;
  }>(SELECTION_KEY);
  const [tab, setTab] = useState<Tab>(initial?.tab ?? "animations");
  const [muted, setMuted] = useState(audio.settings.muted);
  const toggleMuted = () => {
    audio.setMuted(!muted);
    soundPlayer.setMuted(!muted);
    setMuted(!muted);
  };
  // Fichiers de réglages des effets, chacun avec son brouillon (voir useDevFileDraft) ; relus régulièrement hors de
  // l'onglet des animations (réglages ajoutés par Claude pendant qu'on règle).
  const polling = tab !== "animations";
  const marks = useDevFileDraft<GroundMarkDef>("groundMarks", MARKS_DRAFT_KEY, { poll: polling });
  const { saved: marksSaved, draft: marksDraft, setDraft: setMarksDraft, unsaved: marksUnsaved } = marks;
  const [markId, setMarkId] = useState(initial?.markId ?? Object.keys(BUILTIN_MARKS)[0]);
  const objects = useDevFileDraft<ObjectDef>("objects3d", OBJECTS_DRAFT_KEY, { poll: polling });
  const { saved: objectsSaved, draft: objectsDraft, setDraft: setObjectsDraft, unsaved: objectsUnsaved } = objects;
  const [objectId, setObjectId] = useState(initial?.objectId ?? Object.keys(BUILTIN_OBJECTS)[0]);
  const [objectAnchor, setObjectAnchor] = useState<EffectAnchor>(initial?.objectAnchor ?? "chest");
  const overlays = useDevFileDraft<OverlayDef>("overlays2d", OVERLAYS_DRAFT_KEY, { poll: polling });
  const { saved: overlaysSaved, draft: overlaysDraft, setDraft: setOverlaysDraft, unsaved: overlaysUnsaved } = overlays;
  const [overlayId, setOverlayId] = useState(initial?.overlayId ?? Object.keys(BUILTIN_OVERLAYS)[0]);
  const [overlayAnchor, setOverlayAnchor] = useState<EffectAnchor>(initial?.overlayAnchor ?? "head");
  const [soundsSaved, setSoundsSaved] = useState<SoundEdits | null>(null);
  const [soundsDraft, setSoundsDraft] = useState<SoundEdits>(EMPTY_EDITS);
  // Onglet « Sons communs » : sons communs remplacés (commonSounds.json).
  const common = useDevFileDraft<CommonSoundChoice>("commonSounds", COMMON_DRAFT_KEY, { initial: COMMON_SOUND_CHOICES, sorted: true });
  const { saved: commonSaved, draft: commonDraft, setDraft: setCommonDraft, unsaved: commonUnsaved } = common;
  const [soundName, setSoundName] = useState(initial?.soundName ?? SOUNDS[0]?.name ?? "");
  const fx = useDevFileDraft<ParticleEffectDef>("particleEffects", FX_DRAFT_KEY, { poll: polling });
  const { saved: fxSaved, draft: fxDraft, setDraft: setFxDraft, unsaved: fxUnsaved } = fx;
  const [fxId, setFxId] = useState(initial?.fxId ?? "fireCharge");
  const [fxAnchor, setFxAnchor] = useState<EffectAnchor>(initial?.fxAnchor ?? "hands");
  const [fxCompare, setFxCompare] = useState(false);
  const [requests, setRequests] = useState<ParticleRequest[]>([]);
  const [classId, setClassId] = useState<ClassId>(initial?.classId ?? "arcaniste");
  // Preview of a caster's bolt on the run (see Stage.playBolt).
  const [boltRunning, setBoltRunning] = useState(false);
  const [boltSlow, setBoltSlow] = useState(false);
  const [abilityId, setAbilityId] = useState(initial?.abilityId ?? "firebolt");
  const [instance, setInstance] = useState<CharacterInstance | null>(null);
  const [saved, setSaved] = useState<AnimationTuning | null>(null);
  const [draft, setDraft] = useState<AnimationTuning>({});
  const [playing, setPlaying] = useState(false);
  const [filter, setFilter] = useState("");
  const [selectedEffect, setSelectedEffect] = useState(0);
  // Animation du geste sélectionnée (rang dans la suite).
  const [selectedClip, setSelectedClip] = useState(0);
  // Moment réglé (geste du lanceur, impact, état, zone), et instant montré en pose figée pour chacun (secondes) :
  // là où se pose un nouveau point clé.
  const [moment, setMoment] = useState<Moment>(initial?.moment ?? "caster");
  const [cursors, setCursors] = useState<Record<Moment, number>>({ caster: 0, projectile: 0, impact: 0, status: 0, zone: 0 });
  const cursor = cursors[moment];
  const [targetClass, setTargetClass] = useState<ClassId>(initial?.targetClass ?? "gardien");
  const [distance, setDistance] = useState(initial?.distance ?? 6);
  const [reactionFilter, setReactionFilter] = useState("Hit");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Onglets Apparence et Placement : apparences et placements (appearances.json), camp montré, objet placé.
  const [appearancesSaved, setAppearancesSaved] = useState<AppearanceFile | null>(null);
  const [appearances, setAppearances] = useState<AppearanceFile>(EMPTY_APPEARANCES);
  const [camp, setCamp] = useState(initial?.camp === 1 ? 1 : 0);
  const [placement, setPlacement] = useState<PlacementSelection>(DEFAULT_PLACEMENT);
  const [reloads, setReloads] = useState(0);
  // Compétence à jouer dès qu'elle est choisie (boutons des onglets Apparence et Placement).
  const [pendingPlay, setPendingPlay] = useState<string | null>(null);
  // Personnage composé pour la classe et le camp affichés : montré dans l'onglet Apparence, et repris dans l'onglet
  // Placement quand on y règle son modèle.
  const campAppearance = appearances.variants[classId]?.[camp] ?? null;
  // « Retouche » tab: the touch-ups by model (animationEdits.json), and the model they are made on (worn by the
  // character of the class and camp shown, with its weapons).
  const [editsSaved, setEditsSaved] = useState<AnimationEditFile | null>(null);
  const [edits, setEdits] = useState<AnimationEditFile>(ANIMATION_EDITS);
  const [retouchModel, setRetouchModel] = useState<string>(initial?.retouchModel ?? "custom:Nuee_Gardien");
  const editsUnsaved = editsSaved !== null && JSON.stringify(edits) !== JSON.stringify(editsSaved);
  useEffect(() => {
    void fetch("/__dev-file/animationEdits")
      .then((r) => r.json())
      .then((file: AnimationEditFile | null) => {
        const value = { models: {}, ...file };
        setEditsSaved(value);
        setEdits(value);
      })
      .catch(() => setMessage("Impossible de lire animationEdits.json : l'onglet Retouche ne peut pas enregistrer."));
  }, []);
  const saveEdits = async () => {
    const response = await fetch("/__dev-file/animationEdits", { method: "POST", body: JSON.stringify(edits, null, 2) });
    if (response.ok) setEditsSaved(edits);
    setMessage(response.ok ? "Retouches enregistrées." : `Échec de l'enregistrement : ${await response.text()}`);
    setTimeout(() => setMessage(null), 4000);
  };
  // Placement tab: the character of the game that has the model, with its real weapons.
  const placedAppearance = useMemo(() => {
    const wearer = wearerOf(appearances, placement.model, classId, camp);
    return wearer && sanitizedAppearance(wearer);
  }, [appearances, placement.model, classId, camp]);
  const shownAppearance =
    tab === "apparence"
      ? campAppearance
      : tab === "placement"
        ? placementAppearance(placement, placedAppearance)
        : tab === "retouche" && campAppearance
          ? // The character of the game made on that model (its weapons), else the class's own on that model.
            (wearerOf(appearances, retouchModel, classId, camp) ?? { ...campAppearance, model: retouchModel })
          : null;
  const appearanceKey = JSON.stringify(shownAppearance);
  // Onglet Placement : on y règle les objets du personnage de la classe et du camp affichés (voir placementFor). La
  // sélection change avec l'onglet ou la classe, dans le même rendu (un seul chargement du personnage).
  const goToPlacement = () => {
    // Back from another tab: the character being placed is kept, unless the Appearance tab was editing its own.
    const kept = tab === "apparence" ? undefined : charactersOf(appearances, classId).find((c) => c.camp === camp && c.appearance.model === placement.model);
    setPlacement((current) => placementFor(current, kept?.appearance ?? campAppearance));
    setTab("placement");
  };
  const changeClass = (next: ClassId, nextCamp = camp) => {
    if (tab === "placement") setPlacement((current) => placementFor(current, appearances.variants[next]?.[nextCamp] ?? null));
    setClassId(next);
    setCamp(nextCamp);
  };
  // Page rouverte sur l'onglet Placement : la sélection se fait à l'arrivée du fichier des apparences.
  const placementReady = useRef(false);
  useEffect(() => {
    if (!appearancesSaved || placementReady.current) return;
    placementReady.current = true;
    if (tab === "placement") setPlacement((current) => placementFor(current, appearancesSaved.variants[classId]?.[camp] ?? null));
    // Une seule fois, à l'arrivée du fichier.
  }, [appearancesSaved]);
  const appearancesUnsaved = appearancesSaved !== null && JSON.stringify(appearances) !== JSON.stringify(appearancesSaved);
  useEffect(() => {
    void fetch("/__dev-file/appearances")
      .then((r) => r.json())
      .then((file: AppearanceFile | null) => {
        const value = { ...EMPTY_APPEARANCES, ...file };
        setAppearancesSaved(value);
        setAppearances(value);
      })
      .catch(() => setMessage("Impossible de lire appearances.json : les onglets Apparence et Placement sont indisponibles."));
  }, []);
  const saveAppearances = async () => {
    const response = await fetch("/__dev-file/appearances", { method: "POST", body: JSON.stringify(appearances) });
    if (response.ok) setAppearancesSaved(appearances);
    setMessage(response.ok ? "Apparences enregistrées." : `Échec de l'enregistrement : ${await response.text()}`);
    setTimeout(() => setMessage(null), 4000);
  };

  const set = instance?.set ?? null;
  const castTime = castTimeOf(abilityId);
  const stage = stageRef.current;
  const clipLength = (name: string) => stage?.clipLength(name) ?? 0;

  // Le navigateur n'autorise le son qu'après une action de l'utilisateur : le circuit audio du jeu (pistes de sons,
  // sons du code) est débloqué au premier clic ou à la première touche, comme dans le jeu.
  useEffect(() => {
    const unlock = () => audio.unlock();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    const created = new Stage(canvasRef.current!);
    stageRef.current = created;
    Object.assign(window, { lab: created, audio });
    created.onFrame = ({ playhead, cast, labels, reactionHead }) => {
      const clipMark = clipHeadRef.current;
      const info = clipHeadInfo.current;
      if (clipMark) {
        const clipTime = info && playhead != null ? info.clip.start + (playhead - info.offset) * info.clip.rate : null;
        const shown = clipTime !== null && clipTime >= info!.clip.start && clipTime <= info!.clip.end;
        clipMark.style.display = shown ? "block" : "none";
        if (shown) clipMark.style.left = `${(clipTime! / Math.max(1e-3, Number(clipMark.dataset.length))) * 100}%`;
      }
      const reactionMark = reactionHeadRef.current;
      if (reactionMark) {
        reactionMark.style.display = reactionHead == null ? "none" : "block";
        if (reactionHead != null) reactionMark.style.left = `${(reactionHead / Math.max(1e-3, Number(reactionMark.dataset.length))) * 100}%`;
      }
      const tags = labelsRef.current;
      if (tags) {
        [...tags.children].forEach((tag, i) => {
          const label = labels?.[i];
          (tag as HTMLElement).style.display = label ? "block" : "none";
          if (!label) return;
          tag.textContent = label.text;
          (tag as HTMLElement).style.transform = `translate(${label.x}px, ${label.y}px) translate(-50%, -100%)`;
        });
      }
      const head = playheadRef.current;
      if (head) {
        head.style.display = playhead === null ? "none" : "block";
        if (playhead !== null) head.style.left = `${(playhead / Math.max(1e-3, Number(head.dataset.length))) * 100}%`;
      }
      const bar = castBarRef.current;
      if (bar) {
        bar.style.visibility = cast === null ? "hidden" : "visible";
        (bar.firstElementChild as HTMLElement).style.width = `${(cast ?? 0) * 100}%`;
      }
    };
    return () => created.dispose();
  }, []);

  // Réglages enregistrés, et brouillon du navigateur s'il y en a un.
  useEffect(() => {
    void fetch("/__dev-file/animationTuning")
      .then((response) =>
        response.ok ? (response.json() as Promise<AnimationTuning>) : Promise.reject(new Error(String(response.status))),
      )
      .then((raw) => {
        // Réglages ou brouillon encore à l'ancien format (une seule animation) : convertis.
        const tuning = normalizeTuning(raw);
        setSaved(tuning);
        setDraft(nestedTuning(rebaseDraft(normalizeStoredDraft(readStorage<StoredDraft<AbilityAnimation>>(DRAFT_KEY)), flatTuning(tuning))));
      })
      .catch(() => setError("Impossible de lire les réglages : la page doit être servie par le serveur de développement (npm run dev)."));
    void fetch("/__dev-file/particleRequests")
      .then((response) => response.json() as Promise<ParticleRequest[] | null>)
      .then((list) => setRequests(list ?? []));
    void fetch("/__dev-file/soundEdits")
      .then((response) => response.json() as Promise<SoundEdits | null>)
      .then((edits) => {
        const file = { ...EMPTY_EDITS, ...edits };
        setSoundsSaved(file);
        // Un brouillon fait sur une autre version du fichier (sons appliqués depuis) n'est pas repris.
        const stored = readStorage<{ base: SoundEdits; draft: SoundEdits }>(SOUNDS_DRAFT_KEY);
        setSoundsDraft(stored?.base && sameEdits(stored.base, file) ? stored.draft : file);
      });
  }, []);

  // Effets en cours de réglage : utilisés aussi par l'onglet des animations.
  useEffect(() => setParticleEffectDefs(fxDraft), [fxDraft]);
  useEffect(() => setGroundMarkDefs(marksDraft), [marksDraft]);
  // Projectile réglé (ou retiré) dans le brouillon : durée du vol et impact dans la lecture.
  useEffect(() => setProjectileLookup((id) => tuningOf(draft, id)?.projectile?.enabled), [draft]);
  useEffect(() => {
    setGestureLengthLookup((id) => {
      const tuned = tuningOf(draft, id);
      return tuned ? sequenceLength(tuned) : 0;
    });
  }, [draft]);
  useEffect(() => setObjectDefs(objectsDraft), [objectsDraft]);
  useEffect(() => setOverlayDefs(overlaysDraft), [overlaysDraft]);
  const soundsUnsaved = soundsSaved !== null && !sameEdits(soundsDraft, soundsSaved);
  // Les sons communs du brouillon s'entendent tout de suite dans l'éditeur (▶), avant d'être enregistrés.
  useEffect(() => audio.setCommonSounds(commonDraft), [commonDraft]);
  useEffect(() => {
    if (soundsSaved) writeStorage(SOUNDS_DRAFT_KEY, soundsUnsaved ? { base: soundsSaved, draft: soundsDraft } : null);
  }, [soundsDraft, soundsSaved, soundsUnsaved]);
  // Onglet des effets : suit les demandes traitées par Claude (les fichiers d'effets sont relus par useDevFileDraft).
  useEffect(() => {
    if (tab === "animations") return;
    const timer = setInterval(() => {
      void fetch("/__dev-file/particleRequests")
        .then((response) => response.json() as Promise<ParticleRequest[] | null>)
        .then((list) => setRequests(list ?? []));
    }, 4000);
    return () => clearInterval(timer);
  }, [tab]);

  useEffect(() => {
    if (!saved) return;
    const dirty = JSON.stringify(normalized(draft)) !== JSON.stringify(normalized(saved));
    writeStorage(DRAFT_KEY, dirty ? { base: flatTuning(saved), draft: flatTuning(draft) } : null);
  }, [draft, saved]);

  useEffect(
    () => writeStorage(SELECTION_KEY, { classId, abilityId, tab, fxId, fxAnchor, moment, targetClass, distance, camp, markId, objectId, objectAnchor, overlayId, overlayAnchor, soundName, retouchModel }),
    [classId, abilityId, tab, fxId, fxAnchor, moment, targetClass, distance, camp, markId, objectId, objectAnchor, overlayId, overlayAnchor, soundName, retouchModel],
  );

  // Effets à particules : ceux du jeu convertis en réglages, puis ceux créés ici.
  const fxIds = useMemo(() => {
    const created = Object.keys({ ...fxSaved, ...fxDraft }).filter((id) => !(id in BUILTIN_DEFS));
    return [...Object.keys(BUILTIN_DEFS), ...created.sort()];
  }, [fxSaved, fxDraft]);
  // Réglages complétés des valeurs par défaut (effets enregistrés avant l'ajout d'un réglage).
  const fxBase = fxDraft[fxId] ?? BUILTIN_DEFS[fxId] ?? null;
  const fxDef = useMemo(() => (fxBase ? { ...DEFAULT_DEF, ...fxBase } : null), [fxBase]);
  const fxStatus = (id: string): EffectStatus => {
    const d = fxDraft[id];
    const s = fxSaved?.[id];
    if (JSON.stringify(d) !== JSON.stringify(s)) return !s && !(id in BUILTIN_DEFS) ? "new" : "draft";
    return s ? "saved" : "code";
  };
  useEffect(() => {
    // Attendre la lecture des effets enregistrés : l'effet choisi peut en faire partie.
    if (fxSaved && !fxIds.includes(fxId)) setFxId(fxIds[0]);
  }, [fxSaved, fxIds, fxId]);
  const compareRecipe = fxCompare && fxId in BUILTIN_DEFS ? (CODE_RECIPES[fxId] ?? null) : null;
  useEffect(() => {
    stageRef.current?.previewEffect(tab === "effets" ? fxDef : null, fxAnchor, compareRecipe);
  }, [tab, fxDef, fxAnchor, compareRecipe, instance]);

  // Marques au sol : celles de départ, puis celles créées ici.
  const markIds = useMemo(() => {
    const created = Object.keys({ ...marksSaved, ...marksDraft }).filter((id) => !(id in BUILTIN_MARKS));
    return [...Object.keys(BUILTIN_MARKS), ...created.sort()];
  }, [marksSaved, marksDraft]);
  const markBase = marksDraft[markId] ?? BUILTIN_MARKS[markId] ?? null;
  const markDef = useMemo(() => (markBase ? { ...DEFAULT_MARK, ...BUILTIN_MARKS[markId], ...markBase } : null), [markBase, markId]);
  const markStatus = (id: string): EffectStatus => {
    const d = marksDraft[id];
    const s = marksSaved?.[id];
    if (JSON.stringify(d) !== JSON.stringify(s)) return !s && !(id in BUILTIN_MARKS) ? "new" : "draft";
    return s ? "saved" : "code";
  };
  useEffect(() => {
    if (marksSaved && !markIds.includes(markId)) setMarkId(markIds[0]);
  }, [marksSaved, markIds, markId]);
  useEffect(() => {
    stageRef.current?.previewMark(tab === "sol" ? markDef : null);
  }, [tab, markDef, instance]);
  const setMark = (id: string, def: GroundMarkDef | null) =>
    setMarksDraft((d) => {
      const next = { ...d };
      if (def) next[id] = def;
      else delete next[id];
      return next;
    });
  const uniqueMarkId = (base: string) => {
    let n = 1;
    while (`${base}${n}` in marksDraft || `${base}${n}` in BUILTIN_MARKS || `${base}${n}` in (marksSaved ?? {})) n++;
    return `${base}${n}`;
  };

  // Affichage 2D : ceux de départ, puis ceux créés ici.
  const overlayIds = useMemo(() => {
    const created = Object.keys({ ...overlaysSaved, ...overlaysDraft }).filter((id) => !(id in BUILTIN_OVERLAYS));
    return [...Object.keys(BUILTIN_OVERLAYS), ...created.sort()];
  }, [overlaysSaved, overlaysDraft]);
  const overlayBase = overlaysDraft[overlayId] ?? BUILTIN_OVERLAYS[overlayId] ?? null;
  const overlayDefShown = useMemo(
    () => (overlayBase ? { ...DEFAULT_OVERLAY, ...BUILTIN_OVERLAYS[overlayId], ...overlayBase } : null),
    [overlayBase, overlayId],
  );
  const overlayStatus = (id: string): EffectStatus => {
    const d = overlaysDraft[id];
    const s = overlaysSaved?.[id];
    if (JSON.stringify(d) !== JSON.stringify(s)) return !s && !(id in BUILTIN_OVERLAYS) ? "new" : "draft";
    return s ? "saved" : "code";
  };
  useEffect(() => {
    if (overlaysSaved && !overlayIds.includes(overlayId)) setOverlayId(overlayIds[0]);
  }, [overlaysSaved, overlayIds, overlayId]);
  useEffect(() => {
    stageRef.current?.previewOverlay(tab === "2d" ? overlayDefShown : null, overlayAnchor);
  }, [tab, overlayDefShown, overlayAnchor, instance]);
  const setOverlay = (id: string, def: OverlayDef | null) =>
    setOverlaysDraft((d) => {
      const next = { ...d };
      if (def) next[id] = def;
      else delete next[id];
      return next;
    });
  const uniqueOverlayId = (base: string) => {
    let n = 1;
    while (`${base}${n}` in overlaysDraft || `${base}${n}` in BUILTIN_OVERLAYS || `${base}${n}` in (overlaysSaved ?? {})) n++;
    return `${base}${n}`;
  };

  // Objets 3D : ceux du jeu convertis, puis ceux créés ici.
  const objectIds = useMemo(() => {
    const created = Object.keys({ ...objectsSaved, ...objectsDraft }).filter((id) => !(id in BUILTIN_OBJECTS));
    return [...Object.keys(BUILTIN_OBJECTS), ...created.sort()];
  }, [objectsSaved, objectsDraft]);
  const objectBase = objectsDraft[objectId] ?? BUILTIN_OBJECTS[objectId] ?? null;
  const objectDefShown = useMemo(
    () => (objectBase ? { ...DEFAULT_OBJECT, ...BUILTIN_OBJECTS[objectId], ...objectBase } : null),
    [objectBase, objectId],
  );
  const objectStatus = (id: string): EffectStatus => {
    const d = objectsDraft[id];
    const s = objectsSaved?.[id];
    if (JSON.stringify(d) !== JSON.stringify(s)) return !s && !(id in BUILTIN_OBJECTS) ? "new" : "draft";
    return s ? "saved" : "code";
  };
  useEffect(() => {
    if (objectsSaved && !objectIds.includes(objectId)) setObjectId(objectIds[0]);
  }, [objectsSaved, objectIds, objectId]);
  useEffect(() => {
    stageRef.current?.previewObject(tab === "objets" ? objectDefShown : null, objectAnchor);
  }, [tab, objectDefShown, objectAnchor, instance]);
  const setObject = (id: string, def: ObjectDef | null) =>
    setObjectsDraft((d) => {
      const next = { ...d };
      if (def) next[id] = def;
      else delete next[id];
      return next;
    });
  const uniqueObjectId = (base: string) => {
    let n = 1;
    while (`${base}${n}` in objectsDraft || `${base}${n}` in BUILTIN_OBJECTS || `${base}${n}` in (objectsSaved ?? {})) n++;
    return `${base}${n}`;
  };

  // Où sert chaque son du catalogue : pistes des compétences (brouillon compris), et groupes du jeu qui le
  // contiennent, avec les compétences qui les jouent (dans le code tant que le moment n'a pas ses propres sons, ou
  // dans une piste réglée).
  const soundUses = useMemo(() => {
    const uses = new Map<string, string[]>();
    const add = (name: string, use: string) => {
      const list = uses.get(name) ?? [];
      if (!list.includes(use)) list.push(use);
      uses.set(name, list);
    };
    const groupAbilities = new Map<string, string[]>();
    const addGroup = (id: string, use: string) => groupAbilities.set(id, [...(groupAbilities.get(id) ?? []), use]);
    const hasSound = (effects: AnimationEffect[] | undefined) => !!effects?.some((effect) => effect.type === "sound");
    // Sons du code par compétence, tant que le moment n'est pas réglé avec ses propres sons.
    for (const [abilityId, sounds] of Object.entries(ABILITY_SOUNDS)) {
      const entry = tuningOf(draft, abilityId);
      if (!hasSound(entry?.effects)) for (const cue of sounds.cast ?? []) if (cue.sound) addGroup(cue.sound, `${abilityName(abilityId)} (lancement, code)`);
      if (entry?.impact === undefined) for (const cue of sounds.impact ?? []) if (cue.sound) addGroup(cue.sound, `${abilityName(abilityId)} (impact, code)`);
    }
    for (const entries of Object.values(draft)) {
      for (const [abilityId, entry] of Object.entries(entries)) {
        for (const [moment, effects] of momentEffects(entry)) {
          for (const effect of effects) {
            if (effect.type !== "sound") continue;
            const use = `${abilityName(abilityId)} (${momentLabel(moment, abilityId)})`;
            if (effect.recipe.startsWith(GAME_SOUND)) addGroup(effect.recipe.slice(GAME_SOUND.length), use);
            else add(effect.recipe, use);
          }
        }
      }
    }
    for (const sound of SOUNDS) {
      for (const group of gameGroupIdsUsing(sound.file)) {
        const abilities = groupAbilities.get(group.id);
        add(sound.name, abilities?.length ? `${abilities.join(", ")} — son « ${group.label} »` : `jeu : ${group.label}`);
      }
    }
    return uses;
  }, [draft]);

  // Ouvre un élément d'une piste dans son onglet d'édition (et retient d'où l'on vient, pour y revenir).
  const [returnToAbility, setReturnToAbility] = useState(false);
  const open = (next: Tab, select: () => void) => () => {
    select();
    setTab(next);
    setReturnToAbility(true);
  };
  const editElement = (effect: AnimationEffect): (() => void) | null => {
    const id = effect.recipe;
    if (effect.type === "ground") return markIds.includes(id) ? open("sol", () => setMarkId(id)) : null;
    if (effect.type === "object") return objectIds.includes(id) ? open("objets", () => setObjectId(id)) : null;
    if (effect.type === "overlay") return overlayIds.includes(id) ? open("2d", () => setOverlayId(id)) : null;
    if (effect.type === "sound") return SOUNDS.some((sound) => sound.name === id) ? open("sons", () => setSoundName(id)) : null;
    return fxIds.includes(id) ? open("effets", () => setFxId(id)) : null;
  };

  const setFx = (id: string, def: ParticleEffectDef | null) =>
    setFxDraft((d) => {
      const next = { ...d };
      if (def) next[id] = def;
      else delete next[id];
      return next;
    });
  const uniqueFxId = (base: string) => {
    let n = 1;
    while (`${base}${n}` in fxDraft || `${base}${n}` in BUILTIN_DEFS || `${base}${n}` in (fxSaved ?? {})) n++;
    return `${base}${n}`;
  };
  const sendRequest = async (prompt: string, variant: boolean, kind: "particules" | "sol" | "objet" | "2d" = "particules") => {
    const request: ParticleRequest = {
      id: Date.now().toString(36),
      date: new Date().toISOString(),
      kind,
      prompt,
      ...(variant && kind === "particules" && fxDef && { effect: fxId, def: fxDef, anchor: fxAnchor }),
      ...(variant && kind === "sol" && markDef && { effect: markId, def: markDef }),
      ...(variant && kind === "objet" && objectDefShown && { effect: objectId, def: objectDefShown, anchor: objectAnchor }),
      ...(variant && kind === "2d" && overlayDefShown && { effect: overlayId, def: overlayDefShown, anchor: overlayAnchor }),
      status: "en attente",
    };
    const list = [...requests, request];
    const response = await fetch("/__dev-file/particleRequests", { method: "POST", body: JSON.stringify(list) });
    if (response.ok) setRequests(list);
    setMessage(response.ok ? "Demande envoyée : dites à Claude « regarde les demandes de l'atelier »." : "Échec de l'envoi de la demande.");
    setTimeout(() => setMessage(null), 5000);
  };

  // Les placements servent au prochain chargement du personnage (sans le recharger : on vient de les régler sur lui).
  useEffect(() => stageRef.current?.setMounts(appearances.mounts), [appearances.mounts]);

  // Onglets Apparence et Placement : on attend le fichier (ses placements) avant de charger le personnage.
  const waitingAppearances = (tab === "apparence" || tab === "placement" || tab === "retouche") && appearancesSaved === null;
  // Touch-ups made in the « Retouche » tab: there the clips are rebuilt as they are made; elsewhere the character is
  // created again with them.
  useEffect(() => {
    if (stageRef.current) stageRef.current.edits = edits;
  }, [edits, stage]);
  const editsKey = tab === "retouche" ? "live" : JSON.stringify(edits);
  // The clip played by hand and the skeleton, while the tab is open.
  const retouchSession = useCallback(() => stageRef.current?.retouch ?? null, []);
  useEffect(() => {
    const current = stageRef.current;
    if (!current) return;
    if (tab === "retouche") current.startRetouch(() => undefined);
    else if (current.retouch) current.stopRetouch();
  }, [tab, stage, instance]);
  useEffect(() => {
    if (waitingAppearances) return;
    setInstance(null);
    const stage = stageRef.current;
    if (stage) {
      stage.appearance = appearanceKey === "null" ? null : (JSON.parse(appearanceKey) as Appearance);
      stage.camp = camp;
    }
    void stage?.load(classId).then(
      (loaded) => loaded && setInstance(loaded),
      // Un chargement abandonné (scène fermée, classe changée) n'est pas une erreur.
      () =>
        stageRef.current === stage &&
        !stage?.disposed &&
        setError("Bibliothèques complètes introuvables : lancez « node scripts/build-animation-catalog.mjs » à la racine du projet."),
    );
  }, [classId, camp, appearanceKey, reloads, waitingAppearances, editsKey]);

  // An ability cast on an ally: the dummy wears the caster's camp.
  const targetIsAlly = !isOffensiveTarget(abilityId);
  useEffect(() => {
    const stage = stageRef.current;
    if (stage) stage.camp = camp;
    void stage?.loadTarget(targetClass, targetIsAlly).catch(() => undefined);
  }, [targetClass, camp, targetIsAlly]);
  useEffect(() => stageRef.current?.setDistance(distance), [distance]);

  // Lues dans la définition de la classe (pas dans le personnage chargé) : justes dès le changement de classe, même
  // vers une compétence qui n'existe que par ses animations (« Dupliquer vers… » la Charge, impact à l'arrivée).
  const ids = useMemo(() => abilityIds(classId, CLASS_ANIMATIONS[classId] ?? null), [classId]);
  // Une compétence d'une autre classe (classe changée) : on prend la première de la nouvelle.
  useEffect(() => {
    if (!ids.includes(abilityId)) setAbilityId(ids[0]);
  }, [ids, abilityId]);

  const stance = isStance(set, abilityId);
  const tuned = draft[classId]?.[abilityId];
  const savedEntry = saved?.[classId]?.[abilityId];
  const entry = useMemo(() => {
    if (!instance) return null;
    // Posture tenue (Rempart, course de la Charge) : pas de geste réglable, seulement les moments de la cible.
    if (stance) return tuned ?? { ...STANCE_ENTRY };
    const base = tuned ?? suggestedAbilityAnimation(instance.set, abilityId, (name) => stageRef.current?.clipLength(name) ?? 0);
    if (!base) return null;
    // Effets montrés tels que le jeu les jouera : ceux du réglage, sinon ceux prévus dans le code.
    const withEffects = { ...base, effects: effectsOf(base, abilityId) };
    return clampAbilityAnimation(withEffects, (name) => stageRef.current?.clipLength(name) ?? 0, casterAxisOf(withEffects, castTime));
  }, [instance, stance, tuned, abilityId, castTime]);
  // Timeline du lanceur (secondes réelles depuis le début du geste) : les animations et l'incantation, et
  // CASTER_AFTER secondes après pour les effets et les sons qui les dépassent.
  const casterAxis = entry ? casterAxisOf(entry, castTime) : 0;

  // Moments réglables de la compétence : l'état seulement si elle en laisse un, la zone si elle en a une.
  const ability = getAbility(abilityId);
  const statusKinds = statusKindsOf(abilityId);
  const statusDuration = statusDurationOf(abilityId);
  // Une posture (course de la Charge, Rempart) n'a ni trajet ni impact réglables ici : l'arrivée de la Charge se règle
  // sur « Charge (impact à l'arrivée) ».
  const moments: Moment[] = [
    "caster",
    ...(canHaveProjectile(abilityId) && !stance ? (["projectile"] as const) : []),
    ...(!stance ? (["impact"] as const) : []),
    ...(statusKinds.length ? (["status"] as const) : []),
    ...(zoneRadius(ability) ? (["zone"] as const) : []),
  ];
  const shownMoment: Moment = moments.includes(moment) ? moment : "caster";
  const [statusShown, setStatusShown] = useState(4);
  // Durée montrée d'un état : la sienne, au plus 8 s (un buff permanent : 4 s).
  useEffect(() => setStatusShown(Number.isFinite(statusDuration) && statusDuration > 0 ? Math.min(8, statusDuration) : 4), [statusDuration]);
  useEffect(() => stageRef.current?.setStatusShown(statusShown), [statusShown]);
  useEffect(() => {
    stageRef.current?.setMoment(shownMoment);
    setSelectedEffect(0);
  }, [shownMoment]);
  const impactLength = Math.max(3, momentLength(entry?.impact?.effects, entry?.impact?.reaction) + 1);
  const zoneLength = Math.max(3, momentLength(entry?.zone) + 1);
  const statusLength = Math.max(statusShown, momentLength(entry?.status?.filter((effect) => !effect.untilEnd)) + 0.5);
  const momentAxis = shownMoment === "projectile" ? flightTime(abilityId, LAB_GAP) : shownMoment === "impact" ? impactLength : shownMoment === "status" ? statusLength : shownMoment === "zone" ? zoneLength : casterAxis;
  const reaction = entry?.impact?.reaction;
  const reactionLength = reaction ? clipLength(reaction.animation) : 0;
  const reactionAnimations = useMemo(() => {
    if (!instance) return [];
    const text = reactionFilter.trim().toLowerCase();
    return [...instance.animations.keys()]
      .filter((name) => !text || name.toLowerCase().includes(text) || name === reaction?.animation)
      .sort((a, b) => a.localeCompare(b));
  }, [instance, reactionFilter, reaction?.animation]);

  useEffect(() => {
    stageRef.current?.select(abilityId, entry);
  }, [abilityId, entry]);
  // Après le choix de la compétence (effet ci-dessus) : on la joue.
  // Une compétence sans geste (rien à jouer) ne reste pas en attente.
  useEffect(() => {
    if (pendingPlay !== abilityId || !instance) return;
    if (entry) {
      stageRef.current?.play();
      setPlaying(true);
      setResting(false);
    } else rest();
    setPendingPlay(null);
  }, [pendingPlay, entry, abilityId, instance]);
  // Onglets Apparence et Placement : le personnage attend, sans boucle de compétence, jusqu'au choix d'une compétence.
  const [resting, setResting] = useState(false);
  const rest = () => {
    setPendingPlay(null);
    stageRef.current?.rest();
    setPlaying(false);
    setResting(true);
  };
  // Onglet Carte : la scène des personnages est en pause.
  useEffect(() => stageRef.current?.setPaused(tab === "carte" || tab === "mode"), [tab, stage]);
  const appearanceTab = tab === "apparence" || tab === "placement";
  useEffect(() => {
    if (appearanceTab) rest();
    else {
      stageRef.current?.leaveRest();
      setResting(false);
    }
    // À chaque onglet (d'Apparence à Placement aussi), on repart de la pose d'attente.
  }, [tab]);
  const abilityButtons = {
    abilities: ids.map((id) => ({ id, name: abilityName(id) })),
    current: resting ? null : abilityId,
    onPlay: (id: string) => {
      setAbilityId(id);
      setPendingPlay(id);
    },
    onRest: rest,
  };
  const zoom = useMemo(
    () => ({
      get: () => stageRef.current?.zoom ?? 5.5,
      set: (radius: number) => {
        if (stageRef.current) stageRef.current.zoom = radius;
      },
      bench: () => stageRef.current?.bench ?? null,
      setBench: (changes: { gameView?: boolean; outline?: boolean; matte?: boolean; night?: boolean; run?: boolean; circle?: boolean }) => stageRef.current?.setBench(changes),
    }),
    [],
  );
  // Place « joué » d'un instrument : le personnage tient la pose de jeu.
  // Banc de comparaison : seulement dans Apparence et Placement (ailleurs, la vue et les matériaux normaux).
  useEffect(() => {
    if (tab !== "apparence" && tab !== "placement") stageRef.current?.setBench({ gameView: false, matte: false, outline: true, night: false, run: false, circle: false });
  }, [tab, stage]);
  const playPose = tab === "placement" && placement.kind === "weapon" && placement.slot === PLAY_SLOT;
  useEffect(() => stageRef.current?.setPlayPose(playPose), [playPose, stage]);
  const placementNode = tab === "placement" ? (instance?.attachments?.find((a) => a.key === placementKey(placement))?.node ?? null) : null;
  // (A gun worn at the belt is placed in the hand, see Holster in marksmanGear.ts.)
  useEffect(() => (placementNode?.metadata as { keepInHand?: () => void } | null)?.keepInHand?.(), [placementNode]);

  const animations = useMemo(() => {
    if (!instance) return [];
    const text = filter.trim().toLowerCase();
    return [...instance.animations.keys()]
      .filter((name) => !text || name.toLowerCase().includes(text) || entry?.clips.some((clip) => clip.animation === name))
      .sort((a, b) => a.localeCompare(b));
  }, [instance, filter, entry?.clips]);

  const update = (next: AbilityAnimation) => {
    const clamped = roundEntry(clampAbilityAnimation(next, clipLength, casterAxisOf(next, castTime)));
    setDraft((d) => ({ ...d, [classId]: { ...d[classId], [abilityId]: clamped } }));
  };

  const removeEntry = () =>
    setDraft((d) => {
      const entries = { ...d[classId] };
      delete entries[abilityId];
      return { ...d, [classId]: entries };
    });

  // Retour au geste du code : le réglage disparaît, sauf s'il a des moments de la cible, gardés avec le geste
  // calé comme le code le fait.
  const resetGesture = () => {
    const current = draft[classId]?.[abilityId];
    const suggested = instance && suggestedAbilityAnimation(instance.set, abilityId, clipLength);
    if (!current || (!current.impact && !current.status && !current.zone) || !suggested) return removeEntry();
    update({ ...suggested, impact: current.impact, status: current.status, zone: current.zone });
  };

  // Copie de tout le réglage montré (animations, effets, trajet, impact, état, zone) vers une autre compétence, de
  // n'importe quelle classe (toutes partagent les mêmes animations). Un réglage déjà là n'est remplacé qu'après
  // confirmation. La copie est un brouillon, comme une modification ; l'éditeur passe sur la compétence copiée.
  // Seuls les moments que la cible a sont copiés (comme l'éditeur les propose), et une posture n'a pas de geste :
  // entre une posture et une compétence normale, la cible garde le sien.
  const duplicateTo = (target: string) => {
    if (!entry || !target) return;
    const [targetClass, targetId] = target.split("/") as [ClassId, string];
    if (draft[targetClass]?.[targetId] && !window.confirm(`Remplacer le réglage de « ${abilityName(targetId)} » (${CLASSES[targetClass].name}) ?`)) return;
    const source: AbilityAnimation = structuredClone(entry);
    const targetSet = CLASS_ANIMATIONS[targetClass] ?? null;
    const targetStance = isStance(targetSet, targetId);
    const gesture: AbilityAnimation | null = targetStance
      ? { clips: [] }
      : !stance
        ? { clips: source.clips, ...(source.effects && { effects: source.effects }) }
        : (draft[targetClass]?.[targetId] ?? (targetSet && suggestedAbilityAnimation(targetSet, targetId, clipLength)));
    if (!gesture) return;
    const copy: AbilityAnimation = { clips: gesture.clips, ...(gesture.effects && { effects: gesture.effects }) };
    if (source.projectile && canHaveProjectile(targetId) && !targetStance) copy.projectile = source.projectile;
    if (source.impact && !targetStance) copy.impact = source.impact;
    if (source.status && statusKindsOf(targetId).length) copy.status = source.status;
    if (source.zone && zoneRadius(getAbility(targetId))) copy.zone = source.zone;
    // Effets du lanceur gardés dans la timeline de la cible (ses animations, son incantation, et CASTER_AFTER).
    const maxTime = Math.max(sequenceLength(copy), castTimeOf(targetId)) + CASTER_AFTER;
    const clamped = roundEntry(clampAbilityAnimation(copy, clipLength, maxTime));
    setDraft((d) => ({ ...d, [targetClass]: { ...d[targetClass], [targetId]: clamped } }));
    setClassId(targetClass);
    setAbilityId(targetId);
  };

  const revert = () => {
    if (savedEntry) setDraft((d) => ({ ...d, [classId]: { ...d[classId], [abilityId]: savedEntry } }));
    else removeEntry();
  };

  // Animations du geste : changer, ajouter, retirer, déplacer. Les effets gardent leur place (secondes réelles).
  const setClips = (clips: AbilityClip[]) => entry && update({ ...entry, clips });
  const setClip = (index: number, patch: Partial<AbilityClip>) =>
    entry && setClips(entry.clips.map((clip, i) => (i === index ? { ...clip, ...patch } : clip)));
  const newClip = (name: string): AbilityClip => ({ animation: name, start: 0, end: clipLength(name), rate: 1 });
  const chooseClipAnimation = (index: number, name: string) => {
    if (!entry || !name) return;
    // L'animation entière, à vitesse normale.
    setClip(index, newClip(name));
  };
  const addClip = (name: string) => {
    if (!entry || !name) return;
    setClips([...entry.clips, newClip(name)]);
    setSelectedClip(entry.clips.length);
  };
  const removeClip = (index: number) => {
    if (!entry) return;
    setClips(entry.clips.filter((_, i) => i !== index));
    setSelectedClip(Math.max(0, Math.min(index, entry.clips.length - 2)));
  };
  const moveClip = (index: number, delta: number) => {
    if (!entry) return;
    const to = index + delta;
    if (to < 0 || to >= entry.clips.length) return;
    const clips = [...entry.clips];
    [clips[index], clips[to]] = [clips[to], clips[index]];
    setClips(clips);
    setSelectedClip(to);
  };

  const scrub = (time: number) => {
    const at = Math.max(0, Math.min(momentAxis, time));
    setCursors((c) => ({ ...c, [shownMoment]: at }));
    stageRef.current?.scrub(at);
    setPlaying(false);
  };

  // Réglage d'un moment de la cible (impact, état, zone), ou son retrait (le jeu reprend ses visuels du code).
  const updateMoment = (patch: Partial<AbilityAnimation>) => {
    if (!entry) return;
    const next: AbilityAnimation = { ...entry, ...patch };
    for (const key of ["projectile", "impact", "status", "zone"] as const) if (key in patch && patch[key] === undefined) delete next[key];
    // Une posture sans aucun moment réglé n'a plus de réglage.
    if (stance && !next.projectile && !next.impact && !next.status && !next.zone) removeEntry();
    else update(next);
  };
  const setMomentEffects = (effects: AnimationEffect[]) => {
    if (!entry) return;
    if (shownMoment === "projectile" && entry.projectile)
      updateMoment({ projectile: { ...entry.projectile, effects: clampMomentEffects(effects, flightTime(abilityId, LAB_GAP)) } });
    else if (shownMoment === "impact") updateMoment({ impact: { ...entry.impact, effects: clampMomentEffects(effects, impactLength) } });
    else if (shownMoment === "status") updateMoment({ status: clampMomentEffects(effects, 600) });
    else if (shownMoment === "zone") updateMoment({ zone: clampMomentEffects(effects, zoneLength) });
  };
  const setProjectile = (patch: Partial<ProjectileVisual>) => {
    if (entry?.projectile) updateMoment({ projectile: { ...entry.projectile, ...patch } });
  };
  const setReaction = (next: TargetReaction | undefined) => {
    if (!entry) return;
    const impact = { effects: entry.impact?.effects ?? [], ...(next && { reaction: next }) };
    updateMoment({ impact });
  };
  const chooseReaction = (name: string) => {
    if (!name) return setReaction(undefined);
    setReaction({ animation: name, start: 0, rate: 1, end: clipLength(name) });
  };

  const togglePlay = () => {
    const current = stageRef.current;
    if (!current) return;
    if (current.playing) current.scrub(cursors[shownMoment]);
    else current.play();
    setPlaying(current.playing);
  };

  // The Guard's preview: the arrows (or WASD / ZQSD) move the Guardian.
  useEffect(() => stageRef.current?.tabChanged(), [tab]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const down = event.type === "keydown";
      // A shortcut (Cmd+S…): no move; macOS sends no release of the letter held with Cmd, so its release clears all.
      if (event.metaKey || event.ctrlKey || event.altKey || event.key === "Meta") {
        stageRef.current?.releaseGuardKeys();
        return;
      }
      if (down && (tab !== "animations" || (event.target as HTMLElement).closest?.("input, select, textarea"))) return;
      if (stageRef.current?.guardKey(event.code, down) && down) event.preventDefault();
    };
    const onBlur = () => stageRef.current?.releaseGuardKeys();
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
    };
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (tab !== "animations" || event.code !== "Space" || (event.target as HTMLElement).closest("input, select, textarea")) return;
      event.preventDefault();
      togglePlay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Enregistre un fichier de réglages s'il a changé ; faux (avec le message d'erreur affiché) en cas d'échec.
  const saveDevFile = async <T,>(store: DevFileDraft<T>, label: string): Promise<boolean> => {
    if (!store.unsaved) return true;
    const error = await store.save();
    if (error === null) return true;
    setMessage(`Échec de l'enregistrement ${label} : ${error}`);
    return false;
  };
  // Enregistre ce qui a changé : le calage des animations et les effets à particules.
  // Le fichier a pu changer depuis la lecture (effet ajouté par Claude, autre onglet) : on n'y écrit que ses propres
  // modifications, par-dessus sa version actuelle.
  const save = async () => {
    if (unsaved) {
      const file = normalizeTuning(await fetch("/__dev-file/animationTuning").then((r) => r.json()));
      const tuning = normalized(nestedTuning(rebaseDraft({ base: flatTuning(saved ?? {}), draft: flatTuning(draft) }, flatTuning(file))));
      const response = await fetch("/__dev-file/animationTuning", { method: "POST", body: JSON.stringify(tuning) });
      if (!response.ok) {
        setMessage(`Échec de l'enregistrement : ${await response.text()}`);
        return;
      }
      setSaved(tuning);
      setDraft(tuning);
    }
    if (!(await saveDevFile(fx, "des effets"))) return;
    if (!(await saveDevFile(marks, "des marques au sol"))) return;
    if (soundsUnsaved) {
      const response = await fetch("/__dev-file/soundEdits", { method: "POST", body: JSON.stringify(soundsDraft) });
      if (!response.ok) {
        setMessage(`Échec de l'enregistrement des sons : ${await response.text()}`);
        return;
      }
      setSoundsSaved(soundsDraft);
    }
    if (!(await saveDevFile(common, "des sons communs"))) return;
    if (!(await saveDevFile(overlays, "de l'affichage 2D"))) return;
    if (!(await saveDevFile(objects, "des objets 3D"))) return;
    setMessage(
      `Enregistré (src/game/animationTuning.json, particleEffects.json, groundMarks.json, objects3d.json, overlays2d.json${soundsUnsaved ? ", src/audio/soundEdits.json" : ""}${commonUnsaved ? ", src/audio/commonSounds.json" : ""}) : le jeu l'utilise au prochain chargement.${soundsUnsaved ? " Sons : dites à Claude « applique les sons »." : ""}`,
    );
    setTimeout(() => setMessage(null), 4000);
  };

  const status = (cls: ClassId, id: string): "saved" | "draft" | "" => {
    const d = draft[cls]?.[id];
    const s = saved?.[cls]?.[id];
    if (!sameEntry(d, s)) return "draft";
    return s ? "saved" : "";
  };
  const unsaved = saved !== null && JSON.stringify(normalized(draft)) !== JSON.stringify(normalized(saved));

  // Animation du geste choisie, et son début à l'écran.
  const clipShown = entry ? Math.max(0, Math.min(selectedClip, entry.clips.length - 1)) : 0;
  const currentClip = entry?.clips[clipShown];
  const clipOffset = entry ? entry.clips.slice(0, clipShown).reduce((sum, clip) => sum + clipDuration(clip), 0) : 0;
  clipHeadInfo.current = currentClip && shownMoment === "caster" ? { offset: clipOffset, clip: currentClip } : null;

  return (
    <div className="anim-viewer">
      <div className="anim-toolbar">
        <strong>Réglage</strong>
        <span className="lab-tabs">
          <button className={tab === "animations" ? "lab-tab-active" : ""} onClick={() => setTab("animations")}>
            Animations des compétences
          </button>
          <button className={tab === "effets" ? "lab-tab-active" : ""} onClick={() => setTab("effets")}>
            Effets à particules
          </button>
          <button className={tab === "sol" ? "lab-tab-active" : ""} onClick={() => setTab("sol")}>
            Marques au sol
          </button>
          <button className={tab === "objets" ? "lab-tab-active" : ""} onClick={() => setTab("objets")}>
            Objets 3D
          </button>
          <button className={tab === "2d" ? "lab-tab-active" : ""} onClick={() => setTab("2d")}>
            Affichage 2D
          </button>
          <button className={tab === "sons" ? "lab-tab-active" : ""} onClick={() => setTab("sons")}>
            Sons
          </button>
          <button className={tab === "communs" ? "lab-tab-active" : ""} onClick={() => setTab("communs")}>
            Sons communs
          </button>
          <button className={tab === "apparence" ? "lab-tab-active" : ""} onClick={() => setTab("apparence")}>
            Apparence
          </button>
          <button className={tab === "placement" ? "lab-tab-active" : ""} onClick={goToPlacement}>
            Placement
          </button>
          <button className={tab === "retouche" ? "lab-tab-active" : ""} onClick={() => setTab("retouche")}>
            Retouche
          </button>
          <button className={tab === "carte" ? "lab-tab-active" : ""} onClick={() => setTab("carte")}>
            Carte
          </button>
          <button className={tab === "mode" ? "lab-tab-active" : ""} onClick={() => setTab("mode")}>
            Mode de jeu
          </button>
        </span>
        <button onClick={toggleMuted} title={muted ? "Rétablir le son de l'éditeur" : "Couper le son de l'éditeur (le jeu garde son propre réglage)"}>
          {muted ? "🔇 Son coupé" : "🔊 Son"}
        </button>
        <label>
          Classe
          {/* One entry per class and camp: the characters of the game, as players see them. */}
          <select
            value={`${classId}/${camp}`}
            onChange={(e) => {
              const [nextClass, nextCamp] = e.target.value.split("/");
              changeClass(nextClass as ClassId, Number(nextCamp));
            }}
          >
            {CLASS_LIST.map((c) => (
              <optgroup key={c.id} label={c.name}>
                {CAMP_NAMES.map((label, i) => (
                  <option key={i} value={`${c.id}/${i}`}>
                    {c.name} · {label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        {returnToAbility && tab !== "animations" && (
          <button
            className="lab-back"
            onClick={() => {
              setTab("animations");
              setReturnToAbility(false);
            }}
          >
            ← Retour à {abilityName(abilityId)}
          </button>
        )}
        {!["sons", "communs", "carte", "mode"].includes(tab) && <span className="lab-hint">{IS_TOUCH ? "Un doigt : tourner autour · deux doigts : zoom" : `Souris : tourner autour · molette : zoom · espace : lecture${tab === "animations" && GUARD_SPELLS.has(abilityId) ? " · flèches ou ZQSD : déplacer le Gardien" : ""}`}</span>}
        <span className="anim-pages">
          {message && <span className="lab-message">{message}</span>}
          <button
            disabled={!unsaved && !fxUnsaved && !marksUnsaved && !objectsUnsaved && !overlaysUnsaved && !soundsUnsaved && !commonUnsaved}
            onClick={() => void save()}
            className={unsaved || fxUnsaved || marksUnsaved || objectsUnsaved || overlaysUnsaved || soundsUnsaved || commonUnsaved ? "lab-save" : ""}
          >
            {unsaved || fxUnsaved || marksUnsaved || objectsUnsaved || overlaysUnsaved || soundsUnsaved || commonUnsaved ? "Enregistrer" : "Tout est enregistré"}
          </button>
        </span>
      </div>
      <div className="lab-body">
        {tab === "effets" && (
          <EffectList
            ids={fxIds}
            defs={fxDraft}
            selected={fxId}
            status={fxStatus}
            onSelect={setFxId}
            onNew={() => {
              const id = uniqueFxId("effet");
              setFx(id, newEffectDef());
              setFxId(id);
            }}
          />
        )}
        {tab === "sons" && <SoundList sounds={SOUNDS} edits={soundsDraft} selected={soundName} onSelect={setSoundName} uses={soundUses} />}
        {tab === "2d" && (
          <OverlayList
            ids={overlayIds}
            defs={overlaysDraft}
            selected={overlayId}
            status={overlayStatus}
            onSelect={setOverlayId}
            onNew={() => {
              const id = uniqueOverlayId("affichage");
              setOverlay(id, { ...DEFAULT_OVERLAY });
              setOverlayId(id);
            }}
          />
        )}
        {tab === "objets" && (
          <ObjectList
            ids={objectIds}
            defs={objectsDraft}
            selected={objectId}
            status={objectStatus}
            onSelect={setObjectId}
            onNew={() => {
              const id = uniqueObjectId("objet");
              setObject(id, { ...DEFAULT_OBJECT });
              setObjectId(id);
            }}
          />
        )}
        {tab === "sol" && (
          <MarkList
            ids={markIds}
            defs={marksDraft}
            selected={markId}
            status={markStatus}
            onSelect={setMarkId}
            onNew={() => {
              const id = uniqueMarkId("marque");
              setMark(id, { ...DEFAULT_MARK });
              setMarkId(id);
            }}
          />
        )}
        {tab === "animations" && (
          <div className="lab-abilities">
            {ids.map((id) => {
              const state = status(classId, id);
              const cast = castTimeOf(id);
              return (
                <button
                  key={id}
                  className={`lab-ability ${id === abilityId ? "lab-ability-selected" : ""} ${isStance(set, id) ? "lab-ability-stance" : ""}`}
                  onClick={() => setAbilityId(id)}
                  title={abilityTooltip(id)}
                >
                  <span>{abilityName(id)}</span>
                  <small>
                    {cast > 0 ? `incantation ${seconds(cast)}` : "instantané"}
                    {state === "saved" && " · réglé"}
                    {state === "draft" && " · modifié"}
                  </small>
                </button>
              );
            })}
          </div>
        )}
        {tab === "sons" && (
          <div className="sound-pane">
            {SOUNDS.find((sound) => sound.name === soundName) ? (
              <SoundEditor
                sound={SOUNDS.find((sound) => sound.name === soundName)!}
                uses={soundUses.get(soundName) ?? []}
                edits={soundsDraft}
                onChange={setSoundsDraft}
                onSelect={setSoundName}
              />
            ) : (
              <p className="lab-note">Choisissez un son dans la liste.</p>
            )}
            <SoundPending catalog={SOUNDS} saved={soundsSaved} draft={soundsDraft} />
          </div>
        )}
        {tab === "communs" && (
          <CommonSoundsPane
            choices={commonDraft}
            saved={commonSaved ?? {}}
            onChange={setCommonDraft}
            soundChoices={soundChoices}
            soundLabel={soundLabel}
            soundDuration={soundDuration}
            isSynthSound={isSynthSound}
          />
        )}
        {tab === "carte" && <MapEditor />}
        {tab === "mode" && <GameModeLab />}
        {/* La scène reste montée (son moteur), cachée sur les onglets des sons et de la carte. */}
        <div className="anim-stage" style={tab === "sons" || tab === "communs" || tab === "carte" || tab === "mode" ? { display: "none" } : undefined}>
          <canvas ref={canvasRef} className="anim-canvas" />
          <div ref={labelsRef} className="anim-labels">
            <span className="lab-fx-tag" style={{ display: "none" }} />
            <span className="lab-fx-tag" style={{ display: "none" }} />
          </div>
          <div ref={castBarRef} className="lab-castbar" style={{ visibility: "hidden" }}>
            <div />
            <span>{abilityName(abilityId)}</span>
          </div>
          {!instance && !error && <div className="lab-loading">Chargement des animations…</div>}
          {error && <div className="anim-error">{error}</div>}
        </div>
        {tab === "retouche" && (
          <RetouchPanel
            classId={classId}
            camp={camp}
            campNames={CAMP_NAMES}
            setClass={changeClass}
            session={retouchSession}
            instance={instance}
            model={retouchModel}
            setModel={setRetouchModel}
            edits={edits}
            setEdits={setEdits}
            unsaved={editsUnsaved}
            onSave={() => void saveEdits()}
          />
        )}
        {tab === "apparence" && (
          <AppearancePanel
            classId={classId}
            camp={camp}
            setCamp={setCamp}
            file={appearances}
            onChange={setAppearances}
            unsaved={appearancesUnsaved}
            onSave={() => void saveAppearances()}
            abilities={abilityButtons}
            zoom={zoom}
          />
        )}
        {tab === "placement" && (
          <PlacementPanel
            selection={placement}
            setSelection={setPlacement}
            file={appearances}
            onChange={setAppearances}
            unsaved={appearancesUnsaved}
            onSave={() => void saveAppearances()}
            scene={stage?.babylonScene ?? null}
            node={placementNode}
            reload={() => setReloads((n) => n + 1)}
            abilities={abilityButtons}
            zoom={zoom}
            classId={classId}
            camp={camp}
            setCamp={setCamp}
            base={placedAppearance}
          />
        )}
        {tab === "2d" && overlayDefShown && (
          <div className="fx-side">
            <RequestsPanel
              kind="2d"
              requests={requests}
              selectedLabel={overlayDefShown.label}
              onSend={(prompt, variant) => void sendRequest(prompt, variant, "2d")}
            />
            <OverlayEditor
              id={overlayId}
              def={overlayDefShown}
              onChange={(def) => setOverlay(overlayId, def)}
              anchor={overlayAnchor}
              onAnchor={setOverlayAnchor}
              canRevert={
                overlayStatus(overlayId) === "draft" ||
                (overlayStatus(overlayId) === "new" && saved !== null && !effectUses(draft, overlayId, "overlay").length)
              }
              onRevert={() => setOverlay(overlayId, overlaysSaved?.[overlayId] ?? null)}
              canBackToStart={overlayId in BUILTIN_OVERLAYS && overlayId in overlaysDraft}
              onBackToStart={() => setOverlay(overlayId, null)}
              onDuplicate={() => {
                const id = uniqueOverlayId(overlayId.replace(/\d+$/, ""));
                setOverlay(id, { ...overlayDefShown, label: `${overlayDefShown.label} (copie)` });
                setOverlayId(id);
              }}
              canDelete={!(overlayId in BUILTIN_OVERLAYS)}
              onDelete={() => setOverlay(overlayId, null)}
              usedBy={saved === null ? ["chargement des réglages…"] : effectUses(draft, overlayId, "overlay")}
            />
          </div>
        )}
        {tab === "objets" && objectDefShown && (
          <div className="fx-side">
            <RequestsPanel
              kind="objet"
              requests={requests}
              selectedLabel={objectDefShown.label}
              onSend={(prompt, variant) => void sendRequest(prompt, variant, "objet")}
            />
            <ObjectEditor
              id={objectId}
              def={objectDefShown}
              onChange={(def) => setObject(objectId, def)}
              anchor={objectAnchor}
              onAnchor={setObjectAnchor}
              canRevert={
                objectStatus(objectId) === "draft" || (objectStatus(objectId) === "new" && saved !== null && !effectUses(draft, objectId, "object").length)
              }
              onRevert={() => setObject(objectId, objectsSaved?.[objectId] ?? null)}
              canBackToStart={objectId in BUILTIN_OBJECTS && objectId in objectsDraft}
              onBackToStart={() => setObject(objectId, null)}
              onDuplicate={() => {
                const id = uniqueObjectId(objectId.replace(/\d+$/, ""));
                setObject(id, { ...objectDefShown, label: `${objectDefShown.label} (copie)` });
                setObjectId(id);
              }}
              canDelete={!(objectId in BUILTIN_OBJECTS)}
              onDelete={() => setObject(objectId, null)}
              usedBy={saved === null ? ["chargement des réglages…"] : effectUses(draft, objectId, "object")}
            />
          </div>
        )}
        {tab === "sol" && markDef && (
          <div className="fx-side">
            <RequestsPanel
              kind="sol"
              requests={requests}
              selectedLabel={markDef.label}
              onSend={(prompt, variant) => void sendRequest(prompt, variant, "sol")}
            />
            <MarkEditor
              id={markId}
              def={markDef}
              onChange={(def) => setMark(markId, def)}
              canRevert={markStatus(markId) === "draft" || (markStatus(markId) === "new" && saved !== null && !effectUses(draft, markId, "ground").length)}
              onRevert={() => setMark(markId, marksSaved?.[markId] ?? null)}
              canBackToStart={markId in BUILTIN_MARKS && markId in marksDraft}
              onBackToStart={() => setMark(markId, null)}
              onDuplicate={() => {
                const id = uniqueMarkId(markId.replace(/\d+$/, ""));
                setMark(id, { ...markDef, label: `${markDef.label} (copie)` });
                setMarkId(id);
              }}
              canDelete={!(markId in BUILTIN_MARKS)}
              onDelete={() => setMark(markId, null)}
              usedBy={saved === null ? ["chargement des réglages…"] : effectUses(draft, markId, "ground")}
            />
          </div>
        )}
        {tab === "effets" && fxDef && (
          <div className="fx-side">
            <RequestsPanel requests={requests} selectedLabel={fxDef.label} onSend={(prompt, variant) => void sendRequest(prompt, variant)} />
            <EffectEditor
              id={fxId}
              def={fxDef}
              onChange={(def) => setFx(fxId, def)}
              anchor={fxAnchor}
              onAnchor={setFxAnchor}
              compare={fxCompare}
              onCompare={setFxCompare}
              canCompare={fxId in BUILTIN_DEFS}
              canRevert={fxStatus(fxId) === "draft" || (fxStatus(fxId) === "new" && saved !== null && !effectUses(draft, fxId).length)}
              onRevert={() => setFx(fxId, fxSaved?.[fxId] ?? null)}
              canBackToCode={fxId in BUILTIN_DEFS && fxId in fxDraft}
              onBackToCode={() => setFx(fxId, null)}
              onDuplicate={() => {
                const id = uniqueFxId(fxId.replace(/\d+$/, ""));
                setFx(id, { ...fxDef, label: `${fxDef.label} (copie)` });
                setFxId(id);
              }}
              canDelete={!(fxId in BUILTIN_DEFS)}
              usedBy={saved === null ? ["chargement des réglages…"] : effectUses(draft, fxId)}
              onDelete={() => setFx(fxId, null)}
            />
          </div>
        )}
      </div>
      {tab === "animations" && (
        <div className="lab-panel">
          {shootsBolts(classId) && (
            <div className="lab-moments">
              <span>Trait de base :</span>
              <button onClick={() => (rest(), stageRef.current?.playBolt(false))}>▶ Cible devant</button>
              <button onClick={() => (rest(), stageRef.current?.playBolt(true))}>▶ Cible derrière</button>
              <label>
                <input
                  type="checkbox"
                  checked={boltRunning}
                  onChange={(event) => {
                    setBoltRunning(event.target.checked);
                    if (stageRef.current) stageRef.current.boltRunning = event.target.checked;
                  }}
                />{" "}
                En courant
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={boltSlow}
                  onChange={(event) => {
                    setBoltSlow(event.target.checked);
                    stageRef.current?.setBoltSlow(event.target.checked);
                  }}
                />{" "}
                Ralenti ×4
              </label>
            </div>
          )}
          {entry ? (
            <>
              <div className="lab-moments">
                <button className="lab-play" onClick={togglePlay}>
                  {playing ? "⏸ Pause" : "▶ Jouer comme en jeu"}
                </button>
                <span className="lab-tabs">
                  {moments.map((m) => (
                    <button key={m} className={m === shownMoment ? "lab-tab-active" : ""} onClick={() => setMoment(m)}>
                      {m === "projectile" && !(entry.projectile ? entry.projectile.enabled : isProjectile(abilityId)) ? "Trajet (aucun)" : momentLabel(m, abilityId)}
                      {m !== "caster" && entry[m] !== undefined && " ●"}
                    </button>
                  ))}
                </span>
                {shownMoment !== "caster" && !targetsSelf(abilityId) && (
                  <>
                    <label>
                      Cible
                      <select value={targetClass} onChange={(e) => setTargetClass(e.target.value as ClassId)}>
                        {CLASS_LIST.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="lab-rate">
                      Distance {distance.toFixed(0)} m
                      <input type="range" min={2} max={30} step={1} value={distance} onChange={(e) => setDistance(Number(e.target.value))} />
                    </label>
                  </>
                )}
              </div>
              {shownMoment === "caster" && stance ? (
                <p className="lab-note">
                  {abilityName(abilityId)} est jouée par une posture tenue pendant tout l'effet (voir stances dans characterAssets.ts) : son
                  geste ne se règle pas ici, mais ses autres moments oui.
                </p>
              ) : shownMoment === "caster" ? (
                <>
                  <div className="lab-controls">
                    <input type="search" placeholder="Filtrer les animations" value={filter} onChange={(e) => setFilter(e.target.value)} />
                    <label>
                      Ajouter
                      <select value="" onChange={(e) => addClip(e.target.value)}>
                        <option value="">— une animation à la suite —</option>
                        {animations.map((name) => (
                          <option key={name} value={name}>
                            {name}
                            {IN_GAME.has(name) ? " ✓" : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button disabled={sameEntry(tuned, savedEntry)} onClick={revert} title="Revenir au réglage enregistré">
                      Annuler les modifications
                    </button>
                    <button
                      disabled={!tuned}
                      onClick={resetGesture}
                      title="Le geste reprend le calage prévu dans le code (les moments de la cible sont gardés)"
                    >
                      Revenir au calage du code
                    </button>
                    <select value="" disabled={!entry} onChange={(e) => duplicateTo(e.target.value)} title="Copier tout ce réglage vers une autre compétence">
                      <option value="">Dupliquer vers…</option>
                      {CLASS_LIST.map((cls) => (
                        <optgroup key={cls.id} label={cls.name}>
                          {abilityIds(cls.id, CLASS_ANIMATIONS[cls.id] ?? null)
                            .filter((id) => cls.id !== classId || id !== abilityId)
                            .map((id) => (
                              <option key={id} value={`${cls.id}/${id}`}>
                                {abilityName(id)}
                                {draft[cls.id]?.[id] ? " (réglée)" : ""}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                  <SequenceTimeline
                    axis={casterAxis}
                    castTime={castTime}
                    entry={entry}
                    selected={clipShown}
                    onSelect={setSelectedClip}
                    playheadRef={playheadRef}
                    onScrub={scrub}
                  />
                  {currentClip ? (
                    <div className="lab-clip">
                      <div className="lab-controls">
                        <label>
                          Animation {clipShown + 1}
                          <select value={currentClip.animation} onChange={(e) => chooseClipAnimation(clipShown, e.target.value)}>
                            {animations.map((name) => (
                              <option key={name} value={name}>
                                {name}
                                {IN_GAME.has(name) ? " ✓" : ""}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="lab-rate">
                          Vitesse ×{currentClip.rate.toFixed(2).replace(".", ",")}
                          <input
                            type="range"
                            min={MIN_RATE}
                            max={MAX_RATE}
                            step={0.01}
                            value={currentClip.rate}
                            onChange={(e) => setClip(clipShown, { rate: Number(e.target.value) })}
                          />
                        </label>
                        <button disabled={clipShown === 0} onClick={() => moveClip(clipShown, -1)} title="Jouer plus tôt">
                          ←
                        </button>
                        <button disabled={clipShown >= entry.clips.length - 1} onClick={() => moveClip(clipShown, 1)} title="Jouer plus tard">
                          →
                        </button>
                        <button onClick={() => removeClip(clipShown)} title="Retirer cette animation du geste">
                          Retirer
                        </button>
                      </div>
                      <span className="lab-hint">
                        Portion jouée de « {currentClip.animation} » : {seconds(clipDuration(currentClip))} à l'écran, de{" "}
                        {seconds(clipOffset)} à {seconds(clipOffset + clipDuration(currentClip))}
                      </span>
                      <ClipTimeline
                        length={clipLength(currentClip.animation)}
                        clip={currentClip}
                        playheadRef={clipHeadRef}
                        onChange={(next) => setClip(clipShown, { start: next.start, end: next.end })}
                        onScrub={(clipTime, shown) =>
                          // Portion en cours de glisser (shown), bornée juste avant sa fin : clipAt exclut la fin.
                          scrub(Math.min(clipOffset + (clipTime - shown.start) / shown.rate, clipOffset + clipDuration(shown) - 1e-3))
                        }
                      />
                    </div>
                  ) : (
                    <p className="lab-note">Aucune animation : le geste n'a que des effets. Ajoutez une animation pour en jouer une.</p>
                  )}
                  <EffectsPanel
                    kind="caster"
                    codeSounds={codeSoundTracks(abilityId, "cast", castTimeOf(abilityId))}
                    length={casterAxis}
                    bounds={[0, casterAxis]}
                    addSpan={[0, castTime > 0 ? castTime : Math.max(0.5, sequenceLength(entry))]}
                    effects={entry.effects ?? []}
                    selected={selectedEffect}
                    onSelect={setSelectedEffect}
                    cursor={cursor}
                    playing={playing}
                    onChange={(effects) => update({ ...entry, effects })}
                    onScrub={scrub}
                    onEdit={editElement}
                  />
                  <div className="lab-summary">
                    {entry.clips.length} animation{entry.clips.length > 1 ? "s" : ""} : {seconds(sequenceLength(entry))} à l'écran
                    {castTime > 0 && <> · départ du sort à {seconds(castTime)} (fin de l'incantation)</>}
                    {!tuned && " · calage actuel du code (pas encore réglé)"}
                  </div>
                </>
              ) : entry[shownMoment] === undefined ? (
                <div className="lab-moment-empty">
                  <p className="lab-note">{momentCodeNote(shownMoment, abilityId)}</p>
                  <button
                    className="lab-save"
                    onClick={() => {
                      // Le moment part des effets du code, convertis.
                      const effects = codeOf(shownMoment, abilityId).effects;
                      if (shownMoment === "projectile") updateMoment({ projectile: codeProjectile(abilityId) });
                      else updateMoment(shownMoment === "impact" ? { impact: { effects } } : shownMoment === "status" ? { status: effects } : { zone: effects });
                    }}
                  >
                    Régler ce moment
                  </button>
                </div>
              ) : (
                <>
                  <div className="lab-controls">
                    {shownMoment === "projectile" && entry.projectile && (
                      <ProjectileControls projectile={entry.projectile} onChange={setProjectile} />
                    )}
                    {shownMoment === "impact" && (
                      <>
                        <label>
                          Réaction de la cible
                          <select value={reaction?.animation ?? ""} onChange={(e) => chooseReaction(e.target.value)}>
                            <option value="">Aucune (réaction du jeu aux coups)</option>
                            {reactionAnimations.map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <input type="search" placeholder="Filtrer les animations" value={reactionFilter} onChange={(e) => setReactionFilter(e.target.value)} />
                        {reaction && (
                          <label className="lab-rate">
                            Vitesse ×{reaction.rate.toFixed(2).replace(".", ",")}
                            <input
                              type="range"
                              min={MIN_RATE}
                              max={MAX_RATE}
                              step={0.01}
                              value={reaction.rate}
                              onChange={(e) => setReaction({ ...reaction, rate: Number(e.target.value) })}
                            />
                          </label>
                        )}
                      </>
                    )}
                    {shownMoment === "status" && (
                      <label className="lab-rate" title="Durée de l'état dans la lecture comme en jeu (en jeu : celle de l'état)">
                        État montré pendant {seconds(statusShown)}
                        <input type="range" min={1} max={15} step={0.5} value={statusShown} onChange={(e) => setStatusShown(Number(e.target.value))} />
                      </label>
                    )}
                    <button
                      onClick={() => updateMoment({ [shownMoment]: undefined })}
                      title={shownMoment === "status" ? "Retirer les effets réglés de l'état" : "Retirer ce réglage : le jeu reprend les visuels prévus dans le code"}
                    >
                      {shownMoment === "status" ? "Retirer les effets de l'état" : "Revenir aux visuels du code"}
                    </button>
                    <span className="lab-hint">{momentHint(shownMoment, abilityId)}</span>
                  </div>
                  {momentExtrasNote(shownMoment, abilityId) && <p className="lab-note lab-extras">{momentExtrasNote(shownMoment, abilityId)}</p>}
                  {shownMoment === "impact" && reaction && (
                    <div className="lab-reaction">
                      <span className="lab-hint">Portion jouée de « {reaction.animation} »</span>
                      <ClipTimeline
                        length={reactionLength}
                        clip={reaction}
                        playheadRef={reactionHeadRef}
                        onChange={(next) => setReaction({ animation: next.animation, start: next.start, rate: next.rate, end: next.end })}
                        onScrub={(clipTime, shown) => scrub((clipTime - shown.start) / shown.rate)}
                      />
                    </div>
                  )}
                  {(shownMoment !== "projectile" || entry.projectile?.enabled) && (
                  <div className="lab-timeline lab-moment-axis">
                    <MomentAxis
                      length={momentAxis}
                      playheadRef={playheadRef}
                      onScrub={scrub}
                      spans={[
                        ...(shownMoment === "impact" && reaction
                          ? [{ label: "Réaction", start: 0, end: (reaction.end - reaction.start) / reaction.rate }]
                          : []),
                        ...(shownMoment === "zone" ? [{ label: "Disque de portée", start: 0, end: AREA_DURATION }] : []),
                        ...(shownMoment === "status" ? [{ label: `État (montré ${seconds(statusShown)})`, start: 0, end: statusShown }] : []),
                      ]}
                    />
                  </div>
                  )}
                  {(shownMoment !== "projectile" || entry.projectile?.enabled) && (
                  <EffectsPanel
                    kind={shownMoment}
                    codeSounds={shownMoment === "impact" ? codeSoundTracks(abilityId, "impact", 0) : undefined}
                    length={momentAxis}
                    bounds={[0, momentAxis]}
                    addSpan={[0, shownMoment === "status" ? statusShown : shownMoment === "projectile" ? flightTime(abilityId, LAB_GAP) : 0.6]}
                    effects={(shownMoment === "impact" ? entry.impact?.effects : shownMoment === "projectile" ? entry.projectile?.effects : entry[shownMoment]) ?? []}
                    selected={selectedEffect}
                    onSelect={setSelectedEffect}
                    cursor={cursor}
                    playing={playing}
                    onChange={setMomentEffects}
                    onScrub={scrub}
                    onEdit={editElement}
                  />
                  )}
                </>
              )}
            </>
          ) : (
            <p className="lab-note">Chargement…</p>
          )}
        </div>
      )}
    </div>
  );
}

type Drag = "move" | "start" | "end" | "scrub";

// Portion jouée d'une animation (réaction de la cible, ou une animation du geste du lanceur) : la fenêtre de start à
// end, sur toute la longueur de l'animation. Les temps sont en secondes dans l'animation. onScrub reçoit aussi la
// portion telle qu'elle est à cet instant (déjà modifiée pendant un glisser, avant que le parent ne la renvoie).
function ClipTimeline(props: {
  length: number;
  clip: TargetReaction;
  playheadRef: RefObject<HTMLDivElement | null>;
  onChange: (clip: TargetReaction) => void;
  onScrub: (time: number, clip: TargetReaction) => void;
}) {
  const { length, clip, playheadRef, onChange, onScrub } = props;
  const axis = Math.max(length, 1e-3);
  const trackRef = useRef<HTMLDivElement>(null);
  const percent = (time: number) => `${(time / axis) * 100}%`;
  const snap = (time: number) => Math.round(time / SNAP) * SNAP;

  const begin = (kind: Drag, event: ReactPointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const track = trackRef.current;
    if (!track) return;
    const { width, left } = track.getBoundingClientRect();
    const x0 = event.clientX;
    const c0 = clip;
    const apply = (clientX: number) => {
      const d = snap(((clientX - x0) / width) * axis);
      if (kind === "scrub") {
        onScrub(Math.min(length, snap(((clientX - left) / width) * axis)), c0);
        return;
      }
      let next: TargetReaction;
      if (kind === "move") {
        const shift = Math.max(-c0.start, Math.min(length - c0.end, d));
        next = { ...c0, start: c0.start + shift, end: c0.end + shift };
      } else if (kind === "start") {
        next = { ...c0, start: Math.max(0, Math.min(c0.end - SNAP, c0.start + d)) };
      } else {
        next = { ...c0, end: Math.max(c0.start + SNAP, Math.min(length, c0.end + d)) };
      }
      onChange(next);
      // La pose montrée suit le bord déplacé, ou le pointeur quand on glisse toute la fenêtre.
      const pointer = snap(((clientX - left) / width) * axis);
      onScrub(Math.min(length, kind === "end" ? next.end : kind === "move" ? pointer : next.start), next);
    };
    if (kind === "scrub") apply(event.clientX);
    if (kind === "move") onScrub(Math.min(length, snap(((event.clientX - left) / width) * axis)), c0);
    const move = (e: PointerEvent) => apply(e.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div className="lab-timeline">
      <div ref={trackRef} className="lab-track" onPointerDown={(e) => begin("scrub", e)}>
        {ticksOf(axis, percent)}
        <div
          className="lab-range lab-range-cast"
          style={{ left: percent(clip.start), width: percent(clip.end - clip.start) }}
          onPointerDown={(e) => begin("move", e)}
          title="Portion jouée : glisser pour la déplacer"
        >
          <div className="lab-handle lab-handle-left" onPointerDown={(e) => begin("start", e)} title="Début" />
          <div className="lab-handle lab-handle-right" onPointerDown={(e) => begin("end", e)} title="Fin" />
        </div>
        <div ref={playheadRef} className="lab-playhead" data-length={axis} />
      </div>
    </div>
  );
}

// Graduations d'une timeline (tous les quarts de seconde, chiffrées à chaque seconde).
function ticksOf(axis: number, percent: (time: number) => string) {
  const ticks = [];
  for (let t = 0; t <= axis + 1e-6; t += 0.25) {
    const whole = Math.abs(t - Math.round(t)) < 1e-6;
    ticks.push(
      <div key={t} className={`lab-tick ${whole ? "lab-tick-major" : ""}`} style={{ left: percent(t) }}>
        {whole && <span>{t} s</span>}
      </div>,
    );
  }
  return ticks;
}

// Geste du lanceur en secondes réelles : ses animations bout à bout (cliquer pour en choisir une), le départ du sort
// (fin de l'incantation) et ce qui suit.
function SequenceTimeline(props: {
  axis: number;
  castTime: number;
  entry: AbilityAnimation;
  selected: number;
  onSelect: (index: number) => void;
  playheadRef: RefObject<HTMLDivElement | null>;
  onScrub: (time: number) => void;
}) {
  const { axis, castTime, entry, selected, onSelect, playheadRef, onScrub } = props;
  const trackRef = useRef<HTMLDivElement>(null);
  const percent = (time: number) => `${(time / Math.max(axis, 1e-3)) * 100}%`;
  const snap = (time: number) => Math.round(time / SNAP) * SNAP;
  const scrubAt = (clientX: number) => {
    const track = trackRef.current;
    if (!track) return;
    const { width, left } = track.getBoundingClientRect();
    onScrub(Math.max(0, Math.min(axis, snap(((clientX - left) / width) * axis))));
  };
  const begin = (event: ReactPointerEvent) => {
    event.preventDefault();
    scrubAt(event.clientX);
    const move = (e: PointerEvent) => scrubAt(e.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  let offset = 0;
  const blocks = entry.clips.map((clip, index) => {
    const start = offset;
    const duration = clipDuration(clip);
    offset += duration;
    return (
      <div
        key={index}
        className={`lab-range lab-range-clip ${index === selected ? "lab-range-selected" : ""}`}
        style={{ left: percent(start), width: percent(duration) }}
        onPointerDown={(e) => {
          e.stopPropagation();
          onSelect(index);
          begin(e);
        }}
        title={`${clip.animation} : ${seconds(duration)} à l'écran (×${clip.rate.toFixed(2).replace(".", ",")})`}
      >
        <span>{clip.animation}</span>
      </div>
    );
  });
  return (
    <div className="lab-timeline">
      <div ref={trackRef} className="lab-track" onPointerDown={begin}>
        {ticksOf(axis, percent)}
        {castTime > 0 && (
          <div className="lab-range lab-range-casting" style={{ left: 0, width: percent(castTime) }} title="Incantation">
            <span>Incantation {seconds(castTime)}</span>
          </div>
        )}
        {blocks}
        <div className="lab-release" style={{ left: percent(castTime) }} title="Départ du sort" />
        <div ref={playheadRef} className="lab-playhead" data-length={axis} />
      </div>
    </div>
  );
}

const PATHS: Record<ProjectilePath, string> = {
  straight: "En ligne droite",
  arc: "En cloche",
  spiral: "En vrille",
  wave: "En ondulant",
  zigzag: "En zigzag",
  curve: "En courbe (part sur le côté)",
};
const HEIGHT_LABELS: Partial<Record<ProjectilePath, string>> = {
  arc: "Hauteur de la cloche",
  spiral: "Rayon de la vrille",
  wave: "Amplitude",
  zigzag: "Amplitude",
  curve: "Écart sur le côté (négatif : à gauche)",
};
const TURNS_LABELS: Partial<Record<ProjectilePath, string>> = { spiral: "Tours", wave: "Ondulations", zigzag: "Cassures" };

// Réglages du trajet : projectile ou pas, forme du trajet, vitesse, départ et arrivée.
function ProjectileControls(props: { projectile: ProjectileVisual; onChange: (patch: Partial<ProjectileVisual>) => void }) {
  const { projectile: p, onChange } = props;
  const anchors = Object.entries(EFFECT_ANCHORS);
  return (
    <>
      <label className="lab-check" title="Sans projectile, l'impact est immédiat (dégâts directs, débuff)">
        <input type="checkbox" checked={p.enabled} onChange={(e) => onChange({ enabled: e.target.checked })} />
        Projectile
      </label>
      {!p.enabled ? (
        <span className="lab-hint">Pas de projectile : l'impact a lieu au départ du sort.</span>
      ) : (
        <>
          <label>
            Trajet
            <select
              value={p.path}
              // Une hauteur négative n'a de sens que pour la courbe (de l'autre côté).
              onChange={(e) => onChange({ path: e.target.value as ProjectilePath, height: e.target.value === "curve" ? p.height : Math.abs(p.height) })}
            >
              {Object.entries(PATHS).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {HEIGHT_LABELS[p.path] && (
            <label className="lab-rate">
              {HEIGHT_LABELS[p.path]} {p.height.toFixed(2).replace(".", ",")} m
              <input type="range" min={p.path === "curve" ? -6 : 0} max={6} step={0.05} value={p.height} onChange={(e) => onChange({ height: Number(e.target.value) })} />
            </label>
          )}
          {TURNS_LABELS[p.path] && (
            <label className="lab-rate">
              {TURNS_LABELS[p.path]} {p.turns}
              <input type="range" min={1} max={12} step={1} value={p.turns} onChange={(e) => onChange({ turns: Number(e.target.value) })} />
            </label>
          )}
          <label>
            Vitesse
            <select value={p.speed} onChange={(e) => onChange({ speed: e.target.value as ProjectileVisual["speed"] })}>
              <option value="constant">Constante</option>
              <option value="accelerate">Accélère</option>
              <option value="decelerate">Ralentit</option>
            </select>
          </label>
          <label>
            Part de
            <select
              value={p.from}
              // Le milieu du corps (pieds + 1,1 m) n'a de sens que depuis les pieds.
              onChange={(e) => onChange({ from: e.target.value as EffectAnchor, fromOffset: e.target.value === "feet" ? [0, 1.1, 0] : [0, 0, 0] })}
            >
              {anchors.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                  {id === "feet" && p.from === "feet" && p.fromOffset[1] ? ` (+${p.fromOffset[1].toFixed(1).replace(".", ",")} m)` : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Arrive sur la cible
            <select value={p.to} onChange={(e) => onChange({ to: e.target.value as EffectAnchor })}>
              {anchors.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="lab-check" title="Les objets 3D du projectile pointent (leur profondeur) dans le sens du trajet">
            <input type="checkbox" checked={p.align} onChange={(e) => onChange({ align: e.target.checked })} />
            Objets dans le sens du trajet
          </label>
        </>
      )}
    </>
  );
}

// Axe du temps d'un moment de la cible (secondes depuis son début) : un clic ou un glissement montre la pose et
// les effets à cet instant ; repères (réaction, disque de portée, état) en bandes grisées.
function MomentAxis(props: {
  length: number;
  playheadRef: RefObject<HTMLDivElement | null>;
  onScrub: (time: number) => void;
  spans: { label: string; start: number; end: number }[];
}) {
  const { length, playheadRef, onScrub, spans } = props;
  const trackRef = useRef<HTMLDivElement>(null);
  const percent = (time: number) => `${(Math.min(time, length) / Math.max(length, 1e-3)) * 100}%`;
  // Axe court (le trajet, 0,3 s) : repères tous les 0,05 s, chiffrés tous les 0,1 s.
  const short = length < 1;
  const step = short ? 0.05 : 0.25;
  const ticks = [];
  for (let i = 0; i * step <= length + 1e-6; i++) {
    const t = i * step;
    const major = short ? i % 2 === 0 : Math.abs(t - Math.round(t)) < 1e-6;
    ticks.push(
      <div key={i} className={`lab-tick ${major ? "lab-tick-major" : ""}`} style={{ left: percent(t) }}>
        {major && <span>{short ? seconds(t) : `${t} s`}</span>}
      </div>,
    );
  }
  return (
    <div ref={trackRef} className="lab-track" onPointerDown={(e) => dragOnTrack(e, trackRef.current, length, (_d, at) => onScrub(at))}>
      {ticks}
      {spans.map((span) => (
        <div key={span.label} className="lab-range lab-range-after" style={{ left: percent(span.start), width: percent(span.end - span.start) }}>
          <span>{span.label}</span>
        </div>
      ))}
      <div ref={playheadRef} className="lab-playhead" data-length={length} />
    </div>
  );
}

// Déplacement à la souris sur une piste : delta et position du pointeur, en secondes d'animation.
function dragOnTrack(event: ReactPointerEvent, track: HTMLElement | null, length: number, onMove: (delta: number, at: number) => void) {
  event.preventDefault();
  event.stopPropagation();
  if (!track) return;
  const { left, width } = track.getBoundingClientRect();
  const x0 = event.clientX;
  const snap = (time: number) => Math.round(time / SNAP) * SNAP;
  const move = (e: PointerEvent) => onMove(snap(((e.clientX - x0) / width) * length), snap(((e.clientX - left) / width) * length));
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  // Un simple clic agit déjà (pose montrée à l'endroit cliqué ou au début de l'effet).
  onMove(0, snap(((event.clientX - left) / width) * length));
}

// Effet proposé à l'ajout, selon le moment.
const DEFAULT_RECIPES: Record<Moment, string> = { caster: "fireCharge", projectile: "fireTrail", impact: "fireBurst", status: "mezHalo", zone: "frostField" };
const DEFAULT_MARKS: Record<Moment, string> = { caster: "arcaneRunes", projectile: "frostCircle", impact: "fireCracks", status: "frostCircle", zone: "frostCircle" };
const DEFAULT_OBJECTS: Record<Moment, string> = { caster: "pulseSphere", projectile: "orb", impact: "slash", status: "iceCrystals", zone: "frostRing" };
const DEFAULT_OVERLAYS: Record<Moment, string> = { caster: "notes", projectile: "stunStars", impact: "question", status: "zzz", zone: "notes" };

// Sons proposés sur une piste : ceux du jeu (groupes enregistrés et sons rétro), puis le catalogue par pack (une piste
// découpée y est remplacée par ses morceaux).
const GAME_TRACK_SOUNDS = [
  ...Object.entries(samples.groups).map(([id, group]) => ({ id: `${GAME_SOUND}${id}`, label: `${group.label} (${id})` })),
  ...Object.entries(SYNTH_SOUNDS).map(([id, sound]) => ({ id: `${GAME_SOUND}${id}`, label: `${sound.label} (rétro)` })),
];
const CATALOG_PACKS = [...new Set(SOUNDS.map((sound) => sound.pack))].sort((a, b) => a.localeCompare(b));

const GAME_SOUNDS_GROUP = "Sons du jeu";

// library: only this group ("Sons du jeu" or a pack of the catalogue), all of them when empty. The sound of the track
// stays listed whatever the filters.
function soundChoices(filter: string, current: string, library = ""): { group: string; options: { id: string; label: string }[] }[] {
  const text = filter.trim().toLowerCase();
  const keep = (option: { id: string; label: string }) => !text || option.label.toLowerCase().includes(text) || option.id === current;
  const groups = [{ group: GAME_SOUNDS_GROUP, options: GAME_TRACK_SOUNDS.filter(keep) }];
  for (const pack of CATALOG_PACKS) {
    const options = SOUNDS.filter((sound) => sound.pack === pack && !sound.split)
      .map((sound) => ({ id: sound.name, label: sound.name }))
      .filter(keep);
    if (options.length) groups.push({ group: pack, options });
  }
  return groups
    .map((group) => (!library || group.group === library ? group : { ...group, options: group.options.filter((option) => option.id === current) }))
    .filter((group) => group.options.length);
}

function soundLabel(recipe: string): string {
  if (recipe.startsWith(GAME_SOUND)) return GAME_TRACK_SOUNDS.find((sound) => sound.id === recipe)?.label ?? recipe;
  return recipe;
}

// Son rétro (généré) : ni vitesse ni boucle.
function isSynthSound(recipe: string): boolean {
  return recipe.startsWith(GAME_SOUND) && recipe.slice(GAME_SOUND.length) in SYNTH_SOUNDS;
}

// Durée d'un son (secondes), pour la longueur de sa barre (qui le coupe) ; 2 s si inconnue (sons du jeu).
function soundDuration(recipe: string): number {
  return SOUNDS.find((sound) => sound.name === recipe)?.duration ?? 2;
}

// Nom d'un effet sur sa barre : ◎ marque au sol, ◆ objet 3D, ✦ affichage 2D, ♪ son.
function effectLabel(effect: AnimationEffect): string {
  if (effect.type === "ground") return `◎ ${groundMarkLabel(effect.recipe)}`;
  if (effect.type === "object") return `◆ ${objectLabel(effect.recipe)}`;
  if (effect.type === "overlay") return `✦ ${overlayLabel(effect.recipe)}`;
  if (effect.type === "sound") return `♪ ${soundLabel(effect.recipe)}`;
  return particleEffectLabel(effect.recipe);
}

// Réglage du décalage d'un effet (mètres) : un double-clic remet à zéro.
const OFFSETS: { label: string; min: number; max: number }[] = [
  { label: "Gauche ← → droite", min: -1.5, max: 1.5 },
  { label: "Bas ↓ ↑ haut", min: -1.5, max: 2.5 },
  { label: "Arrière ← → avant", min: -1.5, max: 1.5 },
];

// Piste des effets à particules (une ligne par effet, à glisser comme la fenêtre d'incantation) et réglages de
// l'effet sélectionné.
function EffectsPanel(props: {
  // Moment réglé : le geste du lanceur, ou un moment de la cible (l'état ajoute « jusqu'à la fin de l'état », la
  // zone « à la taille de la zone » et n'a pas d'accroche).
  kind: Moment;
  length: number;
  // Portion où les effets peuvent se placer, et place d'un effet ajouté.
  bounds: [number, number];
  addSpan: [number, number];
  effects: AnimationEffect[];
  // Sons du code du moment (départ du sort pour le geste, arrivée pour l'impact), à reprendre en pistes.
  codeSounds?: AnimationEffect[];
  selected: number;
  onSelect: (index: number) => void;
  cursor: number;
  playing: boolean;
  onChange: (effects: AnimationEffect[]) => void;
  onScrub: (time: number) => void;
  // Ouvre l'élément (effet, marque, objet, affichage, son) dans son onglet d'édition ; null s'il n'y en a pas.
  onEdit: (effect: AnimationEffect) => (() => void) | null;
}) {
  const { kind, length, bounds, addSpan, effects, codeSounds, selected, onSelect, cursor, playing, onChange, onScrub, onEdit } = props;
  const [soundFilter, setSoundFilter] = useState("");
  const [soundLibrary, setSoundLibrary] = useState("");
  const tracks = useRef<(HTMLDivElement | null)[]>([]);
  const [selectedKey, setSelectedKey] = useState(0);
  const percent = (time: number) => `${(time / Math.max(length, 1e-3)) * 100}%`;
  const current = effects[Math.min(selected, effects.length - 1)];
  const index = effects.indexOf(current);
  const keys = current?.keys ?? [];
  const keyIndex = Math.min(selectedKey, keys.length - 1);
  const key = keys[keyIndex];
  // Ce que règlent l'accroche et les curseurs : le point clé sélectionné, ou l'effet entier s'il n'en a pas.
  const place: { anchor: EffectAnchor; offset: [number, number, number] } | undefined = key ?? current;

  const replace = (i: number, effect: AnimationEffect) => onChange(effects.map((e, j) => (j === i ? effect : e)));

  const setPlace = (anchor: EffectAnchor, offset: [number, number, number]) => {
    if (!current) return;
    if (key) replace(index, { ...current, keys: keys.map((k, j) => (j === keyIndex ? { ...k, anchor, offset } : k)) });
    else replace(index, { ...current, anchor, offset });
  };

  const begin = (i: number, part: "move" | "start" | "end", event: ReactPointerEvent) => {
    onSelect(i);
    const e0 = effects[i];
    dragOnTrack(event, tracks.current[i], length, (d, at) => {
      let next = e0;
      if (part === "move") next = shiftEffect(e0, Math.max(bounds[0] - e0.start, Math.min(d, bounds[1] - e0.end)));
      else if (part === "start")
        next = { ...e0, start: Math.max(bounds[0], Math.min(e0.keys?.[0]?.time ?? e0.end - SNAP, e0.end - SNAP, e0.start + d)) };
      else next = { ...e0, end: Math.min(bounds[1], Math.max(e0.keys?.at(-1)?.time ?? e0.start + SNAP, e0.start + SNAP, e0.end + d)) };
      if (next !== e0 || part !== "move") replace(i, next);
      // Un clic (ou un glissement) sur la barre montre la pose sous le pointeur.
      onScrub(part === "end" ? next.end : part === "start" ? next.start : at);
    });
  };

  // Point clé déplacé dans le temps, sans dépasser ses voisins ni sortir de l'effet.
  const beginKey = (i: number, k: number, event: ReactPointerEvent) => {
    onSelect(i);
    setSelectedKey(k);
    const e0 = effects[i];
    const list = e0.keys ?? [];
    const k0 = list[k];
    const min = k > 0 ? list[k - 1].time + SNAP : e0.start;
    const max = k < list.length - 1 ? list[k + 1].time - SNAP : e0.end;
    dragOnTrack(event, tracks.current[i], length, (d) => {
      const time = Math.min(max, Math.max(min, k0.time + d));
      replace(i, { ...e0, keys: list.map((kk, j) => (j === k ? { ...kk, time } : kk)) });
      onScrub(time);
    });
  };

  const add = (type?: "ground" | "object" | "overlay" | "sound") => {
    if (type === "sound") {
      const recipe = `${GAME_SOUND}spellGeneric`;
      onChange([...effects, { type, recipe, start: addSpan[0], end: addSpan[0] + soundDuration(recipe), anchor: "chest", offset: [0, 0, 0] }]);
      onSelect(effects.length);
      setSelectedKey(0);
      return;
    }
    const ground = type === "ground";
    const created: AnimationEffect = {
      ...(type && { type }),
      recipe:
        type === "ground"
          ? DEFAULT_MARKS[kind]
          : type === "object"
            ? DEFAULT_OBJECTS[kind]
            : type === "overlay"
              ? DEFAULT_OVERLAYS[kind]
              : DEFAULT_RECIPES[kind],
      start: addSpan[0],
      end: addSpan[1],
      anchor: ground || kind === "zone" ? "feet" : type === "overlay" ? "head" : kind === "caster" ? "hands" : "chest",
      offset: [0, 0, 0],
      ...(kind === "status" && { untilEnd: true }),
      ...(kind === "zone" && { fitZone: true }),
    };
    onChange([...effects, created]);
    onSelect(effects.length);
    setSelectedKey(0);
  };

  // Nouveau point clé à l'instant montré, avec l'accroche et le décalage du point clé le plus proche (ou de l'effet).
  const addKey = () => {
    if (!current) return;
    const time = Math.min(current.end, Math.max(current.start, cursor));
    const existing = keys.findIndex((k) => Math.abs(k.time - time) < SNAP / 2);
    if (existing >= 0) {
      setSelectedKey(existing);
      return;
    }
    const nearest = keys.reduce<EffectKey | null>(
      (best, k) => (!best || Math.abs(k.time - time) < Math.abs(best.time - time) ? k : best),
      null,
    );
    const source = nearest ?? current;
    const created: EffectKey = { time, anchor: source.anchor, offset: [...source.offset] };
    const list = [...keys, created].sort((a, b) => a.time - b.time);
    replace(index, { ...current, keys: list });
    setSelectedKey(list.indexOf(created));
  };

  // Sans son dernier point clé, l'effet garde la position de celui-ci.
  const removeKey = () => {
    if (!current || !key) return;
    const list = keys.filter((_, j) => j !== keyIndex);
    if (list.length) replace(index, { ...current, keys: list });
    else {
      const rest = { ...current, anchor: key.anchor, offset: key.offset };
      delete rest.keys;
      replace(index, rest);
    }
    setSelectedKey(Math.max(0, keyIndex - 1));
  };

  return (
    <div className="lab-effects">
      <div className="lab-effects-head">
        <strong>Effets</strong>
        <button onClick={() => add()}>+ Ajouter un effet</button>
        <button onClick={() => add("ground")}>+ Marque au sol</button>
        <button onClick={() => add("object")}>+ Objet 3D</button>
        <button onClick={() => add("overlay")}>+ Affichage 2D</button>
        <button onClick={() => add("sound")}>+ Son</button>
        {codeSounds && codeSounds.length > 0 && !effects.some((effect) => effect.type === "sound") && (
          <button
            onClick={() => onChange([...effects, ...codeSounds])}
            title="Ajoute en pistes les sons que le code joue à ce moment (ils ne sont plus joués autrement une fois le moment réglé)"
          >
            + Sons du code ({codeSounds.map((effect) => soundLabel(effect.recipe)).join(", ")})
          </button>
        )}
      </div>
      {effects.map((effect, i) => (
        <div
          key={i}
          ref={(el) => {
            tracks.current[i] = el;
          }}
          className="lab-effect-track"
          onPointerDown={(e) => dragOnTrack(e, tracks.current[i], length, (_d, at) => onScrub(at))}
        >
          <div className="lab-effect-portion" style={{ left: percent(bounds[0]), width: percent(bounds[1] - bounds[0]) }} />
          <div
            className={`lab-range lab-range-effect ${i === index ? "lab-range-effect-selected" : ""} ${effect.untilEnd ? "lab-range-open" : ""}`}
            style={{ left: percent(effect.start), width: percent((effect.untilEnd ? length : effect.end) - effect.start) }}
            onPointerDown={(e) => begin(i, "move", e)}
          >
            <span>
              {effectLabel(effect)}
              {effect.untilEnd && " → fin de l'état"}
            </span>
            <div className="lab-handle lab-handle-left" onPointerDown={(e) => begin(i, "start", e)} title="Début de l'effet" />
            <div className="lab-handle lab-handle-right" onPointerDown={(e) => begin(i, "end", e)} title="Fin de l'effet" />
          </div>
          {(effect.keys ?? []).map((k, j) => (
            <div
              key={j}
              className={`lab-key ${i === index && j === keyIndex ? "lab-key-selected" : ""}`}
              style={{ left: percent(k.time) }}
              onPointerDown={(e) => beginKey(i, j, e)}
              title={`Point clé à ${seconds(k.time)} : ${EFFECT_ANCHORS[k.anchor]}`}
            />
          ))}
        </div>
      ))}
      {current && place && (
        <div className="lab-controls lab-effect-controls">
          {(() => {
            const edit = onEdit(current);
            return (
              <button
                className="lab-edit"
                disabled={!edit}
                onClick={() => edit?.()}
                title={edit ? "Ouvrir dans son onglet d'édition" : "Élément du code, pas réglable dans un onglet (sons du jeu, effets du code non convertis)"}
              >
                ✎ Éditer
              </button>
            );
          })()}
          {current.type === "sound" ? (
            <>
              <select value={soundLibrary} onChange={(e) => setSoundLibrary(e.target.value)} title="Librairie de sons">
                <option value="">Toutes les librairies</option>
                {[GAME_SOUNDS_GROUP, ...CATALOG_PACKS].map((library) => (
                  <option key={library} value={library}>
                    {library}
                  </option>
                ))}
              </select>
              <input type="search" placeholder="Chercher un son" value={soundFilter} onChange={(e) => setSoundFilter(e.target.value)} />
              <label>
                Son
                <select
                  value={current.recipe}
                  onChange={(e) => replace(index, { ...current, recipe: e.target.value, end: current.loop ? current.end : current.start + soundDuration(e.target.value) })}
                >
                  {soundChoices(soundFilter, current.recipe, soundLibrary).map(({ group, options }) => (
                    <optgroup key={group} label={group}>
                      {options.map(({ id, label }) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <button
                onClick={() => void audio.playTrack(current.recipe, { volume: current.volume ?? 1, rate: current.rate ?? 1, offset: current.skip ?? 0 })}
              >
                ▶
              </button>
              <label className="lab-offset" title="Le début du son est sauté · double-clic : depuis le début">
                Commencer à {(current.skip ?? 0).toFixed(2).replace(".", ",")} s
                <input
                  type="range"
                  min={0}
                  max={Math.max(0.05, soundDuration(current.recipe) - 0.05)}
                  step={0.01}
                  value={current.skip ?? 0}
                  onChange={(e) => {
                    const offset = Number(e.target.value);
                    const next: AnimationEffect = { ...current, skip: offset };
                    // La barre d'un son coupé ne dépasse pas ce qui reste du son (sans s'allonger d'elle-même).
                    if (!current.loop && !current.full) next.end = Math.min(current.end, current.start + Math.max(0.05, soundDuration(current.recipe) - offset));
                    replace(index, next);
                  }}
                  onDoubleClick={() => {
                    const next: AnimationEffect = { ...current };
                    delete next.skip;
                    replace(index, next);
                  }}
                />
              </label>
              <label className="lab-offset" title="Double-clic : volume normal">
                Volume ×{(current.volume ?? 1).toFixed(2).replace(".", ",")}
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={current.volume ?? 1}
                  onChange={(e) => replace(index, { ...current, volume: Number(e.target.value) })}
                  onDoubleClick={() => {
                    const next: AnimationEffect = { ...current };
                    delete next.volume;
                    replace(index, next);
                  }}
                />
              </label>
              {!isSynthSound(current.recipe) && (
              <>
              <label className="lab-offset" title="Plus lent = plus grave · double-clic : vitesse normale">
                Vitesse ×{(current.rate ?? 1).toFixed(2).replace(".", ",")}
                <input
                  type="range"
                  min={0.5}
                  max={2}
                  step={0.05}
                  value={current.rate ?? 1}
                  onChange={(e) => replace(index, { ...current, rate: Number(e.target.value) })}
                  onDoubleClick={() => {
                    const next: AnimationEffect = { ...current };
                    delete next.rate;
                    replace(index, next);
                  }}
                />
              </label>
              <label title="Ce qui se passe à la fin de la barre">
                Lecture
                <select
                  value={current.loop ? "loop" : current.full ? "full" : "cut"}
                  onChange={(e) => {
                    const next: AnimationEffect = { ...current };
                    delete next.loop;
                    delete next.full;
                    if (e.target.value === "loop") next.loop = true;
                    if (e.target.value === "full") next.full = true;
                    replace(index, next);
                  }}
                >
                  <option value="cut">Coupé à la fin de la barre</option>
                  <option value="full">Jusqu'au bout du son</option>
                  <option value="loop">En boucle jusqu'à la fin de la barre</option>
                </select>
              </label>
              </>
              )}
              <span className="lab-hint">
                {seconds(current.start)} → {current.full ? "fin du son" : current.untilEnd ? "fin de l'état" : seconds(current.end)}
              </span>
              <button onClick={() => onChange(effects.filter((_, j) => j !== index))}>Supprimer le son</button>
            </>
          ) : (
          <>
          <label>
            {current.type === "ground" ? "Marque au sol" : current.type === "object" ? "Objet 3D" : current.type === "overlay" ? "Affichage 2D" : "Effet"}
            <select value={current.recipe} onChange={(e) => replace(index, { ...current, recipe: e.target.value })}>
              {(current.type === "ground"
                ? groundMarkChoices()
                : current.type === "object"
                  ? objectChoices()
                  : current.type === "overlay"
                    ? overlayChoices()
                    : particleEffectChoices()
              ).map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label title="Joué seulement quand le lanceur est un personnage de ce camp (changer le camp dans le menu de la classe pour voir l'autre)">
            Camp du lanceur
            <select
              value={current.camp ?? ""}
              onChange={(e) => {
                const next: AnimationEffect = { ...current };
                if (e.target.value === "") delete next.camp;
                else next.camp = e.target.value === "1" ? 1 : 0;
                replace(index, next);
              }}
            >
              <option value="">Les deux</option>
              <option value="0">Aube seulement</option>
              <option value="1">Crépuscule seulement</option>
            </select>
          </label>
          {(current.type === "ground" || current.type === "object" || current.type === "overlay") && (
            <>
              <label className="lab-check" title="Bleu quand celui qui le porte est dans le camp du joueur, rouge sinon">
                <input
                  type="checkbox"
                  checked={!!current.teamColor}
                  onChange={(e) => {
                    const next: AnimationEffect = { ...current, teamColor: e.target.checked };
                    if (!e.target.checked) delete next.teamColor;
                    replace(index, next);
                  }}
                />
                Couleur du camp
              </label>
              {!current.teamColor && (
              <label title="Couleur imposée à cette marque ou cet objet sur cette compétence">
                Teinte
                <input
                  type="color"
                  value={
                    current.tint ??
                    (current.type === "ground"
                      ? groundMarkDef(current.recipe)?.color
                      : current.type === "overlay"
                        ? overlayDef(current.recipe)?.color
                        : objectDef(current.recipe)?.color) ??
                    "#ffffff"
                  }
                  onChange={(e) => replace(index, { ...current, tint: e.target.value })}
                />
              </label>
              )}
              {current.tint && !current.teamColor && (
                <button
                  onClick={() => {
                    const next: AnimationEffect = { ...current };
                    delete next.tint;
                    replace(index, next);
                  }}
                  title="Reprendre la couleur de la marque ou de l'objet"
                >
                  Couleur d'origine
                </button>
              )}
              <label className="lab-offset" title="Double-clic : taille d'origine">
                Taille ×{(current.scale ?? 1).toFixed(2).replace(".", ",")}
                <input
                  type="range"
                  min={0.1}
                  max={5}
                  step={0.05}
                  value={current.scale ?? 1}
                  onChange={(e) => replace(index, { ...current, scale: Number(e.target.value) })}
                  onDoubleClick={() => {
                    const next: AnimationEffect = { ...current };
                    delete next.scale;
                    replace(index, next);
                  }}
                />
              </label>
            </>
          )}
          <button onClick={addKey} disabled={playing} title="Ajoute un point clé à l'instant montré (mettre la lecture en pause)">
            + Point clé ici
          </button>
          <span className="lab-key-label">
            {key ? `Point clé ${keyIndex + 1}/${keys.length} à ${seconds(key.time)}` : "Position de tout l'effet"}
          </span>
          {kind === "zone" || kind === "projectile" ? (
            <span className="lab-hint">{kind === "zone" ? "Centre de la zone" : "Sur le projectile"}</span>
          ) : (
            <label>
              Accroché
              <select value={place.anchor} onChange={(e) => setPlace(e.target.value as EffectAnchor, place.offset)}>
                {Object.entries(EFFECT_ANCHORS).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {kind === "status" && (
            <label className="lab-check" title="L'effet dure tant que l'état dure, quelle que soit la fin de sa barre">
              <input
                type="checkbox"
                checked={!!current.untilEnd}
                onChange={(e) => {
                  const next: AnimationEffect = { ...current, untilEnd: e.target.checked };
                  if (!e.target.checked) delete next.untilEnd;
                  replace(index, next);
                }}
              />
              Jusqu'à la fin de l'état
            </label>
          )}
          {kind === "status" && (
            <label className="lab-check" title="En jeu, l'effet ne se montre que quand le personnage se déplace (ici, il est toujours montré)">
              <input
                type="checkbox"
                checked={!!current.movingOnly}
                onChange={(e) => {
                  const next: AnimationEffect = { ...current, movingOnly: e.target.checked };
                  if (!e.target.checked) delete next.movingOnly;
                  replace(index, next);
                }}
              />
              Seulement en mouvement
            </label>
          )}
          {kind === "zone" && (
            <label className="lab-check" title="L'effet prend le rayon de la zone (et plus de particules, pour la même densité)">
              <input
                type="checkbox"
                checked={!!current.fitZone}
                onChange={(e) => {
                  const next: AnimationEffect = { ...current, fitZone: e.target.checked };
                  if (!e.target.checked) delete next.fitZone;
                  replace(index, next);
                }}
              />
              À la taille de la zone
            </label>
          )}
          {OFFSETS.map(({ label, min, max }, axis) => (
            <label key={axis} className="lab-offset" title="Double-clic : remettre à zéro">
              {label} {place.offset[axis].toFixed(2).replace(".", ",")} m
              <input
                type="range"
                min={min}
                max={max}
                step={0.01}
                value={place.offset[axis]}
                onChange={(e) => {
                  const offset = [...place.offset] as [number, number, number];
                  offset[axis] = Number(e.target.value);
                  setPlace(place.anchor, offset);
                }}
                onDoubleClick={() => {
                  const offset = [...place.offset] as [number, number, number];
                  offset[axis] = 0;
                  setPlace(place.anchor, offset);
                }}
              />
            </label>
          ))}
          <span className="lab-hint">
            {seconds(current.start)} → {current.untilEnd ? "fin de l'état" : seconds(current.end)}
          </span>
          {key && <button onClick={removeKey}>Supprimer le point clé</button>}
          <button onClick={() => onChange(effects.filter((_, j) => j !== index))}>Supprimer l'effet</button>
          </>
          )}
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AnimationLab />
  </StrictMode>,
);
