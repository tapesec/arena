import "@babylonjs/core/Rendering/outlineRenderer";
import { FresnelParameters } from "@babylonjs/core/Materials/fresnelParameters";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateLathe } from "@babylonjs/core/Meshes/Builders/latheBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

// The little skull of Consumption, a bell on its head: a real object of the scene, outlined and lit as the characters are (a
// flat drawing read as a symbol: the designer, 2027-01-01). See consumeSign.ts, which says when and where. Modelled here,
// without a file: about 1 m tall, its foot at the origin, its face towards +z.

export interface SkullPose {
  // How much of its life is gone, how far it has left (0 to 1), how wide the jaw is (0 to 1).
  gone: number;
  leaves: number;
  jaw: number;
  // Seconds since it came, and of the game.
  age: number;
  time: number;
  ended: boolean;
}

export interface SkullProp {
  root: TransformNode;
  pose(pose: SkullPose): void;
}

const INK = Color3.FromHexString("#24102e");
const INK_WIDTH = 0.018;

type Field = (x: number, y: number, z: number) => number;
const ball = (x: number, y: number, z: number, r: number) => Math.hypot(x, y, z) - r;
const egg = (x: number, y: number, z: number, a: number, b: number, c: number) => (Math.hypot(x / a, y / b, z / c) - 1) * Math.min(a, b, c);
function block(x: number, y: number, z: number, a: number, b: number, c: number, r: number): number {
  const [dx, dy, dz] = [Math.abs(x) - a + r, Math.abs(y) - b + r, Math.abs(z) - c + r];
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dy, dz), 0) - r;
}
export function join(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
const carve = (a: number, b: number, k: number) => -join(-a, b, k);

// The bone of the head, and of its lower jaw (around its hinge).
const HEAD: Field = (x, y, z) => {
  const u = Math.abs(x);
  let d = join(egg(x, y - 0.14, z + 0.05, 0.47, 0.42, 0.49), block(x, y + 0.2, z - 0.19, 0.25, 0.14, 0.2, 0.1), 0.22);
  d = join(d, ball(u - 0.29, y + 0.11, z - 0.25, 0.12), 0.12);
  d = carve(d, ball(u - 0.185, y - 0.02, z - 0.46, 0.16), 0.05);
  return carve(d, egg(x, y + 0.15, z - 0.44, 0.045, 0.08, 0.1), 0.02);
};
const JAW: Field = (x, y, z) => block(x, y + 0.24, z - 0.24, 0.25, 0.085, 0.2, 0.08);

// A surface every ray from `from` meets once, taken from its field.
export function sculpt(field: Field, from: readonly [number, number, number], detail: number, reach = 0.9): VertexData {
  const rows = detail;
  const columns = detail * 2;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= columns; j++) {
      const a = (i / rows) * Math.PI;
      const b = (j / columns) * Math.PI * 2;
      const [dx, dy, dz] = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
      let t = reach;
      for (let step = 0; step < 60 && t > 0; step++) {
        const d = field(from[0] + dx * t, from[1] + dy * t, from[2] + dz * t);
        if (d < 0.0008) break;
        t -= d * 0.7;
      }
      const [x, y, z] = [from[0] + dx * t, from[1] + dy * t, from[2] + dz * t];
      const e = 0.004;
      const n = [field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)];
      const length = Math.hypot(n[0], n[1], n[2]) || 1;
      positions.push(x, y, z);
      normals.push(n[0] / length, n[1] / length, n[2] / length);
      if (i < rows && j < columns) {
        const at = i * (columns + 1) + j;
        indices.push(at, at + columns + 1, at + 1, at + 1, at + columns + 1, at + columns + 2);
      }
    }
  }
  const data = new VertexData();
  Object.assign(data, { positions, normals, indices });
  return data;
}

// Their shapes and paints, made once; the objects are used again from one target to the next.
export class SkullStock {
  private readonly paints = new Map<string, StandardMaterial>();
  private readonly shapes = new Map<string, VertexData>();
  private readonly free: SkullProp[] = [];
  private readonly all: SkullProp[] = [];

  constructor(private scene: Scene) {}

  take(): SkullProp {
    let prop = this.free.pop();
    if (!prop) this.all.push((prop = this.skull()));
    prop.root.setEnabled(true);
    return prop;
  }

  give(prop: SkullProp) {
    prop.root.setEnabled(false);
    this.free.push(prop);
  }

  dispose() {
    for (const prop of this.all) prop.root.dispose(false, false);
    for (const paint of this.paints.values()) paint.dispose();
    this.all.length = this.free.length = 0;
    this.paints.clear();
  }

  private paint(name: string, hex: string, own = 0.3, shine = 0): StandardMaterial {
    let paint = this.paints.get(name);
    if (paint) return paint;
    paint = new StandardMaterial(`consume-${name}`, this.scene);
    paint.diffuseColor = Color3.FromHexString(hex);
    paint.emissiveColor = paint.diffuseColor.scale(own);
    paint.specularColor = new Color3(shine, shine, shine);
    paint.backFaceCulling = false;
    this.paints.set(name, paint);
    return paint;
  }

  // What shines by itself: white where it is seen full face, its colour round the edge.
  private light(name: string, edge: string, heart: string): StandardMaterial {
    let paint = this.paints.get(name);
    if (paint) return paint;
    paint = this.paint(name, "#000000", 0);
    paint.disableLighting = true;
    paint.emissiveColor = Color3.White();
    paint.emissiveFresnelParameters = new FresnelParameters({ leftColor: Color3.FromHexString(edge), rightColor: Color3.FromHexString(heart), bias: 0.05, power: 0.8 });
    return paint;
  }

