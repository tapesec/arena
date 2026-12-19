// Ambiance des deux rives (voir « Le lore de la nouvelle arène » dans gdd.md) : de petites particules qui vivent autour
// du point regardé, selon la rive où elles naissent. L'Aube : pollen doré, papillons, reflets sur l'eau. Le Crépuscule :
// lucioles froides, brume basse (discrète, à hauteur de chevilles : elle ne cache ni les marques au sol ni les lignes
// de vue). Seule une bulle autour du point regardé est animée : le coût ne dépend pas de la taille de la carte.
// Chaque sorte est un SolidParticleSystem (un appel de dessin), animé ici chaque image.
import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { SolidParticle } from "@babylonjs/core/Particles/solidParticle";
import { SolidParticleSystem } from "@babylonjs/core/Particles/solidParticleSystem";
import type { Scene } from "@babylonjs/core/scene";
import type { MapEmitterKind } from "@arena/shared";
import { BANK } from "./bankLighting";
import { LOW_POWER } from "./touch";

export interface AmbienceWorld {
  // Hauteur du sol (m).
  height(x: number, z: number): number;
  // Rive en (x, z) (BANK).
  bank(x: number, z: number): number;
  // Surface de l'eau en (x, z) (m ; -Infinity : pas d'eau).
  waterSurface(x: number, z: number): number;
  // Moitié du côté de la zone animée (m) : rien ne naît ni ne dérive au-delà (la carte, plus le bord de la couronne).
  half: number;
}

// Rayon de la bulle animée autour du point regardé (m).
export const AMBIENCE_RADIUS = 30;

type Shape = (ctx: CanvasRenderingContext2D, size: number) => void;

interface Kind {
  name: string;
  count: number;
  // Rive où naissent les particules (sortes des rives), ou -1 pour celles des émetteurs posés sur les décors.
  bank: number;
  // Émetteurs de cette sorte (voir MapEmitter) : les particules naissent sur l'un d'eux, proche du point regardé.
  source?: MapEmitterKind;
  // Lancées seulement par emit (pas, éclaboussures du personnage), jamais d'elles-mêmes.
  emitOnly?: boolean;
  // Pluie (voir updateRain) : gouttes qui tombent dans la bulle, selon l'averse en cours et la rive.
  rain?: boolean;
  // Émetteurs : écart au point de départ (m), vitesse verticale (m/s, négative : chute), vitesse de côté au hasard
  // (m/s), pesanteur (m/s²), grossissement sur la vie (1 : double), balancement de côté (m/s ; feuilles).
  spread?: number;
  rise?: number;
  scatter?: number;
  gravity?: number;
  grow?: number;
  sway?: number;
  // Vent (m/s, vers +x et un peu +z) : la fumée penche.
  wind?: number;
  shape: Shape;
  additive: boolean;
  // Couché sur le sol (brume) plutôt que tourné vers la caméra.
  flat?: boolean;
  colors: Color3[];
  // Opacité au plus fort.
  alpha: number;
  size: [number, number];
  life: [number, number];
  // Hauteur au-dessus du sol (ou de l'eau pour BANK.water).
  above: [number, number];
  // Vitesse de dérive (m/s).
  speed: number;
  // Part de la vie pour apparaître et pour s'effacer.
  fade: number;
  // Comportements : battement d'ailes (Hz), virages en zigzag (rad/s), clignotement (Hz), balancement vertical (m).
  flap?: number;
  zigzag?: number;
  blink?: number;
  bob?: number;
  // Rotation lente (rad/s ; brume).
  spin?: number;
  // Visible surtout le jour (reflets) : s'efface avec la nuit.
  daylight?: boolean;
  // Disparaît en touchant le sol ou l'eau (gouttes qui tombent du Kraken) au lieu d'y rester posée.
  vanish?: boolean;
}

// État d'une particule, à côté de celle du SPS.
interface Mote {
  x: number;
  z: number;
  // Émetteurs : hauteur et vitesse.
  y: number;
  vx: number;
  vy: number;
  vz: number;
  above: number;
  heading: number;
  age: number;
  life: number;
  size: number;
  phase: number;
  color: Color3;
  // Vivante (sinon cachée, en attente d'une place sur sa rive).
  alive: boolean;
  // Émetteurs : posée au sol (feuille, goutte), elle ne bouge plus.
  landed: boolean;
}

