import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Engine } from "@babylonjs/core/Engines/engine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { CLASS_ANIMATIONS, CharacterAssets, type CharacterInstance } from "../../game/characterAssets";
import { gameCharacter } from "../../game/gameAppearances";
import { decodeImagesOffThread } from "../../game/imageDecoding";
import { checkMaterialTable } from "../../game/materialTable";
import { audio } from "../../audio/AudioManager";
import { IS_TOUCH } from "../../touch";
import { SALUTES, saluteLength, shareAt, soundsBetween, type Salute } from "./salutes";

// The characters of the lobby in 3D, alive: at rest, and a salute once when the player picks theirs. Drawn on a
// transparent canvas over the painted backdrop, lit as the pictures they replace (see Fighter.tsx, shown where they do not come).

// Metres to pixels of the stage for a character drawn at its usual size, as in the pictures (1050 px standing).
const PIXELS = 336 / 1050;
const FOV = 0.4;
const FADE = 0.25;

// Lighter and lighter, for a graphics card that does not keep up (seen on the images a second): fewer pixels, then
// half the images; below that, the pictures. Kept for the next lobbies of the page.
const LEVELS = [
  { density: 2, shadows: 2048, gap: 12 },
  { density: 1, shadows: 1024, gap: 12 },
  { density: 0.75, shadows: 512, gap: 28 },
];
const KEEPS_UP = 45;
const GIVES_UP = 20;
// Images a second are judged over this long (milliseconds), once every character is there.
const JUDGED = 1500;
let level = 0;
// Images a second before fewer pixels: no better after, the browser holds them back (battery saver, 30 a second), not
// the graphics card. The pixels are given back, and nothing is judged any more.
let before = 0;
let held = false;

type Beam = [direction: [number, number, number], intensity: number, color: string];
// Chiaroscuro, by camp (0: Dawn, 1: Dusk).
const LIGHTS: { key: Beam; rim: Beam; rim2: Beam; fill: [number, string, string]; contrast: number; exposure: number }[] = [
  { key: [[-1, -0.75, -0.42], 3.1, "#ffe9cc"], rim: [[-0.5, -0.3, 1], 2.4, "#ffd49a"], rim2: [[1, -0.25, 0.8], 1.7, "#7f8fd8"], fill: [0.2, "#8f8fc4", "#241a30"], contrast: 1.2, exposure: 1 },
  { key: [[1, -0.75, -0.42], 3.6, "#d9dcff"], rim: [[0.6, -0.3, 1], 4.6, "#b9a6ff"], rim2: [[-1, -0.25, 0.8], 3, "#7a6fe0"], fill: [0.34, "#8f8fd0", "#241c44"], contrast: 1.18, exposure: 1.2 },
];

export interface Place {
  // Whose place it is.
  id: string;
  classId: string;
  // On the canvas, in pixels of the stage: middle and line of the feet; height as in Fighter.tsx.
  x: number;
  y: number;
  height: number;
  // Behind the player's own.
  behind: boolean;
}

interface Hero {
  key: string;
  parent: TransformNode;
  model: CharacterInstance;
  idle: AnimationGroup;
  salute: Salute;
  // Salute under way: seconds since it started.
  at: number | null;
  // Its place on the ground.
  ground: number;
}

export const keyOf = ({ id, classId }: Pick<Place, "id" | "classId">) => `${id}-${classId}`;

export class Heroes {
  private engine: Engine;
  private scene: Scene;
  private camera: FreeCamera;
  private assets: CharacterAssets;
  private shadows: ShadowGenerator;
  private heroes = new Map<string, Hero>();
  private wanted: string[] = [];
  private disposed = false;

