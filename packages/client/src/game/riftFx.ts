import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import type { BoltFx } from "./boltFx";
import { SOLID_MARKS, type FxMark, type FxMarks } from "./fxMarks";
import { seeded, type IceWallShown } from "./iceWallFx";
import type { SpellLight } from "./spellLights";
import { rehearseMaterial, type Rehearsal } from "./rehearsal";

// The Guardian's Rift (2026-12-29): the ground split straight ahead of it. A jagged black gash with flat edges, its depth
// burning in the camp's color, runs away from the weapon; the floor breaks into plates that tip up along both lips, one after
// the other, low enough to see over (the rift does not cut the sight), and splinters of rock burst out of it. At its end the
// lips close and the plates fall back.

const GLOWS = [new Color3(1, 0.62, 0.16), new Color3(0.66, 0.32, 1)];
const PALETTES = ["flamme", "arcaniste"];
// Timing (s): the crack runs from end to end over RUN, a plate takes RISE to tip up; all closes over the last CLOSE.
const RUN = 0.28;
const RISE = 0.34;
const CLOSE = 0.6;
// The mark is this wide (m), for lips and hairline cracks beyond what blocks the way.
const WIDTH = 2.6;
// The splinters: how many a meter, how they fall (m/s²) and what a bounce keeps of their speed.
const SPLINTERS = 10;
const GRAVITY = 14;
const BOUNCE = 0.35;

