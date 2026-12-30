import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import { seeded } from "./iceWallFx";
import { SpriteLayer } from "./spriteLayer";

// The Nightrunner's Smoke Bomb (2026-12-30): a wall of plump puffs in flat tones all around the cloud, exactly as wide as
// what the server hides, its middle thin enough to see who fights inside.

Effect.ShadersStore.smokePuffFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
uniform float time;
void main() {
  // A bumpy ball, its bumps turning slowly.
  float a = atan(vUV.y, vUV.x);
  float turn = time * 0.25 + vLook.w;
  float bumps = 0.045 * abs(sin(a * 3.0 + turn)) + 0.03 * abs(sin(a * 5.0 - turn * 1.3));
  float rim = 0.9 + bumps;
  float r = length(vUV);
  if (r > rim) discard;
  // Three flat tones, lit from above, the last one the jade of his weapons underneath.
  float light = vUV.y + 0.28 * vUV.x + 1.6 * bumps * r;
  vec3 tone = light > 0.42 ? color * 1.4 : light > -0.3 ? color : mix(color * 0.62, vec3(0.16, 0.5, 0.36), 0.35);
  // The flash of the bomb, while it is fresh.
  tone = mix(tone, vec3(0.62, 1.0, 0.8), vLook.z);
  gl_FragColor = vec4(tone, vLook.y * smoothstep(0.0, 0.16, rim - r));
}`;

const COLOR = new Color3(0.34, 0.29, 0.42);
const SWELL = 0.35;
const FADE = 0.55;
const RIM = 34;
const INNER = 14;

interface Puff {
  // From the middle (shares of the radius), height (m), size (m).
  x: number;
  z: number;
  y: number;
  size: number;
  alpha: number;
  seed: number;
  tilt: number;
}
interface Cloud {
  x: number;
  z: number;
  radius: number;
  puffs: Puff[];
  age: number;
  // Seconds since the server took it away (below 0: still there).
  left: number;
}

export interface SmokeShown {
  x: number;
  z: number;
  radius: number;
}

export class SmokeFx {
  private readonly layer: SpriteLayer;
  private readonly clouds = new Map<string, Cloud>();
  private time = 0;

  constructor(scene: Scene) {
    this.layer = new SpriteLayer(scene, "smoke-puffs", "smokePuff", COLOR, (RIM + INNER) * 6);
  }

  // The clouds of the match, as the server has them.
  sync(shown: { forEach(each: (cloud: SmokeShown, id: string) => void): void; has(id: string): boolean } | undefined) {
    shown?.forEach((cloud, id) => {
      if (!this.clouds.has(id)) this.clouds.set(id, { x: cloud.x, z: cloud.z, radius: cloud.radius, puffs: puffsOf(id), age: 0, left: -1 });
    });
    for (const [id, cloud] of this.clouds) if (cloud.left < 0 && !shown?.has(id)) cloud.left = 0;
  }

  update(dt: number, heightAt: (x: number, z: number) => number) {
    this.time += dt;
    this.layer.begin();
    for (const [id, cloud] of this.clouds) {
      cloud.age += dt;
      if (cloud.left >= 0) cloud.left += dt;
      if (cloud.left > FADE) {
        this.clouds.delete(id);
        continue;
      }
      const s = Math.min(1, cloud.age / SWELL) - 1;
      const swell = 1 + s * s * s;
      const fade = cloud.left < 0 ? 1 : 1 - cloud.left / FADE;
      const flash = Math.max(0, 1 - cloud.age / 0.22);
      for (const puff of cloud.puffs) {
        const x = cloud.x + puff.x * cloud.radius * swell;
        const z = cloud.z + puff.z * cloud.radius * swell;
        const breath = 1 + 0.06 * Math.sin(this.time * 1.4 + puff.seed);
        const size = puff.size * breath * (0.35 + 0.65 * swell) * (1 + 0.25 * (1 - fade));
        this.layer.facing(0, x, heightAt(x, z) + puff.y * swell + 0.5 * (1 - fade), z, size, size, puff.tilt, puff.alpha * fade, flash, puff.seed);
      }
    }
    this.layer.flush(this.time);
  }

  clear() {
    this.clouds.clear();
    this.layer.clear();
  }

  dispose() {
    this.clouds.clear();
    this.layer.dispose();
  }
}

// The same cloud for every player.
function puffsOf(id: string): Puff[] {
  const random = seeded(id);
  const puffs: Puff[] = [];
  for (let i = 0; i < RIM; i++) {
    const angle = ((i + 0.6 * random()) / RIM) * Math.PI * 2;
    // (Their outer edge on the edge of the cloud.)
    const low = i % 2 === 0;
    const out = (low ? 0.82 : 0.76) + 0.06 * random();
    puffs.push({ x: Math.sin(angle) * out, z: Math.cos(angle) * out, y: low ? 0.35 + 0.2 * random() : 0.95 + 0.45 * random(), size: (low ? 2.1 : 1.7) + 0.6 * random(), alpha: low ? 0.8 : 0.62, seed: random() * 6.28, tilt: random() - 0.5 });
  }
  for (let i = 0; i < INNER; i++) {
    const angle = random() * Math.PI * 2;
    const out = 0.7 * Math.sqrt(random());
    puffs.push({ x: Math.sin(angle) * out, z: Math.cos(angle) * out, y: 0.3 + 1.1 * random(), size: 1.8 + random(), alpha: 0.2, seed: random() * 6.28, tilt: random() - 0.5 });
  }
  return puffs;
}
