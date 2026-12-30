import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";

// What a player sees while aiming the Ice Wall (2026-12-28), and nobody else: its footprint lit on the ground where it
// would rise, and a line curving over from the Arcanist's hands to its middle. Both are laid over the picture rather
// than added to it, with a dark rim, so that they stay readable on the pale sand in daylight.

Effect.ShadersStore.wallAimZoneFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec2 size;
uniform vec2 zone;
uniform float time;
// 1: the Guardian's Rift, warm, its light running from one end to the other.
uniform float rift;
// 1: a disc (a mirror of the Mirage).
uniform float disc;
// 1: it cannot go there (red).
uniform float refused;
void main() {
  // Meters from the edge of the zone (below 0: inside), the square being a little larger than it.
  vec2 at = (vUV - 0.5) * size;
  vec2 q = abs(at) - zone * 0.5;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  d = mix(d, length(at) - zone.x * 0.5, disc);
  float rim = 1.0 - smoothstep(0.05, 0.09, abs(d));
  float inside = 1.0 - smoothstep(-0.02, 0.02, d);
  float halo = (1.0 - smoothstep(0.0, 0.5, d)) * (1.0 - inside);
  float pulse = 0.5 + 0.5 * sin(time * 5.0);
  // Light running from the middle to both ends, as the wall will.
  float run = smoothstep(0.75, 1.0, fract(mix(abs(at.x), at.x, rift) * 0.3 - time * 0.9));
  vec3 rgb = mix(mix(vec3(0.05, 0.2, 0.55), vec3(0.4, 0.14, 0.02), rift), mix(vec3(0.35, 0.78, 1.0), vec3(1.0, 0.66, 0.24), rift), inside);
  rgb = mix(rgb, vec3(0.93, 0.99, 1.0), max(rim, run * inside * 0.6));
  rgb = mix(rgb, vec3(0.95, 0.12, 0.08) * (0.55 + 0.6 * rim), refused);
  float alpha = max(rim, max(inside * (0.5 + 0.15 * pulse), halo * 0.55));
  gl_FragColor = vec4(rgb, alpha);
}`;

Effect.ShadersStore.wallAimArcVertexShader = `
precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
uniform vec3 from;
uniform vec3 to;
uniform float height;
varying float vAlong;
varying float vSide;
void main() {
  // position.x: along the line (0 at the hands, 1 on the ground); position.y: its side (-1 or 1).
  float t = position.x;
  vec3 p = mix(from, to, t);
  p.y += height * 4.0 * t * (1.0 - t);
  vec3 ahead = to - from;
  ahead.y += height * 4.0 * (1.0 - 2.0 * t);
  // Turned to the camera all along.
  p += normalize(cross(ahead, cameraPosition - p)) * position.y * 0.11;
  vAlong = t;
  vSide = position.y;
  gl_Position = viewProjection * vec4(p, 1.0);
}`;
Effect.ShadersStore.wallAimArcFragmentShader = `
precision highp float;
varying float vAlong;
varying float vSide;
uniform float time;
uniform float reach;
uniform float warm;
void main() {
  float across = abs(vSide);
  float core = 1.0 - smoothstep(0.45, 0.6, across);
  // Dashes of light flowing towards the ground.
  float dash = smoothstep(0.35, 0.5, abs(fract(vAlong * reach / 1.1 - time * 1.6) - 0.5) * 2.0);
  vec3 rgb = mix(mix(vec3(0.05, 0.2, 0.55), vec3(0.4, 0.14, 0.02), warm), mix(mix(vec3(0.35, 0.78, 1.0), vec3(1.0, 0.66, 0.24), warm), vec3(1.0), dash), core);
  float alpha = mix(0.5, 0.95, core) * (1.0 - smoothstep(0.85, 1.0, across)) * smoothstep(0.0, 0.12, vAlong);
  gl_FragColor = vec4(rgb, alpha);
}`;

// The square drawn goes this far (m) beyond the zone, for its halo.
const MARGIN = 0.6;
// Height of the hands (m), and of the curve's top above the straight line: at least, and per meter of distance.
const HANDS = 1.3;
const ARC = { least: 0.7, perMeter: 0.16 };
const SEGMENTS = 32;

export interface WallAim {
  // The caster's feet, and the middle of the wall on the ground.
  from: Vector3;
  at: Vector3;
  // Radians, like facing: the wall stands across it.
  angle: number;
  length: number;
  thickness: number;
  // The Guardian's Rift, or the Dawn Blade's umbrella thrown: on the ground from the feet, no line curving over.
  rift: boolean;
  // A mirror of the Mirage: a warm disc as wide as `length`, the line curving over to it.
  disc: boolean;
  // It would be refused there.
  refused: boolean;
}

export class WallAimFx {
  private zone: Mesh | null = null;
  private arc: Mesh | null = null;
  private readonly hands = new Vector3();

  constructor(private scene: Scene) {}

  // null hides it.
  show(aim: WallAim | null, time: number) {
    if (!aim) {
      this.zone?.setEnabled(false);
      this.arc?.setEnabled(false);
      return;
    }
    const zone = (this.zone ??= this.buildZone());
    const arc = (this.arc ??= this.buildArc());
    zone.setEnabled(true);
    arc.setEnabled(!aim.rift);
    const width = aim.length + 2 * MARGIN;
    const depth = aim.thickness + 2 * MARGIN;
    zone.position.set(aim.at.x, aim.at.y + 0.05, aim.at.z);
    // The square's local x runs along the wall.
    zone.rotation.y = aim.angle;
    zone.scaling.set(width, 1, depth);
    const ground = zone.material as ShaderMaterial;
    ground.setVector2("size", { x: width, y: depth });
    ground.setVector2("zone", { x: aim.length, y: aim.thickness });
    ground.setFloat("time", time);
    ground.setFloat("rift", aim.rift || aim.disc ? 1 : 0);
    ground.setFloat("disc", aim.disc ? 1 : 0);
    ground.setFloat("refused", aim.refused ? 1 : 0);
    const reach = Math.hypot(aim.at.x - aim.from.x, aim.at.z - aim.from.z);
    const line = arc.material as ShaderMaterial;
    line.setVector3("from", this.hands.set(aim.from.x, aim.from.y + HANDS, aim.from.z));
    line.setVector3("to", zone.position);
    line.setFloat("height", ARC.least + ARC.perMeter * reach);
    line.setFloat("reach", reach);
    line.setFloat("time", time);
    line.setFloat("warm", aim.disc ? 1 : 0);
  }

  private buildZone(): Mesh {
    const material = this.material("wall-aim-zone", { vertex: "fxMark", fragment: "wallAimZone" }, ["position", "uv"], ["worldViewProjection", "size", "zone", "time", "rift", "disc", "refused"]);
    material.zOffset = -2;
    return this.dress(CreateGround("wall-aim-zone", { width: 1, height: 1 }, this.scene), material);
  }

  private buildArc(): Mesh {
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= SEGMENTS; i++) {
      positions.push(i / SEGMENTS, -1, 0, i / SEGMENTS, 1, 0);
      if (i < SEGMENTS) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const mesh = new Mesh("wall-aim-arc", this.scene);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.applyToMesh(mesh);
    return this.dress(mesh, this.material("wall-aim-arc", { vertex: "wallAimArc", fragment: "wallAimArc" }, ["position"], ["viewProjection", "cameraPosition", "from", "to", "height", "reach", "time", "warm"]));
  }

  private material(name: string, shaders: { vertex: string; fragment: string }, attributes: string[], uniforms: string[]): ShaderMaterial {
    const material = new ShaderMaterial(name, this.scene, shaders, { attributes, uniforms, needAlphaBlending: true });
    material.alphaMode = Constants.ALPHA_COMBINE;
    material.disableDepthWrite = true;
    material.backFaceCulling = false;
    return material;
  }

  private dress(mesh: Mesh, material: ShaderMaterial): Mesh {
    mesh.material = material;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    return mesh;
  }

  dispose() {
    for (const mesh of [this.zone, this.arc]) mesh?.dispose(false, true);
    this.zone = this.arc = null;
  }
}
