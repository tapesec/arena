import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

// The toad an Arcanist changes an enemy into (2026-12-30): squat, bulging eyes, a sulky mouth, in the colors of its camp.
// Built in code out of rounded pieces. It hops as it goes, squashed at each landing; still, it breathes and its throat
// swells as it croaks (croaks: how many times so far, for GameAudio).

const SIZE = 1.15;
const HOP = { length: 0.95, height: 0.5 };
const APPEAR = 0.22;
// Croaks (s): the first, then one every so often; how long its throat stays swollen.
const CROAK = { first: 0.35, every: 1.5, more: 1.1, swollen: 0.55 };
// By camp: skin, belly, warts and crest.
const LOOKS = [
  { skin: "#8fae3a", belly: "#ffe9a8", mark: "#f08a2c", dark: "#4c5f1c" },
  { skin: "#6f63c4", belly: "#d9ccff", mark: "#ff6fb0", dark: "#352a70" },
];

export class ToadModel {
  private body: TransformNode;
  private skin: Mesh;
  private throat: Mesh;
  private material: StandardMaterial;
  private time = Math.random() * 3;
  private age = 0;
  private hop = 0;
  croaks = 0;
  private nextCroak = CROAK.first;
  private croakAge = Infinity;
  private lastX: number;
  private lastZ: number;
  private speed = 0;

  constructor(
    scene: Scene,
    private root: TransformNode,
    camp: number,
  ) {
    const look = LOOKS[camp] ?? LOOKS[0];
    this.body = new TransformNode("toad-body", scene);
    this.body.parent = root;
    this.lastX = root.position.x;
    this.lastZ = root.position.z;
    this.material = new StandardMaterial("toad", scene);
    this.material.specularColor = new Color3(0.12, 0.12, 0.12);
    // (Readable on the night side.)
    this.material.emissiveColor = new Color3(0.3, 0.3, 0.3);
    this.skin = this.piece(scene, buildSkin(look));
    this.throat = this.piece(scene, pieces([{ at: [0, 0, 0], size: [0.58, 0.36, 0.42], hex: look.belly }]));
    this.throat.position.set(0, 0.36, 0.4);
    this.body.scaling.setAll(0.01);
  }

  private piece(scene: Scene, data: VertexData): Mesh {
    const mesh = new Mesh("toad", scene);
    data.applyToMesh(mesh);
    mesh.material = this.material;
    mesh.isPickable = false;
    mesh.parent = this.body;
    mesh.renderOutline = true;
    mesh.outlineColor = new Color3(0.08, 0.05, 0.1);
    mesh.outlineWidth = 0.02;
    return mesh;
  }

  update(dt: number) {
    this.time += dt;
    this.age += dt;
    const { x, z } = this.root.position;
    const moved = Math.hypot(x - this.lastX, z - this.lastZ);
    this.lastX = x;
    this.lastZ = z;
    this.speed += (Math.min(moved / Math.max(dt, 1e-3), 6) - this.speed) * (1 - Math.exp(-14 * dt));
    // A hop under way is finished, even once it stands still.
    const going = this.speed > 0.4;
    if (going || this.hop > 0) {
      this.hop += going ? Math.min(moved, 1) / HOP.length : dt * 3;
      if (this.hop >= 1) this.hop = going ? this.hop % 1 : 0;
    }
    const air = Math.sin(Math.PI * this.hop);
    const landed = this.hop > 0 ? Math.max(0, 1 - air * 3) : 0;
    const breath = Math.sin(this.time * 3) * 0.025;
    // Out of the puff past its size, then settled.
    const s = Math.min(1, this.age / APPEAR) - 1;
    const grow = SIZE * Math.max(0.01, 1 + 2.7 * s * s * s + 1.7 * s * s);
    const tall = 1 + 0.16 * air - 0.22 * landed + breath;
    this.body.scaling.set(grow * (2 - tall), grow * tall, grow * (2 - tall));
    this.body.position.y = HOP.height * air;
    this.body.rotation.x = this.hop > 0 ? -0.35 * Math.cos(Math.PI * this.hop) : 0;
    this.croakAge += dt;
    if (this.age >= this.nextCroak) {
      this.nextCroak = this.age + CROAK.every + Math.random() * CROAK.more;
      this.croakAge = 0;
      this.croaks++;
    }
    const swell = 1 + 0.06 * Math.sin(this.time * 5) + 0.6 * Math.sin(Math.PI * Math.min(1, this.croakAge / CROAK.swollen));
    this.throat.scaling.set(swell, swell, swell);
  }

