import type { Cue } from "./codeSounds";
import { Constants } from "@babylonjs/core/Engines/constants";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateRibbon } from "@babylonjs/core/Meshes/Builders/ribbonBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { BoltFx } from "./boltFx";
import { classClips, type CharacterAssets, type CharacterInstance } from "./characterAssets";
import { gameCharacter } from "./gameAppearances";
import { BLOT, SHARD } from "./graveFx";
import { GroundCracks } from "./groundCracks";
import type { IceWallShown } from "./iceWallFx";
import { BONE } from "./spellFx";
import type { SpellLight } from "./spellLights";
import type { Puffs } from "./worksFx";
import { SpriteLayer } from "./spriteLayer";

// The Necromancer's net (made magic on 2026-12-30: it was a rope, lit like the ground): two possessed skeletons, a retiarius and
// a murmillo, and between them a net of souls.
//
// - the ground splits, violet, a shaft of light, and they climb out; the net weaves itself from both of them to its middle;
// - its meshes shine, light runs from one to the other, its knots burn brighter, its foot frays into smoke;
// - fire in their skulls and between their ribs, chains of light from their hands to the net, a trail behind them;
// - its light goes along the ground with it, and what it has swept withers for a moment;
// - where it catches someone, it is pressed in and flares up;
// - at its end it comes undone in sparks, and they fall to bones and dust.
//
// Two draw calls for all the nets (thin instances), one for each net, plus the cracks of its first second.