const KINDS: Kind[] = [
  {
    name: "pollen",
    count: 160,
    bank: BANK.aube,
    shape: dot,
    additive: true,
    colors: [new Color3(1, 0.86, 0.5), new Color3(1, 0.95, 0.7)],
    alpha: 0.7,
    size: [0.07, 0.14],
    life: [6, 12],
    above: [0.3, 2.6],
    speed: 0.18,
    fade: 0.25,
    zigzag: 0.6,
    bob: 0.15,
  },
  {
    name: "butterfly",
    count: 18,
    bank: BANK.aube,
    shape: butterfly,
    additive: false,
    colors: [new Color3(1, 0.88, 0.3), new Color3(1, 1, 0.94), new Color3(1, 0.6, 0.22), new Color3(0.62, 0.8, 1)],
    alpha: 1,
    size: [0.3, 0.4],
    life: [10, 18],
    above: [0.3, 1.5],
    speed: 1.1,
    fade: 0.08,
    flap: 9,
    zigzag: 3,
    bob: 0.25,
  },
  {
    name: "glint",
    count: 60,
    bank: BANK.water,
    shape: star,
    additive: true,
    colors: [new Color3(1, 1, 0.9)],
    alpha: 0.8,
    size: [0.08, 0.18],
    life: [0.3, 0.8],
    above: [0.03, 0.05],
    speed: 0,
    fade: 0.45,
    daylight: true,
  },
  {
    // Ronds dans l'eau : de petits cercles qui s'élargissent et s'effacent, ici et là (gouttes, poissons…).
    name: "ripple",
    count: 12,
    bank: BANK.water,
    shape: ring,
    additive: false,
    flat: true,
    colors: [new Color3(0.85, 0.92, 0.96)],
    alpha: 0.45,
    size: [0.25, 0.4],
    life: [1.6, 2.6],
    above: [0.02, 0.02],
    speed: 0,
    fade: 0.15,
    grow: 3,
  },
  {
    name: "firefly",
    count: 60,
    bank: BANK.crepuscule,
    shape: dot,
    additive: true,
    colors: [new Color3(0.6, 1, 0.75), new Color3(0.55, 0.9, 1)],
    alpha: 1,
    size: [0.2, 0.3],
    life: [6, 11],
    above: [0.3, 2.2],
    speed: 0.4,
    fade: 0.2,
    zigzag: 1.2,
    blink: 0.45,
    bob: 0.3,
  },
  {
    name: "mist",
    count: 36,
    bank: BANK.crepuscule,
    shape: puff,
    additive: false,
    flat: true,
    colors: [new Color3(0.75, 0.8, 0.95)],
    alpha: 0.28,
    size: [5, 9],
    life: [14, 22],
    above: [0.25, 0.35],
    speed: 0.2,
    fade: 0.35,
    spin: 0.05,
  },
  {
    name: "smoke",
    count: 90,
    bank: -1,
    source: "smoke",
    shape: puff,
    additive: false,
    colors: [new Color3(0.4, 0.4, 0.43), new Color3(0.52, 0.52, 0.55)],
    alpha: 0.2,
    size: [0.4, 0.7],
    life: [4, 6],
    above: [0, 0],
    speed: 0,
    fade: 0.3,
    spread: 0.15,
    rise: 0.8,
    scatter: 0.1,
    grow: 3,
    wind: 0.35,
    spin: 0.4,
  },
  {
    name: "embers",
    count: 70,
    bank: -1,
    source: "embers",
    shape: dot,
    additive: true,
    colors: [new Color3(1, 0.55, 0.15), new Color3(1, 0.8, 0.3)],
    alpha: 1,
    size: [0.05, 0.09],
    life: [1, 2.2],
    above: [0, 0],
    speed: 0,
    fade: 0.2,
    spread: 0.25,
    rise: 1.4,
    scatter: 0.35,
    blink: 2.5,
  },
  {
    // Glowing ashes of a big fire: they fly high above it, drift with the wind and go out.
    name: "ashes",
    count: 170,
    bank: -1,
    source: "ashes",
    shape: dot,
    additive: true,
    colors: [new Color3(1, 0.55, 0.15), new Color3(1, 0.8, 0.3)],
    alpha: 1,
    size: [0.07, 0.14],
    life: [1.8, 3.6],
    above: [0, 0],
    speed: 0,
    fade: 0.25,
    spread: 0.5,
    rise: 1.7,
    scatter: 0.55,
    wind: 0.7,
    sway: 0.35,
    blink: 2,
  },
  {
    name: "leaves",
    count: 40,
    bank: -1,
    source: "leaves",
    shape: leaf,
    additive: false,
    colors: [new Color3(0.62, 0.38, 0.16), new Color3(0.8, 0.5, 0.18), new Color3(0.55, 0.45, 0.22)],
    alpha: 1,
    size: [0.14, 0.2],
    life: [5, 8],
    above: [0, 0],
    speed: 0,
    fade: 0.12,
    spread: 1.6,
    rise: -0.55,
    scatter: 0.1,
    sway: 0.6,
    spin: 2,
  },
  {
    name: "spray",
    count: 80,
    bank: -1,
    source: "spray",
    shape: dot,
    additive: true,
    colors: [new Color3(0.8, 0.9, 1)],
    alpha: 0.5,
    size: [0.05, 0.1],
    life: [0.8, 1.3],
    above: [0, 0],
    speed: 0,
    fade: 0.2,
    spread: 0.2,
    rise: 2.2,
    scatter: 0.6,
    gravity: 4,
  },
  {
    // Personnage dans l'eau : un rond autour des jambes qui s'élargit (à la suite en marchant : un sillage).
    name: "wade-ring",
    // Assez pour une mêlée dans l'eau (chaque personnage qui y marche laisse son sillage).
    count: 96,
    bank: -1,
    emitOnly: true,
    shape: ring,
    additive: false,
    flat: true,
    colors: [new Color3(0.88, 0.94, 0.97)],
    alpha: 0.6,
    size: [0.7, 0.8],
    life: [1.1, 1.4],
    above: [0, 0],
    speed: 0,
    fade: 0.1,
    grow: 2.2,
  },
  {
    // Éclaboussures d'un pas dans l'eau en courant.
    name: "wade-splash",
    count: 240,
    bank: -1,
    emitOnly: true,
    shape: dot,
    additive: true,
    colors: [new Color3(0.85, 0.93, 1)],
    alpha: 0.75,
    size: [0.05, 0.09],
    life: [0.45, 0.7],
    above: [0, 0],
    speed: 0,
    fade: 0.2,
    spread: 0.25,
    rise: 1.9,
    scatter: 0.9,
    gravity: 9,
  },
  // A character walking on sand (the arena): the sand stirred where the foot lands, a few grains kicked up, and a
  // little dust that hangs and drifts away.
  {
    name: "sand-print",
    count: 160,
    bank: -1,
    emitOnly: true,
    shape: puff,
    additive: false,
    flat: true,
    colors: [new Color3(0.66, 0.54, 0.36), new Color3(0.74, 0.62, 0.42)],
    alpha: 0.5,
    size: [0.4, 0.55],
    life: [1.4, 2],
    above: [0, 0],
    speed: 0,
    fade: 0.3,
    spread: 0.1,
    grow: 0.35,
  },
  {
    name: "sand-kick",
    count: 320,
    bank: -1,
    emitOnly: true,
    shape: dot,
    additive: false,
    colors: [new Color3(0.9, 0.78, 0.56), new Color3(0.78, 0.66, 0.46)],
    alpha: 0.9,
    size: [0.04, 0.08],
    life: [0.35, 0.55],
    above: [0, 0],
    speed: 0,
    fade: 0.2,
    spread: 0.15,
    rise: 1.5,
    scatter: 1,
    gravity: 9,
  },
  {
    name: "sand-dust",
    count: 120,
    bank: -1,
    emitOnly: true,
    shape: puff,
    additive: false,
    colors: [new Color3(0.93, 0.85, 0.68), new Color3(0.86, 0.77, 0.6)],
    alpha: 0.4,
    size: [0.45, 0.7],
    life: [0.8, 1.3],
    above: [0, 0],
    speed: 0,
    fade: 0.35,
    spread: 0.2,
    rise: 0.35,
    scatter: 0.4,
    grow: 1.3,
  },
  // Le Kraken dans l'étang (voir game/bossModel.ts) : grands ronds autour de son corps, couronne d'écume, gerbes (coups
  // de fouet, tentacules qui fendent l'eau), vague de son arrivée.
  {
    name: "kraken-ring",
    count: 24,
    bank: -1,
    emitOnly: true,
    shape: ring,
    additive: false,
    flat: true,
    colors: [new Color3(0.86, 0.93, 0.97)],
    alpha: 0.5,
    size: [2.2, 2.6],
    life: [2.4, 3],
    above: [0, 0],
    speed: 0,
    fade: 0.15,
    grow: 2.6,
  },
  {
    // Ronds là où ses tentacules frôlent l'eau (à part de ceux des joueurs, qu'ils ne doivent pas épuiser).
    name: "kraken-touch",
    count: 140,
    bank: -1,
    emitOnly: true,
    shape: ring,
    additive: false,
    flat: true,
    colors: [new Color3(0.88, 0.94, 0.97)],
    alpha: 0.55,
    size: [0.8, 1],
    life: [1.1, 1.4],
    above: [0, 0],
    speed: 0,
    fade: 0.1,
    grow: 2.2,
  },
  {
    name: "kraken-foam",
    count: 90,
    bank: -1,
    emitOnly: true,
    shape: puff,
    additive: false,
    flat: true,
    colors: [new Color3(0.93, 0.97, 1), new Color3(0.82, 0.9, 0.95)],
    alpha: 0.42,
    size: [0.7, 1.2],
    life: [1.6, 2.6],
    above: [0, 0],
    speed: 0,
    fade: 0.35,
    spread: 0.3,
    grow: 0.6,
  },
  {
    name: "kraken-splash",
    count: 260,
    bank: -1,
    emitOnly: true,
    shape: dot,
    additive: true,
    colors: [new Color3(0.85, 0.93, 1)],
    alpha: 0.8,
    size: [0.1, 0.2],
    life: [0.6, 1],
    above: [0, 0],
    speed: 0,
    fade: 0.2,
    spread: 0.6,
    rise: 3.6,
    scatter: 2,
    gravity: 9,
  },
  {
    // Colonne d'eau du Fracas des abysses : de l'eau qui jaillit d'un coup vers le haut et retombe.
    name: "kraken-column",
    count: 560,
    bank: -1,
    emitOnly: true,
    shape: puff,
    additive: false,
    colors: [new Color3(0.9, 0.96, 1), new Color3(0.7, 0.85, 0.95)],
    alpha: 0.8,
    size: [0.8, 1.4],
    life: [1.3, 1.7],
    above: [0, 0],
    speed: 0,
    fade: 0.3,
    spread: 1.5,
    rise: 11,
    scatter: 0.8,
    gravity: 12,
    grow: 0.4,
  },
  {
    // Gouttes qui tombent de ses tentacules et de ses chaînes hors de l'eau (vie plus longue que la plus haute chute).
    name: "kraken-drip",
    count: 80,
    bank: -1,
    emitOnly: true,
    vanish: true,
    shape: dot,
    additive: true,
    colors: [new Color3(0.85, 0.93, 1), new Color3(0.75, 0.88, 0.96)],
    alpha: 0.9,
    size: [0.1, 0.15],
    life: [2.2, 2.4],
    above: [0, 0],
    speed: 0,
    fade: 0.02,
    // Pas d'écart de côté : elle tombe d'aplomb, là où son rond l'attend.
    gravity: 9.8,
  },
  {
    // Petit rond où une goutte tombe.
    name: "kraken-drop",
    count: 40,
    bank: -1,
    emitOnly: true,
    shape: ring,
    additive: false,
    flat: true,
    colors: [new Color3(0.88, 0.94, 0.97)],
    alpha: 0.5,
    size: [0.22, 0.3],
    life: [0.7, 0.9],
    above: [0, 0],
    speed: 0,
    fade: 0.1,
    grow: 2,
  },
  {
    // Encre qu'il perd à chaque palier de vie (75, 50, 25 %) : des nuages noirs qui s'étalent sur l'eau.
    name: "kraken-ink",
    count: 42,
    bank: -1,
    emitOnly: true,
    shape: puff,
    additive: false,
    flat: true,
    colors: [new Color3(0.01, 0.01, 0.02), new Color3(0.05, 0.02, 0.08)],
    alpha: 0.9,
    size: [3, 4.5],
    life: [4, 5.5],
    above: [0, 0],
    speed: 0,
    fade: 0.2,
    spread: 0.6,
    grow: 1.3,
    spin: 0.15,
  },
  {
    // Vague qui s'étale quand il sort de l'eau, à son arrivée (voir game/bossIntro.ts).
    name: "kraken-wave",
    count: 4,
    bank: -1,
    emitOnly: true,
    shape: ring,
    additive: false,
    flat: true,
    colors: [new Color3(0.9, 0.96, 1)],
    alpha: 0.75,
    size: [1.6, 1.6],
    life: [0.9, 0.9],
    above: [0, 0],
    speed: 0,
    fade: 0.3,
    grow: 6,
  },
  {
    // Averses du Crépuscule : des traits fins qui tombent droit.
    name: "rain",
    count: 900,
    bank: BANK.crepuscule,
    rain: true,
    shape: streak,
    additive: false,
    colors: [new Color3(0.75, 0.8, 0.92)],
    alpha: 0.38,
    size: [0.55, 0.8],
    life: [1, 1],
    above: [7, 13],
    speed: 0,
    fade: 0.1,
  },
  {
    // Impact d'une goutte sur l'eau : un petit rond vite effacé.
    name: "rain-ring",
    count: 220,
    bank: -1,
    emitOnly: true,
    shape: ring,
    additive: false,
    flat: true,
    colors: [new Color3(0.85, 0.9, 0.97)],
    alpha: 0.5,
    size: [0.12, 0.18],
    life: [0.45, 0.65],
    above: [0, 0],
    speed: 0,
    fade: 0.1,
    grow: 2.5,
  },
  {
    // Impact d'une goutte au sol : deux ou trois gouttelettes qui rebondissent.
    name: "rain-splash",
    count: 270,
    bank: -1,
    emitOnly: true,
    shape: dot,
    additive: true,
    colors: [new Color3(0.8, 0.86, 0.95)],
    alpha: 0.45,
    size: [0.03, 0.05],
    life: [0.25, 0.4],
    above: [0, 0],
    speed: 0,
    fade: 0.2,
    spread: 0.05,
    rise: 1.2,
    scatter: 0.6,
    gravity: 9,
  },
];

