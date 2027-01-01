import { Constants } from "@babylonjs/core/Engines/constants";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import { createDefRegistry } from "./defRegistry";
import type { Rehearsal } from "./rehearsal";

// Affichage 2D (onglet « Affichage 2D » de animation-lab.html), enregistré dans overlays2d.json : un texte ou un
// symbole (★ ♥ ♪ Z !…) toujours tourné vers la caméra, de taille fixe en mètres ou à l'écran, seul, en ronde autour
// du point d'accroche ou qui monte en s'effaçant (les « Zzz » du mez). Utilisé par les compétences comme les effets à
// particules (type « overlay »).

export type OverlayLayout = "single" | "orbit" | "rise";

export interface OverlayDef {
  label: string;
  // Texte ; pour « monte », les mots (séparés par des espaces) apparaissent à tour de rôle.
  text: string;
  bold: boolean;
  color: string;
  // Contour (couleur, épaisseur en part de la hauteur des lettres ; 0 : sans contour).
  outline: string;
  outlineWidth: number;
  alpha: number;
  glow: boolean;
  // Hauteur des lettres : en mètres, ou en pixels à l'écran (screen : même taille quelle que soit la distance).
  size: number;
  screen: boolean;
  // Hauteur au-dessus du point d'accroche (mètres), et dessiné par-dessus le décor et les personnages (une
  // information de jeu ne disparaît pas derrière un mur ou une tête).
  lift: number;
  // Shown at a fixed size on screen (screen): pixels higher on it, to clear a name whatever the distance.
  clear: number;
  onTop: boolean;
  layout: OverlayLayout;
  // Ronde : nombre d'exemplaires, rayon (mètres), vitesse (radians par seconde).
  count: number;
  radius: number;
  speed: number;
  // Ronde, a drawing that flies (the dove of the pacified): mirrored so that it faces the way it travels on screen
  // (faceTravel; facesLeft: the drawing looks left), and its height squeezed in time like a wing beat (flap: share of
  // the height, flapSpeed: beats per second).
  faceTravel: boolean;
  facesLeft: boolean;
  flap: number;
  flapSpeed: number;
  // Meters it rises while it fades out (the dove flies away).
  leaveRise: number;
  // Ronde: each one shrinks and dims in turn, out of step with the others (twinkle: share of its size lost at the
  // lowest, twinkleSpeed: times per second), like sparks of light that blink.
  twinkle: number;
  twinkleSpeed: number;
  // Monte : un nouveau toutes les interval secondes, qui vit life secondes en montant de rise mètres par seconde,
  // en ondulant de drift mètres sur le côté, et grandit jusqu'à growth fois sa taille.
  interval: number;
  life: number;
  rise: number;
  drift: number;
  growth: number;
  // Apparition et disparition de l'ensemble, durée (0 : tant que l'effet dure), flottement et pulsation.
  appear: number;
  appearScale: number;
  fadeIn: number;
  fadeOut: number;
  duration: number;
  bob: number;
  bobSpeed: number;
  pulse: number;
  pulseSpeed: number;
}

export const DEFAULT_OVERLAY: OverlayDef = {
  label: "Nouvel affichage",
  text: "★",
  bold: true,
  color: "#ffe14a",
  outline: "#000000",
  outlineWidth: 0.08,
  alpha: 1,
  glow: false,
  size: 0.35,
  screen: false,
  lift: 0,
  clear: 0,
  onTop: true,
  layout: "single",
  count: 3,
  radius: 0.45,
  speed: 4,
  faceTravel: false,
  facesLeft: false,
  flap: 0,
  flapSpeed: 3,
  leaveRise: 0,
  twinkle: 0,
  twinkleSpeed: 2,
  interval: 0.5,
  life: 1.5,
  rise: 0.4,
  drift: 0.1,
  growth: 1.5,
  appear: 0.15,
  appearScale: 0.5,
  fadeIn: 0.1,
  fadeOut: 0.3,
  duration: 0,
  bob: 0,
  bobSpeed: 1,
  pulse: 0,
  pulseSpeed: 1,
};

