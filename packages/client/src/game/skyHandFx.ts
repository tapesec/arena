import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import { terrainHeight } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import { castSource } from "./divineFx";
import type { FxMark, FxMarks } from "./fxMarks";
import type { HolyActor } from "./holyFx";
import type { SpellLight } from "./spellLights";

// The Priest's Call of faith, "the hand from the sky" (chosen on 2026-12-29 among three ideas): a ray goes up from the
// Priest, and a great hand of light comes down on the ally, takes it by the scruff, carries it along its flight, puts it
// down by the Priest, opens and goes back up. The server moves the ally (forced "rescue"); the hand only follows it.
//
// The hand is one mesh made here once: an arm that fades out into the sky, a cuff, a palm, four fingers and a thumb, all
// tubes; made in two poses, open and closed, that the shader blends. It is held at the point it grips: its origin.

const PALETTE = "pretre";

// The point it grips, above the feet (m), and its size.
const GRIP = 1.75;
const SIZE = 1.15;
// It drops from this high, in this long; it closes on the way; it opens and leaves in this long, this high.
const DROP = { height: 6, time: 0.14 };
const CLOSE = 0.17;
const LEAVE = { height: 5, time: 0.5, open: 0.14 };
// The ally is never lifted (already next to its Priest, or held): the hand gives up after this long; and at most in all.
const WAIT = 0.4;
const LONGEST = 1.5;
// The body on screen comes to rest this long after the server is done moving it (it glides there: see glide.ts).
const LANDING_LAG = 0.1;
// Turned a little off the camera, to show the fingers on one side and the thumb on the other; leaning the way it goes.
const TURN = 0.7;
const LEAN = 0.32;
const RISE = { height: 14, run: 0.12, width: 0.36 };
// The trail of light behind it: a piece this often (s).
const TRAIL_EVERY = 0.05;
const TRAIL = { width: 0.8, tail: 1, hold: 0, fade: 0.35, light: false };
const RING = { size: 3.4, life: 0.5 };
const LIGHT = { radius: 5, intensity: 0.35 };

