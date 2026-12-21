import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import type { BoltFx } from "./boltFx";
import type { FxMark, FxMarks } from "./fxMarks";
import type { SpellLight } from "./spellLights";

// The Arcanist's Ice Wall (decided on 2026-12-20), drawn in the spells' style (direction-artistique-sorts.md): flat
// tones and glow, few draws, no particle system.
// - the strike: when the staff hits the ground, a crack of frost runs straight ahead along the wall's line;
// - the rise: a hedge of ice crystals bursts out of the crack one after the other from the Arcanist's side to the far
//   end, overshooting a little and settling, each flashing white as it comes out; puffs of frost burst at both ends;
// - standing: the crystals in flat tones (deep blue in the shade, pale cyan, white rims and tips), a glint running
//   along them now and then, a cold glow on the ground at their foot and a blue light on the ground and the
//   characters around;
// - the end: in its last second the hedge sinks back into the ground, its glow dying out, a last burst of frost.
// The shards are one mesh per wall, built from the wall's id (the same hedge for everyone).

Effect.ShadersStore.iceWallVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
#ifdef LIFTED
// The ground under each crystal (uv2.x), when its vertices were lifted onto uneven ground: it grows from there.
attribute vec2 uv2;
#endif
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
uniform float rise;
uniform float sink;
varying float vFacing;
varying float vHeight;
varying float vAlong;
varying float vPop;
void main() {
  // uv.x: where the shard stands along the wall (0 at the Arcanist, 1 at the far end); uv.y: 0 at its foot, 1 at its tip.
  float start = uv.x * 0.6;
  float t = clamp((rise - start) / 0.4, 0.0, 1.0);
  // Out with an overshoot, then settled.
  // (No pow: undefined for a negative base in GLSL ES.)
  float s = t - 1.0;
  float grow = 1.0 + 2.70158 * s * s * s + 1.70158 * s * s;
  grow *= 1.0 - sink * sink;
  vec3 p = position;
  float lift = 0.0;
#ifdef LIFTED
  lift = uv2.x;
#endif
  // Grown from the crystal's foot (0.15 under the ground): not yet out, it lies flat out of sight.
  p.y = (p.y - lift + 0.15) * max(grow, 0.0) - 0.15 + lift;
  vec4 at = world * vec4(p, 1.0);
  vFacing = abs(dot(normalize(mat3(world) * normal), normalize(cameraPosition - at.xyz)));
  vHeight = uv.y;
  vAlong = uv.x;
  vPop = 1.0 - t;
  gl_Position = viewProjection * at;
}`;

Effect.ShadersStore.iceWallFragmentShader = `
precision highp float;
varying float vFacing;
varying float vHeight;
varying float vAlong;
varying float vPop;
uniform float time;
uniform float glow;
void main() {
  vec3 deep = vec3(0.13, 0.33, 0.78);
  vec3 ice = vec3(0.46, 0.82, 1.0);
  vec3 pale = vec3(0.86, 0.97, 1.0);
  // Flat bands (no gradient): the rims of the crystals pale, their faces cyan, turned away deep blue.
  vec3 tone = deep;
  if (vFacing > 0.28) tone = ice;
  if (vFacing > 0.82) tone = mix(ice, pale, 0.55);
  if (vFacing < 0.14) tone = pale;
  // Tips frosted white, the foot a little darker where it comes out of the ground.
  if (vHeight > 0.86) tone = pale;
  tone *= 0.82 + 0.18 * smoothstep(0.0, 0.25, vHeight);
  // A glint running along the hedge every few seconds.
  float sweep = fract(time * 0.22) * 1.6 - 0.3;
  float glint = 1.0 - smoothstep(0.0, 0.05, abs(vAlong - sweep - (vHeight - 0.5) * 0.08));
  tone = mix(tone, vec3(1.0), glint * 0.75);
  // Each crystal flashes white as it comes out.
  tone = mix(tone, vec3(1.0), vPop * 0.9);
  gl_FragColor = vec4(tone * glow, 1.0);
}`;

// The cold glow on the ground along the wall (a mark of FxMarks, stretched over the wall's length): brighter at the
// foot of the crystals, a frosted fringe on its edges, cracks of light across it.
Effect.ShadersStore.iceWallFrostFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform vec3 edge;
uniform float time;
uniform float alpha;
uniform float progress;
void main() {
  // vUV.x along the wall (0 at the Arcanist), vUV.y across it.
  float across = abs(vUV.y - 0.5) * 2.0;
  // The crack runs ahead first (progress 0 to 1 along the wall).
  float reached = 1.0 - smoothstep(progress - 0.04, progress, vUV.x);
  float ends = smoothstep(0.0, 0.03, vUV.x) * smoothstep(1.0, 0.97, vUV.x);
  float crack = 1.0 - smoothstep(0.02, 0.09, across + sin(vUV.x * 70.0) * 0.025 + sin(vUV.x * 23.0 + 1.7) * 0.03);
  float pool = pow(max(0.0, 1.0 - across), 2.2) * 0.55;
  float fringe = smoothstep(0.55, 0.62, 1.0 - across) * (0.5 + 0.5 * sin(vUV.x * 90.0 + across * 12.0)) * 0.25;
  float shimmer = 0.85 + 0.15 * sin(time * 2.3 + vUV.x * 9.0);
  vec3 rgb = mix(edge, mix(color, vec3(1.0), 0.6), crack) * (crack + pool * shimmer + fringe);
  gl_FragColor = vec4(rgb * reached * ends * alpha, 1.0);
}`;