// Affichages du jeu (dessinés jusqu'ici dans le code) convertis en réglages, et quelques autres.
export const BUILTIN_OVERLAYS: Record<string, OverlayDef> = {
  zzz: {
    ...DEFAULT_OVERLAY,
    label: "Zzz du mez",
    text: "Z z z",
    color: "#c9a6ff",
    size: 13,
    screen: true,
    layout: "rise",
    interval: 0.5,
    life: 1.5,
    rise: 0.35,
    drift: 0.12,
    growth: 0.6,
  },
  stunStars: {
    ...DEFAULT_OVERLAY,
    label: "Étoiles du stun",
    text: "★",
    color: "#ffe14a",
    outline: "#fff8c0",
    outlineWidth: 0.05,
    glow: true,
    size: 0.26,
    layout: "orbit",
    count: 3,
    radius: 0.45,
    speed: 4,
    appear: 0,
    fadeIn: 0,
    fadeOut: 0,
  },
  tauntMarks: {
    ...DEFAULT_OVERLAY,
    label: "Provocation (!!!)",
    text: "!!!",
    color: "#ff3b30",
    size: 15,
    screen: true,
    duration: 2.5,
    pulse: 0.6,
    pulseSpeed: 1.6,
    bob: 0.05,
    bobSpeed: 1.6,
  },
  hearts: {
    ...DEFAULT_OVERLAY,
    label: "Cœurs qui montent",
    text: "♥",
    color: "#ff6fa8",
    size: 0.25,
    layout: "rise",
    interval: 0.4,
    life: 1.4,
    rise: 0.5,
    drift: 0.2,
    growth: 1.4,
  },
  notes: {
    ...DEFAULT_OVERLAY,
    label: "Notes qui montent",
    text: "♪ ♫",
    color: "#ffe9a0",
    glow: true,
    size: 0.3,
    layout: "rise",
    interval: 0.35,
    life: 1.6,
    rise: 0.45,
    drift: 0.25,
    growth: 1.2,
  },
  // Disarmed (the Guardian's Riposte): a barred sword on a dark medallion rimmed with gold, like the abilities of
  // the bar, above the head (icons/disarmed.svg, 2026-12-29).
  disarmed: {
    ...DEFAULT_OVERLAY,
    label: "Désarmé (épée barrée)",
    text: "icon:disarmed",
    color: "#ff4a3a",
    outline: "#1a0605",
    outlineWidth: 0.07,
    size: 34,
    screen: true,
    clear: 58,
    bob: 0.04,
    bobSpeed: 1,
  },
  // Blinded (its weapon hits miss): a barred eye, on the same medallion; short-sighted (its spells reach less far): an eye
  // with its lid half down.
  blinded: {
    ...DEFAULT_OVERLAY,
    label: "Aveuglé (œil barré)",
    text: "icon:blindedSign",
    color: "#ffb43a",
    outline: "#1a0605",
    outlineWidth: 0.07,
    size: 34,
    screen: true,
    clear: 58,
    bob: 0.04,
    bobSpeed: 1,
  },
  shortSight: {
    ...DEFAULT_OVERLAY,
    label: "Vision réduite (paupière mi-close)",
    text: "icon:shortSightSign",
    color: "#b58cff",
    outline: "#1a0605",
    outlineWidth: 0.07,
    size: 34,
    screen: true,
    clear: 58,
    bob: 0.04,
    bobSpeed: 1,
  },
  // Caught by a Guardian's idol: the face of that idol (the Dawn's, the Dusk's), on the same medallion.
  entrancedDawn: {
    ...DEFAULT_OVERLAY,
    label: "Fasciné (idole de l'Aube)",
    text: "icon:entrancedDawn",
    color: "#ffb43a",
    outline: "#1a0605",
    outlineWidth: 0.07,
    size: 34,
    screen: true,
    clear: 58,
    bob: 0.08,
    bobSpeed: 2.2,
  },
  entrancedDusk: {
    ...DEFAULT_OVERLAY,
    label: "Fasciné (idole du Crépuscule)",
    text: "icon:entrancedDusk",
    color: "#b98cf5",
    outline: "#1a0605",
    outlineWidth: 0.07,
    size: 34,
    screen: true,
    clear: 58,
    bob: 0.08,
    bobSpeed: 2.2,
  },
  // Pacified: a white dove gliding in a circle above the head, that flies away when the
  // effect ends (icons/effects/pacified.svg).
  peaceDove: {
    ...DEFAULT_OVERLAY,
    label: "Colombe qui plane",
    text: "icon:pacified",
    color: "#ffffff",
    outline: "#b8892a",
    outlineWidth: 0.05,
    size: 0.4,
    layout: "orbit",
    count: 1,
    radius: 0.4,
    speed: 1.8,
    faceTravel: true,
    flap: 0.22,
    flapSpeed: 2.6,
    leaveRise: 1.4,
    appear: 0.3,
    appearScale: 0.3,
    fadeIn: 0.2,
    fadeOut: 0.7,
    bob: 0.06,
    bobSpeed: 0.7,
  },
  // Dazzled (the Dawn Blade's Backlight): three white sparks of light that blink in turn above the head, like the spots left
  // by a flash. Unlike the stars of the stun: white, four-pointed, nearly still.
  dazzle: {
    ...DEFAULT_OVERLAY,
    label: "Éclats éblouissants",
    text: "✦",
    color: "#ffffff",
    outline: "#ffd86a",
    outlineWidth: 0.06,
    size: 0.3,
    layout: "orbit",
    count: 3,
    radius: 0.3,
    speed: 0.6,
    twinkle: 0.75,
    twinkleSpeed: 1.6,
    appear: 0.12,
    appearScale: 0.2,
    fadeIn: 0.08,
    fadeOut: 0.3,
  },
  question: {
    ...DEFAULT_OVERLAY,
    label: "Point d'interrogation",
    text: "?",
    color: "#ffffff",
    size: 16,
    screen: true,
    lift: 0.5,
    bob: 0.06,
    bobSpeed: 1.2,
  },
};