Effect.ShadersStore.riftGashFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float time;
uniform float progress;
uniform float light;
uniform float reach;
float saw(float x) { return abs(fract(x) - 0.5) * 2.0; }
void main() {
  // Meters along the gash (reach: its length) and across it.
  float along = vUV.x * reach;
  float side = (vUV.y - 0.5) * ${WIDTH.toFixed(2)};
  if (along > progress * reach) discard;
  float bend = (saw(along * 0.31) - 0.5) * 0.3 + (saw(along * 0.83 + 0.3) - 0.5) * 0.12;
  float ends = min(1.0, min(along / 0.8, (reach - along) / 1.4));
  // light: how far it has closed again.
  float open = max(0.0, ends) * (1.0 - light);
  float lip = (0.5 + 0.16 * saw(along * 1.37 + (side > 0.0 ? 0.4 : 0.0))) * open;
  float d = abs(side - bend);
  // Hairline cracks leaving the lips.
  float branch = abs(fract(along * 0.55 + abs(side) * 0.45) - 0.5);
  float hair = step(branch, 0.035 * (1.0 - d / 1.2)) * step(d, 1.05 * open);
  if (d > lip + 0.09 && hair < 0.5) discard;
  float depth = d / max(lip, 0.001);
  // Flat bands, from the lip down to the fire at the bottom.
  vec3 tone = vec3(0.035, 0.015, 0.02);
  float pulse = 0.5 + 0.5 * sin(time * 3.0 + along * 1.7);
  // A dark glow round the fire, itself a thin broken vein.
  float vein = max(0.0, 0.2 * saw(along * 0.47 + 0.2) - 0.05) * (0.8 + 0.2 * pulse);
  if (depth < vein + 0.2) tone = mix(tone, color, 0.16);
  if (depth < vein) tone = color;
  // Broken edge of the ground, pale.
  if (d > lip) tone = hair > 0.5 && d > lip + 0.09 ? vec3(0.1, 0.07, 0.07) : vec3(0.7, 0.5, 0.38);
  gl_FragColor = vec4(tone, 1.0);
}`;
SOLID_MARKS.add("riftGash");

// The broken ground, one mesh per rift (buildRubble): plates of the floor tipped up along both lips, and splinters thrown out of
// the gash, that fall, bounce once and stay there. All of it moves in the shader, from the age of the rift.
Effect.ShadersStore.riftStoneVertexShader = `
precision highp float;
// Around the pivot, which is in the frame of the rift (x across, y up, z along).
attribute vec3 position;
attribute vec3 normal;
attribute vec3 pivot;
attribute vec3 axis;
// A splinter's speed at the start (m/s); a plate has none.
attribute vec3 launch;
// Its start (s), its angle (a plate's tilt, a splinter's spin in rad/s), its shade.
attribute vec3 motion;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float age;
uniform float sink;
varying vec3 vNormal;
varying float vInner;
varying float vShade;
varying float vHot;
vec3 turn(vec3 v, vec3 k, float a) {
  return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a));
}
void main() {
  float t = age - motion.x;
  vec3 at = pivot;
  float angle;
  float size = step(0.0, t);
  t = max(t, 0.0);
  if (launch.y > 0.0) {
    float air = 2.0 * launch.y / ${GRAVITY.toFixed(1)};
    float first = min(t, air);
    float second = clamp(t - air, 0.0, air * ${BOUNCE.toFixed(2)});
    at.xz += launch.xz * (first + second * ${BOUNCE.toFixed(2)});
    at.y += launch.y * first - ${(GRAVITY / 2).toFixed(1)} * first * first;
    at.y += launch.y * ${BOUNCE.toFixed(2)} * second - ${(GRAVITY / 2).toFixed(1)} * second * second;
    angle = motion.y * (first + second);
    size *= 1.0 - sink;
    vHot = 1.0 - smoothstep(0.0, air * 0.8, t);
  } else {
    // Thrown up past its place, then settled; it falls back flat, under the floor, at the end.
    float s = min(t / ${RISE.toFixed(2)}, 1.0) - 1.0;
    float up = (1.0 + 3.2 * s * s * s + 2.2 * s * s) * (1.0 - sink * sink);
    angle = motion.y * up;
    at.y -= 0.12 * (1.0 - clamp(up, 0.0, 1.0));
    vHot = 0.0;
  }
  vec4 p = world * vec4(at + turn(position, axis, angle) * size, 1.0);
  vec3 n = turn(normal, axis, angle);
  // How much it looks into the gash.
  vInner = -sign(pivot.x) * n.x;
  vNormal = normalize(mat3(world) * n);
  vShade = motion.z;
  gl_Position = viewProjection * p;
}`;

Effect.ShadersStore.riftStoneFragmentShader = `
precision highp float;
varying vec3 vNormal;
varying float vInner;
varying float vShade;
varying float vHot;
uniform vec3 color;
uniform float day;
void main() {
  // Flat tones: the face of the floor, its broken edges, what is turned away.
  vec3 tone = vec3(0.25, 0.12, 0.11);
  if (vNormal.y > -0.2) tone = vec3(0.5, 0.27, 0.2);
  if (vNormal.y > 0.55) tone = vec3(0.86, 0.54, 0.39);
  tone *= vShade * day;
  // Lit by the fire on the side of the gash.
  if (vInner > 0.5) tone = mix(tone, color, 0.3);
  tone = mix(tone, color, vHot * 0.65);
  gl_FragColor = vec4(tone, 1.0);
}`;

interface Rift {
  stones: Mesh;
  gash: FxMark;
  from: Vector3;
  to: Vector3;
  length: number;
  camp: number;
  age: number;
  duration: number;
  // Age at which the server took it away (-1 while it is open).
  leftAt: number;
  ended: boolean;
}

export class RiftFx {
  private rifts = new Map<string, Rift>();
  // Closed here, still listed by the server for a moment: not opened again.
  private closed = new Set<string>();
  private base: ShaderMaterial;
  private time = 0;

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
  ) {
    this.base = new ShaderMaterial("rift-stone", scene, { vertex: "riftStone", fragment: "riftStone" }, {
      attributes: ["position", "normal", "pivot", "axis", "launch", "motion"],
      uniforms: ["world", "viewProjection", "age", "sink", "color", "day"],
    });
    this.base.backFaceCulling = false;
  }

  rehearse(): Rehearsal {
    return rehearseMaterial(this.scene, this.base.clone("rift-stone")!);
  }

  sync(walls: Map<string, IceWallShown> | undefined, heightAt: (x: number, z: number) => number) {
    if (walls) {
      for (const [id, shown] of walls) if (shown.kind === "rift" && !this.rifts.has(id) && !this.closed.has(id)) this.open(id, shown, heightAt);
    }
    for (const [id, rift] of this.rifts) if (!walls?.has(id) && rift.leftAt < 0) rift.leftAt = rift.age;
    for (const id of this.closed) if (!walls?.has(id)) this.closed.delete(id);
  }

  private open(id: string, shown: IceWallShown, heightAt: (x: number, z: number) => number) {
    const length = Math.hypot(shown.x2 - shown.x1, shown.z2 - shown.z1) || 1;
    const angle = Math.atan2(shown.x2 - shown.x1, shown.z2 - shown.z1);
    const y = heightAt((shown.x1 + shown.x2) / 2, (shown.z1 + shown.z2) / 2);
    const camp = shown.team === 1 ? 1 : 0;
    const stones = buildRubble(this.scene, `rift-${id}`, seeded(id), length, shown.half);
    const stone = this.base.clone(`rift-stone-${id}`) as ShaderMaterial;
    stone.setColor3("color", GLOWS[camp]);
    stone.setFloat("day", 1);
    stone.setFloat("age", 0);
    stone.setFloat("sink", 0);
    stones.material = stone;
    stones.position.set(shown.x1, y, shown.z1);
    stones.rotation.y = angle;
    const gash = this.marks.take("riftGash", GLOWS[camp]);
    gash.mesh.position.set((shown.x1 + shown.x2) / 2, y + 0.04, (shown.z1 + shown.z2) / 2);
    // (Its uv.x runs along the line, from the Guardian.)
    gash.mesh.rotation.y = angle - Math.PI / 2;
    gash.mesh.scaling.set(length, 1, WIDTH);
    gash.material.setFloat("reach", length);
    const from = new Vector3(shown.x1, y, shown.z1);
    const to = new Vector3(shown.x2, y, shown.z2);
    this.rifts.set(id, { stones, gash, from, to, length, camp, age: 0, duration: shown.duration, leftAt: -1, ended: false });
    this.bolts.burst(PALETTES[camp], from.add(new Vector3(0, 0.25, 0)), Vector3.Up(), 0.8);
  }

  // night: 0 by day to 1 at night, where the rift stands (its stones take no light of the scene).
  update(dt: number, night: number) {
    this.time += dt;
    for (const [id, rift] of this.rifts) {
      rift.age += dt;
      const close = Math.min(1, Math.max(0, (rift.age - this.closesAt(rift)) / CLOSE));
      const stone = rift.stones.material as ShaderMaterial;
      stone.setFloat("age", rift.age);
      stone.setFloat("sink", close);
      stone.setFloat("day", 1 - 0.45 * night);
      rift.gash.material.setFloat("progress", Math.min(1, rift.age / RUN));
      rift.gash.material.setFloat("light", close);
      if (!rift.ended && rift.age >= RUN) {
        rift.ended = true;
        this.bolts.burst(PALETTES[rift.camp], rift.to.add(new Vector3(0, 0.25, 0)), rift.to.subtract(rift.from).normalize(), 0.6);
      }
      if (close >= 1) {
        if (rift.leftAt < 0) this.closed.add(id);
        this.remove(id);
      }
    }
  }

  private closesAt(rift: Rift): number {
    const due = rift.duration - CLOSE;
    return rift.leftAt >= 0 ? Math.min(due, rift.leftAt) : due;
  }

  lights(out: SpellLight[]) {
    for (const rift of this.rifts.values()) {
      const fade = 1 - Math.min(1, Math.max(0, (rift.age - this.closesAt(rift)) / CLOSE));
      const flash = Math.max(0, 1 - rift.age / 0.5);
      out.push({ x: (rift.from.x + rift.to.x) / 2, y: rift.from.y + 0.4, z: (rift.from.z + rift.to.z) / 2, radius: rift.length * 0.5 + 1.5, intensity: (0.3 + 0.7 * flash) * fade, color: GLOWS[rift.camp] });
    }
  }

  private remove(id: string) {
    const rift = this.rifts.get(id);
    if (!rift) return;
    this.rifts.delete(id);
    this.marks.give(rift.gash);
    rift.stones.material?.dispose();
    rift.stones.dispose();
  }

  clear() {
    for (const id of [...this.rifts.keys()]) this.remove(id);
    this.closed.clear();
  }

  dispose() {
    this.clear();
    this.base.dispose();
  }
}

// Every player sees the same stones (random: seeded with the rift's id).
function buildRubble(scene: Scene, name: string, random: () => number, length: number, half: number): Mesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const pivots: number[] = [];
  const axes: number[] = [];
  const launches: number[] = [];
  const motions: number[] = [];
  const indices: number[] = [];
  const between = (min: number, max: number) => min + random() * (max - min);
  // A convex stone, from its faces (points around its pivot).
  const stone = (faces: Vector3[][], pivot: Vector3, axis: Vector3, launch: Vector3, motion: [number, number, number]) => {
    const points = faces.flat();
    const center = points.reduce((sum, p) => sum.addInPlace(p), Vector3.Zero()).scale(1 / points.length);
    for (const face of faces) {
      const n = Vector3.Cross(face[1].subtract(face[0]), face[2].subtract(face[0])).normalize();
      if (Vector3.Dot(n, face[0].subtract(center)) < 0) n.scaleInPlace(-1);
      for (let i = 1; i < face.length - 1; i++) {
        for (const p of [face[0], face[i], face[i + 1]]) {
          indices.push(positions.length / 3);
          positions.push(p.x, p.y, p.z);
          normals.push(n.x, n.y, n.z);
          pivots.push(pivot.x, pivot.y, pivot.z);
          axes.push(axis.x, axis.y, axis.z);
          launches.push(launch.x, launch.y, launch.z);
          motions.push(...motion);
        }
      }
    }
  };
  // The plates: hinged on their outer edge, their broken edge up over the gash.
  for (const side of [-1, 1]) {
    let along = between(0.1, 0.5);
    while (along < Math.max(0.55, length - 0.4)) {
      const ends = Math.min(1, Math.min(along + 0.3, length - along) / 1.6);
      const long = between(0.35, 1.25) * (0.5 + 0.5 * ends);
      const wide = between(0.3, 0.72) * (0.5 + 0.5 * ends);
      const thick = between(0.09, 0.17);
      const at = (x: number, z: number) => new Vector3(-side * x * wide, 0, z * long);
      const outline = [at(0, between(0.05, 0.3)), at(between(0, 0.2), between(0.7, 0.95)), at(between(0.55, 0.8), 1), at(1, between(0.55, 0.8)), at(between(0.8, 0.95), between(0.1, 0.35)), at(between(0.35, 0.6), 0)];
      const under = outline.map((p) => new Vector3(p.x * 0.9, -thick, p.z));
      const faces = [outline, under, ...outline.map((p, i) => [p, outline[(i + 1) % outline.length], under[(i + 1) % outline.length], under[i]])];
      const axis = new Vector3(between(-0.25, 0.25), 0, 1).normalize();
      stone(faces, new Vector3(side * (half + 0.02 + wide), 0.03, along), axis, Vector3.Zero(), [((along + long / 2) / length) * RUN, -side * between(0.22, 0.75), between(0.86, 1.1)]);
      along += long + (random() < 0.3 ? between(0.25, 0.7) : between(0.02, 0.1));
    }
  }
  // The splinters: a few chunks among small shards.
  for (let i = 0; i < Math.round(length * SPLINTERS); i++) {
    const along = between(0.1, length - 0.1);
    const side = random() < 0.5 ? -1 : 1;
    const size = random() < 0.25 ? between(0.11, 0.18) : between(0.045, 0.1);
    const tip = (x: number, y: number, z: number) => new Vector3(x, y, z).scaleInPlace(size * between(0.65, 1.35));
    const [top, bottom] = [tip(0, 0.8, 0), tip(0, -0.8, 0)];
    const ring = [tip(1, 0, 0), tip(0, 0, 1), tip(-1, 0, 0), tip(0, 0, -1)];
    const faces = ring.flatMap((p, k) => [[p, ring[(k + 1) % 4], top], [p, ring[(k + 1) % 4], bottom]]);
    const axis = new Vector3(between(-1, 1), between(-1, 1), between(-1, 1)).add(new Vector3(0.01, 0, 0)).normalize();
    // (Heavy ones fly lower.)
    const launch = new Vector3(side * between(0.9, 2.6), between(2.4, size > 0.105 ? 4 : 6), between(-0.5, 1.4));
    stone(faces, new Vector3(side * between(0.05, half * 0.8), 0.05, along), axis, launch, [(along / length) * RUN + between(0, 0.1), between(6, 16) * side, between(0.8, 1.15)]);
  }
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.setVerticesData("pivot", pivots, false, 3);
  mesh.setVerticesData("axis", axes, false, 3);
  mesh.setVerticesData("launch", launches, false, 3);
  mesh.setVerticesData("motion", motions, false, 3);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}