  dispose() {
    this.skin.dispose();
    this.throat.dispose();
    this.material.dispose();
    this.body.dispose();
  }
}

interface Ball {
  at: [number, number, number];
  size: [number, number, number];
  hex: string;
  // Turn about x, y, z (radians).
  turn?: [number, number, number];
}

// Its front looks towards z; about 1 m long, 0.95 m tall.
function buildSkin(look: (typeof LOOKS)[number]): VertexData {
  const balls: Ball[] = [
    { at: [0, 0.4, -0.05], size: [0.92, 0.66, 1.0], hex: look.skin, turn: [-0.3, 0, 0] },
    { at: [0, 0.56, 0.3], size: [0.86, 0.46, 0.6], hex: look.skin },
    { at: [0, 0.3, 0.14], size: [0.74, 0.5, 0.74], hex: look.belly },
    // The mouth: a wide dark line under the snout, its corners down.
    { at: [0, 0.48, 0.4], size: [0.76, 0.055, 0.46], hex: look.dark },
  ];
  for (const side of [-1, 1]) {
    balls.push(
      { at: [side * 0.27, 0.82, 0.26], size: [0.34, 0.34, 0.34], hex: look.skin },
      { at: [side * 0.29, 0.85, 0.33], size: [0.27, 0.27, 0.26], hex: "#fff3c4" },
      { at: [side * 0.31, 0.86, 0.43], size: [0.17, 0.08, 0.1], hex: "#1a1016" },
      // Heavy lids.
      { at: [side * 0.28, 0.95, 0.3], size: [0.34, 0.13, 0.32], hex: look.mark, turn: [0.15, 0, side * -0.25] },
      { at: [side * 0.07, 0.63, 0.58], size: [0.05, 0.04, 0.04], hex: look.dark },
      // Haunches, their feet, the forelegs and theirs.
      { at: [side * 0.44, 0.26, -0.26], size: [0.38, 0.46, 0.62], hex: look.skin, turn: [0.35, side * 0.3, 0] },
      { at: [side * 0.54, 0.06, 0.02], size: [0.28, 0.12, 0.5], hex: look.mark, turn: [0, side * 0.45, 0] },
      { at: [side * 0.38, 0.2, 0.36], size: [0.18, 0.4, 0.2], hex: look.skin, turn: [0, 0, side * 0.3] },
      { at: [side * 0.44, 0.05, 0.48], size: [0.27, 0.1, 0.3], hex: look.mark, turn: [0, side * 0.35, 0] },
      // Warts.
      { at: [side * 0.2, 0.72, -0.1], size: [0.15, 0.1, 0.15], hex: look.mark },
      { at: [side * 0.32, 0.58, -0.24], size: [0.12, 0.11, 0.13], hex: look.mark },
      { at: [side * 0.12, 0.6, -0.36], size: [0.14, 0.1, 0.12], hex: look.mark },
    );
  }
  return pieces(balls);
}

// Ellipsoids in one mesh, a color each.
function pieces(balls: Ball[]): VertexData {
  const all = { positions: [] as number[], normals: [] as number[], colors: [] as number[], indices: [] as number[] };
  const ball = VertexData.CreateSphere({ diameter: 1, segments: 7 });
  const [p, n] = [new Vector3(), new Vector3()];
  for (const { at, size, hex, turn = [0, 0, 0] } of balls) {
    const color = Color3.FromHexString(hex);
    const rotation = Quaternion.RotationYawPitchRoll(turn[1], turn[0], turn[2]);
    const placed = Matrix.Compose(new Vector3(...size), rotation, new Vector3(...at));
    const turned = Matrix.Compose(new Vector3(1 / size[0], 1 / size[1], 1 / size[2]), rotation, Vector3.Zero());
    const first = all.positions.length / 3;
    for (let i = 0; i < ball.positions!.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(ball.positions![i], ball.positions![i + 1], ball.positions![i + 2], placed, p);
      Vector3.TransformNormalFromFloatsToRef(ball.normals![i], ball.normals![i + 1], ball.normals![i + 2], turned, n);
      n.normalize();
      all.positions.push(p.x, p.y, p.z);
      all.normals.push(n.x, n.y, n.z);
      all.colors.push(color.r, color.g, color.b, 1);
    }
    for (const index of ball.indices!) all.indices.push(first + index);
  }
  return Object.assign(new VertexData(), all);
}
