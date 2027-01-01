import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { AUTO_SHOT_RELEASE, MARKSMAN_SHOT_SPEED, autoShotFlight } from "@arena/shared";
import { BODY_CENTER } from "./codeVisuals";
import type { SpellLight } from "./spellLights";
import { RAISED, SLOW_WHIRL, VOLLEY, chargeAt, VOLLEY_ENDS, toWorld, whirlWay } from "./slingThrow";
import { SpriteLayer } from "./spriteLayer";

// What the Mirage's sling throws (the designer, 2026-12-30): a real bead of amber glass, like the vials at her belt. It
// bounces off its target, falls to the ground, hops once more and is gone. One draw call.

export const AMBER = new Color3(1, 0.55, 0.14);

// Shape 0: the bead (vLook.z: how far its swirl has turned; vLook.w: how dull it is); 2: the light behind the bead, its head at the far end; 3: a
// halo; 4: the flash of a shock; 5: a piece of the wake of the whirling sling. vLook: shape, alpha, heat, seed.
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
    tone = mix(tone, vec3(0.36, 0.37, 0.33) * (0.6 + 0.6 * tone.g), vLook.w);
    if (r > 0.86) tone = DARK;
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
const SIZE = 0.32;
const HALO = 1;
const TAIL = { length: 3, width: 0.3 };
const IMPACT_FRONT = 0.45;
const SPIN = 17;
// Off its target: how fast it goes back and up (m/s), what is left of its speed after the ground (up, along), and how long it
// takes to go once it lands again (s).
const BOUNCE = { back: 4.2, up: 3, gravity: 20, hop: 0.38, slows: 0.5, gone: 0.16 };
const FLASH = { time: 0.13, size: 1.25, radius: 4.5, intensity: 1.1 };
const LIGHT = { radius: 3.5, intensity: 0.7 };
const MAX = 320;
// The bead she prepares (see chargeAt): its flash (s, m), its ribbon (m: its width, how far apart its points are), how long the
// ribbon takes to follow the bead that leaves, and to fall when the cast is cut (s); how long a throw may be awaited (s).
const CHARGING = { flash: 0.42, star: 3.2, width: 0.34, step: 0.14, leaves: 0.22, falls: 0.4, awaited: 0.14, light: 0.6, flare: 1.5 };
// The wake of the sling as it whirls above her: how far from her hand (m), how much of a turn it covers, in how many pieces.
const WAKE = { reach: 0.95, turn: 0.85, pieces: 18, width: 0.3 };

interface Bead {
  by: string;
  volley: boolean;
  age: number;
  release: number;
  aside: readonly [number, number];
  // Of its shock (1: a basic attack), and of the bead itself.
  scale: number;
  size: number;
  hand: () => Vector3 | null;
  target: TransformNode;
  from: Vector3 | null;
  flight: number;
  at: Vector3;
  stopAt?: Vector3;
  // It was already in the air then: it ends there at once.
  cut?: boolean;
}

// Fallen off its target. landed: how many times it has touched the ground; gone: for how long it has been going (s).
interface Fallen {
  at: Vector3;
  size: number;
  speed: Vector3;
  landed: number;
  gone: number;
}

interface Charge {
  seq: number;
  root: TransformNode;
  cup: (out: Vector3) => Vector3 | null;
  age: number;
  // How far the server says the cast is, and its length (s).
  elapsed: number;
  duration: number;
  // Since it was last told (s).
  idle: number;
  // Until it leaves, then below 0 (s; null: not thrown yet); since it was cut (s, below 0: it was not).
  leaves: number | null;
  cut: number;
  // Since its flash (s, below 0: not yet).
  flashed: number;
  at: Vector3;
  // Where it has been (from her feet), and when.
  way: { at: Vector3; time: number }[];
}

