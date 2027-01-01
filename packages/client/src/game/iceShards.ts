import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
// (The crystals' flat bands and the shader of their instances.)
import "./iceWallFx";
import "./frostNovaFx";
import type { Rehearsal } from "./rehearsal";

// The ice of the Arcanist's Frost Bolt (2026-12-30, see fireballFx.ts): the lance that flies, and the splinters it breaks into.

// The lance: a long crystal and three small ones along its flanks, 1 m long, its tip towards +y.
const LANCE = [
  { at: [0, 0, 0], radius: 0.13, length: 1, turn: 0 },
  { at: [0.13, -0.2, 0.02], radius: 0.06, length: 0.55, turn: -0.28 },
  { at: [-0.09, -0.24, 0.1], radius: 0.055, length: 0.5, turn: 0.24 },
  { at: [-0.05, -0.27, -0.12], radius: 0.05, length: 0.42, turn: 0.2 },
] as const;

// An impact: spikes shoot out of the point of impact and draw back, splinters fly off, tumble, bounce on the ground.
const SPIKES = { count: 9, length: 1.15, out: 0.07, hold: 0.08, back: 0.2 };
const SPLINTERS = { count: 24, speed: 5.5, life: 1, gravity: 14, bounce: 0.35 };
const MAX = 200;
const UP = Vector3.UpReadOnly;

interface Splinter {
  position: Vector3;
  // Where it points (a spike), then what it turns about (a splinter).
  way: Quaternion;
  velocity: Vector3 | null;
  axis: Vector3;
  angle: number;
  spin: number;
  size: Vector3;
  age: number;
  life: number;
}

export class IceShards {
  private material: ShaderMaterial | null = null;
  private single: ShaderMaterial | null = null;
  private mesh: Mesh | null = null;
  private lance: Mesh | null = null;
  private free: Mesh[] = [];
  private made: Mesh[] = [];
  private splinters: Splinter[] = [];
  private matrices = new Float32Array(MAX * 16);
  private matrix = new Matrix();
  private turn = new Quaternion();
  private scale = new Vector3();
  private time = 0;

  constructor(
    private scene: Scene,
    private heightAt: (x: number, z: number) => number,
  ) {}

  // The meshes, made and their shaders compiled ahead of the first impact.
  prepare() {
    if (this.mesh) return;
    this.material = iceMaterial(this.scene);
    this.single = iceMaterial(this.scene);
    const mesh = crystals(this.scene, [{ at: [0, 0, 0], radius: 0.16, length: 1, turn: 0 }]);
    mesh.material = this.material;
    mesh.thinInstanceSetBuffer("matrix", this.matrices, 16, false);
    // (With no instance at all it would draw its own crystal at the origin.)
    mesh.thinInstanceCount = 1;
    mesh.isVisible = false;
    this.material.forceCompilation(mesh, undefined, { useInstances: true });
    this.mesh = mesh;
    this.lance = crystals(this.scene, LANCE);
    this.lance.material = this.single;
    this.lance.setEnabled(false);
    this.single.forceCompilation(this.lance);
    this.made.push(this.lance);
    this.free.push(this.lance);
  }

  // (The splinters: no instance has a size yet, nothing shows.)
  private rehearsing = false;
  rehearse(): Rehearsal {
    this.rehearsing = true;
    const lance = this.takeLance();
    const splinters = this.mesh!;
    return {
      meshes: [lance, splinters],
      done: () => {
        this.rehearsing = false;
        this.giveLance(lance);
        splinters.isVisible = this.splinters.length > 0;
      },
    };
  }

  takeLance(): Mesh {
    this.prepare();
    let mesh = this.free.pop();
    if (!mesh) {
      mesh = this.lance!.clone("frost-bolt", null, true)!;
      this.made.push(mesh);
    }
    mesh.setEnabled(true);
    return mesh;
  }

  giveLance(mesh: Mesh) {
    mesh.setEnabled(false);
    if (!this.free.includes(mesh)) this.free.push(mesh);
  }

  // The lance breaks at center, coming along direction.
  shatter(center: Vector3, direction: Vector3) {
    this.prepare();
    for (let i = 0; i < SPIKES.count; i++) {
      // All around, but not into the target.
      const way = scattered().addInPlace(direction.scale(-0.55)).normalize();
      const size = 0.55 + Math.random() * 0.6;
      this.add({ position: center.add(way.scale(0.1)), way: towards(way), velocity: null, axis: way, angle: 0, spin: 0, size: new Vector3(size, SPIKES.length * size, size), age: 0, life: SPIKES.out + SPIKES.hold + SPIKES.back });
    }
    for (let i = 0; i < SPLINTERS.count; i++) {
      const way = scattered().addInPlace(direction.scale(-0.35)).addInPlaceFromFloats(0, 0.35, 0).normalize();
      const size = Math.random() < 0.3 ? 0.4 + Math.random() * 0.2 : 0.16 + Math.random() * 0.18;
      this.add({
        position: center.add(way.scale(0.25)),
        way: towards(way),
        velocity: way.scale(SPLINTERS.speed * (0.5 + Math.random() * 0.8)),
        axis: scattered(),
        angle: 0,
        spin: (Math.random() < 0.5 ? -1 : 1) * (7 + Math.random() * 9),
        size: new Vector3(size * 1.1, size, size * 0.8),
        age: 0,
        life: SPLINTERS.life * (0.7 + Math.random() * 0.5),
      });
    }
  }

