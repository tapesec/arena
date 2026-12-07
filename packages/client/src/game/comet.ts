import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import type { Scene } from "@babylonjs/core/scene";
import { terrainHeight } from "@arena/shared";
import { fireBurst, fireTrail, fireWave, type ParticleFactory } from "./particles";

// La comète du Kraken (décidé le 2026-12-06) : annoncée par le serveur (« bossComet »), elle traverse le ciel pendant
// les FALL_SECONDS dernières secondes avant l'apparition du boss et s'écrase dans l'étang (gerbe de feu et onde).

const FALL_SECONDS = 4;
// Point de départ, par rapport à l'impact (m) : haut dans le ciel, de biais.
const START = new Vector3(45, 90, 35);
const RADIUS = 1.6;

export class Comet {
  private mesh: Mesh | null = null;
  private trail: ParticleSystem | null = null;
  private readonly at = new Vector3();
  private readonly impact: Vector3;
  // Secondes avant l'impact.
  private remaining: number;
  done = false;

  constructor(
    private readonly scene: Scene,
    private readonly particles: ParticleFactory,
    x: number,
    z: number,
    seconds: number,
    // À l'impact (l'eau qui gicle : voir Game).
    private readonly onImpact?: (x: number, z: number) => void,
  ) {
    this.impact = new Vector3(x, terrainHeight(x, z), z);
    this.remaining = seconds;
  }

  update(dt: number) {
    if (this.done) return;
    this.remaining -= dt;
    if (this.remaining > FALL_SECONDS) return;
    if (!this.mesh) this.launch();
    const progress = Math.min(1, 1 - this.remaining / FALL_SECONDS);
    // Accélère en tombant.
    const eased = progress * progress;
    this.at.copyFrom(this.impact).addInPlace(START.scale(1 - eased));
    this.mesh!.position.copyFrom(this.at);
    if (progress >= 1) this.explode();
  }

  private launch() {
    const material = new StandardMaterial("comet", this.scene);
    material.emissiveColor = new Color3(1, 0.75, 0.35);
    material.disableLighting = true;
    this.mesh = CreateSphere("comet", { diameter: RADIUS * 2, segments: 12 }, this.scene);
    this.mesh.material = material;
    this.mesh.isPickable = false;
    this.at.copyFrom(this.impact).addInPlace(START);
    this.trail = fireTrail(this.particles, this.at);
  }

  private explode() {
    this.done = true;
    this.trail?.stop();
    this.mesh?.material?.dispose();
    this.mesh?.dispose();
    this.mesh = null;
    const at = this.impact.clone();
    fireBurst(this.particles, at.clone());
    fireWave(this.particles, at.clone(), 9);
    this.onImpact?.(at.x, at.z);
  }

  dispose() {
    this.done = true;
    this.trail?.stop();
    this.mesh?.material?.dispose();
    this.mesh?.dispose();
  }
}
