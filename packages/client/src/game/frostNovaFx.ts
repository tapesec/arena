import "@babylonjs/core/Meshes/thinInstanceMesh";
import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Constants } from "@babylonjs/core/Engines/constants";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateIcoSphere } from "@babylonjs/core/Meshes/Builders/icoSphereBuilder";
import type { Scene } from "@babylonjs/core/scene";
import { buildCrystals, iceCrystalMaterial, seeded } from "./iceWallFx";
import { getAbility } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import type { FxMark, FxMarks } from "./fxMarks";
import type { SpellLight } from "./spellLights";
import { rehearseMaterial, type Rehearsal } from "./rehearsal";

// The Arcanist's Frost Nova (instant since 2026-12-20), drawn in the spells' style (direction-artistique-sorts.md).
// Redrawn on 2026-12-20 after a reference the user chose (a radial burst of ice, adapted to our flat style):
// - the strike: when the hands come down (the ability's release), a white-blue flash and a burst of frost at the
//   Arcanist's feet;
// - the burst: a white disc of frost streaks shoots out from the Arcanist to the edge of the zone (its radius, 7 m) in a quarter
//   of a second, a bright front on its rim, then dies down to frosted ground streaked outwards; a jagged ring of blue
//   light marks the edge of the zone;
// - the blizzard: when the front reaches the edge, a soft wall of blue blizzard bursts up all round it, like a wave of
//   flames but cold: tongues of mist billowing up and out, white at their foot, blue above, fading to nothing;
// - the blades: a crown of small ice blades (the Ice Wall's crystals) bursts out of the ground along the edge as the
//   front reaches it, leaning hard outwards; they sink back as the frost melts; a blue light on the ground and the
//   characters, strong at the strike.
// (Revised on 2026-12-20 at the user's request: no snowflake, smaller blades on the edge only, the blizzard added.)
// - the ice: behind the front the ground turns to a pale sheet of ice that breaks at once, cracks of light running
//   out from the middle with the front (a few long ones and the crazing between them), and small shards of ice fly up as it breaks,
//   spinning, then fall and bounce on the ground; the blizzard is short (it bursts and dies down within a second).
// The enemies caught wear ice shackles for as long as they are rooted (statusFx.ts).

