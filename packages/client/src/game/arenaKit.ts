import { Engine } from "@babylonjs/core/Engines/engine";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Effect } from "@babylonjs/core/Materials/effect";
import { Scene } from "@babylonjs/core/scene";
import { SKIRMISH_CLASSES, SKIRMISH_MAP, skirmishClasses } from "@arena/shared";
import { audio } from "../audio/AudioManager";
import { MapStage } from "../mapStage";
import { useHudStore } from "../store";
import { IS_TOUCH } from "../touch";
import { ARENA_SOUND_RECIPES } from "./arenaAudio";
import { GAME_CAMERA } from "./CameraController";
import { CharacterAssets, classClips, type CharacterInstance } from "./characterAssets";
import { createLights, createSky } from "./environment";
import { gameCharacter } from "./gameAppearances";
import { decodeImagesOffThread } from "./imageDecoding";
import { gameSounds } from "./gameSounds";
import { checkMaterialTable } from "./materialTable";
import { Shadows } from "./shadows";
import { SpellLighting } from "./spellLighting";
import { installStaticCulling } from "./staticCulling";
import { enableToonStyle, toonStyleRequested } from "./toonStyle";

// What a match draws with and that does not depend on its room: canvas, engine, scene, lights, map, character files. The
// game makes its own, or takes the one the home screen got ready in the background (warmArena): files read, map built,
// shaders compiled.

// Mémoire sur téléphone et tablette (2026-12-01) : iOS fermait l'onglet (écran blanc puis rechargement), parfois dès la
// première partie. Les textures pesaient environ 550 Mo dans la carte graphique (des dizaines en 1024 et 2048 pixels),
// en plus d'environ 500 Mo de JavaScript. Au doigt, elles sont réduites à TOUCH_MAX_TEXTURE à leur envoi (Babylon les
// redimensionne quand elles dépassent la taille maximale annoncée) : sur un petit écran, la différence ne se voit pas.
// La carte d'ombres n'est pas concernée (cible de rendu, voir shadows.ts).
const TOUCH_MAX_TEXTURE = 512;
function limitTextureSize(engine: Engine) {
  if (!IS_TOUCH) return;
  const caps = engine.getCaps();
  caps.maxTextureSize = Math.min(caps.maxTextureSize, TOUCH_MAX_TEXTURE);
}

// A shader compiled once is kept as long as its engine. By default Babylon forgets it with the last thing that used it: a
// spectre, a wall of ice or a mirror image that came back compiled its own again, in the middle of a fight (2027-01-01).
Effect.PersistentMode = true;

export class ArenaKit {
  readonly canvas = Object.assign(document.createElement("canvas"), { className: "game-canvas" });
  readonly engine: Engine;
  readonly scene: Scene;
  readonly assets: CharacterAssets;
  readonly spellLighting: SpellLighting;
  readonly shadows: Shadows;
  readonly stage: MapStage;
  private removeStaticCulling: () => void;
  private map: Promise<void> | null = null;
  // One of each character, only there to have their shaders compiled.
  private models: CharacterInstance[] = [];
  private disposed = false;

  constructor() {
    this.engine = new Engine(this.canvas, true);
    this.engine.onContextLostObservable.add(() => (this.lost = true));
    decodeImagesOffThread(this.engine);
    limitTextureSize(this.engine);
    this.scene = new Scene(this.engine);
    this.removeStaticCulling = installStaticCulling(this.scene);
    if (toonStyleRequested()) enableToonStyle(this.scene);
    this.spellLighting = new SpellLighting(this.scene);
    // (Only the Mixamo clips of its classes are decoded.)
    this.assets = new CharacterAssets(this.scene, undefined, new Set(SKIRMISH_CLASSES.flatMap((id) => [...classClips(id)])));
    const sun = createLights(this.scene);
    this.shadows = new Shadows(sun);
    this.assets.shadows = this.shadows;
    createSky(this.scene);
    const skyLight = this.scene.lights.find((light) => light.getClassName() === "HemisphericLight") as HemisphericLight;
    this.stage = new MapStage({ scene: this.scene, sun, skyLight, shadows: this.shadows });
    this.checkTable();
    // (Babylon decodes it again as it draws.)
    this.engine.onContextRestoredObservable.add(() => {
      let frames = 0;
      const drawn = this.scene.onAfterRenderObservable.add(() => {
        if (++frames < 2) return;
        drawn.remove();
        this.checkTable();
      });
    });
  }

  // Everything is plain white with an empty table: checked as the arena is made, and again when a game takes it, however
  // long it waited. The materials take what is put back in it.
  private checkTable() {
    checkMaterialTable(this.scene)
      .then((good) => good || this.disposed || console.warn("No table for the materials"))
      .catch((error) => this.disposed || console.warn("Table of the materials", error));
  }

  loadMap(): Promise<void> {
    return (this.map ??= this.stage.load(SKIRMISH_MAP, null));
  }