Effect.ShadersStore.skyHandVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec3 closedPosition;
attribute vec3 closedNormal;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
uniform float closed;
varying vec3 vNormalW;
varying vec3 vEye;
varying float vHeight;
void main() {
  vec3 p = mix(position, closedPosition, closed);
  vec4 at = world * vec4(p, 1.0);
  vNormalW = mat3(world) * mix(normal, closedNormal, closed);
  vEye = cameraPosition - at.xyz;
  vHeight = p.y;
  gl_Position = viewProjection * at;
}`;
// Flat tones, lit from the left of the screen: pale, gold in the shade, amber on the outline and between the fingers; the
// arm goes out into the sky.
Effect.ShadersStore.skyHandFragmentShader = `
precision highp float;
varying vec3 vNormalW;
varying vec3 vEye;
varying float vHeight;
uniform float time;
uniform float alpha;
void main() {
  vec3 n = normalize(vNormalW);
  vec3 eye = normalize(vEye);
  float facing = abs(dot(n, eye));
  vec3 left = normalize(cross(eye, vec3(0.0, 1.0, 0.0)));
  float lit = dot(n, normalize(left + eye * 0.35 + vec3(0.0, 0.25, 0.0)));
  vec3 rgb = mix(vec3(0.93, 0.62, 0.2), vec3(1.0, 0.82, 0.42), smoothstep(-0.25, -0.15, lit));
  rgb = mix(rgb, vec3(1.0, 0.95, 0.76), smoothstep(0.3, 0.4, lit));
  rgb = mix(vec3(0.62, 0.33, 0.08), rgb, smoothstep(0.3, 0.42, facing));
  // Light runs down the arm into the hand.
  float run = fract(vHeight * 0.35 + time * 1.7);
  rgb = mix(rgb, vec3(1.0), (1.0 - smoothstep(0.0, 0.16, abs(run - 0.5))) * 0.5 * smoothstep(2.0, 3.0, vHeight));
  float sky = 1.0 - smoothstep(2.6, 5.6, vHeight);
  gl_FragColor = vec4(rgb, alpha * sky * 0.96);
}`;

interface Hand {
  target: HolyActor;
  mesh: Mesh;
  age: number;
  // The server has it in the air; it did once.
  carried: boolean;
  // Seconds since the server was done moving it.
  landed: number;
  // Seconds since it let go (null: not yet).
  left: number | null;
  // The point it grips, and the way it goes on the ground.
  at: Vector3;
  heading: Vector3;
  trail: Vector3;
  nextTrail: number;
}

export class SkyHandFx {
  private hands: Hand[] = [];
  private rings: { mark: FxMark; age: number }[] = [];
  private free: Mesh[] = [];
  private made: Mesh[] = [];
  private time = 0;
  private readonly axis = new Vector3();
  private readonly facing = new Vector3(0, 0, 1);
  private readonly lean = new Quaternion();
  private readonly turn = new Quaternion();
  // An ally is put down (its dust: see HolyFx.onLanding).
  onLanding: ((actor: HolyActor) => void) | null = null;

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
  ) {
    // Made and compiled at once: it comes down in a blink, the first one too.
    const first = this.take();
    first.material!.forceCompilation(first);
    this.give(first);
  }

  // The spell went off.
  call(caster: HolyActor, target: HolyActor) {
    // (Its ray leaves the moon by itself: see MoonFx.)
    if (!caster.moonTop?.(this.axis)) {
      const from = castSource(caster);
      this.bolts.streak(PALETTE, from, from.add(new Vector3(0, RISE.height, 0)), RISE.run, { width: RISE.width, tail: 0.8, hold: 0.05, fade: 0.2 });
      this.bolts.tonguesAt(PALETTE, from, Vector3.UpReadOnly);
    }
    if (target === caster) return;
    const feet = target.root.getAbsolutePosition();
    const heading = caster.root.getAbsolutePosition().subtract(feet);
    heading.y = 0;
    if (heading.lengthSquared() > 1e-4) heading.normalize();
    this.ring(feet.x, feet.z);
    const at = new Vector3(feet.x, feet.y + GRIP, feet.z);
    const hand: Hand = { target, mesh: this.take(), age: 0, carried: false, landed: 0, left: null, at, heading, trail: at.clone(), nextTrail: DROP.time };
    this.hands.push(hand);
    this.place(hand);
  }

  update(dt: number) {
    this.time += dt;
    for (let i = this.hands.length - 1; i >= 0; i--) {
      const hand = this.hands[i];
      this.move(hand, dt);
      if (hand.left !== null && hand.left >= LEAVE.time) {
        this.give(hand.mesh);
        this.hands.splice(i, 1);
      } else this.place(hand);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i];
      ring.age += dt;
      if (ring.age >= RING.life) {
        this.marks.give(ring.mark);
        this.rings.splice(i, 1);
      } else ring.mark.material.setFloat("life", ring.age / RING.life);
    }
  }

  lights(out: SpellLight[]) {
    const color = this.bolts.colorOf(PALETTE);
    if (!color) return;
    for (const { at, age, left } of this.hands) {
      const strength = left === null ? Math.min(1, age / DROP.time) : 1 - left / LEAVE.time;
      out.push({ x: at.x, y: at.y, z: at.z, radius: LIGHT.radius, intensity: LIGHT.intensity * strength, color });
    }
  }

  clear() {
    for (const hand of this.hands) this.give(hand.mesh);
    for (const ring of this.rings) this.marks.give(ring.mark);
    this.hands = [];
    this.rings = [];
  }

  dispose() {
    this.clear();
    for (const mesh of this.made) {
      mesh.material?.dispose();
      mesh.dispose();
    }
    this.made = [];
    this.free = [];
  }

  private move(hand: Hand, dt: number) {
    hand.age += dt;
    if (hand.left !== null) {
      hand.left += dt;
      return;
    }
    const { target } = hand;
    const gone = target.root.isDisposed();
    if (!gone) {
      const p = target.root.getAbsolutePosition();
      hand.at.set(p.x, p.y + GRIP, p.z);
    }
    const flying = !gone && target.isAlive && target.state.forced === "rescue";
    if (flying) {
      hand.carried = true;
      if (hand.age >= hand.nextTrail) {
        if (Vector3.DistanceSquared(hand.trail, hand.at) > 0.01) this.bolts.streak(PALETTE, hand.trail, hand.at, 0.02, TRAIL);
        hand.trail.copyFrom(hand.at);
        hand.nextTrail = hand.age + TRAIL_EVERY;
      }
      if (hand.age < LONGEST) return;
    } else if (!hand.carried && !gone && hand.age < WAIT) return;
    // Put down (or never lifted): it lets go. Dead or thrown away in its flight: at once, and it has not landed.
    const lost = gone || !target.isAlive || (!flying && target.state.forced !== "");
    if (hand.carried && !lost && !flying) {
      hand.landed += dt;
      if (hand.landed < LANDING_LAG) return;
    }
    hand.left = 0;
    if (!hand.carried || lost) return;
    this.ring(hand.at.x, hand.at.z);
    this.bolts.burst(PALETTE, new Vector3(hand.at.x, hand.at.y, hand.at.z), Vector3.UpReadOnly, 0.9, false);
    this.onLanding?.(target);
  }

  private place({ mesh, at, age, left, heading, carried }: Hand) {
    const drop = Math.max(0, 1 - age / DROP.time);
    const away = left === null ? 0 : left / LEAVE.time;
    mesh.position.set(at.x, at.y + DROP.height * drop * drop + LEAVE.height * away * away, at.z);
    const camera = this.scene.activeCamera;
    camera?.getDirectionToRef(Vector3.LeftHandedForwardReadOnly, this.facing);
    Quaternion.RotationAxisToRef(Vector3.UpReadOnly, Math.atan2(this.facing.x, this.facing.z) + TURN, this.turn);
    // Its arm leans towards where it takes the ally.
    this.axis.set(heading.z, 0, -heading.x);
    const lean = carried ? LEAN * Math.min(1, age / 0.25) * (1 - away) : 0;
    if (lean > 0 && this.axis.lengthSquared() > 1e-4) {
      Quaternion.RotationAxisToRef(this.axis, lean, this.lean);
      this.lean.multiplyToRef(this.turn, mesh.rotationQuaternion!);
    } else mesh.rotationQuaternion!.copyFrom(this.turn);
    const material = mesh.material as ShaderMaterial;
    const closing = Math.min(1, age / CLOSE);
    const opening = left === null ? 0 : Math.min(1, left / LEAVE.open);
    material.setFloat("closed", closing * closing * (1 - opening));
    material.setFloat("alpha", Math.min(1, age / (DROP.time * 0.6)) * (1 - away * away));
    material.setFloat("time", this.time);
  }

  private ring(x: number, z: number) {
    const mark = this.marks.take("fxRing", this.bolts.colorOf(PALETTE)!);
    mark.mesh.position.set(x, terrainHeight(x, z) + 0.04, z);
    mark.mesh.scaling.set(RING.size, 1, RING.size);
    this.rings.push({ mark, age: 0 });
  }

  private take(): Mesh {
    let mesh = this.free.pop();
    if (!mesh) {
      mesh = buildHand(this.scene);
      // (Not a "fx-" name: under the glow of the spells its fingers would melt into one white shape.)
      const material = new ShaderMaterial("sky-hand", this.scene, { vertex: "skyHand", fragment: "skyHand" }, {
        attributes: ["position", "normal", "closedPosition", "closedNormal"],
        uniforms: ["world", "viewProjection", "cameraPosition", "time", "alpha", "closed"],
        needAlphaBlending: true,
      });
      material.alphaMode = Constants.ALPHA_COMBINE;
      material.backFaceCulling = false;
      // (One surface, though its fingers and palm run into each other.)
      material.needDepthPrePass = true;
      mesh.material = material;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.rotationQuaternion = new Quaternion();
      mesh.scaling.setAll(SIZE);
      this.made.push(mesh);
    }
    mesh.setEnabled(true);
    return mesh;
  }

  private give(mesh: Mesh) {
    mesh.setEnabled(false);
    if (!this.free.includes(mesh)) this.free.push(mesh);
  }
}

// --- The hand ---
// Fingers down (-y), side by side along x, their palm side towards -z; the thumb faces them. Meters, before SIZE.

const SIDES = 14;
const STEPS = 18;
// Where fingers and thumb meet once closed: the origin of the mesh.
const PINCH = new Vector3(0, -1.32, -0.62);

interface Point {
  at: Vector3;
  // Half widths, along x and across.
  wide: number;
  thick: number;
}

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

// A finger: from its knuckle, bent at its three joints (radians in all), leaning sideways; towards: the side it bends to.
function finger(base: Vector3, length: number, radius: number, start: number, bend: number, aside: number, towards: number): Point[] {
  const points: Point[] = [];
  const at = base.clone();
  for (let i = 0; i <= STEPS; i++) {
    const s = i / STEPS;
    const angle = start + bend * (0.3 * smooth(0.05, 0.25, s) + 0.4 * smooth(0.35, 0.55, s) + 0.3 * smooth(0.65, 0.82, s));
    if (i > 0) at.addInPlaceFromFloats((aside * length) / STEPS, (-Math.cos(angle) * length) / STEPS, (towards * Math.sin(angle) * length) / STEPS);
    // Round at its tip, a little thicker at its joints.
    const tip = s > 0.84 ? Math.sqrt(Math.max(0, 1 - ((s - 0.84) / 0.16) ** 2)) : 1;
    const joint = 1 + 0.1 * (Math.exp(-(((s - 0.45) / 0.07) ** 2)) + Math.exp(-(((s - 0.73) / 0.06) ** 2)));
    const r = radius * (1 - 0.18 * s) * joint * tip;
    points.push({ at: at.clone(), wide: r, thick: r });
  }
  return points;
}

// Straight up the y axis, through these half widths.
function column(profile: [y: number, wide: number, thick: number][]): Point[] {
  return profile.map(([y, wide, thick]) => ({ at: new Vector3(0, y, 0), wide, thick }));
}

function tubesOf(closed: boolean): Point[][] {
  const c = closed ? 1 : 0;
  const mix = (open: number, shut: number) => open + (shut - open) * c;
  return [
    // The arm, up to the sky.
    column([[0.6, 0.36, 0.29], [1.1, 0.34, 0.3], [2, 0.42, 0.38], [3.2, 0.5, 0.47], [5.4, 0.56, 0.54]]),
    // The cuff.
    column([[0.92, 0.3, 0.26], [0.92, 0.5, 0.45], [0.98, 0.54, 0.49], [1.2, 0.56, 0.51], [1.26, 0.53, 0.48], [1.26, 0.3, 0.26]]),
    // The palm, thicker at its heel, round at the knuckles.
    column([[0.85, 0.02, 0.02], [0.8, 0.26, 0.2], [0.62, 0.38, 0.28], [0.3, 0.54, 0.34], [-0.05, 0.62, 0.33], [-0.32, 0.63, 0.29], [-0.5, 0.58, 0.24], [-0.6, 0.42, 0.15], [-0.63, 0.02, 0.02]]),
    finger(new Vector3(-0.46, -0.36, 0), 0.98, 0.165, mix(-0.5, 0.05), mix(0.5, 1.5), mix(-0.22, 0.08), -1),
    finger(new Vector3(-0.155, -0.42, 0.02), 1.12, 0.175, mix(-0.55, 0), mix(0.5, 1.5), mix(-0.07, 0.03), -1),
    finger(new Vector3(0.155, -0.42, 0.02), 1.06, 0.17, mix(-0.52, 0), mix(0.5, 1.5), mix(0.08, -0.03), -1),
    finger(new Vector3(0.45, -0.34, 0), 0.86, 0.15, mix(-0.45, 0.05), mix(0.5, 1.45), mix(0.24, -0.08), -1),
    // The thumb, from the heel of the palm, facing them.
    finger(new Vector3(-0.38, 0.12, -0.16), 1.45, 0.19, mix(1.15, 0.95), mix(-0.5, -1.35), mix(-0.12, 0.2), -1),
  ];
}

function poseOf(closed: boolean): { positions: number[]; normals: number[]; indices: number[] } {
  const positions: number[] = [];
  const indices: number[] = [];
  const ahead = new Vector3();
  for (const points of tubesOf(closed)) {
    const first = positions.length / 3;
    points.forEach((point, i) => {
      // Across the way it runs, x kept as its side.
      points[Math.min(points.length - 1, i + 1)].at.subtractToRef(points[Math.max(0, i - 1)].at, ahead);
      const length = Math.hypot(ahead.y, ahead.z) || 1;
      const upY = -ahead.z / length;
      const upZ = ahead.y / length;
      for (let k = 0; k < SIDES; k++) {
        const angle = (k / SIDES) * Math.PI * 2;
        const x = Math.cos(angle) * point.wide;
        const across = Math.sin(angle) * point.thick;
        positions.push(point.at.x + x - PINCH.x, point.at.y + upY * across - PINCH.y, point.at.z + upZ * across - PINCH.z);
        if (i === 0) continue;
        const a = first + (i - 1) * SIDES + k;
        const b = first + (i - 1) * SIDES + ((k + 1) % SIDES);
        indices.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
      }
    });
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  return { positions, normals, indices };
}

function buildHand(scene: Scene): Mesh {
  const open = poseOf(false);
  const shut = poseOf(true);
  const mesh = new Mesh("sky-hand", scene);
  const data = new VertexData();
  data.positions = open.positions;
  data.normals = open.normals;
  data.indices = open.indices;
  data.applyToMesh(mesh);
  mesh.setVerticesData("closedPosition", shut.positions, false, 3);
  mesh.setVerticesData("closedNormal", shut.normals, false, 3);
  return mesh;
}
