import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import { SpriteLayer } from "./spriteLayer";
import type { Rehearsal } from "./rehearsal";

// The spectres of Tolla's Dread (the designer, 2026-12-30: two of them whirling round the target, shrieking, instead of a skull
// above its head): a gaunt face under a hood, its mouth torn open, and a long shroud that follows its very path, torn into
// strips at its end. All the shrouds are one mesh, all the faces another: two draw calls.

// look: shape (0: a face), alpha, heat (how wide it screams), seed.
Effect.ShadersStore.spectreFaceFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
uniform float time;
const vec3 NIGHT = vec3(0.09, 0.04, 0.16);
const vec3 GLOW = vec3(0.56, 0.34, 1.0);
float egg(vec2 p, float low, float high) { return length(p * vec2(1.0, p.y > 0.0 ? high : low)); }
void main() {
  vec2 p = vUV;
  float scream = vLook.z;
  // The whole face shudders as it screams.
  p.x += 0.03 * scream * sin(time * 60.0 + p.y * 9.0 + vLook.w);
  // The hood: pointed, blown backwards, its rim uneven.
  vec2 h = p - vec2(0.0, 0.06);
  h.x += 0.16 * max(0.0, h.y) * sin(time * 3.0 + vLook.w);
  float hood = egg(h, 0.8, 0.86) - 0.66 - 0.02 * sin(atan(h.y, h.x) * 5.0 + time * 4.0 + vLook.w) - 0.014 * sin(atan(h.y, h.x) * 11.0 - time * 6.0);
  // The face: a high brow, hollow cheeks, a jaw that drops far too low.
  vec2 f = p - vec2(0.0, 0.1);
  float cheeks = 0.33 - 0.07 * smoothstep(0.0, -0.35, f.y);
  float face = length(vec2(f.x / cheeks, f.y > 0.0 ? f.y / 0.38 : f.y / (0.46 + 0.16 * scream))) - 1.0;
  vec3 tone = GLOW;
  float alpha = 0.0;
  if (hood < 0.0) {
    tone = mix(color * 0.5, color * 0.95, smoothstep(-0.16, -0.02, hood));
    if (hood > -0.045) tone = mix(color, vec3(1.0), 0.45);
    alpha = 0.92 * smoothstep(-0.95, -0.35, p.y);
    if (face < 0.22) tone = NIGHT;
  }
  if (face < 0.0) {
    // Lit from above, the hollows of the cheeks in the shade.
    float light = 0.62 + 0.5 * f.y - 0.5 * smoothstep(0.1, 0.3, abs(f.x)) * smoothstep(0.12, -0.2, f.y);
    tone = mix(color * 0.72, mix(color, vec3(1.0), 0.8), clamp(light, 0.0, 1.0));
    alpha = 1.0;
    // The eyes: hollow, slanted down and outwards, a spark deep inside.
    vec2 e = vec2(abs(f.x) - 0.145, f.y - 0.06);
    e.y += 0.45 * e.x;
    float eye = length(e * vec2(1.0, 0.78)) - 0.098;
    if (eye < 0.0) tone = length(e + vec2(0.012, 0.005)) < 0.034 ? vec3(0.9, 0.8, 1.0) : NIGHT;
    else if (eye < 0.03) tone *= 0.62;
    vec2 n = vec2(abs(f.x), f.y + 0.1);
    if (n.x * 1.7 + n.y < 0.05 && n.y > -0.03) tone = NIGHT;
    // The mouth: a long black hole, drawn out as it screams.
    vec2 m = vec2(f.x, f.y + 0.3 + 0.07 * scream);
    float mouth = length(m / vec2(0.1 + 0.03 * scream, 0.07 + 0.17 * scream)) - 1.0;
    if (mouth < 0.0) tone = NIGHT * 0.6;
    else if (mouth < 0.28) tone *= 0.7;
  }
  if (alpha < 0.05) {
    float halo = max(0.0, 1.0 - length(p));
    tone = GLOW;
    alpha = halo * 0.6;
  }
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(tone, alpha * vLook.y);
}`;

// uv: across (0 to 1), along (0 at the shoulders). life: alpha, seed.
Effect.ShadersStore.spectreShroudVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec2 uv2;
uniform mat4 viewProjection;
varying vec2 vUV;
varying vec2 vLife;
void main() {
  vUV = uv;
  vLife = uv2;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;
Effect.ShadersStore.spectreShroudFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec2 vLife;
uniform vec3 color;
uniform float time;
const vec3 NIGHT = vec3(0.13, 0.06, 0.24);
const vec3 GLOW = vec3(0.56, 0.34, 1.0);
void main() {
  float along = vUV.y;
  float x = vUV.x * 2.0 - 1.0;
  float seed = vLife.y;
  // A few deep folds that wander down it and cross, swaying more towards the end.
  float bent = x + (0.1 + 0.3 * along) * sin(along * 8.0 - time * 10.0 + seed);
  float fold = 0.5 + 0.28 * sin(bent * 4.2 + 2.2 * sin(along * 4.0 - time * 5.0 + seed)) + 0.22 * sin(bent * 7.5 - along * 9.0 + time * 7.0 + seed * 2.0);
  // Torn: its strips come apart the further from the shoulders, each at its own length.
  float strip = 0.5 + 0.3 * sin(bent * 9.0 + seed * 3.0) + 0.2 * sin(bent * 17.0 + seed);
  float worn = smoothstep(0.25, 1.0, along) * (0.55 + 0.75 * strip);
  float rim = 1.0 - abs(x);
  float cloth = rim - 0.14 - 0.12 * sin(along * 17.0 - time * 9.0 + seed);
  float there = min(cloth, 0.75 - worn);
  vec3 tone;
  float alpha;
  if (there > 0.0) {
    tone = mix(NIGHT, color * 0.6, smoothstep(0.16, 0.3, fold));
    tone = mix(tone, color, smoothstep(0.58, 0.7, fold));
    if (there < 0.09) tone = mix(color, vec3(1.0), 0.4);
    alpha = 0.88 - 0.45 * along;
  } else {
    tone = GLOW;
    float near = clamp(1.0 + there / 0.5, 0.0, 1.0);
    alpha = 0.42 * near * near * smoothstep(0.0, 0.14, rim) * (1.0 - along);
  }
  alpha *= vLife.x * smoothstep(0.0, 0.05, along);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(tone, alpha);
}`;

