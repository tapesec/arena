import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import type { Rehearsal } from "./rehearsal";

// The flat shapes of a character's own effects (the blood of the Dusk Blade, the glints of the Dawn one), written
// afresh each frame: thin instances of one square, the shape chosen per instance in the fragment shader. One draw call.

Effect.ShadersStore.spriteLayerVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec4 world0;
attribute vec4 world1;
attribute vec4 world2;
attribute vec4 world3;
attribute vec4 look;
uniform mat4 viewProjection;
varying vec2 vUV;
varying vec4 vLook;
void main() {
  vUV = uv * 2.0 - 1.0;
  vLook = look;
  gl_Position = viewProjection * mat4(world0, world1, world2, world3) * vec4(position, 1.0);
}`;

// The first pictures, in which what compiles a shader is drawn once out of sight. Pictures, not updates: behind the loading
// screen the scene is drawn only now and then.
export class WarmUp {
  private left = 4;
  private last = -1;

  constructor(private scene: Scene) {}

  // True while it has to be drawn.
  get on(): boolean {
    const picture = this.scene.getFrameId();
    if (this.left > 0 && picture !== this.last) {
      this.last = picture;
      this.left--;
    }
    return this.left > 0;
  }
}

export class SpriteLayer {
  // The camera's axes this frame.
  readonly right = new Vector3(1, 0, 0);
  readonly up = new Vector3(0, 1, 0);
  readonly back = new Vector3(0, 0, -1);
  private mesh: Mesh | null = null;
  private material: ShaderMaterial | null = null;
  private readonly matrices: Float32Array;
  private readonly looks: Float32Array;
  private count = 0;

  // fragment: name of its fragment shader (varyings vUV, -1 to 1, and vLook: shape, alpha, heat, seed; uniforms color
  // and time). picture: a texture of its own, by the name of its sampler; round: its shapes all
  // stay within a circle, so the empty corners are not drawn (a sixth of what big sprites cost). blend: how it is laid
  // over the picture; on a transparent canvas (the lobby), ALPHA_PREMULTIPLIED_PORTERDUFF, its fragment giving rgb * alpha.
  private static readonly made = new WeakMap<Scene, SpriteLayer[]>();
  private rehearsing = false;

  // A rehearsal (see rehearsal.ts) of each shader the layers of a scene draw with.
  static rehearsals(scene: Scene): (() => Rehearsal)[] {
    const byShader = new Map((SpriteLayer.made.get(scene) ?? []).map((layer) => [`${layer.fragment} ${layer.picture?.name}`, layer]));
    return [...byShader.values()].map((layer) => () => layer.rehearse());
  }

  // (Its sprites are empty: nothing shows.)
  private rehearse(): Rehearsal {
    if (!this.mesh) this.make();
    const mesh = this.mesh!;
    mesh.thinInstanceCount = Math.max(1, this.count);
    this.rehearsing = true;
    return {
      meshes: [mesh],
      done: () => {
        this.rehearsing = false;
        mesh.isVisible = this.count > 0;
      },
    };
  }

  constructor(private scene: Scene, private name: string, private fragment: string, private color: Color3, private max: number, private picture?: { name: string; texture: BaseTexture; round?: boolean }, private blend = Constants.ALPHA_COMBINE) {
    this.matrices = new Float32Array(max * 16);
    this.looks = new Float32Array(max * 4);
    const made = SpriteLayer.made.get(scene) ?? [];
    made.push(this);
    SpriteLayer.made.set(scene, made);
  }

  // Drawn once out of sight: its shader is compiled before its first use (half a second on a slow computer).
  warm() {
    this.begin();
    this.facing(0, 0, -60, 0, 0.1, 0.1, 0, 0.02, 0, 0);
    this.flush(0);
  }

  begin() {
    this.count = 0;
    const camera = this.scene.activeCamera;
    if (!camera) return;
    // The rows of the camera's world matrix are its axes.
    const m = camera.getWorldMatrix().m;
    this.right.set(m[0], m[1], m[2]).normalize();
    this.up.set(m[4], m[5], m[6]).normalize();
    this.back.set(-m[8], -m[9], -m[10]).normalize();
  }

  // A sprite turned to the camera, `width` by `height`, tilted by `angle`.
  facing(shape: number, x: number, y: number, z: number, width: number, height: number, angle: number, alpha: number, heat: number, seed: number) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const { right, up } = this;
    this.write(
      shape, x, y, z, alpha, heat, seed,
      (right.x * c + up.x * s) * width, (right.y * c + up.y * s) * width, (right.z * c + up.z * s) * width,
      (up.x * c - right.x * s) * height, (up.y * c - right.y * s) * height, (up.z * c - right.z * s) * height,
    );
  }

  // A sprite drawn out from one point to another (its x along the way), turned to the camera about that line.
  along(shape: number, from: Vector3, to: Vector3, width: number, alpha: number, heat: number, seed: number) {
    const [x, y, z] = [to.x - from.x, to.y - from.y, to.z - from.z];
    const b = this.back;
    let [cx, cy, cz] = [b.y * z - b.z * y, b.z * x - b.x * z, b.x * y - b.y * x];
    const length = Math.hypot(cx, cy, cz);
    // (Seen end on.)
    if (length < 1e-4) [cx, cy, cz] = [this.right.x, this.right.y, this.right.z];
    const k = width / (length < 1e-4 ? 1 : length);
    this.write(shape, (from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2, alpha, heat, seed, x, y, z, cx * k, cy * k, cz * k);
  }

  // A sprite laid on the ground.
  flat(shape: number, x: number, y: number, z: number, size: number, angle: number, alpha: number, heat: number, seed: number) {
    const c = Math.cos(angle) * size;
    const s = Math.sin(angle) * size;
    this.write(shape, x, y, z, alpha, heat, seed, c, 0, s, -s, 0, c);
  }

  private write(shape: number, x: number, y: number, z: number, alpha: number, heat: number, seed: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    if (this.count >= this.max || alpha <= 0.01) return;
    const m = this.matrices;
    const at = this.count * 16;
    m[at] = ax;
    m[at + 1] = ay;
    m[at + 2] = az;
    m[at + 3] = 0;
    m[at + 4] = bx;
    m[at + 5] = by;
    m[at + 6] = bz;
    m[at + 7] = 0;
    m[at + 8] = 0;
    m[at + 9] = 0;
    m[at + 10] = 1;
    m[at + 11] = 0;
    m[at + 12] = x;
    m[at + 13] = y;
    m[at + 14] = z;
    m[at + 15] = 1;
    const look = this.count * 4;
    this.looks[look] = shape;
    this.looks[look + 1] = alpha;
    this.looks[look + 2] = heat;
    this.looks[look + 3] = seed;
    this.count++;
  }

  // Shows what was written since begin().
  flush(time: number) {
    if (!this.mesh && this.count) this.make();
    const mesh = this.mesh;
    if (!mesh) return;
    // (With no instance at all, the mesh itself would be drawn at the origin.)
    mesh.isVisible = this.count > 0 || this.rehearsing;
    if (!this.count) return;
    mesh.thinInstanceCount = this.count;
    mesh.thinInstanceBufferUpdated("matrix");
    mesh.thinInstanceBufferUpdated("look");
    this.material!.setFloat("time", time);
  }

  clear() {
    this.count = 0;
    if (this.mesh) this.mesh.isVisible = this.rehearsing;
  }

  dispose() {
    const made = SpriteLayer.made.get(this.scene);
    if (made?.includes(this)) made.splice(made.indexOf(this), 1);
    this.mesh?.dispose();
    this.material?.dispose();
    this.mesh = null;
    this.material = null;
  }

  private make() {
    const mesh = CreatePlane(this.name, { size: 1 }, this.scene);
    if (this.picture?.round) octagon().applyToMesh(mesh);
    const material = new ShaderMaterial(this.name, this.scene, { vertex: "spriteLayer", fragment: this.fragment }, {
      attributes: ["position", "uv", "look"],
      uniforms: ["viewProjection", "color", "time"],
      samplers: this.picture ? [this.picture.name] : [],
      needAlphaBlending: true,
    });
    material.alphaMode = this.blend;
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.zOffset = -2;
    material.setColor3("color", this.color);
    material.setFloat("time", 0);
    if (this.picture) material.setTexture(this.picture.name, this.picture.texture);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.thinInstanceSetBuffer("matrix", this.matrices, 16, false);
    mesh.thinInstanceSetBuffer("look", this.looks, 4, false);
    this.mesh = mesh;
    this.material = material;
  }
}

// The octagon round the circle a square of 1 m holds.
function octagon(): VertexData {
  const data = new VertexData();
  const corners = Array.from({ length: 8 }, (_, i) => ((i + 0.5) * Math.PI) / 4).map((a) => [Math.cos(a), Math.sin(a)].map((v) => (v * 0.5) / Math.cos(Math.PI / 8)));
  data.positions = corners.flatMap(([x, y]) => [x, y, 0]);
  data.normals = corners.flatMap(() => [0, 0, -1]);
  data.uvs = corners.flatMap(([x, y]) => [x + 0.5, y + 0.5]);
  data.indices = [1, 2, 3, 4, 5, 6].flatMap((i) => [0, i, i + 1]);
  return data;
}
