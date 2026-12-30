import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { AUTO_SHOT_RELEASE, autoShotFlight } from "@arena/shared";
import { BODY_CENTER } from "./codeVisuals";
import type { SpellLight } from "./spellLights";
import { SpriteLayer } from "./spriteLayer";

// What the Mirage's sling throws (the designer, 2026-12-30): a real bead of amber glass, like the vials at her belt. It chips
// on its target, glances off, hops once on the ground, and breaks into shards as it comes down again. One draw call.

export const AMBER = new Color3(1, 0.55, 0.14);

// Shape 0: the bead (vLook.z: how far its swirl has turned); 1: a shard; 2: the light behind the bead, its head at the far
// end; 3: a halo; 4: the flash of a shock. vLook: shape, alpha, heat, seed.
Effect.ShadersStore.glassBeadFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
const vec3 PALE = vec3(1.0, 0.9, 0.62);
const vec3 DEEP = vec3(0.72, 0.2, 0.03);
const vec3 DARK = vec3(0.26, 0.07, 0.03);
void main() {
  vec3 tone = color;
  float alpha = 1.0;
  float r = length(vUV);
  if (vLook.x < 0.5) {
    if (r > 1.0) discard;
    // Drawn to stand out on the orange sand: a dark outline, deep amber, the light gathered on the far side from the
    // lamp, a vein that turns inside, a hard highlight.
    float lit = dot(vUV, vec2(0.62, -0.78));
    tone = mix(DEEP, color, smoothstep(-0.35, 0.5, lit));
    float c = cos(vLook.z);
    float s = sin(vLook.z);
    vec2 p = vec2(c * vUV.x - s * vUV.y, s * vUV.x + c * vUV.y);
    if (abs(p.y - 0.3 * p.x * p.x + 0.25) < 0.07) tone = mix(tone, PALE, 0.35);
    if (length(vUV - vec2(-0.3, 0.36)) > 1.0) tone = PALE;
    if (length((vUV - vec2(-0.34, 0.4)) * vec2(1.0, 1.35)) < 0.26) tone = vec3(1.0);
    if (r > 0.86) tone = DARK;
  } else if (vLook.x < 1.5) {
    // A long uneven splinter of two facets.
    float top = 0.15 + 0.4 * fract(vLook.w * 3.7);
    float wide = vUV.y < top ? (vUV.y + 1.0) / (top + 1.0) : (1.0 - vUV.y) / (1.0 - top);
    float x = vUV.x - 0.18 * sin(vLook.w * 9.0) * wide;
    if (abs(x) > wide * 0.8) discard;
    tone = x > 0.12 * vUV.y ? mix(color, PALE, 0.8) : mix(DEEP, color, 0.4);
    if (abs(x) > wide * 0.8 - 0.14) tone = DARK;
  } else if (vLook.x < 2.5) {
    float along = vUV.x * 0.5 + 0.5;
    float across = abs(vUV.y);
    if (across > along) discard;
    tone = across < 0.3 * along ? PALE : color;
    alpha = along * along * (across < 0.3 * along ? 0.85 : 0.45);
  } else if (vLook.x < 3.5) {
    float a = max(0.0, 1.0 - r);
    tone = mix(color, PALE, 0.5);
    alpha = a * a * 0.9;
  } else {
    float turn = atan(vUV.y, vUV.x) + vLook.w;
    float spikes = 0.25 + 0.7 * pow(abs(sin(turn * 3.5)), 6.0);
    if (r > spikes) discard;
    tone = r < spikes * 0.55 ? vec3(1.0, 0.97, 0.86) : mix(color, PALE, 0.4);
  }
  gl_FragColor = vec4(tone, alpha * vLook.y);
}`;

// Larger than life, to be seen from the game's camera (m).
const SIZE = 0.58;
const HALO = 1.7;
const TAIL = { length: 3, width: 0.5 };
const IMPACT_FRONT = 0.45;
const SPIN = 17;
// A bead that glances off: its speed back and up (m/s), its fall (m/s²), its size, what a hop on the ground leaves of its climb.
const GLANCE = { speed: 6.5, up: 3.6, gravity: 24, size: 0.85, hop: 0.45, tail: 0.1 };
const SHARDS = { chips: 7, broken: 11, speed: 4.6, gravity: 15, bounce: 0.35, life: 0.7, size: 0.36 };
const FLASH = { time: 0.13, size: 1.25, radius: 4.5, intensity: 1.1 };
const LIGHT = { radius: 3.5, intensity: 0.7 };
const MAX = 220;

interface Bead {
  by: string;
  age: number;
  // 1: a basic attack; more: a stronger bead (its shock and its shards).
  scale: number;
  hand: () => Vector3 | null;
  target: TransformNode;
  from: Vector3 | null;
  flight: number;
  at: Vector3;
  stopAt?: Vector3;
  // It was already in the air then: it ends there at once.
  cut?: boolean;
}

export interface Glance {
  at: Vector3;
  speed: Vector3;
  floor: number;
  // When it first touches the ground, and when it comes down again (s).
  lands: number;
  breaks: number;
}

interface Shard {
  at: Vector3;
  speed: Vector3;
  floor: number;
  size: number;
  angle: number;
  spin: number;
  seed: number;
  age: number;
  life: number;
}

export function glanceOff(at: Vector3, speed: Vector3, floor: number): Glance {
  const g = GLANCE.gravity;
  const lands = (speed.y + Math.sqrt(speed.y * speed.y + 2 * g * Math.max(0, at.y - floor))) / g;
  return { at, speed, floor, lands, breaks: lands + (2 * GLANCE.hop * (g * lands - speed.y)) / g };
}

export function glancePoint({ at, speed, floor, lands }: Glance, t: number, out: Vector3): Vector3 {
  const g = GLANCE.gravity;
  out.set(at.x + speed.x * t, at.y + speed.y * t - (g * t * t) / 2, at.z + speed.z * t);
  if (t > lands) {
    const since = t - lands;
    out.y = floor + Math.max(0, GLANCE.hop * (g * lands - speed.y) * since - (g * since * since) / 2);
  }
  return out;
}

export class BeadFx {
  private readonly layer: SpriteLayer;
  private beads: Bead[] = [];
  private glances: (Glance & { age: number; scale: number })[] = [];
  private shards: Shard[] = [];
  private flashes: { at: Vector3; age: number; scale: number; seed: number }[] = [];
  private time = 0;
  private readonly to = new Vector3();
  private readonly way = new Vector3();
  private readonly tail = new Vector3();

  constructor(
    scene: Scene,
    private heightAt: (x: number, z: number) => number,
  ) {
    // ("fx-": it takes the glow of the spells, see spellGlow.ts.)
    this.layer = new SpriteLayer(scene, "fx-glass-bead", "glassBead", AMBER, MAX);
  }

  // The sling lets go at the release of the gesture: hand gives where from.
  shoot(hand: () => Vector3 | null, target: TransformNode, by = "", scale = 1) {
    this.beads.push({ by, age: 0, scale, hand, target, from: null, flight: 0, at: new Vector3() });
  }

  // The first one in the air from this thrower to this target breaks here: something stopped it on its way.
  stop(by: string, target: TransformNode, at: Vector3) {
    const bead = this.beads.find((b) => b.by === by && b.target === target && !b.stopAt);
    if (!bead) return;
    bead.stopAt = at.clone();
    bead.cut = !!bead.from;
  }

  update(dt: number) {
    if (!this.beads.length && !this.glances.length && !this.shards.length && !this.flashes.length) return;
    this.time += dt;
    this.layer.begin();
    this.beads = this.beads.filter((bead) => this.fly(bead, dt));
    this.glances = this.glances.filter((glance) => this.fall(glance, dt));
    this.shards = this.shards.filter((shard) => this.tumble(shard, dt));
    this.flashes = this.flashes.filter((flash) => {
      flash.age += dt;
      const t = flash.age / FLASH.time;
      if (t >= 1) return false;
      const size = FLASH.size * flash.scale * (0.6 + 0.6 * t);
      this.layer.facing(4, flash.at.x, flash.at.y, flash.at.z, size, size, 0, 1 - t * t, 0, flash.seed);
      return true;
    });
    this.layer.flush(this.time);
  }

  // false: it is over.
  private fly(bead: Bead, dt: number): boolean {
    bead.age += dt;
    if (bead.target.isDisposed()) return false;
    if (bead.age < AUTO_SHOT_RELEASE) return true;
    this.to.copyFrom(bead.stopAt ?? bead.target.getAbsolutePosition());
    if (!bead.stopAt) this.to.y += BODY_CENTER;
    if (!bead.from) {
      bead.from = (bead.hand() ?? this.to).clone();
      bead.flight = Math.max(0.01, autoShotFlight(Vector3.Distance(bead.from, this.to)));
    }
    this.to.subtractToRef(bead.from, this.way);
    const distance = this.way.length();
    if (distance < 1e-3) this.way.set(0, 0, 1);
    else this.way.scaleInPlace(1 / distance);
    const share = bead.cut ? 1 : Math.min(1, (bead.age - AUTO_SHOT_RELEASE) / bead.flight);
    const ahead = share * Math.max(0, distance - (bead.stopAt ? 0 : IMPACT_FRONT));
    bead.at.copyFrom(bead.from).addInPlace(this.way.scaleToRef(ahead, this.tail));
    if (share < 1) {
      this.tail.copyFrom(this.way).scaleInPlace(-Math.min(ahead, TAIL.length)).addInPlace(bead.at);
      this.draw(bead.at, this.tail, 1);
      return true;
    }
    const scale = bead.scale;
    this.flash(bead.at, scale);
    // (Stopped by an umbrella, it breaks there.)
    this.scatter(bead.at, this.way.scale(-1), bead.stopAt ? SHARDS.broken : Math.round(SHARDS.chips * scale), scale);
    if (!bead.stopAt) this.glance(bead.at.clone(), this.way, scale);
    return false;
  }

  // Up and back from the way it came, to one side or the other, never the same way.
  private glance(at: Vector3, incoming: Vector3, scale: number) {
    const back = new Vector3(-incoming.x, 0, -incoming.z);
    if (back.lengthSquared() < 1e-6) back.set(0, 0, 1);
    back.normalize();
    const side = (Math.random() < 0.5 ? -1 : 1) * (0.7 + 0.5 * Math.random());
    const speed = new Vector3(back.x + back.z * side, 0, back.z - back.x * side).normalize().scaleInPlace(GLANCE.speed * (0.85 + 0.3 * Math.random()));
    speed.y = GLANCE.up * (0.85 + 0.3 * Math.random());
    const floor = Math.min(this.heightAt(at.x, at.z) + SIZE * GLANCE.size * 0.5, at.y);
    this.glances.push({ ...glanceOff(at, speed, floor), age: 0, scale });
  }

  private fall(glance: Glance & { age: number; scale: number }, dt: number): boolean {
    glance.age += dt;
    glancePoint(glance, Math.min(glance.age, glance.breaks), this.to);
    if (glance.age >= glance.breaks) {
      this.flash(this.to, 0.6);
      this.scatter(this.to, new Vector3(glance.speed.x, 0, glance.speed.z).normalize(), SHARDS.broken, 0.8);
      return false;
    }
    glancePoint(glance, Math.max(0, glance.age - GLANCE.tail), this.tail);
    this.draw(this.to, this.tail, GLANCE.size);
    return true;
  }

  private draw(at: Vector3, tail: Vector3, scale: number) {
    this.layer.facing(3, at.x, at.y, at.z, HALO * scale, HALO * scale, 0, 1, 0, 0);
    if (Vector3.DistanceSquared(at, tail) > 0.01) this.layer.along(2, tail, at, TAIL.width * scale, 1, 0, 0);
    this.layer.facing(0, at.x, at.y, at.z, SIZE * scale, SIZE * scale, 0, 1, this.time * SPIN, 0);
  }

  private flash(at: Vector3, scale: number) {
    this.flashes.push({ at: at.clone(), age: 0, scale, seed: Math.random() * 6 });
  }

  // Shards of glass flung about a way.
  private scatter(at: Vector3, way: Vector3, count: number, scale: number) {
    const r = Math.random;
    for (let i = 0; i < count; i++) {
      const speed = new Vector3(way.x * 0.7 + (r() - 0.5) * 1.8, 0.3 + r() * 0.8, way.z * 0.7 + (r() - 0.5) * 1.8).normalize().scaleInPlace(SHARDS.speed * scale * (0.5 + 0.8 * r()));
      this.shards.push({
        at: at.clone(),
        speed,
        floor: Math.min(this.heightAt(at.x, at.z) + 0.05, at.y),
        size: SHARDS.size * (0.55 + 0.8 * r()),
        angle: r() * 6.28,
        spin: (r() < 0.5 ? -1 : 1) * (6 + 12 * r()),
        seed: r() * 6,
        age: 0,
        life: SHARDS.life * (0.7 + 0.6 * r()),
      });
    }
  }

  private tumble(shard: Shard, dt: number): boolean {
    shard.age += dt;
    if (shard.age >= shard.life) return false;
    const { at, speed } = shard;
    speed.y -= SHARDS.gravity * dt;
    at.addInPlaceFromFloats(speed.x * dt, speed.y * dt, speed.z * dt);
    shard.angle += shard.spin * dt;
    if (at.y < shard.floor) {
      at.y = shard.floor;
      speed.y = Math.abs(speed.y) * SHARDS.bounce;
      speed.x *= 0.6;
      speed.z *= 0.6;
      shard.spin *= 0.5;
    }
    const size = shard.size * Math.min(1, (shard.life - shard.age) / 0.18);
    // (It turns over as it spins: seen from the side it is thin.)
    const face = 0.25 + 0.75 * Math.abs(Math.cos(shard.angle * 0.8 + shard.seed));
    this.layer.facing(1, at.x, at.y, at.z, size * 0.75 * face, size * 1.3, shard.angle, 1, 0, shard.seed);
    return true;
  }

  lights(out: SpellLight[]) {
    for (const { from, at } of this.beads) if (from) out.push({ x: at.x, y: at.y, z: at.z, radius: LIGHT.radius, intensity: LIGHT.intensity, color: AMBER });
    for (const { at, age, scale } of this.flashes) out.push({ x: at.x, y: at.y, z: at.z, radius: FLASH.radius * scale, intensity: FLASH.intensity * (1 - age / FLASH.time), color: AMBER });
  }

  clear() {
    this.beads = [];
    this.glances = [];
    this.shards = [];
    this.flashes = [];
    this.layer.clear();
  }

  dispose() {
    this.clear();
    this.layer.dispose();
  }
}