Effect.ShadersStore.frostNovaBurstFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform vec3 edge;
uniform float alpha;
uniform float progress;
uniform float life;
// How far the cracks have run out from the middle (0 to 1 of the radius).
uniform float wave;
float hash(float n) { return fract(sin(n) * 43758.5453); }
vec2 hash2(vec2 q) { return fract(sin(vec2(dot(q, vec2(127.1, 311.7)), dot(q, vec2(269.5, 183.3)))) * 43758.5453); }
// Cracks: the edges between cells (Voronoi, distance to the nearest edge).
float cracks(vec2 q) {
  vec2 i = floor(q);
  vec2 f = fract(q);
  vec2 nearest = vec2(0.0);
  vec2 cell = vec2(0.0);
  float best = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = g + hash2(i + g) - f;
      float d = dot(o, o);
      if (d < best) { best = d; nearest = o; cell = g; }
    }
  }
  float border = 8.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      vec2 g = cell + vec2(float(x), float(y));
      vec2 o = g + hash2(i + g) - f;
      if (dot(o - nearest, o - nearest) > 0.0001) border = min(border, dot(0.5 * (nearest + o), normalize(o - nearest)));
    }
  }
  return border;
}
void main() {
  vec2 p = vUV * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.1) discard;
  float a = atan(p.y, p.x);
  // Streaks out from the middle: the circle cut into thin wedges, each its own length and brightness.
  float cells = 150.0;
  float x = (a / 6.2831853 + 0.5) * cells;
  float k = floor(x);
  float f = abs(fract(x) - 0.5) * 2.0;
  float h = hash(k);
  float h2 = hash(k + 31.7);
  // Starting away from the middle, where the wedges get too thin to draw cleanly.
  float start = 0.1 + h * 0.2;
  float end = 0.55 + 0.45 * h2;
  float streak = (1.0 - smoothstep(0.25 + 0.3 * h, 0.75, f)) * smoothstep(start, start + 0.08, r) * (1.0 - smoothstep(end - 0.15, end, r));
  // Shown behind the front.
  float behind = 1.0 - smoothstep(progress - 0.05, progress, r);
  vec3 pale = mix(color, vec3(1.0), 0.8);
  // The flash: streaks of frost, brighter towards the edge; the middle stays clear, the fighters are seen through it
  // (it was a white disc, opaque by day: 2026-12-23).
  vec3 flash = (pale * 0.12 + pale * streak * 0.75 * smoothstep(0.1, 0.8, r)) * life;
  // The ice sheet: a pale cyan glaze with broad glints across it.
  float glint = smoothstep(0.55, 1.0, sin((p.x * 0.8 + p.y) * 7.0)) * 0.12;
  // Frosted over: nearly white, a fine powder of brighter specks on it.
  float speck = step(0.86, hash2(floor(p * 60.0)).x) * 0.12;
  vec3 frost = mix(color, vec3(1.0), 0.72) * (0.2 + glint + speck) * (0.55 + 0.45 * r) + edge * 0.04;
  // Then it breaks: cracks of light run out from the middle (a few long ones, then the crazing between them), a white
  // flare where they are opening.
  float jitter = (hash(floor(a * 9.0)) - 0.5) * 0.06;
  float open = 1.0 - smoothstep(wave - 0.04, wave, r + jitter);
  // (Only worked out once the ice breaks: the crazing is the costly part.)
  float crazing = wave > 0.0 ? 1.0 - smoothstep(0.0, 0.035, cracks(p * 7.0)) : 0.0;
  float spokes = 1.0 - smoothstep(0.0, 0.012, abs(sin(a * 3.5 + sin(r * 9.0) * 0.35)) * r);
  float crack = max(crazing, spokes * smoothstep(0.08, 0.2, r)) * open;
  float opening = 1.0 - smoothstep(0.0, 0.12, abs(wave - r));
  frost += (mix(color, vec3(1.0), 0.7) * crack * (0.9 + opening * 0.8)) + edge * crack * 0.3;
  // The bright front while it runs.
  float front = (1.0 - smoothstep(0.0, 0.05, abs(r - progress))) * step(progress, 0.999) * step(r, 1.0);
  vec3 rgb = (flash + frost) * behind + pale * front * 1.3;
  // The jagged ring of blue light at the edge, once reached.
  float jag = 0.965 + 0.022 * sin(a * 23.0 + 1.3) + 0.014 * sin(a * 61.0) + 0.01 * (hash(floor(x * 0.4)) - 0.5);
  float ring = 1.0 - smoothstep(0.0, 0.012, abs(r - jag));
  float halo = (1.0 - smoothstep(0.0, 0.07, abs(r - jag))) * 0.45;
  float reached = smoothstep(0.9, 1.0, progress);
  rgb += (mix(color, vec3(1.0), 0.5) * ring + edge * halo) * reached;
  gl_FragColor = vec4(rgb * alpha, 1.0);
}`;

// The blizzard wall: an open cylinder flaring outwards (uv.x round it, uv.y up), additive. Tongues of mist rise from
// its foot, scrolling up and swaying (value noise), white at the foot, blue up high, soft-edged; rise grows it from the
// ground, alpha fades it.
Effect.ShadersStore.frostNovaBlizzardVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vUV;
void main() {
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

Effect.ShadersStore.frostNovaBlizzardFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform vec3 edge;
uniform float time;
uniform float rise;
uniform float alpha;
float hash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
// Value noise wrapping round x every period cells (the ring closes without a seam).
float noise(vec2 q, float period) {
  vec2 i = floor(q);
  vec2 f = fract(q);
  f = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, period);
  float x1 = mod(i.x + 1.0, period);
  return mix(mix(hash(vec2(x0, i.y)), hash(vec2(x1, i.y)), f.x), mix(hash(vec2(x0, i.y + 1.0)), hash(vec2(x1, i.y + 1.0)), f.x), f.y);
}
void main() {
  // Round the ring (64 cells, each layer a whole number of them, wrapped), up the wall.
  float u = vUV.x * 64.0;
  float v = vUV.y;
  float sway = noise(vec2(u * 0.375, v * 1.5 - time * 0.8), 24.0) - 0.5;
  float fine = noise(vec2(u * 2.0, v * 6.0 - time * 4.0), 128.0);
  float n = noise(vec2(u + sway * 2.0, v * 3.0 - time * 2.6), 64.0) * 0.65 + fine * 0.35;
  // How high the tongues reach here (grown by rise), soft at their tips.
  float reach = rise * (0.45 + 0.8 * n);
  float body = 1.0 - smoothstep(reach - 0.22, reach, v);
  // Soft folds of mist inside the tongues.
  float folds = 0.6 + 0.4 * fine;
  // White at the foot, cyan, then deep blue towards the tips.
  vec3 rgb = mix(mix(color, vec3(1.0), 0.6), color, smoothstep(0.0, 0.3, v));
  rgb = mix(rgb, edge, smoothstep(0.3, 0.85, v));
  float a = body * folds * (1.0 - smoothstep(0.85, 1.0, v)) * smoothstep(0.0, 0.08, v);
  gl_FragColor = vec4(rgb * a * alpha * 0.8, 1.0);
}`;