// Averses : temps sec puis averse, en boucle (s), et montée ou descente de l'averse (constante de temps, s).
const RAIN_DRY: [number, number] = [40, 90];
const RAIN_SHOWER: [number, number] = [30, 60];
const RAIN_RAMP = 4;
// Force d'une averse (part des gouttes au plus) : tirée au hasard pour chacune, puis ondulant pendant l'averse ; jamais
// toutes les gouttes, pour ne pas masquer les effets des sorts.
const RAIN_PEAK: [number, number] = [0.35, 0.65];
// Vitesse de chute (m/s) et vent (m/s, vers +x et un peu +z).
// Pluie qui tombe droit, sans rafales de vent (la pluie battante, penchée et serrée, ne rendait pas bien).
const RAIN_FALL = 9;
const RAIN_WIND = 0.3;

// Un émetteur posé sur un décor : sa sorte et sa position dans le monde.
export interface AmbienceSource {
  kind: MapEmitterKind;
  // Its own colors, in place of those of the kind.
  colors?: Color3[];
  x: number;
  y: number;
  z: number;
}

interface Layer {
  kind: Kind;
  sps: SolidParticleSystem;
  mesh: Mesh;
  motes: Mote[];
  // Au moins une particule affichée à la dernière mise à jour : sinon, tant qu'aucune ne vit, la couche n'est ni
  // recalculée ni renvoyée à la carte graphique (la pluie par temps sec : 900 gouttes).
  shown: boolean;
}

