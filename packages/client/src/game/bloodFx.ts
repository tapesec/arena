import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { getAbility, type CombatEvent } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import type { CharacterInstance } from "./characterAssets";
import { BODY_CENTER } from "./codeVisuals";
import type { SpellLight } from "./spellLights";
import { SpriteLayer } from "./spriteLayer";
import type { Rehearsal } from "./rehearsal";

// The blood of the Dusk Blade (2026-12-24), in the style of the spells (direction-artistique-sorts.md): flat tones and
// glow, no particle system.
//
// - bleeding: one glowing gash per bleed across the chest, turned to the camera (their number reads at a glance); at
//   each tick they flare and flat drops fall, leaving small stains that fade on the ground;
// - Bite: two rows of fangs snap shut on the prey, and one red ribbon per bleed drunk flies back to the Blade;
// - Bat Swarm: the Blade gives way to a flock of bats, their wings lit at the edge in her camp's color;
// - Blood Moon: a red moon rises behind her, then a red ring stays at her feet; her blows send a thin ribbon back.
//
// - Stalk (2026-12-30): a pool opens under her, she runs along the ground as blood, and another pool gives her back at
//   the prey's heels;
// - Blood Pact: she opens her own chest, and a ribbon of her blood goes and opens the prey's;
// - Open Wound: one great gaping wound across the others, which drips as long as the heals are halved;
// - Call of Blood: the prey's blood rushes out to her hand, a taut cord that hauls it in.
//
// All but the bats is one mesh (thin instances of a square, the shape chosen per instance): one draw call.

export const BLOOD = new Color3(1, 0.09, 0.13);
export const BLOOD_PALETTE = "sang";
// The abilities it draws whole (SpellEffects.play leaves them out).
export const BLOOD_SPELLS = new Set(["batSwarm", "bloodMoon", "stalk", "bloodPact", "bloodCall"]);

// What it needs of a character (PlayerVisual).
export interface BloodActor {
  sessionId: string;
  root: TransformNode;
  isAlive: boolean;
  camp: number;
  character: CharacterInstance | null;
  handPosition?(out: Vector3): Vector3;
  state: { effects: Iterable<{ kind: string; value: number }> };
}

// Shapes of the sprites (the shader's `look.x`).
const GASH = 0;
const DROP = 1;
const STAIN = 2;
const FANG = 3;
const MOON = 4;
const RING = 5;
const POOL = 6;
const CORD = 7;
const WOUND = 8;

