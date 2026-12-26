import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";

// Flames of the decors that burn (MapObject.flame, as the braziers of the 3v3 arena): a small volume shaped as a
// drop, standing exactly on its foot, that the shader brings to life. Its vertices sway, swell in waves that rise and
// are cut into tongues; its tones go from the color of the fire on its edges to a pale heart where it faces the
// camera, with clean steps to match the painted look of the decors. Opaque: one draw per flame, no sorting.

Effect.ShadersStore.mapFlameVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
uniform float time;
varying float vHeight;
varying float vFacing;
varying float vFlicker;
void main() {
  float y = uv.y;
  // Each flame moves on its own: its place in the world sets it apart.
  float seed = fract((world[3].x * 12.9898 + world[3].z * 78.233) * 0.137);
  float t = time + seed * 40.0;
  float around = uv.x * 6.2831853;
  vec3 p = position;
  // Waves that rise along the flame swell it, and tongues turn around it; both grow towards the tip.
  float wave = sin(y * 10.0 - t * 7.0) * 0.16 + sin(y * 17.0 - t * 11.0 + 1.3) * 0.08;
  float tongues = sin(around * 3.0 + y * 8.0 - t * 5.0) * 0.2 + sin(around * 5.0 - y * 6.0 + t * 3.4) * 0.1;
  p.xz *= 1.0 + (wave + tongues) * (0.25 + y);
  // The whole flame sways, its tip the most, and stretches now and then.
  float bend = y * y;
  p.x += (sin(t * 2.3 + y * 3.0) * 0.16 + sin(t * 4.1 + y * 6.0 + 1.7) * 0.07) * bend;
  p.z += (sin(t * 1.9 + y * 3.4 + 2.1) * 0.16 + sin(t * 3.6 + y * 5.0) * 0.07) * bend;
  p.y *= 1.0 + sin(t * 5.3) * 0.06 + sin(t * 8.9 + 0.7) * 0.04;
  vec4 at = world * vec4(p, 1.0);
  vec3 outwards = normalize(mat3(world) * normal);
  vHeight = y;
  vFacing = abs(dot(outwards, normalize(cameraPosition - at.xyz)));
  vFlicker = wave + tongues * 0.5;
  gl_Position = viewProjection * at;
}`;

Effect.ShadersStore.mapFlameFragmentShader = `
precision highp float;
varying float vHeight;
varying float vFacing;
varying float vFlicker;
uniform vec3 color;
void main() {
  // Hot where the flame faces the camera and near its foot, cooler on its edges and towards its tip.
  float heat = vFacing * 0.95 - vHeight * 0.55 + vFlicker * 0.5 + 0.12;
  float middle = smoothstep(0.34, 0.4, heat);
  float heart = smoothstep(0.62, 0.68, heat);
  vec3 tone = mix(color * 0.88, mix(color, vec3(1.0), 0.4), middle);
  tone = mix(tone, mix(color, vec3(1.0), 0.82), heart);
  gl_FragColor = vec4(tone, 1.0);
}`;

export interface FlameSpot {
  x: number;
  y: number;
  z: number;
  // Color "#rrggbb" and width of the flame (m); it is 1.7 times as tall.
  color: string;
  size: number;
}

export const TALL = 1.7;
const SIDES = 14;
const RINGS = 14;

// The drop, 1 wide and TALL high, its foot at the origin: round near the foot, drawn out to a point.
export function dropShape(): VertexData {
  const radius = (y: number) => Math.pow(y + 0.04, 0.5) * Math.pow(1 - y, 1.15);
  let widest = 0;
  for (let i = 0; i <= 100; i++) widest = Math.max(widest, radius(i / 100));
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let ring = 0; ring <= RINGS; ring++) {
    const y = ring / RINGS;
    const r = ring === 0 ? 0 : (radius(y) / widest) * 0.5;
    for (let side = 0; side <= SIDES; side++) {
      const angle = (side / SIDES) * Math.PI * 2;
      positions.push(Math.cos(angle) * r, y * TALL, Math.sin(angle) * r);
      normals.push(Math.cos(angle), 0.25, Math.sin(angle));
      uvs.push(side / SIDES, y);
    }
  }
  const row = SIDES + 1;
  for (let ring = 0; ring < RINGS; ring++) {
    for (let side = 0; side < SIDES; side++) {
      const a = ring * row + side;
      indices.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  return data;
}

export class Flames {
  private time = 0;
  private materials = new Map<string, ShaderMaterial>();
  private flames = new Map<string, Mesh>();
  private shape: VertexData | null = null;
  readonly spots = new Map<string, FlameSpot>();

  constructor(private scene: Scene) {}

  // The flame of this decor, its foot at the spot (replaces the one it had).
  set(id: string, spot: FlameSpot) {
    this.remove(id);
    let material = this.materials.get(spot.color);
    if (!material) {
      material = new ShaderMaterial(`map-flame-${spot.color}`, this.scene, "mapFlame", { attributes: ["position", "normal", "uv"], uniforms: ["world", "viewProjection", "cameraPosition", "color", "time"] });
      // Seen from any side, and from inside where a tongue folds over.
      material.backFaceCulling = false;
      material.setColor3("color", Color3.FromHexString(spot.color));
      material.setFloat("time", this.time);
      this.materials.set(spot.color, material);
    }
    this.shape ??= dropShape();
    const flame = new Mesh(`flame-${id}`, this.scene);
    this.shape.applyToMesh(flame);
    flame.material = material;
    flame.isPickable = false;
    // The shader moves the vertices well outside the still shape.
    flame.alwaysSelectAsActiveMesh = true;
    flame.scaling.setAll(spot.size);
    flame.position.set(spot.x, spot.y, spot.z);
    this.flames.set(id, flame);
    this.spots.set(id, spot);
  }

  remove(id: string) {
    this.flames.get(id)?.dispose();
    this.flames.delete(id);
    this.spots.delete(id);
  }

  setEnabled(id: string, enabled: boolean) {
    this.flames.get(id)?.setEnabled(enabled);
  }

  update(dt: number) {
    if (!this.flames.size) return;
    this.time += dt;
    for (const material of this.materials.values()) material.setFloat("time", this.time);
  }

  dispose() {
    for (const flame of this.flames.values()) flame.dispose();
    for (const material of this.materials.values()) material.dispose();
    this.flames.clear();
    this.spots.clear();
    this.materials.clear();
  }
}
