import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { getAbility, idolOf } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import type { SpellLight } from "./spellLights";

// The Guardian's idol (2026-12-29): a squat totem that makes faces at the enemy: bulging eyes, a wide grin and its
// tongue out, on a carved post, in the colors of its camp. Drawn in code, in flat facets. It shoots out of the ground,
// rocks from side to side as if it laughed, jolts at each blow and bursts at the end; its face turns to whoever watches, so that everyone
// sees it; rings closing in on it show how far
// its spell reaches.

const RADIUS = idolOf(getAbility("idol"))?.radius ?? 6;
const PALETTES = ["pretre", "arcaniste"];
const GLOWS = [new Color3(1, 0.72, 0.25), new Color3(0.68, 0.34, 1)];
const HEIGHT = 2.6;
const APPEAR = 0.32;
const JOLT = 0.28;
const LOOKS = [
  { post: "#a8713f", dark: "#5d3920", face: "#f0c35a", crest: "#e8553d", trim: "#fff3d6" },
  { post: "#8069ad", dark: "#48356e", face: "#b98cf5", crest: "#ff5fa2", trim: "#f4ecff" },
];

Effect.ShadersStore.idolCallFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float time;
uniform float alpha;
void main() {
  float r = length(vUV * 2.0 - 1.0);
  if (r > 1.0) discard;
  float rim = smoothstep(0.965, 0.975, r) * (1.0 - smoothstep(0.99, 1.0, r));
  // Rings closing in on the idol.
  float t = fract(r * 2.0 + time * 0.9);
  float ring = step(0.9, t) * smoothstep(0.12, 0.3, r);
  float a = max(rim * 0.75, ring * 0.4) * alpha;
  gl_FragColor = vec4(mix(color, vec3(1.0), 0.25), a);
}`;

export class IdolModel {
  private body: TransformNode;
  private mesh: Mesh;
  private call: Mesh;
  private time = 0;
  private hits = -1;
  private joltAt = -Infinity;
  private joltSide = 1;
  private alive = true;
  private disposed = false;

  constructor(
    private scene: Scene,
    private root: TransformNode,
    private bolts: BoltFx,
    private camp: number,
  ) {
    this.body = new TransformNode("idol-body", scene);
    this.body.parent = root;
    this.mesh = buildIdol(scene, camp);
    this.mesh.parent = this.body;
    this.body.scaling.setAll(0.01);
    this.call = CreateGround("idol-call", { width: RADIUS * 2, height: RADIUS * 2 }, scene);
    const material = new ShaderMaterial("idol-call", scene, { vertex: "fxMark", fragment: "idolCall" }, { attributes: ["position", "uv"], uniforms: ["worldViewProjection", "color", "time", "alpha"], needAlphaBlending: true });
    material.alphaMode = Constants.ALPHA_COMBINE;
    material.disableDepthWrite = true;
    material.backFaceCulling = false;
    material.zOffset = -2;
    material.setColor3("color", GLOWS[camp] ?? GLOWS[0]);
    material.setFloat("alpha", 0);
    this.call.material = material;
    this.call.isPickable = false;
    this.call.parent = root;
    this.call.position.y = 0.05;
  }

  // hits: how many blows it still takes.
  update(dt: number, alive: boolean, hits: number) {
    if (this.disposed) return;
    if (this.alive && !alive) this.burst();
    this.alive = alive;
    if (!alive) return;
    if (this.time === 0) this.bolts.burst(PALETTES[this.camp] ?? PALETTES[0], this.at(0.3), Vector3.Up(), 0.9);
    this.time += dt;
    if (this.hits >= 0 && hits < this.hits) {
      this.joltAt = this.time;
      this.joltSide = -this.joltSide;
    }
    this.hits = hits;
    // Out of the ground past its height, then settled.
    const s = Math.min(1, this.time / APPEAR) - 1;
    const grow = 1 + 2.7 * s * s * s + 1.7 * s * s;
    // Laughing: it rocks on its base, squashed at each side.
    const rock = Math.sin(this.time * 7);
    const squash = 1 + Math.abs(rock) * 0.06 - 0.03;
    const jolt = Math.max(0, 1 - (this.time - this.joltAt) / JOLT);
    this.body.scaling.set((2 - squash) * (1 + jolt * 0.12), Math.max(0.01, grow * squash * (1 - jolt * 0.14)), (2 - squash) * (1 + jolt * 0.12));
    const camera = this.scene.activeCamera?.globalPosition;
    const from = this.root.getAbsolutePosition();
    const yaw = camera ? Math.atan2(camera.x - from.x, camera.z - from.z) - this.root.rotation.y : 0;
    this.body.rotation.set(-0.16 + Math.sin(this.time * 3.5) * 0.04, yaw, rock * 0.1 + this.joltSide * jolt * 0.3);
    this.body.position.y = Math.abs(rock) * 0.05;
    const call = this.call.material as ShaderMaterial;
    call.setFloat("time", this.time);
    call.setFloat("alpha", Math.min(1, this.time / 0.25));
  }

  private at(height: number): Vector3 {
    return this.root.getAbsolutePosition().add(new Vector3(0, height, 0));
  }

  lights(out: SpellLight[]) {
    if (!this.alive || this.disposed) return;
    const p = this.root.getAbsolutePosition();
    out.push({ x: p.x, y: p.y + 1.2, z: p.z, radius: 3.5, intensity: 0.45 + 0.6 * Math.max(0, 1 - this.time / 0.5), color: GLOWS[this.camp] ?? GLOWS[0] });
  }

  private burst() {
    const palette = PALETTES[this.camp] ?? PALETTES[0];
    this.bolts.burst(palette, this.at(1.4), Vector3.Up(), 1.2);
    this.bolts.burst(palette, this.at(0.5), Vector3.Up(), 0.8);
    this.mesh.setEnabled(false);
    this.call.setEnabled(false);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.dispose(false, true);
    this.call.dispose(false, true);
    this.body.dispose();
  }
}

// Flat convex pieces in one mesh, a color each; its face looks towards z, the front of the unit.
function buildIdol(scene: Scene, camp: number): Mesh {
  const look = LOOKS[camp] ?? LOOKS[0];
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  // Two rings of points (bottom, top) of a prism: its sides and its two ends.
  const prism = (bottom: Vector3[], top: Vector3[], hex: string) => {
    const color = Color3.FromHexString(hex);
    const center = [...bottom, ...top].reduce((sum, p) => sum.add(p), Vector3.Zero()).scale(1 / (bottom.length * 2));
    const face = (points: Vector3[]) => {
      for (let i = 1; i < points.length - 1; i++) {
        let [a, b, c] = [points[0], points[i], points[i + 1]];
        let n = Vector3.Cross(a.subtract(b), c.subtract(b));
        if (Vector3.Dot(n, a.add(b).add(c).scale(1 / 3).subtract(center)) < 0) {
          [b, c] = [c, b];
          n = n.scale(-1);
        }
        if (n.lengthSquared() < 1e-12) continue;
        n.normalize();
        for (const p of [a, b, c]) {
          positions.push(p.x, p.y, p.z);
          normals.push(n.x, n.y, n.z);
          colors.push(color.r, color.g, color.b, 1);
          indices.push(indices.length);
        }
      }
    };
    bottom.forEach((p, i) => {
      const j = (i + 1) % bottom.length;
      face([p, bottom[j], top[j], top[i]]);
    });
    face(bottom);
    face(top);
  };
  const drum = (y0: number, y1: number, r0: number, r1: number, hex: string, sides = 8) => {
    const ring = (y: number, r: number) => Array.from({ length: sides }, (_, i) => new Vector3(Math.sin(((i + 0.5) / sides) * Math.PI * 2) * r, y, Math.cos(((i + 0.5) / sides) * Math.PI * 2) * r));
    prism(ring(y0, r0), ring(y1, r1), hex);
  };
  // A block, tilted (radians, about z), its top narrower or wider.
  const block = (at: [number, number, number], size: [number, number, number], hex: string, tilt = 0, taper = 1) => {
    const turn = Matrix.RotationZ(tilt);
    const ring = (y: number, k: number) =>
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) =>
        Vector3.TransformCoordinates(new Vector3((x * size[0] * k) / 2, y, (z * size[2] * k) / 2), turn).add(new Vector3(...at)),
      );
    prism(ring(-size[1] / 2, 1), ring(size[1] / 2, taper), hex);
  };
  // The post, on a foot, with a collar.
  drum(-0.2, 0.16, 0.52, 0.46, look.dark);
  drum(0.16, 0.66, 0.34, 0.38, look.post);
  drum(0.66, 0.78, 0.5, 0.5, look.trim);
  // The head: too big for it.
  drum(0.78, 1.2, 0.52, 0.66, look.face);
  drum(1.2, 1.72, 0.66, 0.54, look.face);
  drum(1.72, 1.84, 0.6, 0.6, look.dark);
  // Bulging eyes looking apart, under raised brows.
  for (const side of [-1, 1]) {
    block([side * 0.25, 1.45, 0.58], [0.32, 0.32, 0.18], look.trim, side * 0.12, 0.85);
    block([side * 0.29, 1.43 + side * 0.04, 0.68], [0.13, 0.15, 0.08], "#1a1016");
    block([side * 0.27, 1.68 + side * 0.03, 0.6], [0.42, 0.09, 0.16], look.dark, side * 0.35);
    // Ears held wide, horns.
    block([side * 0.76, 1.3, 0], [0.34, 0.42, 0.12], look.crest, side * -0.5, 0.45);
    block([side * 0.42, 2.0, 0], [0.18, 0.46, 0.18], look.trim, side * -0.45, 0.2);
  }
  block([0, 1.27, 0.68], [0.16, 0.2, 0.2], look.crest, 0, 0.6);
  // The grin, its teeth, its tongue hanging out.
  block([0, 1.02, 0.57], [0.74, 0.24, 0.12], "#3a0f1a", 0, 1.1);
  for (const x of [-0.26, -0.09, 0.09, 0.26]) block([x, 1.1, 0.64], [0.13, 0.1, 0.05], look.trim);
  block([0.05, 0.85, 0.7], [0.26, 0.36, 0.1], "#ff5a72", 0.12, 0.95);
  // The crest.
  for (const [x, h] of [[-0.16, 0.34], [0, 0.5], [0.16, 0.34]] as const) block([x, 1.84 + h / 2, -0.05], [0.15, h, 0.1], look.crest, -x * 1.6, 0.35);

  const mesh = new Mesh("idol", scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.colors = colors;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.scaling.setAll(HEIGHT / 2.34);
  const material = new StandardMaterial("idol", scene);
  material.specularColor = Color3.Black();
  // (Its colors stay readable on the night side.)
  material.emissiveColor = new Color3(0.38, 0.38, 0.38);
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}
