import type { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import { BILLOWS, BILLOW_GLSL } from "./billows";
import { seeded } from "./iceWallFx";
import { SpriteLayer } from "./spriteLayer";

// The Nightrunner's Smoke Bomb (2026-12-30; drawn again the same day, the designer found it too plain): it bursts out of
// the bomb and rolls outwards, then stands as a wall of heavy billows, exactly as wide as what the server hides. It turns
// slowly, boils, and wisps come off its top. Its middle is a thin haze: one must see who fights inside.

// Shape below 8: a billow (its whole part: which picture; the rest: how much of it has worn away); 8: its shadow on the
// ground. vLook: shape, alpha, flash of the bomb, shade (0 dark, 1 light).
Effect.ShadersStore.smokePuffFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
${BILLOW_GLSL}
void main() {
  if (vLook.x > 7.5) {
    float r = length(vUV);
    gl_FragColor = vec4(0.07, 0.05, 0.11, vLook.y * (1.0 - smoothstep(0.86, 1.0, r)) * (0.45 + 0.55 * smoothstep(0.35, 0.92, r)));
    return;
  }
  vec4 puff = billow(floor(vLook.x), vUV);
  float gone = fract(vLook.x);
  float a = puff.a * smoothstep(gone, gone + 0.4, puff.b + 0.41);
  // Four tones melting into one another, as painted: the hollows dark, the crests pale.
  float light = puff.r + 0.24 * (vLook.w - 0.5);
  vec3 tone = color * 0.42;
  tone = mix(tone, color * 0.78, smoothstep(0.18, 0.38, light));
  tone = mix(tone, color * 1.2, smoothstep(0.42, 0.62, light));
  tone = mix(tone, color * 1.6 + 0.05, smoothstep(0.64, 0.84, light));
  // The jade of his weapons, from below.
  tone = mix(tone, vec3(0.12, 0.46, 0.34), 0.42 * (1.0 - smoothstep(-0.85, -0.1, vUV.y)) * (1.0 - vLook.w));
  tone = mix(tone, vec3(0.66, 1.0, 0.82), vLook.z);
  gl_FragColor = vec4(tone, a * vLook.y);
}`;

const COLOR = new Color3(0.42, 0.385, 0.48);
// Rolls out of the bomb, and wears away (s).
const SWELL = 0.55;
const FADE = 0.8;
// The foot of the wall, its top, the haze inside, the wisps off the top.
const COUNTS = { foot: 20, top: 16, haze: 11, wisp: 9 };
const WISP_LIFE = 2.4;
// The wall turns (radians per second).
const TURN = 0.07;
const TOTAL = COUNTS.foot + COUNTS.top + COUNTS.haze + COUNTS.wisp;

interface Puff {
  kind: keyof typeof COUNTS;
  // From the middle: angle, distance (shares of the radius), height (m), size (m).
  angle: number;
  out: number;
  y: number;
  size: number;
  alpha: number;
  shade: number;
  tile: number;
  seed: number;
  // It comes out this long after the bomb has burst (s).
  delay: number;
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
// One of them this frame, to draw the farthest first.
interface Drawn {
  shape: number;
  x: number;
  y: number;
  z: number;
  size: number;
  tilt: number;
  alpha: number;
  flash: number;
  shade: number;
  near: number;
}

export interface SmokeShown {
  x: number;
  z: number;
  radius: number;
}

export class SmokeFx {
  private readonly layer: SpriteLayer;
  private readonly clouds = new Map<string, Cloud>();
  private readonly pool: Drawn[] = [];
  private readonly drawn: Drawn[] = [];
  private time = 0;

  constructor(scene: Scene, billows: RawTexture) {
    this.layer = new SpriteLayer(scene, "smoke-puffs", "smokePuff", COLOR, (TOTAL + 1) * 6, { name: "billows", texture: billows, round: true });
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
    this.drawn.length = 0;
    for (const [id, cloud] of this.clouds) {
      cloud.age += dt;
      if (cloud.left >= 0) cloud.left += dt;
      if (cloud.left > FADE) {
        this.clouds.delete(id);
        continue;
      }
      const gone = cloud.left < 0 ? 0 : cloud.left / FADE;
      const spread = eased(cloud.age / SWELL);
      this.layer.flat(8, cloud.x, heightAt(cloud.x, cloud.z) + 0.06, cloud.z, cloud.radius * 2 * spread, 0, 0.5 * spread * (1 - gone), 0, 0);
      for (const puff of cloud.puffs) this.place(cloud, puff, gone, heightAt);
    }
    this.drawn.sort((a, b) => a.near - b.near);
    for (const d of this.drawn) this.layer.facing(d.shape, d.x, d.y, d.z, d.size, d.size, d.tilt, d.alpha, d.flash, d.shade);
    this.layer.flush(this.time);
  }

  private place(cloud: Cloud, puff: Puff, gone: number, heightAt: (x: number, z: number) => number) {
    const age = cloud.age - puff.delay;
    if (age <= 0) return;
    const t = this.time;
    const spread = eased(age / SWELL);
    // While it rolls out it goes round faster, and is thrown up in the middle of its way.
    const angle = puff.angle + TURN * t + (1 - spread) * 0.7;
    let out = puff.out * spread;
    let y = puff.y * (0.3 + 0.7 * spread) + 0.7 * Math.sin(Math.PI * Math.min(1, age / SWELL)) * (puff.kind === "haze" ? 0.3 : 1);
    let size = puff.size * (0.3 + 0.7 * spread) * (1 + 0.07 * Math.sin(t * 1.3 + puff.seed));
    let alpha = puff.alpha;
    let worn = 0;
    if (puff.kind === "wisp") {
      // Again and again, off the top of the wall.
      const life = ((age + puff.seed) % WISP_LIFE) / WISP_LIFE;
      y += 1.9 * life;
      out += 0.05 * Math.sin(life * 5 + puff.seed);
      size *= 0.6 + 0.8 * life;
      alpha *= Math.min(1, life * 5);
      worn = Math.max(0, (life - 0.25) / 0.75);
    } else y += 0.09 * Math.sin(t * 0.9 + puff.seed * 2);
    // It wears away from its thinnest, rising a little.
    // (Off the whole numbers: the shader reads the picture in it.)
    worn = Math.min(0.97, Math.max(0.02, worn, gone * 1.1));
    const x = cloud.x + Math.sin(angle) * out * cloud.radius;
    const z = cloud.z + Math.cos(angle) * out * cloud.radius;
    const one = (this.pool[this.drawn.length] ??= {} as Drawn);
    const back = this.layer.back;
    one.shape = puff.tile + worn;
    one.x = x;
    one.y = heightAt(x, z) + y + 0.8 * gone;
    one.z = z;
    one.size = size * (1 + 0.2 * gone);
    one.tilt = 0.22 * Math.sin(t * 0.35 + puff.seed);
    one.alpha = alpha * Math.min(1, age / 0.06);
    one.flash = 0.85 * Math.max(0, 1 - age / 0.2);
    one.shade = puff.shade;
    one.near = x * back.x + one.y * back.y + z * back.z;
    this.drawn.push(one);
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

// Fast out of the bomb, then braked by the air.
function eased(share: number): number {
  const s = 1 - Math.max(0, Math.min(1, share));
  return 1 - s * s * s;
}

// The same cloud for every player.
function puffsOf(id: string): Puff[] {
  const random = seeded(id);
  const puffs: Puff[] = [];
  const add = (kind: Puff["kind"], i: number, given: Omit<Puff, "kind" | "angle" | "tile" | "seed" | "delay">) =>
    puffs.push({ kind, angle: ((i + 0.7 * random()) / COUNTS[kind]) * Math.PI * 2, tile: Math.floor(random() * BILLOWS) % BILLOWS, seed: random() * 6.28, delay: 0.12 * random(), ...given });
  // (Their outer edge on the edge of the cloud.)
  for (let i = 0; i < COUNTS.foot; i++) add("foot", i, { out: 0.76 + 0.06 * random(), y: 0.55 + 0.25 * random(), size: 2.9 + 0.8 * random(), alpha: 0.95, shade: 0.15 + 0.25 * random() });
  for (let i = 0; i < COUNTS.top; i++) add("top", i, { out: 0.7 + 0.07 * random(), y: 1.45 + 0.6 * random(), size: 2.5 + 0.9 * random(), alpha: 0.85, shade: 0.6 + 0.4 * random() });
  for (let i = 0; i < COUNTS.haze; i++) add("haze", i, { out: 0.6 * Math.sqrt(random()), y: 0.35 + 0.6 * random(), size: 2 + random(), alpha: 0.2, shade: 0.5 });
  for (let i = 0; i < COUNTS.wisp; i++) add("wisp", i, { out: 0.62 + 0.16 * random(), y: 1.9 + 0.4 * random(), size: 1.1 + 0.5 * random(), alpha: 0.7, shade: 0.9 });
  return puffs;
}
