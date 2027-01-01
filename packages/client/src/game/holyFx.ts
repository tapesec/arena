import { Effect } from "@babylonjs/core/Materials/effect";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { getAbility, haloOf, strikesBack, strikesOf, terrainHeight, type CombatEvent } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import { DivineFx } from "./divineFx";
import type { FxMark, FxMarks } from "./fxMarks";
import { BODY_CENTER } from "./codeVisuals";
import type { SpellLight } from "./spellLights";
import { HermitFx } from "./hermitFx";
import { MoonFx } from "./moonFx";
import { SkyHandFx } from "./skyHandFx";
import type { Rehearsal } from "./rehearsal";

// The Priest's Smite and Light Step, drawn in the style of the casters' bolt (direction-artistique-sorts.md) out of
// its bricks (BoltFx: flame, halo, star and puffs, ribbon), plus three marks on the ground of their own shaders.
//
// Smite ("the circle of judgment"): while it is cast, a golden flame grows in the hand, and a circle of runes draws
// itself under the target, lighting up; at the release a thin ray rises from the hand to the sky; then each strike
// (a combat event from the server, so in step with the damage) is a zigzag bolt falling on the centre of the circle,
// a star and puffs, a ring on the ground and a strong flash. While the next Smite is quickened, a small flame stays
// in the hand.
//
// Light Step ("the comet"): the Priest goes up in a standing streak, a ribbon runs along the ground to where it lands,
// a star there; where it left, a halo of light heals for 3 s, pulsing at each heal, with a glint on each ally healed.
//
// Holy Shockwave ("the seal and the wave", 2026-12-20): instant. Both hands of the Priest flare up, the circle of runes
// of Smite flashes under it, and a ring of light runs out to the edge of its reach; a strong flash. On each enemy
// thrown back: the star and puffs on the Priest's side, a ribbon along the ground to where it lands, a crown of dust
// when it lands (onLanding), and a small broken star in its hand when its cast is cut.
//
// Call of faith: see skyHandFx.ts. Divine Shield and Pillar of Light: see divineFx.ts (the flame in the hand while the Pillar is cast is the one of Smite).

// The casts this module draws: their hand glow is its own (the game leaves them out of its plain cast glow).
export const HOLY_CASTS = new Set(["smite", "lightPillar"]);
// The spells it draws whole (SpellEffects.play leaves them out).
export const HOLY_SPELLS = new Set(["smite", "lightStep", "holyShockwave", "divineShield", "lightPillar", "faithCall"]);

const PALETTE = "pretre";

// What it needs of a character (PlayerVisual).
export interface HolyActor {
  sessionId: string;
  root: TransformNode;
  isAlive: boolean;
  // castSeq: number of the cast (one more at each cast started), to tell this cast's circle from the last one's.
  // forced: the movement that carries it ("knockback" while thrown, "rescue" while a Priest calls it over, "" when none).
  state: { castAbility: string; castElapsed: number; castDuration: number; castTarget: string; castSeq: number; team: number; forced: string; x?: number; z?: number };
  hasEffect(kind: "quickened" | "divineShield"): boolean;
  // A hand: the free one, or the one holding the staff (raised as a spell is cast).
  handPosition(out: Vector3, which?: "free" | "staff"): Vector3;
  // The top of the moon on its back, which its spells leave from instead of its hands (null: it has none).
  moonTop?(out: Vector3): Vector3 | null;
  // The sun of its crook (heals) or its donkey's horn (Smite), likewise (null: it has none).
  spellSource?(which: "star" | "horn", out: Vector3): Vector3 | null;
}

// Circle of runes: an outer and an inner ring with a band of runes between them, drawn around up to progress (0 to
// 1, from the front), brighter with light (0 to 1), a four-pointed star in its centre.
Effect.ShadersStore.holyRunesFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float progress;
uniform float light;
uniform float alpha;
uniform float time;
float line(float d, float width) {
  return 1.0 - smoothstep(width * 0.5, width, abs(d));
}
float hash(float n) {
  return fract(sin(n * 91.345) * 47453.21);
}
void main() {
  vec2 p = vUV * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float turn = fract(atan(p.x, p.y) / 6.2831853 + 1.0);
  float drawn = step(turn, progress);
  float ink = line(r - 0.9, 0.035) + line(r - 0.62, 0.025);
  // A soft glow along the two rings.
  float halo = (1.0 - smoothstep(0.0, 0.12, abs(r - 0.9))) * 0.35 + (1.0 - smoothstep(0.0, 0.09, abs(r - 0.62))) * 0.25;
  // The runes: twelve cells in the band, each a standing stroke and one or two ticks placed by its number.
  float cells = 12.0;
  float cell = floor(turn * cells);
  float u = fract(turn * cells) - 0.5;
  float v = (r - 0.76) / 0.1;
  float rune = 0.0;
  if (abs(v) < 1.0) {
    float h = hash(cell + 3.0);
    rune += line(u, 0.07) * step(abs(v), 0.8);
    rune += line(v - (h - 0.5) * 1.2 + u * 1.6, 0.16) * step(abs(u), 0.28);
    if (h > 0.5) rune += line(v + 0.55 - u * 0.8, 0.16) * step(abs(u), 0.22);
  }
  ink = clamp(ink + rune, 0.0, 1.0) * drawn;
  halo *= drawn;
  // The star in the centre, and the glow that fills the circle as it lights up.
  vec2 q = abs(p);
  float star = (1.0 - smoothstep(0.0, 0.035, q.x)) * (1.0 - smoothstep(0.0, 0.32, q.y))
             + (1.0 - smoothstep(0.0, 0.035, q.y)) * (1.0 - smoothstep(0.0, 0.32, q.x));
  star = clamp(star, 0.0, 1.0) * smoothstep(0.4, 1.0, progress);
  float fill = (1.0 - smoothstep(0.0, 0.95, r)) * 0.22 * light;
  float shimmer = 0.85 + 0.15 * sin(time * 9.0 + r * 14.0);
  vec3 tone = mix(color, vec3(1.0), 0.15 + 0.45 * light);
  vec3 rgb = tone * (ink * (0.55 + 0.6 * light) * shimmer + star * light) + color * (fill + halo * (0.4 + 0.8 * light));
  gl_FragColor = vec4(rgb * alpha, 1.0);
}`;
// Halo of light on the ground: a pale heart, a golden rim and a soft glow between; a wave widens from the centre at
// each heal (wave: 0 to 1 its place, pulse: its strength).
Effect.ShadersStore.holyDiscFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float alpha;
uniform float wave;
uniform float pulse;
uniform float time;
void main() {
  float r = length(vUV * 2.0 - 1.0);
  if (r > 1.0) discard;
  float rim = 1.0 - smoothstep(0.0, 0.045, abs(r - 0.93));
  float glow = smoothstep(0.2, 0.93, r) * (1.0 - smoothstep(0.93, 1.0, r)) * 0.2;
  float heart = (1.0 - smoothstep(0.0, 0.4, r)) * 0.3;
  float front = (1.0 - smoothstep(0.0, 0.08, abs(r - wave))) * pulse;
  float shimmer = 0.9 + 0.1 * sin(time * 5.0 + r * 9.0);
  vec3 rgb = color * glow * shimmer + mix(color, vec3(1.0), 0.6) * heart + mix(color, vec3(1.0), 0.55) * (rim + front) ;
  rgb *= 1.0 + pulse * 0.6;
  gl_FragColor = vec4(rgb * alpha, 1.0);
}`;