export class BeadFx {
  private readonly layer: SpriteLayer;
  private beads: Bead[] = [];
  private whirls: { age: number; hand: () => Vector3 | null; target: TransformNode; ends: number }[] = [];
  private readonly charges = new Map<string, Charge>();
  private fallen: Fallen[] = [];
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
    this.throwing(hand, target, by, [{ release: AUTO_SHOT_RELEASE, aside: [0, 0] }], 1, false);
  }

  // The big bead turns above her, told each frame of the cast (elapsed, duration: s). True as it flashes: it is about to leave.
  charge(by: string, seq: number, root: TransformNode, cup: (out: Vector3) => Vector3 | null, elapsed: number, duration: number): boolean {
    let charge = this.charges.get(by);
    if (charge && charge.seq === seq && charge.leaves !== null) return false;
    if (!charge || charge.seq !== seq) {
      const at = cup(new Vector3());
      if (!at) return false;
      this.charges.set(by, (charge = { seq, root, cup, age: elapsed, elapsed, duration, idle: 0, leaves: null, cut: -1, flashed: -1, at, way: [] }));
    }
    charge.idle = 0;
    // (Told again after a stutter: it was not cut.)
    charge.cut = -1;
    charge.elapsed = elapsed;
    charge.duration = duration;
    const { since } = chargeAt(charge.age, duration);
    // (Pushed back well before it: it will flash again.)
    if (since < -0.1) charge.flashed = -1;
    if (since < 0 || charge.flashed >= 0) return false;
    charge.flashed = 0;
    return true;
  }
  // It is thrown, and leaves the sling in this long (s).
  looses(by: string, release: number) {
    const charge = this.charges.get(by);
    if (charge && charge.cut < 0) charge.leaves = release;
  }

  // One bead alone, its own size (an ability: the shot and its shock are bigger). whirls: her sling turns before it.
  single(hand: () => Vector3 | null, target: TransformNode, by: string, { release, scale, size, whirls = false }: { release: number; scale: number; size: number; whirls?: boolean }) {
    if (whirls) this.whirls.push({ age: 0, hand, target, ends: release });
    // (From one body to the next: it is the bead that has just struck the first, which falls no more.)
    const from = release === 0 ? hand() : null;
    const struck = from ? this.fallen.findIndex((one) => Vector3.DistanceSquared(one.at, from) < 2.5) : -1;
    if (struck >= 0) this.fallen.splice(struck, 1);
    this.throwing(hand, target, by, [{ release, aside: [0, 0] }], scale, true, size);
  }

  // whirling: her hand, for as long as the sling turns.
  volley(hand: () => Vector3 | null, target: TransformNode, by = "", whirling = hand) {
    this.whirls.push({ age: 0, hand: whirling, target, ends: VOLLEY_ENDS });
    this.throwing(hand, target, by, VOLLEY.aside.map((aside, i) => ({ release: VOLLEY.release + i * VOLLEY.every, aside })), VOLLEY.scale, true);
  }

  private throwing(hand: () => Vector3 | null, target: TransformNode, by: string, beads: { release: number; aside: readonly [number, number] }[], scale: number, volley: boolean, size = 1) {
    for (const bead of beads) this.beads.push({ ...bead, by, volley, age: 0, scale, size, hand, target, from: null, flight: 0, at: new Vector3() });
  }

  // Of the beads of this thrower (of a volley, or of the basic attack), the nearest to this target is stopped here on its way.
  stop(by: string, target: TransformNode, at: Vector3, volley: boolean) {
    const left = (bead: Bead) => (bead.from ? bead.release + bead.flight : bead.release + 10) - bead.age;
    const [bead] = this.beads.filter((b) => b.by === by && b.target === target && b.volley === volley && !b.stopAt).sort((a, b) => left(a) - left(b));
    if (!bead) return;
    bead.stopAt = at.clone();
    bead.cut = !!bead.from;
  }

  update(dt: number) {
    if (!this.beads.length && !this.charges.size && !this.whirls.length && !this.fallen.length && !this.flashes.length) return;
    this.time += dt;
    this.layer.begin();
    this.whirls = this.whirls.filter((whirl) => this.wake(whirl, dt));
    for (const [by, charge] of this.charges) if (!this.turns(charge, dt)) this.charges.delete(by);
    this.beads = this.beads.filter((bead) => this.fly(bead, dt));
    this.fallen = this.fallen.filter((bead) => this.fall(bead, dt));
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
      this.draw(bead.at, this.tail, bead.size);
      return true;
    }
    // Back from the way it came, a little aside.
    this.flashes.push({ at: bead.at.clone(), age: 0, scale: bead.scale, seed: Math.random() * 6 });
    const side = (Math.random() - 0.5) * 1.2;
    const speed = new Vector3(-this.way.x + this.way.z * side, 0, -this.way.z - this.way.x * side).normalize().scaleInPlace(BOUNCE.back * (0.8 + 0.4 * Math.random()));
    speed.y = BOUNCE.up * (0.8 + 0.4 * Math.random());
    this.fallen.push({ at: bead.at.clone(), size: bead.size, speed, landed: 0, gone: 0 });
    return false;
  }

  private draw(at: Vector3, tail: Vector3, size: number) {
    this.layer.facing(3, at.x, at.y, at.z, HALO * size, HALO * size, 0, 1, 0, 0);
    if (Vector3.DistanceSquared(at, tail) > 0.01) this.layer.along(2, tail, at, TAIL.width * size, 1, 0, 0);
    this.layer.facing(0, at.x, at.y, at.z, SIZE * size, SIZE * size, 0, 1, this.time * SPIN, 0);
  }

  // false: it is over.
  private turns(charge: Charge, dt: number): boolean {
    if (charge.root.isDisposed()) return false;
    charge.age += dt;
    // (Its own clock, set right little by little: the server's goes in steps. A blow that pushes the cast back pulls it back at once.)
    if (charge.idle === 0) charge.age = Math.abs(charge.elapsed - charge.age) > 0.2 ? charge.elapsed : charge.age + (charge.elapsed - charge.age) * (1 - Math.exp(-10 * dt));
    if (charge.flashed >= 0) charge.flashed += dt;
    // (One slow picture is not a cut.)
    charge.idle += Math.min(dt, 0.05);
    if (charge.leaves !== null) charge.leaves -= dt;
    else if (charge.cut >= 0) charge.cut += dt;
    else if (charge.idle > CHARGING.awaited) charge.cut = 0;
    const gone = charge.leaves !== null && charge.leaves <= 0 ? -charge.leaves / CHARGING.leaves : 0;
    const fallen = Math.max(0, charge.cut) / CHARGING.falls;
    if (gone >= 1 || fallen >= 1) return false;
    const { share, size, ribbon } = chargeAt(charge.age, charge.duration);
    const feet = charge.root.getAbsolutePosition();
    const held = !gone && charge.cut < 0;
    if (!gone && !charge.cup(charge.at)) return false;
    const { at, way } = charge;
    if (held) {
      const last = way[way.length - 1];
      const from = at.subtract(feet);
      if (!last || Vector3.DistanceSquared(last.at, from) > CHARGING.step ** 2) way.push({ at: from, time: this.time });
    }
    const end = held ? this.time : (way[way.length - 1]?.time ?? 0);
    const kept = ribbon * (1 - gone);
    while (way.length && end - way[0].time > (held ? ribbon : SLOW_WHIRL.every)) way.shift();
    const hot = charge.flashed >= 0 && charge.cut < 0;
    const drop = 4.5 * Math.max(0, charge.cut) ** 2;
    const point = (i: number, out: Vector3) => (i < way.length ? out.copyFrom(way[i].at).addInPlace(feet).addInPlaceFromFloats(0, -drop, 0) : out.copyFrom(at));
    for (let i = 1; i < way.length + (held ? 1 : 0); i++) {
      const old = (end - (way[i]?.time ?? end)) / ribbon;
      if (kept < ribbon && end - way[i].time > kept) continue;
      const fresh = Math.max(0, 1 - old);
      this.layer.along(5, point(i - 1, this.tail), point(i, this.way), CHARGING.width * fresh * (hot ? 1.3 : 1) * (1 - gone), (0.35 + 0.65 * share) * Math.sqrt(fresh) * (1 - fallen) * (1 - gone), 0, 0);
    }
    if (gone) return true;
    const left = charge.cut < 0 ? 1 : Math.max(0, 1 - 2 * fallen);
    const dull = charge.cut < 0 ? Math.max(0, 1 - 1.6 * share) : 1;
    if (hot && charge.flashed < CHARGING.flash) {
      const t = charge.flashed / CHARGING.flash;
      const star = CHARGING.star * (0.6 + 0.5 * t);
      this.layer.facing(3, at.x, at.y, at.z, star * 1.5, star * 1.5, 0, 1 - t, 0, 0);
      this.layer.facing(4, at.x, at.y, at.z, star, star, 0, 1 - t * t, 0, charge.seq);
    }
    const halo = HALO * size * (hot ? 1.35 + 0.15 * Math.sin(this.time * 26) : 1);
    this.layer.facing(3, at.x, at.y, at.z, halo, halo, 0, (1 - dull) * left, 0, 0);
    this.layer.facing(0, at.x, at.y, at.z, SIZE * size * left, SIZE * size * left, 0, 1, this.time * SPIN * 0.4, dull);
    return true;
  }

  // The circle the sling draws: it turns too fast for its own picture to tell.
  private wake(whirl: { age: number; hand: () => Vector3 | null; target: TransformNode; ends: number }, dt: number): boolean {
    whirl.age += dt;
    const hand = whirl.target.isDisposed() || whirl.age > whirl.ends ? null : whirl.hand();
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

  // It falls, hops once, and goes as it lands again.
  private fall(bead: Fallen, dt: number): boolean {
    const { at, speed } = bead;
    speed.y -= BOUNCE.gravity * dt;
    at.addInPlaceFromFloats(speed.x * dt, speed.y * dt, speed.z * dt);
    const floor = this.heightAt(at.x, at.z) + (SIZE * bead.size) / 2;
    if (at.y < floor) {
      at.y = floor;
      speed.y = bead.landed ? 0 : Math.abs(speed.y) * BOUNCE.hop;
      speed.x *= BOUNCE.slows;
      speed.z *= BOUNCE.slows;
      bead.landed++;
    }
    if (bead.landed > 1) bead.gone += dt;
    const left = 1 - bead.gone / BOUNCE.gone;
    if (left <= 0) return false;
    this.layer.facing(0, at.x, at.y, at.z, SIZE * bead.size * left, SIZE * bead.size * left, 0, 1, this.time * SPIN * 0.6, 0);
    return true;
  }

  lights(out: SpellLight[]) {
    for (const { at, age, duration, cut, leaves, flashed } of this.charges.values()) {
      if (cut >= 0 || (leaves !== null && leaves <= 0)) continue;
      const { share } = chargeAt(age, duration);
      const flare = flashed >= 0 ? CHARGING.flare * Math.max(0, 1 - flashed / CHARGING.flash) : 0;
      out.push({ x: at.x, y: at.y, z: at.z, radius: LIGHT.radius + flare, intensity: CHARGING.light * share + flare * 0.6, color: AMBER });
    }
    for (const { from, at } of this.beads) if (from) out.push({ x: at.x, y: at.y, z: at.z, radius: LIGHT.radius, intensity: LIGHT.intensity, color: AMBER });
    for (const { at, age, scale } of this.flashes) out.push({ x: at.x, y: at.y, z: at.z, radius: FLASH.radius * scale, intensity: FLASH.intensity * (1 - age / FLASH.time), color: AMBER });
  }

  clear() {
    this.beads = [];
    this.charges.clear();
    this.whirls = [];
    this.fallen = [];
    this.flashes = [];
    this.layer.clear();
  }

  dispose() {
    this.clear();
    this.layer.dispose();
  }
}
