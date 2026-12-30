import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { AUTO_SHOT_RELEASE, autoShotFlight } from "@arena/shared";
import { TALL, dropShape } from "../flames";
import { BODY_CENTER } from "./codeVisuals";
import type { SpellLight } from "./spellLights";

// Bolt of the casters' basic attack (decided on 2026-12-20), in flat tones with a glow, as a stylised game draws
// its projectiles: a solid head and a luminous trail, clearly apart. Few draws, no particle system:
// - in the hand: a small flame (the braziers' drop of fire, flames.ts) and its halo grow during the gesture, draw in
//   just before the throw, then stay lit and throbbing until the bolt lands;
// - the release: tongues of fire burst forward out of the hand;
// - the flight: a head (pale heart, rim of the class's color, a halo), drawn out at the release, and behind it a
//   ribbon that follows its path back to the hand, as if the hand drove it: thick at the head, thin and fading at its
//   end, with a soft glow on its edges. Each class has its own path: the Priest's rises in a soft arc, the Arcanist's turns
//   in a spiral, the Bard's undulates like a note; the ribbon shows it;
// - the impact: a four-branch star flashes and a small cloud of puffs swells and dies out.

Effect.ShadersStore.boltFlameVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
uniform float time;
uniform float style;
varying float vHeight;
varying float vFacing;
varying float vFlicker;
void main() {
  // uv.y: 0 at the round foot (the head of the comet), 1 at the tip (the end of its tail).
  float y = uv.y;
  float t = time;
  float around = uv.x * 6.2831853;
  vec3 p = position;
  float wave = sin(y * 10.0 - t * 16.0) * 0.14 + sin(y * 17.0 - t * 23.0 + 1.3) * 0.07;
  float tongues = sin(around * 3.0 + y * 8.0 - t * 13.0) * 0.2 + sin(around * 5.0 - y * 6.0 + t * 9.0) * 0.1;
  p.xz *= 1.0 + (wave + tongues) * (0.25 + y);
  float bend = y * y;
  if (style > 1.5) {
    // Bard: the tail undulates side to side, like a note.
    p.x += sin(y * 7.0 - t * 14.0) * 0.32 * bend;
  } else if (style > 0.5) {
    // Arcanist: the tail turns in a spiral around the line of flight.
    float a = y * 9.0 - t * 18.0;
    p.x += cos(a) * 0.22 * bend;
    p.z += sin(a) * 0.22 * bend;
  } else {
    // Priest: straight and calm, the tail barely trembles.
    p.x += sin(t * 7.0 + y * 4.0) * 0.05 * bend;
    p.z += sin(t * 5.3 + y * 3.0 + 1.1) * 0.05 * bend;
  }
  vec4 at = world * vec4(p, 1.0);
  vec3 outwards = normalize(mat3(world) * normal);
  vHeight = y;
  vFacing = abs(dot(outwards, normalize(cameraPosition - at.xyz)));
  vFlicker = wave + tongues * 0.5;
  gl_Position = viewProjection * at;
}`;

Effect.ShadersStore.boltFlameFragmentShader = `
precision highp float;
varying float vHeight;
varying float vFacing;
varying float vFlicker;
uniform vec3 color;
uniform float pale;
void main() {
  // Hotter than a brazier's flame: a wide pale heart in the head, the color on the edges and along the tail.
  float heat = vFacing * 0.95 - vHeight * 0.7 + vFlicker * 0.5 + 0.12;
  float middle = smoothstep(0.34, 0.4, heat);
  float heart = smoothstep(0.62, 0.68, heat);
  vec3 tone = mix(color * 0.85, mix(color, vec3(1.0), 0.45 * pale), middle);
  tone = mix(tone, mix(color, vec3(1.0), 0.88 * pale), heart);
  gl_FragColor = vec4(tone, 1.0);
}`;


// The head: a sphere, pale in its heart, of the class's color towards its rim.
Effect.ShadersStore.boltHeadVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
varying float vFacing;
void main() {
  vec4 at = world * vec4(position, 1.0);
  vFacing = abs(dot(normalize(mat3(world) * normal), normalize(cameraPosition - at.xyz)));
  gl_Position = viewProjection * at;
}`;
Effect.ShadersStore.boltHeadFragmentShader = `
precision highp float;
varying float vFacing;
uniform vec3 color;
uniform vec3 edge;
uniform float pale;
void main() {
  vec3 tone = edge * 0.8;
  if (vFacing > 0.3) tone = mix(color, vec3(1.0), 0.4 * pale);
  if (vFacing > 0.62) tone = mix(color, vec3(1.0), 0.92 * pale);
  gl_FragColor = vec4(tone, 1.0);
}`;

// Facing the camera, on a square of side 1 (uv 0..1): the halo (added light) and the star of the impact.
Effect.ShadersStore.boltCardVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec2 vUV;
void main() {
  vUV = uv;
  gl_Position = viewProjection * world * vec4(position, 1.0);
}`;
Effect.ShadersStore.boltHaloFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform vec3 edge;
uniform float pale;
void main() {
  float r = length(vUV - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - r), 2.0) * 0.8;
  gl_FragColor = vec4(mix(mix(color, edge, smoothstep(0.2, 0.6, r)), vec3(1.0), 0.25 * pale), a);
}`;
Effect.ShadersStore.boltStarFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
void main() {
  vec2 p = abs((vUV - 0.5) * 2.0);
  float arms = max(step(p.y, 0.14 * (1.0 - p.x)), step(p.x, 0.14 * (1.0 - p.y)));
  float r = length(p);
  if (max(arms, step(r, 0.2)) < 0.5 || r > 1.0) discard;
  gl_FragColor = vec4(mix(vec3(1.0), mix(color, vec3(1.0), 0.35), smoothstep(0.25, 0.8, r)), 1.0);
}`;

// The puffs of the impact's cloud: white, a tint of the class in their shade, two flat tones.
Effect.ShadersStore.boltPuffVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vNormal;
void main() {
  vNormal = normalize(mat3(world) * normal);
  gl_Position = viewProjection * world * vec4(position, 1.0);
}`;
Effect.ShadersStore.boltPuffFragmentShader = `
precision highp float;
varying vec3 vNormal;
uniform vec3 color;
void main() {
  float light = dot(normalize(vNormal), normalize(vec3(0.4, 1.0, 0.3)));
  vec3 tone = light > 0.1 ? vec3(1.0) : mix(vec3(0.82), color, 0.3);
  gl_FragColor = vec4(tone, 1.0);
}`;