const ICE = new Color3(0.45, 0.82, 1);
const ICE_EDGE = new Color3(0.15, 0.4, 1);
const LIGHT_COLOR = new Color3(0.45, 0.78, 1);
// Timing (s): the crack runs ahead, then the hedge rises over RISE; it sinks over its last SINK.
const CRACK = 0.18;
const RISE = 0.55;
const SINK = 0.9;
// The ground glow is this wide (m) across the wall.
const FROST_WIDTH = 2.6;
// Spacing of the crystals along the wall (m) and their height.
const SPACING = 0.42;
const HEIGHT = 2.1;

export interface IceWallShown {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  half: number;
  duration: number;
}

interface Wall {
  id: string;
  mesh: Mesh;
  frost: FxMark;
  center: Vector3;
  from: Vector3;
  to: Vector3;
  length: number;
  age: number;
  duration: number;
  // Age at which the server took it away (-1 while it stands there): it may come before its time (end of a round).
  leftAt: number;
  burstAtEnd: boolean;
}

export class IceWallFx {
  private walls = new Map<string, Wall>();
  // Walls already sunk here that the server still lists (its removal comes a moment later): never raised again.
  private sunk = new Set<string>();
  private base: ShaderMaterial;
  private time = 0;

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
  ) {
    this.base = iceCrystalMaterial(scene, "ice-wall");
  }

  // The walls standing, as the server has them (by id): new ones rise, those gone sink.
  sync(walls: Map<string, IceWallShown> | undefined, heightAt: (x: number, z: number) => number) {
    if (walls) {
      for (const [id, shown] of walls) if (!this.walls.has(id) && !this.sunk.has(id)) this.raise(id, shown, heightAt);
    }
    for (const [id, wall] of this.walls) {
      if (!walls?.has(id) && wall.leftAt < 0) wall.leftAt = wall.age;
    }
    for (const id of this.sunk) if (!walls?.has(id)) this.sunk.delete(id);
  }

  private raise(id: string, shown: IceWallShown, heightAt: (x: number, z: number) => number) {
    const dx = shown.x2 - shown.x1;
    const dz = shown.z2 - shown.z1;
    const length = Math.hypot(dx, dz) || 1;
    const angle = Math.atan2(dx, dz);
    const material = this.base.clone(`ice-wall-${id}`) as ShaderMaterial;
    const mesh = buildHedge(this.scene, id, length, shown.half);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.position.set(shown.x1, heightAt((shown.x1 + shown.x2) / 2, (shown.z1 + shown.z2) / 2), shown.z1);
    mesh.rotation.y = angle;
    material.setFloat("rise", 0);
    material.setFloat("sink", 0);
    material.setFloat("glow", 1);
    const frost = this.marks.take("iceWallFrost", ICE, ICE_EDGE);
    const center = new Vector3((shown.x1 + shown.x2) / 2, mesh.position.y + 0.03, (shown.z1 + shown.z2) / 2);
    frost.mesh.position.copyFrom(center);
    // The mark's square: its local x across, z along once turned; uv.x runs along x, so turn it a quarter more.
    frost.mesh.rotation.y = angle - Math.PI / 2;
    frost.mesh.scaling.set(length + 0.8, 1, FROST_WIDTH);
    frost.material.setFloat("progress", 0);
    const from = new Vector3(shown.x1, mesh.position.y, shown.z1);
    const to = new Vector3(shown.x2, mesh.position.y, shown.z2);
    this.walls.set(id, { id, mesh, frost, center, from, to, length, age: 0, duration: shown.duration, leftAt: -1, burstAtEnd: true });
    // Frost bursting at the near end at the strike.
    this.bolts.burst("glace", from.add(new Vector3(0, 0.5, 0)), to.subtract(from).normalize(), 0.9);
  }

  // The trace of a wall being aimed (see Game: aiming the Ice Wall): its frost on the ground where it would rise, from
  // `from` (the caster's feet) towards angle (radians, like facing), throbbing; null hides it.
  showAim(aim: { from: Vector3; angle: number; start: number; length: number } | null) {
    if (!aim) {
      if (this.aimMark) this.marks.give(this.aimMark);
      this.aimMark = null;
      return;
    }
    const mark = (this.aimMark ??= this.marks.take("iceWallFrost", ICE, ICE_EDGE));
    const middle = aim.start + aim.length / 2;
    mark.mesh.position.set(aim.from.x + Math.sin(aim.angle) * middle, aim.from.y + 0.05, aim.from.z + Math.cos(aim.angle) * middle);
    mark.mesh.rotation.y = aim.angle - Math.PI / 2;
    mark.mesh.scaling.set(aim.length + 0.8, 1, FROST_WIDTH * 0.8);
    mark.material.setFloat("progress", 1.05);
    mark.material.setFloat("alpha", 1.1 + 0.3 * Math.sin(this.time * 7));
  }
  private aimMark: FxMark | null = null;

  update(dt: number) {
    this.time += dt;
    for (const [id, wall] of this.walls) {
      wall.age += dt;
      // Sinking over its last SINK seconds, or from when the server took it away.
      const sinkFrom = this.sinkFrom(wall);
      const sink = Math.min(1, Math.max(0, (wall.age - sinkFrom) / SINK));
      const material = wall.mesh.material as ShaderMaterial;
      const rise = Math.max(0, (wall.age - CRACK) / RISE);
      material.setFloat("rise", Math.min(rise, 2));
      material.setFloat("sink", sink);
      material.setFloat("time", this.time);
      material.setFloat("glow", 1 + 0.35 * Math.max(0, 1 - (wall.age - CRACK) / 0.6));
      wall.frost.material.setFloat("progress", Math.min(1.05, wall.age / CRACK));
      wall.frost.material.setFloat("alpha", (1 - sink) * (0.8 + 0.6 * Math.max(0, 1 - wall.age / 0.8)));
      // The far end bursts when the hedge reaches it.
      if (wall.burstAtEnd && wall.age > CRACK + RISE * 0.9) {
        wall.burstAtEnd = false;
        this.bolts.burst("glace", wall.to.add(new Vector3(0, 0.5, 0)), wall.to.subtract(wall.from).normalize(), 0.8);
      }
      if (sink >= 1) {
        this.bolts.burst("glace", wall.center.add(new Vector3(0, 0.3, 0)), Vector3.Up(), 0.7);
        if (wall.leftAt < 0) this.sunk.add(id);
        this.remove(id);
      }
    }
  }

  // Blue light on the ground and the characters: strong at the rise, then a steady cold glow.
  lights(out: SpellLight[]) {
    for (const wall of this.walls.values()) {
      const sinkFrom = this.sinkFrom(wall);
      const fade = 1 - Math.min(1, Math.max(0, (wall.age - sinkFrom) / SINK));
      const flash = Math.max(0, 1 - Math.abs(wall.age - CRACK - 0.25) / 0.5);
      out.push({ x: wall.center.x, y: wall.center.y + 1, z: wall.center.z, radius: wall.length * 0.55 + 2, intensity: (0.35 + 0.9 * flash) * fade, color: LIGHT_COLOR });
    }
  }

  // When it starts sinking: over its last SINK seconds, or from when the server took it away if that came first.
  private sinkFrom(wall: Wall): number {
    const due = wall.duration - SINK;
    return wall.leftAt >= 0 ? Math.min(due, wall.leftAt) : due;
  }

  private remove(id: string) {
    const wall = this.walls.get(id);
    if (!wall) return;
    this.walls.delete(id);
    this.marks.give(wall.frost);
    wall.mesh.material?.dispose();
    wall.mesh.dispose();
  }

  clear() {
    for (const id of [...this.walls.keys()]) this.remove(id);
    this.sunk.clear();
    this.showAim(null);
  }

  dispose() {
    this.clear();
    this.base.dispose();
  }
}

