// Particules de la carte autour du point regardé : celles des émetteurs posés sur les décors (cendres des braseros, fumée…)
// et le sable remué par les pas. Seule une bulle autour du point regardé est animée : le coût ne dépend pas de la taille
// de la carte. Chaque sorte est un SolidParticleSystem (un appel de dessin), animé ici chaque image.
import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { SolidParticleSystem } from "@babylonjs/core/Particles/solidParticleSystem";
import type { Scene } from "@babylonjs/core/scene";
import type { MapEmitterKind } from "@arena/shared";
import { LOW_POWER } from "./touch";

// Rayon de la bulle animée autour du point regardé (m).
const AMBIENCE_RADIUS = 30;

type Shape = (ctx: CanvasRenderingContext2D, size: number) => void;

interface Kind {
  name: string;
  count: number;
  // Émetteurs de cette sorte (voir MapEmitter) : les particules naissent sur l'un d'eux, proche du point regardé.
  source?: MapEmitterKind;
  // Lancées seulement par emit (pas du personnage), jamais d'elles-mêmes.
  emitOnly?: boolean;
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
  // Couché sur le sol plutôt que tourné vers la caméra.
  flat?: boolean;
  colors: Color3[];
  // Opacité au plus fort.
  alpha: number;
  size: [number, number];
  life: [number, number];
  // Part de la vie pour apparaître et pour s'effacer.
  fade: number;
  // Clignotement (Hz).
  blink?: number;
  // Rotation lente (rad/s).
  spin?: number;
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
  age: number;
  life: number;
  size: number;
  phase: number;
  color: Color3;
  // Vivante (sinon cachée).
  alive: boolean;
  // Émetteurs : posée au sol (feuille, goutte), elle ne bouge plus.
  landed: boolean;
}

const KINDS: Kind[] = [
  {
    name: "smoke",
    count: 90,
    source: "smoke",
    shape: puff,
    additive: false,
    colors: [new Color3(0.4, 0.4, 0.43), new Color3(0.52, 0.52, 0.55)],
    alpha: 0.2,
    size: [0.4, 0.7],
    life: [4, 6],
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
    source: "embers",
    shape: dot,
    additive: true,
    colors: [new Color3(1, 0.55, 0.15), new Color3(1, 0.8, 0.3)],
    alpha: 1,
    size: [0.05, 0.09],
    life: [1, 2.2],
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
    source: "ashes",
    shape: dot,
    additive: true,
    colors: [new Color3(1, 0.55, 0.15), new Color3(1, 0.8, 0.3)],
    alpha: 1,
    size: [0.07, 0.14],
    life: [1.8, 3.6],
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
    source: "leaves",
    shape: leaf,
    additive: false,
    colors: [new Color3(0.62, 0.38, 0.16), new Color3(0.8, 0.5, 0.18), new Color3(0.55, 0.45, 0.22)],
    alpha: 1,
    size: [0.14, 0.2],
    life: [5, 8],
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
    source: "spray",
    shape: dot,
    additive: true,
    colors: [new Color3(0.8, 0.9, 1)],
    alpha: 0.5,
    size: [0.05, 0.1],
    life: [0.8, 1.3],
    fade: 0.2,
    spread: 0.2,
    rise: 2.2,
    scatter: 0.6,
    gravity: 4,
  },
  // A character walking on sand (the arena): the sand stirred where the foot lands, and a few grains kicked up (its
  // dust: game/sandDust.ts).
  {
    name: "sand-print",
    count: 160,
    emitOnly: true,
    shape: puff,
    additive: false,
    flat: true,
    colors: [new Color3(0.66, 0.54, 0.36), new Color3(0.74, 0.62, 0.42)],
    alpha: 0.5,
    size: [0.4, 0.55],
    life: [1.4, 2],
    fade: 0.3,
    spread: 0.1,
    grow: 0.35,
  },
  {
    name: "sand-kick",
    count: 320,
    emitOnly: true,
    shape: dot,
    additive: false,
    colors: [new Color3(0.9, 0.78, 0.56), new Color3(0.78, 0.66, 0.46)],
    alpha: 0.9,
    size: [0.04, 0.08],
    life: [0.35, 0.55],
    fade: 0.2,
    spread: 0.15,
    rise: 1.5,
    scatter: 1,
    gravity: 9,
  },
];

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
  // recalculée ni renvoyée à la carte graphique.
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
    // Ce qui est couché au sol d'abord, les autres après.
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
    const motes: Mote[] = sps.particles.map(() => ({ x: 0, z: 0, y: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0, size: 0, phase: 0, color: kind.colors[0], alive: false, landed: false }));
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

  // Lance « count » particules de la sorte « name » en (x, y, z) (pas sur le sable), si elles sont libres.
  emit(name: string, x: number, y: number, z: number, count = 1) {
    if (!this.enabled) return;
    const layer = this.layers.find((l) => l.kind.name === name);
    if (!layer) return;
    for (const mote of layer.motes) {
      if (count <= 0) break;
      if (mote.alive) continue;
      launch(layer.kind, mote, x, y, z);
      count--;
    }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    for (const layer of this.layers) layer.mesh.setEnabled(enabled);
  }

  // Une image : « at » est le point regardé (null : rien), « height » la hauteur du sol (m).
  update(at: { x: number; z: number } | null, frameDt: number, height: (x: number, z: number) => number) {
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
    for (const layer of this.layers) this.updateLayer(layer, dt, height);
  }

  // Particules d'émetteurs : nées sur un émetteur proche (au hasard), elles montent, tombent ou retombent, puis
  // s'effacent ; sans émetteur proche, elles restent cachées.
  private updateLayer(layer: Layer, dt: number, height: (x: number, z: number) => number) {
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
        // Ce qui tombe (feuilles, gouttes) s'arrête au sol ; ce qui monte (fumée, braises) n'est pas retenu,
        // même né au ras du sol.
        const floor = height(mote.x, mote.z) + 0.02;
        if (mote.vy <= 0 && mote.y <= floor) {
          mote.y = floor;
          mote.landed = true;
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

// Fumée, sable : une tache très douce aux bords irréguliers.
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
