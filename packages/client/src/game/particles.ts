import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import type { Scene } from "@babylonjs/core/scene";
import { LOW_POWER } from "../touch";
import { POOLING } from "./engine";

// Recettes d'effets à particules des sorts. Chaque particule est une petite image tournée vers la caméra ;
// en mode "additif", les particules qui se superposent s'éclaircissent jusqu'au blanc : c'est ce qui fait briller.

// Au-delà de ce nombre de systèmes actifs, les nouveaux effets secondaires (fumée…) sont ignorés.
const MAX_ACTIVE = 40;

export type ParticleTexture = "glow" | "spark" | "note" | "smoke" | "star" | "flake" | "ring" | "feather" | "heart" | "moon" | "sun" | "cross";

// Une recette : à partir d'un point (déplaçable, pour suivre un projectile ou un personnage), crée et démarre
// un système de particules. Un système "continu" émet tant qu'on ne l'arrête pas ; une "gerbe" émet tout d'un
// coup puis s'arrête seule. Dans les deux cas, il disparaît quand sa dernière particule s'éteint.
export type Recipe = (fx: ParticleFactory, at: Vector3, radius?: number) => ParticleSystem | null;

export class ParticleFactory {
  private textures: Record<ParticleTexture, Texture>;
  private active = new Set<ParticleSystem>();
  // Systèmes arrêtés : détruits quand leur dernière particule s'est éteinte (voir update).
  private stopping = new Set<ParticleSystem>();

  constructor(private scene: Scene) {
    this.textures = {
      glow: glowTexture(scene),
      spark: sparkTexture(scene),
      note: noteTexture(scene),
      smoke: smokeTexture(scene),
      star: starTexture(scene),
      flake: flakeTexture(scene),
      ring: ringTexture(scene),
      feather: featherTexture(scene),
      heart: heartTexture(scene),
      moon: moonTexture(scene),
      sun: sunTexture(scene),
      cross: crossTexture(scene),
    };
  }

  // Hauteur du sol en (x, z), si elle est connue : les vagues d'une zone (shape « wave ») suivent alors le relief.
  ground: ((x: number, z: number) => number) | null = null;

  // Crée un système à l'emplacement "at" (le vecteur est partagé : le déplacer déplace l'émetteur).
  // optional : effet secondaire, sacrifié quand trop de systèmes sont actifs.
  create(name: string, capacity: number, at: Vector3, texture: ParticleTexture, optional = false): ParticleSystem | null {
    if (optional && this.active.size >= MAX_ACTIVE) return null;
    if (POOLING) return this.take(name, capacity, at, texture);
    const system = new ParticleSystem(name, capacity, this.scene);
    system.particleTexture = this.textures[texture];
    system.emitter = at;
    system.blendMode = ParticleSystem.BLENDMODE_ADD;
    // Horloge en secondes (par défaut, une unité de Babylon vaut 1,67 s à 60 images/s) : durées de vie
    // en secondes et vitesses en mètres par seconde.
    system.updateSpeed = 1 / 60;
    // Pas de "disposeOnStop" : Babylon détruirait aussi la texture, partagée par tous les effets.
    system.onStoppedObservable.add(() => this.stopping.add(system));
    this.active.add(system);
    return system;
  }

  // Détruit (sans leur texture) les systèmes arrêtés dont toutes les particules se sont éteintes.
  update() {
    for (const system of this.stopping) {
      if (system.getActiveCount() > 0) continue;
      this.stopping.delete(system);
      this.active.delete(system);
      const key = this.spareKeys.get(system);
      if (key === undefined) system.dispose(false);
      else {
        const lease = this.leases.get(system);
        if (lease) lease.over = true;
        this.spare.get(key)?.push(system) ?? this.spare.set(key, [system]);
      }
    }
  }

  // Reserve (POOLING, see engine.ts): a system that ended is kept and handed to the next effect of the same name,
  // size and image, with the settings a recipe may have changed put back to their defaults.
  private spare = new Map<string, ParticleSystem[]>();
  private spareKeys = new WeakMap<ParticleSystem, string>();
  private defaults = new WeakMap<ParticleSystem, Pick<ParticleSystem, "startPositionFunction" | "startDirectionFunction" | "updateFunction">>();

  private take(name: string, capacity: number, at: Vector3, texture: ParticleTexture): ParticleSystem {
    // Sizes rounded up, so that effects scaled to their zone share the same reserve.
    const size = 2 ** Math.ceil(Math.log2(Math.max(16, capacity)));
    const key = `${name}|${size}|${texture}`;
    let system = this.spare.get(key)?.pop();
    if (system) {
      const defaults = this.defaults.get(system)!;
      system.reset();
      system.startPositionFunction = defaults.startPositionFunction;
      system.startDirectionFunction = defaults.startDirectionFunction;
      system.updateFunction = defaults.updateFunction;
      system.onBeforeDrawParticlesObservable.clear();
      for (const stop of [...(system.getColorGradients() ?? [])]) system.removeColorGradient(stop.gradient);
      for (const stop of [...(system.getSizeGradients() ?? [])]) system.removeSizeGradient(stop.gradient);
      system.gravity = Vector3.Zero();
      system.emitRate = 10;
      system.manualEmitCount = -1;
      system.targetStopDuration = 0;
      system.minAngularSpeed = system.maxAngularSpeed = 0;
      system.minInitialRotation = system.maxInitialRotation = 0;
    } else {
      system = new ParticleSystem(name, size, this.scene);
      const made = system;
      system.particleTexture = this.textures[texture];
      system.updateSpeed = 1 / 60;
      system.onStoppedObservable.add(() => this.stopping.add(made));
      this.spareKeys.set(system, key);
      this.defaults.set(system, {
        startPositionFunction: system.startPositionFunction,
        startDirectionFunction: system.startDirectionFunction,
        updateFunction: system.updateFunction,
      });
    }
    system.emitter = at;
    system.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.active.add(system);
    // The effect that asked gets a handle of its own, dead once the system is back in the reserve: an effect that
    // stops or moves its system late (it used to be disposed by then) must not reach the next effect using it.
    const lease = { over: false };
    this.leases.set(system, lease);
    const real = system;
    return new Proxy(real, {
      get(target, property) {
        const value = Reflect.get(target, property, target);
        if (typeof value !== "function") return value;
        return lease.over ? () => undefined : value.bind(target);
      },
      set(target, property, value) {
        if (!lease.over) Reflect.set(target, property, value, target);
        return true;
      },
    });
  }

  private leases = new WeakMap<ParticleSystem, { over: boolean }>();

