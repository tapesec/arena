import type { Cue } from "./codeSounds";
import type { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { CombatEvent } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import type { CharacterInstance } from "./characterAssets";
import { BILLOWS, BILLOW_GLSL } from "./billows";
import { BODY_CENTER } from "./codeVisuals";
import { feetOf, footfall, type Foot } from "./footfall";
import { GroundCracks } from "./groundCracks";
import { FLAME, GLOW, SPARK } from "./soulSprites";
import { Spectre, SpectreLayer } from "./spectreFx";
import { BONE } from "./spellFx";
import type { SpellLight } from "./spellLights";
import { SpriteLayer } from "./spriteLayer";
import type { Rehearsal } from "./rehearsal";

// The magic of Tolla, the Necromancer (2026-12-30), in the style of the spells (direction-artistique-sorts.md): bone white,
// dark plum outlines, and the bell on her head that tolls at each of her spells.
//
// - Blight: flies come out of her book and gather round her wand as she casts, then swoop out of it and swarm over the target as
//   long as it rots, closing in at each bite; a stench rises from it, and the ground withers where it walks;
// - Dread: two spectres come out of her book as her bell tolls, then rush at the target and whirl round it, shrieking, for as long
//   as it flees (spectreFx.ts);
// - Golem: the ground splits, bones fly, and it climbs out; its steps are those of a colossus (heard, not seen); dead, it falls to pieces;
// - Net: her bell tolls (the rest: see netFx.ts).
//
// One mesh (thin instances of a square, the shape chosen per instance), one for the stench, two for the spectres, one for the tip of her wand; plus the cracks
// of a golem.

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
  state: { classId: string; castAbility: string; castSeq: number; castElapsed: number; effects: Iterable<{ kind: string }> };
}

const FLY = 0;
export const BLOT = 1;
export const SHARD = 3;
const TOLL = 4;
const ASH = 5;