  // width, height: of the canvas, in pixels of the stage. onChange: who is drawn, and who will not be (keys: see keyOf).
  constructor(
    private canvas: HTMLCanvasElement,
    private camp: number,
    private width: number,
    private height: number,
    private onChange: (ready: string[], missing: string[]) => void,
  ) {
    if (level >= LEVELS.length) throw new Error("Too slow for characters in 3D");
    this.engine = new Engine(canvas, true, { alpha: true, premultipliedAlpha: true, stencil: true });
    decodeImagesOffThread(this.engine);
    if (IS_TOUCH) this.engine.getCaps().maxTextureSize = 1024;
    const scene = (this.scene = new Scene(this.engine));
    scene.clearColor = new Color4(0, 0, 0, 0);
    scene.skipPointerMovePicking = true;
    this.table = this.makeTable();
    // (Told by add, for each character.)
    this.table.catch(() => {});
    this.camera = new FreeCamera("lobby", Vector3.Zero(), scene);
    this.camera.fov = FOV;
    this.camera.minZ = 0.5;
    const light = LIGHTS[camp];
    const beam = (name: string, [direction, intensity, color]: Beam) => {
      const lamp = new DirectionalLight(name, new Vector3(...direction).normalize(), scene);
      lamp.intensity = intensity;
      lamp.diffuse = lamp.specular = Color3.FromHexString(color);
      lamp.position = lamp.direction.scale(-8);
      return lamp;
    };
    const key = beam("key", light.key);
    beam("rim", light.rim);
    beam("rim2", light.rim2);
    const fill = new HemisphericLight("fill", Vector3.Up(), scene);
    fill.intensity = light.fill[0];
    fill.diffuse = Color3.FromHexString(light.fill[1]);
    fill.groundColor = Color3.FromHexString(light.fill[2]);
    scene.imageProcessingConfiguration.contrast = light.contrast;
    scene.imageProcessingConfiguration.exposure = light.exposure;
    this.shadows = new ShadowGenerator(shadowSize(), key);
    this.shadows.usePercentageCloserFiltering = true;
    this.shadows.bias = 0.004;
    this.shadows.normalBias = 0.02;
    const salutes = Object.values(SALUTES).map((pair) => pair[camp]);
    salutes.forEach((salute) => this.fetchSounds(salute));
    this.assets = new CharacterAssets(scene, undefined, new Set(salutes.map((salute) => salute.clip)));
    // The pictures come back.
    this.engine.onContextLostObservable.add(() => this.lose(true));
    this.engine.onContextRestoredObservable.add(() => void this.restore());
    this.engine.runRenderLoop(() => this.draw());
  }

  // Checked before any character is loaded (see materialTable.ts): with an empty one, they are plain white.
  private table: Promise<void>;
  private async makeTable() {
    if (!(await checkMaterialTable(this.scene)) && !this.disposed) throw new Error("No table for the materials");
  }

  // The graphics card is back: the characters too, once their table is.
  private async restore() {
    // (Babylon decodes it again as it draws.)
    for (let i = 0; i < 2; i++) await new Promise<void>((resolve) => this.scene.onAfterRenderObservable.addOnce(() => resolve()));
    if (!(await checkMaterialTable(this.scene)) || this.disposed) return;
    await this.scene.whenReadyAsync();
    this.lose(false);
  }

  // Size of a pixel of the stage on the screen (see Stage.tsx), for a sharp picture.
  resize(scale: number) {
    this.scale = scale;
    if (level >= LEVELS.length) return;
    // (The canvas comes out empty: drawn at once.)
    this.redraw = true;
    const density = scale * Math.min(devicePixelRatio || 1, LEVELS[level].density);
    this.engine.setSize(Math.round(this.width * density), Math.round(this.height * density));
  }

  private scale = 1;

  // Images counted, and since when (null: not judged for now).
  private judged: { images: number; since: number } | null = null;
  private judge(now: number, gap: number) {
    // Still loading, or back from another tab.
    if (held || gap > 1000 || this.lost || !this.wanted.length || this.wanted.some((key) => !this.ready.has(key) && !this.missing.has(key))) return void (this.judged = null);
    if (!this.judged) return void (this.judged = { images: 0, since: now });
    this.judged.images++;
    const time = now - this.judged.since;
    if (time < JUDGED) return;
    const rate = (this.judged.images * 1000) / time;
    this.judged = null;
    if (rate >= (level === LEVELS.length - 1 ? GIVES_UP : KEEPS_UP)) return void (before = 0);
    const capped = (r: number) => r > 27 && r < 33;
    // (On an ordinary screen the first step has as many pixels: it says nothing.)
    if (level === 1 && devicePixelRatio > 1 && capped(rate) && capped(before)) {
      held = true;
      level = 0;
    } else level++;
    before = rate;
    if (level < LEVELS.length) {
      this.shadows.mapSize = shadowSize();
      this.resize(this.scale);
    } else {
      this.engine.stopRenderLoop();
      this.lose(true);
    }
  }

