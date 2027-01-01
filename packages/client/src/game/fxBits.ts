import type { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Effect } from "@babylonjs/core/Materials/effect";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { BILLOWS, BILLOW_GLSL } from "./billows";
import type { CharacterInstance } from "./characterAssets";
import type { Cue } from "./codeSounds";
import { BODY_CENTER } from "./codeVisuals";
import type { FxMark, FxMarks } from "./fxMarks";
import { GroundCracks } from "./groundCracks";
import type { SpellLight } from "./spellLights";
import { SpriteLayer, WarmUp } from "./spriteLayer";

// The small bricks the second set of abilities shares (2027-01-01: siegeFx.ts, baleFx.ts, duneFx.ts, trapFx.ts): bits
// thrown in the air, flat puffs of smoke or sand, rings and cracks on the ground, and what comes a moment later.

export type HeightAt = (x: number, z: number) => number;
export type Cues = ((cue: Cue, at: Vector3) => { stop(): void } | null) | null;

// What these effects need of a character (PlayerVisual).
export interface CraftActor {
  sessionId: string;
  root: TransformNode;
  isAlive: boolean;
  camp: number;
  // The ground under it, whatever lifts it.
  groundY: number;
  // Out of our sight: nothing may give it away.
  unseen: boolean;
  character: CharacterInstance | null;
  state: {
    classId: string;
    team: number;
    castAbility: string;
    castElapsed: number;
    castDuration: number;
    // Number of the cast (one more at each cast started).
    castSeq?: number;
    forced?: string;
    effects: Iterable<{ kind: string; source?: string; remaining: number; duration: number }>;
  };
  handPosition(out: Vector3, which?: "free" | "staff"): Vector3;
  muzzle(side: "l" | "r", target?: TransformNode): Vector3 | null;
  // A ballista: where its bolt leaves from (null for the others), and its recoil.
  ballistaNose(): Vector3 | null;
  recoil(): void;
}

export const chestOf = (actor: CraftActor) => actor.root.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
// On the side of a body turned to a point, in front of its clothes.
export function frontOf(actor: CraftActor, from: Vector3, out = 0.45): Vector3 {
  const chest = chestOf(actor);
  const way = from.subtract(chest);
  way.y = 0;
  return chest.addInPlace(way.scaleInPlace(out / Math.max(out, way.length())));
}
export const effectOf = (actor: CraftActor, kind: string) => {
  for (const effect of actor.state.effects) if (effect.kind === kind) return effect;
  return undefined;
};

// What comes a moment later.
export class Later {
  private list: { left: number; run: () => void }[] = [];

  in(seconds: number, run: () => void) {
    this.list.push({ left: seconds, run });
  }

  update(dt: number) {
    if (!this.list.length) return;
    for (const one of this.list) one.left -= dt;
    const due = this.list.filter((one) => one.left <= 0);
    if (!due.length) return;
    this.list = this.list.filter((one) => one.left > 0);
    for (const one of due) one.run();
  }

  clear() {
    this.list = [];
  }
}

interface Bit {
  shape: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  heat: number;
  spin: number;
  gravity: number;
}

// Sparks, splinters, wisps: each flies on its own and dies out. Drawn into the layer of its owner.
export class Bits {
  private list: Bit[] = [];

  constructor(private max: number) {}

  add(shape: number, at: Vector3, way: Vector3, life: number, size: number, options: { heat?: number; spin?: number; gravity?: number } = {}) {
    if (this.list.length >= this.max) return;
    this.list.push({ shape, x: at.x, y: at.y, z: at.z, vx: way.x, vy: way.y, vz: way.z, age: 0, life, size, heat: options.heat ?? 0, spin: options.spin ?? 0, gravity: options.gravity ?? 12 });
  }

  // `count` of them out of a point, all around and up.
  burst(shape: number, at: Vector3, count: number, speed: number, life: number, size: number, options?: { heat?: number; spin?: number; gravity?: number }) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const pace = speed * (0.45 + 0.55 * Math.random());
      const up = 0.25 + 0.75 * Math.random();
      way.set(Math.sin(angle) * pace * (1.1 - up), pace * up, Math.cos(angle) * pace * (1.1 - up));
      this.add(shape, at, way, life * (0.6 + 0.4 * Math.random()), size * (0.6 + 0.6 * Math.random()), options);
    }
  }

  draw(dt: number, layer: SpriteLayer) {
    let kept = 0;
    for (const bit of this.list) {
      bit.age += dt;
      if (bit.age >= bit.life) continue;
      bit.vy -= bit.gravity * dt;
      bit.x += bit.vx * dt;
      bit.y += bit.vy * dt;
      bit.z += bit.vz * dt;
      const t = bit.age / bit.life;
      const size = bit.size * (1 - 0.6 * t);
      layer.facing(bit.shape, bit.x, bit.y, bit.z, size, size, bit.spin * bit.age, 1 - t * t, bit.heat, bit.life * 40);
      this.list[kept++] = bit;
    }
    this.list.length = kept;
  }

  clear() {
    this.list = [];
  }
}
const way = new Vector3();