  // Joue chaque recette un instant sous le sol : ses programmes graphiques sont préparés avant le premier sort
  // (sinon l'image se figerait une fraction de seconde à ce moment-là).
  prewarm(recipes: Recipe[]) {
    for (const recipe of recipes) {
      const system = recipe(this, new Vector3(0, -50, 0), 1);
      if (system) setTimeout(() => system.stop(), 300);
    }
  }

  dispose() {
    for (const system of this.active) system.dispose(false);
    for (const systems of this.spare.values()) for (const system of systems) system.dispose(false);
    this.spare.clear();
    this.active.clear();
    this.stopping.clear();
    for (const texture of Object.values(this.textures)) texture.dispose();
  }
}

// Point lumineux flou : base de presque tous les effets.
function glowTexture(scene: Scene): DynamicTexture {
  const size = 64;
  const texture = new DynamicTexture("fx-glow", size, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.35, "rgba(255,255,255,0.6)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  texture.hasAlpha = true;
  texture.update();
  return texture;
}

// Étincelle : un trait lumineux en losange, pour les éclats et les impacts.
function sparkTexture(scene: Scene): DynamicTexture {
  const size = 64;
  const texture = new DynamicTexture("fx-spark", size, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(size / 2, 0);
  ctx.lineTo(size * 0.6, size / 2);
  ctx.lineTo(size / 2, size);
  ctx.lineTo(size * 0.4, size / 2);
  ctx.closePath();
  ctx.fill();
  texture.hasAlpha = true;
  texture.update();
  return texture;
}

// Note de musique (croche), pour le Chant de vitesse.
function noteTexture(scene: Scene): DynamicTexture {
  const size = 64;
  const texture = new DynamicTexture("fx-note", size, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "white";
  ctx.font = "bold 52px serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("♪", size / 2, size / 2 + 2);
  texture.hasAlpha = true;
  texture.update();
  return texture;
}

// Images dessinées pour la page de réglage des effets (fumée, étoile, flocon, anneau, plume), en blanc : la couleur
// vient du dégradé de chaque effet.
function drawnTexture(scene: Scene, name: string, draw: (ctx: CanvasRenderingContext2D, size: number) => void): DynamicTexture {
  const size = 64;
  const texture = new DynamicTexture(`fx-${name}`, size, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  draw(ctx, size);
  texture.hasAlpha = true;
  texture.update();
  return texture;
}

// Fumée : plusieurs boules floues qui se chevauchent, plus irrégulière que la lueur.
function smokeTexture(scene: Scene): DynamicTexture {
  return drawnTexture(scene, "smoke", (ctx, size) => {
    const puffs: [number, number, number, number][] = [
      [0.5, 0.5, 0.42, 0.55],
      [0.36, 0.42, 0.24, 0.5],
      [0.64, 0.4, 0.22, 0.45],
      [0.42, 0.64, 0.22, 0.45],
      [0.66, 0.62, 0.2, 0.4],
    ];
    for (const [x, y, r, a] of puffs) {
      const g = ctx.createRadialGradient(x * size, y * size, 0, x * size, y * size, r * size);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }
  });
}

// Étoile à cinq branches, au centre lumineux.
function starTexture(scene: Scene): DynamicTexture {
  return drawnTexture(scene, "star", (ctx, size) => {
    const c = size / 2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? size * 0.46 : size * 0.19;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      ctx.lineTo(c + r * Math.cos(a), c + r * Math.sin(a));
    }
    ctx.closePath();
    const g = ctx.createRadialGradient(c, c, 0, c, c, size / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0.7)");
    ctx.fillStyle = g;
    ctx.fill();
  });
}

// Flocon : six branches avec leurs petites ramifications.
function flakeTexture(scene: Scene): DynamicTexture {
  return drawnTexture(scene, "flake", (ctx, size) => {
    const c = size / 2;
    ctx.strokeStyle = "rgba(255,255,255,1)";
    ctx.lineCap = "round";
    ctx.lineWidth = size * 0.06;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.lineTo(c + dx * size * 0.44, c + dy * size * 0.44);
      for (const [along, branch] of [
        [0.22, 0.11],
        [0.33, 0.08],
      ]) {
        const bx = c + dx * size * along;
        const by = c + dy * size * along;
        for (const side of [-1, 1]) {
          const b = a + side * (Math.PI / 4);
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(b) * size * branch, by + Math.sin(b) * size * branch);
        }
      }
      ctx.stroke();
    }
  });
}

// Anneau lumineux, creux au centre.
function ringTexture(scene: Scene): DynamicTexture {
  return drawnTexture(scene, "ring", (ctx, size) => {
    const c = size / 2;
    const g = ctx.createRadialGradient(c, c, size * 0.24, c, c, size * 0.48);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.45, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  });
}

// Plume : une tige courbe et ses barbes, en diagonale.
function featherTexture(scene: Scene): DynamicTexture {
  return drawnTexture(scene, "feather", (ctx, size) => {
    ctx.translate(size / 2, size / 2);
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.beginPath();
    ctx.moveTo(0, size * 0.44);
    ctx.bezierCurveTo(size * 0.2, size * 0.1, size * 0.16, -size * 0.3, 0, -size * 0.46);
    ctx.bezierCurveTo(-size * 0.16, -size * 0.3, -size * 0.2, size * 0.1, 0, size * 0.44);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineWidth = 1.5;
    for (let y = -size * 0.34; y < size * 0.3; y += size * 0.07) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size * 0.2, y - size * 0.08);
      ctx.moveTo(0, y);
      ctx.lineTo(-size * 0.2, y - size * 0.08);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "rgba(255,255,255,1)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, size * 0.47);
    ctx.lineTo(0, -size * 0.4);
    ctx.stroke();
  });
}

// Cœur plein, plus lumineux au centre.
function heartTexture(scene: Scene): DynamicTexture {
  return drawnTexture(scene, "heart", (ctx, size) => {
    const s = size;
    ctx.beginPath();
    ctx.moveTo(s * 0.5, s * 0.86);
    ctx.bezierCurveTo(s * 0.12, s * 0.6, s * 0.02, s * 0.36, s * 0.18, s * 0.2);
    ctx.bezierCurveTo(s * 0.32, s * 0.06, s * 0.48, s * 0.14, s * 0.5, s * 0.3);
    ctx.bezierCurveTo(s * 0.52, s * 0.14, s * 0.68, s * 0.06, s * 0.82, s * 0.2);
    ctx.bezierCurveTo(s * 0.98, s * 0.36, s * 0.88, s * 0.6, s * 0.5, s * 0.86);
    ctx.closePath();
    const g = ctx.createRadialGradient(s * 0.5, s * 0.45, 0, s * 0.5, s * 0.45, s * 0.5);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0.75)");
    ctx.fillStyle = g;
    ctx.fill();
  });
}

