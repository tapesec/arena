import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { terrainHeight, type CombatEvent } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import type { CharacterInstance } from "./characterAssets";
import { BODY_CENTER } from "./codeVisuals";
import type { FxMark, FxMarks } from "./fxMarks";
import { BLOOD, BLOOD_PALETTE } from "./bloodFx";
import { SUN, SUN_PALETTE } from "./dawnFx";
import { GLOVES, GLOVES_PALETTE } from "./gloveFx";
import type { SpellLight } from "./spellLights";
import type { Rehearsal } from "./rehearsal";

// The melee of the Guardian and of the Blade in the style of the casters' bolt (direction-artistique-sorts.md), decided
// on 2026-12-20 (the Blade on 2026-12-24):
//
// - each weapon leaves a trail: a flat ribbon swept by the blade itself (from near the grip to the tip), drawn only
//   where the blade moves fast, so every swing of every animation has its own (basic attack, Power Strike, the blow
//   at the end of the Charge) without tuning; flat tones: a white heart along the edge, steel, and the color of the
//   striker's camp at the back (the Blade's poisoned blows: green instead of steel);
// - the impact comes when the blade (or the shield) really reaches the target, at the point of contact: the star and
//   the puffs of the bolt, in steel; a ring on the ground and a short freeze of both bodies (hit-stop) for the heavy
//   blows;
// - Shield Bash: the face of the shield flares and an upright ring bursts from it towards the target;
// - Charge: a ribbon along the ground behind the Guardian as it runs, and the heaviest impact on arrival.
// - the Blade's Kick: its foot lands, with an upright ring.
// Each gives off its light.

// The abilities it draws whole (SpellEffects.play leaves them out).
export const MELEE_SPELLS = new Set(["powerStrike", "shieldBash", "charge", "chargeImpact", "backstab", "flankStrike", "poisonBlade", "gangrene", "armorBreak", "kick", "lacerate", "bite", "openWound", "thrust", "sunstroke", "batteringRam"]);
// The classes whose weapon leaves a trail.
const MELEE_CLASSES = new Set(["gardien", "lame"]);
// The basic attack's id in the combat events.
const AUTO_ATTACK = "auto";

// Steel (the heart of the trail, the star and the puffs: BoltFx's palette "acier"), and the colors of the camps (their
// banners and circles in the game: the gold of Dawn, the violet of Dusk) at the edge.
export const STEEL = new Color3(1, 0.93, 0.8);
export const CAMP_EDGES = [Color3.FromHexString("#ffc845"), Color3.FromHexString("#a874ff")];
const PALETTE = "acier";
// The poison of the Blade, in place of the steel, and its palette in BoltFx.
export const VENOM = new Color3(0.5, 0.95, 0.2);
type Tone = "steel" | "venom" | "blood" | "sun" | "gloves";
const TONES: Record<Tone, { color: Color3; palette: string }> = {
  steel: { color: STEEL, palette: PALETTE },
  venom: { color: VENOM, palette: "venin" },
  blood: { color: BLOOD, palette: BLOOD_PALETTE },
  sun: { color: SUN, palette: SUN_PALETTE },
  gloves: { color: GLOVES, palette: GLOVES_PALETTE },
};

// What it needs of a character (PlayerVisual).
export interface MeleeActor {
  sessionId: string;
  root: TransformNode;
  isAlive: boolean;
  camp: number;
  character: CharacterInstance | null;
  state: { classId: string; charging: boolean };
  // Freezes its animation for a moment (a heavy blow lands).
  hitStop?(seconds: number): void;
}