// One net on the ground, its colour all along: across (0 to 1), up (0 to 1); strain: how hard it is pressed there.
Effect.ShadersStore.soulNetVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec2 uv2;
uniform mat4 viewProjection;
varying vec2 vUV;
varying float vStrain;
void main() {
  vUV = uv;
  vStrain = uv2.x;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;
Effect.ShadersStore.soulNetFragmentShader = `
precision highp float;
varying vec2 vUV;
varying float vStrain;
uniform float time;
// How many meshes across.
uniform float cells;
// 0 to 1: woven, from its ends to its middle; then come undone.
uniform float woven;
uniform float undone;
const vec3 PLUM = vec3(0.13, 0.03, 0.24);
const vec3 VIOLET = vec3(0.58, 0.25, 1.0);
const vec3 PALE = vec3(0.86, 0.72, 1.0);
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
void main() {
  // 0 at the skeletons, 1 in the middle.
  float inwards = 1.0 - abs(vUV.x - 0.5) * 2.0;
  float front = woven * 1.12 - inwards;
  if (front < 0.0) discard;
  vec2 p = vec2(vUV.x * cells, vUV.y * 2.0);
  p += 0.05 * vec2(sin(time * 2.3 + p.y * 4.0 + p.x), sin(time * 2.9 + p.x * 3.0));
  // The meshes: two sheaves of slanted strands, as distances in meshes.
  vec2 q = abs(fract(vec2(p.x + p.y, p.x - p.y)) - 0.5);
  float strand = min(q.x, q.y);
  float knot = length(q);
  // The ropes at its top and at both ends.
  float hem = min((1.0 - vUV.y) * 2.0, min(vUV.x, 1.0 - vUV.x) * cells) * 0.8;
  strand = min(strand, hem);
  // Its foot frays: the strands thin out, unevenly, and wave away.
  float fray = smoothstep(0.02, 0.42, vUV.y + 0.22 * (noise(vec2(p.x * 2.5, time * 1.6)) - 0.5));
  float strain = clamp(vStrain, 0.0, 1.0);
  float thick = (0.062 + 0.035 * strain) * mix(0.6, 1.0, fray);
  // Light running from one skeleton to the other, along the strands.
  float run = pow(0.5 + 0.5 * sin(vUV.x * 16.0 - time * 7.5 + 1.6 * sin(vUV.y * 5.0)), 6.0);
  float power = 0.62 + 0.6 * run + 1.1 * strain + 0.9 * (1.0 - smoothstep(0.0, 0.16, front)) * step(woven, 0.999);
  float core = 1.0 - smoothstep(thick * 0.45, thick, strand);
  float rim = 1.0 - smoothstep(thick * 1.5, thick * 2.5, strand);
  float halo = exp(-strand * 9.0);
  float burn = 1.0 - smoothstep(0.07, 0.17 + 0.07 * strain, knot);
  vec3 tone = mix(VIOLET, PALE, clamp(power, 0.0, 1.0));
  tone = mix(tone, vec3(1.0), clamp(power - 0.75, 0.0, 1.0));
  // The souls caught in it: a thin veil that flows.
  float veil = smoothstep(0.42, 0.85, noise(vec2(p.x * 1.3 - time * 1.1, p.y * 1.5 + time * 0.7)) * 0.7 + 0.3 * noise(p * 3.1 + time));
  float smoke = (1.0 - vUV.y) * 0.4 * smoothstep(0.3, 0.8, noise(vec2(p.x * 1.8, vUV.y * 3.0 + time * 1.3)));
  vec3 color = mix(VIOLET * 0.8, tone, halo);
  float alpha = max(0.16 * veil + smoke, halo * (0.34 + 0.4 * strain));
  color = mix(color, PLUM, rim * (1.0 - core) * 0.75);
  alpha = max(alpha, rim * 0.72 * mix(0.4, 1.0, fray));
  color = mix(color, tone, core);
  alpha = max(alpha, core * mix(0.6, 1.0, fray));
  color = mix(color, mix(PALE, vec3(1.0), 0.6), burn * fray);
  alpha = max(alpha, burn * fray);
  if (undone > 0.0) {
    float left = noise(p * 2.6) * 0.75 + 0.25 * noise(p * 7.0) - undone * 1.05;
    if (left < 0.0) discard;
    color = mix(vec3(1.0, 0.95, 1.0), color, smoothstep(0.0, 0.12, left));
  }
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(color, alpha);
}`;

const FLAME = 0;
const WISP = 1;
const SPARK = 2;
const GLOW = 3;
const CHAIN = 4;
const SHAFT = 5;
// look: shape, alpha, heat (0 violet, 1 white), seed.
Effect.ShadersStore.soulSpriteFragmentShader = `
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
  vec3 pale = mix(color, vec3(1.0), 0.72);
  vec3 tone = color;
  float alpha = 0.0;
  if (shape < 0.5) {
    // A flame: a round foot, a tip that licks from side to side.
    float up = p.y * 0.5 + 0.5;
    p.x += up * up * 0.45 * sin(time * 11.0 + seed + p.y * 3.0);
    float wide = 0.62 * sqrt(max(0.0, 1.0 - up)) * smoothstep(0.0, 0.3, up);
    float d = abs(p.x) - wide;
    alpha = 1.0 - smoothstep(-0.12, 0.06, d);
    tone = mix(color, mix(pale, vec3(1.0), 0.6), 1.0 - smoothstep(-0.34, -0.12, d + 0.25 * up));
  } else if (shape < 1.5) {
    // A wisp of smoke, in two tones.
    float r = length(p) + 0.14 * sin(atan(p.y, p.x) * 3.0 + seed + time * 1.5);
    alpha = 0.6 * (1.0 - smoothstep(0.35, 0.92, r));
    tone = mix(color * 0.45, color, 1.0 - smoothstep(0.2, 0.8, length(p - vec2(-0.2, 0.25))));
  } else if (shape < 2.5) {
    float d = abs(p.x) * 1.0 + abs(p.y) + 1.6 * abs(p.x * p.y);
    alpha = 1.0 - smoothstep(0.5, 0.95, d);
    tone = mix(color, vec3(1.0), 1.0 - smoothstep(0.1, 0.6, d));
  } else if (shape < 3.5) {
    float r = length(p);
    alpha = pow(max(0.0, 1.0 - r), 1.6);
  } else if (shape < 4.5) {
    // A chain, drawn out along x: links that run towards the net.
    float link = fract(p.x * 2.0 - time * 3.0 + seed);
    float ring = abs(length(vec2((link - 0.5) * 2.0, p.y * 1.25)) - 0.62);
    float core = 1.0 - smoothstep(0.14, 0.3, ring);
    float thread = 1.0 - smoothstep(0.05, 0.22, abs(p.y));
    alpha = max(core, max(thread * 0.8, 0.35 * (1.0 - smoothstep(0.0, 1.0, abs(p.y)))));
    tone = mix(color, pale, max(core, thread));
  } else {
    // A shaft of light out of the ground.
    float up = p.y * 0.5 + 0.5;
    alpha = (1.0 - smoothstep(0.1, 0.95, abs(p.x) * (0.8 + 0.5 * up))) * pow(1.0 - up, 1.3) * 0.85;
    tone = mix(color, pale, 1.0 - smoothstep(0.0, 0.4, abs(p.x)));
  }
  tone = mix(tone, vec3(1.0), heat * 0.6);
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(tone, alpha * vLook.y);
}`;

const SOUL = new Color3(0.6, 0.27, 1);
const LIP = [0.72, 0.38, 1] as const;
const COLUMNS = 28;
const ROWS = 7;
// Its top above the ground, how wide a mesh is, and how far inside its bearers it is tied (m).
const TOP = 1.7;
const MESH = 0.85;
const TIED = 0.55;
const DRAG = 0.95;
const WALK = "Jog_Fwd_Loop";
const RISE = 0.3;
// When the weaving starts, and how long it takes (s).
const WEAVE = { from: 0.14, over: 0.32 };
// Coming undone.
const UNDO = 0.6;
// Someone this close to its line presses it (m, their body included).
const PRESS = 0.95;
const TRAIL_EVERY = 0.07;
const BLOTS_EVERY = 0.24;
const BLOT_LIFE = 1.6;

type HeightAt = (x: number, z: number) => number;

// What it needs of the characters (PlayerVisual): who presses it.
export interface NetActor {
  root: TransformNode;
  isAlive: boolean;
  state: { team: number; owner?: string; classId: string; effects: Iterable<{ kind: string }> };
}

interface Bearer {
  node: TransformNode;
  body: CharacterInstance | null;
}

interface Net {
  root: TransformNode;
  mesh: Mesh;
  material: ShaderMaterial;
  // The ends as shown: they follow the server's.
  ends: [Vector3, Vector3];
  goal: [Vector3, Vector3];
  bearers: Bearer[];
  cracks: GroundCracks[];
  heightAt: HeightAt;
  team: number;
  facing: number;
  age: number;
  leftFor: number;
  // How hard each column is pressed, and whether someone pressed it a moment ago.
  strain: Float32Array;
  held: boolean;
  trailIn: number;
  blotIn: number;
}

interface Bit {
  shape: number;
  at: Vector3;
  speed: Vector3;
  age: number;
  life: number;
  size: number;
  grown: number;
  fall: number;
  spin: number;
  seed: number;
  alpha: number;
}

export class NetFx {
  private readonly nets = new Map<string, Net>();
  private readonly souls: SpriteLayer;
  // Bones, dust, withered ground: they do not shine.
  private readonly remains: SpriteLayer;
  private bits: Bit[] = [];
  private blots: { x: number; y: number; z: number; age: number; seed: number }[] = [];
  private time = 0;

  sounds: ((cue: Cue, at: Vector3) => unknown) | null = null;

  constructor(private scene: Scene, private bolts: BoltFx, private assets: CharacterAssets, private puffs: Puffs) {
    // ("fx-": they take the glow of the spells, see spellGlow.ts.)
    this.souls = new SpriteLayer(scene, "fx-net-souls", "soulSprite", SOUL, 520);
    this.remains = new SpriteLayer(scene, "net-remains", "graveSprite", BONE, 200);
  }

  sync(walls: Map<string, IceWallShown> | undefined, heightAt: HeightAt) {
    walls?.forEach((wall, id) => {
      if (wall.kind !== "net") return;
      const ends = [new Vector3(wall.x1, heightAt(wall.x1, wall.z1), wall.z1), new Vector3(wall.x2, heightAt(wall.x2, wall.z2), wall.z2)] as [Vector3, Vector3];
      const net = this.nets.get(id);
      if (!net) return this.raise(id, ends, wall.team, heightAt);
      // An end that was caught has let go: it snaps back along the line, in sparks. (Its walk, across the line, does not count:
      // two updates may land in one frame.)
      ends.forEach((end, i) => {
        if (Math.abs((end.x - net.goal[i].x) * Math.cos(net.facing) - (end.z - net.goal[i].z) * Math.sin(net.facing)) > 0.3) this.sparks(net.ends[i].add(new Vector3(0, 0.9, 0)), 7, 2.6);
      });
      net.goal = ends;
    });
    for (const [id, net] of this.nets) if (net.leftFor < 0 && !walls?.has(id)) this.undo(net);
  }

  private raise(id: string, ends: [Vector3, Vector3], team: number, heightAt: HeightAt) {
    const root = new TransformNode("net", this.scene);
    const [dx, dz] = [ends[0].x - ends[1].x, ends[0].z - ends[1].z];
    const length = Math.max(0.1, Math.hypot(dx, dz));
    // (The line runs across the way it walks: see netLine.)
    const facing = Math.atan2(dz, -dx);
    const rows = Array.from({ length: ROWS + 1 }, () => Array.from({ length: COLUMNS + 1 }, () => new Vector3()));
    const mesh = CreateRibbon("fx-net", { pathArray: rows, updatable: true }, this.scene);
    const uvs: number[] = [];
    for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLUMNS; c++) uvs.push(c / COLUMNS, r / ROWS);
    mesh.setVerticesData(VertexBuffer.UVKind, uvs);
    mesh.setVerticesData(VertexBuffer.UV2Kind, new Float32Array(uvs.length), true);
    const material = new ShaderMaterial("fx-net", this.scene, "soulNet", {
      attributes: ["position", "uv", "uv2"],
      uniforms: ["viewProjection", "time", "cells", "woven", "undone"],
      needAlphaBlending: true,
    });
    material.alphaMode = Constants.ALPHA_COMBINE;
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.setFloat("cells", Math.max(2, Math.round(length / MESH)));
    mesh.material = material;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    const net: Net = {
      root, mesh, material, ends: [ends[0].clone(), ends[1].clone()], goal: ends, bearers: [], heightAt, team, facing,
      cracks: ends.map((end) => new GroundCracks(this.scene, end.x, end.z, 1.5, 7, heightAt, LIP)),
      age: 0, leftFor: -1, strain: new Float32Array(COLUMNS + 1), held: false, trailIn: 0, blotIn: 0,
    };
    this.nets.set(id, net);
    for (const [i, name] of ["retiaire", "mirmillon"].entries()) {
      const node = new TransformNode(`net-${name}`, this.scene);
      node.parent = root;
      node.position.copyFrom(ends[i]);
      node.position.y -= 2;
      node.rotation.y = facing;
      const bearer: Bearer = { node, body: null };
      net.bearers.push(bearer);
      for (let n = 0; n < 5; n++) this.bone(ends[i].add(new Vector3(0, 0.2, 0)), 3.2);
      this.sparks(ends[i].add(new Vector3(0, 0.3, 0)), 8, 3.4);
      void this.assets.create(name, node, classClips(name), gameCharacter(name, 1)).then((body) => {
        if (!body) return;
        if (root.isDisposed() || net.leftFor >= 0) return body.dispose();
        bearer.body = body;
        for (const one of body.meshes) one.isPickable = false;
        body.animations.get(WALK)?.start(true, 1);
      }, (error: unknown) => console.error("Net bearer not loaded", error));
    }
    const middle = Vector3.Center(ends[0], ends[1]);
    this.sounds?.({ sound: "filetTisse", volume: 0.9 }, middle);
    this.sounds?.({ sound: "filetTendu", volume: 0.6 }, middle);
  }

  update(dt: number, actors: Iterable<NetActor>) {
    this.time += dt;
    this.souls.begin();
    this.remains.begin();
    if (this.nets.size) {
      const fighters = [...actors].filter((actor) => actor.isAlive);
      for (const [id, net] of this.nets) this.updateNet(id, net, fighters, dt);
    }
    for (const blot of this.blots) {
      blot.age += dt;
      const t = blot.age / BLOT_LIFE;
      this.remains.flat(BLOT, blot.x, blot.y + 0.035, blot.z, 1.5, blot.seed, 0.26 * Math.min(1, blot.age * 6) * Math.min(1, (1 - t) * 1.8), 0, blot.seed);
    }
    this.blots = this.blots.filter((blot) => blot.age < BLOT_LIFE);
    this.updateBits(dt);
    this.souls.flush(this.time);
    this.remains.flush(this.time);
  }

  private updateNet(id: string, net: Net, fighters: NetActor[], dt: number) {
    net.age += dt;
    if (net.leftFor >= 0) net.leftFor += dt;
    if (net.leftFor > UNDO) {
      this.remove(net);
      this.nets.delete(id);
      return;
    }
    const { time } = this;
    const leaving = Math.max(0, net.leftFor) / UNDO;
    const follow = 1 - Math.exp(-14 * dt);
    // Out of the ground, a little too high, then down on their feet.
    const up = Math.min(1, net.age / RISE);
    const buried = (1 - up) ** 2 * (1 + 0.6 * up) - 0.12 * Math.sin(Math.PI * up) * up;
    for (const [i, end] of net.ends.entries()) {
      Vector3.LerpToRef(end, net.goal[i], follow, end);
      net.bearers[i].node.position.set(end.x, end.y - 2 * buried, end.z);
    }
    net.cracks = net.cracks.filter((cracks) => {
      if (net.age > 0.9 || leaving) cracks.leave();
      if (cracks.update(dt)) return true;
      cracks.dispose();
      return false;
    });
    const ahead = new Vector3(Math.sin(net.facing), 0, Math.cos(net.facing));
    this.press(net, fighters, ahead, dt);
    const woven = Math.min(1, Math.max(0, (net.age - WEAVE.from) / WEAVE.over));
    this.shape(net, ahead);
    net.material.setFloat("time", time);
    net.material.setFloat("woven", woven);
    net.material.setFloat("undone", leaving);

    // Its light on the ground, all along.
    const [a, b] = net.ends;
    const at = new Vector3();
    const length = Vector3.Distance(a, b);
    const lamps = Math.max(2, Math.round(length / 1.1));
    for (let i = 0; i <= lamps; i++) {
      const u = i / lamps;
      if (1 - Math.abs(u - 0.5) * 2 > woven * 1.05) continue;
      Vector3.LerpToRef(a, b, u, at);
      const y = net.heightAt(at.x, at.z) + 0.06;
      this.souls.flat(GLOW, at.x, y, at.z, 2.3, 0, (0.17 + 0.04 * Math.sin(time * 6 + i * 1.7) + 0.2 * this.strainAt(net, u)) * (1 - leaving), 0.15, 0);
    }
    if (net.age < 0.55) {
      const t = net.age / 0.55;
      for (const end of net.ends) {
        this.souls.along(SHAFT, end, end.add(new Vector3(0, 3.6 * Math.min(1, t * 4), 0)), 1.5 * (1 - 0.5 * t), 1 - t * t, 0.3 * (1 - t), 0);
        this.souls.flat(GLOW, end.x, end.y + 0.07, end.z, 3.4, 0, 1 - t, 0.5, 0);
      }
    }
    if (leaving) return;
    net.bearers.forEach((bearer, i) => this.possess(net, bearer, i, ahead, woven));

    // What follows them: smoke at their backs and off its foot, the ground withered where it went by.
    net.trailIn -= dt;
    if (net.trailIn <= 0 && net.age > RISE) {
      net.trailIn = TRAIL_EVERY;
      const drift = ahead.scale(-0.7);
      for (const end of net.ends) this.wisp(end.add(new Vector3(-ahead.x * 0.25, 0.4 + 0.9 * Math.random(), -ahead.z * 0.25)), drift, 0.55);
      Vector3.LerpToRef(a, b, 0.08 + 0.84 * Math.random(), at);
      this.wisp(at.add(new Vector3(-ahead.x * 0.3, 0.15, -ahead.z * 0.3)), drift, 0.8);
    }
    net.blotIn -= dt;
    if (net.blotIn <= 0 && net.age > RISE) {
      net.blotIn = BLOTS_EVERY;
      for (let d = 0.6 * Math.random(); d < length; d += 1.25) {
        Vector3.LerpToRef(a, b, d / length, at);
        this.blots.push({ x: at.x, y: net.heightAt(at.x, at.z), z: at.z, age: 0, seed: Math.random() * 6.28 });
      }
    }
  }

  // Whoever stands against it: it gives way round them and flares up.
  private press(net: Net, fighters: NetActor[], ahead: Vector3, dt: number) {
    const [a, b] = net.ends;
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const length = Math.hypot(dx, dz) || 1;
    const goal = new Float32Array(COLUMNS + 1);
    let held: Vector3 | null = null;
    if (net.leftFor < 0) for (const { root, state } of fighters) {
      // (Whom the server lets through: see netTakes.)
      if (state.team === net.team || (state.owner && state.classId !== "golem") || [...state.effects].some(({ kind }) => kind === "batSwarm")) continue;
      const [x, z] = [root.position.x - a.x, root.position.z - a.z];
      const off = x * ahead.x + z * ahead.z;
      const u = (x * dx + z * dz) / (length * length);
      if (off < -0.3 || off > PRESS || u < 0 || u > 1) continue;
      held = root.position;
      for (let c = 0; c <= COLUMNS; c++) goal[c] = Math.max(goal[c], Math.exp(-((((c / COLUMNS - u) * length) / 0.7) ** 2)));
    }
    const eased = 1 - Math.exp(-dt * 16);
    for (let c = 0; c <= COLUMNS; c++) net.strain[c] += (goal[c] - net.strain[c]) * (goal[c] > net.strain[c] ? eased : eased * 0.45);
    if (held && !net.held) {
      const at = held.add(new Vector3(0, 1, 0));
      this.sparks(at, 14, 3.6);
      this.bolts.burst("necromancien", at, ahead, 0.8, false);
      this.sounds?.({ sound: "filetTendu", volume: 0.7, rate: 1.25 }, at);
    } else if (held && Math.random() < dt * 14) this.sparks(held.add(new Vector3(0, 0.5 + Math.random(), 0)), 1, 2.4);
    net.held = !!held;
  }

  private strainAt = (net: Net, u: number) => net.strain[Math.round(u * COLUMNS)];

  private shape(net: Net, ahead: Vector3) {
    const { time } = this;
    const { mesh, strain, ends: [a, b] } = net;
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
    const pressed = mesh.getVerticesData(VertexBuffer.UV2Kind)!;
    const length = Math.max(0.1, Vector3.Distance(a, b));
    const tied = Math.min(TIED, length / 4) / length;
    // Coming towards the camera, a net that drags would be seen edge on: it hangs straight, its foot a little ahead.
    const away = Vector3.Dot(this.souls.back, ahead);
    const drag = away > 0 ? 1 - 1.9 * away : 1;
    // (The ground under each column, once: its foot is not far from there.)
    const ground = Array.from({ length: COLUMNS + 1 }, (_, c) => net.heightAt(a.x + ((b.x - a.x) * c) / COLUMNS, a.z + ((b.z - a.z) * c) / COLUMNS));
    let v = 0;
    for (let r = 0; r <= ROWS; r++) {
      const up = r / ROWS;
      for (let c = 0; c <= COLUMNS; c++) {
        const u = c / COLUMNS;
        const middle = Math.sin(Math.PI * u);
        // Its foot drags far behind, like a trawl: seen from above, whichever way it goes, its meshes show. Waves run along it, its
        // top sags. Pressed, it is pushed in.
        const back = (1 - up) ** 1.4 * (0.45 + DRAG * middle) * drag - 0.25 * up * middle + middle * (1 - 0.4 * up) * 0.17 * Math.sin(time * 6 - u * 10 + up * 2) + 0.42 * strain[c] * Math.sin(Math.PI * (0.15 + 0.7 * up));
        const along = tied + (1 - 2 * tied) * u;
        const x = a.x + (b.x - a.x) * along - ahead.x * back;
        const z = a.z + (b.z - a.z) * along - ahead.z * back;
        positions[v * 3] = x;
        positions[v * 3 + 1] = ground[c] + 0.06 + up * (TOP - 0.36 * middle) + middle * 0.05 * Math.sin(time * 4.4 + u * 13);
        positions[v * 3 + 2] = z;
        pressed[v * 2] = strain[c];
        v++;
      }
    }
    mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
    mesh.updateVerticesData(VertexBuffer.UV2Kind, pressed);
  }

  // The fire in a skeleton, and what ties it to the net.
  private possess(net: Net, { node, body }: Bearer, i: number, ahead: Vector3, woven: number) {
    if (!body) return;
    const { time, souls } = this;
    const head = body.bones.get("head") ?? body.bones.get("Head");
    const chest = body.bones.get("spine_03");
    const side = new Vector3(ahead.z, 0, -ahead.x);
    if (head) {
      const skull = head.getAbsolutePosition();
      for (const eye of [-1, 1]) {
        const flick = 1 + 0.18 * Math.sin(time * 17 + eye * 2 + i);
        souls.facing(FLAME, skull.x + ahead.x * 0.2 + side.x * eye * 0.085, skull.y + 0.2, skull.z + ahead.z * 0.2 + side.z * eye * 0.085, 0.2, 0.34 * flick, 0, 1, 0.5, eye * 3 + i);
      }
      // Seen from behind and above too: it licks out of the top of the skull.
      souls.facing(FLAME, skull.x - ahead.x * 0.12, skull.y + 0.42, skull.z - ahead.z * 0.12, 0.44, 0.75 + 0.1 * Math.sin(time * 13 + i), 0, 0.85, 0.1, i * 2.3);
    }
    if (chest) {
      const ribs = chest.getAbsolutePosition();
      const pulse = 0.75 + 0.25 * Math.sin(time * 7 + i * 2);
      souls.facing(GLOW, ribs.x + ahead.x * 0.16, ribs.y, ribs.z + ahead.z * 0.16, 1.15, 1.25, 0, pulse, 0.45, 0);
      souls.facing(FLAME, ribs.x + ahead.x * 0.2, ribs.y + 0.03, ribs.z + ahead.z * 0.2, 0.36, 0.55, 0, 0.9 * pulse, 0.3, 5 + i);
    }
    // From its nearest hand to the net's corner, and to its side lower down.
    if (woven < 0.15) return;
    const other = net.bearers[1 - i].node.position;
    const hands = ["hand_l", "hand_r"].flatMap((name) => body.bones.get(name)?.getAbsolutePosition() ?? []);
    const hand = hands.sort((p, q) => Vector3.DistanceSquared(p, other) - Vector3.DistanceSquared(q, other))[0];
    if (!hand || node.position.y < net.ends[i].y - 1) return;
    const positions = net.mesh.getVerticesData(VertexBuffer.PositionKind)!;
    for (const [n, row] of [ROWS, 3].entries()) {
      const at = (row * (COLUMNS + 1) + (i ? COLUMNS : 0)) * 3;
      souls.along(CHAIN, hand, new Vector3(positions[at], positions[at + 1], positions[at + 2]), 0.24, Math.min(1, woven * 2), 0.2, n * 0.4 + i);
    }
  }

  // Its end: it comes undone in sparks, they fall to pieces where they stand.
  private undo(net: Net) {
    net.leftFor = 0;
    const [a, b] = net.ends;
    for (let i = 0; i < 26; i++) this.sparks(Vector3.Lerp(a, b, Math.random()).add(new Vector3(0, 0.3 + 1.2 * Math.random(), 0)), 1, 1.7);
    for (const [i, { body }] of net.bearers.entries()) {
      body?.setShown(false);
      const at = net.ends[i];
      for (let n = 0; n < 14; n++) this.bone(at.add(new Vector3((Math.random() - 0.5) * 0.5, 0.3 + 1.3 * Math.random(), (Math.random() - 0.5) * 0.5)), 1.5);
      for (const up of [0.4, 1.1]) this.puffs(at.add(new Vector3(0, up, 0)), Vector3.Up(), 4, 0.9);
      this.wisp(at.add(new Vector3(0, 1.2, 0)), new Vector3(0, 1.4, 0), 1.3);
    }
    this.sounds?.({ sound: "filetTisse", volume: 0.45, rate: 0.7 }, Vector3.Center(a, b));
  }

  // --- Pieces ---

  private sparks(at: Vector3, count: number, force: number) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const out = force * (0.2 + 0.5 * Math.random());
      this.add(SPARK, at, new Vector3(Math.sin(angle) * out, force * (0.25 + 0.6 * Math.random()), Math.cos(angle) * out), 0.4 + 0.35 * Math.random(), 0.2 + 0.14 * Math.random(), -0.14, 5, 1);
    }
  }

  private wisp(at: Vector3, drift: Vector3, size: number) {
    this.add(WISP, at, drift.add(new Vector3((Math.random() - 0.5) * 0.5, 0.45 + 0.4 * Math.random(), (Math.random() - 0.5) * 0.5)), 0.75 + 0.3 * Math.random(), size * 0.7, size * 0.8, 0, 0.6);
  }

  private bone(at: Vector3, force: number) {
    const angle = Math.random() * Math.PI * 2;
    const out = force * (0.25 + 0.4 * Math.random());
    this.add(SHARD, at, new Vector3(Math.sin(angle) * out, force * (0.7 + 0.6 * Math.random()), Math.cos(angle) * out), 0.7 + 0.35 * Math.random(), 0.5 + 0.3 * Math.random(), 0, 14, 1);
  }

  private add(shape: number, at: Vector3, speed: Vector3, life: number, size: number, grown: number, fall: number, alpha: number) {
    this.bits.push({ shape, at: at.clone(), speed, age: 0, life, size, grown, fall, alpha, spin: (Math.random() - 0.5) * 14, seed: Math.random() * 6.28 });
  }

  private updateBits(dt: number) {
    for (const bit of this.bits) {
      bit.age += dt;
      bit.speed.y -= bit.fall * dt;
      bit.at.addInPlaceFromFloats(bit.speed.x * dt, bit.speed.y * dt, bit.speed.z * dt);
      const t = Math.min(1, bit.age / bit.life);
      const size = bit.size + bit.grown * t;
      const shines = bit.shape === SPARK || bit.shape === WISP;
      const fade = bit.alpha * Math.min(1, bit.age * 12) * Math.min(1, (1 - t) * (bit.shape === SHARD ? 4 : 1.5));
      (shines ? this.souls : this.remains).facing(bit.shape, bit.at.x, bit.at.y, bit.at.z, size, bit.shape === SHARD ? size * 0.55 : size, bit.seed + (bit.shape === WISP ? 0 : bit.spin * bit.age), fade, bit.shape === SPARK ? 0.4 * (1 - t) : 0, bit.seed);
    }
    this.bits = this.bits.filter((bit) => bit.age < bit.life);
  }

  lights(out: SpellLight[]) {
    for (const { ends: [a, b], age, leftFor, strain } of this.nets.values()) {
      const shine = Math.min(1, age / 0.3) * (1 - Math.max(0, leftFor) / UNDO);
      for (const u of [0, 0.5, 1]) {
        const pressed = Math.max(...strain.subarray(Math.max(0, u * COLUMNS - 5), u * COLUMNS + 6));
        out.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u + 1, z: a.z + (b.z - a.z) * u, radius: 3.6, intensity: (0.42 + 0.4 * pressed + 0.8 * Math.max(0, 1 - age / 0.4)) * shine, color: SOUL });
      }
    }
  }

  private remove(net: Net) {
    for (const { body } of net.bearers) body?.dispose();
    for (const cracks of net.cracks) cracks.dispose();
    net.mesh.dispose();
    net.material.dispose();
    net.root.dispose();
  }

  clear() {
    for (const net of this.nets.values()) this.remove(net);
    this.nets.clear();
    this.bits = [];
    this.blots = [];
    this.souls.clear();
    this.remains.clear();
  }

  dispose() {
    this.clear();
    this.souls.dispose();
    this.remains.dispose();
  }
}
