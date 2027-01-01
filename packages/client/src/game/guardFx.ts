import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { getAbility, guardZoneOf, terrainHeight, type CombatEvent } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import type { CharacterInstance } from "./characterAssets";
import type { ShieldFrame } from "./meleeFx";
import { BODY_CENTER } from "./codeVisuals";
import type { FxMark, FxMarks } from "./fxMarks";
import type { SpellLight } from "./spellLights";
import type { Rehearsal } from "./rehearsal";

// The Guardian's Guard in the style of the casters' bolt (direction-artistique-sorts.md), decided on 2026-12-20 with its
// new rule (a zone around the Guardian for a few seconds, every melee hit on the allies in it blocked):
//
// - the cast: the Guardian's shield flares as its shield of light rises, and a ring runs on the ground to the edge of
//   the zone (the bolts of light it first threw all around were dropped the same day), and a big shield of light
//   rises from its chest to above its head, facing the camera, then fades there;
// - while it lasts, the Guardian's real shield gives way to a shield of light of the same shape, which follows its arm
//   (decided the same day: the real one, even flaring, did not shine enough);
// - while it lasts: a ribbon of light runs from the shield to the chest of each ally in the zone (one per ally, born and
//   gone as they come and go), and a whirl of wind around each of them: arcs nearly flat, wide of the body, rising;
// - a blow blocked: a big shield of light springs up in front of the ally, always facing the camera (2026-12-24: turned
//   to the striker, it was often seen from its edge) and leaning towards the side of the blow, with a ring of light that
//   opens around it, steel sparks and a flash; the shock runs back up the ribbon to the Guardian, whose own shield flares.

export const GUARD_SPELLS = new Set(["guard"]);

// Colors of the camps (as the Guardian's melee) and the palettes of BoltFx that carry them.
export const GUARD_PALETTES = ["gardeAube", "gardeCrepuscule"];
const STEEL_PALETTE = "acier";

// What it needs of a character (PlayerVisual).
export interface GuardActor {
  sessionId: string;
  root: TransformNode;
  isAlive: boolean;
  camp: number;
  character: CharacterInstance | null;
  state: { team: number };
  hasEffect(kind: "guardZone"): boolean;
}