  // Who stands where. A character stays when only its place changes.
  show(places: Place[]) {
    const front = places.find((place) => !place.behind) ?? places[0];
    if (!front) return;
    // The camera looks a little down; the front character's scale rules, the others are scaled down.
    const metre = front.height * PIXELS;
    const distance = this.height / metre / 2 / Math.tan(FOV / 2);
    const middle = (front.y - this.height / 2) / metre;
    const tilt = (3 * Math.PI) / 180;
    this.camera.position.set(0, middle + Math.sin(tilt) * distance, Math.cos(tilt) * distance);
    this.camera.setTarget(new Vector3(0, middle, 0));
    this.wanted = places.map(keyOf);
    for (const [key, hero] of this.heroes) if (!this.wanted.includes(key)) this.remove(key, hero);
    for (const place of places) {
      const key = keyOf(place);
      const put = (parent: TransformNode) => {
        // (Seen from +z: the right of the stage is towards -x.)
        parent.position.set(-(place.x - this.width / 2) / metre, (front.y - place.y) / metre, place.behind ? -1.6 : 0);
        // (Farther: a little bigger to look the same.)
        const farther = place.behind ? (distance + 1.6) / distance : 1;
        parent.position.x *= farther;
        parent.scaling.setAll((place.height / front.height) * farther * (SALUTES[place.classId]?.[this.camp].scale ?? 1));
      };
      const known = this.heroes.get(key);
      this.puts.set(key, put);
      if (known && this.ready.has(key)) this.place(known);
      else if (!known) void this.add(key, place);
    }
    this.tell();
  }

  // Where each one goes, by key.
  private puts = new Map<string, (parent: TransformNode) => void>();
  private place(hero: Hero) {
    this.puts.get(hero.key)?.(hero.parent);
    hero.ground = hero.parent.position.y;
  }

  private async add(key: string, place: Place) {
    const { classId } = place;
    this.missing.delete(key);
    const salute = SALUTES[classId]?.[this.camp];
    const look = gameCharacter(classId, this.camp);
    if (!salute || !look) return this.miss(key);
    const parent = new TransformNode(key, this.scene);
    // Out of sight until it is ready: it would show its bare pose.
    parent.position.y = -1000;
    const stance = CLASS_ANIMATIONS[classId].idle;
    const idleName = salute.idle ?? stance;
    const clips = new Set([stance, idleName, salute.clip]);
    const model = await this.table.then(() => this.assets.create(classId, parent, clips, look)).catch((error: unknown) => {
      // Its picture instead.
      console.warn(`Lobby character ${classId}`, error);
      return null;
    });
    const idle = model?.animations.get(idleName);
    if (!model || !idle) this.miss(key);
    if (!model || !idle || this.disposed || !this.wanted.includes(key) || this.heroes.has(key)) {
      model?.dispose();
      parent.dispose();
      return;
    }
    // What it holds follows the first clip that plays (see playingClip): the salute comes before the rest.
    for (const name of [stance, idleName]) {
      const clip = model.animations.get(name)!;
      model.animations.delete(name);
      model.animations.set(name, clip);
    }
    for (const mesh of model.meshes) {
      mesh.renderOutline = false;
      this.shadows.addShadowCaster(mesh, false);
      mesh.receiveShadows = true;
    }
    parent.rotation.y = (salute.turn * Math.PI) / 180;
    model.setLit(true);
    model.setNight(this.camp);
    idle.start(true, 1);
    const hero: Hero = { key, parent, model, idle, salute, at: null, ground: 0 };
    this.heroes.set(key, hero);
    await this.scene.whenReadyAsync();
    if (this.heroes.get(key) === hero) {
      this.ready.add(key);
      this.place(hero);
      this.tell();
      if (this.asked === key) this.play(key);
    }
  }

  private ready = new Set<string>();
  private missing = new Set<string>();
  private miss(key: string) {
    if (this.disposed) return;
    this.missing.add(key);
    this.tell();
  }
  private lost = false;
  private lose(lost: boolean) {
    if (this.disposed || (!lost && level >= LEVELS.length)) return;
    this.lost = lost;
    this.tell();
  }
  private tell() {
    if (this.lost) this.onChange([], this.wanted);
    else this.onChange(this.wanted.filter((key) => this.ready.has(key)), this.wanted.filter((key) => this.missing.has(key)));
  }

  private remove(key: string, hero: Hero) {
    if (hero.at !== null) this.hush();
    this.heroes.delete(key);
    this.ready.delete(key);
    hero.model.dispose();
    hero.parent.dispose();
  }

  // The salute of a character, once; as soon as it is there, if it is still loading.
  private asked: string | null = null;
  salute(key: string) {
    this.asked = key;
    if (this.ready.has(key)) this.play(key);
  }