  private add(splinter: Splinter) {
    if (this.splinters.length < MAX) this.splinters.push(splinter);
  }

  update(dt: number) {
    const mesh = this.mesh;
    if (!mesh) return;
    this.time += dt;
    this.material!.setFloat("time", this.time);
    this.single!.setFloat("time", this.time);
    this.splinters = this.splinters.filter((s) => (s.age += dt) < s.life);
    for (const [i, s] of this.splinters.entries()) {
      let grown = 1;
      if (s.velocity) {
        s.velocity.y -= SPLINTERS.gravity * dt;
        s.velocity.scaleAndAddToRef(dt, s.position);
        s.angle += s.spin * dt;
        const ground = this.heightAt(s.position.x, s.position.z) + 0.04;
        if (s.position.y < ground) {
          s.position.y = ground;
          if (s.velocity.y < 0) s.velocity.y *= -SPLINTERS.bounce;
          s.velocity.x *= 0.6;
          s.velocity.z *= 0.6;
          s.spin *= 0.5;
        }
        s.size.scaleToRef(Math.min(1, (s.life - s.age) / 0.25), this.scale);
      } else {
        const back = Math.max(0, s.age - SPIKES.out - SPIKES.hold) / SPIKES.back;
        grown = Math.max(0.01, Math.min(1, s.age / SPIKES.out) * (1 - back * back));
        this.scale.set(s.size.x * Math.min(1, grown * 1.5), s.size.y * grown, s.size.z * Math.min(1, grown * 1.5));
      }
      Quaternion.RotationAxisToRef(s.axis, s.angle, this.turn);
      this.turn.multiplyToRef(s.way, this.turn);
      Matrix.ComposeToRef(this.scale, this.turn, s.position, this.matrix);
      this.matrix.copyToArray(this.matrices, i * 16);
    }
    mesh.isVisible = this.splinters.length > 0 || this.rehearsing;
    if (!this.splinters.length) return;
    mesh.thinInstanceCount = this.splinters.length;
    mesh.thinInstanceBufferUpdated("matrix");
  }

  clear() {
    this.splinters = [];
    if (this.mesh) this.mesh.isVisible = false;
  }

  dispose() {
    this.clear();
    // (Clones share their geometry with the first.)
    for (const mesh of this.made.reverse()) mesh.dispose();
    this.mesh?.dispose();
    this.material?.dispose();
    this.single?.dispose();
    this.made = [];
    this.free = [];
    this.mesh = this.lance = this.material = this.single = null;
  }
}

const scattered = () => {
  const out = new Vector3(Math.random() * 2 - 1, Math.random() * 1.6 - 0.6, Math.random() * 2 - 1);
  return out.lengthSquared() < 1e-3 ? out.set(0, 1, 0) : out.normalize();
};
const towards = (way: Vector3) => Quaternion.FromUnitVectorsToRef(UP, way, new Quaternion());

function iceMaterial(scene: Scene): ShaderMaterial {
  const material = new ShaderMaterial("frost-bolt-ice", scene, { vertex: "frostNovaShard", fragment: "iceWall" }, {
    attributes: ["position", "normal", "uv"],
    uniforms: ["world", "viewProjection", "cameraPosition", "time", "glow"],
  });
  material.setFloat("glow", 1.2);
  material.backFaceCulling = false;
  return material;
}

// Crystals pointed at both ends, flat faces; uv.y: from the tail (0) to the tip (1).
function crystals(scene: Scene, list: readonly { at: readonly [number, number, number]; radius: number; length: number; turn: number }[]): Mesh {
  const data = new VertexData();
  const [positions, normals, uvs, indices]: number[][] = [[], [], [], []];
  for (const { at, radius, length, turn } of list) {
    const lean = Quaternion.RotationAxis(new Vector3(-at[2], 0, at[0]).normalize(), turn);
    const place = (x: number, y: number, z: number) => {
      const p = new Vector3(x, y, z);
      return (turn ? p.applyRotationQuaternion(lean) : p).addInPlaceFromFloats(...at);
    };
    const tip = place(0, length * 0.5, 0);
    const tail = place(0, -length * 0.5, 0);
    const ring = Array.from({ length: 5 }, (_, i) => place(Math.cos((i / 5) * Math.PI * 2) * radius, length * 0.12, Math.sin((i / 5) * Math.PI * 2) * radius));
    const face = (a: Vector3, b: Vector3, c: Vector3, heights: [number, number, number]) => {
      const n = Vector3.Cross(b.subtract(a), c.subtract(a)).normalize();
      for (const [k, p] of [a, b, c].entries()) {
        indices.push(positions.length / 3);
        positions.push(p.x, p.y, p.z);
        normals.push(n.x, n.y, n.z);
        uvs.push(0, heights[k]);
      }
    };
    for (let i = 0; i < 5; i++) {
      const next = ring[(i + 1) % 5];
      face(ring[i], tip, next, [0.6, 1, 0.6]);
      face(ring[i], next, tail, [0.6, 0.6, 0.1]);
    }
  }
  Object.assign(data, { positions, normals, uvs, indices });
  const mesh = new Mesh("frost-bolt", scene);
  data.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}