// Téléphones, tablettes et Safari : un tiers des particules (mesuré le 2026-11-30 : plus de 30 ms par image sur iPhone
// pour les 2 300 particules, contre 0,6 ms sur un Mac ; le 2026-12-06 : 8,6 ms dans Safari sur Mac, sous la pluie).
const AMBIENCE_DENSITY = LOW_POWER ? 0.35 : 1;
// Sur ces appareils, les particules ne sont recalculées qu'une image sur deux (avec le temps des deux images) : elles
// dérivent lentement, l'œil ne voit pas la différence.
const AMBIENCE_EVERY = LOW_POWER ? 2 : 1;

// Recalcule les particules d'une couche, s'il y a quelque chose à montrer ou à effacer. Les particules mortes sont
// invisibles (isVisible) : le SPS les écrase une fois (taille nulle), puis les saute. Une couche sans particule vivante
// n'est plus dessinée.
function commit(layer: Layer, alive: boolean) {
  if (alive || layer.shown) layer.sps.setParticles();
  layer.shown = alive;
  layer.mesh.isVisible = alive;
}

export class Ambience {
  private layers: Layer[] = [];
  private time = 0;
  private frame = 0;
  private skippedDt = 0;
  private enabled = true;
  private sources: AmbienceSource[] = [];
  // Averse en cours : force (0 à 1), force visée, et temps avant le prochain changement (s).
  private rainLevel = 0;
  private rainTarget = 0;
  private rainTimer = 20 + Math.random() * 30;
  // Émetteurs de chaque sorte proches du point regardé (refaits quand il bouge de plus de 2 m ou quand la liste change).
  private near = new Map<MapEmitterKind, AmbienceSource[]>();
  private nearAt: { x: number; z: number } | null = null;

