import type { Cue } from "./codeSounds";
import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { CombatEvent } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import type { CharacterInstance } from "./characterAssets";
import { BODY_CENTER } from "./codeVisuals";
import { GroundCracks } from "./groundCracks";
import { BONE } from "./spellFx";
import type { SpellLight } from "./spellLights";
import { SpriteLayer } from "./spriteLayer";

// The magic of Tolla, the Necromancer (2026-12-30), in the style of the spells (direction-artistique-sorts.md): bone white,
// dark plum outlines, and the bell on her head that tolls at each of her spells.
//
// - Blight: grave moths leave her wand, circle the target as long as it rots, and flare at each bite; the ground withers
//   where it walks;
// - Dread: a skull swells above her as her bell tolls, then rushes at the target, jaws open, and chases it as it flees;
// - Golem: the ground splits, bones fly, and it climbs out; dead, it falls to pieces;
// - Net: her bell tolls (the bearers: see worksFx.ts).
//
// One mesh (thin instances of a square, the shape chosen per instance): one draw call, plus the cracks of a golem.

// (Of her basic bolts too.)
const BONE_PALETTE = "necromancien";
// The abilities it draws whole (SpellEffects.play leaves them out).
export const GRAVE_SPELLS = new Set(["net", "golem", "golemSent", "blight", "dread"]);

// What it needs of a character (PlayerVisual).
export interface GraveActor {
  sessionId: string;
  root: TransformNode;
  isAlive: boolean;
  character: CharacterInstance | null;
  handPosition(out: Vector3, which?: "free" | "staff"): Vector3;
  // castSeq: number of the cast (one more at each cast started).
  state: { classId: string; castAbility: string; castSeq: number; effects: Iterable<{ kind: string }> };
}

const MOTH = 0;
const BLOT = 1;
const SKULL = 2;
const SHARD = 3;
const TOLL = 4;
const ASH = 5;