// The ribbon of a link: points in the world already, uv.x across it, uv.y along it (0 at the shield). A pale heart,
// the camp's color, a soft glow on its edges; light flows from the shield to the ally; echo (0 to 1, from the ally to
// the shield; below 0 none) is the shock of a blocked blow running back.
Effect.ShadersStore.guardLinkVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 viewProjection;
varying vec2 vUV;
void main() {
  vUV = uv;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;
Effect.ShadersStore.guardLinkFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float time;
uniform float alpha;
uniform float echo;
void main() {
  float across = abs(vUV.x * 2.0 - 1.0);
  float along = vUV.y;
  float flow = pow(fract(along * 2.0 - time * 1.6), 6.0);
  // The ribbon is drawn in the middle of a wider strip: the shock swells it to the whole strip as it runs.
  float packet = echo < 0.0 ? 0.0 : 1.0 - smoothstep(0.0, 0.16, abs(along - (1.0 - echo)));
  float core = 0.13 + 0.07 * flow + 0.42 * packet;
  float reach = 0.4 + 0.6 * packet;
  vec3 tone;
  float a;
  if (across < core * 0.45) { tone = mix(color, vec3(1.0), 0.85); a = 1.0; }
  else if (across < core) { tone = mix(color, vec3(1.0), 0.3 + 0.4 * packet); a = 0.9; }
  else if (across < reach) { float glow = 1.0 - (across - core) / (reach - core); tone = color; a = glow * glow * (0.55 + 0.35 * packet); }
  else { tone = color; a = 0.0; }
  // Thinner towards the ally's end, and faded at both ends.
  a *= smoothstep(0.0, 0.06, along) * (1.0 - smoothstep(0.92, 1.0, along));
  gl_FragColor = vec4(tone * a * alpha * (1.0 + packet * 2.5), 1.0);
}`;
// The whirl of wind around an ally (decided 2026-12-20, after a first try of diagonal wisps): an open cone around it
// (uv.x around, uv.y upwards); WIND_ARCS arcs lying nearly flat, each over part of the way round, rise from the foot
// to the top while they turn, thinning and fading as they go up.
Effect.ShadersStore.guardWindVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vUV;
void main() {
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;
Effect.ShadersStore.guardWindFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float time;
uniform float alpha;
void main() {
  float a = 0.0;
  float core = 0.0;
  for (int k = 0; k < 4; k++) {
    float n = float(k);
    // Its height (0 at the foot, 1 at the top), climbing over and over, each arc a quarter of the way behind the last.
    float rise = fract(time * 0.42 + n * 0.25);
    // Nearly flat: a gentle sway round the way.
    float level = rise + 0.025 * sin(vUV.x * 6.2832 * 2.0 + n * 1.7);
    float width = 0.045 * (1.0 - 0.5 * rise);
    float band = 1.0 - smoothstep(0.0, width, abs(vUV.y - level));
    // Over part of the way round, its ends tapered; it turns as it rises.
    float around = fract(vUV.x - time * 0.55 - n * 0.37);
    float span = smoothstep(0.0, 0.12, around) * (1.0 - smoothstep(0.3, 0.55, around));
    float fade = smoothstep(0.0, 0.12, rise) * (1.0 - smoothstep(0.55, 1.0, rise));
    float arc = band * span * fade;
    a += arc;
    core += arc * (1.0 - smoothstep(0.0, width * 0.35, abs(vUV.y - level)));
  }
  vec3 tone = mix(color, vec3(1.0), 0.25 + 0.5 * clamp(core, 0.0, 1.0));
  gl_FragColor = vec4(tone * clamp(a, 0.0, 1.0) * alpha * 0.8, 1.0);
}`;
// The shield of light (a blocked blow, the shield on the arm, the one rising at the cast), redrawn on 2026-12-20: an
// escutcheon with a gently arched top, rounded corners and sides running without a break down to a point (uv up the
// plane); a thick double rim lit from the top left as if in relief; inside, a ring of runes around a glyph instead of
// the first cross. Steady: it only flares when a blow is blocked (pulse). life from 0 to 1 fades it; pulse brightens its fill.
Effect.ShadersStore.guardShieldFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform vec3 edge;
uniform float life;
uniform float alpha;
uniform float pulse;
float line(float d, float width) {
  return 1.0 - smoothstep(width * 0.5, width, abs(d));
}
float hash(float n) {
  return fract(sin(n * 91.345) * 47453.21);
}
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
void main() {
  vec2 p = vUV * 2.0 - 1.0;
  // How far inside the outline (about in uv units): the sides narrow smoothly to the point, the top arches.
  float t = clamp((0.8 - p.y) / 1.76, 0.0, 1.0);
  float halfWidth = 0.82 * (1.0 - pow(t, 2.4));
  float side = (halfWidth - abs(p.x)) * (0.55 + 0.45 * (1.0 - t));
  float top = 0.8 + 0.1 * (1.0 - p.x * p.x / 0.67) - p.y;
  float inside = smin(side, top, 0.16);
  if (inside <= 0.0) discard;
  // The rim: a thick bright band, a dark groove, a thin inner line; lit from the top left.
  float lit = 0.75 + 0.35 * dot(normalize(p + vec2(0.0001)), normalize(vec2(-0.5, 0.85)));
  float outer = 1.0 - smoothstep(0.09, 0.12, inside);
  float groove = smoothstep(0.12, 0.13, inside) * (1.0 - smoothstep(0.15, 0.16, inside));
  float inner = line(inside - 0.18, 0.03);
  float bevel = (1.0 - smoothstep(0.0, 0.12, inside)) * smoothstep(0.0, 0.02, inside);
  // The runes: a ring of eight cells around a glyph, a little above the middle.
  // (Kept clear of the inner rim down the flanks.)
  vec2 c = p - vec2(0.0, 0.14);
  float r = length(c);
  float turn = fract(atan(c.x, c.y + 0.00001) / 6.2831853 + 1.0);
  float ink = line(r - 0.42, 0.03) + line(r - 0.26, 0.025);
  float cells = 8.0;
  float cell = floor(turn * cells);
  float u = fract(turn * cells) - 0.5;
  float v = (r - 0.34) / 0.058;
  if (abs(v) < 1.0) {
    float h = hash(cell + 7.0);
    ink += line(u, 0.08) * step(abs(v), 0.85);
    ink += line(v - (h - 0.5) * 1.1 + u * 1.5, 0.18) * step(abs(u), 0.3);
    if (h > 0.45) ink += line(v + 0.5 - u * 0.9, 0.18) * step(abs(u), 0.24);
  }
  // The glyph: a standing stroke through a diamond, two chevrons under it.
  vec2 g = abs(c);
  ink += line(g.x + g.y * 0.75 - 0.15, 0.03) * step(g.y, 0.2);
  ink += line(c.x, 0.03) * step(g.y, 0.24);
  ink += line(c.y + 0.05 + g.x * 0.8, 0.03) * step(g.x, 0.1) + line(c.y + 0.12 + g.x * 0.8, 0.03) * step(g.x, 0.08);
  ink = clamp(ink, 0.0, 1.0);
  float fade = 1.0 - life;
  vec3 white = vec3(1.0);
  vec3 rgb = mix(edge, white, 0.75) * (outer * lit + bevel * 0.4)
           + edge * groove * 0.15
           + mix(edge, white, 0.55) * inner * 0.8
           + edge * (0.22 + 0.4 * pulse) * (1.0 - outer)
           + mix(color, white, 0.6) * ink * (0.7 + 0.3 * pulse);
  gl_FragColor = vec4(rgb * fade * alpha, 1.0);
}`;

// The ribbons: their points, width (m), how much they bow upwards (m); links fade in and out at this pace (per s).
const LINK_POINTS = 16;
// (The strip is 2.5 times the ribbon's own width: room for the shock of a block, see the shader.)
const LINK_WIDTH = 0.5;
const LINK_BOW = 0.6;
const LINK_FADE = 6;
// Where a ribbon ends on the ally: this share of its body center's height (the chest).
const CHEST = 1.05;
// The whirl: its height, its width at the foot and the top (m, well clear of the body), its own turn (radians per
// second; the arcs also run round it).
const WIND_HEIGHT = 2.0;
const WIND_FOOT = 2.0;
const WIND_TOP = 2.6;
const WIND_TURN = 0.6;
// The cast: the flame on the shield (size, gone in this many s), the ring on the ground, the flash.
const CAST_FLAME = 1.6;
const CAST_FLAME_LIFE = 0.45;
const CAST_RING_LIFE = 0.45;
const CAST_FLASH = { radius: 6, intensity: 2, time: 0.35 };
// The shield of light rising above the head at the cast: from the body's center to this height (m), its size (m,
// grown from 40 %), in this many seconds, the last FADE of them fading; its light.
const RISE = { to: 2.9, size: 1.2, life: 0.8, fade: 0.35, light: { radius: 4, intensity: 1.6 } };
// A blow blocked: the shield of light (its size, how long, how far in front of the ally), the sparks, the flash; the
// echo's run back up the ribbon, and the flare of the Guardian's shield then.
// (Bigger, brighter and twice as long since 2026-12-24.) It springs to a little over its size in GROW seconds, and fades
// over the last FADE; front: towards the camera; side: towards the striker (m).
const BLOCK = { size: 1.9, life: 0.65, grow: 0.09, fade: 0.3, front: 1, side: 0.3, halo: 1.1, bright: 0.62, ring: { size: 3.4, life: 0.4 } };
const BLOCK_SPARKS = 1.4;
const BLOCK_FLASH = { radius: 5.5, intensity: 2.4, time: 0.4 };
// (Made bigger and slower on 2026-12-20: hardly seen at first.) When it arrives, the shield flares: its halo, a burst
// of sparks, a light, and the shield of light itself swells and brightens for WARD_FLASH seconds.
const ECHO_RUN = 0.28;
const ECHO_FLARE = 2.2;
const ECHO_FLARE_LIFE = 0.35;
const ECHO_SPARKS = 0.8;
const ECHO_LIGHT = { radius: 5, intensity: 2.4, time: 0.3 };
const WARD_FLASH = 0.3;

// The shield of light in place of the real one while the Guard lasts: how much bigger than the real one, how far in
// front of its face (m), its glow (its fill's steady pulse), its halo, its light; it grows and fades in
// these many seconds. Without a real shield, it stands in front of the chest.
const WARD_SCALE = 1.35;
const WARD_FRONT = 0.05;
// (Steady since 2026-12-20: its beat looked like blinking; only a blocked blow makes it flare.)
const WARD_GLOW = 0.6;
const WARD_HALO = 0.9;
const WARD_LIGHT = { radius: 3.5, intensity: 1.1 };
const WARD_GROW = 0.15;
const WARD_FADE = 0.25;
const WARD_BARE = { width: 0.7, height: 0.9, front: 0.45 };

const UP = new Vector3(0, 1, 0);

// The shield of light rising above the head at the cast.
interface Rise {
  guardian: GuardActor;
  mark: FxMark;
  halo: Mesh | null;
  age: number;
  at: Vector3;
  color: Color3;
}

// The shield of light in front of an ally whose blow was blocked.
interface Block {
  ally: GuardActor;
  mark: FxMark;
  ring: FxMark;
  halo: Mesh | null;
  age: number;
  // Towards the striker, on the ground.
  towards: Vector3;
}

interface Ward {
  guardian: GuardActor;
  mark: FxMark;
  halo: Mesh | null;
  // The real shield's meshes hidden meanwhile.
  hidden: { mesh: { isVisible: boolean; isDisposed(): boolean } }[];
  age: number;
  // Seconds since it began to fade (null: still up).
  leaving: number | null;
  // Seconds since a blow's shock reached it (see shieldFlash).
  flash: number;
  wanted: boolean;
  at: Vector3;
}

interface Link {
  key: string;
  guardianId: string;
  allyId: string;
  camp: number;
  wanted: boolean;
  alpha: number;
  ribbon: Mesh;
  ribbonMaterial: ShaderMaterial;
  positions: Float32Array;
  wind: Mesh;
  windMaterial: ShaderMaterial;
  // Seconds since a blocked blow sent its shock back (null: none running).
  echo: number | null;
}

// A flame held on a Guardian's shield for a moment (the cast, the echo of a block).
interface Flare {
  guardian: GuardActor;
  flame: Mesh | null;
  halo: Mesh;
  size: number;
  life: number;
  age: number;
}

interface Pop {
  mark: FxMark;
  age: number;
  life: number;
}

interface Flash {
  at: Vector3;
  age: number;
  radius: number;
  intensity: number;
  time: number;
  color: Color3;
}

export class GuardFx {
  private links = new Map<string, Link>();
  private free: Link[] = [];
  private flares: Flare[] = [];
  private wards = new Map<string, Ward>();
  private pops: Pop[] = [];
  private rises: Rise[] = [];
  private blocks: Block[] = [];
  private flashes: Flash[] = [];
  private time = 0;
  private windTemplate: Mesh | null = null;
  private readonly radius = guardZoneOf(getAbility("guard"))?.radius ?? 8;
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly c = new Vector3();

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
    // The middle of a character's shield (its body's center when it holds none).
    private shieldPoint: (actor: GuardActor, out: Vector3) => Vector3,
    // The shape of a character's real shield (null without one).
    private shieldFrame: (actor: GuardActor) => ShieldFrame | null,
  ) {}

  update(dt: number, actors: Iterable<GuardActor>) {
    this.time += dt;
    const list = [...actors];
    for (const link of this.links.values()) link.wanted = false;
    for (const ward of this.wards.values()) ward.wanted = false;
    const byId = new Map(list.map((actor) => [actor.sessionId, actor]));
    for (const guardian of list) {
      if (!guardian.isAlive || !guardian.root.isEnabled() || !guardian.hasEffect("guardZone")) continue;
      let ward = this.wards.get(guardian.sessionId);
      if (ward && ward.leaving !== null) {
        // Raised again while it faded: a fresh one.
        this.dropWard(ward);
        ward = undefined;
      }
      if (!ward) {
        ward = this.takeWard(guardian) ?? undefined;
        if (ward) this.wards.set(guardian.sessionId, ward);
      }
      if (ward) ward.wanted = true;
      const g = guardian.root.getAbsolutePosition();
      for (const ally of list) {
        if (ally === guardian || !ally.isAlive || !ally.root.isEnabled() || ally.state.team !== guardian.state.team) continue;
        const p = ally.root.getAbsolutePosition();
        if (Math.hypot(p.x - g.x, p.z - g.z) > this.radius) continue;
        const key = `${guardian.sessionId}:${ally.sessionId}`;
        let link = this.links.get(key);
        if (!link) {
          link = this.takeLink(key, guardian, ally);
          this.links.set(key, link);
        }
        link.wanted = true;
      }
    }
    for (const [key, link] of this.links) {
      link.alpha = Math.max(0, Math.min(1, link.alpha + (link.wanted ? 1 : -1) * LINK_FADE * dt));
      const guardian = byId.get(link.guardianId);
      const ally = byId.get(link.allyId);
      if (link.alpha <= 0 || !guardian || !ally) {
        // A shock still running back up the ribbon reaches the shield all the same.
        if (link.echo !== null && guardian) this.shieldFlash(guardian);
        this.giveLink(link);
        this.links.delete(key);
        continue;
      }
      this.drawLink(link, guardian, ally, dt);
    }
    for (const [id, ward] of this.wards) {
      if (!ward.wanted && ward.leaving === null) this.leaveWard(ward);
      if (!this.drawWard(ward, dt)) {
        this.dropWard(ward);
        this.wards.delete(id);
      }
    }
    for (let i = this.flares.length - 1; i >= 0; i--) this.updateFlare(this.flares[i], dt, i);
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const pop = this.pops[i];
      pop.age += dt;
      if (pop.age >= pop.life) {
        this.marks.give(pop.mark);
        this.pops.splice(i, 1);
        continue;
      }
      pop.mark.material.setFloat("life", pop.age / pop.life);
    }
    for (let i = this.rises.length - 1; i >= 0; i--) {
      if (this.updateRise(this.rises[i], dt)) continue;
      this.dropRise(this.rises[i]);
      this.rises.splice(i, 1);
    }
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      if (this.updateBlock(this.blocks[i], dt)) continue;
      this.dropBlock(this.blocks[i]);
      this.blocks.splice(i, 1);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].age += dt;
      if (this.flashes[i].age >= this.flashes[i].time) this.flashes.splice(i, 1);
    }
  }

  // The Guard goes up (the server's "ability" event): the shield lights up, a ring runs to the edge, a shield of light rises above the head.
  onAbility(abilityId: string, caster: GuardActor | undefined) {
    if (abilityId !== "guard" || !caster) return;
    const palette = GUARD_PALETTES[caster.camp] ?? GUARD_PALETTES[0];
    const color = this.bolts.colorOf(palette);
    if (!color) return;
    this.flare(caster, CAST_FLAME, CAST_FLAME_LIFE, true);
    const steel = this.bolts.colorOf(STEEL_PALETTE);
    if (steel) {
      const mark = this.marks.take("guardShield", steel, color);
      mark.mesh.rotationQuaternion = new Quaternion();
      const rise: Rise = { guardian: caster, mark, halo: this.bolts.takePiece("halo", palette), age: 0, at: new Vector3(), color };
      if (this.updateRise(rise, 0)) this.rises.push(rise);
      else this.dropRise(rise);
    }
    const from = this.shieldPoint(caster, new Vector3());
    const g = caster.root.getAbsolutePosition();
    const ring = this.marks.take("fxRing", color);
    ring.mesh.position.set(g.x, terrainHeight(g.x, g.z) + 0.06, g.z);
    // The ring's band ends at 0.95 of its half size.
    const size = (this.radius * 2) / 0.95;
    ring.mesh.scaling.set(size, 1, size);
    this.pops.push({ mark: ring, age: 0, life: CAST_RING_LIFE });
    this.flashes.push({ at: from.clone(), age: 0, ...CAST_FLASH, color });
  }

  // A blow blocked by a Guardian (detail: the Guardian), on another character than itself: the shield of light in front
  // of the ally, the sparks, and the shock back up the ribbon to the Guardian.
  onCombat(event: CombatEvent, source: GuardActor | undefined, target: GuardActor | undefined, byId: (id: string) => GuardActor | undefined) {
    if (event.kind !== "blocked" || !target || !event.detail || event.detail === event.targetId) return;
    const guardian = byId(event.detail);
    // A block of the Protective Leap's cone has the same shape: only those of a Guard up are drawn here.
    if (!guardian?.hasEffect("guardZone")) return;
    const palette = GUARD_PALETTES[guardian.camp] ?? GUARD_PALETTES[0];
    const color = this.bolts.colorOf(palette);
    const steel = this.bolts.colorOf(STEEL_PALETTE);
    if (!color || !steel) return;
    const p = target.root.getAbsolutePosition();
    // The side of the blow: from the striker (else from the Guardian's side).
    const incoming = source ? p.subtract(source.root.getAbsolutePosition()) : p.subtract(guardian.root.getAbsolutePosition());
    incoming.y = 0;
    if (incoming.lengthSquared() < 1e-4) incoming.set(0, 0, 1);
    incoming.normalize();
    const center = new Vector3(p.x, p.y + BODY_CENTER, p.z).subtract(incoming.scale(BLOCK.side));
    // Blows close together: the shield already up springs again.
    const again = this.blocks.findIndex((block) => block.ally.sessionId === target.sessionId);
    if (again >= 0) this.dropBlock(this.blocks.splice(again, 1)[0]);
    const block: Block = {
      ally: target,
      mark: this.marks.take("guardShield", steel, color),
      ring: this.marks.take("fxRing", color),
      halo: this.bolts.takePiece("halo", palette),
      age: 0,
      towards: incoming.scale(-1),
    };
    block.mark.mesh.rotationQuaternion = new Quaternion();
    block.ring.mesh.rotationQuaternion = new Quaternion();
    if (this.updateBlock(block, 0)) this.blocks.push(block);
    else this.dropBlock(block);
    this.bolts.burst(STEEL_PALETTE, center, incoming, BLOCK_SPARKS, false);
    this.flashes.push({ at: center, age: 0, ...BLOCK_FLASH, color: steel });
    const link = this.links.get(`${guardian.sessionId}:${target.sessionId}`);
    if (link) link.echo = 0;
    else this.shieldFlash(guardian);
  }

  lights(out: SpellLight[]) {
    for (const rise of this.rises) {
      const fade = this.riseAlpha(rise);
      out.push({ x: rise.at.x, y: rise.at.y, z: rise.at.z, radius: RISE.light.radius, intensity: RISE.light.intensity * fade, color: rise.color });
    }
    for (const ward of this.wards.values()) {
      const color = this.bolts.colorOf(GUARD_PALETTES[ward.guardian.camp] ?? GUARD_PALETTES[0]);
      if (color) out.push({ x: ward.at.x, y: ward.at.y, z: ward.at.z, radius: WARD_LIGHT.radius, intensity: WARD_LIGHT.intensity * this.wardShare(ward), color });
    }
    for (const flash of this.flashes) {
      const fade = 1 - flash.age / flash.time;
      out.push({ x: flash.at.x, y: flash.at.y, z: flash.at.z, radius: flash.radius, intensity: flash.intensity * fade * fade, color: flash.color });
    }
  }

  clear() {
    for (const ward of this.wards.values()) this.dropWard(ward);
    this.wards.clear();
    for (const link of this.links.values()) this.giveLink(link);
    this.links.clear();
    for (const flare of this.flares) this.dropFlare(flare);
    this.flares = [];
    for (const rise of this.rises) this.dropRise(rise);
    this.rises = [];
    for (const block of this.blocks) this.dropBlock(block);
    this.blocks = [];
    for (const pop of this.pops) this.marks.give(pop.mark);
    this.pops = [];
    this.flashes = [];
  }

  dispose() {
    this.clear();
    for (const link of this.free) {
      link.ribbon.dispose();
      link.ribbonMaterial.dispose();
      link.wind.dispose();
      link.windMaterial.dispose();
    }
    this.free = [];
    this.windTemplate?.dispose();
    this.windTemplate = null;
  }

  // --- Links ---

  private takeLink(key: string, guardian: GuardActor, ally: GuardActor): Link {
    const palette = GUARD_PALETTES[guardian.camp] ?? GUARD_PALETTES[0];
    const color = this.bolts.colorOf(palette)!;
    let link = this.free.pop();
    if (!link) link = this.newLink();
    link.key = key;
    link.guardianId = guardian.sessionId;
    link.allyId = ally.sessionId;
    link.camp = guardian.camp;
    link.alpha = 0;
    link.echo = null;
    link.ribbonMaterial.setColor3("color", color);
    link.windMaterial.setColor3("color", color);
    link.ribbon.setEnabled(true);
    link.wind.setEnabled(true);
    return link;
  }

  private giveLink(link: Link) {
    link.ribbon.setEnabled(false);
    link.wind.setEnabled(false);
    this.free.push(link);
  }

  rehearse(): Rehearsal {
    const link = this.newLink();
    return { meshes: [link.ribbon, link.wind], done: () => this.giveLink(link) };
  }

  private newLink(): Link {
    const ribbon = new Mesh("guardLink", this.scene);
    const positions = new Float32Array(LINK_POINTS * 2 * 3);
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < LINK_POINTS; i++) {
      const along = i / (LINK_POINTS - 1);
      uvs.push(0, along, 1, along);
      if (i < LINK_POINTS - 1) {
        const k = i * 2;
        indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const data = new VertexData();
    data.positions = positions;
    data.uvs = uvs;
    data.indices = indices;
    data.applyToMesh(ribbon, true);
    ribbon.isPickable = false;
    ribbon.alwaysSelectAsActiveMesh = true;
    const ribbonMaterial = new ShaderMaterial("guardLink", this.scene, { vertex: "guardLink", fragment: "guardLink" }, {
      attributes: ["position", "uv"],
      uniforms: ["viewProjection", "color", "time", "alpha", "echo"],
      needAlphaBlending: true,
    });
    ribbonMaterial.alphaMode = Constants.ALPHA_ADD;
    ribbonMaterial.disableDepthWrite = true;
    ribbonMaterial.backFaceCulling = false;
    ribbon.material = ribbonMaterial;
    this.windTemplate ??= this.makeWindTemplate();
    const wind = this.windTemplate.clone("guardWind");
    wind.isPickable = false;
    const windMaterial = new ShaderMaterial("guardWind", this.scene, { vertex: "guardWind", fragment: "guardWind" }, {
      attributes: ["position", "uv"],
      uniforms: ["worldViewProjection", "color", "time", "alpha"],
      needAlphaBlending: true,
    });
    windMaterial.alphaMode = Constants.ALPHA_ADD;
    windMaterial.disableDepthWrite = true;
    windMaterial.backFaceCulling = false;
    wind.material = windMaterial;
    return { key: "", guardianId: "", allyId: "", camp: 0, wanted: false, alpha: 0, ribbon, ribbonMaterial, positions, wind, windMaterial, echo: null };
  }

  private makeWindTemplate(): Mesh {
    const mesh = CreateCylinder("guardWind", { height: WIND_HEIGHT, diameterBottom: WIND_FOOT, diameterTop: WIND_TOP, tessellation: 28, cap: Mesh.NO_CAP }, this.scene);
    // Its foot at the origin.
    mesh.bakeTransformIntoVertices(mesh.getWorldMatrix().clone().setTranslationFromFloats(0, WIND_HEIGHT / 2, 0));
    mesh.setEnabled(false);
    return mesh;
  }

  private drawLink(link: Link, guardian: GuardActor, ally: GuardActor, dt: number) {
    const camera = this.scene.activeCamera;
    const from = this.shieldPoint(guardian, this.a);
    const p = ally.root.getAbsolutePosition();
    const to = this.b.set(p.x, p.y + BODY_CENTER * CHEST, p.z);
    const positions = link.positions;
    for (let i = 0; i < LINK_POINTS; i++) {
      const t = i / (LINK_POINTS - 1);
      // A curve bowing upwards between the shield and the chest.
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t + LINK_BOW * 4 * t * (1 - t);
      const z = from.z + (to.z - from.z) * t;
      // Its tangent, and its side facing the camera.
      const tx = to.x - from.x;
      const ty = to.y - from.y + LINK_BOW * 4 * (1 - 2 * t);
      const tz = to.z - from.z;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      if (camera) {
        const vx = camera.globalPosition.x - x;
        const vy = camera.globalPosition.y - y;
        const vz = camera.globalPosition.z - z;
        sx = ty * vz - tz * vy;
        sy = tz * vx - tx * vz;
        sz = tx * vy - ty * vx;
      }
      const length = Math.hypot(sx, sy, sz) || 1;
      const half = (LINK_WIDTH / 2) * (1 - 0.35 * t);
      sx = (sx / length) * half;
      sy = (sy / length) * half;
      sz = (sz / length) * half;
      positions.set([x - sx, y - sy, z - sz, x + sx, y + sy, z + sz], i * 6);
    }
    link.ribbon.updateVerticesData("position", positions, false, true);
    link.ribbonMaterial.setFloat("time", this.time);
    link.ribbonMaterial.setFloat("alpha", link.alpha);
    let echo = -1;
    if (link.echo !== null) {
      link.echo += dt;
      echo = Math.min(1, link.echo / ECHO_RUN);
      if (link.echo >= ECHO_RUN) {
        link.echo = null;
        this.shieldFlash(guardian);
      }
    }
    link.ribbonMaterial.setFloat("echo", echo);
    link.wind.position.set(p.x, p.y + 0.05, p.z);
    link.wind.rotation.y = -this.time * WIND_TURN;
    link.windMaterial.setFloat("time", this.time);
    link.windMaterial.setFloat("alpha", link.alpha);
  }

  // --- The shield of light ---

  private takeWard(guardian: GuardActor): Ward | null {
    const palette = GUARD_PALETTES[guardian.camp] ?? GUARD_PALETTES[0];
    const color = this.bolts.colorOf(palette);
    const steel = this.bolts.colorOf(STEEL_PALETTE);
    if (!color || !steel) return null;
    const mark = this.marks.take("guardShield", steel, color);
    mark.mesh.rotationQuaternion = new Quaternion();
    const hidden: Ward["hidden"] = [];
    for (const mesh of this.shieldFrame(guardian)?.meshes ?? []) {
      if (mesh.isDisposed() || !mesh.isVisible) continue;
      mesh.isVisible = false;
      hidden.push({ mesh });
    }
    const ward: Ward = { guardian, mark, halo: this.bolts.takePiece("halo", palette), hidden, age: 0, leaving: null, flash: Infinity, wanted: true, at: new Vector3() };
    return ward;
  }

  // It fades: the real shield is back at once, under it.
  private leaveWard(ward: Ward) {
    ward.leaving = 0;
    this.showShield(ward);
  }

  private showShield(ward: Ward) {
    for (const { mesh } of ward.hidden) if (!mesh.isDisposed()) mesh.isVisible = true;
    ward.hidden = [];
  }

  private dropWard(ward: Ward) {
    this.showShield(ward);
    this.marks.give(ward.mark);
    if (ward.halo) this.bolts.givePiece(ward.halo);
    ward.halo = null;
  }

  // How much of it shows: growing, then whole, then fading.
  private wardShare(ward: Ward): number {
    if (ward.leaving !== null) return Math.max(0, 1 - ward.leaving / WARD_FADE);
    return Math.min(1, ward.age / WARD_GROW);
  }

  // Places it on the real shield (or in front of the chest); false once it has faded.
  private drawWard(ward: Ward, dt: number): boolean {
    ward.age += dt;
    if (ward.leaving !== null) ward.leaving += dt;
    const share = this.wardShare(ward);
    if (ward.leaving !== null && share <= 0) return false;
    const guardian = ward.guardian;
    if (guardian.root.isDisposed()) return false;
    const body = guardian.root.getAbsolutePosition();
    const frame = this.shieldFrame(guardian);
    const normal = this.a;
    const up = this.b;
    let width: number;
    let height: number;
    if (frame) {
      const world = frame.node.computeWorldMatrix(true);
      Vector3.TransformCoordinatesToRef(frame.center, world, ward.at);
      Vector3.TransformNormalToRef(frame.normal, world, normal).normalize();
      Vector3.TransformNormalToRef(frame.up, world, up);
      // Sizes measured in the attach node: times its scale in the world.
      height = frame.height * up.length();
      width = frame.width * Vector3.TransformNormal(frame.side, world).length();
      // Its face away from the body.
      if ((ward.at.x - body.x) * normal.x + (ward.at.z - body.z) * normal.z < 0) normal.scaleInPlace(-1);
      if (up.y < 0) up.scaleInPlace(-1);
      // A model loaded (or rebuilt) since it rose: its shield is hidden too.
      if (ward.leaving === null) {
        for (const mesh of frame.meshes) {
          if (mesh.isDisposed() || !mesh.isVisible) continue;
          mesh.isVisible = false;
          ward.hidden.push({ mesh });
        }
      }
    } else {
      // Its real shield knocked away (Riposte) shows where it lies.
      this.showShield(ward);
      guardian.root.getDirectionToRef(Vector3.Forward(), normal);
      normal.y = 0;
      normal.normalize();
      up.copyFrom(UP);
      ward.at.set(body.x, body.y + BODY_CENTER, body.z).addInPlace(normal.scale(WARD_BARE.front));
      width = WARD_BARE.width;
      height = WARD_BARE.height;
    }
    // Up square to the face.
    up.subtractInPlace(normal.scale(Vector3.Dot(up, normal))).normalize();
    ward.at.addInPlace(normal.scale(WARD_FRONT));
    const side = Vector3.Cross(normal, up);
    const mesh = ward.mark.mesh;
    mesh.position.copyFrom(ward.at);
    Quaternion.RotationQuaternionFromAxisToRef(side, normal, up, mesh.rotationQuaternion!);
    ward.flash += dt;
    const flash = ward.flash < WARD_FLASH ? 1 - ward.flash / WARD_FLASH : 0;
    const grow = (ward.leaving === null ? share : 1) * (1 + 0.2 * flash);
    mesh.scaling.set(width * WARD_SCALE * grow, 1, height * WARD_SCALE * grow);
    const pulse = WARD_GLOW + 2.5 * flash;
    ward.mark.material.setFloat("pulse", pulse);
    ward.mark.material.setFloat("life", 0.1);
    ward.mark.material.setFloat("alpha", share);
    if (ward.halo) {
      ward.halo.position.copyFrom(ward.at);
      // Steady: the flash of a block has its own halo (shieldFlash).
      ward.halo.scaling.setAll(WARD_HALO * share);
    }
    return true;
  }

  // Its face to the camera, its top as close to upwards as that allows (seen whole under the game's steep camera).
  // Leaves the way to the camera in this.c, its right in this.a.
  private faceCamera(at: Vector3, out: Quaternion) {
    const camera = this.scene.activeCamera;
    const facing = this.c;
    if (camera) camera.globalPosition.subtractToRef(at, facing);
    else facing.set(0, 0, -1);
    if (facing.lengthSquared() < 1e-4) facing.set(0, 0, -1);
    facing.normalize();
    const up = this.b.copyFrom(UP).subtractInPlace(facing.scale(facing.y));
    if (up.lengthSquared() < 1e-4) up.set(0, 0, 1);
    up.normalize();
    Vector3.CrossToRef(facing, up, this.a);
    Quaternion.RotationQuaternionFromAxisToRef(this.a, facing, up, out);
  }

  // --- The shield of a blocked blow ---

  // Keeps it in front of the ally, face to the camera; false once it has faded.
  private updateBlock(block: Block, dt: number): boolean {
    block.age += dt;
    if (block.age >= BLOCK.life || block.ally.root.isDisposed() || !block.ally.root.isEnabled()) return false;
    const body = block.ally.root.getAbsolutePosition();
    const mesh = block.mark.mesh;
    mesh.position.set(body.x, body.y + BODY_CENTER, body.z);
    this.faceCamera(mesh.position, mesh.rotationQuaternion!);
    mesh.position.addInPlace(this.c.scale(BLOCK.front)).addInPlace(block.towards.scale(BLOCK.side));
    // Springs up a little too big, settles, then fades while it opens slightly.
    const spring = block.age < BLOCK.grow ? 0.5 + 0.65 * (block.age / BLOCK.grow) : 1 + 0.15 * Math.exp(-(block.age - BLOCK.grow) * 16);
    const alpha = Math.min(1, (BLOCK.life - block.age) / BLOCK.fade);
    const size = BLOCK.size * spring * (1 + 0.12 * (1 - alpha));
    mesh.scaling.set(size, 1, size);
    const { material } = block.mark;
    material.setFloat("pulse", 0.35 + 1.5 * Math.exp(-block.age * 9));
    material.setFloat("life", 0);
    // (Not whiter: the color of the camp and the runes must show.)
    material.setFloat("alpha", alpha * BLOCK.bright);
    const ring = block.ring;
    const opened = Math.min(1, block.age / BLOCK.ring.life);
    ring.mesh.setEnabled(opened < 1);
    ring.mesh.position.copyFrom(mesh.position);
    ring.mesh.rotationQuaternion!.copyFrom(mesh.rotationQuaternion!);
    ring.mesh.scaling.set(BLOCK.ring.size, 1, BLOCK.ring.size);
    ring.material.setFloat("life", opened);
    if (block.halo) {
      block.halo.position.copyFrom(mesh.position);
      block.halo.scaling.setAll(BLOCK.halo * alpha * (1 + 0.6 * Math.exp(-block.age * 9)));
    }
    return true;
  }

  private dropBlock(block: Block) {
    this.marks.give(block.mark);
    this.marks.give(block.ring);
    if (block.halo) this.bolts.givePiece(block.halo);
  }

  // --- The shield rising above the head at the cast ---

  private riseAlpha(rise: { age: number }): number {
    return Math.max(0, Math.min(1, (RISE.life - rise.age) / RISE.fade));
  }

  // Moves it up, grows it, turns it to the camera; false once it has faded.
  private updateRise(rise: Rise, dt: number): boolean {
    rise.age += dt;
    if (rise.age >= RISE.life || rise.guardian.root.isDisposed() || !rise.guardian.isAlive) return false;
    const t = rise.age / RISE.life;
    const ease = 1 - (1 - t) * (1 - t) * (1 - t);
    const body = rise.guardian.root.getAbsolutePosition();
    rise.at.set(body.x, body.y + BODY_CENTER + (RISE.to - BODY_CENTER) * ease, body.z);
    const mesh = rise.mark.mesh;
    mesh.position.copyFrom(rise.at);
    this.faceCamera(rise.at, mesh.rotationQuaternion!);
    const size = RISE.size * (0.4 + 0.6 * Math.min(1, ease * 1.6));
    mesh.scaling.set(size, 1, size);
    const alpha = this.riseAlpha(rise);
    rise.mark.material.setFloat("pulse", 1.2);
    rise.mark.material.setFloat("life", 0.1);
    rise.mark.material.setFloat("alpha", alpha);
    if (rise.halo) {
      rise.halo.position.copyFrom(rise.at);
      rise.halo.scaling.setAll(size * 1.1 * alpha);
    }
    return true;
  }

  private dropRise(rise: Rise) {
    this.marks.give(rise.mark);
    if (rise.halo) this.bolts.givePiece(rise.halo);
  }

  // A blow's shock reaches the Guardian's shield: it flares.
  private shieldFlash(guardian: GuardActor) {
    // Dead or out of sight meanwhile: nothing to light.
    if (!guardian.isAlive || !guardian.root.isEnabled()) return;
    const palette = GUARD_PALETTES[guardian.camp] ?? GUARD_PALETTES[0];
    const color = this.bolts.colorOf(palette);
    this.flare(guardian, ECHO_FLARE, ECHO_FLARE_LIFE, false);
    const at = this.shieldPoint(guardian, new Vector3());
    const body = guardian.root.getAbsolutePosition();
    const outward = new Vector3(at.x - body.x, 0, at.z - body.z);
    if (outward.lengthSquared() < 1e-4) guardian.root.getDirectionToRef(Vector3.Forward(), outward);
    // burst takes the direction the blow came from: from outside, towards the shield.
    this.bolts.burst(palette, at, outward.normalize().scaleInPlace(-1), ECHO_SPARKS, false);
    if (color) this.flashes.push({ at, age: 0, ...ECHO_LIGHT, color });
    const ward = this.wards.get(guardian.sessionId);
    if (ward) ward.flash = 0;
  }

  // --- The shield's flame ---

  private flare(guardian: GuardActor, size: number, life: number, withFlame: boolean) {
    const palette = GUARD_PALETTES[guardian.camp] ?? GUARD_PALETTES[0];
    const halo = this.bolts.takePiece("halo", palette);
    if (!halo) return;
    const flame = withFlame ? this.bolts.takePiece("flame", palette) : null;
    const flare: Flare = { guardian, flame, halo, size, life, age: 0 };
    this.flares.push(flare);
    this.updateFlare(flare, 0, this.flares.length - 1);
  }

  private updateFlare(flare: Flare, dt: number, index: number) {
    flare.age += dt;
    const share = flare.age / flare.life;
    if (share >= 1 || flare.guardian.root.isDisposed()) {
      this.dropFlare(flare);
      this.flares.splice(index, 1);
      return;
    }
    const at = this.shieldPoint(flare.guardian, this.c);
    const size = flare.size * (share < 0.25 ? share / 0.25 : 1 - (share - 0.25) / 0.75);
    if (flare.flame) this.bolts.placeFlame(flare.flame, flare.halo, at, size);
    else {
      flare.halo.position.copyFrom(at);
      flare.halo.scaling.setAll(size);
    }
  }

  private dropFlare(flare: Flare) {
    if (flare.flame) this.bolts.givePiece(flare.flame);
    this.bolts.givePiece(flare.halo);
  }
}
