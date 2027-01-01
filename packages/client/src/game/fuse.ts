import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { SpriteLayer } from "./spriteLayer";

// The fuse of the Builder's dynamite (the designer, 2027-01-01): a long rope, burning from its free end to the sticks in
// exactly the time left before the blast. Sparks fly from where it burns, a little smoke trails behind.

// Its way, from the end of the top stick to its free end (m, around the foot of the pile): up, then one wide loop laid
// almost flat (the camera looks down: an upright one would be a line), then up again.
const WAY = [
  [0.54, 0.72, 0], [0.8, 0.75, 0.05], [1.04, 0.9, 0.22], [1.0, 1.08, 0.54], [0.64, 1.18, 0.7], [0.28, 1.2, 0.5],
  [0.34, 1.18, 0.14], [0.72, 1.22, -0.02], [1.1, 1.32, -0.12], [1.3, 1.5, -0.36], [1.24, 1.72, -0.6],
].map(([x, y, z]) => new Vector3(x, y, z));
const RINGS = 110;
const SIDES = 7;
const THICK = 0.042;
// Strands twisted round it: how many, and how many turns a meter.
const STRANDS = 3;
const TWIST = 4.5;
const PALE = [0.86, 0.66, 0.4];
const DARK = [0.47, 0.3, 0.16];
// Just before the flame it is charred, over this many rings.
const CHARRED = 4;
const OUTLINE = { color: Color3.FromHexString("#1d1410"), width: 0.011 };

// Points at an even distance from each other along the way.
function evenly(way: readonly Vector3[], count: number): Vector3[] {
  const fine: Vector3[] = [];
  const at = (i: number) => way[Math.max(0, Math.min(way.length - 1, i))];
  for (let i = 0; i < way.length - 1; i++) for (let k = 0; k < 24; k++) fine.push(Vector3.CatmullRom(at(i - 1), at(i), at(i + 1), at(i + 2), k / 24));
  fine.push(way[way.length - 1].clone());
  const far = [0];
  for (let i = 1; i < fine.length; i++) far.push(far[i - 1] + Vector3.Distance(fine[i - 1], fine[i]));
  const points: Vector3[] = [];
  for (let i = 0, j = 0; i < count; i++) {
    const want = (far[far.length - 1] * i) / (count - 1);
    while (j < fine.length - 2 && far[j + 1] < want) j++;
    points.push(Vector3.Lerp(fine[j], fine[j + 1], Math.min(1, (want - far[j]) / (far[j + 1] - far[j]))));
  }
  return points;
}

export const FUSE_POINTS: readonly Vector3[] = evenly(WAY, RINGS);
const LENGTH = Vector3.Distance(FUSE_POINTS[0], FUSE_POINTS[1]) * (RINGS - 1);

// Where it burns: at once at its free end, at the sticks when the time is up.
export function burningAt(age: number, duration: number): { ring: number; at: Vector3 } {
  const left = duration > 0 ? Math.max(0, Math.min(1, 1 - age / duration)) : 0;
  const ring = left * (RINGS - 1);
  const low = Math.min(RINGS - 2, Math.floor(ring));
  return { ring, at: Vector3.Lerp(FUSE_POINTS[low], FUSE_POINTS[low + 1], ring - low) };
}