Effect.ShadersStore.meleeTrailVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute float strength;
uniform mat4 viewProjection;
varying vec2 vUV;
varying float vStrength;
void main() {
  vUV = uv;
  vStrength = strength;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;
// across (uv.x): 0 at the back of the trail, 1 at its edge (the tip of the blade; centered: 1 in the middle of a
// ribbon on the ground); along (uv.y): 0 the newest, 1 the oldest.
Effect.ShadersStore.meleeTrailFragmentShader = `
precision highp float;
varying vec2 vUV;
varying float vStrength;
uniform vec3 color;
uniform vec3 edge;
uniform float centered;
void main() {
  float across = mix(vUV.x, 1.0 - abs(vUV.x * 2.0 - 1.0), centered);
  float along = vUV.y;
  float fade = vStrength * pow(1.0 - along, 1.3);
  vec3 tone;
  float alpha;
  if (across > 0.8 + along * 0.15) {
    tone = mix(color, vec3(1.0), 0.85);
    alpha = fade;
  } else if (across > 0.45) {
    tone = color;
    alpha = fade * 0.8;
  } else {
    tone = edge;
    alpha = fade * smoothstep(0.0, 0.45, across) * 0.75;
  }
  gl_FragColor = vec4(tone, alpha);
}`;

type HitKind = "auto" | "heavy" | "ram" | "bash" | "charge" | "stab" | "poison" | "gangrene" | "kick" | "lacerate" | "bite" | "wound" | "thrust" | "sunstroke";

interface HitLook {
  burst: number;
  ring: number;
  light: { radius: number; intensity: number };
  stop: number;
  // Drawn in another tone than the steel.
  tone?: Tone;
  // An upright ring bursts from it towards the target.
  upright?: boolean;
  // The gesture draws back first, fast too: it cannot land before this (s).
  from?: number;
  // At the latest, instead of HIT_WAIT (s): a slow gesture.
  wait?: number;
}
// How each blow lands: size of the star and puffs, diameter of the ring on the ground (0: none), its flash, and the
// freeze of both bodies (s).
const LOOKS: Record<HitKind, HitLook> = {
  auto: { burst: 0.75, ring: 0, light: { radius: 3.5, intensity: 0.9 }, stop: 0 },
  heavy: { burst: 1.4, ring: 3.2, light: { radius: 5, intensity: 1.8 }, stop: 0.06 },
  // The Guardian's golf swing: said as it lands (AbilityDef.release), the target flies off at once.
  ram: { burst: 1.9, ring: 3.6, light: { radius: 4.5, intensity: 0.8 }, stop: 0.08, upright: true, wait: 0.05 },
  bash: { burst: 1.1, ring: 0, light: { radius: 4.5, intensity: 1.6 }, stop: 0.07, upright: true },
  charge: { burst: 1.8, ring: 5, light: { radius: 6, intensity: 2.2 }, stop: 0.07 },
  stab: { burst: 1.2, ring: 0, light: { radius: 4, intensity: 1.1 }, stop: 0.05, from: 0.44, wait: 0.75 },
  poison: { burst: 1.2, ring: 0, light: { radius: 4, intensity: 0.8 }, stop: 0.05, tone: "venom", from: 0.36, wait: 0.75 },
  gangrene: { burst: 1.4, ring: 3.2, light: { radius: 4.5, intensity: 1 }, stop: 0.06, tone: "venom", from: 0.25, wait: 0.75 },
  // The Dusk Blade's: in blood. (The bite's fangs and ribbons are BloodFx's.)
  lacerate: { burst: 1.2, ring: 0, light: { radius: 3.5, intensity: 0.45 }, stop: 0.05, tone: "blood", from: 0.3, wait: 0.6 },
  bite: { burst: 0.8, ring: 3.2, light: { radius: 4, intensity: 0.5 }, stop: 0.07, tone: "blood" },
  wound: { burst: 1.6, ring: 3.2, light: { radius: 4, intensity: 0.5 }, stop: 0.07, tone: "blood", from: 0.2, wait: 0.6 },
  // The Dawn Blade's: in sunlight. (The streak of the thrust and the sun that bursts are DawnFx's.)
  thrust: { burst: 1, ring: 0, light: { radius: 3.5, intensity: 0.35 }, stop: 0.05, tone: "sun", upright: true, from: 0.2, wait: 0.3 },
  sunstroke: { burst: 1.3, ring: 3.6, light: { radius: 4, intensity: 0.35 }, stop: 0.07, tone: "sun", from: 0.15, wait: 0.5 },
  kick: { burst: 1, ring: 0, light: { radius: 4, intensity: 1 }, stop: 0.05, upright: true },
};
// The techniques struck with the weapon (or the foot), and how long their trail stays longer and fuller (s).
// blow: the part of the gesture that strikes (s), the only one with a trail: the run-up and the way back are fast too.
const TECHNIQUES: Record<string, { kind: HitKind; swing: number; blow?: { from: number; to: number; end: number } }> = {
  powerStrike: { kind: "heavy", swing: 0.9 },
  batteringRam: { kind: "ram", swing: 1, blow: { from: 0.27, to: 0.8, end: 1.25 } },
  backstab: { kind: "stab", swing: 0.9 },
  flankStrike: { kind: "stab", swing: 1.3 },
  poisonBlade: { kind: "poison", swing: 1.3 },
  // (A combo of several strikes.)
  gangrene: { kind: "gangrene", swing: 2.6 },
  armorBreak: { kind: "heavy", swing: 1.2 },
  kick: { kind: "kick", swing: 0 },
  lacerate: { kind: "lacerate", swing: 1 },
  bite: { kind: "bite", swing: 0.9 },
  openWound: { kind: "wound", swing: 1.1 },
  thrust: { kind: "thrust", swing: 0.7 },
  sunstroke: { kind: "sunstroke", swing: 0.9 },
};
// A blow that did not hurt (blocked, dodged, absorbed): a smaller star, no ring, no freeze.
const SOFT_HIT = 0.5;

// The weapon trail: seconds of blade it keeps (longer on a heavy blow), the speed of the tip (m/s) from which it
// shows and at which it is whole; at most this many samples.
const TRAIL_TIME = 0.12;
const HEAVY_TRAIL_TIME = 0.2;
const SPEED_MIN = 5;
const SPEED_FULL = 11;
const TRAIL_SAMPLES = 32;
// A basic attack lasts this long (s).
const AUTO_SWING = 0.9;
// Share of the blade from the grip where the trail starts.
const BLADE_START = 0.25;
const TRAIL_LIGHT = { radius: 2.5, intensity: 0.6 };
// Contact: the blade (or shield) within this distance of the target's body axis; or it passed closest and goes away;
// or, at the latest, this long after the server's event.
const CONTACT = 0.75;
const PASSED = 1.4;
const HIT_WAIT = { blade: 0.6, bash: 0.45 };
// Highest place of an impact on a body (m).
const BODY_TOP = 1.5;
// The foot of a Kick is up when it is this high above the ground (m).
const FOOT_UP = 0.5;
// What a left hand holds is a blade, not a shield, when it is this many times longer than wide.
const BLADE_SHAPE = 3;
// Impact in front of the target, on the striker's side (m), when it comes without contact.
const IMPACT_FRONT = 0.45;
// The swing has begun when the trail is this strong; the shield, when it came this much nearer (m).
const ARMED = 0.5;
const SHIELD_FORWARD = 0.05;
// Two outcomes of one blow (the weapon and Power Strike's extra damage, a shield broken) come within this time (s).
const SAME_BLOW = 0.1;
// Charge: seconds of run the ribbon on the ground keeps, its width and height, and its light.
const RUN_TIME = 0.35;
const RUN_WIDTH = 0.9;
const RUN_LIFT = 0.08;
const RUN_LIGHT = { radius: 3, intensity: 0.8 };
// Ring on the ground: its life (s). Shield flare: its size, its life (s), the upright ring's diameter and life.
const RING_LIFE = 0.45;
const FLARE_SIZE = 1.6;
const FLARE_LIFE = 0.22;
const BASH_RING = 2.2;
const BASH_RING_LIFE = 0.3;
const FLASH_TIME = 0.3;

interface Blade {
  node: TransformNode;
  // The hand that holds it: knocked out of it (DisarmFx), the blade strikes nothing.
  hand: TransformNode | null;
  // In the weapon's attach node: where the trail starts, and the tip.
  base: Vector3;
  tip: Vector3;
}

interface Weapons {
  // One, or one in each hand (the Blade).
  blades: Blade[];
  feet: TransformNode[];
  // The shield: its attach node, its middle in it, and its shape (see ShieldFrame).
  shield: { node: TransformNode; center: Vector3; frame: ShieldFrame } | null;
}

// The shape of a shield in its attach node: the axis across its face (its thinnest), the one along its height (its
// longest), its size along both (m), and its meshes.
export interface ShieldFrame {
  node: TransformNode;
  // The bone it hangs from when measured (a Riposte knocks it away from there).
  bone: TransformNode | null;
  center: Vector3;
  normal: Vector3;
  // Along its width, and its height.
  side: Vector3;
  up: Vector3;
  width: number;
  height: number;
  meshes: AbstractMesh[];
}

interface Sample {
  base: Vector3;
  tip: Vector3;
  time: number;
  strength: number;
}

// A ribbon of samples (the blade's sweep, or the run on the ground), its own mesh and material (its camp's edge).
interface Ribbon {
  mesh: Mesh;
  material: ShaderMaterial;
  positions: Float32Array;
  strengths: Float32Array;
}

interface Trail {
  samples: Sample[];
  ribbon: Ribbon;
  tipSpeed: number;
}

interface Swinger {
  actor: MeleeActor;
  // One for each blade.
  trails: Trail[];
  run: Sample[];
  ground: Ribbon | null;
  heavyUntil: number;
  // Its trail is of poison until then.
  // The tone of its trail, until heavyUntil.
  tone: Tone;
  // It strikes until then: a pair of long blades swings fast in a run too, without a trail.
  strikesUntil: number;
  // The part of its gesture that strikes, and the end of that gesture (see TECHNIQUES).
  blow: { from: number; to: number; end: number } | null;
  // Where the body was last frame: the speed of the tip is taken against it (running is not swinging).
  lastRoot: Vector3 | null;
  camp: number;
}

interface Pending {
  kind: HitKind;
  striker: MeleeActor;
  target: MeleeActor;
  age: number;
  hurt: boolean;
  closest: number;
  point: Vector3 | null;
  // Made double by the gloves of the shop: GloveFx draws how it lands.
  double: boolean;
  // The swing really began (the event comes as the gesture starts: the weapon is still at rest, or drawn back).
  armed: boolean;
  start: number;
}

interface Ring {
  mark: FxMark;
  age: number;
  life: number;
}

interface Flare {
  mesh: Mesh;
  node: TransformNode;
  center: Vector3;
  age: number;
}

interface Flash {
  at: Vector3;
  age: number;
  radius: number;
  intensity: number;
  color: Color3;
}

const UP = new Vector3(0, 1, 0);

export class MeleeFx {
  // A basic attack made double by the gloves lands there (see gloveFx.ts).
  onDouble: ((striker: MeleeActor, target: MeleeActor, at: Vector3) => void) | null = null;
  private swingers = new Map<string, Swinger>();
  private weapons = new WeakMap<CharacterInstance, Weapons>();
  private pending: Pending[] = [];
  private rings: Ring[] = [];
  private flares: Flare[] = [];
  private flashes: Flash[] = [];
  private lastBlows = new Map<string, number>();
  private time = 0;
  private readonly a = new Vector3();
  private readonly b = new Vector3();

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
  ) {}

  // Each frame: the blades are followed, the blows wait for their contact.
  update(dt: number, actors: Iterable<MeleeActor>) {
    if (dt <= 0) return;
    this.time += dt;
    const seen = new Set<string>();
    for (const actor of actors) {
      if (!MELEE_CLASSES.has(actor.state.classId) || !actor.character) continue;
      seen.add(actor.sessionId);
      let swinger = this.swingers.get(actor.sessionId);
      if (!swinger) {
        swinger = {
          actor,
          trails: [],
          run: [],
          ground: null,
          heavyUntil: 0,
          tone: "steel",
          strikesUntil: 0,
          blow: null,
          lastRoot: null,
          camp: actor.camp,
        };
        this.swingers.set(actor.sessionId, swinger);
      }
      swinger.actor = actor;
      if (swinger.camp !== actor.camp) {
        // Sides swapped at half-time: the edge takes the new camp's color.
        swinger.camp = actor.camp;
        const edge = CAMP_EDGES[actor.camp] ?? STEEL;
        for (const { ribbon } of swinger.trails) ribbon.material.setColor3("edge", edge);
        swinger.ground?.material.setColor3("edge", edge);
      }
      this.sampleBlades(swinger, dt);
      this.sampleRun(swinger);
    }
    for (const [id, swinger] of this.swingers) {
      if (seen.has(id)) continue;
      this.dropSwinger(swinger);
      this.swingers.delete(id);
    }
    for (let i = this.pending.length - 1; i >= 0; i--) this.updatePending(this.pending[i], dt, i);
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i];
      ring.age += dt;
      if (ring.age >= ring.life) {
        this.marks.give(ring.mark);
        this.rings.splice(i, 1);
      } else ring.mark.material.setFloat("life", ring.age / ring.life);
    }
    for (let i = this.flares.length - 1; i >= 0; i--) this.updateFlare(this.flares[i], dt, i);
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].age += dt;
      if (this.flashes[i].age >= FLASH_TIME) this.flashes.splice(i, 1);
    }
  }

  // A blow of the basic attack or of a technique reached the target (the server's outcome).
  onCombat(event: CombatEvent, source: MeleeActor | undefined, target: MeleeActor | undefined) {
    if (!source || !target || event.dot || !MELEE_CLASSES.has(source.state.classId)) return;
    if (event.abilityId === "charge") {
      // The end of a Charge that did not hurt (Rampart): a small impact.
      const charge = this.pending.find((p) => p.kind === "charge" && p.striker === source && p.target === target);
      if (charge && event.kind !== "damage") charge.hurt = false;
      return;
    }
    const technique = TECHNIQUES[event.abilityId];
    if (event.abilityId !== AUTO_ATTACK && !technique) return;
    // (A poisoned blade only leaves its poison.)
    const hurt = event.kind === "damage" || (event.abilityId === "poisonBlade" && event.kind === "debuff");
    if (!hurt && !BLOW_OUTCOMES.has(event.kind)) return;
    const kind: HitKind = technique?.kind ?? "auto";
    // A technique: the weapon's blow and the extra damage are one impact (the technique's).
    const same = this.pending.find(
      (p) => p.kind !== "bash" && p.kind !== "charge" && (p.kind === "auto" || kind === "auto" || p.kind === kind) && p.striker === source && p.target === target && p.age < SAME_BLOW,
    );
    if (same) {
      if (kind !== "auto") same.kind = kind;
      same.hurt ||= hurt;
      same.double ||= !!event.double;
      return;
    }
    const key = `${source.sessionId}:${target.sessionId}`;
    const last = this.lastBlows.get(key);
    const now = performance.now() / 1000;
    // Already landed (a fast contact) a moment ago: the same blow.
    if (last !== undefined && now - last < SAME_BLOW && kind !== "kick" && kind !== "bite") return;
    this.lastBlows.set(key, now);
    this.expect(kind, source, target, hurt, !!event.double);
  }

  // Shield Bash (in contact, its stun goes off now: the shield's blow follows) and the end of a Charge.
  onAbility(abilityId: string, caster: MeleeActor | undefined, target: MeleeActor | undefined) {
    if (!caster || !target || !MELEE_CLASSES.has(caster.state.classId)) return;
    if (abilityId === "shieldBash") this.expect("bash", caster, target, true);
    // It lands next frame: the outcome (Rampart: immune) follows the event at once.
    else if (abilityId === "chargeImpact") this.expect("charge", caster, target, true);
    else if (TECHNIQUES[abilityId]) {
      // The heavy blow's trail is longer and fuller (its outcome comes with the damage).
      const swinger = this.swingers.get(caster.sessionId);
      if (!swinger) return;
      const { kind, swing, blow } = TECHNIQUES[abilityId];
      swinger.blow = blow ? { from: this.time + blow.from, to: this.time + blow.to, end: this.time + blow.end } : null;
      swinger.heavyUntil = this.time + swing;
      swinger.strikesUntil = swinger.heavyUntil;
      swinger.tone = LOOKS[kind].tone ?? "steel";
    }
  }

  lights(out: SpellLight[]) {
    for (const swinger of this.swingers.values()) {
      // One light, of the fastest blade.
      const head = swinger.trails.map(newest).reduce<Sample | undefined>((best, one) => (one && one.strength > (best?.strength ?? 0.3) ? one : best), undefined);
      if (head) {
        const color = this.toneOf(swinger);
        out.push({ x: head.tip.x, y: head.tip.y, z: head.tip.z, radius: TRAIL_LIGHT.radius, intensity: TRAIL_LIGHT.intensity * head.strength * (color === BLOOD || color === SUN ? 0.5 : 1), color });
      }
      const run = swinger.run[swinger.run.length - 1];
      if (run && swinger.actor.state.charging) {
        const p = run.tip;
        out.push({ x: p.x, y: p.y + 0.5, z: p.z, radius: RUN_LIGHT.radius, intensity: RUN_LIGHT.intensity, color: CAMP_EDGES[swinger.actor.camp] ?? STEEL });
      }
    }
    for (const flash of this.flashes) {
      const fade = 1 - flash.age / FLASH_TIME;
      out.push({ x: flash.at.x, y: flash.at.y, z: flash.at.z, radius: flash.radius, intensity: flash.intensity * fade * fade, color: flash.color });
    }
  }

  clear() {
    for (const swinger of this.swingers.values()) this.dropSwinger(swinger);
    this.swingers.clear();
    for (const ring of this.rings) this.marks.give(ring.mark);
    for (const flare of this.flares) this.bolts.givePiece(flare.mesh);
    this.pending = [];
    this.rings = [];
    this.flares = [];
    this.flashes = [];
    this.lastBlows.clear();
  }

  dispose() {
    this.clear();
  }

  // --- The blades ---

  private toneOf(swinger: Swinger): Color3 {
    return this.time < swinger.heavyUntil ? TONES[swinger.tone].color : STEEL;
  }

  private sampleBlades(swinger: Swinger, dt: number) {
    const { blades } = this.weaponsOf(swinger.actor.character!);
    while (swinger.trails.length < blades.length) swinger.trails.push({ samples: [], ribbon: this.ribbon(swinger.actor.camp, false), tipSpeed: 0 });
    // (Another character for the same player.)
    for (const extra of swinger.trails.splice(blades.length)) this.dropRibbon(extra.ribbon);
    swinger.trails.forEach((trail, i) => this.sampleBlade(swinger, trail, blades[i], dt));
    swinger.lastRoot = (swinger.lastRoot ?? new Vector3()).copyFrom(swinger.actor.root.getAbsolutePosition());
  }

  private sampleBlade(swinger: Swinger, trail: Trail, blade: Blade, dt: number) {
    const samples = trail.samples;
    // Samples too old go (the oldest first).
    const keep = this.time < swinger.heavyUntil ? HEAVY_TRAIL_TIME : TRAIL_TIME;
    while (samples.length && this.time - samples[0].time > keep) samples.shift();
    if (!blade.node.isDisposed() && blade.node.parent === blade.hand && blade.node.isEnabled() && swinger.actor.isAlive) {
      const world = blade.node.computeWorldMatrix(true);
      const base = Vector3.TransformCoordinates(blade.base, world);
      const tip = Vector3.TransformCoordinates(blade.tip, world);
      const last = samples[samples.length - 1];
      const root = swinger.actor.root.getAbsolutePosition();
      // The tip's own move: without the body's (running, a Charge, a knockback, a correction from the server).
      let speed = 0;
      if (last && swinger.lastRoot) {
        speed = Math.hypot(
          tip.x - last.tip.x - (root.x - swinger.lastRoot.x),
          tip.y - last.tip.y - (root.y - swinger.lastRoot.y),
          tip.z - last.tip.z - (root.z - swinger.lastRoot.z),
        ) / dt;
      }
      // Smoothed a little: a frame slower than the others does not cut the trail.
      trail.tipSpeed += (speed - trail.tipSpeed) * 0.6;
      const heavy = this.time < swinger.heavyUntil ? 1.3 : 1;
      const { blow } = swinger;
      const drawnBack = !!blow && this.time < blow.end && (this.time < blow.from || this.time > blow.to);
      const shown = !drawnBack && (swinger.trails.length < 2 || this.time < swinger.strikesUntil);
      const strength = !shown ? 0 : Math.min(1, smooth(SPEED_MIN, SPEED_FULL, trail.tipSpeed) * heavy);
      samples.push({ base, tip, time: this.time, strength });
      if (samples.length > TRAIL_SAMPLES) samples.shift();
    }
    trail.ribbon.material.setColor3("color", this.toneOf(swinger));
    this.lay(trail.ribbon, samples);
  }

  // The Charge: the ground behind the Guardian as it runs.
  private sampleRun(swinger: Swinger) {
    const run = swinger.run;
    while (run.length && this.time - run[0].time > RUN_TIME) run.shift();
    if (swinger.actor.state.charging && swinger.actor.isAlive) {
      const p = swinger.actor.root.getAbsolutePosition();
      const at = new Vector3(p.x, terrainHeight(p.x, p.z) + RUN_LIFT, p.z);
      const last = run[run.length - 1];
      // (Pawing the ground, not running yet: no trail.)
      if (last && Vector3.DistanceSquared(last.tip, at) < 1e-4) {
        last.time = this.time;
        return;
      }
      // Across the run, flat on the ground.
      const side = last ? at.subtract(last.tip) : new Vector3(0, 0, 1);
      side.y = 0;
      if (side.lengthSquared() < 1e-6) side.set(0, 0, 1);
      Vector3.CrossToRef(side.normalize(), UP, side);
      side.scaleInPlace(RUN_WIDTH / 2);
      // One edge in the sample's base, the middle in its tip (where its light is); the other edge is laid below.
      run.push({ base: at.subtract(side), tip: at, time: this.time, strength: 1 });
      if (run.length > TRAIL_SAMPLES) run.shift();
      swinger.ground ??= this.ribbon(swinger.actor.camp, true);
    }
    if (!swinger.ground) return;
    if (!run.length) {
      swinger.ground.mesh.setEnabled(false);
      return;
    }
    // Each sample: from one edge (base) to the other (the middle mirrored).
    const edges = run.map((s) => ({ ...s, tip: s.tip.scale(2).subtract(s.base) }));
    this.lay(swinger.ground, edges);
  }

  // Lays a ribbon along the samples, the newest first.
  private lay(ribbon: Ribbon, samples: Sample[]) {
    const count = samples.length;
    const shown = count >= 2 && samples.some((s) => s.strength > 0.02);
    ribbon.mesh.setEnabled(shown);
    if (!shown) return;
    const { positions, strengths } = ribbon;
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      // Past the samples: folded onto the oldest (nothing to draw).
      const sample = samples[Math.max(0, count - 1 - i)];
      const at = i * 6;
      const base = sample.base;
      positions[at] = base.x;
      positions[at + 1] = base.y;
      positions[at + 2] = base.z;
      positions[at + 3] = sample.tip.x;
      positions[at + 4] = sample.tip.y;
      positions[at + 5] = sample.tip.z;
      const strength = i < count ? sample.strength : 0;
      strengths[i * 2] = strength;
      strengths[i * 2 + 1] = strength;
    }
    // Its age along: the newest at 0, the oldest of the samples at 1.
    ribbon.mesh.updateVerticesData("position", positions, false);
    ribbon.mesh.updateVerticesData("strength", strengths, false);
    const uvs = ribbon.mesh.getVerticesData("uv")!;
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      const along = count > 1 ? Math.min(1, i / (count - 1)) : 1;
      uvs[i * 4 + 1] = along;
      uvs[i * 4 + 3] = along;
    }
    ribbon.mesh.updateVerticesData("uv", uvs, false);
    // Sorted among the other see-through effects by its box: where it is now.
    ribbon.mesh.refreshBoundingInfo();
  }

  rehearse(): Rehearsal {
    const ribbon = this.ribbon(0, false);
    return { meshes: [ribbon.mesh], done: () => this.dropRibbon(ribbon) };
  }

  private ribbon(camp: number, ground: boolean): Ribbon {
    const mesh = new Mesh("melee-trail", this.scene);
    const positions = new Float32Array(TRAIL_SAMPLES * 6);
    const strengths = new Float32Array(TRAIL_SAMPLES * 2);
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      uvs.push(0, 0, 1, 0);
      if (i < TRAIL_SAMPLES - 1) {
        const a = i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const data = new VertexData();
    data.positions = positions;
    data.uvs = uvs;
    data.indices = indices;
    data.applyToMesh(mesh, true);
    mesh.setVerticesData("strength", strengths, true, 1);
    const material = new ShaderMaterial("melee-trail", this.scene, { vertex: "meleeTrail", fragment: "meleeTrail" }, {
      attributes: ["position", "uv", "strength"],
      uniforms: ["viewProjection", "color", "edge", "centered"],
      needAlphaBlending: true,
    });
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.alphaMode = Constants.ALPHA_COMBINE;
    material.setColor3("color", STEEL);
    material.setColor3("edge", CAMP_EDGES[camp] ?? STEEL);
    material.setFloat("centered", ground ? 1 : 0);
    mesh.material = material;
    mesh.isPickable = false;
    // Its vertices are already in the world, laid anew each frame.
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.setEnabled(false);
    return { mesh, material, positions, strengths };
  }

  private dropSwinger(swinger: Swinger) {
    for (const ribbon of [...swinger.trails.map((trail) => trail.ribbon), swinger.ground]) {
      if (ribbon) this.dropRibbon(ribbon);
    }
  }

  private dropRibbon(ribbon: Ribbon) {
    ribbon.mesh.dispose();
    ribbon.material.dispose();
  }

  // The shape of a character's shield (null without one, or while it is not in its hand: knocked away).
  shieldFrame(character: CharacterInstance | null): ShieldFrame | null {
    const shield = character ? this.weaponsOf(character).shield : null;
    if (!shield || shield.node.isDisposed() || !shield.node.isEnabled(false) || shield.node.parent !== shield.frame.bone) return null;
    return shield.frame;
  }

  // The middle of a character's shield in the world (its body's center when it holds none), in out.
  shieldPoint(actor: Pick<MeleeActor, "root" | "character">, out: Vector3): Vector3 {
    const frame = this.shieldFrame(actor.character);
    if (frame) return Vector3.TransformCoordinatesToRef(frame.center, frame.node.computeWorldMatrix(true), out);
    const p = actor.root.getAbsolutePosition();
    return out.set(p.x, p.y + BODY_CENTER, p.z);
  }

  // The blade and the shield of a character, measured once: a blade is the weapon in the right hand, from near its
  // grip to the far end of its longest side, or a long one in the left hand; the shield, another on the left arm.
  private weaponsOf(character: CharacterInstance): Weapons {
    const known = this.weapons.get(character);
    if (known) return known;
    const weapons: Weapons = { blades: [], shield: null, feet: [] };
    for (const node of character.weapons) {
      const hand = node.parent as TransformNode | null;
      const bone = hand?.name ?? "";
      // (Made in code: its length is known, its box changes as it opens.)
      const made = (node.metadata as { bladeTip?: number } | null)?.bladeTip;
      if (made) {
        weapons.blades.push({ node, hand, base: new Vector3(0, made * BLADE_START, 0), tip: new Vector3(0, made, 0) });
        continue;
      }
      const mesh = largestMesh(node);
      if (!mesh) continue;
      const box = mesh.getBoundingInfo().boundingBox;
      const toNode = node.computeWorldMatrix(true).clone().invert();
      const meshWorld = mesh.computeWorldMatrix(true);
      const inNode = (local: Vector3) => Vector3.TransformCoordinates(Vector3.TransformCoordinates(local, meshWorld), toNode);
      const sides = [0, 1, 2].map((i) => box.maximum.asArray()[i] - box.minimum.asArray()[i]).sort((a, b) => b - a);
      if (bone.endsWith("_r") ? !weapons.blades.length : bone.endsWith("_l") && sides[0] > sides[1] * BLADE_SHAPE) {
        // Ends of the longest side of its box; the tip is the one farther from the grip (the node's origin).
        const size = box.maximum.subtract(box.minimum);
        const axis = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
        const center = box.center;
        const ends = [box.minimum, box.maximum].map((corner) => {
          const end = center.clone();
          if (axis === 0) end.x = corner.x;
          else if (axis === 1) end.y = corner.y;
          else end.z = corner.z;
          return inNode(end);
        });
        const [near, far] = ends[0].length() < ends[1].length() ? ends : [ends[1], ends[0]];
        weapons.blades.push({ node, hand, base: Vector3.Lerp(near, far, BLADE_START), tip: far });
      } else if (bone.endsWith("_l") && !weapons.shield) {
        // Its box's corners in the node: the extent along each of the node's axes.
        const min = new Vector3(Infinity, Infinity, Infinity);
        const max = new Vector3(-Infinity, -Infinity, -Infinity);
        for (const corner of box.vectors) {
          const p = inNode(corner);
          min.minimizeInPlace(p);
          max.maximizeInPlace(p);
        }
        const size = max.subtract(min);
        const sizes = [size.x, size.y, size.z];
        const order = [0, 1, 2].sort((a, b) => sizes[a] - sizes[b]);
        const axis = (index: number) => new Vector3(index === 0 ? 1 : 0, index === 1 ? 1 : 0, index === 2 ? 1 : 0);
        const center = inNode(box.center);
        const frame: ShieldFrame = {
          node,
          bone: node.parent as TransformNode | null,
          center,
          normal: axis(order[0]),
          side: axis(order[1]),
          up: axis(order[2]),
          width: sizes[order[1]],
          height: sizes[order[2]],
          meshes: node.getChildMeshes(false),
        };
        weapons.shield = { node, center, frame };
      }
    }
    // (Not kept while one flies, out of its hand: measured again once back.)
    if (character.weapons.every((node) => node.parent)) this.weapons.set(character, weapons);
    return weapons;
  }

  private feetOf(striker: MeleeActor, weapons: Weapons): TransformNode[] {
    if (!weapons.feet.length) weapons.feet = striker.root.getDescendants(false, (node) => /^foot_[lr]$/.test(node.name)) as TransformNode[];
    return weapons.feet;
  }

  // --- The blows ---

  private expect(kind: HitKind, striker: MeleeActor, target: MeleeActor, hurt: boolean, double = false) {
    const own = this.swingers.get(striker.sessionId);
    if (own && kind !== "kick") own.strikesUntil = Math.max(own.strikesUntil, this.time + AUTO_SWING);
    this.pending.push({ kind, striker, target, age: 0, hurt, closest: Infinity, point: null, double, armed: false, start: NaN });
    // (Its trail is golden too.)
    if (own && double) {
      own.heavyUntil = Math.max(own.heavyUntil, this.time + 0.6);
      own.tone = "gloves";
    }
    // (Its own blows, after the gesture's: with their trail.)
    if (own?.blow && kind === "auto" && this.time > own.blow.to) own.blow = null;
    if (kind !== "auto" && kind !== "bash" && kind !== "charge" && kind !== "kick") {
      const swinger = this.swingers.get(striker.sessionId);
      if (swinger) swinger.heavyUntil = Math.max(swinger.heavyUntil, this.time + 0.6);
    }
  }

  // Waits for the blade (or the shield) to reach the target: it lands at the point of contact.
  private updatePending(pending: Pending, dt: number, index: number) {
    pending.age += dt;
    const { striker, target } = pending;
    if (striker.root.isDisposed() || target.root.isDisposed()) {
      this.pending.splice(index, 1);
      return;
    }
    const weapons = striker.character ? this.weaponsOf(striker.character) : null;
    const chest = this.a.copyFrom(target.root.getAbsolutePosition()).addInPlaceFromFloats(0, BODY_CENTER, 0);
    let distance = Infinity;
    let point: Vector3 | null = null;
    if (pending.kind === "bash") {
      const shield = weapons?.shield;
      if (shield && !shield.node.isDisposed()) {
        point = Vector3.TransformCoordinates(shield.center, shield.node.computeWorldMatrix(true));
        distance = horizontal(point, chest);
      }
    } else if (pending.kind === "kick") {
      for (const foot of weapons ? this.feetOf(striker, weapons) : []) {
        const at = foot.getAbsolutePosition();
        if (at.y - striker.root.getAbsolutePosition().y < FOOT_UP) continue;
        pending.armed = true;
        if (horizontal(at, chest) >= distance) continue;
        point = at.clone();
        distance = horizontal(at, chest);
      }
    } else {
      // The right hand strikes: the left one only swings through as it draws back.
      const trails = this.swingers.get(striker.sessionId)?.trails ?? [];
      for (const [i, blade] of (weapons?.blades ?? []).entries()) {
        const head = trails[i] && blade.hand?.name.endsWith("_r") ? newest(trails[i]) : undefined;
        if (!head) continue;
        // It swings: it is fast.
        if (head.strength > ARMED) pending.armed = true;
        const near = closestOnSegment(head.base, head.tip, chest, new Vector3());
        point = near;
        distance = horizontal(near, chest);
      }
    }
    // The shield goes forward: it came nearer the target than where it started.
    if (pending.kind === "bash" && Number.isFinite(distance)) {
      if (Number.isNaN(pending.start)) pending.start = distance;
      else if (distance < pending.start - SHIELD_FORWARD) pending.armed = true;
    }
    if (pending.kind === "charge") {
      this.pending.splice(index, 1);
      this.land("charge", striker, target, pending.hurt, null, false);
      return;
    }
    const wait = LOOKS[pending.kind].wait ?? (pending.kind === "bash" ? HIT_WAIT.bash : HIT_WAIT.blade);
    if (pending.age < (LOOKS[pending.kind].from ?? 0)) return;
    if (!pending.armed) {
      if (pending.age < wait) return;
      distance = Infinity;
    }
    const reached = distance < CONTACT;
    const passed = pending.closest < PASSED && distance > pending.closest + 0.05;
    if (distance < pending.closest && point) {
      pending.closest = distance;
      pending.point = point.clone();
    }
    if (!reached && !passed && pending.age < wait) return;
    this.pending.splice(index, 1);
    this.land(pending.kind, striker, target, pending.hurt, reached ? point : pending.closest < PASSED ? pending.point : null, pending.double);
  }

  // The blow lands at `at` (null: in front of the target, on the striker's side).
  private land(kind: HitKind, striker: MeleeActor, target: MeleeActor, hurt: boolean, at: Vector3 | null, double: boolean) {
    const look = LOOKS[kind];
    const feet = target.root.getAbsolutePosition();
    const incoming = feet.subtract(striker.root.getAbsolutePosition());
    incoming.y = 0;
    if (incoming.lengthSquared() < 1e-4) incoming.set(0, 0, 1);
    incoming.normalize();
    const center = at?.clone() ?? new Vector3(feet.x, feet.y + BODY_CENTER, feet.z).subtract(incoming.scale(IMPACT_FRONT));
    // (The Blade's long blades pass over the head as they come down: on the body.)
    if (look.from) center.y = Math.min(center.y, feet.y + BODY_TOP);
    // Not inside the body: at least in front of its axis.
    const toCenter = center.subtract(new Vector3(feet.x, center.y, feet.z));
    if (Vector3.Dot(toCenter, incoming) > -0.2) center.subtractInPlace(incoming.scale(0.2 + Math.max(0, Vector3.Dot(toCenter, incoming))));
    // (Taken whole by a shield too.)
    if (double) this.onDouble?.(striker, target, center);
    if (double && kind === "auto") return;
    const scale = hurt ? look.burst : look.burst * SOFT_HIT;
    const { color, palette } = TONES[look.tone ?? "steel"];
    this.bolts.burst(palette, center, incoming, scale);
    if (!hurt) return;
    this.flashes.push({ at: center.clone(), age: 0, ...look.light, color });
    const edge = CAMP_EDGES[striker.camp] ?? STEEL;
    if (look.ring > 0) {
      const mark = this.marks.take("fxRing", color, edge);
      mark.mesh.position.set(feet.x, terrainHeight(feet.x, feet.z) + 0.04, feet.z);
      mark.mesh.scaling.set(look.ring, 1, look.ring);
      this.rings.push({ mark, age: 0, life: RING_LIFE });
    }
    if (kind === "bash") this.bashFlare(striker);
    if (look.upright) this.uprightRing(center, incoming, edge);
    if (look.stop > 0) {
      striker.hitStop?.(look.stop);
      target.hitStop?.(look.stop);
    }
  }

  // The face of the shield flares.
  private bashFlare(striker: MeleeActor) {
    const shield = striker.character ? this.weaponsOf(striker.character).shield : null;
    const halo = this.bolts.takePiece("halo", PALETTE);
    if (halo && shield) this.flares.push({ mesh: halo, node: shield.node, center: shield.center, age: 0 });
    else if (halo) this.bolts.givePiece(halo);
  }

  // A ring bursts from the blow towards the target.
  private uprightRing(center: Vector3, incoming: Vector3, edge: Color3) {
    const mark = this.marks.take("fxRing", STEEL, edge);
    mark.mesh.position.copyFrom(center);
    // Upright, facing along the blow.
    mark.mesh.rotationQuaternion = Quaternion.FromUnitVectorsToRef(UP, incoming, new Quaternion());
    mark.mesh.scaling.set(BASH_RING, 1, BASH_RING);
    this.rings.push({ mark, age: 0, life: BASH_RING_LIFE });
  }

  private updateFlare(flare: Flare, dt: number, index: number) {
    flare.age += dt;
    const share = flare.age / FLARE_LIFE;
    if (share >= 1 || flare.node.isDisposed()) {
      this.bolts.givePiece(flare.mesh);
      this.flares.splice(index, 1);
      return;
    }
    Vector3.TransformCoordinatesToRef(flare.center, flare.node.computeWorldMatrix(true), this.b);
    const size = FLARE_SIZE * (share < 0.3 ? share / 0.3 : 1 - (share - 0.3) / 0.7);
    flare.mesh.position.copyFrom(this.b);
    flare.mesh.scaling.setAll(size);
  }
}