// look: shape, alpha, heat (0 to 1: how much its heart whitens), seed.
Effect.ShadersStore.bloodSpriteFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
uniform float time;
void main() {
  vec2 p = vUV;
  float shape = vLook.x;
  float heat = vLook.z;
  float seed = vLook.w;
  vec3 deep = color * vec3(0.42, 0.2, 0.3);
  vec3 pale = mix(color, vec3(1.0, 0.86, 0.8), 0.75);
  vec3 tone = color;
  float alpha = 0.0;
  if (shape < 0.5) {
    // A claw's gash: a bent sliver, white-hot along its middle, deep red at its rim, a halo around.
    float bend = p.y - 0.28 * (1.0 - p.x * p.x);
    float open = 0.24 * pow(max(0.0, 1.0 - p.x * p.x), 0.8) * (1.0 + 0.35 * heat);
    float d = abs(bend) / max(open, 0.001);
    tone = d < 0.38 ? pale : (d < 0.75 ? color : deep);
    alpha = d < 1.0 && abs(p.x) < 0.98 ? 1.0 : 0.0;
    if (alpha < 0.5) {
      float glow = max(0.0, 1.0 - length(vec2(p.x * 0.95, bend * 1.7)));
      tone = color;
      alpha = glow * glow * (0.55 + 0.45 * heat);
    }
  } else if (shape < 1.5) {
    // A drop: round below, drawn out above.
    float w = p.y < -0.35 ? sqrt(max(0.0, 0.42 - (p.y + 0.35) * (p.y + 0.35))) : 0.648 * pow(max(0.0, (1.0 - p.y) / 1.35), 1.4);
    float d = abs(p.x) / max(w, 0.001);
    alpha = step(d, 1.0);
    tone = d < 0.45 && p.y < 0.1 ? pale : color;
  } else if (shape < 2.5) {
    // A stain: an uneven blot, bright at its rim, see-through inside.
    float angle = atan(p.y, p.x);
    float edge = 0.72 + 0.13 * sin(angle * 3.0 + seed) + 0.09 * sin(angle * 5.0 + seed * 2.3);
    float r = length(p);
    alpha = r > edge ? 0.0 : (r > edge - 0.16 ? 1.0 : 0.6);
    tone = r > edge - 0.16 ? color : deep;
  } else if (shape < 3.5) {
    // A fang, its tip down: ivory, red at the tip, a dark outline (it must stand out on a pale body).
    float down = (1.0 - p.y) * 0.5;
    float w = 0.8 * pow(max(0.0, 1.0 - down), 0.7);
    float x = p.x - 0.5 * down * down * seed;
    alpha = abs(x) < w ? 1.0 : 0.0;
    float rim = w - abs(x);
    tone = rim < 0.17 ? deep * 0.6 : down > 0.66 ? color : (x * seed > 0.12 ? vec3(1.0, 0.72, 0.64) : vec3(1.0, 0.94, 0.86));
  } else if (shape < 4.5) {
    // The red moon: two flat tones, a bright rim, a wide halo.
    float r = length(p) / 0.62;
    float shade = length(p - vec2(0.2, 0.16)) / 0.62;
    tone = r > 0.93 ? pale : (shade < 0.8 ? color : color * vec3(0.62, 0.4, 0.5));
    alpha = 1.0;
    if (r > 1.0) {
      float glow = max(0.0, 1.0 - (r - 1.0) / 0.6);
      tone = color;
      alpha = glow * glow * 0.6;
    }
  } else if (shape > 7.5) {
    // The open wound: wide and torn, black inside, its lips bright.
    float bend = p.y - 0.12 * sin(p.x * 3.0);
    float open = 0.62 * pow(max(0.0, 1.0 - p.x * p.x), 0.6) * (1.0 + 0.1 * sin(p.x * 17.0 + 1.0) + 0.12 * heat);
    float d = abs(bend) / max(open, 0.001);
    tone = d < 0.42 ? deep * 0.35 : (d < 0.72 ? color : pale);
    alpha = d < 1.0 && abs(p.x) < 0.97 ? 1.0 : 0.0;
    if (alpha < 0.5) {
      float glow = max(0.0, 1.0 - length(vec2(p.x * 0.95, bend * 1.05)));
      tone = color;
      alpha = glow * glow * 0.7;
    }
  } else if (shape > 6.5) {
    // The cord of blood, along x: white-hot along its heart, knots of blood running to her hand.
    float beat = 0.5 + 0.5 * sin(p.x * 9.0 * seed - time * 30.0);
    float w = (0.3 + 0.24 * beat * beat) * (0.75 + 0.25 * abs(p.x));
    float d = abs(p.y + 0.12 * sin(p.x * 7.0 + time * 14.0)) / w;
    tone = d < 0.35 ? pale : (d < 0.8 ? color : deep);
    alpha = d < 1.0 ? 1.0 : 0.45 * max(0.0, 1.0 - (d - 1.0) / 0.9);
    if (d >= 1.0) tone = color;
  } else if (shape > 5.5) {
    // A pool: its edge alive, a bright lip, rings running out from the middle.
    float r = length(p);
    float angle = atan(p.y, p.x);
    float edge = 0.8 + 0.07 * sin(angle * 4.0 + seed + time * 5.0) + 0.05 * sin(angle * 7.0 - seed - time * 7.0);
    float wave = fract(r * 2.2 - time * 2.6);
    alpha = r > edge ? 0.0 : 0.95;
    tone = r > edge - 0.1 ? pale : (wave > 0.82 ? color : deep);
  } else {
    // The ring at her feet: a bright rim, tongues running round it, a transparent centre.
    float r = length(p);
    float angle = atan(p.y, p.x);
    float lick = 0.05 * sin(angle * 6.0 - time * 3.0) + 0.03 * sin(angle * 11.0 + time * 4.3);
    float inner = 0.74 + lick;
    alpha = r > 0.94 ? 0.0 : (r > 0.88 ? 1.0 : (r > inner ? 0.75 : 0.22 * smoothstep(0.25, inner, r)));
    tone = r > 0.88 ? pale : color;
  }
  alpha *= vLook.y;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(tone, alpha);
}`;

// The bats: each one turns around the middle of the flock on its own track, beating its wings.
Effect.ShadersStore.bloodBatsVertexShader = `
precision highp float;
attribute vec3 position;
// side (-1, 1: which wing; 0 the body), rim (1 at the outline), the bat's seed, its rank (0 to 1).
attribute vec4 bat;
uniform mat4 viewProjection;
uniform vec3 center;
uniform float time;
uniform float spread;
uniform float size;
varying float vRim;
void main() {
  float seed = bat.z;
  float way = bat.w < 0.5 ? 1.0 : -1.0;
  float turn = seed * 6.283 + time * way * (3.2 + 2.4 * fract(seed * 7.3));
  float reach = (0.35 + 0.65 * fract(seed * 3.7)) * spread * (1.0 + 0.2 * sin(time * 4.0 + seed * 20.0));
  float height = (fract(seed * 5.1) - 0.45) * 1.5 * min(1.0, spread) + 0.14 * sin(time * 6.0 + seed * 31.0);
  vec3 at = center + vec3(cos(turn) * reach, height, sin(turn) * reach);
  vec2 ahead = vec2(-sin(turn), cos(turn)) * way;
  float beat = sin(time * 24.0 + seed * 40.0) * 0.85 + 0.15;
  float out_ = abs(position.x);
  vec3 local = vec3(position.x * cos(beat * 0.9), out_ * sin(beat * 0.9) + position.y, position.z) * size * (0.75 + 0.5 * fract(seed * 11.0));
  vec3 world = at + vec3(ahead.y * local.x + ahead.x * local.z, local.y, -ahead.x * local.x + ahead.y * local.z);
  vRim = bat.y;
  gl_Position = viewProjection * vec4(world, 1.0);
}`;
Effect.ShadersStore.bloodBatsFragmentShader = `
precision highp float;
varying float vRim;
uniform vec3 color;
uniform vec3 edge;
void main() {
  vec3 tone = vRim > 0.86 ? mix(edge, vec3(1.0), 0.25) : (vRim > 0.62 ? mix(edge, color, 0.6) * 0.55 : vec3(0.1, 0.03, 0.1));
  gl_FragColor = vec4(tone, 1.0);
}`;

const SPRITES_MAX = 220;
// Gashes: length (m), how far towards the camera (out of the thickest body, mounts included, at the same place on
// screen), how far apart; seconds they take to open, and flare at a tick.
const GASH_SIZE = 0.9;
const GASH_FRONT = 1.1;
const DROP_FRONT = 0.5;
const GASH_GAP = 0.24;
const GASH_TILT = 0.75;
const GASH_OPEN = 0.16;
const GASH_FLARE = 0.4;
const GASHES_MAX = 3;
// Drops at each tick, per bleed; they fall, and leave a stain.
const DROPS = 2;
const DROP_SIZE = 0.16;
const GRAVITY = 11;
const STAIN_LIFE = 2.6;
// The fangs: how long they take to shut, stay, and fade (s), and their height (m).
const JAW_SHUT = 0.13;
const JAW_HOLD = 0.2;
const JAW_FADE = 0.16;
const JAW_OPEN = 0.8;
const JAW_FRONT = 1.2;
// Each fang of the upper row: across (m), size (m), and which way it bends. The lower row is smaller.
const FANGS = [
  { x: -0.4, size: 0.85, bend: 1 },
  { x: -0.12, size: 0.42, bend: 1 },
  { x: 0.12, size: 0.42, bend: -1 },
  { x: 0.4, size: 0.85, bend: -1 },
];
const LOWER = 0.72;
// The bleeds drunk: ribbons back to the Blade, one after the other.
const DRINK = { run: 0.3, every: 0.07, width: 0.34, arc: 0.7 };
// A bleed gone this long ago (s) still counts for the bite that drank it (the state may come before the event).
const DRUNK_FOR = 0.6;
// The flock: bats, wing half-span (m), how wide it flies; it bursts out and closes in over these times (s).
const BATS = 26;
const BAT_SIZE = 0.42;
const FLOCK_SPREAD = 1.05;
const FLOCK_IN = 0.15;
const FLOCK_OUT = 0.3;
const FLOCK_HEIGHT = 1.15;
// The red moon: how high it rises, its size (m), its rise, stay and fade (s); the ring at her feet.
const MOON_RISE = 0.45;
const MOON_HOLD = 0.75;
const MOON_FADE = 0.4;
const MOON_HEIGHT = 3;
const MOON_SIZE = 2.4;
const RING_SIZE = 2.5;
// Her blows under the moon: at most one ribbon back every so often (s).
const LEECH_EVERY = 0.25;

// The Stalk: how big a pool is (m), how long it opens, stays and closes (s); how long she runs between the two.
const POOL_SIZE = 2.3;
const POOL_IN = 0.09;
const POOL_HOLD = 0.2;
const POOL_FADE = 0.3;
const STALK_RUN = 0.13;
// The Blood Pact: the ribbon to the prey; how long her own gash shows (s).
const PACT = { run: 0.17, width: 0.5, arc: 0.6 };
const PACT_CUT = 0.45;
// The open wound: its size (m), its slant (across that of the gashes), how often it drips (s).
const WOUND_SIZE = 1.2;
const WOUND_TILT = -0.55;
const WOUND_DRIP = 0.35;
// It opens as the blade gets there (s after the server says so), under the gashes (m): they must still be counted.
const WOUND_WAIT = 0.32;
const WOUND_LOW = -0.36;
// The Call of Blood: the blood runs out to her hand, hauls, then falls (s); the cord's thickness (m).
const CALL = { out: 0.2, haul: 0.42, fade: 0.12, width: 0.75 };
const POOL_LIGHT = { radius: 3, intensity: 0.35 };
const CORD_LIGHT = { radius: 3, intensity: 0.4 };

const GASH_LIGHT = { radius: 2, intensity: 0.12 };
const MOON_LIGHT = { radius: 5, intensity: 0.65 };
const RING_LIGHT = { radius: 2.6, intensity: 0.3 };
const FLOCK_LIGHT = { radius: 3.5, intensity: 0.5 };
const JAW_LIGHT = { radius: 3.5, intensity: 0.5 };

interface Follow {
  actor: BloodActor;
  // Bleeds on it (all sources), when each gash opened, the last flare; how many it had, and until when it counts.
  bleeds: number;
  opened: number[];
  flared: number;
  had: number;
  hadAt: number;
  // The Blade's own: her flock, her moon (its age; -1: none), her ring (0 to 1), the last ribbon back.
  flock: Flock | null;
  hidden: CharacterInstance | null;
  moon: boolean;
  moonAge: number;
  ring: number;
  leechAt: number;
  // The flock is out (false: closing in).
  scattered: boolean;
  // Her Open Wound on it (0 to 1), and its last drip; when a Blade cut herself for the Pact.
  wound: number;
  woundedAt: number;
  dripAt: number;
  cutAt: number;
}

interface Flock {
  mesh: Mesh;
  material: ShaderMaterial;
  open: number;
}

interface Particle {
  alive: boolean;
  shape: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  age: number;
  seed: number;
}

interface Pool {
  x: number;
  z: number;
  age: number;
  seed: number;
}

interface Cord {
  source: BloodActor;
  target: BloodActor;
  age: number;
}

interface Jaw {
  target: TransformNode;
  actor: BloodActor;
  age: number;
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

// How open a pool is at this age (0 to 1).
const poolOpen = (age: number) => (age < POOL_IN + POOL_HOLD ? smooth(age / POOL_IN) : 1 - smooth((age - POOL_IN - POOL_HOLD) / POOL_FADE));

export class BloodFx {
  private follows = new Map<string, Follow>();
  private particles: Particle[] = [];
  private jaws: Jaw[] = [];
  private pools: Pool[] = [];
  private cords: Cord[] = [];
  private flocks: Flock[] = [];
  // opens: whom it wounds, called off if the umbrellas stop it.
  private delayed: { at: number; run: () => void; opens?: BloodActor }[] = [];
  private sprites: SpriteLayer;
  private time = 0;
  private seen = new Set<string>();

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private heightAt: (x: number, z: number) => number,
    private edges: Color3[],
  ) {
    this.sprites = new SpriteLayer(scene, "blood", "bloodSprite", BLOOD, SPRITES_MAX);
  }

  // --- What happens in the fight ---

  onAbility(abilityId: string, caster: BloodActor | undefined, target?: BloodActor) {
    if (!caster) return;
    if (abilityId === "stalk") return this.stalk(caster);
    if (abilityId === "bloodPact" && target) return this.pact(caster, target);
    if (abilityId === "bloodCall" && target) return void this.cords.push({ source: caster, target, age: 0 });
    if (abilityId !== "bloodMoon") return;
    const follow = this.followOf(caster);
    follow.moonAge = 0;
  }

  onCombat(event: CombatEvent, source: BloodActor | undefined, target: BloodActor | undefined) {
    if (event.kind === "parried" && target) return this.stopped(event.abilityId, source, target);
    // (The price of the Pact: its blood is already drawn, see pact.)
    if (event.kind !== "damage" || !target || (source === target && event.abilityId === "bloodPact")) return;
    if (event.dot && getAbility(event.abilityId)?.effects.some((e) => e.type === "bleed" || e.type === "batSwarm")) this.tick(target);
    if (event.abilityId === "bite" && source) this.bite(source, target);
    else if (source && source !== target && this.follows.get(source.sessionId)?.moon) this.leech(source, target);
  }

  // The umbrellas stopped it (said just after the ability itself): nothing comes out of the target, nothing opens on it.
  private stopped(abilityId: string, source: BloodActor | undefined, target: BloodActor) {
    if (abilityId === "bloodCall") this.cords = this.cords.filter((cord) => cord.source !== source || cord.target !== target);
    if (abilityId === "bloodPact") this.delayed = this.delayed.filter((due) => due.opens !== target);
  }

  // (Said before she is seen there: her place is still the one she leaves.)
  private stalk(caster: BloodActor) {
    const from = caster.root.getAbsolutePosition().clone();
    this.pool(from);
    const low = new Vector3(from.x, this.heightAt(from.x, from.z) + 0.25, from.z);
    const at = new Vector3();
    const heels = () => {
      if (caster.root.isDisposed()) return null;
      const p = caster.root.getAbsolutePosition();
      return at.set(p.x, this.heightAt(p.x, p.z) + 0.25, p.z);
    };
    // (Once she is there: the next state tells it.)
    this.delayed.push({
      at: this.time + 0.06,
      run: () => {
        const to = heels();
        if (to) this.bolts.streak(BLOOD_PALETTE, low, to, STALK_RUN, { width: 0.6, tail: 0.9, fade: 0.2, light: false, follow: heels });
      },
    });
    this.delayed.push({
      at: this.time + 0.06 + STALK_RUN,
      run: () => {
        if (caster.root.isDisposed()) return;
        const p = caster.root.getAbsolutePosition();
        this.pool(p);
        this.bolts.burst(BLOOD_PALETTE, new Vector3(p.x, p.y + BODY_CENTER * 0.7, p.z), Vector3.Up(), 0.7);
      },
    });
  }

  private pool(at: Vector3) {
    this.pools.push({ x: at.x, z: at.z, age: 0, seed: Math.random() * 6.28 });
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2 + Math.random() * 0.5;
      const out = 0.5 + Math.random() * 0.3;
      this.spawn(DROP, at.x + Math.sin(angle) * out, at.y + 0.1, at.z + Math.cos(angle) * out, Math.sin(angle) * 1.2, 2.6 + Math.random() * 1.8, Math.cos(angle) * 1.2, DROP_SIZE * (0.8 + Math.random() * 0.7));
    }
  }

  private pact(source: BloodActor, target: BloodActor) {
    const follow = this.followOf(source);
    follow.cutAt = this.time;
    this.tick(source);
    this.delayed.push({ at: this.time + 0.05, run: () => this.ribbonBack(target, source, PACT.width, PACT.arc, PACT.run, false) });
    this.delayed.push({
      at: this.time + 0.05 + PACT.run,
      opens: target,
      run: () => {
        if (target.root.isDisposed() || source.root.isDisposed()) return;
        const p = target.root.getAbsolutePosition();
        this.bolts.burst(BLOOD_PALETTE, new Vector3(p.x, p.y + BODY_CENTER, p.z), p.subtract(source.root.getAbsolutePosition()).normalize(), 0.5);
      },
    });
  }

  // A tick of the bleeds: the gashes flare, drops fall.
  private tick(target: BloodActor) {
    const follow = this.followOf(target);
    follow.flared = this.time;
    const p = target.root.getAbsolutePosition();
    const drops = DROPS * Math.max(1, Math.min(GASHES_MAX, follow.bleeds));
    for (let i = 0; i < drops; i++) {
      const across = (Math.random() - 0.5) * 0.5;
      this.spawn(
        DROP,
        p.x + this.sprites.right.x * across + this.sprites.back.x * DROP_FRONT,
        this.chestY(target) - 0.1 + Math.random() * 0.25,
        p.z + this.sprites.right.z * across + this.sprites.back.z * DROP_FRONT,
        this.sprites.right.x * across * 3 + this.sprites.back.x * Math.random(),
        0.6 + Math.random() * 1.4,
        this.sprites.right.z * across * 3 + this.sprites.back.z * Math.random(),
        DROP_SIZE * (0.8 + Math.random() * 0.6),
      );
    }
  }

  private bite(source: BloodActor, target: BloodActor) {
    this.jaws.push({ target: target.root, actor: target, age: 0 });
    const follow = this.followOf(target);
    const count = Math.max(1, Math.min(GASHES_MAX, follow.bleeds || (this.time - follow.hadAt < DRUNK_FOR ? follow.had : 1)));
    for (let i = 0; i < count; i++) {
      this.delayed.push({ at: this.time + JAW_SHUT + i * DRINK.every, run: () => this.ribbonBack(source, target, DRINK.width, DRINK.arc + i * 0.25) });
    }
  }

  private leech(source: BloodActor, target: BloodActor) {
    const follow = this.followOf(source);
    if (this.time - follow.leechAt < LEECH_EVERY) return;
    follow.leechAt = this.time;
    this.ribbonBack(source, target, DRINK.width * 0.55, 0.4);
  }

  // A red ribbon from one (the prey) to the other (the Blade), wherever it goes meanwhile.
  private ribbonBack(source: BloodActor, target: BloodActor, width: number, arc: number, run = DRINK.run, light = true) {
    if (source.root.isDisposed() || target.root.isDisposed()) return;
    const from = target.root.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
    const at = new Vector3();
    const chest = () => (source.root.isDisposed() ? null : at.copyFrom(source.root.getAbsolutePosition()).addInPlaceFromFloats(0, BODY_CENTER, 0));
    this.bolts.streak(BLOOD_PALETTE, from, chest()!, run, { width, tail: 0.8, fade: 0.18, arc, light, follow: chest });
  }

  // --- Each frame ---

  update(dt: number, actors: Iterable<BloodActor>) {
    this.time += dt;
    this.sprites.begin();
    for (let i = this.delayed.length - 1; i >= 0; i--) {
      if (this.delayed[i].at > this.time) continue;
      const [due] = this.delayed.splice(i, 1);
      due.run();
    }
    this.seen.clear();
    for (const actor of actors) {
      this.seen.add(actor.sessionId);
      let bleeds = 0;
      let scattered = false;
      let moon = false;
      let wounded = false;
      if (actor.isAlive) {
        for (const effect of actor.state.effects) {
          if (effect.kind === "bleeding") bleeds += Math.max(1, effect.value);
          else if (effect.kind === "batSwarm") scattered = true;
          else if (effect.kind === "bloodMoon") moon = true;
          else if (effect.kind === "openWound") wounded = true;
        }
      }
      let follow = this.follows.get(actor.sessionId);
      if (!follow) {
        if (!bleeds && !scattered && !moon && !wounded) continue;
        follow = this.followOf(actor);
      }
      follow.actor = actor;
      this.updateBleeds(follow, bleeds);
      this.updateWound(follow, wounded, dt);
      this.updateFlock(follow, scattered, dt);
      this.updateMoon(follow, moon, dt);
    }
    for (const [id, follow] of this.follows) {
      if (this.seen.has(id)) continue;
      this.drop(follow);
      this.follows.delete(id);
    }
    this.updateParticles(dt);
    this.updateJaws(dt);
    this.updatePools(dt);
    this.updateCords(dt);
    this.sprites.flush(this.time);
  }

  lights(out: SpellLight[]) {
    for (const follow of this.follows.values()) {
      const p = follow.actor.root.getAbsolutePosition();
      if (follow.bleeds && !follow.hidden) {
        const flare = Math.max(0, 1 - (this.time - follow.flared) / GASH_FLARE);
        out.push({ x: p.x, y: p.y + BODY_CENTER, z: p.z, radius: GASH_LIGHT.radius, intensity: GASH_LIGHT.intensity * Math.min(GASHES_MAX, follow.bleeds) * (0.7 + flare), color: BLOOD });
      }
      const moon = this.moonShown(follow);
      if (moon > 0) out.push({ x: p.x, y: p.y + MOON_HEIGHT * 0.6, z: p.z, radius: MOON_LIGHT.radius, intensity: MOON_LIGHT.intensity * moon, color: BLOOD });
      else if (follow.ring > 0) out.push({ x: p.x, y: p.y + 0.3, z: p.z, radius: RING_LIGHT.radius, intensity: RING_LIGHT.intensity * follow.ring, color: BLOOD });
      if (follow.flock) out.push({ x: p.x, y: p.y + FLOCK_HEIGHT, z: p.z, radius: FLOCK_LIGHT.radius, intensity: FLOCK_LIGHT.intensity * follow.flock.open, color: this.edges[follow.actor.camp] ?? BLOOD });
    }
    for (const pool of this.pools) out.push({ x: pool.x, y: this.heightAt(pool.x, pool.z) + 0.4, z: pool.z, radius: POOL_LIGHT.radius, intensity: POOL_LIGHT.intensity * poolOpen(pool.age), color: BLOOD });
    for (const { source, target } of this.cords) {
      if (source.root.isDisposed() || target.root.isDisposed()) continue;
      const p = Vector3.Center(source.root.getAbsolutePosition(), target.root.getAbsolutePosition());
      out.push({ x: p.x, y: p.y + BODY_CENTER, z: p.z, radius: CORD_LIGHT.radius, intensity: CORD_LIGHT.intensity, color: BLOOD });
    }
    for (const jaw of this.jaws) {
      if (jaw.age < JAW_SHUT || jaw.target.isDisposed()) continue;
      const p = jaw.target.getAbsolutePosition();
      const fade = 1 - (jaw.age - JAW_SHUT) / (JAW_HOLD + JAW_FADE);
      out.push({ x: p.x, y: p.y + BODY_CENTER, z: p.z, radius: JAW_LIGHT.radius, intensity: JAW_LIGHT.intensity * fade, color: BLOOD });
    }
  }

  clear() {
    for (const follow of this.follows.values()) this.drop(follow);
    this.follows.clear();
    for (const particle of this.particles) particle.alive = false;
    this.jaws = [];
    this.pools = [];
    this.cords = [];
    this.delayed = [];
    this.sprites.clear();
  }

  dispose() {
    this.clear();
    for (const flock of this.flocks) {
      flock.mesh.dispose();
      flock.material.dispose();
    }
    this.flocks = [];
    this.sprites.dispose();
  }

  // --- Bleeding ---

  // Height of its chest now (a rider's is above its mount).
  private chestY(actor: BloodActor): number {
    const bone = actor.character?.bones.get("spine_03");
    return bone && !bone.isDisposed() ? bone.getAbsolutePosition().y : actor.root.getAbsolutePosition().y + BODY_CENTER;
  }

  private updateBleeds(follow: Follow, bleeds: number) {
    if (bleeds < follow.bleeds) {
      follow.had = follow.bleeds;
      follow.hadAt = this.time;
    }
    while (follow.opened.length > Math.min(GASHES_MAX, bleeds)) follow.opened.pop();
    while (follow.opened.length < Math.min(GASHES_MAX, bleeds)) follow.opened.push(this.time);
    follow.bleeds = bleeds;
    if (!follow.opened.length || follow.hidden) return;
    const p = follow.actor.root.getAbsolutePosition();
    const flare = Math.max(0, 1 - (this.time - follow.flared) / GASH_FLARE);
    const n = follow.opened.length;
    const chest = this.chestY(follow.actor);
    // Side by side across the chest, all slanting the same way, as claws would leave.
    const cos = Math.cos(GASH_TILT);
    const sin = Math.sin(GASH_TILT);
    for (let i = 0; i < n; i++) {
      const open = smooth((this.time - follow.opened[i]) / GASH_OPEN);
      const off = (i - (n - 1) / 2) * GASH_GAP;
      const x = -sin * off;
      const y = cos * off;
      const heat = Math.max(flare, 1 - (this.time - follow.opened[i]) / 0.35, 0);
      const size = GASH_SIZE * (i === 1 || n === 1 ? 1 : 0.86) * (1 + 0.12 * flare);
      this.sprites.facing(
        GASH,
        p.x + this.sprites.right.x * x + this.sprites.up.x * y + this.sprites.back.x * GASH_FRONT,
        chest + this.sprites.right.y * x + this.sprites.up.y * y + this.sprites.back.y * GASH_FRONT,
        p.z + this.sprites.right.z * x + this.sprites.up.z * y + this.sprites.back.z * GASH_FRONT,
        size * open,
        size * 0.5,
        GASH_TILT,
        1,
        heat,
        i,
      );
    }
  }

  // The great wound, across the gashes and a little before them; under it, her own cut as she pays for the Pact.
  private updateWound(follow: Follow, wounded: boolean, dt: number) {
    if (!wounded) follow.woundedAt = -1;
    else if (follow.woundedAt < 0) follow.woundedAt = this.time;
    wounded &&= this.time - follow.woundedAt >= WOUND_WAIT;
    follow.wound = Math.min(1, Math.max(0, follow.wound + (wounded ? dt / 0.12 : -dt / 0.25)));
    if (follow.hidden) return;
    const p = follow.actor.root.getAbsolutePosition();
    const { right, up, back } = this.sprites;
    const front = GASH_FRONT + 0.1;
    const chest = this.chestY(follow.actor);
    const cut = 1 - (this.time - follow.cutAt) / PACT_CUT;
    if (cut > 0) {
      this.sprites.facing(GASH, p.x + back.x * front, chest + back.y * front, p.z + back.z * front, GASH_SIZE * 1.3 * smooth((1 - cut) / 0.2), GASH_SIZE * 0.6, GASH_TILT, Math.min(1, cut * 3), cut, 0);
    }
    if (follow.wound <= 0) return;
    const beat = 0.5 + 0.5 * Math.sin(this.time * 7);
    const size = WOUND_SIZE * smooth(follow.wound);
    this.sprites.facing(WOUND, p.x + up.x * WOUND_LOW + back.x * front, chest + up.y * WOUND_LOW + back.y * front, p.z + up.z * WOUND_LOW + back.z * front, size, size * 0.42 * (1 + 0.1 * beat), WOUND_TILT, smooth(follow.wound), beat, 0);
    if (!wounded || this.time - follow.dripAt < WOUND_DRIP) return;
    follow.dripAt = this.time;
    const across = (Math.random() - 0.5) * 0.7;
    this.spawn(DROP, p.x + right.x * across + back.x * front, chest - 0.2, p.z + right.z * across + back.z * front, 0, 0, 0, DROP_SIZE * 1.5);
  }

  private updatePools(dt: number) {
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const pool = this.pools[i];
      pool.age += dt;
      const open = poolOpen(pool.age);
      if (pool.age > POOL_IN && open <= 0) {
        this.pools.splice(i, 1);
        continue;
      }
      this.sprites.flat(POOL, pool.x, this.heightAt(pool.x, pool.z) + 0.05, pool.z, POOL_SIZE * (0.35 + 0.65 * open), 0, Math.min(1, open * 1.6), 0, pool.seed);
    }
  }

  // From the prey's chest to her hand: one square stretched along the line, as the camera sees it.
  private updateCords(dt: number) {
    for (let i = this.cords.length - 1; i >= 0; i--) {
      const cord = this.cords[i];
      const { source, target } = cord;
      cord.age += dt;
      const life = CALL.out + CALL.haul + CALL.fade;
      if (cord.age >= life || !source.isAlive || !target.isAlive || source.root.isDisposed() || target.root.isDisposed()) {
        this.cords.splice(i, 1);
        continue;
      }
      const { right, up, back } = this.sprites;
      const from = target.root.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
      const hand = source.handPosition?.(new Vector3()) ?? source.root.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
      // It runs out of the prey first.
      const to = Vector3.Lerp(from, hand, smooth(cord.age / CALL.out));
      const line = to.subtract(from);
      const x = Vector3.Dot(line, right);
      const y = Vector3.Dot(line, up);
      const length = Math.hypot(x, y);
      if (length < 0.05) continue;
      const alpha = 1 - smooth((cord.age - CALL.out - CALL.haul) / CALL.fade);
      const middle = Vector3.Center(from, to);
      this.sprites.facing(CORD, middle.x + back.x * 0.3, middle.y + back.y * 0.3, middle.z + back.z * 0.3, length, CALL.width, Math.atan2(y, x), alpha, 0, Math.max(0.5, length / 3));
    }
  }

  // --- The Blade's own ---

  private updateFlock(follow: Follow, scattered: boolean, dt: number) {
    const p = follow.actor.root.getAbsolutePosition();
    if (scattered !== follow.scattered) {
      follow.scattered = scattered;
      // Leaving her body, or closing into it: a burst of her camp's red.
      if (follow.actor.isAlive) this.bolts.burst(BLOOD_PALETTE, new Vector3(p.x, p.y + BODY_CENTER, p.z), Vector3.Up(), 1.1);
      if (scattered) this.hide(follow);
      else this.show(follow);
    }
    // (Another character loaded meanwhile.)
    if (scattered && follow.hidden !== follow.actor.character) this.hide(follow);
    if (scattered && !follow.flock) follow.flock = this.takeFlock(follow.actor.camp);
    const flock = follow.flock;
    if (!flock) return;
    flock.open = Math.min(1, Math.max(0, flock.open + (scattered ? dt / FLOCK_IN : -dt / FLOCK_OUT)));
    if (!scattered && flock.open <= 0) {
      flock.mesh.setEnabled(false);
      follow.flock = null;
      return;
    }
    const open = smooth(flock.open);
    flock.mesh.position.set(p.x, p.y + FLOCK_HEIGHT, p.z);
    flock.material.setVector3("center", flock.mesh.position);
    flock.material.setFloat("time", this.time);
    // Closing in, they fly off and vanish rather than shrink into her: she must be seen again at once.
    flock.material.setFloat("spread", scattered ? FLOCK_SPREAD * open : FLOCK_SPREAD * (1 + 1.2 * (1 - open)));
    flock.material.setFloat("size", BAT_SIZE * (scattered ? 0.4 + 0.6 * open : open));
  }

  private hide(follow: Follow) {
    this.show(follow);
    follow.hidden = follow.actor.character;
    if (follow.hidden && !follow.hidden.root.isDisposed()) follow.hidden.root.setEnabled(false);
  }

  private show(follow: Follow) {
    if (follow.hidden && !follow.hidden.root.isDisposed()) follow.hidden.root.setEnabled(true);
    follow.hidden = null;
  }

  // How bright the rising moon is now (0: gone).
  private moonShown(follow: Follow): number {
    const age = follow.moonAge;
    if (age < 0) return 0;
    return age < MOON_RISE + MOON_HOLD ? smooth(age / (MOON_RISE * 0.6)) : 1 - smooth((age - MOON_RISE - MOON_HOLD) / MOON_FADE);
  }

  private updateMoon(follow: Follow, moon: boolean, dt: number) {
    follow.moon = moon;
    follow.ring = Math.min(1, Math.max(0, follow.ring + (moon ? dt / 0.3 : -dt / 0.3)));
    const p = follow.actor.root.getAbsolutePosition();
    if (follow.ring > 0) {
      const size = RING_SIZE * (0.6 + 0.4 * smooth(follow.ring)) * (1 + 0.03 * Math.sin(this.time * 5));
      this.sprites.flat(RING, p.x, this.heightAt(p.x, p.z) + 0.05, p.z, size, this.time * 0.5, smooth(follow.ring), 0, 0);
    }
    if (follow.moonAge < 0) return;
    follow.moonAge += dt;
    if (follow.moonAge >= MOON_RISE + MOON_HOLD + MOON_FADE || !follow.actor.isAlive) {
      follow.moonAge = -1;
      return;
    }
    const rise = 1 - Math.pow(1 - Math.min(1, follow.moonAge / MOON_RISE), 3);
    const shown = this.moonShown(follow);
    // Behind her, seen from the camera.
    this.sprites.facing(MOON, p.x - this.sprites.back.x * 0.6, p.y + 0.8 + (MOON_HEIGHT - 0.8) * rise, p.z - this.sprites.back.z * 0.6, MOON_SIZE * (0.5 + 0.5 * rise), MOON_SIZE * (0.5 + 0.5 * rise), 0, shown, 0, 0);
  }

  // --- Drops, stains, fangs ---

  private spawn(shape: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number) {
    let particle = this.particles.find((one) => !one.alive);
    if (!particle) {
      if (this.particles.length >= SPRITES_MAX / 2) return;
      particle = { alive: true, shape, x, y, z, vx, vy, vz, size, age: 0, seed: 0 };
      this.particles.push(particle);
    }
    particle.alive = true;
    particle.shape = shape;
    particle.x = x;
    particle.y = y;
    particle.z = z;
    particle.vx = vx;
    particle.vy = vy;
    particle.vz = vz;
    particle.size = size;
    particle.age = 0;
    particle.seed = Math.random() * 6.28;
  }

  private updateParticles(dt: number) {
    for (const drop of this.particles) {
      if (!drop.alive) continue;
      drop.age += dt;
      if (drop.shape === STAIN) {
        if (drop.age >= STAIN_LIFE) {
          drop.alive = false;
          continue;
        }
        const spread = 0.5 + 0.5 * smooth(drop.age / 0.12);
        this.sprites.flat(STAIN, drop.x, drop.y, drop.z, drop.size * spread, drop.seed, 0.85 * (1 - smooth((drop.age - STAIN_LIFE * 0.4) / (STAIN_LIFE * 0.6))), 0, drop.seed);
        continue;
      }
      drop.vy -= GRAVITY * dt;
      drop.x += drop.vx * dt;
      drop.y += drop.vy * dt;
      drop.z += drop.vz * dt;
      const ground = this.heightAt(drop.x, drop.z) + 0.03;
      if (drop.y <= ground) {
        drop.shape = STAIN;
        drop.age = 0;
        drop.y = ground;
        drop.size *= 2.6;
        continue;
      }
      this.sprites.facing(DROP, drop.x, drop.y, drop.z, drop.size, drop.size * 1.7, 0, 1, 0, 0);
    }
  }

  private updateJaws(dt: number) {
    for (let i = this.jaws.length - 1; i >= 0; i--) {
      const jaw = this.jaws[i];
      jaw.age += dt;
      if (jaw.target.isDisposed() || jaw.age >= JAW_SHUT + JAW_HOLD + JAW_FADE) {
        this.jaws.splice(i, 1);
        continue;
      }
      const p = jaw.target.getAbsolutePosition();
      const shut = Math.min(1, jaw.age / JAW_SHUT);
      const gap = JAW_OPEN * (1 - shut * shut);
      const alpha = Math.min(1, jaw.age / 0.04) * (1 - smooth((jaw.age - JAW_SHUT - JAW_HOLD) / JAW_FADE));
      const cx = p.x + this.sprites.back.x * JAW_FRONT;
      const cy = this.chestY(jaw.actor) + 0.1 + this.sprites.back.y * JAW_FRONT;
      const cz = p.z + this.sprites.back.z * JAW_FRONT;
      for (const fang of FANGS) {
        for (let row = 1; row >= -1; row -= 2) {
          const size = row > 0 ? fang.size : fang.size * LOWER;
          // The two rows cross a little once shut (the lower one between the teeth of the upper).
          const x = row > 0 ? fang.x : fang.x * 0.62;
          const y = row * (gap + size * 0.36);
          this.sprites.facing(FANG, cx + this.sprites.right.x * x + this.sprites.up.x * y, cy + this.sprites.right.y * x + this.sprites.up.y * y, cz + this.sprites.right.z * x + this.sprites.up.z * y, size * 0.55, size * row, 0, alpha, 0, fang.bend);
        }
      }
    }
  }

  // --- The flock ---

  rehearse(): Rehearsal {
    const { mesh } = this.takeFlock(0);
    return { meshes: [mesh], done: () => mesh.setEnabled(false) };
  }

  private takeFlock(camp: number): Flock {
    let flock = this.flocks.find((one) => !one.mesh.isEnabled(false));
    if (!flock) {
      const mesh = batMesh(this.scene);
      const material = new ShaderMaterial("blood-bats", this.scene, { vertex: "bloodBats", fragment: "bloodBats" }, {
        attributes: ["position", "bat"],
        uniforms: ["viewProjection", "center", "time", "spread", "size", "color", "edge"],
      });
      material.backFaceCulling = false;
      material.setColor3("color", BLOOD);
      mesh.material = material;
      flock = { mesh, material, open: 0 };
      this.flocks.push(flock);
    }
    flock.open = 0;
    flock.material.setColor3("edge", this.edges[camp] ?? BLOOD);
    flock.mesh.setEnabled(true);
    return flock;
  }

  private followOf(actor: BloodActor): Follow {
    let follow = this.follows.get(actor.sessionId);
    if (!follow) {
      follow = { actor, bleeds: 0, opened: [], flared: -10, had: 0, hadAt: -10, flock: null, hidden: null, moon: false, moonAge: -1, ring: 0, leechAt: -10, scattered: false, wound: 0, woundedAt: -1, dripAt: -10, cutAt: -10 };
      this.follows.set(actor.sessionId, follow);
    }
    return follow;
  }

  private drop(follow: Follow) {
    this.show(follow);
    follow.flock?.mesh.setEnabled(false);
    follow.flock = null;
  }
}

// One bat: a body and two scalloped wings, flat, one meter from the body to a wing tip, flying towards +z. Each wing is
// a fan from the shoulder: rim 0 there, 1 along the outline.
const WING: [number, number][] = [
  [0.1, 0.16],
  [0.42, 0.34],
  [1, 0.12],
  [0.84, -0.2],
  [0.6, -0.1],
  [0.46, -0.36],
  [0.26, -0.18],
  [0.08, -0.34],
];
const BODY: [number, number][] = [
  [0, 0.26],
  [0.05, 0.36],
  [0.11, 0.2],
  [0.09, -0.18],
  [0, -0.36],
  [-0.09, -0.18],
  [-0.11, 0.2],
  [-0.05, 0.36],
];

function batMesh(scene: Scene): Mesh {
  const positions: number[] = [];
  const bat: number[] = [];
  const indices: number[] = [];
  const fan = (points: [number, number][], center: [number, number], y: number, side: number, rim: number, seed: number, rank: number) => {
    const first = positions.length / 3;
    positions.push(center[0], y, center[1]);
    bat.push(side, 0, seed, rank);
    for (const [x, z] of points) {
      positions.push(x * (side || 1), y, z);
      bat.push(side, rim, seed, rank);
    }
    for (let i = 1; i < points.length; i++) indices.push(first, first + i, first + i + 1);
    if (!side) indices.push(first, first + points.length, first + 1);
  };
  for (let i = 0; i < BATS; i++) {
    const seed = (i * 0.61803) % 1;
    const rank = (i % 2) as number;
    for (const side of [1, -1]) fan(WING, [0, 0], 0, side, 1, seed, rank);
    fan(BODY, [0, 0], 0.03, 0, 0.5, seed, rank);
  }
  const mesh = new Mesh("blood-bats", scene);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.setVerticesData("bat", bat, false, 4);
  mesh.isPickable = false;
  // Placed by its shader.
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.setEnabled(false);
  return mesh;
}