// Croissant de lune : un disque dont on retire un disque décalé.
function moonTexture(scene: Scene): DynamicTexture {
  return drawnTexture(scene, "moon", (ctx, size) => {
    const c = size / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, size * 0.44);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0.8)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.42, 0, Math.PI * 2);
    ctx.fill();
    // Effacé en plein (pas avec le dégradé du disque, qui laissait jusqu'à 20 % du disque visible dans le creux).
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(c + size * 0.2, c - size * 0.1, size * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
  });
}

// Soleil : un disque plein entouré de douze rayons pointus (les soleils de l'Aube ramassés au sol).
function sunTexture(scene: Scene): DynamicTexture {
  return drawnTexture(scene, "sun", (ctx, size) => {
    const c = size / 2;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.moveTo(c + Math.cos(a - 0.13) * size * 0.24, c + Math.sin(a - 0.13) * size * 0.24);
      ctx.lineTo(c + Math.cos(a) * size * 0.47, c + Math.sin(a) * size * 0.47);
      ctx.lineTo(c + Math.cos(a + 0.13) * size * 0.24, c + Math.sin(a + 0.13) * size * 0.24);
    }
    ctx.fill();
    const g = ctx.createRadialGradient(c, c, 0, c, c, size * 0.25);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0.9)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.24, 0, Math.PI * 2);
    ctx.fill();
  });
}

// Croix de santé : croix grecque pleine aux coins arrondis, plus lumineuse au centre.
function crossTexture(scene: Scene): DynamicTexture {
  return drawnTexture(scene, "cross", (ctx, size) => {
    const c = size / 2;
    const arm = size * 0.42;
    const half = size * 0.15;
    const r = size * 0.05;
    const g = ctx.createRadialGradient(c, c, 0, c, c, arm);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0.8)");
    ctx.fillStyle = g;
    // Les deux barres dans un même tracé, remplies une seule fois : le centre n'est pas plus opaque.
    ctx.beginPath();
    roundedRect(ctx, c - half, c - arm, half * 2, arm * 2, r);
    roundedRect(ctx, c - arm, c - half, arm * 2, half * 2, r);
    ctx.fill("nonzero");
  });
}

// Rectangle aux coins arrondis ajouté au tracé en cours, dans le sens des aiguilles d'une montre (comme roundRect). Pas
// de ctx.roundRect : absent avant iOS 16, il faisait échouer le lancement de la partie sur ces appareils (2026-12-04).
function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const rgba = (hex: string, alpha = 1) => {
  const c = Color4.FromHexString(`${hex}ff`);
  c.a = alpha;
  return c;
};

// Dégradé de couleur d'une particule au fil de sa vie (0 = naissance, 1 = mort).
function gradient(system: ParticleSystem, ...stops: [number, Color4][]) {
  for (const [at, color] of stops) system.addColorGradient(at, color);
}

// Émetteur d'une traînée : les particules naissent n'importe où sur le trajet parcouru depuis l'image précédente
// (dans une petite sphère autour), sinon un projectile rapide laisserait un chapelet de boules.
function trailEmitter(system: ParticleSystem, radius: number) {
  const emitter = system.emitter as Vector3;
  const previous = emitter.clone();
  system.startPositionFunction = (_worldMatrix, position: Vector3) => {
    const t = Math.random();
    const u = Math.random() * Math.PI * 2;
    const v = Math.acos(2 * Math.random() - 1);
    const r = radius * Math.cbrt(Math.random());
    position.set(
      previous.x + (emitter.x - previous.x) * t + r * Math.sin(v) * Math.cos(u),
      previous.y + (emitter.y - previous.y) * t + r * Math.cos(v),
      previous.z + (emitter.z - previous.z) * t + r * Math.sin(v) * Math.sin(u),
    );
  };
  system.onBeforeDrawParticlesObservable.add(() => previous.copyFrom(emitter));
  sphereBurst(system, radius);
}

// Particules qui partent dans toutes les directions depuis une petite sphère.
function sphereBurst(system: ParticleSystem, radius: number) {
  system.createSphereEmitter(radius, 1);
}

// ——— Feu ———

// Cœur et traînée d'une boule de feu : jaune-blanc au centre, qui vire à l'orange puis au rouge sombre.
// Un projectile file à plus de 30 m/s : il faut un gros débit pour que la traînée soit continue.
export const fireTrail: Recipe = (fx, at) => {
  const s = fx.create("fireTrail", 700, at, "glow");
  if (!s) return null;
  trailEmitter(s, 0.15);
  s.emitRate = 1400;
  s.minLifeTime = 0.12;
  s.maxLifeTime = 0.3;
  s.minSize = 0.3;
  s.maxSize = 0.65;
  s.minEmitPower = 0.2;
  s.maxEmitPower = 0.8;
  // Particules à demi-transparentes : très nombreuses, elles saturent sinon jusqu'au blanc.
  gradient(s, [0, rgba("#ffe080", 0.45)], [0.3, rgba("#ff8a20", 0.4)], [0.7, rgba("#c02808", 0.3)], [1, rgba("#400000", 0)]);
  s.start();
  return s;
};

// Fumée qui reste derrière la boule de feu et monte doucement.
export const smokeTrail: Recipe = (fx, at) => {
  const s = fx.create("smokeTrail", 200, at, "glow", true);
  if (!s) return null;
  s.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  trailEmitter(s, 0.1);
  s.emitRate = 60;
  s.minLifeTime = 0.5;
  s.maxLifeTime = 0.9;
  s.minSize = 0.35;
  s.maxSize = 0.7;
  s.minEmitPower = 0.1;
  s.maxEmitPower = 0.4;
  s.gravity = new Vector3(0, 1.2, 0);
  gradient(s, [0, rgba("#9a8c80", 0.12)], [1, rgba("#6a6a6a", 0)]);
  s.start();
  return s;
};

// Explosion de feu à l'impact : une gerbe de flammes et quelques étincelles.
export const fireBurst: Recipe = (fx, at) => {
  const s = fx.create("fireBurst", 120, at, "glow");
  if (!s) return null;
  sphereBurst(s, 0.3);
  s.manualEmitCount = 90;
  s.minLifeTime = 0.2;
  s.maxLifeTime = 0.5;
  s.minSize = 0.3;
  s.maxSize = 0.7;
  s.minEmitPower = 2;
  s.maxEmitPower = 5;
  gradient(s, [0, rgba("#ffe7a0", 0.7)], [0.25, rgba("#ff8a20", 0.6)], [0.7, rgba("#b02000", 0.35)], [1, rgba("#300000", 0)]);
  s.start();
  s.targetStopDuration = 0.05;
  return s;
};