function rope(): { data: VertexData; colors: Float32Array } {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const colors: number[] = [];
  let side = Vector3.Cross(FUSE_POINTS[1].subtract(FUSE_POINTS[0]), Vector3.UpReadOnly).normalize();
  FUSE_POINTS.forEach((point, i) => {
    const along = FUSE_POINTS[Math.min(RINGS - 1, i + 1)].subtract(FUSE_POINTS[Math.max(0, i - 1)]).normalize();
    // (Carried from one ring to the next, without a twist.)
    side = side.subtract(along.scale(Vector3.Dot(side, along))).normalize();
    const other = Vector3.Cross(along, side);
    for (let k = 0; k < SIDES; k++) {
      const angle = (2 * Math.PI * k) / SIDES;
      const strand = 0.5 + 0.5 * Math.cos(STRANDS * angle - 2 * Math.PI * TWIST * STRANDS * ((i / (RINGS - 1)) * LENGTH) * 0.5);
      const out = side.scale(Math.cos(angle)).addInPlace(other.scale(Math.sin(angle)));
      const spot = point.add(out.scale(THICK * (0.86 + 0.2 * strand)));
      positions.push(spot.x, spot.y, spot.z);
      normals.push(out.x, out.y, out.z);
      colors.push(...PALE.map((v, c) => DARK[c] + (v - DARK[c]) * strand), 1);
      if (i === RINGS - 1) continue;
      const [a, b] = [i * SIDES + k, i * SIDES + ((k + 1) % SIDES)];
      indices.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
  });
  const data = new VertexData();
  Object.assign(data, { positions, normals, indices, colors });
  return { data, colors: new Float32Array(colors) };
}

const SPARKS = { rate: 80, life: 0.42, speed: 3.2, fall: 6 };
const SMOKE = { rate: 12, life: 1.1, rise: 0.75 };
const MOST = 96;
const WARMING = 3;

// vLook: shape (0 glow, 1 flame, 2 spark, 3 smoke), alpha, heat, seed. Premultiplied: what shines adds to the picture.
Effect.ShadersStore.fuseSparksFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
uniform float time;
void main() {
  float d = length(vUV);
  if (vLook.x < 0.5) {
    float a = pow(max(0.0, 1.0 - d), 2.2) * vLook.y;
    gl_FragColor = vec4(color * a, 0.0);
  } else if (vLook.x < 1.5) {
    float angle = atan(vUV.y, vUV.x);
    float points = 0.5 + 0.5 * cos(angle * 7.0 + vLook.w * 6.28);
    float a = 1.0 - smoothstep(0.3 + 0.42 * points * points, 0.42 + 0.56 * points * points, d);
    vec3 tone = mix(vec3(1.0, 0.42, 0.06), vec3(1.0, 0.95, 0.72), 1.0 - smoothstep(0.12, 0.52, d));
    gl_FragColor = vec4(tone * a, a) * vLook.y;
  } else if (vLook.x < 2.5) {
    float a = (1.0 - smoothstep(0.2, 1.0, abs(vUV.y))) * (1.0 - smoothstep(0.55, 1.0, abs(vUV.x))) * vLook.y;
    gl_FragColor = vec4(mix(vec3(1.0, 0.4, 0.05), vec3(1.0, 0.93, 0.6), vLook.z) * a, a * 0.6);
  } else {
    float s = vLook.w * 30.0;
    float round = 1.0 - smoothstep(0.2, 0.95, length(vUV + 0.18 * vec2(sin(vUV.y * 3.0 + s), sin(vUV.x * 2.6 + s))));
    float a = round * vLook.y * (1.0 - smoothstep(0.88, 1.0, d));
    gl_FragColor = vec4(mix(vec3(0.34, 0.31, 0.33), vec3(0.62, 0.58, 0.57), smoothstep(-0.6, 0.6, vUV.y)) * a, a);
  }
}`;

interface Mote {
  at: Vector3;
  way: Vector3;
  age: number;
  life: number;
  seed: number;
  smoke: boolean;
}

export interface Fuse {
  // Where it burns now, in the world.
  readonly flame: Vector3;
  burn(age: number, duration: number, dt: number): void;
  dispose(): void;
}

// The fuses of a match: one sheet of sparks for all.
export class Fuses {
  private readonly layer: SpriteLayer;
  private material: StandardMaterial | null = null;
  private readonly motes: Mote[] = [];
  private readonly burning = new Set<{ flame: Vector3; heat: number }>();
  private readonly tail = new Vector3();
  private time = 0;

  constructor(private scene: Scene) {
    this.layer = new SpriteLayer(scene, "fuse-sparks", "fuseSparks", new Color3(1, 0.5, 0.14), MOST, undefined, Constants.ALPHA_PREMULTIPLIED);
  }

  // root: the pile it comes out of.
  light(root: TransformNode): Fuse {
    if (!this.material) {
      this.material = new StandardMaterial("dynamite-fuse", this.scene);
      this.material.specularColor = Color3.Black();
      this.material.emissiveColor = new Color3(0.14, 0.13, 0.12);
      // (Where it is cut, its inside shows.)
      this.material.backFaceCulling = false;
    }
    const mesh = new Mesh("dynamite-fuse", this.scene);
    const { data, colors } = rope();
    data.applyToMesh(mesh, true);
    const now = colors.slice();
    mesh.parent = root;
    mesh.material = this.material;
    mesh.isPickable = false;
    mesh.renderOutline = true;
    mesh.outlineColor = OUTLINE.color;
    mesh.outlineWidth = OUTLINE.width;
    const fire = { flame: root.position.clone(), heat: 0 };
    this.burning.add(fire);
    let shown = -1;
    let owed = 0;
    let smoke = 0;
    return {
      flame: fire.flame,
      burn: (age, duration, dt) => {
        const { ring, at } = burningAt(age, duration);
        const whole = Math.ceil(ring);
        if (whole !== shown) {
          shown = whole;
          mesh.isVisible = whole > 0;
          if (whole > 0) mesh.subMeshes[0].indexCount = Math.min(RINGS - 1, whole) * SIDES * 6;
          now.set(colors);
          for (let i = Math.max(0, whole - CHARRED); i <= whole && i < RINGS; i++) {
            const black = 1 - (0.85 * (i - whole + CHARRED + 1)) / (CHARRED + 1);
            for (let k = i * SIDES * 4; k < (i + 1) * SIDES * 4; k++) if (k % 4 < 3) now[k] = colors[k] * black;
          }
          mesh.updateVerticesData(VertexBuffer.ColorKind, now);
        }
        Vector3.TransformCoordinatesToRef(at, refreshWorld(root), fire.flame);
        // Fiercer as it comes to the sticks.
        fire.heat = Math.max(0, Math.min(1, 1 - (duration - age) / 1.5));
        owed += dt * SPARKS.rate * (1 + 0.8 * fire.heat);
        for (; owed >= 1; owed--) {
          const turn = Math.random() * 2 * Math.PI;
          const speed = SPARKS.speed * (0.45 + 0.75 * Math.random());
          this.add(fire.flame, new Vector3(Math.cos(turn) * speed * 0.75, speed * (0.1 + 0.8 * Math.random()), Math.sin(turn) * speed * 0.75), SPARKS.life * (0.6 + 0.6 * Math.random()), false);
        }
        smoke += dt * SMOKE.rate;
        for (; smoke >= 1; smoke--) this.add(fire.flame, new Vector3((Math.random() - 0.5) * 0.25, SMOKE.rise, (Math.random() - 0.5) * 0.25), SMOKE.life, true);
      },
      dispose: () => {
        this.burning.delete(fire);
        mesh.dispose();
      },
    };
  }

  private add(at: Vector3, way: Vector3, life: number, smoke: boolean) {
    // (Two places are kept for each flame.)
    if (this.motes.length < MOST - 8) this.motes.push({ at: at.clone(), way, age: 0, life, seed: Math.random(), smoke });
  }

  // Once the fuses have burnt this frame.
  update(dt: number) {
    this.time += dt;
    const { layer, motes } = this;
    layer.begin();
    // (Drawn out of sight at first: its shader is ready before the first fuse.)
    if (this.time < WARMING) layer.facing(0, 0, -60, 0, 0.1, 0.1, 0, 0.1, 0, 0);
    for (let i = motes.length - 1; i >= 0; i--) {
      const mote = motes[i];
      mote.age += dt;
      if (mote.age >= mote.life) {
        motes[i] = motes[motes.length - 1];
        motes.pop();
        continue;
      }
      const t = mote.age / mote.life;
      if (!mote.smoke) mote.way.y -= SPARKS.fall * dt;
      mote.at.addInPlaceFromFloats(mote.way.x * dt, mote.way.y * dt, mote.way.z * dt);
      if (!mote.smoke) continue;
      const wide = 0.16 + 0.42 * t;
      layer.facing(3, mote.at.x, mote.at.y, mote.at.z, wide, wide, mote.seed * 6, 0.42 * Math.min(1, mote.age / 0.15) * (1 - t), 0, mote.seed);
    }
    for (const { flame, heat } of this.burning) {
      const flicker = 0.85 + 0.15 * Math.sin(this.time * 47) * Math.sin(this.time * 31);
      const glow = (1.5 + 0.6 * heat) * flicker;
      layer.facing(0, flame.x, flame.y, flame.z, glow, glow, 0, 0.75, 0, 0);
      const star = (0.52 + 0.2 * heat) * flicker;
      layer.facing(1, flame.x, flame.y, flame.z, star, star, Math.floor(this.time * 22) * 1.9, 1, 0, Math.floor(this.time * 22) * 0.37);
    }
    for (const mote of motes) {
      if (mote.smoke) continue;
      const t = mote.age / mote.life;
      mote.at.subtractToRef(mote.way.scaleToRef(0.07, this.tail), this.tail);
      layer.along(2, this.tail, mote.at, 0.055 * (1 - 0.5 * t), 1 - t * t, 1 - t, mote.seed);
    }
    layer.flush(this.time);
  }

  clear() {
    this.motes.length = 0;
    this.layer.clear();
  }

  dispose() {
    this.layer.dispose();
    this.material?.dispose();
  }
}