const ICE = new Color3(0.45, 0.82, 1);
const ICE_EDGE = new Color3(0.15, 0.4, 1);
const LIGHT_COLOR = new Color3(0.45, 0.78, 1);
// Timing (s): the front runs out to the edge over RUN; the frost holds HOLD, then melts over MELT.
const RUN = 0.25;
const HOLD = 1.2;
const MELT = 0.8;
// The white flash of the burst dies down to ice over FLASH.
const FLASH = 0.35;
// The ice breaks at once: its cracks run out with the front (from CRACK_AT, over CRACK_RUN).
const CRACK_AT = 0;
const CRACK_RUN = RUN;
// Shards of ice thrown up as it breaks: SHARD_COUNT per nova, each lasting SHARD_LIFE, bouncing on the ground.
const SHARD_COUNT = 40;
const SHARD_LIFE = 1.3;
const SHARD_GRAVITY = 15;
const SHARD_BOUNCE = 0.38;
const SHARDS_MAX = 160;

interface Nova {
  center: Vector3;
  radius: number;
  age: number;
  burst: FxMark;
  blizzard: Mesh;
  blades: Mesh;
  // Shards still to throw, the last one first (x, z from the centre).
  shardsLeft: { at: number; x: number; z: number }[];
}

interface Shard {
  position: Vector3;
  velocity: Vector3;
  axis: Vector3;
  angle: number;
  spin: number;
  size: number;
  // How it is squashed (a pebble's own proportions).
  shape: Vector3;
  age: number;
}

