import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateIcoSphere } from "@babylonjs/core/Meshes/Builders/icoSphereBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";

// TRIAL (2026-12-23): the hair of the cloud people of Dawn. A few big puffs melted into one solid mass, no smoke and no
// transparency: painted in flat tones like the characters, it breathes, leans behind the moves and glows at night.

// Width of the outline (m).
const OUTLINE = 0.014;

type Point = [number, number, number];
// A puff: its middle (meters from the middle of the head: right, up, forward) and its radius.
type Puff = [...Point, number];
export interface CloudHairDef {
  // One solid mass per group, seen from its own middle.
  masses: Puff[][];
  // Under side, body and top, from dark to light.
  colors: [string, string, string];
}

Effect.ShadersStore.cloudHairVertexShader = `precision highp float;
attribute vec3 position; attribute vec3 normal;
uniform mat4 world; uniform mat4 viewProjection; uniform float time; uniform vec3 lag; uniform float base; uniform float swell; uniform float hull;
varying vec3 vN; varying float vUp; varying vec3 vW;
void main() {
  vec3 p = position;
  float breath = sin(time * 1.7 + p.x * 7.0 + p.y * 5.0) * 0.5 + sin(time * 1.1 + p.z * 8.0) * 0.5;
  p += normal * (breath * 0.018 * swell + hull);
  vec4 w = world * vec4(p, 1.0);
  float high = max(0.0, p.y - base);
  w.xyz += lag * high * (0.6 + high);
  vN = normalize(mat3(world) * normal); vUp = p.y; vW = w.xyz;
  gl_Position = viewProjection * w;
}`;
Effect.ShadersStore.cloudHairFragmentShader = `precision highp float;
uniform vec3 low; uniform vec3 body; uniform vec3 top; uniform vec3 eye; uniform vec3 light; uniform float night; uniform float hull;
varying vec3 vN; varying float vUp; varying vec3 vW;
void main() {
  if (hull > 0.0) { gl_FragColor = vec4(low * 0.3, 1.0); return; }
  vec3 n = normalize(vN);
  float lit = dot(n, light) * 0.6 + n.y * 0.4;
  vec3 c = mix(low, body, smoothstep(-0.35, -0.05, lit));
  c = mix(c, top, smoothstep(0.42, 0.62, lit));
  float rim = 1.0 - max(0.0, dot(n, normalize(eye - vW)));
  c = mix(c, top, smoothstep(0.7, 0.95, rim) * (0.25 + 0.5 * night));
  gl_FragColor = vec4(c * mix(1.0, 0.86, night), 1.0);
}`;

// One mass out of the puffs: from its middle, each direction goes as far as the farthest puff, the creases softened.
function melted(name: string, puffs: Puff[], scene: Scene): Mesh {
  const total = puffs.reduce((s, p) => s + p[3], 0);
  const middle = puffs.reduce((m, p) => m.addInPlaceFromFloats((p[0] * p[3]) / total, (p[1] * p[3]) / total, (p[2] * p[3]) / total), new Vector3());
  const mesh = CreateIcoSphere(name, { radius: 1, subdivisions: 9, flat: false, updatable: true }, scene);
  // Shared corners: smooth normals, or the outline would show through every edge.
  mesh.forceSharedVertices();
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const d = new Vector3();
  for (let i = 0; i < positions.length; i += 3) {
    d.set(positions[i], positions[i + 1], positions[i + 2]).normalize();
    let sum = 0;
    for (const [x, y, z, r] of puffs) {
      const c = new Vector3(x, y, z).subtractInPlace(middle);
      const along = Vector3.Dot(c, d);
      const inside = r * r - (c.lengthSquared() - along * along);
      if (inside > 0) sum += Math.exp(38 * (along + Math.sqrt(inside)));
    }
    const far = sum > 1 ? Math.log(sum) / 38 : 0.05;
    positions[i] = middle.x + d.x * far;
    positions[i + 1] = middle.y + d.y * far;
    positions[i + 2] = middle.z + d.z * far;
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, mesh.getIndices()!, normals);
  mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
  mesh.setVerticesData(VertexBuffer.NormalKind, normals);
  mesh.refreshBoundingInfo();
  return mesh;
}