// Trait en formation entre les mains de l'Arcaniste qui incante : des particules convergent vers un petit cœur
// lumineux qui palpite. Un cinquième d'entre elles naissent au centre et forment ce cœur.
function charge(fx: ParticleFactory, name: string, at: Vector3, colors: [number, Color4][], texture: ParticleTexture) {
  const s = fx.create(name, 160, at, texture);
  if (!s) return null;
  const radius = 0.45;
  s.startPositionFunction = (_worldMatrix, position: Vector3) => {
    if (Math.random() < 0.2) {
      position.copyFrom(at);
      return;
    }
    const u = Math.random() * Math.PI * 2;
    const v = Math.acos(2 * Math.random() - 1);
    const r = radius * (0.6 + 0.4 * Math.random());
    position.set(at.x + r * Math.sin(v) * Math.cos(u), at.y + r * Math.cos(v), at.z + r * Math.sin(v) * Math.sin(u));
  };
  // Vers le centre (la position vient d'être tirée) ; le cœur reste presque immobile.
  s.startDirectionFunction = (_worldMatrix, direction: Vector3, particle) => {
    at.subtractToRef(particle.position, direction);
    const length = direction.length();
    if (length < 1e-3) direction.set((Math.random() - 0.5) * 0.1, 0.05, (Math.random() - 0.5) * 0.1);
    else direction.scaleInPlace(1 / length);
  };
  s.emitRate = 180;
  s.minLifeTime = 0.22;
  s.maxLifeTime = 0.3;
  s.minSize = 0.08;
  s.maxSize = 0.26;
  s.minEmitPower = 1.3;
  s.maxEmitPower = 1.7;
  gradient(s, ...colors);
  s.start();
  return s;
}

export const fireCharge: Recipe = (fx, at) =>
  charge(fx, "fireCharge", at, [[0, rgba("#ff5a10", 0)], [0.35, rgba("#ff9a30", 0.55)], [1, rgba("#fff0b0", 0.9)]], "glow");

// ——— Givre ———

export const frostCharge: Recipe = (fx, at) =>
  charge(fx, "frostCharge", at, [[0, rgba("#2060e0", 0)], [0.35, rgba("#60b8ff", 0.65)], [1, rgba("#e0f6ff", 0.9)]], "glow");

export const frostTrail: Recipe = (fx, at) => {
  const s = fx.create("frostTrail", 600, at, "glow");
  if (!s) return null;
  trailEmitter(s, 0.12);
  s.emitRate = 1000;
  s.minLifeTime = 0.2;
  s.maxLifeTime = 0.4;
  s.minSize = 0.12;
  s.maxSize = 0.4;
  s.minEmitPower = 0.1;
  s.maxEmitPower = 0.5;
  s.gravity = new Vector3(0, -1.5, 0);
  gradient(s, [0, rgba("#70c0ff", 0.35)], [0.4, rgba("#3080f0", 0.3)], [1, rgba("#1030a0", 0)]);
  s.start();
  return s;
};

// Gerbe de cristaux de glace qui retombent.
export const frostBurst: Recipe = (fx, at) => {
  const s = fx.create("frostBurst", 100, at, "spark");
  if (!s) return null;
  sphereBurst(s, 0.3);
  s.manualEmitCount = 70;
  s.minLifeTime = 0.4;
  s.maxLifeTime = 0.8;
  s.minSize = 0.15;
  s.maxSize = 0.4;
  s.minEmitPower = 2;
  s.maxEmitPower = 4.5;
  s.minAngularSpeed = -4;
  s.maxAngularSpeed = 4;
  s.gravity = new Vector3(0, -7, 0);
  gradient(s, [0, rgba("#ffffff")], [0.5, rgba("#a0e8ff")], [1, rgba("#3080d0", 0)]);
  s.start();
  s.targetStopDuration = 0.05;
  return s;
};

// ——— Arcane (mez) ———

export const arcaneTrail: Recipe = (fx, at) => {
  const s = fx.create("arcaneTrail", 600, at, "glow");
  if (!s) return null;
  trailEmitter(s, 0.22);
  s.emitRate = 1000;
  s.minLifeTime = 0.2;
  s.maxLifeTime = 0.4;
  s.minSize = 0.15;
  s.maxSize = 0.45;
  s.minEmitPower = 0.3;
  s.maxEmitPower = 0.9;
  gradient(s, [0, rgba("#e0a0ff", 0.35)], [0.4, rgba("#a050ff", 0.3)], [1, rgba("#4010a0", 0)]);
  s.start();
  return s;
};

// Jet des abysses du Kraken (2026-12-08) : projectile de poison vert qui goutte, éclaboussure verte à l'impact. Ses
// salves en lancent plusieurs à la fois : sur téléphone, tablette et Safari (LOW_POWER), POISON_SHARE des particules.
const POISON_SHARE = LOW_POWER ? 0.4 : 1;

export const poisonTrail: Recipe = (fx, at) => {
  const s = fx.create("poisonTrail", Math.round(600 * POISON_SHARE), at, "glow");
  if (!s) return null;
  trailEmitter(s, 0.2);
  s.emitRate = 1000 * POISON_SHARE;
  s.minLifeTime = 0.25;
  s.maxLifeTime = 0.5;
  s.minSize = 0.15;
  s.maxSize = 0.45;
  s.minEmitPower = 0.2;
  s.maxEmitPower = 0.7;
  s.gravity = new Vector3(0, -3, 0);
  gradient(s, [0, rgba("#d0ff70", 0.45)], [0.4, rgba("#60d020", 0.35)], [1, rgba("#104000", 0)]);
  s.start();
  return s;
};

export const poisonBurst: Recipe = (fx, at) => {
  const s = fx.create("poisonBurst", Math.round(90 * POISON_SHARE), at, "glow");
  if (!s) return null;
  sphereBurst(s, 0.4);
  s.manualEmitCount = Math.round(70 * POISON_SHARE);
  s.minLifeTime = 0.5;
  s.maxLifeTime = 0.9;
  s.minSize = 0.2;
  s.maxSize = 0.5;
  s.minEmitPower = 0.8;
  s.maxEmitPower = 2.2;
  s.gravity = new Vector3(0, -4, 0);
  gradient(s, [0, rgba("#d8ff80", 0.6)], [0.4, rgba("#58c818", 0.5)], [1, rgba("#104000", 0)]);
  s.start();
  s.targetStopDuration = 0.05;
  return s;
};