// The shards of the breaking ice: one small crystal drawn as thin instances, with the crystals' flat bands
// (the Ice Wall's fragment shader).
Effect.ShadersStore.frostNovaShardVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
#ifdef INSTANCES
attribute vec4 world0;
attribute vec4 world1;
attribute vec4 world2;
attribute vec4 world3;
#endif
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
varying float vFacing;
varying float vHeight;
varying float vAlong;
varying float vPop;
void main() {
#ifdef INSTANCES
  mat4 finalWorld = world * mat4(world0, world1, world2, world3);
#else
  mat4 finalWorld = world;
#endif
  vec4 at = finalWorld * vec4(position, 1.0);
  vFacing = abs(dot(normalize(mat3(finalWorld) * normal), normalize(cameraPosition - at.xyz)));
  vHeight = uv.y;
  vAlong = 0.5;
  vPop = 0.0;
  gl_Position = viewProjection * at;
}`;

// The blades: BLADE_COUNT round the edge, between BLADE_INNER and the edge (share of the radius).
const BLADE_COUNT = 90;
const BLADE_INNER = 0.86;
// They stand BLADE_HOLD after the front reaches the edge, then sink over BLADE_SINK.
const BLADE_HOLD = 0.45;
const BLADE_SINK = 0.35;
// The blizzard wall: BLIZZARD_HEIGHT tall, flaring out by BLIZZARD_FLARE at its top; it grows over BLIZZARD_RISE.
const BLIZZARD_HEIGHT = 4.5;
const BLIZZARD_FLARE = 1.18;
const BLIZZARD_RISE = 0.25;
// ...and dies down over BLIZZARD_FADE once up.
const BLIZZARD_FADE = 0.45;

// The crown of blades round the edge, each one standing on the ground where it is (heightAt), leaning outwards.
function bladesOf(scene: Scene, radius: number, id: string, ground: (x: number, z: number) => number): Mesh {
  const random = seeded(id);
  const bases: number[] = [];
  const mesh = buildCrystals(scene, "frost-nova-blades", random, (crystal) => {
    const blade = (angle: number, r: number, height: number, width: number, lean: number) => {
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      crystal(z, x, width, height, Math.cos(angle) * lean, Math.sin(angle) * lean, r / radius);
      bases.push(x, z);
    };
    for (let i = 0; i < BLADE_COUNT; i++) {
      const angle = (i / BLADE_COUNT) * Math.PI * 2 + random() * 0.08;
      const r = radius * (BLADE_INNER + (1 - BLADE_INNER) * random());
      blade(angle, r, 0.45 + random() * 0.75, 0.09 + random() * 0.09, 0.55 + random() * 0.6);
    }
  });
  // Each crystal onto the ground under it (buildCrystals writes 15 faces of 3 vertices per crystal, in order).
  // The ground under it goes in uv2.x, for the shader to grow and sink it from there (iceCrystalMaterial, lifted).
  const positions = mesh.getVerticesData("position");
  if (positions) {
    const perCrystal = positions.length / 3 / (bases.length / 2);
    const grounds = new Float32Array((positions.length / 3) * 2);
    for (let c = 0; c < bases.length / 2; c++) {
      const lift = ground(bases[c * 2], bases[c * 2 + 1]);
      for (let v = 0; v < perCrystal; v++) {
        positions[(c * perCrystal + v) * 3 + 1] += lift;
        grounds[(c * perCrystal + v) * 2] = lift;
      }
    }
    mesh.setVerticesData("uv2", grounds);
    // (The buffer was made static by buildCrystals: set again, not updated.)
    mesh.setVerticesData("position", positions);
  }
  return mesh;
}

export const FROST_NOVA_SPELLS = new Set(["frostNova"]);

export class FrostNovaFx {
  private novas: Nova[] = [];
  private pending: { at: number; caster: TransformNode; radius: number; standing?: () => boolean }[] = [];
  private time = 0;
  private seq = 0;
  private shards: Shard[] = [];
  private shardMesh: Mesh | null = null;
  private shardMatrices = new Float32Array(SHARDS_MAX * 16);
  private shardMatrix = new Matrix();
  private shardTurn = new Quaternion();
  private shardScale = new Vector3();

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
    private heightAt: (x: number, z: number) => number,
  ) {}

  // The ability was used: the nova goes off at its release (the hands coming down), around the caster.
  // standing: false when the caster has been killed or stunned before the release (the server drops the nova then).
  onAbility(abilityId: string, caster: TransformNode | undefined, standing?: () => boolean) {
    if (!FROST_NOVA_SPELLS.has(abilityId) || !caster) return;
    const ability = getAbility(abilityId);
    this.pending.push({ at: this.time + (ability?.release ?? 0), caster, radius: ability?.radius ?? 7, standing });
  }

  // One per nova (its own uniforms); the shader is compiled once.
  private blizzardMaterial(): ShaderMaterial {
    const material = new ShaderMaterial("frost-nova-blizzard", this.scene, { vertex: "frostNovaBlizzard", fragment: "frostNovaBlizzard" }, {
      attributes: ["position", "uv"],
      uniforms: ["worldViewProjection", "color", "edge", "time", "rise", "alpha"],
      needAlphaBlending: true,
    });
    material.alphaMode = Constants.ALPHA_ADD;
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.setColor3("color", ICE);
    material.setColor3("edge", ICE_EDGE);
    material.setFloat("rise", 0);
    material.setFloat("alpha", 0);
    return material;
  }

  rehearsals(): (() => Rehearsal)[] {
    return [
      () => {
        this.shardMeshReady();
        const mesh = this.shardMesh!;
        this.rehearsing = true;
        return {
          meshes: [mesh],
          done: () => {
            this.rehearsing = false;
            mesh.isVisible = this.shards.length > 0;
          },
        };
      },
      () => rehearseMaterial(this.scene, this.blizzardMaterial()),
      () => rehearseMaterial(this.scene, iceCrystalMaterial(this.scene, "frost-nova-blades", true)),
    ];
  }

  private burst(caster: TransformNode, radius: number) {
    if (caster.isDisposed()) return;
    const at = caster.getAbsolutePosition();
    const center = new Vector3(at.x, this.heightAt(at.x, at.z) + 0.05, at.z);
    const burst = this.marks.take("frostNovaBurst", ICE, ICE_EDGE);
    burst.mesh.position.copyFrom(center);
    burst.mesh.scaling.set(radius * 2, 1, radius * 2);
    const blizzard = CreateCylinder("frost-nova-blizzard", { height: 1, diameterBottom: 1, diameterTop: BLIZZARD_FLARE, tessellation: 96, cap: Mesh.NO_CAP }, this.scene);
    blizzard.material = this.blizzardMaterial();
    blizzard.position.set(center.x, center.y - 0.1 + BLIZZARD_HEIGHT / 2, center.z);
    blizzard.scaling.set(radius * 2, BLIZZARD_HEIGHT, radius * 2);
    blizzard.isPickable = false;
    const base = center.y - 0.05;
    const blades = bladesOf(this.scene, radius, `nova-${++this.seq}`, (x, z) => this.heightAt(center.x + x, center.z + z) - base);
    blades.material = iceCrystalMaterial(this.scene, "frost-nova-blades", true);
    blades.position.copyFrom(center);
    blades.position.y -= 0.05;
    blades.isPickable = false;
    // Where the shards fly from, in the order the cracks reach them.
    const random = seeded(`nova-shards-${this.seq}`);
    const shardsLeft: Nova["shardsLeft"] = [];
    for (let i = 0; i < SHARD_COUNT; i++) {
      const share = 0.08 + 0.85 * Math.sqrt(random());
      const angle = random() * Math.PI * 2;
      const crack = 1 - Math.sqrt(Math.max(0, 1 - share / 1.05));
      shardsLeft.push({ at: CRACK_AT + crack * CRACK_RUN, x: Math.cos(angle) * share * radius, z: Math.sin(angle) * share * radius });
    }
    shardsLeft.sort((a, b) => b.at - a.at);
    this.shardMeshReady();
    this.novas.push({ center, radius, age: 0, burst, blizzard, blades, shardsLeft });
    this.bolts.burst("glace", center.add(new Vector3(0, 0.6, 0)), Vector3.Up(), 1.3);
  }

  update(dt: number) {
    this.time += dt;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const due = this.pending[i];
      if (due.at > this.time) continue;
      this.pending.splice(i, 1);
      if (due.standing?.() !== false) this.burst(due.caster, due.radius);
    }
    for (let i = this.novas.length - 1; i >= 0; i--) {
      const nova = this.novas[i];
      nova.age += dt;
      const t = nova.age;
      const run = Math.min(1, t / RUN);
      const progress = 1 - (1 - run) * (1 - run);
      const fade = Math.max(0, 1 - Math.max(0, t - RUN - HOLD) / MELT);
      const burst = nova.burst.material;
      burst.setFloat("progress", progress);
      burst.setFloat("alpha", fade);
      burst.setFloat("life", Math.max(0, 1 - t / FLASH));
      const crack = Math.min(1, Math.max(0, (t - CRACK_AT) / CRACK_RUN));
      burst.setFloat("wave", crack <= 0 ? -1 : 1.05 * (1 - (1 - crack) * (1 - crack)));
      // Shards fly up where the cracks are opening.
      while (nova.shardsLeft.length && nova.shardsLeft[nova.shardsLeft.length - 1].at <= t) this.throwShard(nova, nova.shardsLeft.pop()!);
      // The blizzard bursts up from the edge as the front reaches it, billows, then thins out as the frost melts.
      const blizzard = nova.blizzard.material as ShaderMaterial;
      const up = Math.min(1, Math.max(0, (t - RUN * 0.8) / BLIZZARD_RISE));
      blizzard.setFloat("rise", 1 - (1 - up) * (1 - up) * (1 - up));
      const gone = Math.min(1, Math.max(0, (t - RUN * 0.8 - BLIZZARD_RISE) / BLIZZARD_FADE));
      blizzard.setFloat("alpha", (1 - gone) * (1 + 0.5 * (1 - gone)));
      blizzard.setFloat("time", this.time);
      // Each blade comes out as the front reaches it (the shader starts it at 0.6 x its distance), then they all sink
      // back as the frost melts.
      const blades = nova.blades.material as ShaderMaterial;
      blades.setFloat("rise", Math.min(2, 0.6 * progress + Math.max(0, t - RUN) * 3));
      // Shorter-lived than the frost: they sink back soon after coming out.
      blades.setFloat("sink", Math.min(1, Math.max(0, (t - RUN - BLADE_HOLD) / BLADE_SINK)));
      blades.setFloat("time", this.time);
      blades.setFloat("glow", 1 + 0.4 * Math.max(0, 1 - t / 0.5));
      if (t > RUN + HOLD + MELT) this.remove(i);
    }
    this.updateShards(dt);
  }

  private rehearsing = false;

  // The shard mesh, made (and its shader compiled) at the first nova.
  private shardMeshReady() {
    if (this.shardMesh) return;
    // A lump of ice (a rough ball with flat facets), each one squashed its own way: pebbles, not crystals.
    const mesh = CreateIcoSphere("frost-nova-shard", { radius: 0.12, subdivisions: 1, flat: true }, this.scene);
    const material = new ShaderMaterial("frost-nova-shard", this.scene, { vertex: "frostNovaShard", fragment: "iceWall" }, {
      attributes: ["position", "normal", "uv"],
      uniforms: ["world", "viewProjection", "cameraPosition", "time", "glow"],
    });
    material.setFloat("glow", 1.15);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.thinInstanceSetBuffer("matrix", this.shardMatrices, 16, false);
    // Hidden while there is no shard: with no thin instance the mesh would draw its base crystal at the origin.
    mesh.thinInstanceCount = 1;
    mesh.isVisible = false;
    material.forceCompilation(mesh, undefined, { useInstances: true });
    this.shardMesh = mesh;
  }

  private throwShard(nova: Nova, from: { x: number; z: number }) {
    if (this.shards.length >= SHARDS_MAX) return;
    const x = nova.center.x + from.x;
    const z = nova.center.z + from.z;
    const out = Math.random() * Math.PI * 2;
    const speed = 1 + Math.random() * 2.5;
    this.shards.push({
      position: new Vector3(x, this.heightAt(x, z) + 0.05, z),
      velocity: new Vector3(Math.cos(out) * speed, 3 + Math.random() * 3, Math.sin(out) * speed),
      axis: new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 10),
      size: 0.6 + Math.random() * 0.9,
      shape: new Vector3(0.8 + Math.random() * 0.45, 0.55 + Math.random() * 0.35, 0.75 + Math.random() * 0.4),
      age: 0,
    });
  }

  // The shards fly, fall, bounce on the ground (slower each time), and shrink away at the end of their life.
  private updateShards(dt: number) {
    const mesh = this.shardMesh;
    if (!mesh) return;
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const shard = this.shards[i];
      shard.age += dt;
      if (shard.age >= SHARD_LIFE) {
        this.shards[i] = this.shards[this.shards.length - 1];
        this.shards.pop();
        continue;
      }
      shard.velocity.y -= SHARD_GRAVITY * dt;
      shard.position.addInPlaceFromFloats(shard.velocity.x * dt, shard.velocity.y * dt, shard.velocity.z * dt);
      shard.angle += shard.spin * dt;
      const ground = this.heightAt(shard.position.x, shard.position.z) + 0.04;
      if (shard.position.y < ground) {
        shard.position.y = ground;
        if (shard.velocity.y < 0) shard.velocity.y = -shard.velocity.y * SHARD_BOUNCE;
        shard.velocity.x *= 0.6;
        shard.velocity.z *= 0.6;
        shard.spin *= 0.6;
      }
    }
    for (let i = 0; i < this.shards.length; i++) {
      const shard = this.shards[i];
      const size = shard.size * Math.min(1, (SHARD_LIFE - shard.age) / 0.3);
      shard.shape.scaleToRef(size, this.shardScale);
      Quaternion.RotationAxisToRef(shard.axis, shard.angle, this.shardTurn);
      Matrix.ComposeToRef(this.shardScale, this.shardTurn, shard.position, this.shardMatrix);
      this.shardMatrix.copyToArray(this.shardMatrices, i * 16);
    }
    mesh.isVisible = this.shards.length > 0 || this.rehearsing;
    if (this.shards.length) mesh.thinInstanceCount = this.shards.length;
    if (this.shards.length) mesh.thinInstanceBufferUpdated("matrix");
    (mesh.material as ShaderMaterial).setFloat("time", this.time);
  }

  lights(out: SpellLight[]) {
    for (const nova of this.novas) {
      const flash = Math.max(0, 1 - nova.age / 0.5);
      const glow = Math.max(0, 1 - nova.age / (RUN + HOLD + MELT));
      out.push({ x: nova.center.x, y: nova.center.y + 1.5, z: nova.center.z, radius: nova.radius * (0.5 + 0.5 * Math.min(1, nova.age / RUN)), intensity: 1.6 * flash + 0.4 * glow, color: LIGHT_COLOR });
    }
  }

  private remove(index: number) {
    const [nova] = this.novas.splice(index, 1);
    this.marks.give(nova.burst);
    nova.blizzard.material?.dispose();
    nova.blizzard.dispose();
    nova.blades.material?.dispose();
    nova.blades.dispose();
  }

  clear() {
    this.pending = [];
    while (this.novas.length) this.remove(this.novas.length - 1);
    this.shards.length = 0;
    if (this.shardMesh) this.shardMesh.isVisible = false;
  }

  dispose() {
    this.clear();
    this.shardMesh?.material?.dispose();
    this.shardMesh?.dispose();
    this.shardMesh = null;
  }
}