  // Émetteurs posés sur les décors (toute la carte).
  setSources(sources: AmbienceSource[]) {
    this.sources = sources;
    this.nearAt = null;
  }

  constructor(private readonly scene: Scene) {
    for (const kind of KINDS) this.layers.push(this.createLayer(kind));
  }

  private createLayer(kind: Kind): Layer {
    const sps = new SolidParticleSystem(`ambience-${kind.name}`, this.scene, { updatable: true, isPickable: false });
    const plane = CreatePlane("ambience-quad", { size: 1 }, this.scene);
    sps.addShape(plane, Math.max(1, Math.round(kind.count * AMBIENCE_DENSITY)));
    plane.dispose();
    const mesh = sps.buildMesh();
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.hasVertexAlpha = true;
    // Ordre des transparents : la boîte du SPS reste celle d'une particule à l'origine, le tri par distance serait faux.
    // La brume juste après l'eau (sous le reste), les autres après.
    if (kind.flat) mesh.alphaIndex = 1;
    sps.billboard = !kind.flat;
    sps.computeParticleTexture = false;
    sps.computeParticleVertex = false;
    const texture = new DynamicTexture(`ambience-${kind.name}`, 64, this.scene, true);
    const ctx = texture.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 64, 64);
    kind.shape(ctx, 64);
    texture.hasAlpha = true;
    texture.update();
    const material = new StandardMaterial(`ambience-${kind.name}`, this.scene);
    material.disableLighting = true;
    material.diffuseTexture = texture;
    material.useAlphaFromDiffuseTexture = true;
    // Sans éclairage, seule la couleur « émise » passe : blanche, elle laisse voir la texture teintée par particule.
    material.emissiveColor = Color3.White();
    material.specularColor = Color3.Black();
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.alphaMode = kind.additive ? Constants.ALPHA_ADD : Constants.ALPHA_COMBINE;
    // Sans brume de l'horizon : les particules restent dans la bulle proche.
    material.fogEnabled = false;
    mesh.material = material;
    const motes: Mote[] = sps.particles.map(() => ({ x: 0, z: 0, y: 0, vx: 0, vy: 0, vz: 0, above: 0, heading: 0, age: 0, life: 0, size: 0, phase: 0, color: kind.colors[0], alive: false, landed: false }));
    for (const particle of sps.particles) {
      particle.color = new Color4(1, 1, 1, 0);
      particle.isVisible = false;
      if (kind.flat) particle.rotation.x = Math.PI / 2;
    }
    sps.setParticles();
    // Rien de vivant au départ : couche cachée (voir commit).
    mesh.isVisible = false;
    // Vie étalée : au premier passage, toutes ne renaissent pas ensemble.
    for (const mote of motes) mote.age = -Math.random() * kind.life[1];
    return { kind, sps, mesh, motes, shown: false };
  }

  // Lance « count » particules de la sorte « name » en (x, y, z) (pas du personnage dans l'eau…), si elles sont libres.
  // scale : taille des particules (1 : celle de la sorte ; les ronds des colonnes du Fracas suivent leur rayon).
  emit(name: string, x: number, y: number, z: number, count = 1, scale = 1) {
    if (!this.enabled) return;
    const layer = this.layers.find((l) => l.kind.name === name);
    if (!layer) return;
    for (const mote of layer.motes) {
      if (count <= 0) break;
      if (mote.alive) continue;
      launch(layer.kind, mote, x, y, z);
      mote.size *= scale;
      count--;
    }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    for (const layer of this.layers) layer.mesh.setEnabled(enabled);
  }

  // Une image : « at » est le point regardé (null : rien), « night » la part de nuit (0 : l'Aube, 1 : le Crépuscule).
  update(at: { x: number; z: number } | null, frameDt: number, night: number, world: AmbienceWorld) {
    if (!this.enabled || !at) return;
    // Une image sur AMBIENCE_EVERY : le temps des images sautées est rattrapé à la suivante.
    this.skippedDt += frameDt;
    if (++this.frame % AMBIENCE_EVERY !== 0) return;
    const dt = this.skippedDt;
    this.skippedDt = 0;
    this.time += dt;
    if (!this.nearAt || Math.hypot(at.x - this.nearAt.x, at.z - this.nearAt.z) > 2) {
      this.nearAt = { ...at };
      this.near.clear();
      const reach = AMBIENCE_RADIUS + 10;
      for (const source of this.sources) {
        if (Math.hypot(source.x - at.x, source.z - at.z) > reach) continue;
        const list = this.near.get(source.kind) ?? [];
        list.push(source);
        this.near.set(source.kind, list);
      }
    }
    // Averses : sec puis pluie, en boucle ; la force monte et retombe en quelques secondes.
    this.rainTimer -= dt;
    if (this.rainTimer <= 0) {
      this.rainTarget = this.rainTarget ? 0 : lerp(RAIN_PEAK[0], RAIN_PEAK[1], Math.random());
      const [a, b] = this.rainTarget ? RAIN_SHOWER : RAIN_DRY;
      this.rainTimer = lerp(a, b, Math.random());
    }
    this.rainLevel += (this.rainTarget - this.rainLevel) * (1 - Math.exp(-dt / RAIN_RAMP));
    for (const layer of this.layers) {
      if (layer.kind.rain) this.updateRain(layer, at, dt, world);
      else if (layer.kind.source || layer.kind.emitOnly) this.updateSourceLayer(layer, dt, world);
      else this.updateLayer(layer, at, dt, night, world);
    }
  }

  // Force de l'averse (0 à 1), pour la lumière ou le son.
  get rain(): number {
    return this.rainLevel;
  }

  // Pluie : chaque goutte part haut au-dessus d'un point de la bulle et tombe ; arrivée au sol (ou sur l'eau), elle fait
  // un rond ou des gouttelettes, puis repart. Il en tombe selon la force de l'averse et la rive du point : partout au
  // Crépuscule, un peu au-dessus de la rivière, jamais à l'Aube.
  private updateRain(layer: Layer, at: { x: number; z: number }, dt: number, world: AmbienceWorld) {
    const { kind, sps, motes } = layer;
    // La densité ondule pendant l'averse (rafales), de ±20 %, sans dépasser le plafond.
    const gust = 1 + 0.12 * Math.sin(this.time * 0.37) + 0.08 * Math.sin(this.time * 0.91 + 1.3);
    const active = Math.round(sps.nbParticles * Math.min(RAIN_PEAK[1], this.rainLevel * gust));
    // Temps sec et plus une goutte en l'air : rien à faire.
    if (active === 0 && !layer.shown) return;
    let alive = false;
    for (let i = 0; i < sps.particles.length; i++) {
      const mote = motes[i];
      const particle = sps.particles[i];
      if (mote.alive) {
        mote.x += RAIN_WIND * dt;
        mote.z += RAIN_WIND * 0.4 * dt;
        mote.y -= RAIN_FALL * dt;
        const surface = world.waterSurface(mote.x, mote.z);
        const floor = Math.max(world.height(mote.x, mote.z), surface);
        if (mote.y <= floor || Math.hypot(mote.x - at.x, mote.z - at.z) > AMBIENCE_RADIUS * 1.15) {
          mote.alive = false;
          // Une goutte sur trois fait un impact visible.
          if (mote.y <= floor && Math.random() < 0.33) {
            if (surface >= floor - 1e-3 && Number.isFinite(surface)) this.emit("rain-ring", mote.x, surface + 0.02, mote.z);
            else this.emit("rain-splash", mote.x, floor + 0.02, mote.z, 2);
          }
        }
      }
      if (!mote.alive && i < active) {
        // Nouvelle goutte, si la rive du point en veut.
        const r = AMBIENCE_RADIUS * Math.sqrt(Math.random());
        const a = Math.random() * Math.PI * 2;
        const x = at.x + Math.cos(a) * r;
        const z = at.z + Math.sin(a) * r;
        const bank = world.bank(x, z);
        const share = bank === BANK.crepuscule ? 1 : bank === BANK.water ? 0.35 : 0;
        if (Math.random() < share) {
          mote.alive = true;
          mote.x = x;
          mote.z = z;
          // Hauteur de départ au hasard : les gouttes ne tombent pas toutes ensemble.
          mote.y = world.height(x, z) + lerp(kind.above[0], kind.above[1], Math.random());
          // Hauteur de départ, pour l'apparition en fondu.
          mote.above = mote.y;
          mote.size = lerp(kind.size[0], kind.size[1], Math.random());
        }
      }
      if (!mote.alive) {
        particle.isVisible = false;
        continue;
      }
      alive = true;
      particle.isVisible = true;
      particle.position.set(mote.x, mote.y, mote.z);
      // Apparition en fondu sur les deux premiers mètres de chute : pas de goutte qui surgit d'un coup.
      particle.color!.set(kind.colors[0].r, kind.colors[0].g, kind.colors[0].b, kind.alpha * Math.min(1, (mote.above - mote.y) / 2));
      // Trait fin et long, vertical (le dessin est vertical).
      particle.scaling.set(0.07, mote.size, 1);
      particle.rotation.z = 0;
    }
    commit(layer, alive);
  }

  // Particules d'émetteurs : nées sur un émetteur proche (au hasard), elles montent, tombent ou retombent, puis
  // s'effacent ; sans émetteur proche, elles restent cachées.
  private updateSourceLayer(layer: Layer, dt: number, world: AmbienceWorld) {
    const { kind, sps, motes } = layer;
    const sources = kind.source ? (this.near.get(kind.source) ?? []) : [];
    const t = this.time;
    let alive = false;
    for (let i = 0; i < sps.particles.length; i++) {
      const mote = motes[i];
      const particle = sps.particles[i];
      mote.age += dt;
      if (mote.age >= mote.life) {
        if (kind.emitOnly) {
          // Lancée par emit seulement : elle attend le prochain pas.
          mote.alive = false;
          mote.life = Infinity;
        } else {
          const source = sources.length ? sources[Math.floor(Math.random() * sources.length)] : null;
          if (source) {
            launch(kind, mote, source.x, source.y, source.z);
            if (source.colors) mote.color = source.colors[Math.floor(Math.random() * source.colors.length)];
          }
          else {
            mote.alive = false;
            mote.age = 0;
            mote.life = 0.3 + Math.random() * 0.5;
          }
        }
      }
      if (!mote.alive) {
        particle.isVisible = false;
        continue;
      }
      alive = true;
      particle.isVisible = true;
      const life = mote.age / mote.life;
      if (!mote.landed) {
        mote.vy -= (kind.gravity ?? 0) * dt;
        const sway = kind.sway ? Math.sin(t * 2 + mote.phase) * kind.sway : 0;
        const wind = (kind.wind ?? 0) * life;
        mote.x += (mote.vx + sway + wind) * dt;
        mote.z += (mote.vz + sway * 0.5 + wind * 0.4) * dt;
        mote.y += mote.vy * dt;
        // Ce qui tombe (feuilles, gouttes) s'arrête au sol ou sur l'eau ; ce qui monte (fumée, braises) n'est pas retenu,
        // même né au ras du sol.
        const floor = Math.max(world.height(mote.x, mote.z), world.waterSurface(mote.x, mote.z)) + 0.02;
        if (mote.vy <= 0 && mote.y <= floor) {
          mote.y = floor;
          mote.landed = true;
          // Finie : invisible dès cette image, relancée ensuite.
          if (kind.vanish) mote.age = mote.life;
        }
      }
      const landed = mote.landed;
      particle.position.set(mote.x, mote.y, mote.z);
      let alpha = kind.alpha * Math.min(1, life / kind.fade, (1 - life) / kind.fade);
      if (kind.blink) alpha *= 0.55 + 0.45 * Math.sin(t * Math.PI * 2 * kind.blink + mote.phase);
      particle.color!.set(mote.color.r, mote.color.g, mote.color.b, Math.max(0, alpha));
      const size = mote.size * (1 + (kind.grow ?? 0) * life);
      particle.scaling.set(size, size, size);
      if (kind.spin && !landed) particle.rotation.z = mote.phase + t * kind.spin * (mote.phase > Math.PI ? 1 : -1);
    }
    commit(layer, alive);
  }

  private updateLayer(layer: Layer, at: { x: number; z: number }, dt: number, night: number, world: AmbienceWorld) {
    const { kind, sps, motes } = layer;
    const particles = sps.particles;
    let alive = false;
    for (let i = 0; i < particles.length; i++) {
      const mote = motes[i];
      const particle = particles[i];
      mote.age += dt;
      const far = Math.hypot(mote.x - at.x, mote.z - at.z) > AMBIENCE_RADIUS * 1.15;
      if (mote.age >= mote.life || (mote.alive && far)) {
        if (mote.age < 0) continue;
        this.spawn(kind, mote, at, world);
      }
      if (!mote.alive || mote.age < 0) {
        particle.isVisible = false;
        continue;
      }
      alive = true;
      particle.isVisible = true;
      this.move(kind, mote, particle, dt, night, world);
    }
    commit(layer, alive);
  }

  // Nouvelle place dans la bulle, sur la rive de la sorte (quelques essais ; sinon la particule attend un peu).
  private spawn(kind: Kind, mote: Mote, at: { x: number; z: number }, world: AmbienceWorld) {
    mote.age = 0;
    for (let attempt = 0; attempt < 6; attempt++) {
      const r = AMBIENCE_RADIUS * Math.sqrt(Math.random());
      const a = Math.random() * Math.PI * 2;
      const x = at.x + Math.cos(a) * r;
      const z = at.z + Math.sin(a) * r;
      if (Math.abs(x) > world.half || Math.abs(z) > world.half || world.bank(x, z) !== kind.bank) continue;
      // Reflets : seulement sur une eau qui recouvre le sol (pas sans eau, ni sur une berge peinte qui la dépasse).
      if (kind.bank === BANK.water && !(world.height(x, z) < world.waterSurface(x, z) - 0.02)) continue;
      mote.x = x;
      mote.z = z;
      mote.alive = true;
      mote.life = lerp(kind.life[0], kind.life[1], Math.random());
      mote.size = lerp(kind.size[0], kind.size[1], Math.random());
      mote.above = lerp(kind.above[0], kind.above[1], Math.random());
      mote.heading = Math.random() * Math.PI * 2;
      mote.phase = Math.random() * Math.PI * 2;
      mote.color = kind.colors[Math.floor(Math.random() * kind.colors.length)];
      return;
    }
    mote.alive = false;
    mote.life = 0.5 + Math.random();
  }

  private move(kind: Kind, mote: Mote, particle: SolidParticle, dt: number, night: number, world: AmbienceWorld) {
    const t = this.time;
    if (kind.zigzag) mote.heading += Math.sin(t * 1.7 + mote.phase) * kind.zigzag * dt + (Math.random() - 0.5) * kind.zigzag * 0.5 * dt;
    if (kind.speed) {
      const x = mote.x + Math.sin(mote.heading) * kind.speed * dt;
      const z = mote.z + Math.cos(mote.heading) * kind.speed * dt;
      // Pas de traversée de la rivière : la particule fait demi-tour au bord de sa rive.
      if (Math.abs(x) < world.half && Math.abs(z) < world.half && world.bank(x, z) === kind.bank) {
        mote.x = x;
        mote.z = z;
      } else mote.heading += Math.PI;
    }
    const base = kind.bank === BANK.water ? world.waterSurface(mote.x, mote.z) : world.height(mote.x, mote.z);
    // Eau effacée sous un reflet : il disparaît.
    if (!Number.isFinite(base)) {
      mote.age = mote.life;
      particle.color!.a = 0;
      return;
    }
    const bob = kind.bob ? Math.sin(t * 1.3 + mote.phase) * kind.bob : 0;
    particle.position.set(mote.x, base + mote.above + bob, mote.z);
    // Apparition et effacement en douceur, clignotement, jour ou nuit.
    const life = mote.age / mote.life;
    let alpha = kind.alpha * Math.min(1, life / kind.fade, (1 - life) / kind.fade);
    if (kind.blink) alpha *= Math.max(0, Math.sin(t * Math.PI * 2 * kind.blink + mote.phase)) ** 2;
    if (kind.daylight) alpha *= 1 - 0.8 * night;
    const color = particle.color!;
    color.set(mote.color.r, mote.color.g, mote.color.b, Math.max(0, alpha));
    const flap = kind.flap ? 0.15 + 0.85 * Math.abs(Math.cos(t * Math.PI * kind.flap + mote.phase)) : 1;
    // Grossissement sur la vie (ronds dans l'eau).
    const size = mote.size * (1 + (kind.grow ?? 0) * life);
    particle.scaling.set(size * flap, size, size);
    if (kind.spin) particle.rotation.y = mote.phase + t * kind.spin;
    // Papillon : penché selon son cap (vu de dessus par la caméra du jeu, il garde son allure de face).
    if (kind.flap) particle.rotation.z = Math.sin(mote.heading) * 0.4;
  }

  dispose() {
    for (const layer of this.layers) {
      const material = layer.mesh.material as StandardMaterial | null;
      material?.diffuseTexture?.dispose();
      material?.dispose();
      layer.sps.dispose();
    }
    this.layers = [];
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// Une particule d'émetteur part de (x, y, z) : écart, vitesses, taille et couleur au hasard de sa sorte.
function launch(kind: Kind, mote: Mote, x: number, y: number, z: number) {
  mote.age = 0;
  mote.alive = true;
  mote.landed = false;
  mote.life = lerp(kind.life[0], kind.life[1], Math.random());
  const spread = kind.spread ?? 0;
  const a = Math.random() * Math.PI * 2;
  const r = spread * Math.sqrt(Math.random());
  mote.x = x + Math.cos(a) * r;
  mote.z = z + Math.sin(a) * r;
  mote.y = y + (Math.random() - 0.5) * spread * 0.5;
  const scatter = kind.scatter ?? 0;
  mote.vx = (Math.random() - 0.5) * 2 * scatter;
  mote.vz = (Math.random() - 0.5) * 2 * scatter;
  mote.vy = (kind.rise ?? 0) * lerp(0.7, 1.3, Math.random());
  mote.size = lerp(kind.size[0], kind.size[1], Math.random());
  mote.phase = Math.random() * Math.PI * 2;
  mote.color = kind.colors[Math.floor(Math.random() * kind.colors.length)];
}

// Formes en blanc (la couleur de chaque particule les teinte).
function dot(ctx: CanvasRenderingContext2D, size: number) {
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.3, "rgba(255,255,255,0.7)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
}

function star(ctx: CanvasRenderingContext2D, size: number) {
  const c = size / 2;
  const gradient = ctx.createRadialGradient(c, c, 0, c, c, c);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const r = i % 2 ? size * 0.09 : size * 0.5;
    ctx.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
}

// Papillon vu de face : deux paires d'ailes (bord plus sombre) et un corps fin.
function butterfly(ctx: CanvasRenderingContext2D, size: number) {
  const c = size / 2;
  ctx.lineWidth = size * 0.035;
  ctx.strokeStyle = "rgba(60,45,35,0.9)";
  for (const side of [-1, 1]) {
    ctx.fillStyle = "rgba(255,255,255,1)";
    ctx.beginPath();
    ctx.ellipse(c + side * size * 0.2, c - size * 0.1, size * 0.2, size * 0.24, side * -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(c + side * size * 0.15, c + size * 0.17, size * 0.13, size * 0.15, side * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Tache sur l'aile.
    ctx.fillStyle = "rgba(70,50,40,0.55)";
    ctx.beginPath();
    ctx.arc(c + side * size * 0.24, c - size * 0.14, size * 0.05, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(50,38,30,1)";
  ctx.beginPath();
  ctx.ellipse(c, c, size * 0.035, size * 0.25, 0, 0, Math.PI * 2);
  ctx.fill();
}

// Goutte de pluie : un trait vertical, plus dense au milieu.
function streak(ctx: CanvasRenderingContext2D, size: number) {
  const gradient = ctx.createLinearGradient(0, 0, 0, size);
  gradient.addColorStop(0, "rgba(255,255,255,0)");
  gradient.addColorStop(0.5, "rgba(255,255,255,1)");
  gradient.addColorStop(1, "rgba(255,255,255,0.2)");
  ctx.fillStyle = gradient;
  ctx.fillRect(size * 0.2, 0, size * 0.6, size);
}

// Rond dans l'eau : deux cercles concentriques fins, le second plus pâle.
function ring(ctx: CanvasRenderingContext2D, size: number) {
  const c = size / 2;
  ctx.lineWidth = size * 0.05;
  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.beginPath();
  ctx.arc(c, c, size * 0.44, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.45)";
  ctx.beginPath();
  ctx.arc(c, c, size * 0.28, 0, Math.PI * 2);
  ctx.stroke();
}

// Feuille : une amande pointue avec sa nervure.
function leaf(ctx: CanvasRenderingContext2D, size: number) {
  const c = size / 2;
  ctx.fillStyle = "rgba(255,255,255,1)";
  ctx.beginPath();
  ctx.moveTo(c, size * 0.08);
  ctx.quadraticCurveTo(size * 0.88, c, c, size * 0.92);
  ctx.quadraticCurveTo(size * 0.12, c, c, size * 0.08);
  ctx.fill();
  ctx.strokeStyle = "rgba(90,60,30,0.7)";
  ctx.lineWidth = size * 0.04;
  ctx.beginPath();
  ctx.moveTo(c, size * 0.12);
  ctx.lineTo(c, size * 0.9);
  ctx.stroke();
}

// Nappe de brume : une tache très douce aux bords irréguliers.
function puff(ctx: CanvasRenderingContext2D, size: number) {
  const c = size / 2;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const x = c + Math.cos(a) * size * 0.14;
    const y = c + Math.sin(a) * size * 0.14;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, size * 0.34);
    gradient.addColorStop(0, "rgba(255,255,255,0.35)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
}