export const arcaneBurst: Recipe = (fx, at) => {
  const s = fx.create("arcaneBurst", 90, at, "glow");
  if (!s) return null;
  sphereBurst(s, 0.4);
  s.manualEmitCount = 70;
  s.minLifeTime = 0.5;
  s.maxLifeTime = 0.9;
  s.minSize = 0.15;
  s.maxSize = 0.4;
  s.minEmitPower = 0.6;
  s.maxEmitPower = 1.8;
  s.gravity = new Vector3(0, 1.5, 0);
  gradient(s, [0, rgba("#d890ff", 0.55)], [0.4, rgba("#9040f0", 0.45)], [1, rgba("#4010a0", 0)]);
  s.start();
  s.targetStopDuration = 0.05;
  return s;
};

// ——— Silence ———

export const silenceTrail: Recipe = (fx, at) => {
  const s = fx.create("silenceTrail", 300, at, "glow");
  if (!s) return null;
  trailEmitter(s, 0.06);
  s.emitRate = 800;
  s.minLifeTime = 0.12;
  s.maxLifeTime = 0.25;
  s.minSize = 0.1;
  s.maxSize = 0.2;
  s.minEmitPower = 0;
  s.maxEmitPower = 0.2;
  gradient(s, [0, rgba("#ffffff", 0.5)], [1, rgba("#8090a0", 0)]);
  s.start();
  return s;
};

// Bouffée grise qui s'éteint : la voix de la cible est coupée.
export const silencePuff: Recipe = (fx, at) => {
  const s = fx.create("silencePuff", 60, at, "glow");
  if (!s) return null;
  s.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  sphereBurst(s, 0.3);
  s.manualEmitCount = 40;
  s.minLifeTime = 0.4;
  s.maxLifeTime = 0.7;
  s.minSize = 0.25;
  s.maxSize = 0.5;
  s.minEmitPower = 0.5;
  s.maxEmitPower = 1.2;
  gradient(s, [0, rgba("#e8eef4", 0.7)], [1, rgba("#606870", 0)]);
  s.start();
  s.targetStopDuration = 0.05;
  return s;
};

// ——— Zones ———