export const LAYOUTS: Record<OverlayLayout, string> = {
  single: "Seul, au point d'accroche",
  orbit: "En ronde autour du point d'accroche",
  rise: "Monte en s'effaçant, l'un après l'autre",
};

// Réglages enregistrés (fichier JSON) et de départ.
const overlayDefs = createDefRegistry(DEFAULT_OVERLAY, BUILTIN_OVERLAYS);
export const setOverlayDefs = overlayDefs.set;
export const overlayDef = overlayDefs.get;
export const overlayChoices = overlayDefs.choices;
export const overlayLabel = overlayDefs.label;

// Affichage posé : at est partagé (le déplacer le déplace), stop() lance sa disparition, remove() le retire.
export interface PlacedOverlay {
  at: Vector3;
  stop(): void;
  remove(): void;
}

// Un exemplaire affiché : son texte, son âge (pour « monte ») et son décalage de départ.
interface Item {
  mesh: Mesh;
  // Rapport largeur / hauteur du texte, et hauteur de la texture rapportée à celle du texte.
  aspect: number;
  box: number;
  age: number;
  phase: number;
  key: string;
}

interface Live {
  overlay: PlacedOverlay;
  def: OverlayDef;
  items: Item[];
  age: number;
  fading: number | null;
  // « Monte » : temps avant le prochain, et rang du prochain mot.
  nextIn: number;
  word: number;
}

// Texte dessiné (une texture et un matériau) partagé par les exemplaires de mêmes réglages.
interface Shared {
  material: StandardMaterial;
  aspect: number;
  // Hauteur de la texture (marges comprises) rapportée à celle du texte.
  box: number;
  users: number;
}

const TEXT_HEIGHT = 128;
// Rapport entre la hauteur de la texture et celle d'une majuscule dessinée dedans.
const LETTER_TO_BOX = 1 / (0.8 * 0.72);

export class Overlays2D {
  private live: Live[] = [];
  private shared = new Map<string, Shared>();
  private position = new Vector3();

  constructor(private scene: Scene) {}

  create(id: string, at: Vector3, _radius?: number, tint?: string, scale = 1): PlacedOverlay | null {
    const def = overlayDef(id);
    if (!def) return null;
    return this.createFromDef({ ...def, size: def.size * scale, radius: def.radius * scale, ...(tint && { color: tint }) }, at);
  }

  createFromDef(def: OverlayDef, at: Vector3): PlacedOverlay {
    const overlay: PlacedOverlay = { at, stop: () => this.fadeOut(live), remove: () => this.remove(live) };
    const live: Live = { overlay, def, items: [], age: 0, fading: null, nextIn: 0, word: 0 };
    if (def.layout !== "rise") {
      const count = def.layout === "orbit" ? Math.max(1, Math.round(def.count)) : 1;
      for (let i = 0; i < count; i++) live.items.push(this.item(def, def.text, i / count));
    }
    this.live.push(live);
    this.animate(live, 0);
    return overlay;
  }