// A seeded random from the wall's id: every player sees the same hedge.
export function seeded(id: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < id.length; i++) state = Math.imul(state ^ id.charCodeAt(i), 16777619);
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507);
    state = Math.imul(state ^ (state >>> 13), 3266489909);
    state ^= state >>> 16;
    return (state >>> 0) / 4294967296;
  };
}

// The hedge of crystals in the wall's own frame: z along the wall (0 to length), x across, y up. Each crystal is a
// pointed prism with flat faces (its own normals, for the flat bands of the shader), leaning a little outwards, taller
// in the middle of the wall than at its ends; a second, lower row fills the gaps on both sides.
function buildHedge(scene: Scene, id: string, length: number, half: number): Mesh {
  const random = seeded(id);
  // The wall's frame: z along it, turned by the caller's rotation.y (atan2(dx, dz)) onto its line.
  return buildCrystals(scene, `ice-wall-${id}`, random, (crystal) => {
    for (let along = SPACING * 0.5; along < length; along += SPACING * (0.75 + random() * 0.5)) {
      const ends = Math.min(along, length - along);
      const taper = Math.min(1, 0.55 + ends / 2.5);
      const height = HEIGHT * taper * (0.7 + random() * 0.45);
      const u = along / length;
      crystal(along, (random() - 0.5) * half * 0.6, 0.2 + random() * 0.12, height, (random() - 0.5) * 0.25, (random() - 0.5) * 0.2, u);
      // Lower crystals on the sides, leaning outwards.
      if (random() < 0.8) {
        const side = random() < 0.5 ? -1 : 1;
        crystal(along + (random() - 0.5) * 0.2, side * half * (0.7 + random() * 0.4), 0.13 + random() * 0.08, height * (0.45 + random() * 0.25), side * (0.25 + random() * 0.2), 0, u);
      }
    }
  });
}