  // Everything a 3v3 match needs, one piece at a time: turn is awaited before each and says whether to go on.
  async warm(turn: () => Promise<boolean>) {
    if (!(await this.assets.warm(SKIRMISH_CLASSES, turn))) return;
    if (!(await turn())) return;
    await this.loadMap();
    if (this.taken || this.disposed) return;
    const camera = new ArcRotateCamera("warm-camera", -Math.PI / 2, GAME_CAMERA.beta, GAME_CAMERA.radius, Vector3.Zero(), this.scene);
    camera.fov = GAME_CAMERA.fov;
    this.scene.activeCamera = camera;
    const stand = new TransformNode("warm-models", this.scene);
    this.stopWarm = () => {
      this.stopWarm = null;
      this.scene.activeCamera = null;
      camera.dispose();
      stand.setEnabled(false);
    };
    // (Not on a phone: its memory is short, see limitTextureSize; the match compiles these in the loading screen.)
    const looks = IS_TOUCH ? [] : [0, 1].flatMap((camp) => skirmishClasses(camp).map((id) => [id, camp] as const));
    for (const [i, [id, camp]] of looks.entries()) {
      if (!(await turn())) return;
      const spot = new TransformNode("warm-model", this.scene);
      spot.parent = stand;
      spot.position.set((i - (looks.length - 1) / 2) * 2, 0, 0);
      const model = await this.assets.create(id, spot, classClips(id), gameCharacter(id, camp));
      // (Taken by a game meanwhile: too late to be of use.)
      if (this.taken || this.disposed) model?.dispose();
      else if (model) this.models.push(model);
    }
    // A few small images: each material asks for its shader, compiled aside by the graphics card, then draws with it.
    for (let i = 0; i < WARM_FRAMES; i++) {
      if (!(await turn())) return;
      this.stage.focus = { x: 0, z: 0 };
      this.stage.viewTick(1 / 60);
      this.shadows.update(Vector3.ZeroReadOnly);
      this.spellLighting.update([], camera.target, this.models.flatMap((model) => model.meshes), () => 0);
      this.scene.render();
    }
    this.settle();
  }

  // The hidden camera and characters step aside: the game brings its own. At once when a game takes the arena, wherever the
  // preparation is (a scene without a camera draws nothing, and one whose camera goes away later stops the game).
  private stopWarm: (() => void) | null = null;
  private taken = false;
  settle() {
    this.stopWarm?.();
  }
  take(): this {
    this.taken = true;
    this.settle();
    this.checkTable();
    return this;
  }

  // The match has drawn its own characters: the hidden ones have no more use (disposed of sooner, their shaders would be
  // forgotten).
  releaseModels() {
    for (const model of this.models.splice(0)) model.dispose();
  }

  // The graphics card dropped its content while the arena waited (computer asleep, tab in the background): Babylon puts
  // back what it can, but the map has let go of its own copy (see MapStage.releaseDecorData).
  lost = false;

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.removeStaticCulling();
    this.spellLighting.dispose();
    this.stage.dispose();
    this.shadows.dispose();
    this.engine.dispose();
    this.canvas.remove();
  }
}

const WARM_FRAMES = 6;
// No piece of work starts right after a key or a click: each can hold the page for a few tenths of a second (the film,
// drawn aside by the browser, goes on).
const QUIET_MS = 700;
// Below this memory (GB, where the browser tells), a phone only gets the files in its cache.
const MIN_MEMORY = 4;
const INPUTS = ["pointerdown", "keydown", "touchstart"] as const;

let kit: ArenaKit | null = null;
// Changes when a game starts or the arena is dropped: a preparation under way stops there, even one still waiting to begin.
let round = 0;
let warmedOnce = false;

// Home screen, once its film plays and the files are in the cache: the 3v3 arena is made ready.
export async function warmArena() {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (kit || (memory !== undefined && memory < MIN_MEMORY)) return;
  // Phones and tablets: only before the first match. Safari does not tell its memory, and an arena rebuilt right after the
  // previous one, next to the film, could close the tab (see limitTextureSize).
  if (IS_TOUCH && warmedOnce) return;
  const started = round;
  let lastInput = -Infinity;
  const noted = () => (lastInput = performance.now());
  for (const name of INPUTS) window.addEventListener(name, noted, { capture: true, passive: true });
  const wanted = () => round === started && !useHudStore.getState().inGame;
  const turn = async () => {
    do {
      await new Promise((resolve) => setTimeout(resolve, 60));
      await new Promise<void>((resolve) => ("requestIdleCallback" in window ? requestIdleCallback(() => resolve(), { timeout: 1000 }) : resolve()));
    } while (wanted() && (document.hidden || performance.now() - lastInput < QUIET_MS));
    return wanted();
  };
  try {
    if (!(await turn())) return;
    warmedOnce = true;
    kit = new ArenaKit();
    await kit.warm(turn);
    // Then the sounds, small and many.
    if (await turn()) audio.preloadGame(gameSounds(ARENA_SOUND_RECIPES), [], (task) => (task.catch(() => undefined), task));
  } catch (error) {
    // Network failure…: the match loads everything itself.
    console.warn("Arena warm-up", error);
    if (round === started) dropArena();
  } finally {
    for (const name of INPUTS) window.removeEventListener(name, noted, true);
  }
}

// The arena made ready is not for the match that starts.
export function dropArena() {
  round++;
  const mine = kit;
  kit = null;
  mine?.dispose();
}

// For a game that starts: the arena made ready (as far as it went), or a new one.
export function takeArena(): ArenaKit {
  round++;
  if (kit?.lost) dropArena();
  const mine = kit ?? new ArenaKit();
  kit = null;
  return mine.take();
}