  private play(key: string) {
    this.asked = null;
    const hero = this.heroes.get(key);
    const clip = hero?.model.animations.get(hero.salute.clip);
    if (!hero || !clip) return;
    this.hush();
    this.fetchSounds(hero.salute);
    // Its frames are set by draw: next to no speed of its own. (Paused, it would no longer count in the blend; at a
    // speed of 0, it would not go to a frame.)
    clip.stop();
    clip.start(true, 1e-4);
    hero.at = 0;
  }

  // Sounds loaded: one that is not is skipped, not played late.
  private heard = new Set<string>();
  // (Asked again at each salute: one that failed to load may come this time.)
  private fetchSounds({ sounds }: Salute) {
    for (const { sound } of sounds) if (!this.heard.has(sound)) audio.loadSample(sound).then(() => this.heard.add(sound), () => {});
  }
  // Those of the last salute.
  private playing: ReturnType<typeof audio.playTrack>[] = [];
  private hush() {
    for (const sound of this.playing) void sound.then((track) => track?.stop());
    this.playing = [];
  }

  // Seconds a clip lasts, played once.
  private lengthOf({ model, salute }: Hero): number {
    const clip = model.animations.get(salute.clip);
    const fps = clip?.targetedAnimations[0]?.animation.framePerSecond ?? 60;
    return clip ? (((salute.to ?? 1) - (salute.from ?? 0)) * (clip.to - clip.from)) / fps / (salute.speed ?? 1) : 0;
  }

  // Of the last image of the page, and of the last one drawn.
  private seenAt = 0;
  private drawnAt = 0;
  private redraw = false;
  private draw() {
    const now = performance.now();
    this.judge(now, now - this.seenAt);
    this.seenAt = now;
    // (No more than about 60 images a second, on a screen that shows 120.)
    if (!this.redraw && now - this.drawnAt < LEVELS[Math.min(level, LEVELS.length - 1)].gap) return;
    const dt = Math.min(0.1, (now - this.drawnAt) / 1000);
    this.drawnAt = now;
    this.redraw = false;
    for (const hero of this.heroes.values()) {
      const { salute, model, idle } = hero;
      const clip = model.animations.get(salute.clip);
      if (hero.at === null || !clip) continue;
      for (const { sound, volume, rate } of soundsBetween(salute, hero.at, hero.at + dt)) if (this.heard.has(sound)) this.playing.push(audio.playTrack(`jeu:${sound}`, { volume, rate }));
      hero.at += dt;
      const once = this.lengthOf(hero);
      const length = saluteLength(salute, once);
      const over = hero.at >= length;
      if (over) {
        clip.stop();
        idle.setWeightForAllAnimatables(1);
        hero.parent.position.y = hero.ground;
        hero.at = null;
      } else {
        // From the rest into the salute, then back.
        const weight = Math.min(1, hero.at / FADE, (length - hero.at) / FADE);
        clip.goToFrame(clip.from + (clip.to - clip.from) * Math.min(0.999, shareAt(salute, once, hero.at)));
        clip.setWeightForAllAnimatables(weight);
        idle.setWeightForAllAnimatables(1 - weight);
        if (salute.lift) hero.parent.position.y = hero.ground + salute.lift * smooth(Math.sin((Math.PI * hero.at) / length)) * hero.parent.scaling.y;
      }
      model.setCasting(!!salute.glow && !over);
    }
    this.scene.render();
  }

  dispose() {
    this.disposed = true;
    this.hush();
    this.engine.stopRenderLoop();
    for (const [key, hero] of this.heroes) this.remove(key, hero);
    // Not while a shader compiles, nor the table of its materials is being decoded: Babylon would draw with them once
    // done, on an engine that is gone.
    let tries = 0;
    const close = () => {
      if (!(this.engine.areAllEffectsReady() && this.scene.environmentBRDFTexture?.isReady()) && tries++ < 50) return void setTimeout(close, 100);
      this.scene.dispose();
      this.engine.dispose();
      // Its context given back now, not whenever memory is collected. (Not one React mounts again: it would stay lost.)
      setTimeout(() => {
        if (!this.canvas.isConnected) this.canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
      });
    };
    close();
  }

  // For the bench that draws the salutes (development).
  get inner() {
    return { scene: this.scene, engine: this.engine, heroes: this.heroes };
  }
}

const shadowSize = () => Math.min(LEVELS[level].shadows, IS_TOUCH ? 1024 : 2048);
const smooth = (x: number) => x * x * (3 - 2 * x);
