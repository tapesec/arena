import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import "./fxMarks";

// The light wake of the umbrella thrown flat like a saw: one ribbon lying level along the way it came, as wide as the
// disc at its head, narrowing; the two edges its teeth cut in the air, a few thin lines between them.

const POINTS = 14;
// Between two points kept (m): the wake is as long as they reach.
const EVERY = 0.28;

Effect.ShadersStore.sawTrailFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform float alpha;
void main() {
  float across = abs(vUV.x * 2.0 - 1.0);
  float along = 1.0 - vUV.y;
  float edge = step(0.86, across);
  float lines = step(0.8, abs(sin(vUV.x * 21.0))) * step(across, 0.8);
  vec3 tone = mix(vec3(1.0, 0.62, 0.2), vec3(1.0, 0.95, 0.8), edge);
  float a = (edge * 0.75 + lines * 0.28 + 0.07) * along * along * alpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(tone, a);
}`;

export class SawTrail {
  private mesh: Mesh;
  private points: { x: number; y: number; z: number }[] = [];
  private readonly positions = new Float32Array(POINTS * 6);

  get meshes(): Mesh[] {
    return [this.mesh];
  }

  constructor(scene: Scene, private width: number) {
    this.mesh = new Mesh("saw-trail", scene);
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < POINTS; i++) {
      uvs.push(0, i / (POINTS - 1), 1, i / (POINTS - 1));
      if (i) indices.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
    }
    const data = new VertexData();
    Object.assign(data, { positions: this.positions, uvs, indices });
    data.applyToMesh(this.mesh, true);
    const material = new ShaderMaterial("saw-trail", scene, { vertex: "fxMark", fragment: "sawTrail" }, { attributes: ["position", "uv"], uniforms: ["worldViewProjection", "alpha"], needAlphaBlending: true });
    material.disableDepthWrite = true;
    material.backFaceCulling = false;
    material.setFloat("alpha", 1);
    this.mesh.material = material;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
  }

  // How far behind the disc it reaches (m).
  get length(): number {
    return this.points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - this.points[i].x, p.z - this.points[i].z), 0);
  }

  // The disc is there now. (The first point follows it; the next ones stay where it was.)
  move(at: Vector3) {
    const { points } = this;
    if (!points.length) points.push({ x: at.x, y: at.y, z: at.z }, { x: at.x, y: at.y, z: at.z });
    // (Several in a long frame: the wake is as long on a slow machine.)
    for (;;) {
      const last = points[1];
      const gap = Math.hypot(at.x - last.x, at.z - last.z);
      if (gap < EVERY) break;
      const share = EVERY / gap;
      points.splice(1, 0, { x: last.x + (at.x - last.x) * share, y: last.y + (at.y - last.y) * share, z: last.z + (at.z - last.z) * share });
    }
    Object.assign(points[0], { x: at.x, y: at.y, z: at.z });
    if (points.length > POINTS) points.length = POINTS;
    for (let i = 0; i < POINTS; i++) {
      const p = points[Math.min(i, points.length - 1)];
      const a = points[Math.max(0, Math.min(i, points.length - 1) - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      const far = Math.hypot(b.x - a.x, b.z - a.z);
      const half = far > 1e-4 ? (this.width / 2) * (1 - (0.55 * i) / (POINTS - 1)) : 0;
      const [nx, nz] = far > 1e-4 ? [((b.z - a.z) / far) * half, (-(b.x - a.x) / far) * half] : [0, 0];
      this.positions.set([p.x + nx, p.y, p.z + nz, p.x - nx, p.y, p.z - nz], i * 6);
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.positions);
  }

  dispose() {
    this.mesh.dispose(false, true);
  }
}