// One mesh of pointed ice crystals (prisms with flat faces, their own normals for the flat bands of the shader),
// for the ice crystal material (iceCrystalMaterial): place() adds a crystal standing at (along = z, across = x),
// with its base radius, its height, its lean (x, z per meter of height) and u, its moment of rising (0 first, 1 last).
export type PlaceCrystal = (along: number, across: number, radius: number, height: number, leanX: number, leanZ: number, u: number) => void;

export function buildCrystals(scene: Scene, name: string, random: () => number, place: (crystal: PlaceCrystal) => void): Mesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const crystal: PlaceCrystal = (along, across, radius, height, leanX, leanZ, u) => {
    const sides = 5;
    const turn = random() * Math.PI * 2;
    const ring: Vector3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = turn + (i / sides) * Math.PI * 2;
      const r = radius * (0.8 + random() * 0.35);
      ring.push(new Vector3(across + Math.cos(a) * r, -0.15, along + Math.sin(a) * r));
    }
    // The shoulder where the prism starts to point, then the tip.
    const shoulder = height * (0.62 + random() * 0.12);
    const top = ring.map((p) => new Vector3(across + (p.x - across) * 0.78 + leanX * shoulder, shoulder, along + (p.z - along) * 0.78 + leanZ * shoulder));
    const tip = new Vector3(across + leanX * height, height, along + leanZ * height);
    const rise = Math.min(1, Math.max(0, u));
    const face = (a: Vector3, b: Vector3, c: Vector3) => {
      const n = Vector3.Cross(b.subtract(a), c.subtract(a)).normalize();
      for (const p of [a, b, c]) {
        positions.push(p.x, p.y, p.z);
        normals.push(n.x, n.y, n.z);
        uvs.push(rise, Math.max(0, p.y) / height);
        indices.push(indices.length);
      }
    };
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      face(ring[i], top[i], top[j]);
      face(ring[i], top[j], ring[j]);
      face(top[i], tip, top[j]);
    }
  };
  place(crystal);
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}

// The material of the crystals (one per mesh, cloned from a base): uniforms rise (0 to 2: they come out in the order of
// their u over the first 0.6, each in 0.4), sink (0 to 1: back into the ground), time and glow.
// lifted: the mesh carries the ground under each crystal in uv2.x (see frostNovaFx.ts).
export function iceCrystalMaterial(scene: Scene, name: string, lifted = false): ShaderMaterial {
  const material = new ShaderMaterial(name, scene, { vertex: "iceWall", fragment: "iceWall" }, {
    attributes: lifted ? ["position", "normal", "uv", "uv2"] : ["position", "normal", "uv"],
    defines: lifted ? ["#define LIFTED"] : [],
    uniforms: ["world", "viewProjection", "cameraPosition", "rise", "sink", "time", "glow"],
  });
  material.backFaceCulling = true;
  material.setFloat("rise", 0);
  material.setFloat("sink", 0);
  material.setFloat("glow", 1);
  return material;
}