const POINTS = 26;
const MOST = 12;
// How long its shroud takes to follow (s), and its width at the shoulders (m).
const TRAILS = 0.44;
const WIDTH = 0.8;
const FACE = 1.3;
// At most this long (m): it would be a mere line behind one that rushes.
const LONGEST = 2.3;

interface Step {
  at: Vector3;
  time: number;
}

// One spectre: where its face is, and where it has been.
export class Spectre {
  readonly at = new Vector3();
  readonly path: Step[] = [];
  alpha = 0;
  size = 1;
  scream = 0;
  constructor(readonly seed: number) {}
}

export class SpectreLayer {
  private readonly faces: SpriteLayer;
  private shrouds: Mesh | null = null;
  private material: ShaderMaterial | null = null;
  private readonly positions = new Float32Array(MOST * POINTS * 6);
  private readonly life = new Float32Array(MOST * POINTS * 4);
  private count = 0;
  private time = 0;
  private readonly points = Array.from({ length: POINTS }, () => new Vector3());
  private readonly tangent = new Vector3();
  private readonly view = new Vector3();
  private readonly across = new Vector3();

  constructor(private scene: Scene, private color: Color3) {
    this.faces = new SpriteLayer(scene, "fx-spectre-faces", "spectreFace", color, MOST);
  }

  private leap = 3;

  begin(dt: number) {
    this.time += dt;
    // (Meters in one frame: beyond, it was carried off. Its rush covers 100 m/s, on a slow phone too.)
    this.leap = Math.max(3, 130 * dt);
    this.count = 0;
    this.faces.begin();
  }