// The trail: a ribbon whose points are in the world already, uv.x across it, uv.y along it (0 at the head). A pale
// heart, the class's color around it, then a soft glow to its edges, of the caster's camp (see BoltLook); it thins and fades towards its end.
Effect.ShadersStore.boltRibbonVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 viewProjection;
varying vec2 vUV;
void main() {
  vUV = uv;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;
Effect.ShadersStore.boltRibbonFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform vec3 edge;
uniform float time;
void main() {
  float across = abs(vUV.x * 2.0 - 1.0);
  float along = vUV.y;
  float flicker = sin(along * 22.0 - time * 34.0) * 0.05 + sin(along * 37.0 - time * 51.0 + 1.7) * 0.035;
  float core = (0.46 + flicker) * (1.0 - along * 0.35);
  vec3 tone = color;
  float alpha = 1.0;
  if (across < core * 0.42 * (1.0 - along)) tone = mix(color, vec3(1.0), 0.85);
  else if (across < core) tone = mix(color, vec3(1.0), 0.25);
  else {
    float glow = 1.0 - (across - core) / (1.0 - core);
    tone = edge;
    alpha = glow * glow * 0.6;
  }
  alpha *= 1.0 - smoothstep(0.55, 1.0, along);
  gl_FragColor = vec4(tone, alpha);
}`;

// Path of each class's bolt (see pathPoint): 0 a soaring arc, 1 spiral, 2 wave, 3 dead straight.
const STYLES: Record<string, number> = { pretre: 0, arcaniste: 1, barde: 2, tireur: 3 };
const styleOf = (palette: string) => STYLES[palette.split(CAMP_MARK)[0]] ?? 0;
// Spiral: its radius and the length of one turn (m); wave: its width and length (m).
const SPIRAL_RADIUS = 0.3;
const SPIRAL_STEP = 1.8;
const WAVE_WIDTH = 0.45;
const WAVE_STEP = 2.6;
// The Priest's arc: how high it rises for each metre of the way, at most (m), and a slow sway to the side.
const ARC_RISE = 0.12;
const ARC_MAX = 1.6;
const SWAY_WIDTH = 0.35;
const SWAY_STEP = 7;

// The flame in the hand and its halo (m). It grows during the gesture, draws in just before the release (the charge),
// then stays lit and throbbing in the hand until the bolt lands, and dies out after.
const HAND_WIDTH = 0.22;
const HAND_LENGTH = 0.36;
const HAND_HALO = 0.8;
const CHARGE_PEAK = 0.7;
const HAND_KEPT = 0.75;
// The head: its size and its halo's (m); drawn out STRETCH times along its flight at the release, back to round after
// STRETCH_TIME. It leaves fast and keeps its momentum (EASE, see flightProgress).
const HEAD_SIZE = 0.48;
const HEAD_HALO = 1.7;
const STRETCH = 2.2;
const STRETCH_TIME = 0.12;
const EASE = 0.6;
// The ribbon behind it: its width at the head, glow included (m), how far back it reaches at most, its points.
const RIBBON_WIDTH = 0.75;
const TRAIL_MAX = 6;
const RIBBON_POINTS = 32;
// After the impact the ribbon draws back into the target and the hand's flame dies out, in FADE seconds.
const FADE = 0.25;
// The release: tongues of fire out of the hand, leaning forward.
const LAUNCH = { count: 6, length: 0.8, width: 0.2, duration: 0.16, forward: 2.2 };
// The impact: the star (its size, how long it lasts) and the cloud (puffs, their size, how long they last).
const STAR_SIZE = 1.7;
const STAR_TIME = 0.2;
const PUFFS = 5;
const PUFF_SIZE = 0.4;
const PUFF_TIME = 0.42;
// How far in front of the target's centre, towards the caster, the impact shows (on its body rather than inside).
const IMPACT_FRONT = 0.45;

// Light the bolt gives off (see SpellLight): reach (m) and strength of the flame in the hand, of the head in flight,
// and of the impact at its brightest.
const HAND_LIGHT = { radius: 3, intensity: 0.7 };
const HEAD_LIGHT = { radius: 4.5, intensity: 1 };
const IMPACT_LIGHT = { radius: 5.5, intensity: 1.4 };

const UP = Vector3.UpReadOnly;

// What sets a palette apart besides its color.
export interface BoltLook {
  // Color of its edges: the glow of the ribbon, the outer halo, the rim of the head (its own color by default). The
  // heart tells the element, the edge the camp that cast it (decided on 2026-12-23).
  edge?: Color3;
  // How white its heart gets (1: nearly white).
  pale?: number;
}

// The palette of a spell cast by a camp (0 Dawn, 1 Dusk): same color, its edges those of the camp.
const CAMP_MARK = "@";
export const campPalette = (palette: string, camp: number) => `${palette}${CAMP_MARK}${camp === 1 ? 1 : 0}`;

// The colors and looks of those palettes, for the constructor.
export function campPalettes(colors: Record<string, Color3>, edges: Color3[], looks: Record<string, BoltLook> = {}) {
  const out = { colors: { ...colors }, looks: { ...looks } };
  for (const [name, color] of Object.entries(colors)) {
    edges.forEach((edge, camp) => {
      out.colors[campPalette(name, camp)] = color;
      out.looks[campPalette(name, camp)] = { ...looks[name], edge };
    });
  }
  return out;
}

// A stone that glances off what it struck (the designer, 2026-12-31): its speed back and up (m/s), its fall, how long it is seen and
// takes to fade, how long its tail is (s), its size (1: the head of a bolt), what a hop on the ground leaves of its climb.
const GLANCE = { speed: 6.5, up: 3.6, gravity: 24, time: 0.72, fade: 0.18, tail: 0.1, size: 0.8, hop: 0.45 };
interface Glance {
  age: number;
  at: Vector3;
  speed: Vector3;
  floor: number;
  lands: number;
  head: Mesh;
  halo: Mesh;
  ribbon: Mesh;
}
export function glancePoint({ at, speed, floor, lands }: Pick<Glance, "at" | "speed" | "floor" | "lands">, t: number, out: Vector3): Vector3 {
  const g = GLANCE.gravity;
  out.set(at.x + speed.x * t, at.y + speed.y * t - (g * t * t) / 2, at.z + speed.z * t);
  if (t > lands) {
    const since = t - lands;
    const up = GLANCE.hop * (g * lands - speed.y);
    out.y = floor + Math.max(0, up * since - (g * since * since) / 2);
  }
  return out;
}

type Kind = "flame" | "head" | "halo" | "star" | "puff" | "ribbon";
// Pieces another effect may hold (see takePiece): the flame, its halo, the head of a bolt.
export type HeldPiece = "flame" | "halo" | "head";

// A streak of light along a straight line (see BoltFx.streak): its head runs from one end to the other in `run`
// seconds, its tail follows, then it fades.
interface Streak {
  palette: string;
  age: number;
  run: number;
  from: Vector3;
  to: Vector3;
  ribbon: Mesh;
  direction: Vector3;
  side: Vector3;
  lift: Vector3;
  distance: number;
  options: Required<StreakOptions>;
  // A jagged streak (lightning): each point's offset across the line (side, lift), drawn anew now and then.
  offsets: Float32Array | null;
  redraw: number;
}

export interface StreakOptions {
  // Width at its head (m).
  width?: number;
  // Share of the line its tail covers behind the head (1: all of it).
  tail?: number;
  // Seconds it stays whole once the head has arrived, then seconds to draw into its end.
  hold?: number;
  fade?: number;
  // Zigzag (lightning): how far its elbows stray from the line (m); 0 straight.
  jag?: number;
  // Thrown up in an arc: how far its middle rises above the line (m); 0 straight.
  arc?: number;
  // It gives off the light of a bolt's head while it runs.
  light?: boolean;
  // Its head leaves fast and keeps its momentum (see easedProgress; 0: steady).
  ease?: number;
  // Where its end is now, each frame (a moving target); null: where it was given.
  follow?: (() => Vector3 | null) | null;
  // A snaking ribbon (the Fireball, after Candellum): it sways across its line, `width` meters each way, one wave every
  // `step` meters, the waves running along it at `speed` (rad/s); still at the head and at its start.
  wave?: { width: number; step: number; speed: number } | null;
}
// Times a second a jagged streak takes a new shape.
const JAG_REDRAW = 22;

interface Bolt {
  classId: string;
  by: string;
  // Stopped there before it has left the hand on this screen (its messages came together).
  stopAt?: Vector3;
  age: number;
  hand: () => Vector3 | null;
  // Thrown back: it leaves a point at once, no flame there.
  bare: boolean;
  target: TransformNode;
  flame: Mesh;
  handHalo: Mesh;
  head: Mesh | null;
  headHalo: Mesh | null;
  ribbon: Mesh | null;
  from: Vector3;
  to: Vector3;
  // The frame of the flight, measured each frame: its direction, two sides across it, its length.
  direction: Vector3;
  side: Vector3;
  lift: Vector3;
  distance: number;
  flight: number;
  // Age when it reached the target (null: not yet).
  arrivedAt: number | null;
  onArrive?: () => void;
}

interface Tongues {
  age: number;
  meshes: Mesh[];
}

interface Impact {
  classId: string;
  age: number;
  scale: number;
  center: Vector3;
  star: Mesh;
  puffs: { mesh: Mesh; direction: Vector3; size: number }[];
}

// Share of the way done at this share of the flight time: faster at first, still arriving at the same moment.
function flightProgress(time: number): number {
  return easedProgress(time, EASE);
}

// The same with a momentum of one's own (0: steady), for the effects that run beside a streak (see StreakOptions.ease).
export function easedProgress(time: number, ease: number): number {
  const t = Math.max(0, time);
  return Math.min(1, t + ease * t * (1 - t) * (1 - t));
}

export class BoltFx {
  // Slow motion (the tuning page's preview); 1 in the game.
  timeScale = 1;
  // How much the halos grow: more as night falls (1 by day).
  glow = 1;

  private time = 0;
  private materials = new Map<string, ShaderMaterial>();
  private bases = new Map<string, Mesh>();
  private free = new Map<string, Mesh[]>();
  private bolts: Bolt[] = [];
  private tongues: Tongues[] = [];
  private impacts: Impact[] = [];
  private streaks: Streak[] = [];
  private glances: Glance[] = [];
  // Pieces held by other effects (takePiece): the shaders keep their time while there are some.
  private held = 0;
  private readonly point = new Vector3();
  private readonly samples = Array.from({ length: RIBBON_POINTS }, () => new Vector3());
  private readonly tangent = new Vector3();
  private readonly across = new Vector3();
  private readonly view = new Vector3();

  constructor(
    private scene: Scene,
    private colors: Record<string, Color3>,
    private looks: Record<string, BoltLook> = {},
  ) {}

  // A caster of classId throws a bolt at target: hand gives where its throwing hand is (null: the target's chest,
  // which callers avoid by falling back to the caster's). onArrive is called when the bolt reaches the target.
  // bare: it leaves at once, without the flame that grows in the hand (a bolt thrown back). by: who throws it, for stop.
  shoot(classId: string, hand: () => Vector3 | null, target: TransformNode, onArrive?: () => void, bare = false, by = "") {
    if (!this.colors[classId]) return;
    this.bolts.push({
      classId,
      by,
      age: bare ? AUTO_SHOT_RELEASE : 0,
      hand,
      bare,
      target,
      flame: this.take("flame", classId),
      handHalo: this.take("halo", classId),
      head: null,
      headHalo: null,
      ribbon: null,
      from: new Vector3(),
      to: new Vector3(),
      direction: new Vector3(0, 0, 1),
      side: new Vector3(1, 0, 0),
      lift: new Vector3(0, 1, 0),
      distance: 0,
      flight: 0,
      arrivedAt: null,
      onArrive,
    });
  }

  // The first bolt in the air from this caster to this target bursts here: something stopped it on its way.
  stop(by: string, target: TransformNode, at: Vector3) {
    const bolt = this.bolts.find((b) => b.by === by && b.target === target && b.arrivedAt === null && !b.stopAt);
    if (!bolt) return;
    if (!bolt.head) {
      bolt.stopAt = at.clone();
      return;
    }
    this.stopBolt(bolt, at);
  }

  private stopBolt(bolt: Bolt, at: Vector3) {
    bolt.to.copyFrom(at);
    this.measure(bolt);
    bolt.arrivedAt = bolt.age;
    this.giveHead(bolt);
    this.impact(bolt.classId, at, bolt.direction);
  }

  update(dt: number) {
    if (!this.bolts.length && !this.tongues.length && !this.impacts.length && !this.streaks.length && !this.glances.length && !this.held) return;
    dt *= this.timeScale;
    this.time += dt;
    for (const material of this.materials.values()) material.setFloat("time", this.time);
    // Backwards: a piece that ends leaves its list without skipping the next.
    for (let i = this.bolts.length - 1; i >= 0; i--) this.updateBolt(this.bolts[i], dt);
    for (let i = this.tongues.length - 1; i >= 0; i--) this.updateTongues(this.tongues[i], dt);
    for (let i = this.impacts.length - 1; i >= 0; i--) this.updateImpact(this.impacts[i], dt);
    for (let i = this.streaks.length - 1; i >= 0; i--) this.updateStreak(this.streaks[i], dt);
    for (let i = this.glances.length - 1; i >= 0; i--) this.updateGlance(this.glances[i], dt);
  }

  // The bricks of the bolt, for the other spells drawn in the same style (see direction-artistique-sorts.md). A
  // palette is a key of the colors given to the constructor (a class, or a spell's own, such as "holy").

  // The impact of a bolt: a star, a cloud of puffs pushed back along incoming, and its light; scale: its size.
  // withPuffs false: the star alone (the Guard's blocks, decided 2026-12-20: its sparks are enough).
  burst(palette: string, center: Vector3, incoming: Vector3, scale = 1, withPuffs = true) {
    if (this.colors[palette]) this.impact(palette, center, incoming, scale, withPuffs);
  }

  // What struck there glances off: up and back from the way it came (incoming), a hop on the ground, gone.
  ricochet(palette: string, at: Vector3, incoming: Vector3, ground: number) {
    if (!this.colors[palette]) return;
    const back = new Vector3(-incoming.x, 0, -incoming.z);
    if (back.lengthSquared() < 1e-6) back.set(0, 0, 1);
    back.normalize();
    // To one side or the other, never the same way.
    const side = (Math.random() < 0.5 ? -1 : 1) * (0.7 + 0.5 * Math.random());
    const speed = new Vector3(back.x + back.z * side, 0, back.z - back.x * side).normalize().scaleInPlace(GLANCE.speed * (0.85 + 0.3 * Math.random()));
    speed.y = GLANCE.up * (0.85 + 0.3 * Math.random());
    const [head, halo, ribbon] = (["head", "halo", "ribbon"] as const).map((kind) => this.take(kind, palette));
    for (const mesh of [head, halo, ribbon]) mesh.setEnabled(true);
    const floor = Math.min(ground + 0.12, at.y);
    // When it touches the ground.
    const lands = (speed.y + Math.sqrt(speed.y * speed.y + 2 * GLANCE.gravity * (at.y - floor))) / GLANCE.gravity;
    const glance: Glance = { age: 0, at: at.clone(), speed, floor, lands, head, halo, ribbon };
    this.glances.push(glance);
    this.updateGlance(glance, 0);
  }

  // Tongues of fire bursting out of a point, leaning towards forward.
  tonguesAt(palette: string, center: Vector3, forward: Vector3) {
    if (this.colors[palette]) this.launch(palette, center, forward);
  }

  // A streak of light from `from` to `to`: its head runs there in `run` seconds, the tail behind it, then it fades
  // (the ribbon of a bolt, straight, `width` wide).
  streak(palette: string, from: Vector3, to: Vector3, run: number, given: StreakOptions = {}): Streak | undefined {
    if (!this.colors[palette]) return undefined;
    const ribbon = this.take("ribbon", palette);
    ribbon.setEnabled(true);
    const options: Required<StreakOptions> = { width: RIBBON_WIDTH, tail: 0.55, hold: 0, fade: FADE, jag: 0, arc: 0, light: true, ease: 0, follow: null, wave: null, ...given };
    const streak: Streak = {
      palette,
      age: 0,
      run: Math.max(0.01, run),
      from: from.clone(),
      to: to.clone(),
      ribbon,
      direction: new Vector3(),
      side: new Vector3(),
      lift: new Vector3(),
      distance: 0,
      options,
      offsets: options.jag > 0 ? new Float32Array(RIBBON_POINTS * 2) : null,
      redraw: 0,
    };
    this.measureStreak(streak);
    this.streaks.push(streak);
    this.updateStreak(streak, 0);
    return streak;
  }

  // Its head stops here, now: the tail catches up.
  endStreak(streak: Streak | undefined, at: Vector3) {
    if (!streak) return;
    streak.age = Math.max(streak.age, streak.run);
    streak.to.copyFrom(at);
    this.measureStreak(streak);
  }

  // A flame or a halo for another effect to place and size itself (shown, at the origin); given back by givePiece.
  takePiece(kind: HeldPiece, palette: string): Mesh | null {
    if (!this.colors[palette]) return null;
    this.held++;
    const mesh = this.take(kind, palette);
    mesh.setEnabled(true);
    return mesh;
  }

  // Sets a held flame (and its halo) at `at`, tip upwards: size 1 is the flame of a bolt in the hand; stretch makes it
  // taller (a streak of light standing up).
  placeFlame(flame: Mesh, halo: Mesh | null, at: Vector3, size: number, stretch = 1) {
    flame.position.copyFrom(at);
    flame.rotationQuaternion ??= new Quaternion();
    flame.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
    flame.scaling.set(HAND_WIDTH * size, (HAND_LENGTH * size * stretch) / TALL, HAND_WIDTH * size);
    if (!halo) return;
    halo.position.copyFrom(at);
    halo.scaling.setAll(HAND_HALO * size * this.glow);
  }

  givePiece(mesh: Mesh) {
    this.held = Math.max(0, this.held - 1);
    this.give(mesh);
  }

  colorOf(palette: string): Color3 | undefined {
    return this.colors[palette];
  }

  // The light the bolts under way give off: the flame in the hand, the head in flight, the impact.
  lights(out: SpellLight[]) {
    for (const bolt of this.bolts) {
      const color = this.colors[bolt.classId];
      const flame = bolt.flame;
      if (flame.isEnabled()) {
        const size = flame.scaling.x / HAND_WIDTH;
        out.push({ x: flame.position.x, y: flame.position.y, z: flame.position.z, radius: HAND_LIGHT.radius, intensity: HAND_LIGHT.intensity * size, color });
      }
      const head = bolt.head;
      if (head?.isEnabled()) out.push({ x: head.position.x, y: head.position.y, z: head.position.z, radius: HEAD_LIGHT.radius, intensity: HEAD_LIGHT.intensity, color });
    }
    for (const impact of this.impacts) {
      const fade = 1 - impact.age / Math.max(STAR_TIME, PUFF_TIME);
      const c = impact.center;
      out.push({ x: c.x, y: c.y, z: c.z, radius: IMPACT_LIGHT.radius * impact.scale, intensity: IMPACT_LIGHT.intensity * fade * fade, color: this.colors[impact.classId] });
    }
    for (const streak of this.streaks) {
      if (!streak.options.light) continue;
      const t = easedProgress(streak.age / streak.run, streak.options.ease);
      const light = 1 - Math.max(0, (streak.age - streak.run) / Math.max(0.01, streak.options.hold + streak.options.fade));
      if (light <= 0) continue;
      const x = streak.from.x + (streak.to.x - streak.from.x) * t;
      const y = streak.from.y + (streak.to.y - streak.from.y) * t + streak.options.arc * 4 * t * (1 - t);
      const z = streak.from.z + (streak.to.z - streak.from.z) * t;
      out.push({ x, y, z, radius: HEAD_LIGHT.radius, intensity: HEAD_LIGHT.intensity * light, color: this.colors[streak.palette] });
    }
  }

  // Bolts and impacts under way vanish (the tuning page starts its playback again).
  clear() {
    for (const bolt of this.bolts) this.release(bolt);
    for (const tongues of this.tongues) for (const mesh of tongues.meshes) this.give(mesh);
    for (const impact of this.impacts) {
      this.give(impact.star);
      for (const { mesh } of impact.puffs) this.give(mesh);
    }
    for (const streak of this.streaks) this.give(streak.ribbon);
    for (const { head, halo, ribbon } of this.glances) for (const mesh of [head, halo, ribbon]) this.give(mesh);
    this.glances = [];
    this.bolts = [];
    this.tongues = [];
    this.impacts = [];
    this.streaks = [];
  }

  dispose() {
    this.clear();
    for (const list of this.free.values()) for (const mesh of list) mesh.dispose();
    for (const base of this.bases.values()) base.dispose();
    for (const material of this.materials.values()) material.dispose();
    this.free.clear();
    this.bases.clear();
    this.materials.clear();
  }

  private updateBolt(bolt: Bolt, dt: number) {
    bolt.age += dt;
    if (bolt.target.isDisposed()) return this.remove(bolt);
    const hand = bolt.hand();
    if (bolt.arrivedAt === null) bolt.to.copyFrom(bolt.target.getAbsolutePosition()).addInPlaceFromFloats(0, BODY_CENTER, 0);

    // The flame in the hand, tip upwards, and its halo.
    let size: number;
    if (bolt.age < AUTO_SHOT_RELEASE) {
      const share = bolt.age / AUTO_SHOT_RELEASE;
      const grow = Math.min(1, share / CHARGE_PEAK);
      // Grows, then draws in for the throw.
      size = share < CHARGE_PEAK ? grow * grow * (3 - 2 * grow) : 1 - (1 - HAND_KEPT) * ((share - CHARGE_PEAK) / (1 - CHARGE_PEAK));
    } else {
      // Throbs, from the size it was drawn to (no pop at the release).
      size = HAND_KEPT * (1 + 0.18 * Math.sin((bolt.age - AUTO_SHOT_RELEASE) * 26));
      if (bolt.arrivedAt !== null) size *= Math.max(0, 1 - (bolt.age - bolt.arrivedAt) / FADE);
    }
    const shown = !!hand && size > 0 && !bolt.bare;
    bolt.flame.setEnabled(shown);
    bolt.handHalo.setEnabled(shown);
    if (hand && shown) {
      bolt.flame.position.copyFrom(hand);
      bolt.flame.rotationQuaternion ??= new Quaternion();
      bolt.flame.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
      bolt.flame.scaling.set(HAND_WIDTH * size, (HAND_LENGTH * size) / TALL, HAND_WIDTH * size);
      bolt.handHalo.position.copyFrom(hand);
      bolt.handHalo.scaling.setAll(HAND_HALO * size * this.glow);
    }
    if (bolt.age < AUTO_SHOT_RELEASE) return;

    if (!bolt.ribbon) {
      // Release (once): tongues out of the hand, and the head leaves with its ribbon.
      bolt.from.copyFrom(hand ?? bolt.to);
      bolt.flight = autoShotFlight(Vector3.Distance(bolt.from, bolt.to));
      this.measure(bolt);
      if (bolt.distance > 0.01) this.launch(bolt.classId, bolt.from, bolt.direction);
      bolt.head = this.take("head", bolt.classId);
      bolt.headHalo = this.take("halo", bolt.classId);
      bolt.ribbon = this.take("ribbon", bolt.classId);
      bolt.head.setEnabled(true);
      bolt.headHalo.setEnabled(true);
      bolt.ribbon.setEnabled(true);
      if (bolt.stopAt) this.stopBolt(bolt, bolt.stopAt);
    }
    this.measure(bolt);

    // How far along the head is, and the end of the ribbon: back to the hand at most TRAIL_MAX behind; after the
    // impact it draws into the target.
    const flying = bolt.age - AUTO_SHOT_RELEASE;
    const ahead = bolt.arrivedAt === null ? flightProgress(flying / bolt.flight) : 1;
    let behind = Math.max(0, ahead - TRAIL_MAX / Math.max(bolt.distance, 0.01));
    if (bolt.arrivedAt !== null) behind += (1 - behind) * Math.min(1, (bolt.age - bolt.arrivedAt) / FADE);

    if (bolt.head && bolt.headHalo) {
      this.pathPoint(bolt, ahead, this.point);
      const head = bolt.head;
      head.position.copyFrom(this.point);
      head.rotationQuaternion ??= new Quaternion();
      // Along its path (the Priest's arc climbs at first), not the straight line to the target.
      this.pathPoint(bolt, Math.min(1, ahead + 0.01), this.tangent);
      this.tangent.subtractInPlace(this.point);
      if (this.tangent.lengthSquared() < 1e-8) this.tangent.copyFrom(bolt.direction);
      Quaternion.FromUnitVectorsToRef(UP, this.tangent.normalize(), head.rotationQuaternion);
      const stretch = 1 + (STRETCH - 1) * Math.max(0, 1 - flying / STRETCH_TIME);
      const pulse = 1 + 0.07 * Math.sin(this.time * 30);
      head.scaling.set(HEAD_SIZE * pulse, HEAD_SIZE * pulse * stretch, HEAD_SIZE * pulse);
      bolt.headHalo.position.copyFrom(this.point);
      bolt.headHalo.scaling.setAll(HEAD_HALO * pulse * this.glow);
    }
    if (bolt.ribbon) this.shapeRibbon(bolt, ahead, behind);

    if (bolt.arrivedAt === null && ahead >= 1) {
      bolt.arrivedAt = bolt.age;
      this.giveHead(bolt);
      this.impact(bolt.classId, bolt.to.subtract(bolt.direction.scale(Math.min(IMPACT_FRONT, bolt.distance))), bolt.direction);
      bolt.onArrive?.();
    }
    if (bolt.arrivedAt !== null && bolt.age - bolt.arrivedAt >= FADE) this.remove(bolt);
  }

  private giveHead(bolt: Bolt) {
    for (const mesh of [bolt.head, bolt.headHalo]) if (mesh) this.give(mesh);
    bolt.head = null;
    bolt.headHalo = null;
  }

  // The frame of the flight from the hand to the target, as they are now.
  private measure(bolt: Bolt) {
    bolt.to.subtractToRef(bolt.from, bolt.direction);
    bolt.distance = bolt.direction.length();
    if (bolt.distance < 1e-3) bolt.direction.set(0, 0, 1);
    else bolt.direction.scaleInPlace(1 / bolt.distance);
    Vector3.CrossToRef(bolt.direction, UP, bolt.side);
    if (bolt.side.lengthSquared() < 1e-4) bolt.side.set(1, 0, 0);
    bolt.side.normalize();
    Vector3.CrossToRef(bolt.side, bolt.direction, bolt.lift);
  }

  // Where the bolt is at this share of its way: on the straight line from the hand to the target, and for the
  // Arcanist and the Bard around it, an offset that is nothing at both ends.
  private pathPoint(bolt: Bolt, share: number, out: Vector3) {
    Vector3.LerpToRef(bolt.from, bolt.to, share, out);
    const style = styleOf(bolt.classId);
    const envelope = Math.sin(Math.PI * share);
    const along = share * bolt.distance;
    if (style === 0) {
      // Priest: rises in a soft arc, like a falling star seen the other way, swaying slowly to one side.
      bolt.lift.scaleAndAddToRef(Math.min(ARC_MAX, ARC_RISE * bolt.distance) * envelope, out);
      bolt.side.scaleAndAddToRef(Math.sin((along / SWAY_STEP) * Math.PI * 2) * SWAY_WIDTH * envelope, out);
    } else if (style === 1) {
      const angle = (along / SPIRAL_STEP) * Math.PI * 2;
      bolt.side.scaleAndAddToRef(Math.cos(angle) * SPIRAL_RADIUS * envelope, out);
      bolt.lift.scaleAndAddToRef(Math.sin(angle) * SPIRAL_RADIUS * envelope, out);
    } else if (style === 2) {
      bolt.side.scaleAndAddToRef(Math.sin((along / WAVE_STEP) * Math.PI * 2) * WAVE_WIDTH * envelope, out);
    }
  }

  // Lays the ribbon along the path from ahead back to behind, its face turned to the camera.
  private shapeRibbon(bolt: Bolt, ahead: number, behind: number) {
    const points = this.samples;
    for (let i = 0; i < RIBBON_POINTS; i++) this.pathPoint(bolt, ahead + (behind - ahead) * (i / (RIBBON_POINTS - 1)), points[i]);
    this.layRibbon(bolt.ribbon!, bolt.direction, bolt.side, RIBBON_WIDTH);
  }

  // Lays a ribbon along this.samples (from its head to its end), its face turned to the camera.
  private layRibbon(ribbon: Mesh, direction: Vector3, side: Vector3, width: number) {
    const positions = (ribbon.metadata as { positions: Float32Array }).positions;
    const camera = this.scene.activeCamera?.globalPosition;
    const points = this.samples;
    for (let i = 0; i < RIBBON_POINTS; i++) {
      const share = i / (RIBBON_POINTS - 1);
      points[Math.max(0, i - 1)].subtractToRef(points[Math.min(RIBBON_POINTS - 1, i + 1)], this.tangent);
      if (this.tangent.lengthSquared() < 1e-8) this.tangent.copyFrom(direction);
      if (camera) camera.subtractToRef(points[i], this.view);
      else this.view.copyFrom(UP);
      Vector3.CrossToRef(this.tangent, this.view, this.across);
      if (this.across.lengthSquared() < 1e-8) this.across.copyFrom(side);
      this.across.normalize().scaleInPlace((width / 2) * Math.pow(1 - share, 0.6));
      const at = i * 6;
      positions[at] = points[i].x - this.across.x;
      positions[at + 1] = points[i].y - this.across.y;
      positions[at + 2] = points[i].z - this.across.z;
      positions[at + 3] = points[i].x + this.across.x;
      positions[at + 4] = points[i].y + this.across.y;
      positions[at + 5] = points[i].z + this.across.z;
    }
    // Its bounds follow it: blended meshes are sorted by them.
    ribbon.updateVerticesData("position", positions, true);
  }

  private updateGlance(glance: Glance, dt: number) {
    glance.age += dt;
    const { head, halo, ribbon, age } = glance;
    if (age >= GLANCE.time) {
      this.glances.splice(this.glances.indexOf(glance), 1);
      for (const mesh of [head, halo, ribbon]) this.give(mesh);
      return;
    }
    const left = Math.min(1, (GLANCE.time - age) / GLANCE.fade);
    for (let i = 0; i < RIBBON_POINTS; i++) glancePoint(glance, Math.max(0, age - (GLANCE.tail * i) / (RIBBON_POINTS - 1)), this.samples[i]);
    head.position.copyFrom(this.samples[0]);
    head.rotationQuaternion ??= new Quaternion();
    head.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
    head.scaling.setAll(HEAD_SIZE * GLANCE.size * left);
    halo.position.copyFrom(head.position);
    halo.scaling.setAll(HEAD_HALO * GLANCE.size * left * this.glow);
    this.layRibbon(ribbon, glance.speed, UP, RIBBON_WIDTH * 0.6 * left);
  }

  // The frame of a streak's line, from its two ends.
  private measureStreak(streak: Streak) {
    streak.to.subtractToRef(streak.from, streak.direction);
    streak.distance = streak.direction.length();
    if (streak.distance < 1e-3) streak.direction.set(0, 0, 1);
    else streak.direction.scaleInPlace(1 / streak.distance);
    Vector3.CrossToRef(streak.direction, UP, streak.side);
    if (streak.side.lengthSquared() < 1e-4) streak.side.set(1, 0, 0);
    streak.side.normalize();
    Vector3.CrossToRef(streak.side, streak.direction, streak.lift);
  }

  // A streak: its head runs to the end, its tail follows a little behind, then it draws to the end and is gone.
  private updateStreak(streak: Streak, dt: number) {
    streak.age += dt;
    const { tail, hold, fade, jag, arc, width, ease, follow, wave } = streak.options;
    // Its end follows a moving target until the head is there.
    if (follow && streak.age < streak.run) {
      const end = follow();
      if (end) {
        streak.to.copyFrom(end);
        this.measureStreak(streak);
      }
    }
    const ahead = easedProgress(streak.age / streak.run, ease);
    let behind = Math.max(0, ahead - tail);
    const after = streak.age - streak.run - hold;
    if (after > 0) behind += (1 - behind) * Math.min(1, after / Math.max(0.01, fade));
    if (after >= fade) {
      this.streaks = this.streaks.filter((s) => s !== streak);
      this.give(streak.ribbon);
      return;
    }
    const offsets = streak.offsets;
    if (offsets && (streak.redraw -= dt) <= 0) {
      // A new zigzag: the elbows stray from the line, less near its two ends.
      streak.redraw = 1 / JAG_REDRAW;
      for (let i = 0; i < RIBBON_POINTS; i++) {
        const envelope = Math.sin((Math.PI * i) / (RIBBON_POINTS - 1));
        const elbow = i % 3 === 0 ? 1 : 0.35;
        offsets[i * 2] = (Math.random() * 2 - 1) * jag * envelope * elbow;
        offsets[i * 2 + 1] = (Math.random() * 2 - 1) * jag * envelope * elbow;
      }
    }
    const points = this.samples;
    for (let i = 0; i < RIBBON_POINTS; i++) {
      const share = ahead + (behind - ahead) * (i / (RIBBON_POINTS - 1));
      Vector3.LerpToRef(streak.from, streak.to, share, points[i]);
      if (arc) points[i].y += arc * 4 * share * (1 - share);
      if (wave) {
        // Still where it leaves and right behind the head, swaying in between; the sway belongs to the place on the
        // line, and its waves run along it.
        const along = share * streak.distance;
        const envelope = Math.min(1, along / 1.5) * Math.min(1, ((ahead - share) * streak.distance) / 2.5);
        const phase = (along / wave.step) * Math.PI * 2 - this.time * wave.speed;
        streak.side.scaleAndAddToRef(Math.sin(phase) * wave.width * envelope, points[i]);
        streak.lift.scaleAndAddToRef(Math.sin(phase * 0.5 + 1.1) * wave.width * 0.5 * envelope, points[i]);
      }
      if (!offsets) continue;
      // The offset belongs to the place on the line, not to the point of the ribbon: the zigzag stays put as the
      // ribbon draws in.
      const at = Math.min(RIBBON_POINTS - 1, Math.round(share * (RIBBON_POINTS - 1)));
      streak.side.scaleAndAddToRef(offsets[at * 2], points[i]);
      streak.lift.scaleAndAddToRef(offsets[at * 2 + 1], points[i]);
    }
    this.layRibbon(streak.ribbon, streak.direction, streak.side, width);
  }

  // The bolt is over (or its target gone): its pieces go back.
  private remove(bolt: Bolt) {
    this.bolts = this.bolts.filter((b) => b !== bolt);
    this.release(bolt);
  }

  private release(bolt: Bolt) {
    for (const mesh of [bolt.flame, bolt.handHalo, bolt.head, bolt.headHalo, bolt.ribbon]) if (mesh) this.give(mesh);
  }

  // Tongues of fire opening out of the hand, leaning towards forward.
  private launch(classId: string, center: Vector3, forward: Vector3) {
    const meshes: Mesh[] = [];
    for (let i = 0; i < LAUNCH.count; i++) {
      const angle = (i / LAUNCH.count) * Math.PI * 2 + Math.random() * 0.6;
      const spread = new Vector3(Math.cos(angle), 0.4 + Math.random() * 0.5, Math.sin(angle));
      const direction = spread.addInPlace(forward.scale(LAUNCH.forward)).normalize();
      const mesh = this.take("flame", classId);
      mesh.setEnabled(true);
      mesh.position.copyFrom(center);
      mesh.rotationQuaternion ??= new Quaternion();
      Quaternion.FromUnitVectorsToRef(UP, direction, mesh.rotationQuaternion);
      mesh.scaling.setAll(0);
      meshes.push(mesh);
    }
    this.tongues.push({ age: 0, meshes });
  }

  private updateTongues(tongues: Tongues, dt: number) {
    tongues.age += dt;
    const progress = tongues.age / LAUNCH.duration;
    if (progress >= 1) {
      this.tongues = this.tongues.filter((t) => t !== tongues);
      for (const mesh of tongues.meshes) this.give(mesh);
      return;
    }
    // Out quickly, then thinner until gone.
    const length = LAUNCH.length * Math.min(1, progress * 2.5);
    const width = LAUNCH.width * (progress < 0.5 ? 1 : 1 - (progress - 0.5) * 2);
    for (const mesh of tongues.meshes) mesh.scaling.set(width, length / TALL, width);
  }

  // The star flashes on the target, and a few puffs swell out of it, mostly back towards where the bolt came from.
  private impact(classId: string, center: Vector3, incoming: Vector3, scale = 1, withPuffs = true) {
    const star = this.take("star", classId);
    star.setEnabled(true);
    star.position.copyFrom(center);
    star.scaling.setAll(0);
    const puffs: Impact["puffs"] = [];
    for (let i = 0; i < (withPuffs ? PUFFS : 0); i++) {
      const angle = (i / PUFFS) * Math.PI * 2 + Math.random() * 0.8;
      const direction = new Vector3(Math.cos(angle), 0.3 + Math.random() * 0.6, Math.sin(angle)).addInPlace(incoming.scale(-0.7)).normalize();
      const mesh = this.take("puff", classId);
      mesh.setEnabled(true);
      mesh.position.copyFrom(center);
      mesh.scaling.setAll(0);
      puffs.push({ mesh, direction, size: PUFF_SIZE * scale * (0.7 + Math.random() * 0.6) });
    }
    this.impacts.push({ classId, age: 0, scale, center: center.clone(), star, puffs });
  }

  private updateImpact(impact: Impact, dt: number) {
    impact.age += dt;
    if (impact.age >= Math.max(STAR_TIME, PUFF_TIME)) {
      this.impacts = this.impacts.filter((i) => i !== impact);
      this.give(impact.star);
      for (const { mesh } of impact.puffs) this.give(mesh);
      return;
    }
    // The star: open at once, then thinner until gone.
    const star = impact.age / STAR_TIME;
    impact.star.setEnabled(star < 1);
    if (star < 1) impact.star.scaling.setAll(STAR_SIZE * impact.scale * (star < 0.25 ? star / 0.25 : 1 - (star - 0.25) / 0.75));
    // The puffs: swell fast as they leave, rise a little, then shrink away.
    const puff = impact.age / PUFF_TIME;
    const swell = puff < 0.3 ? Math.sin((puff / 0.3) * Math.PI * 0.5) : 1 - ((puff - 0.3) / 0.7) ** 2;
    const out = (0.12 + 0.3 * Math.sqrt(puff)) * impact.scale;
    for (const { mesh, direction, size } of impact.puffs) {
      mesh.position.copyFrom(impact.center).addInPlaceFromFloats(0, puff * 0.25, 0);
      direction.scaleAndAddToRef(out, mesh.position);
      mesh.scaling.setAll(size * Math.max(0, swell));
    }
  }

  private material(kind: Kind, classId: string): ShaderMaterial {
    const key = `${kind}:${classId}`;
    const known = this.materials.get(key);
    if (known) return known;
    const shaders: Record<Kind, { vertex: string; fragment: string; attributes: string[]; uniforms: string[] }> = {
      flame: { vertex: "boltFlame", fragment: "boltFlame", attributes: ["position", "normal", "uv"], uniforms: ["world", "viewProjection", "cameraPosition", "color", "pale", "time", "style"] },
      head: { vertex: "boltHead", fragment: "boltHead", attributes: ["position", "normal"], uniforms: ["world", "viewProjection", "cameraPosition", "color", "edge", "pale"] },
      halo: { vertex: "boltCard", fragment: "boltHalo", attributes: ["position", "uv"], uniforms: ["world", "viewProjection", "color", "edge", "pale"] },
      star: { vertex: "boltCard", fragment: "boltStar", attributes: ["position", "uv"], uniforms: ["world", "viewProjection", "color"] },
      puff: { vertex: "boltPuff", fragment: "boltPuff", attributes: ["position", "normal"], uniforms: ["world", "viewProjection", "color"] },
      ribbon: { vertex: "boltRibbon", fragment: "boltRibbon", attributes: ["position", "uv"], uniforms: ["viewProjection", "color", "edge", "time"] },
    };
    const shader = shaders[kind];
    const blended = kind === "halo" || kind === "ribbon";
    const material = new ShaderMaterial(`bolt-${key}`, this.scene, { vertex: shader.vertex, fragment: shader.fragment }, {
      attributes: shader.attributes,
      uniforms: shader.uniforms,
      needAlphaBlending: blended,
    });
    material.backFaceCulling = false;
    if (blended) {
      material.alphaMode = kind === "halo" ? Constants.ALPHA_ADD : Constants.ALPHA_COMBINE;
      material.disableDepthWrite = true;
    }
    material.setColor3("color", this.colors[classId]);
    const look = this.looks[classId];
    material.setColor3("edge", look?.edge ?? this.colors[classId]);
    material.setFloat("pale", look?.pale ?? 1);
    material.setFloat("style", styleOf(classId));
    material.setFloat("time", this.time);
    this.materials.set(key, material);
    return material;
  }

  private take(kind: Kind, classId: string): Mesh {
    const key = `${kind}:${classId}`;
    const reused = this.free.get(key)?.pop();
    if (reused) return reused;
    let piece: Mesh;
    if (kind === "ribbon") {
      // Its own vertices, laid anew each frame.
      piece = new Mesh(`bolt-${key}`, this.scene);
      const data = new VertexData();
      const positions = new Float32Array(RIBBON_POINTS * 6);
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i < RIBBON_POINTS; i++) {
        const along = i / (RIBBON_POINTS - 1);
        uvs.push(0, along, 1, along);
        if (i < RIBBON_POINTS - 1) {
          const a = i * 2;
          indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }
      data.positions = positions;
      data.uvs = uvs;
      data.indices = indices;
      data.applyToMesh(piece, true);
      piece.material = this.material(kind, classId);
      piece.metadata = { pool: key, positions };
    } else {
      let base = this.bases.get(key);
      if (!base) {
        if (kind === "flame") {
          base = new Mesh(`bolt-${key}`, this.scene);
          dropShape().applyToMesh(base);
        } else if (kind === "halo" || kind === "star") base = CreatePlane(`bolt-${key}`, { size: 1 }, this.scene);
        else base = CreateSphere(`bolt-${key}`, { diameter: 1, segments: kind === "head" ? 10 : 6 }, this.scene);
        base.material = this.material(kind, classId);
        base.isPickable = false;
        base.setEnabled(false);
        this.bases.set(key, base);
      }
      piece = base.clone(`bolt-${key}`);
      piece.metadata = { pool: key };
      if (kind === "halo" || kind === "star") piece.billboardMode = Mesh.BILLBOARDMODE_ALL;
    }
    piece.isPickable = false;
    // The shaders and the ribbon put the vertices well outside the still shape.
    piece.alwaysSelectAsActiveMesh = true;
    piece.setEnabled(false);
    return piece;
  }

  private give(mesh: Mesh) {
    mesh.setEnabled(false);
    const key = (mesh.metadata as { pool: string }).pool;
    const list = this.free.get(key) ?? [];
    if (list.includes(mesh)) return;
    list.push(mesh);
    this.free.set(key, list);
  }
}