// look: shape, alpha, heat (0 to 1: how much it flares; the skull: how wide its jaws are), seed.
Effect.ShadersStore.graveSpriteFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
uniform float time;
const vec3 PLUM = vec3(0.17, 0.07, 0.22);
const vec3 GLOW = vec3(0.66, 0.34, 1.0);
float box(vec2 p, vec2 half_, float round_) {
  vec2 d = abs(p) - half_ + round_;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - round_;
}
void main() {
  vec2 p = vUV;
  float shape = vLook.x;
  float heat = vLook.z;
  float seed = vLook.w;
  vec3 pale = mix(color, vec3(1.0), 0.7);
  vec3 shade = color * vec3(0.72, 0.62, 0.72);
  vec3 tone = color;
  float alpha = 0.0;
  if (shape < 0.5) {
    // A moth: two pairs of wings that beat, a dark body, an eye on each wing.
    float beat = 0.35 + 0.65 * abs(cos(time * 15.0 + seed * 7.0));
    vec2 w = vec2(abs(p.x) / beat, p.y);
    float upper = length((w - vec2(0.42, 0.2)) * mat2(0.86, 0.5, -0.5, 0.86) * vec2(1.0, 1.55)) - 0.42;
    float lower = length((w - vec2(0.3, -0.34)) * vec2(1.1, 1.0)) - 0.27;
    float d = min(upper, lower);
    float body = length(p * vec2(6.0, 1.7)) - 0.75;
    if (d < 0.0) {
      tone = d > -0.09 ? PLUM : (lower < upper ? shade : color);
      if (length(w - vec2(0.47, 0.22)) < 0.1) tone = GLOW;
      tone = mix(tone, pale, heat * 0.7);
      alpha = 1.0;
    }
    if (body < 0.0) { tone = PLUM; alpha = 1.0; }
    if (alpha < 0.5) {
      float halo = max(0.0, 1.0 - length(p));
      tone = mix(GLOW, color, 0.5);
      alpha = halo * halo * (0.25 + 0.6 * heat);
    }
  } else if (shape < 1.5) {
    // Withered ground: an uneven dark blot, dry veins running out of it.
    float angle = atan(p.y, p.x);
    float r = length(p);
    float edge = 0.62 + 0.12 * sin(angle * 3.0 + seed) + 0.1 * sin(angle * 7.0 + seed * 2.3);
    float veins = 1.0 - smoothstep(0.02, 0.09, abs(sin(angle * 4.5 + seed + 0.8 * sin(r * 7.0 + seed))) * r);
    alpha = r < edge ? 0.62 : 0.0;
    tone = r > edge - 0.1 ? PLUM * 1.5 : PLUM;
    if (veins > 0.3 && r < edge + 0.3) { tone = r < edge ? shade * 0.8 : PLUM; alpha = max(alpha, 0.8 * (1.0 - smoothstep(edge, edge + 0.3, r))); }
  } else if (shape < 2.5) {
    // A skull: a round brow, cheeks, a jaw that drops, lit eyes.
    float open = heat;
    float brow = length((p - vec2(0.0, 0.28)) * vec2(1.0, 1.08)) - 0.5;
    float cheeks = box(p - vec2(0.0, -0.1), vec2(0.36, 0.2), 0.12);
    float head = min(brow, cheeks);
    float jaw = box(p - vec2(0.0, -0.36 - 0.3 * open), vec2(0.29 - 0.03 * open, 0.13), 0.1);
    float mouth = box(p - vec2(0.0, -0.27 - 0.14 * open), vec2(0.24, 0.05 + 0.17 * open), 0.05);
    float d = min(head, jaw);
    vec2 e = vec2(abs(p.x) - 0.2, p.y - 0.14);
    float eye = length(vec2(e.x, e.y + 0.35 * e.x)) - 0.145;
    float nose = max(abs(p.x) * 1.8 + (p.y + 0.09), -(p.y + 0.18)) - 0.07;
    if (d < 0.0 || mouth < 0.0) {
      tone = p.x > 0.24 || p.y < -0.42 - 0.3 * open ? shade : color;
      if (d > -0.045) tone = PLUM;
      if (mouth < 0.0 && head > -0.03 && jaw > -0.03) tone = PLUM * 0.6;
      // Teeth, on both sides of the mouth.
      float tooth = step(0.22, abs(fract(p.x * 6.5) - 0.5) * 2.0);
      if (abs(p.x) < 0.24 && ((p.y < -0.17 && p.y > -0.28) || (p.y < -0.24 - 0.3 * open && p.y > -0.32 - 0.3 * open))) tone = tooth > 0.5 ? pale : PLUM;
      if (nose < 0.0) tone = PLUM;
      if (eye < 0.0) tone = length(e - vec2(-0.015, 0.0)) < 0.062 ? mix(GLOW, vec3(1.0), 0.55) : PLUM * 0.7;
      alpha = 1.0;
    } else {
      float halo = max(0.0, 1.0 - max(0.0, d) / 0.36) * (1.0 - smoothstep(0.8, 1.0, length(p)));
      tone = GLOW;
      alpha = halo * halo * 0.55;
    }
  } else if (shape < 3.5) {
    // A bone: a shaft, two knobs at each end.
    vec2 q = abs(p);
    float d = min(box(p, vec2(0.62, 0.15), 0.05), min(length(q - vec2(0.68, 0.17)), 9.0) - 0.22);
    if (d < 0.0) { tone = d > -0.07 ? PLUM : (p.y < -0.05 ? shade : pale); alpha = 1.0; }
  } else if (shape < 4.5) {
    // The toll of her bell: two thin rings, one after the other.
    float r = length(p);
    float one = 1.0 - smoothstep(0.02, 0.05, abs(r - 0.9));
    float two = 0.55 * (1.0 - smoothstep(0.015, 0.035, abs(r - 0.74)));
    float inside = r < 0.9 ? 0.12 * r : 0.0;
    alpha = max(max(one, two), inside);
    tone = one > 0.4 ? pale : mix(GLOW, color, 0.45);
  } else {
    // Ash: a puff in two tones.
    float r = length(p) + 0.08 * sin(atan(p.y, p.x) * 5.0 + seed);
    alpha = r < 0.8 ? 1.0 : 0.0;
    tone = length(p - vec2(-0.2, 0.22)) < 0.5 ? color : shade * 0.75;
  }
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(tone, alpha * vLook.y);
}`;

const SPRITES_MAX = 220;
const GRAVITY = 14;
// Her bell, above her feet (m).
const BELL = 1.85;
const TOLL_TIME = 0.55;
const MOTHS = 5;
const MOTH_SIZE = 0.85;
const MOTH_FLIGHT = 0.42;
// Once the effect is gone they fly off; before it is known (the state follows the message), they are on their way.
const MOTH_LEAVES = 0.6;
const FLARE = 0.35;
const BLOT_EVERY = 0.7;
const BLOT_LIFE = 2.4;
const DREAD = "dread";
const DREAD_CAST = 1.5;
const TOLL_EVERY = 0.5;
const RUSH = 0.24;
const GOLEM_RISE = 0.55;
const GOLEM_HEIGHT = 2.9;

interface Toll {
  at: Vector3;
  age: number;
  size: number;
  flat: boolean;
}

interface Bit {
  shape: number;
  at: Vector3;
  speed: Vector3;
  age: number;
  life: number;
  size: number;
  grown: number;
  spin: number;
  fall: number;
  seed: number;
}

// The moths of one target.
interface Swarm {
  target: GraveActor;
  from: Vector3;
  age: number;
  // Time since the target no longer rots (below 0: it does).
  gone: number;
  bitten: number;
  blotIn: number;
  lastAt: Vector3;
}

// The skull above her as she casts Dread.
interface Omen {
  caster: GraveActor;
  age: number;
  nextToll: number;
  gone: number;
}

// The skull loosed: on its way, then behind the one who flees.
interface Hunt {
  target: GraveActor;
  from: Vector3;
  at: Vector3;
  age: number;
  gone: number;
}

interface Grave {
  golem: GraveActor;
  at: Vector3;
  age: number;
  // Seconds since its body is there to be seen (its model may come a little later).
  risen: number;
  cracks: GroundCracks | null;
  lies: number;
  dead: boolean;
}

export class GraveFx {
  private readonly sprites: SpriteLayer;
  private tolls: Toll[] = [];
  private bits: Bit[] = [];
  private blots: { x: number; z: number; age: number; seed: number; size: number }[] = [];
  private readonly swarms = new Map<string, Swarm>();
  private readonly omens = new Map<string, Omen>();
  private hunts: Hunt[] = [];
  // Last cast of Dread loosed by each caster: the spell is known a moment before the end of its cast.
  private readonly loosed = new Map<string, number>();
  private readonly graves = new Map<string, Grave>();
  private time = 0;

  // Where its sounds go (the game's audio), a cue and its place.
  sounds: ((cue: Cue, at: Vector3) => void) | null = null;

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private heightAt: (x: number, z: number) => number,
  ) {
    this.sprites = new SpriteLayer(scene, "grave", "graveSprite", BONE, SPRITES_MAX);
  }

  onAbility(abilityId: string, caster: GraveActor | undefined, target: GraveActor | undefined) {
    if (!caster || !GRAVE_SPELLS.has(abilityId)) return;
    if (abilityId !== DREAD) this.toll(caster);
    const wand = caster.handPosition(new Vector3(), "staff");
    if (abilityId === "blight" && target) {
      this.bolts.tonguesAt(BONE_PALETTE, wand, this.towards(wand, target));
      const swarm = this.swarms.get(target.sessionId);
      // (Cast again on a target that rots: new moths come, the others make room.)
      this.swarms.set(target.sessionId, { target, from: wand, age: 0, gone: -1, bitten: FLARE, blotIn: swarm?.blotIn ?? MOTH_FLIGHT, lastAt: feet(target) });
    }
    if (abilityId === DREAD && target) {
      this.omens.delete(caster.sessionId);
      this.loosed.set(caster.sessionId, caster.state.castSeq);
      this.toll(caster, 1.5);
      this.hunts = this.hunts.filter((hunt) => hunt.target !== target);
      const from = this.omenAt(caster);
      this.sounds?.({ sound: "effroiCrane", volume: 1.1 }, from);
      this.hunts.push({ target, from, at: from.clone(), age: 0, gone: -1 });
    }
    if (abilityId === "golemSent" && target) this.bolts.streak(BONE_PALETTE, wand, middle(target), 0.2, { width: 0.18, fade: 0.2 });
  }

  // A bite of the rot: the moths flare, ash comes off the body.
  onCombat(event: CombatEvent, target: GraveActor | undefined) {
    if (event.kind !== "damage" || !event.dot || event.abilityId !== "blight" || !target) return;
    const swarm = this.swarms.get(target.sessionId);
    if (swarm) swarm.bitten = 0;
    const at = middle(target);
    for (let i = 0; i < 4; i++) this.ash(at, 0.5, 0.16);
  }

  // --- Each frame ---

  update(dt: number, actors: Iterable<GraveActor>) {
    this.time += dt;
    const { sprites } = this;
    sprites.begin();
    for (const grave of this.graves.values()) grave.dead = true;
    for (const actor of actors) {
      if (actor.state.classId === "golem") this.follow(actor);
      else if (actor.isAlive && actor.state.castAbility === DREAD && this.loosed.get(actor.sessionId) !== actor.state.castSeq) {
        if (!this.omens.has(actor.sessionId)) this.omens.set(actor.sessionId, { caster: actor, age: 0, nextToll: 0, gone: -1 });
      }
    }
    for (const blot of this.blots) {
      blot.age += dt;
      const t = blot.age / BLOT_LIFE;
      sprites.flat(BLOT, blot.x, this.heightAt(blot.x, blot.z) + 0.04, blot.z, blot.size * Math.min(1, 0.4 + blot.age * 3), blot.seed, Math.min(1, blot.age * 5) * Math.min(1, (1 - t) * 2.5), 0, blot.seed);
    }
    this.blots = this.blots.filter((blot) => blot.age < BLOT_LIFE);
    for (const [id, grave] of this.graves) this.updateGrave(id, grave, dt);
    for (const [id, swarm] of this.swarms) this.updateSwarm(id, swarm, dt);
    for (const [id, omen] of this.omens) this.updateOmen(id, omen, dt);
    for (const hunt of this.hunts) this.updateHunt(hunt, dt);
    this.hunts = this.hunts.filter((hunt) => hunt.gone < 0.25 && !hunt.target.root.isDisposed());
    for (const toll of this.tolls) {
      toll.age += dt;
      const t = Math.min(1, toll.age / TOLL_TIME);
      const size = toll.size * (0.25 + 0.75 * (1 - (1 - t) ** 3));
      if (toll.flat) sprites.flat(TOLL, toll.at.x, toll.at.y, toll.at.z, size * 2, 0, 1 - t * t, 0, 0);
      else sprites.facing(TOLL, toll.at.x, toll.at.y, toll.at.z, size, size, 0, 0.85 * (1 - t * t), 0, 0);
    }
    this.tolls = this.tolls.filter((toll) => toll.age < TOLL_TIME);
    this.updateBits(dt);
    sprites.flush(this.time);
  }

  private updateSwarm(id: string, swarm: Swarm, dt: number) {
    const { target } = swarm;
    swarm.age += dt;
    swarm.bitten += dt;
    if (target.root.isDisposed()) return void this.swarms.delete(id);
    const rots = target.isAlive && has(target, "blighted");
    if (swarm.gone < 0 && !rots && swarm.age > MOTH_FLIGHT + 0.5) swarm.gone = 0;
    if (swarm.gone >= 0) {
      swarm.gone += dt;
      if (swarm.gone > MOTH_LEAVES) return void this.swarms.delete(id);
    }
    const at = target.root.getAbsolutePosition();
    const flare = Math.max(0, 1 - swarm.bitten / FLARE);
    for (let i = 0; i < MOTHS; i++) {
      // Each at its own height and pace, two of them the other way round.
      const way = i % 2 ? -1 : 1;
      const angle = this.time * way * (2.1 + 0.35 * i) + i * 2.4;
      const far = 0.95 + 0.14 * Math.sin(this.time * 3 + i * 1.7) - 0.3 * flare;
      let x = at.x + Math.sin(angle) * far;
      let y = at.y + 0.75 + 0.33 * i + 0.16 * Math.sin(this.time * 4.3 + i * 2);
      let z = at.z + Math.cos(angle) * far;
      // On its way: they leave one after the other, and flutter.
      const t = Math.min(1, Math.max(0, (swarm.age - i * 0.045) / MOTH_FLIGHT));
      if (t <= 0) continue;
      if (t < 1) {
        const ease = t * (2 - t);
        const flutter = Math.sin(t * 11 + i * 2) * 0.35 * (1 - t);
        x = swarm.from.x + (x - swarm.from.x) * ease + flutter;
        y = swarm.from.y + (y - swarm.from.y) * ease + Math.sin(Math.PI * t) * (0.5 + 0.12 * i);
        z = swarm.from.z + (z - swarm.from.z) * ease + flutter;
      }
      const leaves = Math.max(0, swarm.gone) / MOTH_LEAVES;
      y += leaves * leaves * 2.2;
      const size = MOTH_SIZE * (1 + 0.35 * flare) * (0.85 + 0.1 * (i % 3));
      this.sprites.facing(MOTH, x, y, z, size, size, 0.5 * Math.sin(angle * 1.3 + i), 1 - leaves, flare, i + 1);
    }
    swarm.blotIn -= dt;
    if (swarm.blotIn > 0 || swarm.gone >= 0) return;
    swarm.blotIn = BLOT_EVERY;
    this.blots.push({ x: at.x, z: at.z, age: 0, seed: Math.random() * 6.28, size: 1.5 + Math.random() * 0.5 });
  }

  private updateOmen(id: string, omen: Omen, dt: number) {
    const { caster } = omen;
    omen.age += dt;
    if (caster.root.isDisposed()) return void this.omens.delete(id);
    // Cut short: it falls to ash. (Loosed: onAbility took it away.)
    if (omen.gone < 0 && (!caster.isAlive || caster.state.castAbility !== DREAD)) omen.gone = 0;
    if (omen.gone >= 0) {
      omen.gone += dt;
      if (omen.gone < 0.12) this.omenSkull(omen);
      else {
        const at = this.omenAt(caster);
        for (let i = 0; i < 8; i++) this.ash(at, 0.9, 0.22);
        this.omens.delete(id);
      }
      return;
    }
    // (The last one, louder, is that of the spell itself.)
    if (omen.age >= omen.nextToll && omen.nextToll < DREAD_CAST) {
      omen.nextToll += TOLL_EVERY;
      this.toll(caster);
    }
    this.omenSkull(omen);
  }

  private omenSkull({ caster, age }: Omen) {
    const t = Math.min(1, age / DREAD_CAST);
    const at = this.omenAt(caster);
    // It grows at each toll, and trembles as it is about to leave.
    const size = 0.9 + 1.4 * t + 0.14 * Math.exp(-6 * (age % TOLL_EVERY)) * Math.min(1, age * 4);
    const shiver = t > 0.7 ? 0.05 * Math.sin(this.time * 47) : 0;
    this.sprites.facing(SKULL, at.x, at.y, at.z, size, size, shiver, 0.35 + 0.6 * t, 0.25 * t * t, 0);
  }

  private omenAt(caster: GraveActor): Vector3 {
    return caster.root.getAbsolutePosition().add(new Vector3(0, BELL + 1.35 + 0.06 * Math.sin(this.time * 3), 0));
  }

  private updateHunt(hunt: Hunt, dt: number) {
    const { target, at } = hunt;
    if (target.root.isDisposed()) return;
    const before = hunt.age;
    hunt.age += dt;
    const body = middle(target);
    if (hunt.age < RUSH) {
      const t = (hunt.age / RUSH) ** 1.6;
      Vector3.LerpToRef(hunt.from, body, t, at);
      this.sprites.facing(SKULL, at.x, at.y, at.z, 2.3 + 0.9 * t, 2.3 + 0.9 * t, 0, 1, Math.min(1, 0.3 + t), 0);
      return;
    }
    if (before < RUSH) {
      this.bolts.burst(BONE_PALETTE, body, body.subtract(hunt.from).normalize(), 1.1, false);
      for (let i = 0; i < 6; i++) this.ash(body, 1.6, 0.2);
      at.copyFrom(body);
    }
    const flees = target.isAlive && has(target, "feared");
    if (hunt.gone < 0 && !flees && hunt.age > RUSH + 0.4) hunt.gone = 0;
    if (hunt.gone >= 0) hunt.gone += dt;
    // At its heels: it lags behind a target that runs, above it when it cannot.
    const heels = body.addInPlaceFromFloats(0, 1.35, 0);
    Vector3.LerpToRef(at, heels, 1 - Math.exp(-4.5 * dt), at);
    const snap = Math.abs(Math.sin(this.time * 8));
    const fade = 1 - Math.max(0, hunt.gone) / 0.25;
    const size = 1.75 * (0.75 + 0.25 * fade) + 0.12 * snap;
    this.sprites.facing(SKULL, at.x, at.y, at.z, size, size, 0.12 * Math.sin(this.time * 5), 0.95 * fade, snap * 0.9, 0);
  }

  // --- The golem ---

  private follow(golem: GraveActor) {
    const id = golem.sessionId;
    let grave = this.graves.get(id);
    if (!grave) {
      if (!golem.isAlive) return;
      const at = feet(golem);
      at.y = this.heightAt(at.x, at.z);
      grave = { golem, at, age: 0, risen: 0, cracks: new GroundCracks(this.scene, at.x, at.z, 2.3, 9, this.heightAt), lies: 0, dead: false };
      this.graves.set(id, grave);
      this.sounds?.({ sound: "golemSort" }, at);
      this.tolls.push({ at: at.add(new Vector3(0, 0.08, 0)), age: 0, size: 2.6, flat: true });
      for (let i = 0; i < 14; i++) this.bone(at, 4.5);
      for (let i = 0; i < 9; i++) this.ash(at.add(new Vector3(0, 0.3, 0)), 2.6, 0.42);
    }
    grave.dead = !golem.isAlive;
    if (!grave.dead) grave.at.copyFrom(golem.root.getAbsolutePosition());
  }

  private updateGrave(id: string, grave: Grave, dt: number) {
    grave.age += dt;
    // It climbs out: its body only, its place is where the server has it.
    const body = grave.golem.character?.root;
    if (body && !body.isDisposed()) {
      const before = grave.risen;
      grave.risen += dt;
      const t = Math.min(1, grave.risen / GOLEM_RISE);
      const up = 1 + 1.9 * (t - 1) ** 3 + 0.9 * (t - 1) ** 2;
      // (Far below at first: its arms are held out until its clip has begun.)
      if (grave.risen < 0.06) body.position.y = -3 * GOLEM_HEIGHT;
      else if (t < 1) body.position.y = -GOLEM_HEIGHT * (1 - up);
      else if (before < GOLEM_RISE) body.position.y = 0;
    }
    if (grave.age > 1.6) grave.cracks?.leave();
    if (grave.cracks?.update(dt) === false) {
      grave.cracks.dispose();
      grave.cracks = null;
    }
    if (!grave.dead) return;
    // (Taken away alive, at the end of a round: it goes without a death.)
    if (grave.golem.isAlive) grave.lies = 1;
    else if (!grave.lies) {
      this.sounds?.({ sound: "golemTombe" }, grave.at);
      for (let i = 0; i < 16; i++) this.bone(grave.at.add(new Vector3(0, 0.4 + Math.random() * 1.8, 0)), 2.4);
      for (let i = 0; i < 10; i++) this.ash(grave.at.add(new Vector3(0, 0.4 + Math.random() * 1.4, 0)), 1.5, 0.45);
    }
    grave.lies += dt;
    if (grave.lies < 0.5) return;
    if (!grave.golem.root.isDisposed() && grave.golem.isAlive === false && grave.lies < 30) return;
    grave.cracks?.dispose();
    this.graves.delete(id);
  }

  // --- Pieces ---

  private toll(caster: GraveActor, size = 1) {
    this.sounds?.({ sound: "clocheFelee", volume: 0.5 * size, rate: size > 1 ? 0.7 : 0.85 }, caster.root.position);
    this.tolls.push({ at: caster.root.getAbsolutePosition().add(new Vector3(0, BELL, 0)), age: 0, size: 2.4 * size, flat: false });
  }

  private towards(from: Vector3, target: GraveActor): Vector3 {
    return middle(target).subtractInPlace(from).normalize();
  }

  private bone(at: Vector3, force: number) {
    const angle = Math.random() * Math.PI * 2;
    const out = force * (0.25 + 0.4 * Math.random());
    this.add(SHARD, at, new Vector3(Math.sin(angle) * out, force * (0.7 + 0.6 * Math.random()), Math.cos(angle) * out), 0.75 + 0.3 * Math.random(), 0.62 + 0.35 * Math.random(), 0, GRAVITY);
  }

  private ash(at: Vector3, force: number, size: number) {
    const angle = Math.random() * Math.PI * 2;
    const out = force * (0.4 + 0.6 * Math.random());
    this.add(ASH, at.add(new Vector3(Math.sin(angle) * 0.25, (Math.random() - 0.5) * 0.6, Math.cos(angle) * 0.25)), new Vector3(Math.sin(angle) * out, 0.9 + Math.random(), Math.cos(angle) * out), 0.45 + 0.3 * Math.random(), size, size * 0.6, 0);
  }

  private add(shape: number, at: Vector3, speed: Vector3, life: number, size: number, grown: number, fall: number) {
    this.bits.push({ shape, at: at.clone(), speed, age: 0, life, size, grown, spin: (Math.random() - 0.5) * 16, fall, seed: Math.random() * 6.28 });
  }

  private updateBits(dt: number) {
    for (const bit of this.bits) {
      bit.age += dt;
      bit.speed.y -= bit.fall * dt;
      bit.at.addInPlaceFromFloats(bit.speed.x * dt, bit.speed.y * dt, bit.speed.z * dt);
      const floor = this.heightAt(bit.at.x, bit.at.z) + 0.08;
      if (bit.fall && bit.at.y < floor) {
        // It bounces once or twice, then lies.
        bit.at.y = floor;
        bit.speed.scaleInPlace(0.45);
        bit.speed.y = Math.abs(bit.speed.y);
        bit.spin *= 0.4;
      }
      const t = Math.min(1, bit.age / bit.life);
      const size = bit.size + bit.grown * t;
      const long = bit.shape === SHARD ? 0.55 : 1;
      this.sprites.facing(bit.shape, bit.at.x, bit.at.y, bit.at.z, size, size * long, bit.seed + bit.spin * bit.age, Math.min(1, (1 - t) * (bit.shape === ASH ? 1.4 : 4)) * (bit.shape === ASH ? 0.75 : 1), 0, bit.seed);
    }
    this.bits = this.bits.filter((bit) => bit.age < bit.life);
  }

  lights(out: SpellLight[]) {
    for (const { caster, age } of this.omens.values()) {
      if (caster.root.isDisposed()) continue;
      const at = caster.root.getAbsolutePosition();
      out.push({ x: at.x, y: at.y + 2.4, z: at.z, radius: 4, intensity: 0.7 * Math.min(1, age / DREAD_CAST), color: SPECTRAL });
    }
    for (const { at, gone } of this.hunts) if (gone < 0) out.push({ x: at.x, y: at.y, z: at.z, radius: 3.5, intensity: 0.6, color: SPECTRAL });
    for (const { target, bitten } of this.swarms.values()) {
      if (target.root.isDisposed()) continue;
      const at = target.root.getAbsolutePosition();
      out.push({ x: at.x, y: at.y + 1, z: at.z, radius: 2.4, intensity: 0.2 + 0.4 * Math.max(0, 1 - bitten / FLARE), color: BONE });
    }
  }

  clear() {
    for (const { cracks, golem } of this.graves.values()) {
      cracks?.dispose();
      if (golem.character && !golem.character.root.isDisposed()) golem.character.root.position.y = 0;
    }
    this.graves.clear();
    this.swarms.clear();
    this.omens.clear();
    this.loosed.clear();
    this.tolls = [];
    this.bits = [];
    this.blots = [];
    this.hunts = [];
    this.sprites.clear();
  }

  dispose() {
    this.clear();
    this.sprites.dispose();
  }
}

const SPECTRAL = new Color3(0.66, 0.34, 1);
const middle = (actor: GraveActor) => actor.root.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
const feet = (actor: GraveActor) => actor.root.getAbsolutePosition().clone();
function has(actor: GraveActor, kind: string): boolean {
  for (const effect of actor.state.effects) if (effect.kind === kind) return true;
  return false;
}