  // Its face goes there, its shroud behind it. Once a frame.
  draw(spectre: Spectre) {
    const { path, at, alpha, size, seed } = spectre;
    // (Carried off at once, by a teleport: its shroud does not stretch across the arena.)
    if (path.length && Vector3.DistanceSquared(path[path.length - 1].at, at) > this.leap ** 2) path.length = 0;
    path.push({ at: at.clone(), time: this.time });
    while (path.length > 2 && path[1].time < this.time - TRAILS) path.shift();
    if (alpha <= 0.01 || this.count >= MOST) return;
    const { points } = this;
    let trails = TRAILS;
    let long = 0;
    for (let i = path.length - 1; i > 0; i--) {
      const step = Vector3.Distance(path[i].at, path[i - 1].at);
      if (long + step > LONGEST) {
        trails = this.time - path[i].time + (path[i].time - path[i - 1].time) * ((LONGEST - long) / step);
        break;
      }
      long += step;
    }
    let k = path.length - 1;
    for (let i = 0; i < POINTS; i++) {
      const wanted = this.time - (trails * i) / (POINTS - 1);
      while (k > 0 && path[k - 1].time > wanted) k--;
      const [b, a] = [path[k], path[Math.max(0, k - 1)]];
      const span = b.time - a.time;
      Vector3.LerpToRef(b.at, a.at, span > 1e-5 ? Math.max(0, Math.min(1, (b.time - wanted) / span)) : 0, points[i]);
      // It hangs a little: nothing carries the end of the cloth.
      points[i].y -= 0.35 * size * (i / (POINTS - 1)) ** 1.5;
    }
    const camera = this.scene.activeCamera?.globalPosition;
    const { right } = this.faces;
    for (let i = 0; i < POINTS; i++) {
      const share = i / (POINTS - 1);
      points[Math.max(0, i - 1)].subtractToRef(points[Math.min(POINTS - 1, i + 1)], this.tangent);
      if (camera) camera.subtractToRef(points[i], this.view);
      else this.view.set(0, 1, 0);
      Vector3.CrossToRef(this.tangent, this.view, this.across);
      if (this.across.lengthSquared() < 1e-8) this.across.copyFrom(right);
      this.across.normalize().scaleInPlace((WIDTH / 2) * size * (0.75 + 0.45 * Math.sin(Math.PI * Math.min(1, share * 1.6))) * (1 - 0.55 * share));
      const o = (this.count * POINTS + i) * 6;
      points[i].subtractToRef(this.across, this.view);
      this.view.toArray(this.positions, o);
      points[i].addToRef(this.across, this.view);
      this.view.toArray(this.positions, o + 3);
      const l = (this.count * POINTS + i) * 4;
      this.life[l] = this.life[l + 2] = alpha;
      this.life[l + 1] = this.life[l + 3] = seed;
    }
    this.count++;
    // It leans the way it flies, on the screen.
    points[0].subtractToRef(points[3], this.tangent);
    const aside = Vector3.Dot(this.tangent, right);
    const lean = -0.55 * Math.max(-1, Math.min(1, aside * 2.2));
    this.faces.facing(0, at.x, at.y, at.z, FACE * size, FACE * size * (1 + 0.14 * spectre.scream), lean, alpha, spectre.scream, seed);
  }

  flush() {
    this.faces.flush(this.time);
    if (!this.count && !this.shrouds) return;
    const mesh = (this.shrouds ??= this.build());
    mesh.setEnabled(this.count > 0 || this.rehearsing);
    if (!this.count) return;
    this.life.fill(0, this.count * POINTS * 4);
    // (Those not used lie on the last one: its bounds stay right.)
    const last = (this.count * POINTS - 1) * 6;
    for (let o = this.count * POINTS * 6; o < this.positions.length; o += 3) for (let c = 0; c < 3; c++) this.positions[o + c] = this.positions[last + c];
    mesh.updateVerticesData("position", this.positions, true);
    mesh.updateVerticesData("uv2", this.life);
    this.material!.setFloat("time", this.time);
  }

  private rehearsing = false;
  rehearse(): Rehearsal {
    this.rehearsing = true;
    const mesh = (this.shrouds ??= this.build());
    return {
      meshes: [mesh],
      done: () => {
        this.rehearsing = false;
        mesh.setEnabled(this.count > 0);
      },
    };
  }

  private build(): Mesh {
    const mesh = new Mesh("fx-spectre-shrouds", this.scene);
    const data = new VertexData();
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let s = 0; s < MOST; s++) {
      for (let i = 0; i < POINTS; i++) {
        uvs.push(0, i / (POINTS - 1), 1, i / (POINTS - 1));
        if (i === POINTS - 1) continue;
        const v = (s * POINTS + i) * 2;
        indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    Object.assign(data, { positions: this.positions, uvs, uvs2: this.life, indices });
    data.applyToMesh(mesh, true);
    const material = (this.material = new ShaderMaterial("fx-spectre-shrouds", this.scene, { vertex: "spectreShroud", fragment: "spectreShroud" }, { attributes: ["position", "uv", "uv2"], uniforms: ["viewProjection", "color", "time"], needAlphaBlending: true }));
    material.backFaceCulling = false;
    material.alphaMode = Constants.ALPHA_COMBINE;
    material.disableDepthWrite = true;
    material.setColor3("color", this.color);
    mesh.material = material;
    mesh.isPickable = false;
    return mesh;
  }

  clear() {
    this.count = 0;
    this.faces.clear();
    this.shrouds?.setEnabled(false);
  }

  dispose() {
    this.faces.dispose();
    this.material?.dispose();
    this.shrouds?.dispose();
  }
}
