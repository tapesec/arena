import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import type { Scene } from "@babylonjs/core/scene";

// Sand that lay on the great trapdoor and pours into its pit the first time it opens: grains falling from the two
// edges of the gap between its leaves, all along them.
const RATE = 2600;

export class TrapSand {
  private readonly system: ParticleSystem;
  private readonly texture: DynamicTexture;
  // Middle of the pit, half the gap between the leaves along (ux, uz), and half the width of the pit across.
  private gap = { x: 0, y: 0, z: 0, half: 0, width: 0, ux: 1, uz: 0 };

  constructor(scene: Scene) {
    const size = 32;
    this.texture = new DynamicTexture("trap-sand", size, scene, true);
    const ctx = this.texture.getContext() as CanvasRenderingContext2D;
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.6, "rgba(255,255,255,0.8)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    this.texture.hasAlpha = true;
    this.texture.update();
    const system = new ParticleSystem("trap-sand", 3200, scene);
    system.particleTexture = this.texture;
    system.emitter = Vector3.Zero();
    system.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    // Clock in seconds: lifetimes in seconds, speeds in meters per second.
    system.updateSpeed = 1 / 60;
    system.minLifeTime = 0.55;
    system.maxLifeTime = 0.95;
    system.minSize = 0.05;
    system.maxSize = 0.15;
    system.gravity = new Vector3(0, -9, 0);
    system.color1 = new Color4(0.9, 0.78, 0.56, 0.95);
    system.color2 = new Color4(0.78, 0.66, 0.46, 0.9);
    system.colorDead = new Color4(0.7, 0.6, 0.42, 0);
    system.emitRate = 0;
    system.startPositionFunction = (_world, position) => {
      const g = this.gap;
      const along = (Math.random() < 0.5 ? -1 : 1) * (g.half + Math.random() * 0.25);
      const across = (Math.random() * 2 - 1) * g.width;
      position.set(g.x + along * g.ux - across * g.uz, g.y, g.z + along * g.uz + across * g.ux);
    };
    system.startDirectionFunction = (_world, direction, particle) => {
      // Towards the gap, slowly: the grains slip over the edge, then fall.
      const g = this.gap;
      const side = (particle.position.x - g.x) * g.ux + (particle.position.z - g.z) * g.uz > 0 ? -1 : 1;
      const push = 0.3 + Math.random() * 0.7;
      direction.set(side * push * g.ux + (Math.random() - 0.5) * 0.3, -Math.random() * 0.6, side * push * g.uz + (Math.random() - 0.5) * 0.3);
    };
    system.start();
    this.system = system;
  }

  // The gap as it is now; pouring: whether sand still falls from its edges.
  update(gap: { x: number; y: number; z: number; half: number; width: number; ux: number; uz: number }, pouring: boolean) {
    this.gap = gap;
    this.system.emitRate = pouring ? RATE : 0;
  }

  // No more sand (its pit is gone).
  stop() {
    this.system.emitRate = 0;
  }

  dispose() {
    this.system.dispose(false);
    this.texture.dispose();
  }
}