// look: shape, alpha, heat (0 to 1: how much it flares), seed.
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
    // A fly: a fat dark body with a sheen of rot, and two wings too fast to be seen, only their blur.
    float beat = 0.55 + 0.45 * abs(sin(time * 90.0 + seed * 9.0));
    vec2 w = vec2(abs(p.x) - 0.42, p.y - 0.16) * mat2(0.88, -0.47, 0.47, 0.88);
    float wing = length(w * vec2(1.5, 3.2 / beat)) - 0.62;
    float body = length((p - vec2(0.0, -0.1)) * vec2(2.7, 1.7)) - 0.75;
    float head = length(p - vec2(0.0, 0.42)) - 0.2;
    if (wing < 0.0) { tone = vec3(0.86, 0.9, 0.72); alpha = 0.5; }
    if (min(body, head) < 0.0) {
      tone = vec3(0.07, 0.05, 0.09);
      if (length((p - vec2(-0.08, 0.0)) * vec2(1.0, 0.7)) < 0.13) tone = mix(vec3(0.5, 0.72, 0.16), vec3(0.95, 1.0, 0.5), heat);
      if (head < 0.0 && abs(p.x) > 0.07) tone = vec3(0.62, 0.16, 0.2);
      alpha = 1.0;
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

const SPRITES_MAX = 420;
const GRAVITY = 14;
// Her bell, above her feet (m).
const BELL = 1.85;
const TOLL_TIME = 0.55;
// The stench: heavy, sickly, in three flat tones. look: picture and how much of it has worn away, alpha, age, shade.
Effect.ShadersStore.stenchFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
${BILLOW_GLSL}
void main() {
  vec4 puff = billow(floor(vLook.x), vUV);
  float gone = fract(vLook.x);
  float a = puff.a * smoothstep(gone, gone + 0.35, puff.b + 0.36);
  float light = puff.r + 0.2 * (vLook.w - 0.5);
  vec3 tone = mix(vec3(0.17, 0.1, 0.2), color * 0.72, smoothstep(0.2, 0.4, light));
  tone = mix(tone, color * 1.25, smoothstep(0.46, 0.62, light));
  tone = mix(tone, vec3(0.86, 0.88, 0.42), smoothstep(0.68, 0.86, light) * (1.0 - vLook.z));
  if (a < 0.01) discard;
  gl_FragColor = vec4(tone, a * vLook.y);
}`;
const FLIES = 30;
const FLY_SIZE = 0.29;
const SWOOP = 0.45;
// Once the effect is gone they fly off; before it is known (the state follows the message), they are on their way.
const FLIES_LEAVE = 0.7;
// The stench: how often a puff rises, how long it lasts (s).
const REEKS_EVERY = 0.13;
const REEK_LIFE = 1.7;
const REEKS_MAX = 120;
const FLARE = 0.35;
const BLOT_EVERY = 0.7;
const BLOT_LIFE = 2.4;
const BLIGHT = "blight";
// Its cast, in which they come (s), and how long they take to scatter when it is cut short.
const BLIGHT_CAST = 1;
const SCATTER = 0.45;
const GATHER_SOUND = "jeu:rassembleMouches";
const SWARM_SOUND = "jeu:nueeMouches";
// How often the buzzing is taken up (its takes last 3.4 s, and fade in and out).
const BUZZ_EVERY = 2.5;
// How long the tip of her wand flares as they leave it (s).
const LOOSE = 0.4;
const DREAD = "dread";
const DREAD_CAST = 1.5;
const TOLL_EVERY = 0.5;
const RUSH = 0.3;
const SPECTRES = 2;
const VANISH = 0.45;
// They shriek again this often, once at it (s).
const SHRIEK_EVERY = 1.1;
const GOLEM_RISE = 0.55;
const GOLEM_HEIGHT = 2.9;
// Slower than this (m/s), a foot that comes down is no step; faster, it was moved (a correction from the server).
const GOLEM_WALKS = 1;
const GOLEM_JUMPS = 30;
// No two steps closer than this (s): both feet settle at once as it stops to strike.
const STEP_GAP = 0.25;
const STEP_VOLUME = 1.1;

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

// The flies called by a cast of Blight, round her wand.
interface Gathering {
  caster: GraveActor;
  // Which cast (castSeq): cut and cast again at once, they start over.
  cast: number;
  age: number;
  // Since it was cut short (below 0: it was not).
  gone: number;
  buzz: { stop(): void } | null;
}

// The flies of one target.
interface Swarm {
  target: GraveActor;
  from: Vector3;
  age: number;
  // Time since the target no longer rots (below 0: it does).
  gone: number;
  bitten: number;
  blotIn: number;
  reekIn: number;
  // The buzzing of the swarm: taken up again before it dies away.
  buzzIn: number;
  buzz: { stop(): void } | null;
  // The take before, that ends under the new one.
  fading: { stop(): void } | null;
}

// A puff of the stench.
interface Reek {
  x: number;
  y: number;
  z: number;
  rise: number;
  drift: number;
  size: number;
  age: number;
  life: number;
  tile: number;
  tilt: number;
  shade: number;
}

// The two spectres of a cast of Dread: round her, then on their way, then round the one who flees.
interface Haunt {
  caster: GraveActor;
  target: GraveActor | null;
  spectres: Spectre[];
  age: number;
  nextToll: number;
  // Since they were loosed, since they began to fade (below 0: not yet).
  rushed: number;
  gone: number;
  shriekIn: number;
}

interface Grave {
  golem: GraveActor;
  at: Vector3;
  age: number;
  // Seconds since its body is there to be seen (its model may come a little later).
  risen: number;
  cracks: GroundCracks | null;
  // Its feet, once its model is there.
  feet: Foot[] | null;
  steppedAt: number;
  lies: number;
  dead: boolean;
}

const hush = ({ buzz, fading }: Swarm) => {
  buzz?.stop();
  fading?.stop();
};

export class GraveFx {
  private readonly sprites: SpriteLayer;
  private readonly embers: SpriteLayer;
  // The wands that Blight has just left.
  private flares: { caster: GraveActor; age: number }[] = [];
  private readonly stench: SpriteLayer;
  private readonly spectres: SpectreLayer;
  private tolls: Toll[] = [];
  private bits: Bit[] = [];
  private blots: { x: number; z: number; age: number; seed: number; size: number }[] = [];
  private readonly swarms = new Map<string, Swarm>();
  private readonly gatherings = new Map<string, Gathering>();
  // Those still round their caster, by its id, and those loosed.
  private readonly omens = new Map<string, Haunt>();
  private haunts: Haunt[] = [];
  private reeks: Reek[] = [];
  // Last cast of Dread or Blight loosed by each caster: the spell is known a moment before the end of its cast.
  private readonly loosed = new Map<string, number>();
  private readonly graves = new Map<string, Grave>();
  private time = 0;

  // Where its sounds go (the game's audio), a cue and its place.
  sounds: ((cue: Cue, at: Vector3) => { stop(): void } | null) | null = null;

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private heightAt: (x: number, z: number) => number,
    billows: RawTexture,
  ) {
    this.stench = new SpriteLayer(scene, "stench", "stench", new Color3(0.5, 0.52, 0.13), REEKS_MAX, { name: "billows", texture: billows, round: true });
    this.spectres = new SpectreLayer(scene, PALE);
    // ("fx-": it takes the glow of the spells, see spellGlow.ts.)
    this.embers = new SpriteLayer(scene, "fx-wand-tip", "soulSprite", EMBER, 24);
    this.sprites = new SpriteLayer(scene, "grave", "graveSprite", BONE, SPRITES_MAX);
  }

  rehearse(): Rehearsal {
    return this.spectres.rehearse();
  }

  onAbility(abilityId: string, caster: GraveActor | undefined, target: GraveActor | undefined) {
    if (!caster || !GRAVE_SPELLS.has(abilityId)) return;
    if (abilityId !== DREAD) this.toll(caster);
    const wand = caster.handPosition(new Vector3(), "staff");
    if (abilityId === BLIGHT && target) {
      this.gatherings.delete(caster.sessionId);
      this.loosed.set(caster.sessionId, caster.state.castSeq);
      this.bolts.tonguesAt(BONE_PALETTE, wand, this.towards(wand, target));
      this.flares.push({ caster, age: 0 });
      const old = this.swarms.get(target.sessionId);
      // (Those that were leaving are gone, and silent.)
      const swarm = old && old.gone < 0 ? old : undefined;
      // (Cast again on a target that rots: new flies come, the others make room.)
      this.swarms.set(target.sessionId, { target, from: wand, age: 0, gone: -1, bitten: FLARE, blotIn: swarm?.blotIn ?? SWOOP, reekIn: swarm?.reekIn ?? SWOOP, buzzIn: swarm?.buzzIn ?? SWOOP * 0.6, buzz: swarm?.buzz ?? null, fading: swarm?.fading ?? null });
    }
    if (abilityId === DREAD && target) {
      const haunt = this.omens.get(caster.sessionId) ?? this.haunt(caster);
      this.omens.delete(caster.sessionId);
      this.loosed.set(caster.sessionId, caster.state.castSeq);
      this.toll(caster, 1.5);
      for (const other of this.haunts) if (other.target === target && other.gone < 0) other.gone = 0;
      Object.assign(haunt, { target, rushed: 0, gone: -1, shriekIn: SHRIEK_EVERY + RUSH });
      this.sounds?.({ sound: "effroiSpectres", volume: 1.1 }, middle(target));
      this.haunts.push(haunt);
    }
    if (abilityId === "golemSent" && target) this.bolts.streak(BONE_PALETTE, wand, middle(target), 0.2, { width: 0.18, fade: 0.2 });
  }

  // A bite of the rot: the flies close in, the stench puffs out of the body.
  onCombat(event: CombatEvent, target: GraveActor | undefined) {
    if (event.kind !== "damage" || !event.dot || event.abilityId !== BLIGHT || !target) return;
    const swarm = this.swarms.get(target.sessionId);
    if (swarm) swarm.bitten = 0;
    const at = middle(target);
    for (let i = 0; i < 5; i++) this.reek(at, 1.2, 0.75);
  }

  // --- Each frame ---

  update(dt: number, actors: Iterable<GraveActor>) {
    this.time += dt;
    const { sprites } = this;
    sprites.begin();
    this.embers.begin();
    this.spectres.begin(dt);
    for (const grave of this.graves.values()) grave.dead = true;
    for (const actor of actors) {
      if (actor.state.classId === "golem") this.follow(actor, dt);
      else if (actor.isAlive && this.loosed.get(actor.sessionId) !== actor.state.castSeq) {
        const { castAbility } = actor.state;
        if (castAbility === DREAD && !this.omens.has(actor.sessionId)) this.omens.set(actor.sessionId, this.haunt(actor));
        const gathering = this.gatherings.get(actor.sessionId);
        if (castAbility === BLIGHT && gathering?.cast !== actor.state.castSeq) {
          gathering?.buzz?.stop();
          this.gatherings.set(actor.sessionId, { caster: actor, cast: actor.state.castSeq, age: actor.state.castElapsed, gone: -1, buzz: this.sounds?.({ track: GATHER_SOUND, volume: 0.9 }, middle(actor)) ?? null });
        }
      }
    }
    for (const blot of this.blots) {
      blot.age += dt;
      const t = blot.age / BLOT_LIFE;
      sprites.flat(BLOT, blot.x, this.heightAt(blot.x, blot.z) + 0.04, blot.z, blot.size * Math.min(1, 0.4 + blot.age * 3), blot.seed, Math.min(1, blot.age * 5) * Math.min(1, (1 - t) * 2.5), 0, blot.seed);
    }
    this.blots = this.blots.filter((blot) => blot.age < BLOT_LIFE);
    for (const [id, grave] of this.graves) this.updateGrave(id, grave, dt);
    for (const [id, gathering] of this.gatherings) this.updateGathering(id, gathering, dt);
    for (const [id, swarm] of this.swarms) this.updateSwarm(id, swarm, dt);
    this.updateReeks(dt);
    for (const [id, omen] of this.omens) this.updateOmen(id, omen, dt);
    for (const haunt of this.haunts) this.updateHaunt(haunt, dt);
    this.haunts = this.haunts.filter((haunt) => haunt.gone < VANISH && !haunt.target?.root.isDisposed());
    this.spectres.flush();
    for (const toll of this.tolls) {
      toll.age += dt;
      const t = Math.min(1, toll.age / TOLL_TIME);
      const size = toll.size * (0.25 + 0.75 * (1 - (1 - t) ** 3));
      if (toll.flat) sprites.flat(TOLL, toll.at.x, toll.at.y, toll.at.z, size * 2, 0, 1 - t * t, 0, 0);
      else sprites.facing(TOLL, toll.at.x, toll.at.y, toll.at.z, size, size, 0, 0.85 * (1 - t * t), 0, 0);
    }
    this.tolls = this.tolls.filter((toll) => toll.age < TOLL_TIME);
    for (const flare of this.flares) {
      flare.age += dt;
      if (!flare.caster.root.isDisposed()) this.ember(flare.caster.handPosition(new Vector3(), "staff"), 1.5 * (1 - flare.age / LOOSE));
    }
    this.flares = this.flares.filter((flare) => flare.age < LOOSE);
    this.updateBits(dt);
    this.embers.flush(this.time);
    sprites.flush(this.time);
  }

  // As she casts: they come out of the pages one by one and close in on the tip of her wand, faster and faster.
  private updateGathering(id: string, gathering: Gathering, dt: number) {
    const { caster } = gathering;
    gathering.age += dt;
    if (caster.root.isDisposed()) {
      gathering.buzz?.stop();
      return void this.gatherings.delete(id);
    }
    if (gathering.gone < 0 && (!caster.isAlive || caster.state.castAbility !== BLIGHT)) {
      gathering.gone = 0;
      gathering.buzz?.stop();
    }
    if (gathering.gone >= 0) gathering.gone += dt;
    if (gathering.gone >= SCATTER) return void this.gatherings.delete(id);
    const wand = caster.handPosition(new Vector3(), "staff");
    const book = caster.character?.bones.get("hand_l")?.getAbsolutePosition() ?? wand;
    const gone = Math.max(0, gathering.gone) / SCATTER;
    for (let i = 0; i < FLIES; i++) {
      const t = Math.min(1, (gathering.age - (i / FLIES) * BLIGHT_CAST * 0.7) / (BLIGHT_CAST * 0.3));
      if (t <= 0) continue;
      const at = this.roundWand(i, wand, 0.55 - 0.25 * Math.min(1, gathering.age / BLIGHT_CAST) + 1.6 * gone * gone);
      const size = FLY_SIZE * (0.75 + 0.4 * ((i * 0.29) % 1)) * (0.4 + 0.6 * t);
      const lift = Math.sin(Math.PI * t) * 0.5;
      this.sprites.facing(FLY, book.x + (at.x - book.x) * t, book.y + 0.15 * (1 - t) + (at.y - book.y) * t + lift, book.z + (at.z - book.z) * t, size, size, this.time * 5 + i, 1 - gone, 0.25, i + 1);
    }
    this.ember(wand, (0.35 + 0.65 * Math.min(1, gathering.age / BLIGHT_CAST)) * Math.min(1, gathering.age * 8) * (1 - gone));
    if (gathering.gone < 0 && Math.random() < dt * 9) this.reek(wand, 0.4, 0.4);
  }

  // The tip of her wand burns. power: 0 to 1 as she casts, more as they leave.
  private ember(at: Vector3, power: number) {
    if (power <= 0) return;
    const { embers, time } = this;
    const flick = 1 + 0.12 * Math.sin(time * 23);
    // (In front of her clothes: towards the camera.)
    const [x, y, z] = [at.x + embers.back.x * 0.3, at.y + embers.back.y * 0.3, at.z + embers.back.z * 0.3];
    embers.facing(GLOW, x, y, z, 1.1 * power * flick, 1.1 * power * flick, 0, 0.8 * Math.min(1, power), 0.1, 0);
    embers.facing(FLAME, x, y + 0.16 * power, z, 0.3 * power, 0.55 * power * flick, 0, Math.min(1, power), 0.2, 1);
    embers.facing(SPARK, x, y, z, 0.5 * power * flick, 0.5 * power * flick, time * 1.8, Math.min(1, power * 1.3), 0.9, 0);
  }

  private roundWand(i: number, wand: Vector3, far: number): Vector3 {
    const angle = (i % 2 ? 1 : -1) * this.time * (8 + 4 * ((i * 0.618) % 1)) + i * 2.399963;
    const tilt = i * 1.7;
    return new Vector3(wand.x + Math.sin(angle) * far, wand.y + Math.sin(angle + tilt) * far * 0.8, wand.z + Math.cos(angle) * far);
  }

  private updateSwarm(id: string, swarm: Swarm, dt: number) {
    const { target } = swarm;
    swarm.age += dt;
    swarm.bitten += dt;
    if (target.root.isDisposed()) {
      hush(swarm);
      return void this.swarms.delete(id);
    }
    const rots = target.isAlive && has(target, "blighted");
    if (swarm.gone < 0 && !rots && swarm.age > SWOOP + 0.5) {
      swarm.gone = 0;
      hush(swarm);
    }
    if (swarm.gone >= 0) {
      swarm.gone += dt;
      if (swarm.gone > FLIES_LEAVE) return void this.swarms.delete(id);
    }
    const at = target.root.getAbsolutePosition();
    const flare = Math.max(0, 1 - swarm.bitten / FLARE);
    const leaves = Math.max(0, swarm.gone) / FLIES_LEAVE;
    const { time } = this;
    for (let i = 0; i < FLIES; i++) {
      // Each its own way: it circles fast, darts aside, never twice alike. Lower and wider, or high about the head.
      const a = i * 2.399963;
      const way = i % 3 ? 1 : -1;
      const pace = 2.6 + 1.9 * ((i * 0.618) % 1);
      const dart = Math.sin(time * 7.3 + a * 3) * Math.sin(time * 4.1 + a);
      const angle = way * time * pace + a + 0.7 * dart;
      const far = (0.42 + 0.5 * ((i * 0.377) % 1) + 0.16 * dart) * (1 - 0.35 * flare) + 1.5 * leaves * leaves;
      let x = at.x + Math.sin(angle) * far;
      let y = at.y + 0.45 + 1.65 * ((i * 0.717) % 1) + 0.17 * Math.sin(time * 9.1 + a * 5) + 1.8 * leaves * leaves;
      let z = at.z + Math.cos(angle) * far;
      // On its way: a long stream out of the wand, that swells and closes on the target.
      const t = Math.min(1, Math.max(0, (swarm.age - i * 0.007) / (SWOOP - 0.12)));
      if (t <= 0) continue;
      if (t < 1) {
        const wide = Math.sin(Math.PI * t) * 0.45;
        const start = this.roundWand(i, swarm.from, 0.3);
        x = start.x + (x - start.x) * t + Math.sin(time * 21 + a) * wide;
        y = start.y + (y - start.y) * t + Math.sin(Math.PI * t) * 0.4 + Math.sin(time * 25 + a * 2) * wide;
        z = start.z + (z - start.z) * t + Math.cos(time * 23 + a * 3) * wide;
      }
      const size = FLY_SIZE * (0.8 + 0.5 * ((i * 0.29) % 1)) * (1 + 0.25 * flare);
      this.sprites.facing(FLY, x, y, z, size, size, -angle + 0.6 * dart, 1 - leaves, flare, i + 1);
    }
    if (swarm.gone >= 0) return;
    swarm.buzzIn -= dt;
    if (swarm.buzzIn <= 0) {
      swarm.buzzIn = BUZZ_EVERY;
      swarm.fading = swarm.buzz;
      swarm.buzz = this.sounds?.({ track: SWARM_SOUND, volume: 1.1 / Math.sqrt(this.swarms.size), rate: 0.95 + 0.1 * Math.random() }, middle(target)) ?? null;
    }
    swarm.reekIn -= dt;
    if (swarm.reekIn <= 0) {
      swarm.reekIn = REEKS_EVERY;
      this.reek(new Vector3(at.x, at.y + (Math.random() < 0.35 ? 0.2 : 1.5) + Math.random() * 0.6, at.z), 0.5, 0.8);
    }
    swarm.blotIn -= dt;
    if (swarm.blotIn > 0) return;
    swarm.blotIn = BLOT_EVERY;
    this.blots.push({ x: at.x, z: at.z, age: 0, seed: Math.random() * 6.28, size: 1.5 + Math.random() * 0.5 });
  }

  // --- The stench ---

  private reek(at: Vector3, force: number, size: number) {
    if (this.reeks.length >= REEKS_MAX) return;
    const angle = Math.random() * Math.PI * 2;
    this.reeks.push({
      x: at.x + Math.sin(angle) * 0.4,
      y: at.y,
      z: at.z + Math.cos(angle) * 0.4,
      rise: 0.55 + 0.5 * Math.random() + 0.3 * force,
      drift: angle,
      size: size * (0.8 + 0.5 * Math.random()),
      age: 0,
      life: REEK_LIFE * (0.75 + 0.5 * Math.random()),
      tile: Math.floor(Math.random() * BILLOWS),
      tilt: Math.random() * 6.28,
      shade: Math.random(),
    });
  }

  private updateReeks(dt: number) {
    const { stench } = this;
    stench.begin();
    for (const puff of this.reeks) {
      puff.age += dt;
      puff.y += puff.rise * dt;
      // It wreathes as it rises.
      puff.x += (Math.sin(puff.drift) * 0.22 + 0.35 * Math.sin(this.time * 2.2 + puff.drift * 3)) * dt;
      puff.z += (Math.cos(puff.drift) * 0.22 + 0.35 * Math.cos(this.time * 1.9 + puff.drift * 2)) * dt;
      const t = Math.min(1, puff.age / puff.life);
      const size = puff.size * (0.5 + 0.9 * Math.sqrt(t));
      stench.facing(puff.tile + 0.96 * t * t, puff.x, puff.y, puff.z, size, size * 1.15, puff.tilt + puff.age * 0.5 * (puff.shade - 0.5), 0.46 * Math.min(1, puff.age * 5), t, puff.shade);
    }
    this.reeks = this.reeks.filter((puff) => puff.age < puff.life);
    stench.flush(this.time);
  }

  // --- The spectres ---

  private haunt(caster: GraveActor): Haunt {
    const spectres = Array.from({ length: SPECTRES }, (_, i) => new Spectre(1 + i * 2.7));
    return { caster, target: null, spectres, age: 0, nextToll: 0, rushed: -1, gone: -1, shriekIn: 0 };
  }

  // As she casts: they come out of her book, one after the other, and coil up round her, wider and faster.
  private updateOmen(id: string, omen: Haunt, dt: number) {
    const { caster } = omen;
    omen.age += dt;
    if (caster.root.isDisposed()) return void this.omens.delete(id);
    // Cut short: they come undone. (Loosed: onAbility took them away.)
    if (omen.gone < 0 && (!caster.isAlive || caster.state.castAbility !== DREAD)) omen.gone = 0;
    if (omen.gone >= 0) omen.gone += dt;
    if (omen.gone >= VANISH) return void this.omens.delete(id);
    // (The last one, louder, is that of the spell itself.)
    if (omen.gone < 0 && omen.age >= omen.nextToll && omen.nextToll < DREAD_CAST) {
      omen.nextToll += TOLL_EVERY;
      this.toll(caster);
    }
    omen.spectres.forEach((spectre, i) => {
      this.aroundCaster(omen, i, spectre.at);
      const t = Math.min(1, Math.max(0, (omen.age - i * 0.2) / 0.9));
      spectre.size = 0.35 + 0.5 * t;
      spectre.scream = 0.25 + 0.2 * Math.sin(this.time * 9 + i * 2);
      this.show(spectre, omen, 0.85 * t);
    });
  }

  private aroundCaster(omen: Haunt, i: number, out: Vector3): Vector3 {
    const at = omen.caster.root.getAbsolutePosition();
    const t = Math.min(1, omen.age / DREAD_CAST);
    const angle = i * Math.PI + omen.age * (2.6 + 1.6 * t);
    const far = 0.45 + 0.6 * t;
    return out.set(at.x + Math.sin(angle) * far, at.y + 0.9 + 1.5 * t + 0.18 * Math.sin(omen.age * 3 + i * 2), at.z + Math.cos(angle) * far);
  }

  private aroundTarget(target: GraveActor, i: number, out: Vector3): Vector3 {
    const at = target.root.getAbsolutePosition();
    // One against the other, on two tilted rings: they cross before and behind it, now at its knees, now over its head.
    const way = i ? -1 : 1;
    const angle = way * this.time * 5.4 + i * 2.2;
    const far = 0.98 + 0.14 * Math.sin(this.time * 2.3 + i);
    return out.set(at.x + Math.sin(angle) * far, at.y + 1.4 + 0.72 * Math.sin(angle + i * 1.9 + this.time * 0.8), at.z + Math.cos(angle) * far);
  }

  private updateHaunt(haunt: Haunt, dt: number) {
    const target = haunt.target!;
    if (target.root.isDisposed()) return;
    const before = haunt.rushed;
    haunt.age += dt;
    haunt.rushed += dt;
    const flees = target.isAlive && has(target, "feared");
    if (haunt.gone < 0 && !flees && haunt.rushed > RUSH + 0.4) haunt.gone = 0;
    if (haunt.gone >= 0) haunt.gone += dt;
    if (before < RUSH && haunt.rushed >= RUSH) {
      const body = middle(target);
      this.bolts.burst(BONE_PALETTE, body, body.subtract(haunt.spectres[0].path[0]?.at ?? body).normalize(), 1.1, false);
    }
    haunt.shriekIn -= dt;
    if (haunt.shriekIn <= 0 && haunt.gone < 0) {
      haunt.shriekIn = SHRIEK_EVERY;
      this.sounds?.({ sound: "effroiSpectres", volume: 0.45, rate: 1.12 }, middle(target));
    }
    const t = Math.min(1, haunt.rushed / RUSH) ** 1.5;
    haunt.spectres.forEach((spectre, i) => {
      const goal = this.aroundTarget(target, i, new Vector3());
      if (t < 1) Vector3.LerpToRef(this.aroundCaster(haunt, i, spectre.at), goal, t, spectre.at);
      else spectre.at.copyFrom(goal);
      // They let go upwards.
      const lifts = Math.max(0, haunt.gone) / VANISH;
      spectre.at.y += lifts * lifts * 1.6;
      spectre.size = 0.85 + 0.2 * t;
      spectre.scream = Math.min(1, 0.45 + t * 0.35 + 0.2 * Math.sin(this.time * 13 + i * 2.4));
      this.show(spectre, haunt, 1);
    });
  }

  private show(spectre: Spectre, { gone }: Haunt, alpha: number) {
    spectre.alpha = alpha * (1 - Math.max(0, gone) / VANISH);
    this.spectres.draw(spectre);
  }

  // --- The golem ---

  private follow(golem: GraveActor, dt: number) {
    const id = golem.sessionId;
    let grave = this.graves.get(id);
    if (!grave) {
      if (!golem.isAlive) return;
      const at = feet(golem);
      at.y = this.heightAt(at.x, at.z);
      grave = { golem, at, age: 0, risen: 0, cracks: new GroundCracks(this.scene, at.x, at.z, 2.3, 9, this.heightAt), feet: null, steppedAt: -Infinity, lies: 0, dead: false };
      this.graves.set(id, grave);
      this.sounds?.({ sound: "golemSort" }, at);
      this.tolls.push({ at: at.add(new Vector3(0, 0.08, 0)), age: 0, size: 2.6, flat: true });
      for (let i = 0; i < 14; i++) this.bone(at, 4.5);
      for (let i = 0; i < 9; i++) this.ash(at.add(new Vector3(0, 0.3, 0)), 2.6, 0.42);
    }
    grave.dead = !golem.isAlive;
    if (grave.dead) return;
    const at = golem.root.getAbsolutePosition();
    const speed = Math.hypot(at.x - grave.at.x, at.z - grave.at.z) / Math.max(dt, 1e-3);
    grave.at.copyFrom(at);
    this.tread(grave, speed, dt);
  }

  // Each foot that comes down shakes the ground, to the ear only.
  private tread(grave: Grave, speed: number, dt: number) {
    // (Its model comes a little later, and may be put in place again.)
    if (!grave.feet || grave.feet[0].bone.isDisposed()) grave.feet = feetOf(grave.golem.character);
    if (!grave.feet || grave.risen < GOLEM_RISE) return;
    for (const foot of grave.feet) {
      const at = footfall(foot, grave.at.y, dt);
      if (!at || speed < GOLEM_WALKS || speed > GOLEM_JUMPS || grave.age - grave.steppedAt < STEP_GAP) continue;
      grave.steppedAt = grave.age;
      this.sounds?.({ sound: "golemPas", volume: STEP_VOLUME }, at);
    }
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
    for (const { caster, age, gone } of this.omens.values()) {
      if (caster.root.isDisposed()) continue;
      const at = caster.root.getAbsolutePosition();
      out.push({ x: at.x, y: at.y + 2, z: at.z, radius: 4, intensity: 0.7 * Math.min(1, age / DREAD_CAST) * (1 - Math.max(0, gone) / VANISH), color: SPECTRAL });
    }
    for (const { spectres, gone } of this.haunts) {
      const at = Vector3.Center(spectres[0].at, spectres[1].at);
      out.push({ x: at.x, y: at.y, z: at.z, radius: 4, intensity: 0.75 * (1 - Math.max(0, gone) / VANISH), color: SPECTRAL });
    }
    for (const { caster, age, gone } of this.gatherings.values()) {
      if (caster.root.isDisposed()) continue;
      const { x, y, z } = caster.handPosition(new Vector3(), "staff");
      out.push({ x, y, z, radius: 3, intensity: 0.8 * Math.min(1, age / BLIGHT_CAST) * (1 - Math.max(0, gone) / SCATTER), color: EMBER });
    }
    for (const { target, bitten } of this.swarms.values()) {
      if (target.root.isDisposed()) continue;
      const at = target.root.getAbsolutePosition();
      out.push({ x: at.x, y: at.y + 1, z: at.z, radius: 2.4, intensity: 0.2 + 0.3 * Math.max(0, 1 - bitten / FLARE), color: ROT });
    }
  }

  clear() {
    for (const { cracks, golem } of this.graves.values()) {
      cracks?.dispose();
      if (golem.character && !golem.character.root.isDisposed()) golem.character.root.position.y = 0;
    }
    this.graves.clear();
    for (const swarm of this.swarms.values()) hush(swarm);
    for (const { buzz } of this.gatherings.values()) buzz?.stop();
    this.swarms.clear();
    this.gatherings.clear();
    this.omens.clear();
    this.loosed.clear();
    this.tolls = [];
    this.bits = [];
    this.blots = [];
    this.haunts = [];
    this.reeks = [];
    this.sprites.clear();
    this.embers.clear();
    this.flares = [];
    this.stench.clear();
    this.spectres.clear();
  }

  dispose() {
    this.clear();
    this.sprites.dispose();
    this.embers.dispose();
    this.stench.dispose();
    this.spectres.dispose();
  }
}

const SPECTRAL = new Color3(0.6, 0.36, 1);
const PALE = new Color3(0.72, 0.66, 0.98);
// The tip of her wand as she casts Blight.
const EMBER = new Color3(0.5, 1, 0.16);
const ROT = new Color3(0.6, 0.66, 0.18);
const middle = (actor: GraveActor) => actor.root.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
const feet = (actor: GraveActor) => actor.root.getAbsolutePosition().clone();
function has(actor: GraveActor, kind: string): boolean {
  for (const effect of actor.state.effects) if (effect.kind === kind) return true;
  return false;
}