  update(dt: number) {
    for (const live of [...this.live]) {
      live.age += dt;
      const def = live.def;
      if (live.fading === null && def.duration > 0 && live.age >= def.duration) live.fading = 0;
      if (live.fading !== null) live.fading += dt;
      // Un affichage qui monte finit ses derniers exemplaires avant de disparaître.
      const done = live.fading !== null && live.fading >= def.fadeOut && (def.layout !== "rise" || !live.items.length);
      if (done) {
        this.remove(live);
        continue;
      }
      this.animate(live, dt);
    }
  }

  dispose() {
    for (const live of [...this.live]) this.remove(live);
  }

  // The signs over a stunned or sleeping head come from fonts the browser only looks for when it first needs them: up to a third of
  // a second. Measured once, they are found.
  rehearse(defs: Iterable<OverlayDef>): Rehearsal {
    const ctx = document.createElement("canvas").getContext("2d")!;
    for (const def of defs) {
      ctx.font = fontOf(def);
      for (const sign of new Set(def.text)) ctx.measureText(sign);
    }
    const sign = this.item(DEFAULT_OVERLAY, DEFAULT_OVERLAY.text, 0);
    return {
      meshes: [sign.mesh],
      done: () => {
        sign.mesh.dispose(false, false);
        this.release(sign.key);
      },
    };
  }

  private item(def: OverlayDef, text: string, phase: number): Item {
    const key = JSON.stringify([text, def.bold, def.color, def.outline, def.outlineWidth, def.alpha, def.glow]);
    const shared = this.acquire(key, def, text);
    const mesh = CreatePlane("overlay2d", { width: shared.aspect, height: 1 }, this.scene);
    mesh.material = shared.material;
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    mesh.isPickable = false;
    mesh.visibility = 0;
    // Groupe de rendu dessiné après la scène, sur un tampon de profondeur vidé : toujours visible.
    if (def.onTop) mesh.renderingGroupId = 1;
    return { mesh, aspect: shared.aspect, box: shared.box, age: 0, phase, key };
  }

  private animate(live: Live, dt: number) {
    const def = live.def;
    const age = live.age;
    const grow = def.appear > 0 ? Math.min(1, age / def.appear) : 1;
    const appear = def.appearScale + (1 - def.appearScale) * (1 - (1 - grow) ** 3);
    const fadeIn = def.fadeIn > 0 ? Math.min(1, age / def.fadeIn) : 1;
    const fadeOut = live.fading === null ? 1 : Math.max(0, 1 - live.fading / Math.max(def.fadeOut, 1e-3));
    const pulse = 1 - def.pulse * (0.5 - 0.5 * Math.cos(age * def.pulseSpeed * Math.PI * 2));
    // Flying away: it rises as it fades out, most of the way while it is still well visible.
    const leaving = def.leaveRise * (1 - fadeOut ** 2);
    const bob = def.bob * Math.sin(age * def.bobSpeed * Math.PI * 2) + def.lift + leaving;
    // Wing beat: the height squeezed in time.
    const beat = 1 - def.flap * (0.5 - 0.5 * Math.cos(age * def.flapSpeed * Math.PI * 2));
    const visibility = Math.min(fadeIn, def.layout === "rise" ? 1 : fadeOut) * pulse;
    const at = live.overlay.at;

    if (def.layout === "rise") {
      // Un nouveau exemplaire à intervalle régulier, tant que l'affichage n'est pas en train de disparaître.
      live.nextIn -= dt;
      if (live.fading === null && live.nextIn <= 0) {
        const words = def.text.split(" ").filter(Boolean);
        live.items.push(this.item(def, words[live.word % Math.max(1, words.length)] ?? "", Math.random() * Math.PI * 2));
        live.word++;
        live.nextIn = Math.max(0.05, def.interval);
      }
      for (const item of [...live.items]) {
        item.age += dt;
        const t = item.age / Math.max(def.life, 0.05);
        if (t >= 1) {
          this.dropItem(live, item);
          continue;
        }
        // Apparaît vite, s'efface sur la fin de sa vie.
        const alpha = Math.min(1, t / 0.15) * Math.min(1, (1 - t) / 0.4);
        this.position.set(at.x + Math.sin(item.phase + item.age * 3) * def.drift, at.y + def.rise * item.age + bob, at.z);
        this.place(item, def, this.position, appear * (1 + (def.growth - 1) * t));
        item.mesh.visibility = alpha * visibility;
      }
      return;
    }
    // Screen right, on the ground plane: which way a drawing that faces its travel must look.
    const camera = def.faceTravel ? this.scene.activeCamera : null;
    const right = camera ? camera.getDirection(Vector3.RightReadOnly) : null;
    live.items.forEach((item) => {
      let mirror = 1;
      if (def.layout === "orbit") {
        // Tournés vers la caméra, ils sont placés un à un sur leur cercle, avec une légère ondulation.
        const angle = item.phase * Math.PI * 2 + age * def.speed;
        if (right) {
          // Travel along the circle, seen from the camera: to the right of the screen or to the left.
          const toRight = (-Math.sin(angle) * right.x + Math.cos(angle) * right.z) * Math.sign(def.speed || 1) >= 0;
          mirror = toRight === def.facesLeft ? -1 : 1;
        }
        this.position.set(
          at.x + Math.cos(angle) * def.radius * appear,
          at.y + Math.sin(angle * 2) * 0.05 + bob,
          at.z + Math.sin(angle) * def.radius * appear,
        );
      } else this.position.set(at.x, at.y + bob, at.z);
      // Each one blinks in turn: smaller and dimmer at its lowest.
      const low = def.twinkle * (0.5 - 0.5 * Math.cos((age * def.twinkleSpeed + item.phase) * Math.PI * 2));
      this.place(item, def, this.position, appear * (1 - low), mirror, beat);
      item.mesh.visibility = visibility * (1 - low * 0.6);
    });
  }