// A puff in four flat tones of the color of its layer. look: picture and how much of it has worn away, alpha, -, shade.
Effect.ShadersStore.tonedPuffFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
${BILLOW_GLSL}
void main() {
  vec4 puff = billow(floor(vLook.x), vUV);
  float gone = fract(vLook.x);
  float a = puff.a * smoothstep(gone, gone + 0.4, puff.b + 0.41);
  float light = puff.r + 0.3 * (vLook.w - 0.5);
  vec3 tone = color * 0.5;
  tone = mix(tone, color * 0.78, smoothstep(0.18, 0.38, light));
  tone = mix(tone, color, smoothstep(0.42, 0.62, light));
  tone = mix(tone, mix(color, vec3(1.0), 0.35), smoothstep(0.64, 0.84, light));
  gl_FragColor = vec4(tone, a * vLook.y);
}`;

interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  from: number;
  to: number;
  alpha: number;
  shade: number;
  tile: number;
  tilt: number;
  drag: number;
}

// Smoke or sand, in one color.
export class Puffs {
  private readonly layer: SpriteLayer;
  private list: Puff[] = [];
  // (Its first frames: see SpriteLayer.warm.)
  private readonly warming: WarmUp;

  constructor(scene: Scene, name: string, color: Color3, billows: RawTexture, private max: number) {
    this.warming = new WarmUp(scene);
    this.layer = new SpriteLayer(scene, name, "tonedPuff", color, max, { name: "billows", texture: billows, round: true });
  }

  // drag: how fast it slows down (1/s).
  add(at: Vector3, speed: Vector3, life: number, from: number, to: number, alpha: number, drag = 2) {
    if (this.list.length >= this.max) return;
    this.list.push({ x: at.x, y: at.y, z: at.z, vx: speed.x, vy: speed.y, vz: speed.z, age: 0, life, from, to, alpha, shade: Math.random(), tile: Math.floor(Math.random() * BILLOWS), tilt: Math.random() * 6, drag });
  }

  // A cloud that rolls out along the ground.
  roll(at: Vector3, count: number, radius: number, life: number, size: number, alpha = 0.7) {
    for (let i = 0; i < count; i++) {
      const angle = ((i + Math.random() * 0.7) / count) * Math.PI * 2;
      way.set(Math.sin(angle) * radius * 3, 0.5 + Math.random() * 0.6, Math.cos(angle) * radius * 3);
      this.add(at, way, life * (0.7 + 0.3 * Math.random()), size * 0.5, size * (1 + 0.5 * Math.random()), alpha, 3);
    }
  }

  update(dt: number) {
    if (!this.list.length && this.warming.on) return this.layer.warm();
    if (!this.list.length) return this.layer.clear();
    this.layer.begin();
    let kept = 0;
    for (const puff of this.list) {
      puff.age += dt;
      if (puff.age >= puff.life) continue;
      const slow = Math.exp(-puff.drag * dt);
      puff.vx *= slow;
      puff.vy *= slow;
      puff.vz *= slow;
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.z += puff.vz * dt;
      const t = puff.age / puff.life;
      const size = puff.from + (puff.to - puff.from) * (1 - (1 - t) * (1 - t));
      this.layer.facing(puff.tile + Math.min(0.95, t * t * 0.95), puff.x, puff.y, puff.z, size, size, puff.tilt + puff.age * 0.5, puff.alpha * Math.min(1, puff.age * 12) * (1 - t * t), 0, puff.shade);
      this.list[kept++] = puff;
    }
    this.list.length = kept;
    this.layer.flush(0);
  }

  clear() {
    this.list = [];
    this.layer.clear();
  }

  dispose() {
    this.clear();
    this.layer.dispose();
  }
}

// What strikes the ground: a ring of light as wide as what it reaches, cracks that stay a moment.
export class GroundHits {
  private rings: { mark: FxMark; at: Vector3; radius: number; age: number; time: number; color: Color3 }[] = [];
  private cracks: { it: GroundCracks; left: number }[] = [];

  constructor(private scene: Scene, private marks: FxMarks, private heightAt: HeightAt) {}

  ring(at: Vector3, radius: number, time: number, color: Color3) {
    const mark = this.marks.take("fxRing", color);
    mark.mesh.position.set(at.x, this.heightAt(at.x, at.z) + 0.06, at.z);
    // (The ring of the shader ends at 0.95 of its square.)
    mark.mesh.scaling.setAll((radius * 2) / 0.95);
    this.rings.push({ mark, at: at.clone(), radius, age: 0, time, color });
  }

  crack(at: Vector3, radius: number, arms: number, stay: number, lit?: readonly [number, number, number]) {
    this.cracks.push({ it: new GroundCracks(this.scene, at.x, at.z, radius, arms, this.heightAt, lit), left: stay });
  }

  update(dt: number) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i];
      ring.age += dt;
      ring.mark.material.setFloat("life", Math.min(1, ring.age / ring.time));
      ring.mark.material.setFloat("alpha", 1.6);
      if (ring.age < ring.time) continue;
      this.marks.give(ring.mark);
      this.rings.splice(i, 1);
    }
    for (let i = this.cracks.length - 1; i >= 0; i--) {
      const crack = this.cracks[i];
      crack.left -= dt;
      if (crack.left <= 0) crack.it.leave();
      if (crack.it.update(dt)) continue;
      crack.it.dispose();
      this.cracks.splice(i, 1);
    }
  }

  lights(out: SpellLight[]) {
    for (const { at, radius, age, time, color } of this.rings) out.push({ x: at.x, y: at.y + 1, z: at.z, radius: radius + 1.5, intensity: 0.9 * (1 - age / time), color });
  }

  clear() {
    for (const { mark } of this.rings) this.marks.give(mark);
    for (const { it } of this.cracks) it.dispose();
    this.rings = [];
    this.cracks = [];
  }
}