// Ring of the Shockwave: a band of light whose front runs from the centre to the edge (reach: 0 to 1), pale in its
// heart, with a glow left behind it.
Effect.ShadersStore.holyWaveFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float reach;
uniform float alpha;
void main() {
  float r = length(vUV * 2.0 - 1.0);
  if (r > 1.0) discard;
  float front = reach * 0.96;
  float d = r - front;
  float band = 1.0 - smoothstep(0.0, 0.06, abs(d));
  float core = 1.0 - smoothstep(0.0, 0.02, abs(d));
  float wake = d < 0.0 ? smoothstep(front - 0.4, front, r) * 0.3 : 0.0;
  vec3 rgb = color * (wake + band * 0.75) + mix(color, vec3(1.0), 0.75) * core;
  gl_FragColor = vec4(rgb * alpha, 1.0);
}`;

type Mark = FxMark;

// The flame held in a hand: during the cast of Smite, and smaller while the next one is quickened.
interface Hand {
  actor: HolyActor;
  flame: Mesh;
  halo: Mesh;
  size: number;
  at: Vector3;
}

interface Circle {
  casterId: string;
  // The cast it was drawn for (null: a quickened Smite, without a cast).
  castSeq: number | null;
  targetId: string;
  mark: Mark;
  progress: number;
  light: number;
  // Seconds since the cast stopped (null: still cast); released: the spell went off (its strikes are coming).
  stopped: number | null;
  released: boolean;
  // Seconds left to the strikes once released.
  strikes: number;
  alpha: number;
  at: Vector3;
}

interface Ring {
  mark: Mark;
  age: number;
}

interface Flash {
  at: Vector3;
  age: number;
  radius: number;
  intensity: number;
  time: number;
}

interface Halo {
  mark: Mark;
  at: Vector3;
  age: number;
  duration: number;
  interval: number;
  radius: number;
}

interface Step {
  actor: HolyActor;
  from: Vector3;
  age: number;
  rise: { flame: Mesh; halo: Mesh } | null;
  // Where the Priest was at the last frame: the blink is a jump from one frame to the next.
  last: Vector3;
}

// The Shockwave under its Priest: the seal of runes, the running ring, the flames in both hands.
interface Wave {
  actor: HolyActor;
  at: Vector3;
  radius: number;
  age: number;
  seal: Mark;
  ring: Mark;
  hands: { flame: Mesh; halo: Mesh; which: "free" | "staff" }[];
}

// An enemy that a Shockwave may throw: drawn once the server shows it thrown (a wall can keep it in
// place), its ribbon and dust once it lands where it really stopped.
interface Throw {
  actor: HolyActor;
  from: Vector3;
  age: number;
  // Its cast when the wave went off (the patch that throws it also ends the cast).
  casting: boolean;
  start: Vector3 | null;
  // Seconds since the server ended the throw (null: not yet).
  landed: number | null;
}

interface Later {
  at: number;
  run: () => void;
}

// Smite's hand flame: grows to this size (1: the flame of a bolt in the hand), peaks at this share of the cast, then
// draws in to HAND_KEPT of it; while quickened, QUICK_SIZE.
const CAST_SIZE = 1.35;
const CAST_PEAK = 0.75;
const HAND_KEPT = 0.7;
const QUICK_SIZE = 0.6;
// Seconds for a flame to go out.
const HAND_OUT = 0.25;
const HAND_LIFT = 0.18;
const HAND_LIGHT = { radius: 3.5, intensity: 0.9 };
// Circle of runes: its diameter (m), seconds it waits for the spell to go off once the cast stops, seconds it takes
// to draw itself when the spell comes without a cast (quickened), seconds to fade.
const CIRCLE_SIZE = 3.2;
const CIRCLE_GRACE = 0.35;
const CIRCLE_QUICK = 0.15;
const CIRCLE_FADE = 0.4;
const CIRCLE_LIGHT = { radius: 3.5, intensity: 0.8 };
// A strike: the bolt falls from this height, its top up to SKEW off the vertical; ring diameter and life; the flash.
const STRIKE_HEIGHT = 16;
const STRIKE_SKEW = 1.4;
const STRIKE_RUN = 0.035;
const STRIKE_HOLD = 0.1;
const STRIKE_FADE = 0.08;
const STRIKE_WIDTH = 0.6;
const STRIKE_JAG = 0.85;
const STRIKE_BURST = 1.5;
const RING_SIZE = 4.4;
const RING_LIFE = 0.45;
const STRIKE_FLASH = { radius: 7, intensity: 2.6, time: 0.35 };
// Two outcomes of one strike (a shield broken, then the damage left) come within this many seconds: one impact.
const SAME_STRIKE = 0.05;
// Outcomes of a strike that show its bolt: it hit, a shield or a bubble took it, or the target dodged it.
const STRIKE_OUTCOMES = new Set<CombatEvent["kind"]>(["damage", "absorbed", "evaded", "parried", "immune"]);
// A strike sent back by the Dawn Blade's umbrellas: how far in front of her they stand (m); wider and longer to go
// out than one from the sky, its light on the sand low: seen from above over bright ground, it was lost in its own flash.
const UMBRELLA_FRONT = 0.95;
const BACK = { width: 1.3, jag: 0.45, hold: 0.17, flash: 0.7 };
// The ray rising from the hand at the release.
const RAY_HEIGHT = 14;
const RAY_RUN = 0.12;
// Light Step: the standing streak where the Priest leaves (seconds, height of the flame as a share of a hand flame),
// the ribbon along the ground (seconds, height above the ground, width), the jump between two frames (m) that tells
// it has landed (a blink, not a run), and seconds to wait for it.
const RISE_TIME = 0.2;
const RISE_STRETCH = 7;
const RISE_SIZE = 2.2;
const COMET_RUN = 0.2;
const COMET_HEIGHT = 0.35;
const COMET_WIDTH = 0.9;
const STEP_JUMP = 1.5;
const STEP_WAIT = 0.8;
const LANDING_FLASH = { radius: 4.5, intensity: 1.6, time: 0.3 };
// The halo: its light (radius as a share of the halo's, strength, and more at each heal), a glint on each ally healed.
const HALO_LIGHT = { share: 1, intensity: 0.9, pulse: 0.9 };
const HALO_FADE_IN = 0.15;
const HALO_FADE_OUT = 0.35;
const GLINT = 0.55;
const MARK_LIFT = 0.04;

// Holy Shockwave: the seal under the Priest (the size of Smite's circle) and how long it shines; the ring's run to the
// edge and its fading; the flames in the hands (size, gone in HANDS_OUT); the flash; the star on each enemy thrown, and
// the ribbon along the ground to where it lands (its height, width); the broken star in a hand whose cast is cut.
const SEAL_SIZE = CIRCLE_SIZE;
const SEAL_LIFE = 0.5;
const WAVE_RUN = 0.18;
const WAVE_FADE = 0.25;
const HANDS_SIZE = 1.3;
const HANDS_OUT = 0.35;
const WAVE_FLASH = { radius: 7, intensity: 2.4, time: 0.35 };
const THROWN_BURST = 1.2;
const SKID_HEIGHT = 0.3;
const SKID_WIDTH = 0.7;
const CUT_BURST = 0.6;
// A throw not seen by then did not happen; the dust waits a little after the server ends it (the body shown runs
// behind); the ribbon then runs from where it left to where it stopped.
const THROW_WAIT = 0.6;
const LANDING_LAG = 0.1;
const SKID_RUN = 0.12;
// Reach of the wave on the client: the server's radius, and a little more for the positions lagging behind.
const WAVE_SLACK = 0.5;

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);

export class HolyFx {
  private hands = new Map<string, Hand>();
  private circles: Circle[] = [];
  private rings: Ring[] = [];
  private flashes: Flash[] = [];
  private halos: Halo[] = [];
  private steps: Step[] = [];
  private waves: Wave[] = [];
  private throws: Throw[] = [];
  private later: Later[] = [];
  // An enemy thrown by a Shockwave lands (a crown of dust: see Game).
  onLanding: ((actor: HolyActor) => void) | null = null;
  private lastStrikes = new Map<string, number>();
  private time = 0;
  // The spells of the priest with a moon on its back.
  private readonly moon: MoonFx;
  // Those of the hermit on its donkey.
  private readonly hermit: HermitFx;
  private readonly divine: DivineFx;
  private readonly skyHand: SkyHandFx;
  private readonly point = new Vector3();
  private readonly other = new Vector3();

  constructor(
    scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
  ) {
    this.moon = new MoonFx(bolts, marks);
    this.hermit = new HermitFx(bolts, this.moon);
    this.divine = new DivineFx(scene, bolts, marks);
    this.skyHand = new SkyHandFx(scene, bolts, marks);
    this.skyHand.onLanding = (actor) => this.onLanding?.(actor);
  }

  rehearse(): Rehearsal {
    return this.divine.rehearse();
  }

  // Each frame: the hands, circles and marks follow the characters.
  update(dt: number, actors: Iterable<HolyActor>, byId: (id: string) => HolyActor | undefined) {
    this.time += dt;
    for (let i = this.later.length - 1; i >= 0; i--) {
      if (this.later[i].at > this.time) continue;
      const due = this.later[i];
      this.later.splice(i, 1);
      due.run();
    }
    // (Gone through twice: the game gives an iterator, spent after one.)
    const all = [...actors];
    this.moon.update(dt, all);
    this.hermit.update(dt, all);
    this.divine.update(dt, all);
    this.skyHand.update(dt);
    this.updateHands(dt, all);
    for (let i = this.circles.length - 1; i >= 0; i--) this.updateCircle(this.circles[i], dt, byId);
    for (let i = this.rings.length - 1; i >= 0; i--) this.updateRing(this.rings[i], dt);
    for (let i = this.halos.length - 1; i >= 0; i--) this.updateHalo(this.halos[i], dt);
    for (let i = this.steps.length - 1; i >= 0; i--) this.updateStep(this.steps[i], dt);
    for (let i = this.waves.length - 1; i >= 0; i--) this.updateWave(this.waves[i], dt);
    for (let i = this.throws.length - 1; i >= 0; i--) this.updateThrow(this.throws[i], dt);
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const flash = this.flashes[i];
      flash.age += dt;
      if (flash.age >= flash.time) this.flashes.splice(i, 1);
    }
    this.marks.setTime(this.time);
  }

  // A spell went off (the server's "ability" event). around: the characters near enough to be thrown by a Shockwave
  // (it sends no outcome: the enemies in its reach are found here, as the server does, before their next move).
  onAbility(abilityId: string, caster: HolyActor | undefined, target: HolyActor | undefined, around: Iterable<HolyActor> = []) {
    if (!caster) return;
    if (caster.moonTop?.(this.point)) this.moon.onAbility(abilityId, caster, target);
    this.hermit.onAbility(abilityId, caster, target);
    this.divine.onAbility(abilityId, caster, target);
    if (abilityId === "smite") this.released(caster, target);
    else if (abilityId === "lightStep") this.stepped(caster);
    else if (abilityId === "faithCall") this.skyHand.call(caster, target ?? caster);
    else if (abilityId === "holyShockwave") this.shockwave(caster, around);
  }

  // An outcome: a Smite strike lands (damage, or taken by a shield or a bubble, or dodged: the bolt still falls), or
  // Light Step heals an ally.
  onCombat(event: CombatEvent, source: HolyActor | undefined, target: HolyActor | undefined) {
    if (!target) return;
    this.divine.onCombat(event, source, target);
    if (event.dot) return;
    this.moon.onCombat(event, source, target);
    this.hermit.onCombat(event, source, target);
    if (event.abilityId === "smite" && strikesOf(getAbility("smite"))) {
      if (!STRIKE_OUTCOMES.has(event.kind)) return;
      // Wall-clock time: several outcomes reaching the same frame (after a hitch) are still told apart.
      const now = performance.now() / 1000;
      const key = `${event.sourceId}:${event.targetId}`;
      const last = this.lastStrikes.get(key);
      // (A parry stops a strike whole: each one is a strike of its own.)
      if (event.kind !== "parried" && last !== undefined && now - last < SAME_STRIKE) return;
      this.lastStrikes.set(key, now);
      // (Not before the ray of the moon has reached the sky.)
      const wait = source?.moonTop?.(this.point) ? this.moon.wait(source) : 0;
      if (wait > 0) this.later.push({ at: this.time + wait, run: () => target.root.isDisposed() || this.strike(target, source) });
      else this.strike(target, source);
      // Stopped by the Dawn Blade's umbrellas: the strikes go back to the Priest, one after the other.
      const back = event.kind === "parried" && event.amount ? strikesBack(getAbility("smite"), event.amount) : null;
      for (let i = 1; source && back && i <= back.count; i++) {
        this.later.push({ at: this.time + i * back.interval, run: () => source.root.isDisposed() || !source.isAlive || target.root.isDisposed() || !target.isAlive || this.strikeBack(target, source) });
      }
    } else if (event.abilityId === "lightStep" && event.kind === "heal") {
      target.root.getAbsolutePosition().addToRef(new Vector3(0, BODY_CENTER, 0), this.point);
      this.bolts.burst(PALETTE, this.point, UP.scale(-1), GLINT);
    }
  }

  // The light the Priest's spells give off.
  lights(out: SpellLight[]) {
    this.moon.lights(out);
    this.hermit.lights(out);
    this.divine.lights(out);
    this.skyHand.lights(out);
    const color = this.bolts.colorOf(PALETTE);
    if (!color) return;
    for (const hand of this.hands.values()) {
      if (hand.size <= 0.01) continue;
      out.push({ x: hand.at.x, y: hand.at.y, z: hand.at.z, radius: HAND_LIGHT.radius, intensity: HAND_LIGHT.intensity * Math.min(1, hand.size), color });
    }
    for (const circle of this.circles) {
      const strength = circle.light * circle.alpha;
      if (strength <= 0.01) continue;
      out.push({ x: circle.at.x, y: circle.at.y + 0.6, z: circle.at.z, radius: CIRCLE_LIGHT.radius, intensity: CIRCLE_LIGHT.intensity * strength, color });
    }
    for (const flash of this.flashes) {
      const fade = 1 - flash.age / flash.time;
      out.push({ x: flash.at.x, y: flash.at.y, z: flash.at.z, radius: flash.radius, intensity: flash.intensity * fade * fade, color });
    }
    for (const wave of this.waves) {
      const strength = 1 - Math.min(1, wave.age / SEAL_LIFE);
      if (strength <= 0.01) continue;
      out.push({ x: wave.at.x, y: wave.at.y + 0.6, z: wave.at.z, radius: wave.radius, intensity: CIRCLE_LIGHT.intensity * strength, color });
    }
    for (const halo of this.halos) {
      const strength = this.haloAlpha(halo);
      if (strength <= 0.01) continue;
      const pulse = this.haloPulse(halo);
      out.push({
        x: halo.at.x,
        y: halo.at.y + 0.8,
        z: halo.at.z,
        radius: halo.radius * HALO_LIGHT.share,
        intensity: (HALO_LIGHT.intensity + HALO_LIGHT.pulse * pulse) * strength,
        color,
      });
    }
  }

  clear() {
    this.moon.clear();
    this.hermit.clear();
    this.divine.clear();
    this.skyHand.clear();
    for (const hand of this.hands.values()) this.dropHand(hand);
    this.hands.clear();
    for (const circle of this.circles) this.giveMark(circle.mark);
    for (const ring of this.rings) this.giveMark(ring.mark);
    for (const halo of this.halos) this.giveMark(halo.mark);
    for (const step of this.steps) this.dropRise(step);
    for (const wave of this.waves) this.dropWave(wave);
    this.waves = [];
    this.throws = [];
    this.circles = [];
    this.rings = [];
    this.halos = [];
    this.steps = [];
    this.flashes = [];
    this.later = [];
    this.lastStrikes.clear();
  }

  dispose() {
    this.clear();
    this.divine.dispose();
    this.skyHand.dispose();
  }

  // --- Smite ---

  private updateHands(dt: number, actors: Iterable<HolyActor>) {
    const seen = new Set<string>();
    for (const actor of actors) {
      let wanted = 0;
      if (actor.isAlive && actor.root.isEnabled()) {
        const { castAbility, castElapsed, castDuration } = actor.state;
        if (HOLY_CASTS.has(castAbility) && castDuration > 0) {
          const share = Math.min(1, castElapsed / castDuration);
          const grow = Math.min(1, share / CAST_PEAK);
          wanted = CAST_SIZE * (share < CAST_PEAK ? grow * grow * (3 - 2 * grow) : 1 - (1 - HAND_KEPT) * ((share - CAST_PEAK) / (1 - CAST_PEAK)));
          if (castAbility === "smite") this.ensureCircle(actor);
        } else if (actor.hasEffect("quickened")) {
          wanted = QUICK_SIZE * (1 + 0.15 * Math.sin(this.time * 7));
        }
        // It fills the moon on its back, or the horn of its donkey, instead.
        if (wanted > 0 && (actor.moonTop?.(this.point) || actor.spellSource?.("horn", this.point))) wanted = 0;
      }
      let hand = this.hands.get(actor.sessionId);
      if (wanted <= 0 && !hand) continue;
      seen.add(actor.sessionId);
      if (!hand) {
        const flame = this.bolts.takePiece("flame", PALETTE);
        const halo = this.bolts.takePiece("halo", PALETTE);
        if (!flame || !halo) continue;
        hand = { actor, flame, halo, size: 0, at: new Vector3() };
        this.hands.set(actor.sessionId, hand);
      }
      // Grows with the cast; goes out in HAND_OUT once there is nothing left to hold.
      hand.size = wanted > 0 ? wanted : Math.max(0, hand.size - (dt / HAND_OUT) * CAST_SIZE);
      if (hand.size <= 0) {
        this.dropHand(hand);
        this.hands.delete(actor.sessionId);
        continue;
      }
      // Held up in the raised hand, just above the grip of the staff.
      actor.handPosition(hand.at, "staff").addInPlaceFromFloats(0, HAND_LIFT, 0);
      this.bolts.placeFlame(hand.flame, hand.halo, hand.at, hand.size);
    }
    // A character gone (left the match): its flame goes with it.
    for (const [id, hand] of this.hands) {
      if (seen.has(id)) continue;
      this.dropHand(hand);
      this.hands.delete(id);
    }
  }

  private dropHand(hand: Hand) {
    this.bolts.givePiece(hand.flame);
    this.bolts.givePiece(hand.halo);
  }

  // A cast of Smite under way: its circle under the target.
  private ensureCircle(caster: HolyActor) {
    const targetId = caster.state.castTarget;
    if (!targetId) return;
    // This cast's circle already went off (the "ability" message comes before the patch that ends the cast).
    if (this.circles.some((c) => c.casterId === caster.sessionId && c.castSeq === caster.state.castSeq && c.released)) return;
    let circle = this.circles.find((c) => c.casterId === caster.sessionId && c.stopped === null && !c.released);
    if (circle && circle.targetId !== targetId) {
      // A new cast at another target (the last one was set back or cancelled): the old circle fades.
      circle.stopped = CIRCLE_GRACE;
      circle = undefined;
    }
    const share = caster.state.castDuration > 0 ? Math.min(1, caster.state.castElapsed / caster.state.castDuration) : 1;
    if (!circle) circle = this.newCircle(caster.sessionId, targetId, caster.state.castSeq);
    circle.progress = Math.max(circle.progress, Math.min(1, share / 0.6));
    circle.light = share * share;
  }

  private newCircle(casterId: string, targetId: string, castSeq: number | null): Circle {
    const mark = this.takeMark("holyRunes");
    const circle: Circle = { casterId, castSeq, targetId, mark, progress: 0, light: 0, stopped: null, released: false, strikes: 0, alpha: 1, at: new Vector3() };
    mark.mesh.scaling.set(CIRCLE_SIZE, 1, CIRCLE_SIZE);
    this.circles.push(circle);
    return circle;
  }

  private updateCircle(circle: Circle, dt: number, byId: (id: string) => HolyActor | undefined) {
    const caster = byId(circle.casterId);
    const target = byId(circle.targetId);
    if (target && !target.root.isDisposed()) {
      const p = target.root.getAbsolutePosition();
      circle.at.set(p.x, terrainHeight(p.x, p.z), p.z);
    }
    // The cast stopped: the spell goes off (released), or the circle waits a moment for it, then fades.
    const casting = !!caster && caster.state.castAbility === "smite" && caster.state.castTarget === circle.targetId;
    if (!casting && circle.stopped === null) circle.stopped = 0;
    if (circle.stopped !== null) circle.stopped += dt;
    let fading = false;
    if (circle.released) {
      circle.progress = Math.min(1, circle.progress + dt / CIRCLE_QUICK);
      circle.light = 1;
      circle.strikes -= dt;
      fading = circle.strikes <= 0;
    } else fading = circle.stopped !== null && circle.stopped > CIRCLE_GRACE;
    if (fading) circle.alpha -= dt / CIRCLE_FADE;
    if (circle.alpha <= 0) {
      this.giveMark(circle.mark);
      this.circles.splice(this.circles.indexOf(circle), 1);
      return;
    }
    const { mesh, material } = circle.mark;
    mesh.position.set(circle.at.x, circle.at.y + MARK_LIFT, circle.at.z);
    material.setFloat("progress", circle.progress);
    material.setFloat("light", circle.light);
    material.setFloat("alpha", Math.max(0, circle.alpha) * (0.35 + 0.65 * Math.min(1, circle.progress * 3)));
  }

  // Smite goes off: the ray to the sky, and its circle waits for the strikes (drawn at once if it was not cast).
  private released(caster: HolyActor, target: HolyActor | undefined) {
    // (Out of the moon on its back: see MoonFx; straight from the horn: see strike.)
    if (!caster.moonTop?.(this.point) && !caster.spellSource?.("horn", this.point)) {
      const hand = caster.handPosition(new Vector3(), "staff").addInPlaceFromFloats(0, HAND_LIFT, 0);
      this.bolts.streak(PALETTE, hand, hand.add(new Vector3(0, RAY_HEIGHT, 0)), RAY_RUN, { width: 0.32, tail: 0.8, hold: 0.05, fade: 0.2 });
      this.bolts.tonguesAt(PALETTE, hand, UP);
    }
    if (!target) return;
    let circle = this.circles.find((c) => c.casterId === caster.sessionId && c.targetId === target.sessionId && !c.released);
    if (!circle) circle = this.newCircle(caster.sessionId, target.sessionId, null);
    const strikes = strikesOf(getAbility("smite"));
    circle.released = true;
    circle.alpha = 1;
    circle.strikes = (strikes ? (strikes.count - 1) * strikes.interval : 0) + 0.6;
  }

  // A strike the umbrellas send back: the same lightning, straight from them to the Priest.
  private strikeBack(blade: HolyActor, priest: HolyActor) {
    const from = blade.root.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
    const p = priest.root.getAbsolutePosition();
    const to = new Vector3(p.x, p.y + BODY_CENTER, p.z);
    const direction = to.subtract(from);
    const distance = direction.length();
    if (distance < 1e-3) return;
    direction.scaleInPlace(1 / distance);
    from.addInPlace(direction.scale(Math.min(UMBRELLA_FRONT, distance / 2)));
    this.bolts.streak(PALETTE, from, to, STRIKE_RUN, { width: BACK.width, tail: 1, hold: BACK.hold, fade: STRIKE_FADE, jag: BACK.jag, light: false });
    this.land(p, direction, BACK.flash);
  }

  // One strike: a bolt falls on the target, a star and puffs in front of it, a ring on the ground, a flash.
  private strike(target: HolyActor, source: HolyActor | undefined) {
    const p = target.root.getAbsolutePosition();
    const ground = new Vector3(p.x, terrainHeight(p.x, p.z) + 0.05, p.z);
    const horn = source?.root.isEnabled() ? source.spellSource?.("horn", this.other) : null;
    if (horn) this.hermit.strike(horn.clone(), new Vector3(p.x, p.y + BODY_CENTER, p.z));
    const angle = Math.random() * Math.PI * 2;
    const skew = STRIKE_SKEW * (0.4 + 0.6 * Math.random());
    const top = ground.add(new Vector3(Math.cos(angle) * skew, STRIKE_HEIGHT, Math.sin(angle) * skew));
    if (!horn) this.bolts.streak(PALETTE, top, ground, STRIKE_RUN, { width: STRIKE_WIDTH, tail: 1, hold: STRIKE_HOLD, fade: STRIKE_FADE, jag: STRIKE_JAG, light: false });
    // The impact in front of the target, on its caster's side (or else from above).
    const incoming = source ? p.subtract(source.root.getAbsolutePosition()) : new Vector3(0, -1, 0);
    incoming.y = 0;
    if (incoming.lengthSquared() < 1e-4) incoming.set(0, -1, 0);
    incoming.normalize();
    this.land(p, incoming);
  }

  // The impact of a strike on whoever stands at p: its burst on the side it comes from, the ring on the ground, the flash.
  private land(p: Vector3, incoming: Vector3, flash = STRIKE_FLASH.intensity) {
    const ground = new Vector3(p.x, terrainHeight(p.x, p.z) + 0.05, p.z);
    const center = new Vector3(p.x, p.y + BODY_CENTER, p.z).subtract(incoming.scale(0.45));
    this.bolts.burst(PALETTE, center, incoming, STRIKE_BURST);
    const ring = this.takeMark("fxRing");
    ring.mesh.position.set(ground.x, ground.y - 0.05 + MARK_LIFT, ground.z);
    ring.mesh.scaling.set(RING_SIZE, 1, RING_SIZE);
    ring.material.setFloat("life", 0);
    this.rings.push({ mark: ring, age: 0 });
    this.flashes.push({ at: new Vector3(p.x, p.y + 1.6, p.z), age: 0, ...STRIKE_FLASH, intensity: flash });
  }

  private updateRing(ring: Ring, dt: number) {
    ring.age += dt;
    if (ring.age >= RING_LIFE) {
      this.giveMark(ring.mark);
      this.rings.splice(this.rings.indexOf(ring), 1);
      return;
    }
    ring.mark.material.setFloat("life", ring.age / RING_LIFE);
  }

  // --- Light Step ---

  // The Priest leaves: a standing streak where it stands, and the halo there; the landing comes when it has moved.
  private stepped(caster: HolyActor) {
    const p = caster.root.getAbsolutePosition();
    const from = new Vector3(p.x, terrainHeight(p.x, p.z), p.z);
    const flame = this.bolts.takePiece("flame", PALETTE);
    const halo = this.bolts.takePiece("halo", PALETTE);
    this.steps.push({ actor: caster, from, age: 0, rise: flame && halo ? { flame, halo } : null, last: from.clone() });
    this.bolts.tonguesAt(PALETTE, from.add(new Vector3(0, 0.3, 0)), UP);
    const effect = haloOf(getAbility("lightStep"));
    if (!effect) return;
    const mark = this.takeMark("holyDisc");
    mark.mesh.position.set(from.x, from.y + MARK_LIFT, from.z);
    mark.mesh.scaling.set(effect.radius * 2, 1, effect.radius * 2);
    this.halos.push({ mark, at: from, age: 0, duration: effect.duration, interval: effect.interval, radius: effect.radius });
  }

  private updateStep(step: Step, dt: number) {
    step.age += dt;
    // The standing streak: shoots up, thins and goes.
    if (step.rise) {
      const share = step.age / RISE_TIME;
      if (share >= 1) this.dropRise(step);
      else {
        this.point.copyFrom(step.from).addInPlaceFromFloats(0, 0.1, 0);
        const size = RISE_SIZE * (1 - share * share);
        this.bolts.placeFlame(step.rise.flame, step.rise.halo, this.point, size, 1 + (RISE_STRETCH - 1) * Math.min(1, share * 3));
      }
    }
    const p = step.actor.root.getAbsolutePosition();
    const jump = Math.hypot(p.x - step.last.x, p.z - step.last.z);
    step.last.set(p.x, step.from.y, p.z);
    const landed = jump >= STEP_JUMP;
    if (!landed && step.age < STEP_WAIT) return;
    this.steps.splice(this.steps.indexOf(step), 1);
    this.dropRise(step);
    // Landed (or did not move: a blink held by a wall): the comet runs along the ground, and its star where it ends.
    // No jump in time (a blink held by a wall): its star where it left.
    const to = landed ? new Vector3(p.x, terrainHeight(p.x, p.z), p.z) : step.from.clone();
    const lift = new Vector3(0, COMET_HEIGHT, 0);
    const direction = to.subtract(step.from);
    direction.y = 0;
    if (direction.lengthSquared() > 1e-4) this.bolts.streak(PALETTE, step.from.add(lift), to.add(lift), COMET_RUN, { width: COMET_WIDTH, tail: 0.7, hold: 0.05, fade: 0.3 });
    else direction.set(0, -1, 0);
    direction.normalize();
    const land = () => {
      this.other.copyFrom(to).addInPlaceFromFloats(0, 0.5, 0);
      this.bolts.burst(PALETTE, this.other, direction, 1);
      this.flashes.push({ at: to.add(new Vector3(0, 1, 0)), age: 0, ...LANDING_FLASH });
    };
    if (!landed) land();
    else this.later.push({ at: this.time + COMET_RUN, run: land });
  }

  private dropRise(step: Step) {
    if (!step.rise) return;
    this.bolts.givePiece(step.rise.flame);
    this.bolts.givePiece(step.rise.halo);
    step.rise = null;
  }

  private updateHalo(halo: Halo, dt: number) {
    halo.age += dt;
    if (halo.age >= halo.duration + HALO_FADE_OUT) {
      this.giveMark(halo.mark);
      this.halos.splice(this.halos.indexOf(halo), 1);
      return;
    }
    const material = halo.mark.material;
    const since = halo.age % halo.interval;
    material.setFloat("alpha", this.haloAlpha(halo));
    material.setFloat("pulse", this.haloPulse(halo));
    material.setFloat("wave", Math.min(1, since / 0.45) * 0.93);
  }

  private haloAlpha(halo: Halo): number {
    const fadeIn = Math.min(1, halo.age / HALO_FADE_IN);
    const fadeOut = 1 - Math.max(0, (halo.age - halo.duration) / HALO_FADE_OUT);
    return Math.max(0, Math.min(fadeIn, fadeOut));
  }

  // Strength of the heal's pulse: at its height at each heal (one every interval from the start), gone in 0.5 s.
  private haloPulse(halo: Halo): number {
    if (halo.age >= halo.duration) return 0;
    const since = halo.age % halo.interval;
    return Math.max(0, 1 - since / 0.5) ** 2;
  }

  // --- Holy Shockwave ---

  private shockwave(caster: HolyActor, around: Iterable<HolyActor>) {
    const ability = getAbility("holyShockwave");
    const radius = ability?.radius ?? 5;
    const p = caster.root.getAbsolutePosition();
    const at = new Vector3(p.x, terrainHeight(p.x, p.z), p.z);
    const seal = this.takeMark("holyRunes");
    seal.mesh.position.set(at.x, at.y + MARK_LIFT, at.z);
    seal.mesh.scaling.set(SEAL_SIZE, 1, SEAL_SIZE);
    seal.material.setFloat("progress", 1);
    seal.material.setFloat("light", 1);
    const ring = this.takeMark("holyWave");
    ring.mesh.position.set(at.x, at.y + MARK_LIFT * 2, at.z);
    ring.mesh.scaling.set(radius * 2, 1, radius * 2);
    const hands: Wave["hands"] = [];
    for (const which of ["free", "staff"] as const) {
      const flame = this.bolts.takePiece("flame", PALETTE);
      const halo = this.bolts.takePiece("halo", PALETTE);
      if (flame && halo) hands.push({ flame, halo, which });
    }
    const wave: Wave = { actor: caster, at, radius, age: 0, seal, ring, hands };
    this.waves.push(wave);
    this.updateWave(wave, 0);
    this.flashes.push({ at: at.add(new Vector3(0, 1.2, 0)), age: 0, ...WAVE_FLASH });
    // Those the server may throw : each is drawn once the server shows it thrown.
    for (const enemy of around) {
      if (enemy === caster || !enemy.isAlive || enemy.state.team === caster.state.team) continue;
      const e = enemy.root.getAbsolutePosition();
      if (Math.hypot(e.x - p.x, e.z - p.z) > radius + WAVE_SLACK) continue;
      this.throws.push({ actor: enemy, from: p.clone(), age: 0, casting: !!enemy.state.castAbility, start: null, landed: null });
    }
  }

  // An enemy thrown back: the star on the Priest's side as it leaves (and in its hand if its cast is cut); when it
  // lands, the ribbon along the ground from where it left to where it stopped, and its dust.
  private updateThrow(item: Throw, dt: number) {
    item.age += dt;
    const actor = item.actor;
    const done = () => this.throws.splice(this.throws.indexOf(item), 1);
    if (!actor.isAlive || actor.root.isDisposed()) return done();
    const thrown = actor.state.forced === "knockback";
    if (!item.start) {
      if (!thrown) {
        if (item.age > THROW_WAIT) done();
        return;
      }
      const e = actor.root.getAbsolutePosition();
      const away = new Vector3(e.x - item.from.x, 0, e.z - item.from.z);
      if (away.lengthSquared() < 1e-4) away.set(0, 0, 1);
      away.normalize();
      this.bolts.burst(PALETTE, new Vector3(e.x, e.y + BODY_CENTER, e.z).subtract(away.scale(0.45)), away, THROWN_BURST);
      if (item.casting) this.bolts.burst(PALETTE, actor.handPosition(new Vector3(), "staff"), DOWN, CUT_BURST);
      item.start = new Vector3(e.x, terrainHeight(e.x, e.z) + SKID_HEIGHT, e.z);
      return;
    }
    if (thrown) return;
    item.landed = (item.landed ?? 0) + dt;
    if (item.landed < LANDING_LAG) return;
    done();
    const e = actor.root.getAbsolutePosition();
    const end = new Vector3(e.x, terrainHeight(e.x, e.z) + SKID_HEIGHT, e.z);
    if (Vector3.DistanceSquared(item.start, end) > 0.25) this.bolts.streak(PALETTE, item.start, end, SKID_RUN, { width: SKID_WIDTH, tail: 0.7, hold: 0.05, fade: 0.3, light: false });
    this.onLanding?.(actor);
  }

  private updateWave(wave: Wave, dt: number) {
    wave.age += dt;
    const sealShare = wave.age / SEAL_LIFE;
    const ringShare = Math.min(1, wave.age / WAVE_RUN);
    const ringFade = Math.max(0, (wave.age - WAVE_RUN) / WAVE_FADE);
    const handsShare = wave.age / HANDS_OUT;
    if (sealShare >= 1 && ringFade >= 1 && handsShare >= 1) {
      this.dropWave(wave);
      this.waves.splice(this.waves.indexOf(wave), 1);
      return;
    }
    wave.seal.material.setFloat("alpha", Math.max(0, 1 - sealShare) ** 2);
    wave.ring.material.setFloat("reach", 1 - (1 - ringShare) ** 2);
    wave.ring.material.setFloat("alpha", Math.max(0, 1 - ringFade));
    if (handsShare >= 1) {
      for (const hand of wave.hands) this.dropHandFlame(hand);
      wave.hands = [];
      return;
    }
    for (const hand of wave.hands) {
      wave.actor.handPosition(this.point, hand.which);
      this.bolts.placeFlame(hand.flame, hand.halo, this.point, HANDS_SIZE * (1 - handsShare));
    }
  }

  private dropHandFlame(hand: { flame: Mesh; halo: Mesh }) {
    this.bolts.givePiece(hand.flame);
    this.bolts.givePiece(hand.halo);
  }

  private dropWave(wave: Wave) {
    for (const hand of wave.hands) this.dropHandFlame(hand);
    wave.hands = [];
    this.giveMark(wave.seal);
    this.giveMark(wave.ring);
  }

  // --- Marks on the ground ---

  private takeMark(kind: "holyRunes" | "fxRing" | "holyDisc" | "holyWave"): Mark {
    return this.marks.take(kind, this.bolts.colorOf(PALETTE)!);
  }

  private giveMark(mark: Mark) {
    this.marks.give(mark);
  }
}