  // Pose un exemplaire, à sa taille en mètres, ou à sa taille à l'écran (selon sa distance à la caméra).
  // mirror: -1 flips the drawing left to right; squeeze: share of its height kept (wing beat).
  private place(item: Item, def: OverlayDef, position: Vector3, scale: number, mirror = 1, squeeze = 1) {
    item.mesh.position.copyFrom(position);
    let height = def.size;
    if (def.screen) {
      const camera = this.scene.activeCamera;
      const engine = this.scene.getEngine();
      if (camera) {
        const distance = Vector3.Distance(camera.globalPosition, position);
        // Hauteur du canvas en pixels CSS : la résolution du rendu varie avec la densité de l'écran (renderScale.ts).
        const cssHeight = engine.getRenderHeight(true) * engine.getHardwareScalingLevel();
        const pixel = (2 * distance * Math.tan(camera.fov / 2)) / Math.max(1, cssHeight);
        height = def.size * pixel;
        if (def.clear) item.mesh.position.addInPlace(camera.getDirection(Vector3.UpReadOnly).scaleInPlace(def.clear * pixel));
      }
    }
    // La hauteur réglée est celle des lettres : la texture est plus haute (marges, police à 80 %, majuscule à ~70 %).
    const side = height * scale * LETTER_TO_BOX * item.box;
    item.mesh.scaling.set(side * mirror, side * squeeze, side);
  }

  private dropItem(live: Live, item: Item) {
    item.mesh.dispose(false, false);
    this.release(item.key);
    live.items = live.items.filter((i) => i !== item);
  }

  private fadeOut(live: Live) {
    if (live.fading === null) live.fading = 0;
  }

  private remove(live: Live) {
    if (!this.live.includes(live)) return;
    for (const item of [...live.items]) this.dropItem(live, item);
    this.live = this.live.filter((l) => l !== live);
  }

  private acquire(key: string, def: OverlayDef, text: string): Shared {
    let shared = this.shared.get(key);
    if (!shared) {
      const { texture, aspect, box } = drawText(this.scene, def, text);
      const material = new StandardMaterial("overlay2d", this.scene);
      material.diffuseTexture = texture;
      material.useAlphaFromDiffuseTexture = true;
      material.emissiveColor = Color3.White();
      material.diffuseColor = Color3.Black();
      material.specularColor = Color3.Black();
      material.disableLighting = true;
      material.disableDepthWrite = true;
      material.backFaceCulling = false;
      if (def.glow) material.alphaMode = Constants.ALPHA_ADD;
      shared = { material, aspect, box, users: 0 };
      this.shared.set(key, shared);
    }
    shared.users++;
    return shared;
  }

  private release(key: string) {
    const shared = this.shared.get(key);
    if (!shared || --shared.users > 0) return;
    shared.material.dispose(true, true);
    this.shared.delete(key);
  }
}

// An overlay shows an icon of the game instead of a text when its text is "icon:<name>" (the name of a file of
// src/icons or src/icons/effects, without .svg): same color, outline and size settings. The icons are handed over by the page (see
// overlayIcons.ts), since this module is also loaded by the tests, outside a browser.
let iconLookup: (name: string) => string | null = () => null;
export function setOverlayIcons(lookup: (name: string) => string | null) {
  iconLookup = lookup;
}
const ICON_TEXT = /^icon:([\w-]+)$/;