export function mountCloudHair(scene: Scene, def: CloudHairDef, root: TransformNode, head: TransformNode, up = 0.12, scale = 1) {
  const node = new TransformNode("cloud-hair", scene);
  root.computeWorldMatrix(true);
  head.computeWorldMatrix(true);
  node.position.copyFrom(head.getAbsolutePosition()).addInPlaceFromFloats(0, up, 0);
  node.rotation.y = root.rotation.y;
  node.scaling.setAll(scale);
  node.setParent(head);
  const [low, body, top] = def.colors.map((c) => Color3.FromHexString(c));
  // The outline is the same mass, a little bigger and seen from inside: it bends and breathes with the hair, which the
  // engine's own outline does not.
  const [material, hull] = [0, OUTLINE].map((size) => {
    const made = new ShaderMaterial(size ? "cloud-hair-outline" : "cloud-hair", scene, "cloudHair", { attributes: ["position", "normal"], uniforms: ["world", "viewProjection", "time", "lag", "base", "swell", "hull", "low", "body", "top", "eye", "light", "night"] });
    made.setColor3("low", low).setColor3("body", body).setColor3("top", top).setFloat("base", -0.1).setFloat("swell", 1).setFloat("night", 0).setFloat("hull", size);
    made.setVector3("light", new Vector3(-0.5, 0.7, -0.4).normalize());
    return made;
  });
  hull.cullBackFaces = false;
  const meshes = def.masses.flatMap((puffs, i) => {
    const mesh = melted(`cloud-hair-${i}`, puffs, scene);
    const edge = mesh.clone(`cloud-hair-outline-${i}`);
    mesh.material = material;
    edge.material = hull;
    for (const m of [mesh, edge]) {
      m.parent = node;
      m.isPickable = false;
    }
    return [mesh, edge];
  });
  // It lags behind the head: a soft spring on the speed.
  const last = node.getAbsolutePosition().clone();
  const lag = new Vector3();
  const pull = new Vector3();
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.05, Math.max(0.001, scene.getEngine().getDeltaTime() / 1000));
    const at = node.getAbsolutePosition();
    const goal = last.subtract(at).scaleInPlace(0.16 / dt);
    last.copyFrom(at);
    if (goal.length() > 1.1) goal.normalize().scaleInPlace(1.1);
    pull.addInPlace(goal.subtractInPlace(lag).scaleInPlace(60 * dt)).scaleInPlace(Math.exp(-9 * dt));
    lag.addInPlace(pull.scale(dt));
    for (const m of [material, hull]) {
      m.setFloat("time", performance.now() / 1000).setVector3("lag", lag);
      if (scene.activeCamera) m.setVector3("eye", scene.activeCamera.globalPosition);
    }
  });
  return {
    node,
    meshes,
    setNight: (v: number) => material.setFloat("night", v),
    dispose: () => {
      observer?.remove();
      node.dispose(false, false);
      material.dispose();
      hull.dispose();
    },
  };
}

// Three first tries, in the size of a chunky head (hair wider than the shoulders).
export const CLOUD_HAIR_TRIALS: Record<string, CloudHairDef> = {
  round: { masses: [[[0, 0.2, -0.1, 0.27], [0.24, 0.12, -0.08, 0.2], [-0.24, 0.12, -0.08, 0.2], [0.15, 0.32, -0.1, 0.19], [-0.15, 0.33, -0.06, 0.19], [0, 0.12, -0.3, 0.24], [0.2, -0.05, -0.2, 0.17], [-0.2, -0.05, -0.2, 0.17], [0, 0.34, 0.06, 0.16]]], colors: ["#e58fa0", "#ffd0bd", "#fff6e6"] },
  storm: { masses: [[[0, 0.24, -0.08, 0.28], [0.28, 0.2, -0.1, 0.22], [-0.28, 0.2, -0.1, 0.22], [0.16, 0.42, -0.14, 0.21], [-0.14, 0.44, -0.1, 0.22], [0, 0.2, -0.36, 0.26], [0.26, -0.02, -0.22, 0.18], [-0.26, -0.02, -0.22, 0.18]], [[0, -0.16, 0.17, 0.13], [0.11, -0.12, 0.13, 0.1], [-0.11, -0.12, 0.13, 0.1], [0, -0.3, 0.17, 0.1]]], colors: ["#d98a3a", "#ffc65c", "#fff0b0"] },
  spiral: { masses: [[[0, 0.16, -0.08, 0.28], [0.22, 0.08, -0.12, 0.19], [-0.22, 0.08, -0.12, 0.19], [0, 0.06, -0.28, 0.2], [0.1, 0.28, 0, 0.19], [-0.12, 0.28, -0.12, 0.2]], [[0.08, 0.5, -0.1, 0.17], [-0.09, 0.52, -0.06, 0.16], [0, 0.5, -0.2, 0.15]], [[-0.04, 0.7, -0.1, 0.13], [0.06, 0.72, -0.14, 0.11]], [[0.04, 0.88, -0.16, 0.085], [0.09, 0.96, -0.2, 0.055]]], colors: ["#8a5bd0", "#c79bf2", "#ffd9ee"] },
};