// Outcomes of a blow that show it: it hit, or a shield, a guard or a dodge stopped it.
const BLOW_OUTCOMES = new Set<CombatEvent["kind"]>(["damage", "blocked", "parried", "evaded", "absorbed", "intercepted", "missed"]);

const newest = (trail: Trail): Sample | undefined => trail.samples[trail.samples.length - 1];

function smooth(from: number, to: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

// Distance between two points, ignoring height (the body is a standing axis).
function horizontal(a: Vector3, b: Vector3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function closestOnSegment(a: Vector3, b: Vector3, p: Vector3, out: Vector3): Vector3 {
  const ab = b.subtract(a);
  const t = Math.max(0, Math.min(1, Vector3.Dot(p.subtract(a), ab) / Math.max(1e-6, ab.lengthSquared())));
  return out.copyFrom(a).addInPlace(ab.scaleInPlace(t));
}

function largestMesh(node: TransformNode): Mesh | null {
  let best: Mesh | null = null;
  let size = 0;
  for (const mesh of node.getChildMeshes(false)) {
    if (!(mesh instanceof Mesh) || mesh.getTotalVertices() === 0) continue;
    const extent = mesh.getBoundingInfo().boundingBox.extendSize.length();
    if (extent > size) {
      size = extent;
      best = mesh;
    }
  }
  return best;
}
