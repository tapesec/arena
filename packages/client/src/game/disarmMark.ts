import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { disarmOf, getAbility } from "@arena/shared";
import { SOLID_MARKS, type FxMark, type FxMarks } from "./fxMarks";

// "Pick them up" (2026-12-29): over the weapons a Riposte knocked away. On the ground, a rim as wide as the pickup, that
// empties with the time left before they come back by themselves, and rings closing in on them; above, an arrow that
// points down and bobs; on them, glints that twinkle in turn. Ivory with a dark edge, as in the match's interface: plain on
// the bright sand as on the night side, and the color of neither camp.

const IVORY = new Color3(1, 0.95, 0.8);
const GOLD = new Color3(1, 0.8, 0.36);

// Where the rim runs, as a share of the square's half side: the square is wider than the pickup by 1 / RIM.
const RIM = 0.82;
const RADIUS = disarmOf(getAbility("riposte"))?.pickupRadius ?? 1;
const LIFT = 0.05;
const ARROW = { width: 0.62, height: 0.78, above: 1.35, bob: 0.16, pace: 5.5 };
const GLINTS = 3;
const GLINT = { size: 0.62, pace: 0.9 };
const APPEAR = 0.2;

Effect.ShadersStore.dropCircleFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform vec3 edge;
uniform float progress;
uniform float alpha;
uniform float time;
float band(float d, float width) {
  return 1.0 - smoothstep(width * 0.75, width, abs(d));
}
void main() {
  vec2 p = vUV * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float turn = fract(atan(p.x, p.y) / 6.2831853 + 1.0);
  // The rim, full while there is time left; dimmed behind it.
  float left = step(turn, progress);
  float rim = band(r - ${RIM.toFixed(2)}, 0.05);
  float shadow = band(r - ${RIM.toFixed(2)}, 0.095);
  // Two rings closing in, one after the other.
  float rings = 0.0;
  float dark = 0.0;
  for (int k = 0; k < 2; k++) {
    float t = fract(time * 0.75 + float(k) * 0.5);
    float at = mix(${RIM.toFixed(2)}, 0.16, t);
    float fade = smoothstep(0.0, 0.2, t) * (1.0 - smoothstep(0.75, 1.0, t));
    rings = max(rings, band(r - at, 0.035) * fade);
    dark = max(dark, band(r - at, 0.07) * fade);
  }
  float ink = max(rim * mix(0.25, 1.0, left), rings * 0.85);
  float edging = max(shadow * mix(0.25, 0.55, left), dark * 0.4);
  float glow = (1.0 - smoothstep(0.0, ${RIM.toFixed(2)}, r)) * 0.16;
  float a = max(max(ink, edging), glow);
  vec3 rgb = mix(vec3(0.1, 0.06, 0.03), mix(edge, color, 0.35 + 0.65 * left), clamp(ink / max(a, 0.001), 0.0, 1.0));
  if (glow >= max(ink, edging)) rgb = edge;
  gl_FragColor = vec4(rgb, a * alpha);
}`;
// An arrow head on a short shaft, pointing down (uv up the square), in relief: lighter on its left half.
Effect.ShadersStore.dropArrowFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform vec3 edge;
uniform float alpha;
float box(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
void main() {
  vec2 p = vUV * 2.0 - 1.0;
  // The head: a triangle, its point at the bottom.
  float head = max(dot(vec2(abs(p.x), p.y) - vec2(0.0, -0.8), normalize(vec2(0.92, -0.72))), p.y - 0.06);
  float shaft = box(p - vec2(0.0, 0.36), vec2(0.24, 0.36));
  float d = min(head, shaft) - 0.06;
  float fill = 1.0 - smoothstep(-0.02, 0.02, d);
  float outline = 1.0 - smoothstep(0.08, 0.13, d);
  vec3 tone = mix(mix(edge, color, 0.35), color, step(p.x, 0.0));
  gl_FragColor = vec4(mix(vec3(0.1, 0.06, 0.03), tone, fill), outline * alpha);
}`;
Effect.ShadersStore.dropGlintFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float alpha;
void main() {
  vec2 q = abs(vUV * 2.0 - 1.0);
  float star = max(0.0, 1.0 - (sqrt(q.x) + sqrt(q.y)) * 1.02);
  float heart = 1.0 - smoothstep(0.0, 0.3, length(q));
  float light = clamp(star * 3.0 + heart * 0.7, 0.0, 1.0) * alpha;
  gl_FragColor = vec4(mix(color, vec3(1.0), 0.6) * light, 1.0);
}`;
SOLID_MARKS.add("dropCircle").add("dropArrow");

export class DisarmMark {
  private readonly circle: FxMark;
  private readonly arrow: FxMark;
  private readonly glints: FxMark[];
  private age = 0;
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly back = new Vector3();

  // at: the middle of the weapons, on the ground.
  constructor(
    private scene: Scene,
    private marks: FxMarks,
    private at: Vector3,
  ) {
    this.circle = marks.take("dropCircle", IVORY, GOLD);
    const size = (RADIUS * 2) / RIM;
    this.circle.mesh.position.set(at.x, at.y + LIFT, at.z);
    this.circle.mesh.scaling.set(size, 1, size);
    this.arrow = marks.take("dropArrow", IVORY, GOLD);
    this.arrow.mesh.scaling.set(ARROW.width, 1, ARROW.height);
    this.glints = Array.from({ length: GLINTS }, () => marks.take("dropGlint", IVORY));
    this.update(0, 1, []);
  }

  // left: share of the disarm still to go; weapons: where they lie.
  update(dt: number, left: number, weapons: readonly { node: { position: Vector3 } }[]) {
    this.age += dt;
    const { at, age } = this;
    const shown = Math.min(1, age / APPEAR);
    this.circle.material.setFloat("progress", left);
    this.circle.material.setFloat("alpha", shown);
    const camera = this.scene.activeCamera;
    if (camera) {
      const m = camera.getWorldMatrix().m;
      this.right.set(m[0], m[1], m[2]).normalize();
      this.up.set(m[4], m[5], m[6]).normalize();
      this.back.set(-m[8], -m[9], -m[10]).normalize();
    } else {
      this.right.set(1, 0, 0);
      this.up.set(0, 1, 0);
      this.back.set(0, 0, -1);
    }
    this.face(this.arrow, at.x, at.y + ARROW.above + ARROW.bob * Math.abs(Math.sin((age * ARROW.pace) / 2)), at.z);
    this.arrow.material.setFloat("alpha", shown);
    this.glints.forEach((glint, i) => {
      const t = age * GLINT.pace + i / GLINTS;
      const turn = Math.floor(t);
      const beat = Math.sin((t - turn) * Math.PI) ** 6;
      const weapon = weapons.length ? weapons[(turn + i) % weapons.length].node.position : at;
      // A new spot at each twinkle.
      const angle = (turn * 2.4 + i) * 2.1;
      this.face(glint, weapon.x + Math.cos(angle) * 0.4, weapon.y + 0.15, weapon.z + Math.sin(angle) * 0.4);
      const size = GLINT.size * (0.4 + 0.6 * beat);
      glint.mesh.scaling.set(size, 1, size);
      glint.material.setFloat("alpha", beat * shown);
    });
  }

  dispose() {
    for (const mark of [this.circle, this.arrow, ...this.glints]) this.marks.give(mark);
  }

  // Turned to the camera (a mark is a square lying flat).
  private face(mark: FxMark, x: number, y: number, z: number) {
    mark.mesh.position.set(x, y, z);
    mark.mesh.rotationQuaternion ??= new Quaternion();
    Quaternion.RotationQuaternionFromAxisToRef(this.right, this.back, this.up, mark.mesh.rotationQuaternion);
  }
}