// A path of an icon: its own color when the file gives one (currentColor: the overlay's), and where it stands.
interface IconPath {
  d: string;
  fill: string | null;
  x: number;
  y: number;
  scale: number;
}

// Paths of an icon and the side of its square view box, or null when the text names no known icon.
function iconOf(text: string): { paths: IconPath[]; side: number } | null {
  const name = ICON_TEXT.exec(text.trim())?.[1];
  const svg = name ? iconLookup(name) : null;
  if (!svg) return null;
  const paths = [...svg.matchAll(/<path\s([^>]*)>/g)].flatMap(([, attributes]) => {
    const d = /(?:^|\s)d="([^"]+)"/.exec(attributes)?.[1];
    if (!d) return [];
    const fill = /(?:^|\s)fill="([^"]+)"/.exec(attributes)?.[1];
    // The only placement the icons use: transform="translate(x y) scale(s)".
    const placed = /transform="translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)"/.exec(attributes);
    const [x, y, scale] = placed ? [Number(placed[1]), Number(placed[2]), Number(placed[3])] : [0, 0, 1];
    return [{ d, fill: fill && fill !== "currentColor" ? fill : null, x, y, scale }];
  });
  const side = Number(/viewBox="0 0 ([\d.]+)/.exec(svg)?.[1] ?? 512);
  return paths.length ? { paths, side } : null;
}

const fontOf = (def: OverlayDef) => `${def.bold ? "800" : "500"} ${TEXT_HEIGHT * 0.8}px system-ui, "Apple Symbols", "Segoe UI Symbol", sans-serif`;

// Texte dessiné sur une texture transparente, à la hauteur TEXT_HEIGHT, avec son contour.
function drawText(scene: Scene, def: OverlayDef, text: string): { texture: DynamicTexture; aspect: number; box: number } {
  const icon = iconOf(text);
  const font = fontOf(def);
  const outline = def.outlineWidth * TEXT_HEIGHT;
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = font;
  const width = Math.ceil((icon ? TEXT_HEIGHT : measure.measureText(text || " ").width) + outline * 2 + 8);
  // Marge en haut et en bas pour le contour et les symboles plus hauts que les lettres.
  const pad = Math.ceil(outline + TEXT_HEIGHT * 0.15);
  const height = TEXT_HEIGHT + pad * 2;
  // Texture aux dimensions puissances de deux (mipmaps), le texte dessiné à sa taille dedans.
  const texture = new DynamicTexture("overlay2d", { width: pow2(width), height: pow2(height) }, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const sx = pow2(width) / width;
  const sy = pow2(height) / height;
  ctx.clearRect(0, 0, pow2(width), pow2(height));
  ctx.save();
  ctx.scale(sx, sy);
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.globalAlpha = def.alpha;
  ctx.lineJoin = "round";
  ctx.strokeStyle = def.outline;
  ctx.fillStyle = def.color;
  if (icon) {
    // The icon fills a square of TEXT_HEIGHT, centered; its outline keeps the thickness asked in text units.
    const zoom = TEXT_HEIGHT / icon.side;
    ctx.translate((width - TEXT_HEIGHT) / 2, (height - TEXT_HEIGHT) / 2);
    ctx.scale(zoom, zoom);
    ctx.lineWidth = (outline * 2) / zoom;
    for (const part of icon.paths) {
      const path = new Path2D(part.d);
      ctx.save();
      ctx.translate(part.x, part.y);
      ctx.scale(part.scale, part.scale);
      ctx.lineWidth = (outline * 2) / zoom / part.scale;
      ctx.fillStyle = part.fill ?? def.color;
      // Only the parts in the overlay's color are outlined: the others are details drawn inside them.
      if (outline > 0 && part.fill === null) ctx.stroke(path);
      ctx.fill(path);
      ctx.restore();
    }
  } else {
    if (outline > 0) {
      ctx.lineWidth = outline * 2;
      ctx.strokeText(text, width / 2, height / 2);
    }
    ctx.fillText(text, width / 2, height / 2);
  }
  ctx.restore();
  texture.hasAlpha = true;
  texture.update();
  return { texture, aspect: width / height, box: height / TEXT_HEIGHT };
}

function pow2(value: number): number {
  return 2 ** Math.ceil(Math.log2(Math.max(1, value)));
}