// Onde qui part du centre et s'étend jusqu'au bord de la zone, au ras du sol.
function wave(fx: ParticleFactory, name: string, at: Vector3, radius: number, colors: [number, Color4][], texture: ParticleTexture) {
  const s = fx.create(name, 400, at, texture);
  if (!s) return null;
  const life = 0.45;
  s.manualEmitCount = Math.round(60 + radius * 30);
  s.minLifeTime = s.maxLifeTime = life;
  s.minSize = 0.4;
  s.maxSize = 0.8;
  // Chaque particule part dans une direction horizontale et atteint le bord de la zone à la fin de sa vie.
  s.minEmitPower = s.maxEmitPower = radius / life;
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    Vector3.TransformCoordinatesFromFloatsToRef(0, 0.15, 0, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => {
    const angle = Math.random() * Math.PI * 2;
    direction.set(Math.cos(angle), 0, Math.sin(angle));
  };
  gradient(s, ...colors);
  // La vague suit le relief (voir createFromDef, particleDefs.ts).
  const ground = fx.ground;
  if (ground) {
    const baseUpdate = s.updateFunction;
    const base = ground(at.x, at.z);
    s.updateFunction = (particles) => {
      baseUpdate(particles);
      for (const particle of particles) particle.position.y = at.y + 0.15 + ground(particle.position.x, particle.position.z) - base;
    };
  }
  s.start();
  s.targetStopDuration = 0.05;
  return s;
}

// Particules qui naissent partout dans la zone et montent (brume, étincelles).
function rising(
  fx: ParticleFactory,
  name: string,
  at: Vector3,
  radius: number,
  count: number,
  life: [number, number],
  size: [number, number],
  speed: number,
  colors: [number, Color4][],
) {
  const s = fx.create(name, count + 20, at, "glow");
  if (!s) return null;
  s.manualEmitCount = count;
  [s.minLifeTime, s.maxLifeTime] = life;
  [s.minSize, s.maxSize] = size;
  s.minEmitPower = speed * 0.6;
  s.maxEmitPower = speed;
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.sqrt(Math.random()) * radius;
    Vector3.TransformCoordinatesFromFloatsToRef(Math.cos(angle) * distance, 0.1, Math.sin(angle) * distance, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => {
    direction.set((Math.random() - 0.5) * 0.2, 1, (Math.random() - 0.5) * 0.2);
  };
  gradient(s, ...colors);
  s.start();
  s.targetStopDuration = 0.05;
  return s;
}

// Déflagration : onde de feu depuis le lanceur, et flammes qui montent dans toute la zone.
export const fireWave: Recipe = (fx, at, radius = 6) =>
  wave(fx, "fireWave", at, radius, [[0, rgba("#fff0a0")], [0.4, rgba("#ff8020")], [1, rgba("#801000", 0)]], "glow");
export const fireField: Recipe = (fx, at, radius = 6) =>
  rising(fx, "fireField", at, radius, Math.round(radius * radius * 3), [0.3, 0.7], [0.3, 0.7], 3, [
    [0, rgba("#ffe080")],
    [0.4, rgba("#ff7010")],
    [1, rgba("#500000", 0)],
  ]);

// Root de zone : vague de givre au sol et cristaux qui jaillissent.
export const frostWave: Recipe = (fx, at, radius = 6) =>
  wave(fx, "frostWave", at, radius, [[0, rgba("#b0e0ff", 0.8)], [0.5, rgba("#50a8ff", 0.6)], [1, rgba("#1040b0", 0)]], "spark");
export const frostField: Recipe = (fx, at, radius = 6) =>
  rising(fx, "frostField", at, radius, Math.round(radius * radius * 2), [0.4, 0.8], [0.15, 0.35], 2, [
    [0, rgba("#90d0ff", 0.6)],
    [0.5, rgba("#4090f0", 0.5)],
    [1, rgba("#1040b0", 0)],
  ]);

// Mez de zone : brume violette qui flotte un instant sur la zone.
export const arcaneMist: Recipe = (fx, at, radius = 6) =>
  rising(fx, "arcaneMist", at, radius, Math.round(radius * radius * 2.5), [0.8, 1.4], [0.6, 1.2], 0.7, [
    [0, rgba("#9a6cff", 0.55)],
    [0.5, rgba("#5a30d0", 0.4)],
    [1, rgba("#201060", 0)],
  ]);

// Soin de groupe : étincelles vertes qui montent du sol dans toute la zone.
export const healField: Recipe = (fx, at, radius = 6) =>
  rising(fx, "healField", at, radius, Math.min(1200, Math.round(radius * radius * 5)), [0.7, 1.2], [0.25, 0.5], 2.5, [
    [0, rgba("#a0ffb0", 0.6)],
    [0.3, rgba("#50e070", 0.5)],
    [1, rgba("#108030", 0)],
  ]);

// ——— Soins ———

// Colonne d'étincelles vertes qui montent autour du personnage soigné.
export const healColumn: Recipe = (fx, at) => {
  const s = fx.create("healColumn", 160, at, "glow");
  if (!s) return null;
  s.manualEmitCount = 110;
  s.minLifeTime = 0.6;
  s.maxLifeTime = 1.1;
  s.minSize = 0.12;
  s.maxSize = 0.3;
  s.minEmitPower = 1.5;
  s.maxEmitPower = 3;
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    const angle = Math.random() * Math.PI * 2;
    const distance = 0.3 + Math.random() * 0.4;
    Vector3.TransformCoordinatesFromFloatsToRef(Math.cos(angle) * distance, 0.1, Math.sin(angle) * distance, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => direction.set(0, 1, 0);
  gradient(s, [0, rgba("#a0ffb0", 0.6)], [0.3, rgba("#50e070", 0.5)], [1, rgba("#108030", 0)]);
  s.start();
  s.targetStopDuration = 0.05;
  return s;
};

// Soin instantané : un éclat vert vif, plus bref et plus serré.
export const healFlash: Recipe = (fx, at) => {
  const s = fx.create("healFlash", 100, at, "spark");
  if (!s) return null;
  sphereBurst(s, 0.5);
  s.manualEmitCount = 70;
  s.minLifeTime = 0.3;
  s.maxLifeTime = 0.6;
  s.minSize = 0.2;
  s.maxSize = 0.45;
  s.minEmitPower = 1.5;
  s.maxEmitPower = 3;
  s.gravity = new Vector3(0, 2, 0);
  gradient(s, [0, rgba("#c0ffc8", 0.7)], [0.3, rgba("#60f080", 0.55)], [1, rgba("#108030", 0)]);
  s.start();
  s.targetStopDuration = 0.05;
  return s;
};

// ——— États qui durent ———

// Mez : volutes violettes qui flottent autour de la tête.
export const mezHalo: Recipe = (fx, at) => {
  const s = fx.create("mezHalo", 80, at, "glow");
  if (!s) return null;
  sphereBurst(s, 0.45);
  s.emitRate = 45;
  s.minLifeTime = 0.8;
  s.maxLifeTime = 1.3;
  s.minSize = 0.15;
  s.maxSize = 0.35;
  s.minEmitPower = 0.05;
  s.maxEmitPower = 0.25;
  s.gravity = new Vector3(0, 0.4, 0);
  gradient(s, [0, rgba("#c080ff", 0)], [0.3, rgba("#a050ff", 0.5)], [1, rgba("#4010a0", 0)]);
  s.start();
  return s;
};

// Root : brume froide au ras du sol, autour des pieds.
export const frostMist: Recipe = (fx, at) => {
  const s = fx.create("frostMist", 60, at, "glow", true);
  if (!s) return null;
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    const angle = Math.random() * Math.PI * 2;
    const distance = 0.3 + Math.random() * 0.5;
    Vector3.TransformCoordinatesFromFloatsToRef(Math.cos(angle) * distance, 0.1, Math.sin(angle) * distance, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => direction.set(0, 1, 0);
  s.emitRate = 22;
  s.minLifeTime = 0.8;
  s.maxLifeTime = 1.4;
  s.minSize = 0.3;
  s.maxSize = 0.6;
  s.minEmitPower = 0.1;
  s.maxEmitPower = 0.3;
  gradient(s, [0, rgba("#a0d8ff", 0)], [0.3, rgba("#80c0ff", 0.25)], [1, rgba("#4080d0", 0)]);
  s.start();
  return s;
};

// Bulle qui éclate en absorbant un coup : éclats irisés dans toutes les directions.
export const bubbleShards: Recipe = (fx, at) => {
  const s = fx.create("bubbleShards", 80, at, "spark");
  if (!s) return null;
  sphereBurst(s, 1.1);
  s.manualEmitCount = 60;
  s.minLifeTime = 0.3;
  s.maxLifeTime = 0.6;
  s.minSize = 0.15;
  s.maxSize = 0.35;
  s.minEmitPower = 2.5;
  s.maxEmitPower = 5;
  s.minAngularSpeed = -6;
  s.maxAngularSpeed = 6;
  s.gravity = new Vector3(0, -4, 0);
  gradient(s, [0, rgba("#e8e0ff", 0.9)], [0.3, rgba("#a8a0ff", 0.7)], [0.6, rgba("#f0a0e0", 0.5)], [1, rgba("#6040c0", 0)]);
  s.start();
  s.targetStopDuration = 0.05;
  return s;
};

// ——— Dégâts magiques subis ———

// Brûlure : flammes qui montent de tout le corps (le point d'attache suit le personnage, à ses pieds).
export const burning: Recipe = (fx, at) => {
  const s = fx.create("burning", 200, at, "glow");
  if (!s) return null;
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.random() * 0.35;
    Vector3.TransformCoordinatesFromFloatsToRef(Math.cos(angle) * distance, 0.2 + Math.random() * 1.7, Math.sin(angle) * distance, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => direction.set((Math.random() - 0.5) * 0.3, 1, (Math.random() - 0.5) * 0.3);
  s.emitRate = 150;
  s.minLifeTime = 0.25;
  s.maxLifeTime = 0.5;
  s.minSize = 0.2;
  s.maxSize = 0.45;
  s.minEmitPower = 1;
  s.maxEmitPower = 2.2;
  gradient(s, [0, rgba("#ffd070", 0.6)], [0.35, rgba("#ff7020", 0.55)], [0.8, rgba("#b02000", 0.3)], [1, rgba("#300000", 0)]);
  s.start();
  return s;
};

// Fumée de la brûlure.
export const burningSmoke: Recipe = (fx, at) => {
  const s = fx.create("burningSmoke", 60, at, "glow", true);
  if (!s) return null;
  s.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    Vector3.TransformCoordinatesFromFloatsToRef((Math.random() - 0.5) * 0.5, 1 + Math.random() * 1, (Math.random() - 0.5) * 0.5, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => direction.set(0, 1, 0);
  s.emitRate = 25;
  s.minLifeTime = 0.6;
  s.maxLifeTime = 1;
  s.minSize = 0.35;
  s.maxSize = 0.7;
  s.minEmitPower = 0.6;
  s.maxEmitPower = 1.2;
  gradient(s, [0, rgba("#706050", 0.25)], [1, rgba("#404040", 0)]);
  s.start();
  return s;
};

// ——— Finition ———

// Gerbe d'étincelles dorées d'un coup critique (ou d'une estafilade).
export const critSparks: Recipe = (fx, at, radius = 1) => {
  const s = fx.create("critSparks", 60, at, "spark");
  if (!s) return null;
  sphereBurst(s, 0.2);
  s.manualEmitCount = Math.round(35 * radius);
  s.minLifeTime = 0.2;
  s.maxLifeTime = 0.45;
  s.minSize = 0.12;
  s.maxSize = 0.3;
  s.minEmitPower = 3;
  s.maxEmitPower = 6;
  s.gravity = new Vector3(0, -6, 0);
  gradient(s, [0, rgba("#fff4c0", 0.9)], [0.4, rgba("#ffc040", 0.7)], [1, rgba("#a05000", 0)]);
  s.start();
  s.targetStopDuration = 0.05;
  return s;
};

// Buff : spirale d'étincelles dorées qui monte autour du personnage.
export const buffSpiral: Recipe = (fx, at) => {
  const s = fx.create("buffSpiral", 140, at, "glow");
  if (!s) return null;
  const start = performance.now();
  // L'angle de naissance tourne avec le temps : les particules, qui montent, dessinent une spirale.
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    const angle = ((performance.now() - start) / 1000) * 14;
    Vector3.TransformCoordinatesFromFloatsToRef(Math.cos(angle) * 0.6, 0.1, Math.sin(angle) * 0.6, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => direction.set(0, 1, 0);
  s.emitRate = 160;
  s.minLifeTime = 0.6;
  s.maxLifeTime = 0.8;
  s.minSize = 0.15;
  s.maxSize = 0.3;
  s.minEmitPower = s.maxEmitPower = 3;
  gradient(s, [0, rgba("#fff0b0", 0.8)], [0.5, rgba("#ffcc40", 0.6)], [1, rgba("#a07000", 0)]);
  s.start();
  s.targetStopDuration = 0.6;
  return s;
};

// Résurrection : pluie d'étincelles dorées qui tombe du ciel sur le personnage.
export const resurrectRain: Recipe = (fx, at) => {
  const s = fx.create("resurrectRain", 300, at, "glow");
  if (!s) return null;
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.random() * 0.8;
    Vector3.TransformCoordinatesFromFloatsToRef(Math.cos(angle) * distance, 6, Math.sin(angle) * distance, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => direction.set(0, -1, 0);
  s.emitRate = 220;
  s.minLifeTime = 0.8;
  s.maxLifeTime = 1.1;
  s.minSize = 0.15;
  s.maxSize = 0.35;
  s.minEmitPower = 5;
  s.maxEmitPower = 7;
  gradient(s, [0, rgba("#fff8d0", 0.8)], [0.6, rgba("#ffd860", 0.6)], [1, rgba("#c08000", 0)]);
  s.start();
  s.targetStopDuration = 1.2;
  return s;
};

// Chant de vitesse : quelques notes qui jaillissent quand le Barde commence à chanter.
export const noteBurst: Recipe = (fx, at) => {
  const s = fx.create("noteBurst", 30, at, "note");
  if (!s) return null;
  sphereBurst(s, 0.4);
  s.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  s.manualEmitCount = 14;
  s.minLifeTime = 0.8;
  s.maxLifeTime = 1.2;
  s.minSize = 0.3;
  s.maxSize = 0.45;
  s.minEmitPower = 1;
  s.maxEmitPower = 2;
  s.gravity = new Vector3(0, 1, 0);
  gradient(s, [0, rgba("#ffe070", 1)], [0.7, rgba("#ffb030", 0.9)], [1, rgba("#ff9020", 0)]);
  s.start();
  s.targetStopDuration = 0.05;
  return s;
};

// Chant en cours : notes qui flottent autour du Barde.
export const notesAura: Recipe = (fx, at) => {
  const s = fx.create("notesAura", 30, at, "note", true);
  if (!s) return null;
  sphereBurst(s, 0.7);
  s.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  s.emitRate = 5;
  s.minLifeTime = 1.2;
  s.maxLifeTime = 1.8;
  s.minSize = 0.25;
  s.maxSize = 0.4;
  s.minEmitPower = 0.1;
  s.maxEmitPower = 0.3;
  s.gravity = new Vector3(0, 0.6, 0);
  gradient(s, [0, rgba("#ffe070", 0)], [0.2, rgba("#ffd050", 0.9)], [1, rgba("#ff9020", 0)]);
  s.start();
  return s;
};

// Accéléré par le chant : poussière soulevée aux pieds pendant la course.
export const speedDust: Recipe = (fx, at) => {
  const s = fx.create("speedDust", 60, at, "glow", true);
  if (!s) return null;
  s.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  sphereBurst(s, 0.3);
  s.emitRate = 35;
  s.minLifeTime = 0.4;
  s.maxLifeTime = 0.7;
  s.minSize = 0.35;
  s.maxSize = 0.7;
  s.minEmitPower = 0.2;
  s.maxEmitPower = 0.6;
  s.gravity = new Vector3(0, 0.5, 0);
  gradient(s, [0, rgba("#8a6a48", 0.55)], [1, rgba("#6a5038", 0)]);
  s.start();
  return s;
};

// Rage : flammèches rouges qui montent autour de la Lame.
export const rageFlames: Recipe = (fx, at) => {
  const s = fx.create("rageFlames", 120, at, "glow");
  if (!s) return null;
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    const angle = Math.random() * Math.PI * 2;
    const distance = 0.35 + Math.random() * 0.2;
    Vector3.TransformCoordinatesFromFloatsToRef(Math.cos(angle) * distance, Math.random() * 1.6, Math.sin(angle) * distance, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => direction.set(0, 1, 0);
  s.emitRate = 140;
  s.minLifeTime = 0.3;
  s.maxLifeTime = 0.6;
  s.minSize = 0.18;
  s.maxSize = 0.38;
  s.minEmitPower = 1;
  s.maxEmitPower = 2;
  gradient(s, [0, rgba("#ff9050", 0.8)], [0.4, rgba("#ff2010", 0.7)], [1, rgba("#500000", 0)]);
  s.start();
  return s;
};

// ——— Gardien ———

// Rempart : grandes flammes rouges qui montent tout autour du Gardien, tant que dure l'effet.
export const rampartFlames: Recipe = (fx, at) => {
  const s = fx.create("rampartFlames", 260, at, "glow");
  if (!s) return null;
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    const angle = Math.random() * Math.PI * 2;
    const distance = 0.55 + Math.random() * 0.3;
    Vector3.TransformCoordinatesFromFloatsToRef(Math.cos(angle) * distance, Math.random() * 0.6, Math.sin(angle) * distance, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => direction.set((Math.random() - 0.5) * 0.15, 1, (Math.random() - 0.5) * 0.15);
  s.emitRate = 260;
  s.minLifeTime = 0.45;
  s.maxLifeTime = 0.8;
  s.minSize = 0.3;
  s.maxSize = 0.6;
  s.minEmitPower = 3;
  s.maxEmitPower = 4.5;
  gradient(s, [0, rgba("#ffb070", 0.85)], [0.35, rgba("#ff2a10", 0.75)], [1, rgba("#500000", 0)]);
  s.start();
  return s;
};

// Charge : traînée lumineuse laissée derrière le Gardien qui fonce (les particules restent sur place).
export const chargeStreak: Recipe = (fx, at) => {
  const s = fx.create("chargeStreak", 220, at, "glow");
  if (!s) return null;
  sphereBurst(s, 0.35);
  s.emitRate = 320;
  s.minLifeTime = 0.25;
  s.maxLifeTime = 0.4;
  s.minSize = 0.3;
  s.maxSize = 0.55;
  s.minEmitPower = s.maxEmitPower = 0;
  gradient(s, [0, rgba("#ffffff", 0.7)], [0.4, rgba("#a8d8ff", 0.5)], [1, rgba("#3060c0", 0)]);
  s.start();
  return s;
};

// Cri de ralliement : onde dorée qui part du Gardien jusqu'au bord de la zone.
export const rallyWave: Recipe = (fx, at, radius = 6) =>
  wave(fx, "rallyWave", at, radius, [[0, rgba("#fff4c0", 0.9)], [0.5, rgba("#ffc840", 0.7)], [1, rgba("#a07000", 0)]], "glow");

// Immunisé aux contrôles magiques : couronne d'étincelles dorées qui tourne au-dessus de la tête.
export const rallyHalo: Recipe = (fx, at) => {
  const s = fx.create("rallyHalo", 60, at, "glow", true);
  if (!s) return null;
  const start = performance.now();
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    const angle = ((performance.now() - start) / 1000) * 6 + Math.floor(Math.random() * 3) * ((Math.PI * 2) / 3);
    Vector3.TransformCoordinatesFromFloatsToRef(Math.cos(angle) * 0.4, 0.35, Math.sin(angle) * 0.4, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => direction.set(0, 1, 0);
  s.emitRate = 60;
  s.minLifeTime = 0.4;
  s.maxLifeTime = 0.6;
  s.minSize = 0.12;
  s.maxSize = 0.22;
  s.minEmitPower = s.maxEmitPower = 0.1;
  gradient(s, [0, rgba("#fff0b0", 0.9)], [0.5, rgba("#ffcc40", 0.7)], [1, rgba("#a07000", 0)]);
  s.start();
  return s;
};

// ——— Arcaniste ———

// Givre du Trait de givre : éclats bleu pâle qui scintillent sur tout le corps tant que la cible est ralentie.
export const frostCoat: Recipe = (fx, at) => {
  const s = fx.create("frostCoat", 90, at, "spark", true);
  if (!s) return null;
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    const angle = Math.random() * Math.PI * 2;
    const distance = 0.15 + Math.random() * 0.25;
    Vector3.TransformCoordinatesFromFloatsToRef(Math.cos(angle) * distance, 0.1 + Math.random() * 1.8, Math.sin(angle) * distance, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => direction.set((Math.random() - 0.5) * 0.2, -0.3, (Math.random() - 0.5) * 0.2);
  s.emitRate = 60;
  s.minLifeTime = 0.4;
  s.maxLifeTime = 0.9;
  s.minSize = 0.08;
  s.maxSize = 0.2;
  s.minEmitPower = 0.05;
  s.maxEmitPower = 0.2;
  gradient(s, [0, rgba("#ffffff", 0.9)], [0.4, rgba("#a8e4ff", 0.7)], [1, rgba("#3080d0", 0)]);
  s.start();
  return s;
};

// Puissance arcanique : colonne d'énergie violette qui monte du lanceur…
export const arcaneColumn: Recipe = (fx, at) => {
  const s = fx.create("arcaneColumn", 260, at, "glow");
  if (!s) return null;
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.random() * 0.45;
    Vector3.TransformCoordinatesFromFloatsToRef(Math.cos(angle) * distance, Math.random() * 0.5, Math.sin(angle) * distance, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) => direction.set(0, 1, 0);
  s.emitRate = 220;
  s.minLifeTime = 0.6;
  s.maxLifeTime = 1;
  s.minSize = 0.25;
  s.maxSize = 0.5;
  s.minEmitPower = 3.5;
  s.maxEmitPower = 5;
  gradient(s, [0, rgba("#f0d8ff", 0.7)], [0.3, rgba("#b060ff", 0.6)], [0.7, rgba("#7020d0", 0.35)], [1, rgba("#300060", 0)]);
  s.start();
  return s;
};

// … entourée d'éclairs : étincelles vives, très brèves, qui crépitent autour de la colonne.
export const arcaneSparks: Recipe = (fx, at) => {
  const s = fx.create("arcaneSparks", 120, at, "spark", true);
  if (!s) return null;
  s.startPositionFunction = (worldMatrix, position: Vector3) => {
    const angle = Math.random() * Math.PI * 2;
    const distance = 0.6 + Math.random() * 0.25;
    Vector3.TransformCoordinatesFromFloatsToRef(Math.cos(angle) * distance, Math.random() * 3.5, Math.sin(angle) * distance, worldMatrix, position);
  };
  s.startDirectionFunction = (_worldMatrix, direction: Vector3) =>
    direction.set(Math.random() - 0.5, (Math.random() - 0.5) * 2, Math.random() - 0.5);
  s.emitRate = 90;
  s.minLifeTime = 0.06;
  s.maxLifeTime = 0.15;
  s.minSize = 0.2;
  s.maxSize = 0.45;
  s.minEmitPower = 4;
  s.maxEmitPower = 8;
  gradient(s, [0, rgba("#ffffff", 1)], [0.5, rgba("#d8b0ff", 0.9)], [1, rgba("#8040ff", 0)]);
  s.start();
  return s;
};

export const RECIPES: Recipe[] = [
  fireCharge,
  frostCharge,
  frostCoat,
  arcaneColumn,
  arcaneSparks,
  rampartFlames,
  chargeStreak,
  rallyWave,
  rallyHalo,
  bubbleShards,
  burning,
  burningSmoke,
  critSparks,
  buffSpiral,
  resurrectRain,
  noteBurst,
  notesAura,
  speedDust,
  rageFlames,
  mezHalo,
  frostMist,
  fireTrail,
  smokeTrail,
  fireBurst,
  frostTrail,
  frostBurst,
  arcaneTrail,
  arcaneBurst,
  silenceTrail,
  silencePuff,
  fireWave,
  fireField,
  frostWave,
  frostField,
  arcaneMist,
  healField,
  healColumn,
  healFlash,
];

