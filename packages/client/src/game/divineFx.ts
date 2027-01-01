import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import { getAbility, terrainHeight, type CombatEvent } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import { BODY_CENTER } from "./codeVisuals";
import type { FxMark, FxMarks } from "./fxMarks";
import type { SpellLight } from "./spellLights";
import type { Rehearsal } from "./rehearsal";

// The Priest's Divine Shield and Pillar of Light (2026-12-29), out of the bricks of the casters' bolt
// (direction-artistique-sorts.md) and one mesh each of their own.
//
// Divine Shield ("the armour of feathers"): a ribbon of gold goes from the Priest to the ally, and an egg of light closes
// round it from the ground up, made of feathers laid like scales: bright on its outline, hardly there in its middle, so
// that the fighter stays in view. Each blow it takes flares where it lands and runs over the feathers in a wave. When
// it breaks they burst away; when its time is up they go out one by one.
//
// Pillar of Light ("the opening sky"): while it is cast the flame of Smite grows in the hand (HolyFx); then a ray goes up,
// and a sun of light draws itself on the ground at the size of the zone. A ring runs from its centre to its edge: it
// gets there as the pillar falls. Thin rays come down first, then the pillar: a line of light that opens at once to the
// whole zone, bright on its edges and clear inside, and closes back into a line.

const PALETTE = "pretre";

// What it needs of a character (PlayerVisual).
export interface DivineActor {
  sessionId: string;
  root: { getAbsolutePosition(): Vector3; isEnabled(): boolean; isDisposed(): boolean };
  isAlive: boolean;
  // Where the server has it (the body shown runs a little behind).
  state: { x?: number; z?: number };
  hasEffect(kind: "divineShield"): boolean;
  handPosition(out: Vector3, which?: "free" | "staff"): Vector3;
  moonTop?(out: Vector3): Vector3 | null;
  spellSource?(which: "star" | "horn", out: Vector3): Vector3 | null;
}

