import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { AUTO_SHOT_RELEASE, MARKSMAN_SHOT_SPEED, autoShotFlight } from "@arena/shared";
import { BODY_CENTER } from "./codeVisuals";
import type { SpellLight } from "./spellLights";
import { RAISED, VOLLEY, VOLLEY_ENDS, toWorld, whirlWay } from "./slingThrow";
import { SpriteLayer } from "./spriteLayer";

// What the Mirage's sling throws (the designer, 2026-12-30): a real bead of amber glass, like the vials at her belt. It breaks
// on its target: its shards glance off, bounce on the ground and are gone. One draw call.

export const AMBER = new Color3(1, 0.55, 0.14);

// Shape 0: the bead (vLook.z: how far its swirl has turned); 1: a shard; 2: the light behind the bead, its head at the far
// end; 3: a halo; 4: the flash of a shock; 5: a piece of the wake of the whirling sling. vLook: shape, alpha, heat, seed.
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
  } else if (vLook.x > 4.5) {
    float across = abs(vUV.y);
    tone = mix(color, PALE, step(across, 0.35));
    alpha = across < 0.35 ? 0.9 : 0.5;
  } else {
    float turn = atan(vUV.y, vUV.x) + vLook.w;
    float spikes = 0.25 + 0.7 * pow(abs(sin(turn * 3.5)), 6.0);
    if (r > spikes) discard;
    tone = r < spikes * 0.55 ? vec3(1.0, 0.97, 0.86) : mix(color, PALE, 0.4);
  }
  gl_FragColor = vec4(tone, alpha * vLook.y);
}`;

// Larger than life, to be seen from the game's camera (m).
const SIZE = 0.44;
const HALO = 1.35;
const TAIL = { length: 3, width: 0.4 };
const IMPACT_FRONT = 0.45;
const SPIN = 17;
const SHARDS = { count: 6, speed: 4.6, gravity: 15, bounce: 0.35, life: 0.6, size: 0.2 };
const FLASH = { time: 0.13, size: 1.25, radius: 4.5, intensity: 1.1 };
const LIGHT = { radius: 3.5, intensity: 0.7 };
const MAX = 220;
// The wake of the sling as it whirls above her: how far from her hand (m), how much of a turn it covers, in how many pieces.
const WAKE = { reach: 0.95, turn: 0.85, pieces: 18, width: 0.3 };

interface Bead {
  by: string;
  age: number;
  release: number;
  // The beads of a same throw; the first one is the one that counts.
  throwId: number;
  first: boolean;
  aside: readonly [number, number];
  // Of its shock and its shards (1: a basic attack).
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

export class BeadFx {
  private readonly layer: SpriteLayer;
  private beads: Bead[] = [];
  private throws = 0;
  private whirls: { age: number; hand: () => Vector3 | null; target: TransformNode }[] = [];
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
  shoot(hand: () => Vector3 | null, target: TransformNode, by = "") {
    this.throwing(hand, target, by, [{ release: AUTO_SHOT_RELEASE, aside: [0, 0] }], 1);
  }

  // whirling: her hand, for as long as the sling turns.
  volley(hand: () => Vector3 | null, target: TransformNode, by = "", whirling = hand) {
    this.whirls.push({ age: 0, hand: whirling, target });
    this.throwing(hand, target, by, VOLLEY.aside.map((aside, i) => ({ release: VOLLEY.release + i * VOLLEY.every, aside })), VOLLEY.scale);
  }

  private throwing(hand: () => Vector3 | null, target: TransformNode, by: string, beads: { release: number; aside: readonly [number, number] }[], scale: number) {
    this.throws++;
    beads.forEach((bead, i) => this.beads.push({ ...bead, by, age: 0, throwId: this.throws, first: !i, scale, hand, target, from: null, flight: 0, at: new Vector3() }));
  }

  // The first throw in the air from this thrower to this target breaks here, bead after bead: something stopped it.
  stop(by: string, target: TransformNode, at: Vector3) {
    const first = this.beads.find((b) => b.first && b.by === by && b.target === target && !b.stopAt) ?? this.beads.find((b) => b.by === by && b.target === target && !b.stopAt);
    if (!first) return;
    for (const bead of this.beads) {
      if (bead.throwId !== first.throwId) continue;
      bead.stopAt = at.clone();
      bead.cut = bead === first && !!bead.from;
      // (Its way is shorter, not its pace.)
      if (bead.from) bead.flight = Math.max(0.01, Vector3.Distance(bead.from, at) / MARKSMAN_SHOT_SPEED);
    }
  }

  update(dt: number) {
    if (!this.beads.length && !this.whirls.length && !this.shards.length && !this.flashes.length) return;
    this.time += dt;
    this.layer.begin();
    this.whirls = this.whirls.filter((whirl) => this.wake(whirl, dt));
    this.beads = this.beads.filter((bead) => this.fly(bead, dt));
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
    if (bead.age < bead.release) return true;
    this.to.copyFrom(bead.stopAt ?? bead.target.getAbsolutePosition());
    if (!bead.stopAt) this.to.y += BODY_CENTER;
    if (bead.from) {
      // (Aside of the way it goes.)
      this.to.subtractToRef(bead.from, this.way);
      const flat = Math.hypot(this.way.x, this.way.z) || 1;
      this.to.addInPlaceFromFloats((this.way.z / flat) * bead.aside[0], bead.aside[1], (-this.way.x / flat) * bead.aside[0]);
    }
    if (!bead.from) {
      // (She fell before it left.)
      const hand = bead.hand();
      if (!hand) return false;
      bead.from = hand.clone();
      bead.flight = Math.max(0.01, autoShotFlight(Vector3.Distance(bead.from, this.to), MARKSMAN_SHOT_SPEED));
    }
    this.to.subtractToRef(bead.from, this.way);
    const distance = this.way.length();
    if (distance < 1e-3) this.way.set(0, 0, 1);
    else this.way.scaleInPlace(1 / distance);
    const share = bead.cut ? 1 : Math.min(1, (bead.age - bead.release) / bead.flight);
    const ahead = share * Math.max(0, distance - (bead.stopAt ? 0 : IMPACT_FRONT));
    bead.at.copyFrom(bead.from).addInPlace(this.way.scaleToRef(ahead, this.tail));
    if (share < 1) {
      this.tail.copyFrom(this.way).scaleInPlace(-Math.min(ahead, TAIL.length)).addInPlace(bead.at);
      this.draw(bead.at, this.tail);
      return true;
    }
    // Broken: back from the way it came.
    this.flashes.push({ at: bead.at.clone(), age: 0, scale: bead.scale, seed: Math.random() * 6 });
    this.scatter(bead.at, this.way.scale(-1), Math.round(SHARDS.count * bead.scale), Math.sqrt(bead.scale));
    return false;
  }

  private draw(at: Vector3, tail: Vector3) {
    this.layer.facing(3, at.x, at.y, at.z, HALO, HALO, 0, 1, 0, 0);
    if (Vector3.DistanceSquared(at, tail) > 0.01) this.layer.along(2, tail, at, TAIL.width, 1, 0, 0);
    this.layer.facing(0, at.x, at.y, at.z, SIZE, SIZE, 0, 1, this.time * SPIN, 0);
  }

  // The circle the sling draws: it turns too fast for its own picture to tell.
  private wake(whirl: { age: number; hand: () => Vector3 | null; target: TransformNode }, dt: number): boolean {
    whirl.age += dt;
    const hand = whirl.target.isDisposed() || whirl.age > VOLLEY_ENDS ? null : whirl.hand();
    if (!hand) return false;
    if (whirl.age < RAISED) return true;
    const to = whirl.target.getAbsolutePosition();
    const bearing = Math.atan2(to.x - hand.x, to.z - hand.z);
    const shown = Math.min(1, (whirl.age - RAISED) / 0.08);
    const at = (back: number, out: Vector3) => toWorld(whirlWay(whirl.age - back * VOLLEY.every, out), bearing, 1).scaleInPlace(WAKE.reach).addInPlace(hand);
    at(WAKE.turn, this.tail);
    for (let i = 1; i <= WAKE.pieces; i++) {
      at(WAKE.turn * (1 - i / WAKE.pieces), this.way);
      const share = i / WAKE.pieces;
      this.layer.along(5, this.tail, this.way, WAKE.width * share, share * shown, 0, 0);
      this.tail.copyFrom(this.way);
    }
    return true;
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
    this.whirls = [];
    this.shards = [];
    this.flashes = [];
    this.layer.clear();
  }

  dispose() {
    this.clear();
    this.layer.dispose();
  }
}
