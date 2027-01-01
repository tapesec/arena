import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import type { Rehearsal } from "./rehearsal";

// Flat marks of the spells drawn in the style of the casters' bolt (direction-artistique-sorts.md): a square of 1 m
// (laid on the ground, or turned upright by its user), drawn by a small shader of its own, added to what is under it
// (light), without writing depth. Each mark has its own material (its own values) sharing the compiled shader; marks
// are pooled by kind.

Effect.ShadersStore.fxMarkVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vUV;
void main() {
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;
// Ring widening from the centre: life from 0 to 1; a pale heart in the band, its edge of the color edge.
Effect.ShadersStore.fxRingFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform vec3 edge;
uniform float life;
uniform float alpha;
void main() {
  float r = length(vUV * 2.0 - 1.0);
  float radius = 0.25 + 0.7 * sqrt(life);
  float d = abs(r - radius);
  float width = 0.07 * (1.0 - life * 0.5);
  float band = 1.0 - smoothstep(0.0, width, d);
  float core = 1.0 - smoothstep(0.0, width * 0.3, d);
  vec3 rgb = mix(edge, mix(color, vec3(1.0), 0.6), core) * band;
  float fade = (1.0 - life) * (1.0 - life);
  gl_FragColor = vec4(rgb * fade * alpha, 1.0);
}`;

// Uniforms a mark may set (the shaders ignore those they do not declare).
const UNIFORMS = ["worldViewProjection", "color", "edge", "time", "alpha", "progress", "light", "life", "wave", "pulse", "reach"];
const FLOATS = ["alpha", "progress", "light", "life", "wave", "pulse", "reach"];

// Kinds painted over what is under them instead of added to it (an ink with dark edges reads on bright sand).
export const SOLID_MARKS = new Set<string>();

export interface FxMark {
  kind: string;
  mesh: Mesh;
  material: ShaderMaterial;
}

export class FxMarks {
  private free = new Map<string, FxMark[]>();
  private bases = new Map<string, ShaderMaterial>();
  private materials = new Set<ShaderMaterial>();

  constructor(private scene: Scene) {}

  // A mark of this kind (the name of its fragment shader in Effect.ShadersStore, without "FragmentShader"), shown,
  // laid flat at the origin, its values reset (alpha 1, the others 0), in color (edge: color too unless given).
  take(kind: string, color: Color3, edge: Color3 = color): FxMark {
    let mark = this.free.get(kind)?.pop();
    if (!mark) {
      let base = this.bases.get(kind);
      if (!base) {
        base = new ShaderMaterial(`fx-${kind}`, this.scene, { vertex: "fxMark", fragment: kind }, { attributes: ["position", "uv"], uniforms: UNIFORMS, needAlphaBlending: true });
        base.alphaMode = SOLID_MARKS.has(kind) ? Constants.ALPHA_COMBINE : Constants.ALPHA_ADD;
        base.disableDepthWrite = true;
        base.backFaceCulling = false;
        base.zOffset = -2;
        this.bases.set(kind, base);
      }
      const material = base.clone(`fx-${kind}`) as ShaderMaterial;
      const mesh = CreateGround(`fx-${kind}`, { width: 1, height: 1 }, this.scene);
      mesh.material = material;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      this.materials.add(material);
      mark = { kind, mesh, material };
    }
    mark.mesh.setEnabled(true);
    mark.mesh.rotationQuaternion = null;
    mark.mesh.rotation.set(0, 0, 0);
    mark.mesh.scaling.setAll(1);
    mark.material.setColor3("color", color);
    mark.material.setColor3("edge", edge);
    for (const name of FLOATS) mark.material.setFloat(name, name === "alpha" ? 1 : 0);
    return mark;
  }

  rehearse(kind: string): Rehearsal {
    const mark = this.take(kind, Color3.Black());
    return { meshes: [mark.mesh], done: () => this.give(mark) };
  }

  give(mark: FxMark) {
    mark.mesh.setEnabled(false);
    const list = this.free.get(mark.kind) ?? [];
    if (!list.includes(mark)) list.push(mark);
    this.free.set(mark.kind, list);
  }

  // The time of every mark's shader (for their shimmer).
  setTime(time: number) {
    for (const material of this.materials) material.setFloat("time", time);
  }

  // Marks still out are disposed by their users giving them back first (see the users' clear()).
  dispose() {
    for (const list of this.free.values()) for (const mark of list) mark.mesh.dispose();
    for (const material of this.materials) material.dispose();
    for (const base of this.bases.values()) base.dispose();
    this.free.clear();
    this.materials.clear();
    this.bases.clear();
  }
}