Effect.ShadersStore.divineSolidVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
varying vec3 vOn;
varying float vFacing;
void main() {
  vec4 at = world * vec4(position, 1.0);
  vOn = position;
  vFacing = abs(dot(normalize(mat3(world) * normal), normalize(cameraPosition - at.xyz)));
  gl_Position = viewProjection * at;
}`;

// The shell of feathers. grow: how far up it has closed (0 to 1); hit, flare, ripple: where the last blow landed, its
// strength, how far its wave has run; gone: the share of its feathers already out.
Effect.ShadersStore.divineShellFragmentShader = `
precision highp float;
varying vec3 vOn;
varying float vFacing;
uniform vec3 color;
uniform vec3 hit;
uniform float time;
uniform float grow;
uniform float flare;
uniform float ripple;
uniform float gone;
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
const float ROWS = 6.0;
const float COLUMNS = 11.0;
void main() {
  vec3 p = normalize(vOn);
  float h = p.y * 0.5 + 0.5;
  float front = grow * 1.15 - h;
  if (front < 0.0) discard;
  // Feathers laid like the scales of an armour, their tips down, each row shifted by half a feather.
  float turn = atan(p.x, p.z) / 6.2831853 + 0.5;
  float y = h * ROWS;
  float row = floor(y);
  float f = y - row;
  float x = fract(turn * COLUMNS + 0.5 * mod(row, 2.0)) - 0.5;
  float tip = 0.62 * (1.0 - sqrt(max(0.0, 1.0 - 4.0 * x * x)));
  bool below = f < tip;
  // Under its tip shows the feather of the row beneath.
  float ownRow = below ? row - 1.0 : row;
  float own = floor(turn * COLUMNS + 0.5 * mod(ownRow, 2.0));
  float seed = hash(vec2(mod(own, COLUMNS), ownRow));
  if (seed * 0.75 + (1.0 - h) * 0.25 < gone) discard;
  float line = 1.0 - smoothstep(0.05, 0.16, abs(f - tip));
  // The quill down the middle of each.
  float ownX = fract(turn * COLUMNS + 0.5 * mod(ownRow, 2.0)) - 0.5;
  float quill = (1.0 - smoothstep(0.02, 0.07, abs(ownX))) * 0.45;
  // (The rows close up at the top and the bottom.)
  float poles = smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(0.9, 1.0, h));
  line *= poles;
  quill *= poles;
  float rim = 1.0 - vFacing;
  float side = smoothstep(0.08, 0.6, rim);
  float body = smoothstep(0.3, 0.8, rim);
  float outline = smoothstep(0.68, 0.84, rim);
  float birth = (1.0 - smoothstep(0.0, 0.2, front)) * step(grow, 0.999);
  float away = acos(clamp(dot(p, hit), -1.0, 1.0));
  float wave = flare * (1.0 - smoothstep(0.0, 0.4, abs(away - ripple * 2.8)));
  float spot = flare * (1.0 - smoothstep(0.1, 0.8, away));
  // A glint that climbs it now and then.
  float glint = 1.0 - smoothstep(0.0, 0.14, abs(h - (fract(time * 0.4) * 2.2 - 0.4)));
  float light = clamp(wave + spot + birth, 0.0, 1.0);
  float alpha = 0.05 + (line + quill * 0.5) * (0.22 + 0.6 * side + 0.3 * glint) + body * (0.2 + 0.32 * seed) + outline * 0.6 + light * (0.35 + 0.6 * line);
  float pale = clamp(line * (0.25 + 0.3 * glint) + outline * 0.6 + light * 0.75, 0.0, 0.92);
  vec3 deep = color * vec3(1.0, 0.82, 0.55);
  vec3 rgb = mix(mix(deep, color, 0.4 + 0.6 * seed), vec3(1.0, 0.985, 0.9), pale);
  gl_FragColor = vec4(rgb, clamp(alpha, 0.0, 0.95));
}`;

// The pillar: an open cylinder, bright where it turns away from the eye, with strands of light running up it.
// light: its strength; core: 1 for the line of light in its middle, filled.
Effect.ShadersStore.divinePillarFragmentShader = `
precision highp float;
varying vec3 vOn;
varying float vFacing;
uniform vec3 color;
uniform float time;
uniform float light;
uniform float core;
float hash(float n) {
  return fract(sin(n * 91.345) * 47453.21);
}
void main() {
  float h = vOn.y + 0.5;
  float turn = atan(vOn.x, vOn.z) / 6.2831853 + 0.5;
  float rim = 1.0 - vFacing;
  float edge = smoothstep(0.62, 0.96, rim);
  float line = smoothstep(0.86, 0.99, rim);
  float cell = turn * 34.0;
  float seed = hash(floor(cell) + 2.0);
  float across = 1.0 - smoothstep(0.1, 0.42, abs(fract(cell) - 0.5));
  float run = fract(h * (1.2 + seed) - time * (1.6 + 1.8 * seed) + seed * 7.0);
  float strand = across * smoothstep(0.0, 0.5, run) * (1.0 - smoothstep(0.72, 0.8, run)) * step(0.35, seed);
  float foot = exp(-h * 16.0);
  float top = 1.0 - smoothstep(0.45, 1.0, h);
  float hollow = edge * 0.5 + line * 0.45 + strand * (0.28 + 0.4 * edge) + foot * 0.45;
  float full = 0.35 + 0.45 * vFacing;
  float alpha = mix(hollow, full, core) * top * light;
  float pale = mix(line * 0.7 + strand * 0.45 + foot * 0.4, 0.55 + 0.45 * vFacing, core);
  gl_FragColor = vec4(mix(color, vec3(1.0, 0.99, 0.93), clamp(pale, 0.0, 1.0)), clamp(alpha, 0.0, 0.95));
}`;

// The sun drawn on the ground, the size of the zone: its rim, a band of runes, rays of a sun reaching out with progress,
// and the ring that runs to the rim (progress: 1 there). light: its heat as the pillar nears.
Effect.ShadersStore.holySunFragmentShader = `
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
  float ink = line(r - 0.95, 0.03) + line(r - 0.8, 0.014);
  float glow = smoothstep(0.7, 0.95, r) * (1.0 - smoothstep(0.95, 1.0, r)) * 0.45;
  float cells = 26.0;
  float at = fract(turn + time * 0.012) * cells;
  float u = fract(at) - 0.5;
  float v = (r - 0.875) / 0.055;
  float rune = 0.0;
  if (abs(v) < 1.0) {
    float h = hash(floor(at) + 3.0);
    rune += line(u, 0.12) * step(abs(v), 0.85);
    rune += line(v - (h - 0.5) * 1.2 + u * 1.6, 0.3) * step(abs(u), 0.3);
  }
  // Rays of a sun, long and short in turn.
  float ray = fract(turn * 16.0) - 0.5;
  float odd = mod(floor(turn * 16.0), 2.0);
  float reach = mix(0.74, 0.5, odd) * smoothstep(0.0, 0.7, progress);
  float taper = clamp((reach - r) / max(reach - 0.16, 0.01), 0.0, 1.0);
  float rays = (1.0 - smoothstep(0.24 * taper, 0.24 * taper + 0.04, abs(ray))) * step(0.16, r) * step(r, reach);
  float sun = line(r - 0.14, 0.03);
  float front = progress * 0.95;
  float ring = line(r - front, 0.045) + (r < front ? smoothstep(front - 0.28, front, r) * 0.22 : 0.0);
  vec3 tone = mix(color, vec3(1.0), 0.2 + 0.45 * light);
  vec3 rgb = tone * (clamp(ink + rune, 0.0, 1.0) * (0.75 + 0.5 * light) + sun * 0.7) + color * (glow * (0.7 + light) + rays * (0.2 + 0.3 * light)) + mix(color, vec3(1.0), 0.6) * ring;
  gl_FragColor = vec4(rgb * alpha, 1.0);
}`;

// The shield: its size (m), seconds to close, for a blow to run over it, to burst, to go out.
const SHELL = { width: 2.6, height: 2.8, grow: 0.34, blow: 0.45, burst: 0.3, out: 0.55 };
const SHELL_LIGHT = { radius: 3.2, intensity: 0.45, blow: 0.7 };
const GIVEN = { run: 0.16, width: 0.6, arc: 0.9 };
const GIVEN_LIGHT = { radius: 4.5, intensity: 0.9, time: 0.4 };
const GIVEN_RING = 3.2;
const BREAK_LIGHT = { radius: 5, intensity: 1, time: 0.35 };

// The pillar: height (m), seconds to open, to stay, to close; its line of light (radius, seconds).
const PILLAR = { height: 13, open: 0.12, stay: 0.28, close: 0.42, core: 0.42, coreTime: 0.24 };
// (Moderate lights: gold soon drowns the orange sand, and the fighters must stay in view.)
const PILLAR_LIGHT = { radius: 9, intensity: 1.2, time: 0.6 };
const SUN_LIGHT = { radius: 1.3, intensity: 0.9 };
// The sun's rim stands at this share of its square.
const SUN_RIM = 0.95;
const SUN_FADE = { in: 0.12, out: 0.16 };
// The rays that come down before it (shares of the wait), and the line of light it opens from (m above, s).
const HERALDS = [0.3, 0.46, 0.6, 0.71, 0.8, 0.87, 0.93];
const HERALD = { height: 11, run: 0.13, width: 0.26 };
const FALL = { height: 16, run: 0.07, width: 1.1 };
const SPARKS = 9;
const SPARK = { width: 0.2, tail: 0.45, hold: 0, fade: 0.18, light: false, ease: 0.6 };
const HIT_BURST = 1.25;
const RISE = { height: 14, run: 0.12, width: 0.36 };
const MARK_LIFT = 0.04;

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);

interface Shell {
  actor: DivineActor;
  mesh: Mesh;
  age: number;
  hit: Vector3;
  blow: number;
  // Seconds since the shield went (null: it holds), and whether a blow broke it (the server says so).
  left: number | null;
  broken: boolean;
}

interface Pillar {
  at: Vector3;
  radius: number;
  delay: number;
  age: number;
  sun: FxMark | null;
  heralds: number;
  fallen: boolean;
  wall: Mesh | null;
  core: Mesh | null;
}

interface Flash {
  at: Vector3;
  age: number;
  radius: number;
  intensity: number;
  time: number;
}

type Solid = "shell" | "pillar";

// Where a spell leaves its Priest: the moon on its back, the sun of its crook, or the hand that holds the staff.
export function castSource(caster: DivineActor): Vector3 {
  const out = new Vector3();
  return caster.moonTop?.(out) ?? caster.spellSource?.("star", out) ?? caster.handPosition(out, "staff").addInPlaceFromFloats(0, 0.18, 0);
}

export class DivineFx {
  private shells = new Map<string, Shell>();
  private pillars: Pillar[] = [];
  private rings: { mark: FxMark; age: number }[] = [];
  private flashes: Flash[] = [];
  private free: Record<Solid, Mesh[]> = { shell: [], pillar: [] };
  private made: Mesh[] = [];
  private time = 0;
  private readonly point = new Vector3();

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
  ) {}

  update(dt: number, actors: readonly DivineActor[]) {
    this.time += dt;
    for (const actor of actors) {
      if (!actor.isAlive || !actor.hasEffect("divineShield") || !actor.root.isEnabled()) continue;
      const shell = this.shells.get(actor.sessionId);
      if (shell && shell.left === null) continue;
      // (Given again while the last one goes out.)
      if (shell) this.give("shell", shell.mesh);
      this.shells.set(actor.sessionId, { actor, mesh: this.take("shell"), age: 0, hit: UP.clone(), blow: Infinity, left: null, broken: false });
    }
    for (const [id, shell] of this.shells) if (!this.updateShell(shell, dt)) this.shells.delete(id);
    for (let i = this.pillars.length - 1; i >= 0; i--) if (!this.updatePillar(this.pillars[i], dt)) this.pillars.splice(i, 1);
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i];
      ring.age += dt;
      if (ring.age >= RING_LIFE) {
        this.marks.give(ring.mark);
        this.rings.splice(i, 1);
      } else ring.mark.material.setFloat("life", ring.age / RING_LIFE);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].age += dt;
      if (this.flashes[i].age >= this.flashes[i].time) this.flashes.splice(i, 1);
    }
  }

  // A spell went off (the server's "ability" event).
  onAbility(abilityId: string, caster: DivineActor, target: DivineActor | undefined) {
    if (abilityId === "divineShield") this.shield(caster, target ?? caster);
    else if (abilityId === "lightPillar") this.pillar(caster, target ?? caster);
  }

  onCombat(event: CombatEvent, source: DivineActor | undefined, target: DivineActor) {
    if (event.kind === "absorbed" && event.detail) {
      const shell = this.shells.get(target.sessionId);
      if (shell && event.detail === "shieldBroken") shell.broken = true;
      // (A bleed wears it down without a flare at each tick.)
      if (!event.dot) this.blow(target, source);
    } else if (event.abilityId === "lightPillar" && event.kind === "damage") {
      const p = target.root.getAbsolutePosition();
      this.bolts.burst(PALETTE, this.point.set(p.x, p.y + BODY_CENTER * 0.6, p.z), DOWN, HIT_BURST);
    }
  }

  lights(out: SpellLight[]) {
    const color = this.bolts.colorOf(PALETTE);
    if (!color) return;
    for (const shell of this.shells.values()) {
      const p = shell.mesh.position;
      const fade = shell.left === null ? Math.min(1, shell.age / SHELL.grow) : 1 - shell.left / this.leaving(shell);
      const blow = Math.max(0, 1 - shell.blow / SHELL.blow);
      if (fade > 0.01) out.push({ x: p.x, y: p.y, z: p.z, radius: SHELL_LIGHT.radius, intensity: (SHELL_LIGHT.intensity + SHELL_LIGHT.blow * blow) * fade, color });
    }
    for (const { at, age, delay, radius } of this.pillars) {
      if (age < delay) out.push({ x: at.x, y: at.y + 0.6, z: at.z, radius: radius * SUN_LIGHT.radius, intensity: SUN_LIGHT.intensity * (0.25 + 0.75 * (age / delay) ** 2), color });
    }
    for (const { at, age, radius, intensity, time } of this.flashes) {
      const fade = 1 - age / time;
      out.push({ x: at.x, y: at.y, z: at.z, radius, intensity: intensity * fade * fade, color });
    }
  }

  clear() {
    for (const shell of this.shells.values()) this.give("shell", shell.mesh);
    this.shells.clear();
    for (const pillar of this.pillars) this.dropPillar(pillar);
    this.pillars = [];
    for (const ring of this.rings) this.marks.give(ring.mark);
    this.rings = [];
    this.flashes = [];
  }

  dispose() {
    this.clear();
    for (const mesh of this.made) {
      mesh.material?.dispose();
      mesh.dispose();
    }
    this.made = [];
    this.free = { shell: [], pillar: [] };
  }

  // --- Divine Shield ---

  private shield(caster: DivineActor, target: DivineActor) {
    const from = castSource(caster);
    const body = () => {
      if (target.root.isDisposed()) return null;
      const p = target.root.getAbsolutePosition();
      return new Vector3(p.x, p.y + BODY_CENTER, p.z);
    };
    const to = body();
    if (!to) return;
    this.bolts.tonguesAt(PALETTE, from, UP);
    if (target !== caster) this.bolts.streak(PALETTE, from, to, GIVEN.run, { width: GIVEN.width, tail: 0.8, hold: 0.04, fade: 0.28, arc: GIVEN.arc, follow: body });
    const ground = this.ground(to.x, to.z);
    this.ring(ground, GIVEN_RING);
    this.flashes.push({ at: to, age: 0, ...GIVEN_LIGHT });
  }

  // A blow the shield took: it flares on the side it came from.
  private blow(target: DivineActor, source: DivineActor | undefined) {
    const shell = this.shells.get(target.sessionId);
    if (!shell || shell.left !== null) return;
    shell.blow = 0;
    if (!source || source === target) {
      shell.hit.copyFrom(UP);
      return;
    }
    source.root.getAbsolutePosition().subtractToRef(target.root.getAbsolutePosition(), shell.hit);
    shell.hit.y = 0;
    if (shell.hit.lengthSquared() < 1e-4) shell.hit.set(0, 0, 1);
    shell.hit.normalize();
    shell.hit.y = 0.25;
    shell.hit.normalize();
  }

  // False once it is gone.
  private updateShell(shell: Shell, dt: number): boolean {
    const { actor, mesh } = shell;
    const gone = actor.root.isDisposed();
    shell.age += dt;
    shell.blow += dt;
    if (shell.left !== null) shell.left += dt;
    else if (gone || !actor.isAlive || !actor.hasEffect("divineShield")) {
      shell.left = 0;
      shell.broken ||= !actor.isAlive;
      if (shell.broken) {
        this.bolts.burst(PALETTE, mesh.position, shell.hit.scale(-1), 1.3);
        this.flashes.push({ at: mesh.position.clone(), age: 0, ...BREAK_LIGHT });
      }
    }
    const leaving = shell.left === null ? 0 : shell.left / this.leaving(shell);
    if (leaving >= 1) {
      this.give("shell", mesh);
      return false;
    }
    if (!gone) mesh.position.copyFrom(actor.root.getAbsolutePosition()).addInPlaceFromFloats(0, SHELL.height * 0.44, 0);
    mesh.setEnabled(gone || actor.root.isEnabled());
    const grow = Math.min(1, shell.age / SHELL.grow);
    // It closes a little too wide, then settles; broken, it is blown outwards.
    const settle = 1 + 0.1 * (1 - grow) + 0.03 * Math.max(0, 1 - shell.blow / (SHELL.blow * 0.5));
    const size = settle * (shell.broken && shell.left !== null ? 1 + 0.35 * (1 - (1 - leaving) ** 2) : 1);
    mesh.scaling.set(SHELL.width * size, SHELL.height * size, SHELL.width * size);
    const material = mesh.material as ShaderMaterial;
    material.setFloat("time", this.time);
    material.setFloat("grow", 1 - (1 - grow) ** 2);
    material.setVector3("hit", shell.hit);
    material.setFloat("ripple", Math.min(1, shell.blow / SHELL.blow));
    material.setFloat("flare", shell.broken && shell.left !== null ? 1 : Math.max(0, 1 - shell.blow / SHELL.blow));
    material.setFloat("gone", leaving);
    return true;
  }

  private leaving(shell: Shell): number {
    return shell.broken ? SHELL.burst : SHELL.out;
  }

  // --- Pillar of Light ---

  private pillar(caster: DivineActor, target: DivineActor) {
    const ability = getAbility("lightPillar");
    const eruption = ability?.effects.find((effect) => effect.type === "eruption");
    if (!ability?.radius || eruption?.type !== "eruption") return;
    // (Its ray leaves the moon by itself, a little before: see MoonFx.)
    if (!caster.moonTop?.(this.point)) {
      const from = castSource(caster);
      this.bolts.streak(PALETTE, from, from.add(new Vector3(0, RISE.height, 0)), RISE.run, { width: RISE.width, tail: 0.8, hold: 0.05, fade: 0.2 });
      this.bolts.tonguesAt(PALETTE, from, UP);
    }
    const p = target.root.getAbsolutePosition();
    const at = this.ground(target.state.x ?? p.x, target.state.z ?? p.z);
    const sun = this.marks.take("holySun", this.bolts.colorOf(PALETTE)!);
    const size = (ability.radius * 2) / SUN_RIM;
    sun.mesh.position.set(at.x, at.y + MARK_LIFT, at.z);
    sun.mesh.scaling.set(size, 1, size);
    const pillar: Pillar = { at, radius: ability.radius, delay: eruption.delay, age: 0, sun, heralds: 0, fallen: false, wall: null, core: null };
    this.pillars.push(pillar);
    this.updatePillar(pillar, 0);
  }

  // False once it is over.
  private updatePillar(pillar: Pillar, dt: number): boolean {
    pillar.age += dt;
    const { at, radius, delay, sun } = pillar;
    const share = Math.min(1, pillar.age / delay);
    const since = pillar.age - delay;
    if (sun) {
      const fade = since > 0 ? 1 - since / SUN_FADE.out : Math.min(1, pillar.age / SUN_FADE.in);
      if (fade <= 0 && since > 0) {
        this.marks.give(sun);
        pillar.sun = null;
      } else {
        sun.material.setFloat("alpha", fade);
        sun.material.setFloat("progress", share);
        sun.material.setFloat("light", share * share);
      }
    }
    // Rays come down here and there, closer and closer together.
    while (pillar.heralds < HERALDS.length && share >= HERALDS[pillar.heralds] && since < 0) {
      const angle = pillar.heralds * 2.4 + at.x;
      const reach = radius * (0.35 + 0.5 * Math.random());
      const foot = new Vector3(at.x + Math.cos(angle) * reach, at.y, at.z + Math.sin(angle) * reach);
      this.bolts.streak(PALETTE, foot.add(new Vector3(0, HERALD.height, 0)), foot, HERALD.run, { width: HERALD.width, tail: 0.9, hold: 0.05, fade: 0.2, light: false });
      pillar.heralds++;
    }
    if (!pillar.fallen && since >= -FALL.run) {
      pillar.fallen = true;
      this.bolts.streak(PALETTE, at.add(new Vector3(0, FALL.height, 0)), at, FALL.run, { width: FALL.width, tail: 1, hold: 0.05, fade: 0.12, light: false });
    }
    if (since < 0) return true;
    if (!pillar.wall) this.open(pillar);
    const { wall, core } = pillar;
    const end = PILLAR.open + PILLAR.stay + PILLAR.close;
    if (since >= end) {
      this.dropPillar(pillar);
      return false;
    }
    const opening = Math.min(1, since / PILLAR.open);
    const closing = Math.max(0, (since - PILLAR.open - PILLAR.stay) / PILLAR.close);
    const width = radius * (0.12 + 0.88 * (1 - (1 - opening) ** 3)) * (1 - 0.94 * closing * closing);
    wall!.scaling.set(width, PILLAR.height, width);
    this.lit(wall!, 1 - closing ** 3);
    const heart = Math.min(1, since / PILLAR.coreTime);
    core!.setEnabled(heart < 1);
    core!.scaling.set(PILLAR.core * (1 - heart * heart), PILLAR.height, PILLAR.core * (1 - heart * heart));
    this.lit(core!, 1 - heart);
    return true;
  }

  // It falls: its wall and its line of light, a ring to the edge of the zone, sparks thrown up, a strong flash.
  private open(pillar: Pillar) {
    const { at, radius } = pillar;
    for (const part of ["wall", "core"] as const) {
      const mesh = this.take("pillar");
      mesh.position.set(at.x, at.y + PILLAR.height / 2, at.z);
      (mesh.material as ShaderMaterial).setFloat("core", part === "core" ? 1 : 0);
      pillar[part] = mesh;
    }
    this.ring(at, radius * 2.5);
    this.bolts.burst(PALETTE, at.add(new Vector3(0, 0.6, 0)), DOWN, 1, false);
    this.flashes.push({ at: at.add(new Vector3(0, 1.6, 0)), age: 0, ...PILLAR_LIGHT });
    for (let i = 0; i < SPARKS; i++) {
      const angle = (i / SPARKS) * Math.PI * 2 + Math.random() * 0.5;
      const reach = radius * (0.3 + 0.62 * Math.random());
      const foot = new Vector3(at.x + Math.cos(angle) * reach, at.y + 0.1, at.z + Math.sin(angle) * reach);
      this.bolts.streak(PALETTE, foot, foot.add(new Vector3(0, 2.5 + 3 * Math.random(), 0)), 0.3 + 0.2 * Math.random(), SPARK);
    }
  }

  private lit(mesh: Mesh, light: number) {
    const material = mesh.material as ShaderMaterial;
    material.setFloat("light", Math.max(0, light));
    material.setFloat("time", this.time);
  }

  private dropPillar(pillar: Pillar) {
    if (pillar.sun) this.marks.give(pillar.sun);
    if (pillar.wall) this.give("pillar", pillar.wall);
    if (pillar.core) this.give("pillar", pillar.core);
    pillar.sun = null;
    pillar.wall = pillar.core = null;
  }

  // --- Pieces ---

  private ground(x: number, z: number): Vector3 {
    return new Vector3(x, terrainHeight(x, z), z);
  }

  private ring(at: Vector3, size: number) {
    const mark = this.marks.take("fxRing", this.bolts.colorOf(PALETTE)!);
    mark.mesh.position.set(at.x, at.y + MARK_LIFT, at.z);
    mark.mesh.scaling.set(size, 1, size);
    this.rings.push({ mark, age: 0 });
  }

  rehearse(): Rehearsal {
    const [shell, pillar] = [this.take("shell"), this.take("pillar")];
    return {
      meshes: [shell, pillar],
      done: () => {
        this.give("shell", shell);
        this.give("pillar", pillar);
      },
    };
  }

  // A shell (1 m across) or a pillar (1 m of radius and height), shown; given back by give.
  private take(kind: Solid): Mesh {
    let mesh = this.free[kind].pop();
    if (!mesh) {
      mesh = kind === "shell" ? CreateSphere("divine-shell", { diameter: 1, segments: 20 }, this.scene) : CreateCylinder("fx-pillar", { diameter: 2, height: 1, tessellation: 40, cap: Mesh.NO_CAP }, this.scene);
      // (The name decides whether it glows on a computer, see spellGlow.ts: not the shell, which stays.)
      const material = new ShaderMaterial(mesh.name, this.scene, { vertex: "divineSolid", fragment: kind === "shell" ? "divineShell" : "divinePillar" }, {
        attributes: ["position", "normal"],
        uniforms: ["world", "viewProjection", "cameraPosition", "color", "time", "hit", "grow", "flare", "ripple", "gone", "light", "core"],
        needAlphaBlending: true,
      });
      material.alphaMode = Constants.ALPHA_COMBINE;
      material.disableDepthWrite = true;
      material.backFaceCulling = kind === "shell";
      material.setColor3("color", this.bolts.colorOf(PALETTE)!);
      mesh.material = material;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      this.made.push(mesh);
    }
    mesh.setEnabled(true);
    return mesh;
  }

  private give(kind: Solid, mesh: Mesh) {
    mesh.setEnabled(false);
    if (!this.free[kind].includes(mesh)) this.free[kind].push(mesh);
  }
}

// Seconds a ring on the ground takes to widen and fade.
const RING_LIFE = 0.5;