  private place(mesh: Mesh, parent: TransformNode, paint: StandardMaterial, outlined = true): Mesh {
    mesh.parent = parent;
    mesh.material = paint;
    mesh.isPickable = false;
    mesh.renderOutline = outlined;
    mesh.outlineColor = INK;
    mesh.outlineWidth = INK_WIDTH;
    return mesh;
  }

  private shaped(name: string, parent: TransformNode, paint: StandardMaterial, make: () => VertexData): Mesh {
    let data = this.shapes.get(name);
    if (!data) this.shapes.set(name, (data = make()));
    const mesh = new Mesh(`consume-${name}`, this.scene);
    data.applyToMesh(mesh);
    return this.place(mesh, parent, paint);
  }

  // profile: from its foot up (its faces look outwards).
  private turned(name: string, parent: TransformNode, paint: StandardMaterial, profile: readonly (readonly [number, number])[], outlined = true): Mesh {
    return this.place(CreateLathe(`consume-${name}`, { shape: profile.map(([r, y]) => new Vector3(r, y, 0)), tessellation: 28 }, this.scene), parent, paint, outlined);
  }

  private round(parent: TransformNode, paint: StandardMaterial, size: readonly [number, number, number], at: readonly [number, number, number], outlined = true): Mesh {
    const mesh = this.place(CreateSphere("consume-round", { diameter: 2, segments: 10 }, this.scene), parent, paint, outlined);
    mesh.scaling.set(...size);
    // (Drawn before the scale.)
    mesh.outlineWidth = INK_WIDTH / size[0];
    mesh.position.set(...at);
    return mesh;
  }

  private skull(): SkullProp {
    const root = new TransformNode("consume-skull", this.scene);
    const body = new TransformNode("consume-body", this.scene);
    body.parent = root;
    body.position.y = 0.45;
    const bone = this.paint("bone", "#ffe0b0", 0.48, 0.06);
    const dark = this.paint("dark", "#1c0b26", 0.6);
    const brass = this.paint("brass", "#f0b23c", 0.3, 0.6);
    const glow = this.light("eye", "#6a18f0", "#f2dcff");
    const head = this.shaped("skull", body, bone, () => sculpt(HEAD, [0, 0.03, 0.05], 34));
    const eyes: Mesh[] = [];
    for (const side of [-1, 1]) {
      this.round(head, dark, [0.125, 0.13, 0.05], [side * 0.185, 0.02, 0.325], false).rotation.y = side * 0.3;
      eyes.push(this.round(head, glow, [0.05, 0.05, 0.05], [side * 0.18, 0.015, 0.37], false));
    }
    this.round(head, dark, [0.035, 0.06, 0.03], [0, -0.14, 0.375], false);
    const jaw = new TransformNode("consume-jaw", this.scene);
    jaw.parent = body;
    jaw.position.set(0, -0.17, 0);
    this.shaped("jaw", jaw, bone, () => sculpt(JAW, [0, -0.24, 0.24], 16));
    const teeth = (parent: TransformNode, count: number, y: number, z: number, tall: number) => {
      // (One mesh a row: one outline to draw.)
      const row = Array.from({ length: count }, (_, i) => {
        const x = (i - (count - 1) / 2) * 0.088;
        const tooth = CreateBox("consume-tooth", { width: 0.07, height: tall, depth: 0.07 }, this.scene);
        tooth.position.set(x, y, z - x * x * 0.9);
        return tooth;
      });
      this.place(Mesh.MergeMeshes(row, true)!, parent, bone).outlineWidth = 0.009;
    };
    teeth(head, 5, -0.345, 0.335, 0.1);
    teeth(jaw, 5, -0.145, 0.375, 0.08);
    const throat = this.round(body, glow, [0.19, 0.06, 0.16], [0, -0.36, 0.16], false);
    const bell = new TransformNode("consume-bell", this.scene);
    bell.parent = body;
    bell.position.set(0, 0.83, -0.05);
    this.turned("bell", bell, brass, [[0, -0.2], [0.13, -0.225], [0.14, -0.21], [0.09, -0.15], [0.08, -0.06], [0.05, -0.01], [0, 0]]);
    this.round(bell, brass, [0.04, 0.04, 0.04], [0, -0.235, 0], false);
    const loop = this.place(CreateTorus("consume-loop", { diameter: 0.1, thickness: 0.028, tessellation: 16 }, this.scene), bell, brass);
    loop.rotation.x = Math.PI / 2;
    loop.position.y = 0.03;
    return {
      root,
      pose: ({ gone, leaves, jaw: open, age, time, ended }) => {
        const full = ended ? gone * (1 - leaves) : gone;
        // Fatter and fatter, a hiccup at each gulp.
        const size = (0.68 + 0.2 * full) * (1 + 0.05 * open) * (1 - 0.95 * leaves ** 3);
        body.scaling.set(size * (1 + 0.22 * full), size * (1 - 0.03 * full), size * (1 + 0.12 * full));
        body.position.y = 0.5 + 0.05 * Math.sin(time * 2.6);
        // It looks about while it eats, so that it is seen all round; it bends to spit.
        body.rotation.set(-0.1 * open + (ended ? 0.45 : 0), 0.35 * Math.sin(age * 0.9), 0.1 * Math.sin(time * 1.7) + 0.05 * Math.sin(time * 23) * open);
        jaw.rotation.x = 0.6 * open;
        jaw.position.y = -0.17 - 0.07 * open;
        throat.setEnabled(open > 0.15);
        throat.scaling.y = 0.03 + 0.12 * open;
        throat.position.y = -0.36 - 0.09 * open;
        for (const eye of eyes) eye.scaling.setAll(0.045 + 0.03 * open);
        bell.rotation.z = 0.35 * Math.sin(time * 6) * (0.35 + open);
      },
    };
  }
}
