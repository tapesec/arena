import "@babylonjs/core/Meshes/thinInstanceMesh";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { PointLight } from "@babylonjs/core/Lights/pointLight";
import type { Scene } from "@babylonjs/core/scene";
import type { CharacterInstance } from "./characterAssets";
import { liveBonePosition } from "./shotGesture";

// Sand kicked up on the arena's sand, in the style of the bolt's puffs (direction-artistique-sorts.md), decided on
// 2026-12-20:
// - a puff at each real step (the foot bone comes down), sent a little backwards; two bigger ones when running;
// - the Charge: puffs pushed off to both sides as it runs (a bow wave), and a cloud left behind that settles slowly;
// - a sudden stop (the end of a Charge, braking, turning about): a crown of puffs spreading along the ground.
// Each puff swells, then shrinks to nothing: two flat tones of sand (pale on top, a darker shade under it, a hint of
// the camp's color in it), no glow, but lit by the spells and the night.
// One mesh for all of them (thin instances): one draw call, opaque (no sorting, no blending).

// What it needs of a character (PlayerVisual).
export interface DustActor {
  sessionId: string;
  root: TransformNode;
  isAlive: boolean;
  camp: number;
  character: CharacterInstance | null;
  state: { charging: boolean };
}

const MAX_PUFFS = 160;
const DOWN = new Vector3(0, -1, 0);
const SAND_LIGHT = new Color3(0.92, 0.84, 0.7);
const SAND_SHADE = new Color3(0.74, 0.61, 0.45);
const CAMP_TINTS = [Color3.FromHexString("#ffc845"), Color3.FromHexString("#a874ff")];
// Share of the camp's color in the shade.
const TINT = 0.15;
// Share of the sun on the puffs: they take no shadow, the sun would make them glare in the shade of the stands.
const SUN_ON_DUST = 0.45;
// The spell lights (SpellLighting) on the puffs: their strength.
const SPELL_ON_DUST = 0.35;

Effect.ShadersStore.sandDustVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
#ifdef INSTANCES
attribute vec4 world0;
attribute vec4 world1;
attribute vec4 world2;
attribute vec4 world3;
#endif
#ifdef INSTANCESCOLOR
attribute vec4 instanceColor;
#endif
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vNormal;
varying vec3 vPosition;
varying vec3 vTint;
void main() {
#ifdef INSTANCES
  mat4 finalWorld = world * mat4(world0, world1, world2, world3);
#else
  mat4 finalWorld = world;
#endif
#ifdef INSTANCESCOLOR
  vTint = instanceColor.rgb;
#else
  vTint = vec3(1.0);
#endif
  vec4 at = finalWorld * vec4(position, 1.0);
  vPosition = at.xyz;
  vNormal = normalize(mat3(finalWorld) * normal);
  gl_Position = viewProjection * at;
}`;
Effect.ShadersStore.sandDustFragmentShader = `
precision highp float;
varying vec3 vNormal;
varying vec3 vPosition;
varying vec3 vTint;
uniform vec3 sandLight;
uniform vec3 sandShade;
uniform vec3 sky;
uniform vec3 groundLight;
uniform vec3 sunColor;
uniform vec3 sunDirection;
uniform vec3 lightPosition[3];
uniform vec3 lightColor[3];
uniform float lightRange[3];
void main() {
  vec3 n = normalize(vNormal);
  // Two flat tones: the side the sun reaches, and the shade (the sky's light only).
  float sun = dot(n, -sunDirection);
  vec3 ambient = mix(groundLight, sky, 0.75);
  bool lit = sun > -0.15;
  vec3 tone = lit ? sandLight : mix(sandShade, vTint, ${TINT.toFixed(2)});
  vec3 light = lit ? ambient + sunColor : ambient;
  // Dust is pale: the colors of the light only half tint it.
  light = mix(vec3(dot(light, vec3(0.3, 0.59, 0.11))), light, 0.3);
  for (int i = 0; i < 3; i++) {
    float d = length(lightPosition[i] - vPosition);
    light += lightColor[i] * max(0.0, 1.0 - d / max(lightRange[i], 0.001));
  }
  // Never white: a flash next to it lights it, it does not blind it.
  gl_FragColor = vec4(tone * min(light, vec3(1.15)), 1.0);
}`;

interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  // How fast it slows down (1/s), its size (m), age and life (s).
  drag: number;
  size: number;
  age: number;
  life: number;
  tint: Color3;
}

interface Foot {
  bone: TransformNode;
  // Lowest height of the foot lately (above the feet's root), and whether it is down now.
  low: number;
  down: boolean;
}

interface Walker {
  feet: Foot[] | null;
  character: CharacterInstance | null;
  last: Vector3 | null;
  // Smoothed velocity on the ground (m/s).
  vx: number;
  vz: number;
  // Since when it is fast (it must last), last time it was fast, and its direction then: a sudden stop or turn about
  // after it. The end of a Charge has its own crown (chargeEnd).
  fastSince: number;
  fastAt: number;
  fastX: number;
  fastZ: number;
  chargedAt: number;
  // Pawing the ground: time before the next kick, and with which foot (1, -1).
  pawClock: number;
  pawSide: number;
  // Since when it is slow after running (-1: not).
  slowSince: number;
  // No two crowns too close together; steps without bones (a step every so often).
  crownAt: number;
  stepClock: number;
  // Charge: ground covered since the last bow wave puffs and the last cloud puff.
  wake: number;
  cloud: number;
}

// Steps: the foot is down within this height above its lowest, up again beyond the other (m).
const FOOT_DOWN = 0.05;
const FOOT_UP = 0.12;
// Moving from this speed (m/s); running from the other.
const MOVING = 1;
const RUNNING = 4.5;
// Faster than this between two frames: a jump (a blink, a correction), not running.
const JUMP = 50;
// Without foot bones: a step every this long (s).
const STEP_TIME = 0.32;
// Charge: bow wave puffs every this many meters, the cloud's every this many.
const WAKE_EVERY = 1.2;
const CLOUD_EVERY = 1.1;
// A sudden stop: fast (above RUNNING) less than this long ago (s), and now below this speed; turning about: going
// the other way (dot of the directions below this). At most one crown every CROWN_GAP (s).
const STOP_WINDOW = 0.25;
const STOPPED = 1.2;
const TURNED = -0.35;
const CROWN_GAP = 0.6;
// Fast for at least this long (s) before a stop shows; a Charge ended less than this long ago (s) has its own crown.
const FAST_FOR = 0.2;
const CHARGE_END = 0.5;
// The Guardian pawing the ground before a Charge: under this speed (m/s) it is on the spot; a kick every so often (s), so
// many puffs, thrown back at this speed (m/s).
const PAWING = { still: 1.5, every: 0.08, puffs: 4, speed: 4.6 };
// Speed taken from one frame at most (m/s; running is 6), and the fastest a Charge covers ground (m/s; it runs at 36).
const MAX_SAMPLE = 9;
const CHARGE_TOP_SPEED = 54;
// Stopped for this long (s) before the crown: one slow frame (a correction from the server) is not a stop.
const STOP_HOLD = 0.06;

export class SandDust {
  private mesh: Mesh;
  private material: ShaderMaterial;
  private matrices = new Float32Array(MAX_PUFFS * 16);
  private colors = new Float32Array(MAX_PUFFS * 4);
  private puffs: Puff[] = [];
  private walkers = new Map<string, Walker>();
  private time = 0;
  private lightPositions = new Array<number>(9).fill(0);
  private lightColors = new Array<number>(9).fill(0);
  private lightRanges = new Array<number>(3).fill(1);
  // One color per uniform: the material keeps a reference to it.
  private readonly sky = new Color3();
  private readonly groundLight = new Color3();
  private readonly sunColor = new Color3();
  private readonly sunDirection = new Vector3();

  constructor(scene: Scene) {
    this.mesh = CreateSphere("sand-dust", { diameter: 1, segments: 5 }, scene);
    this.material = new ShaderMaterial("sand-dust", scene, { vertex: "sandDust", fragment: "sandDust" }, {
      attributes: ["position", "normal"],
      uniforms: ["world", "viewProjection", "sandLight", "sandShade", "sky", "groundLight", "sunColor", "sunDirection", "lightPosition", "lightColor", "lightRange"],
    });
    this.material.setColor3("sandLight", SAND_LIGHT);
    this.material.setColor3("sandShade", SAND_SHADE);
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.thinInstanceSetBuffer("matrix", this.matrices, 16, false);
    this.mesh.thinInstanceSetBuffer("color", this.colors, 4, false);
    this.mesh.setEnabled(false);
    // Compiled now, as it is drawn (thin instances with their color): not when the first puff rises in a match.
    this.mesh.thinInstanceCount = 1;
    this.material.forceCompilation(this.mesh, () => (this.mesh.thinInstanceCount = 0), { useInstances: true });
  }

  // Each frame: the characters, whether there is sand at a point (null: no sand on this map), and the spell lights on
  // the characters (SpellLighting). The sky and the sun are the scene's (day, sunset, night alike).
  update(dt: number, actors: Iterable<DustActor>, sandAt: ((x: number, z: number) => boolean) | null, lights: readonly PointLight[]) {
    if (dt <= 0) return;
    this.time += dt;
    const seen = new Set<string>();
    if (sandAt) {
      for (const actor of actors) {
        seen.add(actor.sessionId);
        this.walk(actor, dt, sandAt);
      }
    }
    for (const id of this.walkers.keys()) if (!seen.has(id)) this.walkers.delete(id);
    this.animate(dt);
    this.light(lights);
  }

  // The end of a Charge: the heaviest crown.
  chargeEnd(actor: DustActor, sandAt: ((x: number, z: number) => boolean) | null) {
    const p = actor.root.getAbsolutePosition();
    if (!sandAt?.(p.x, p.z)) return;
    this.crown(p, 9, 0.36, 3.5, actor.camp);
    const walker = this.walkers.get(actor.sessionId);
    if (walker) walker.crownAt = this.time;
  }

  // A character thrown back lands (Holy Shockwave): a lighter crown.
  landing(actor: DustActor, sandAt: ((x: number, z: number) => boolean) | null) {
    const p = actor.root.getAbsolutePosition();
    if (!sandAt?.(p.x, p.z)) return;
    this.crown(p, 7, 0.3, 3, actor.camp);
    const walker = this.walkers.get(actor.sessionId);
    if (walker) walker.crownAt = this.time;
  }

  dispose() {
    this.mesh.dispose();
    this.material.dispose();
  }

  private walk(actor: DustActor, dt: number, sandAt: (x: number, z: number) => boolean) {
    let walker = this.walkers.get(actor.sessionId);
    if (!walker) {
      walker = {
        feet: null,
        character: null,
        last: null,
        vx: 0,
        vz: 0,
        fastSince: -1,
        fastAt: -1,
        fastX: 0,
        fastZ: 0,
        chargedAt: -1,
        pawClock: 0,
        pawSide: 1,
        slowSince: -1,
        crownAt: -1,
        stepClock: 0,
        wake: 0,
        cloud: 0,
      };
      this.walkers.set(actor.sessionId, walker);
    }
    if (walker.character !== actor.character) {
      walker.character = actor.character;
      const bones = actor.character?.bones;
      const left = bones?.get("foot_l");
      const right = bones?.get("foot_r");
      // (A rider's feet never touch the ground: steps every so often.)
      walker.feet = left && right && !actor.character?.ground ? [left, right].map((bone) => ({ bone, low: Infinity, down: true })) : null;
    }
    const p = actor.root.getAbsolutePosition();
    const had = walker.last !== null;
    // The move since last frame, taken before the last position is overwritten.
    const dx = had ? p.x - walker.last!.x : 0;
    const dz = had ? p.z - walker.last!.z : 0;
    walker.last = (walker.last ?? new Vector3()).copyFrom(p);
    if (!had) return;
    if (!actor.isAlive || !actor.character || !actor.root.isEnabled()) {
      // Dead, not shown yet, or hidden: it starts again from rest.
      walker.vx = walker.vz = 0;
      walker.fastSince = walker.fastAt = -1;
      return;
    }
    const moved = Math.hypot(dx, dz);
    if (moved / dt > JUMP && !actor.state.charging) {
      walker.vx = walker.vz = 0;
      walker.fastSince = walker.fastAt = -1;
      return;
    }
    // A correction from the server is a short burst of speed: each frame's sample is capped (not during a Charge).
    const sample = actor.state.charging ? 1 : Math.min(1, MAX_SAMPLE / Math.max(moved / dt, 1e-6));
    const k = 1 - Math.exp(-15 * dt);
    walker.vx += ((dx / dt) * sample - walker.vx) * k;
    walker.vz += ((dz / dt) * sample - walker.vz) * k;
    const speed = Math.hypot(walker.vx, walker.vz);
    if (!sandAt(p.x, p.z)) return;
    if (actor.state.charging) {
      // Pawing the ground before it runs: the sand flies behind it.
      if (moved / dt < PAWING.still) {
        this.paw(walker, p, actor.root.rotation.y, dt, actor.camp);
        walker.chargedAt = this.time;
        return;
      }
      // A jump (a correction) during the Charge does not flood the ground with puffs.
      this.charge(walker, p, Math.min(moved, CHARGE_TOP_SPEED * dt), actor.camp);
      walker.chargedAt = this.time;
      walker.fastAt = this.time;
      walker.fastX = walker.vx / Math.max(speed, 1e-3);
      walker.fastZ = walker.vz / Math.max(speed, 1e-3);
      return;
    }
    walker.wake = walker.cloud = 0;
    this.suddenStop(walker, p, speed, actor.camp);
    if (speed < MOVING) {
      walker.stepClock = 0;
      return;
    }
    for (const foot of this.steps(walker, p, dt)) this.step(foot, walker, speed, actor.camp);
  }

  // Feet that came down this frame (their position), or, without bones, a step every so often under the body.
  private steps(walker: Walker, root: Vector3, dt: number): Vector3[] {
    const out: Vector3[] = [];
    if (!walker.feet) {
      walker.stepClock -= dt;
      if (walker.stepClock <= 0) {
        walker.stepClock = STEP_TIME;
        out.push(root.clone());
      }
      return out;
    }
    for (const foot of walker.feet) {
      if (foot.bone.isDisposed()) continue;
      const at = liveBonePosition(foot.bone);
      const height = at.y - root.y;
      // The lowest lately: it rises slowly back (another animation, a slope).
      foot.low = Math.min(foot.low + dt * 0.2, height);
      if (foot.down && height > foot.low + FOOT_UP) foot.down = false;
      else if (!foot.down && height < foot.low + FOOT_DOWN) {
        foot.down = true;
        at.y = root.y;
        out.push(at);
      }
    }
    return out;
  }

  // A step: a small puff sent backwards; two bigger ones when running.
  private step(at: Vector3, walker: Walker, speed: number, camp: number) {
    const back = { x: -walker.vx / speed, z: -walker.vz / speed };
    const running = speed > RUNNING;
    const count = running ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const side = (Math.random() - 0.5) * 0.8;
      const push = running ? 1.1 : 0.6;
      this.add(
        at.x + back.x * 0.1,
        at.y + 0.1,
        at.z + back.z * 0.1,
        (back.x - back.z * side) * push,
        0.35 + Math.random() * 0.25,
        (back.z + back.x * side) * push,
        4,
        (running ? 0.24 : 0.17) * (0.8 + Math.random() * 0.4),
        running ? 0.6 : 0.45,
        camp,
      );
    }
  }

  // The Charge: a bow wave (puffs pushed off to both sides) and a cloud left behind that settles slowly.
  // The Guardian paws the ground on the spot: puffs kicked back from under each foot in turn.
  private paw(walker: Walker, at: Vector3, facing: number, dt: number, camp: number) {
    walker.pawClock -= dt;
    if (walker.pawClock > 0) return;
    walker.pawClock = PAWING.every;
    walker.pawSide = -walker.pawSide;
    const fx = Math.sin(facing);
    const fz = Math.cos(facing);
    for (let i = 0; i < PAWING.puffs; i++) {
      const back = PAWING.speed * (0.6 + Math.random() * 0.7);
      const aside = (Math.random() - 0.5) * 1.6;
      this.add(at.x - fz * walker.pawSide * -0.2 - fx * 0.3, at.y + 0.12, at.z + fx * walker.pawSide * -0.2 - fz * 0.3, -fx * back + fz * aside, 0.9, -fz * back - fx * aside, 4, 0.42 * (0.7 + Math.random() * 0.6), 0.55, camp);
    }
  }

  private charge(walker: Walker, at: Vector3, moved: number, camp: number) {
    const speed = Math.hypot(walker.vx, walker.vz);
    if (speed < 1e-3) return;
    const fx = walker.vx / speed;
    const fz = walker.vz / speed;
    walker.wake += moved;
    walker.cloud += moved;
    while (walker.wake >= WAKE_EVERY) {
      walker.wake -= WAKE_EVERY;
      for (const side of [-1, 1]) {
        const out = 2.6 + Math.random() * 0.8;
        this.add(at.x - fz * side * 0.3, at.y + 0.15, at.z + fx * side * 0.3, -fz * side * out - fx * 0.8, 0.5, fx * side * out - fz * 0.8, 5, 0.28 * (0.75 + Math.random() * 0.5), 0.5, camp);
      }
    }
    while (walker.cloud >= CLOUD_EVERY) {
      walker.cloud -= CLOUD_EVERY;
      // Scattered around the path, of uneven sizes and lives: a cloud, not a row of beads.
      const r = (spread: number) => (Math.random() - 0.5) * spread;
      this.add(at.x + r(1), at.y + 0.15, at.z + r(1), r(0.8), 0.2, r(0.8), 1.5, 0.4 * (0.6 + Math.random() * 0.6), 0.7 + Math.random() * 0.4, camp);
    }
  }

  // Braking hard or turning about after running: a crown of puffs along the ground.
  private suddenStop(walker: Walker, at: Vector3, speed: number, camp: number) {
    const recent = this.time - walker.fastAt < STOP_WINDOW;
    const fresh = this.time - walker.crownAt > CROWN_GAP && this.time - walker.chargedAt > CHARGE_END;
    if (recent && fresh) {
      const turned = speed > RUNNING * 0.8 && (walker.vx * walker.fastX + walker.vz * walker.fastZ) / speed < TURNED;
      if (speed >= STOPPED) walker.slowSince = -1;
      else if (walker.slowSince < 0) walker.slowSince = this.time;
      const stopped = walker.slowSince >= 0 && this.time - walker.slowSince >= STOP_HOLD;
      if (stopped || turned) {
        walker.slowSince = -1;
        walker.crownAt = this.time;
        walker.fastAt = -1;
        this.crown(at, 6, 0.24, 2.2, camp);
        return;
      }
    }
    if (speed <= RUNNING) walker.fastSince = -1;
    else if (walker.fastSince < 0) walker.fastSince = this.time;
    else if (this.time - walker.fastSince > FAST_FOR) {
      walker.fastAt = this.time;
      walker.fastX = walker.vx / speed;
      walker.fastZ = walker.vz / speed;
    }
  }

  private crown(at: Vector3, count: number, size: number, push: number, camp: number) {
    const turn = Math.random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const a = turn + (i / count) * Math.PI * 2;
      const out = push * (0.8 + Math.random() * 0.4);
      this.add(at.x + Math.cos(a) * 0.3, at.y + 0.12, at.z + Math.sin(a) * 0.3, Math.cos(a) * out, 0.3, Math.sin(a) * out, 4.5, size * (0.85 + Math.random() * 0.3), 0.6, camp);
    }
  }

  private add(x: number, y: number, z: number, vx: number, vy: number, vz: number, drag: number, size: number, life: number, camp: number) {
    // Full: the oldest makes room.
    if (this.puffs.length >= MAX_PUFFS) this.puffs.shift();
    this.puffs.push({ x, y, z, vx, vy, vz, drag, size, age: 0, life, tint: CAMP_TINTS[camp] ?? SAND_SHADE });
  }

  // The puffs move, swell then shrink to nothing.
  private animate(dt: number) {
    const puffs = this.puffs;
    let count = 0;
    for (let i = 0; i < puffs.length; i++) {
      const puff = puffs[i];
      puff.age += dt;
      if (puff.age >= puff.life) continue;
      const slow = Math.exp(-puff.drag * dt);
      puff.vx *= slow;
      puff.vz *= slow;
      puff.vy *= Math.exp(-1.5 * dt);
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.z += puff.vz * dt;
      const t = puff.age / puff.life;
      // Swells fast (a quarter of its life), then shrinks back to nothing.
      const grow = t < 0.25 ? 1 - (1 - t / 0.25) ** 2 : 1 - ((t - 0.25) / 0.75) ** 2;
      const s = puff.size * grow;
      const m = count * 16;
      const matrices = this.matrices;
      matrices.fill(0, m, m + 16);
      // Somewhat flattened: dust hugs the ground.
      matrices[m] = s;
      matrices[m + 5] = s * 0.8;
      matrices[m + 10] = s;
      matrices[m + 12] = puff.x;
      matrices[m + 13] = puff.y;
      matrices[m + 14] = puff.z;
      matrices[m + 15] = 1;
      const c = count * 4;
      this.colors[c] = puff.tint.r;
      this.colors[c + 1] = puff.tint.g;
      this.colors[c + 2] = puff.tint.b;
      this.colors[c + 3] = 1;
      puffs[count++] = puff;
    }
    puffs.length = count;
    this.mesh.setEnabled(count > 0);
    this.mesh.thinInstanceCount = count;
    if (count) {
      this.mesh.thinInstanceBufferUpdated("matrix");
      this.mesh.thinInstanceBufferUpdated("color");
    }
  }

  private light(lights: readonly PointLight[]) {
    if (!this.puffs.length) return;
    const scene = this.mesh.getScene();
    const hemi = scene.getLightByName("hemi") as HemisphericLight | null;
    const sun = scene.getLightByName("sun") as DirectionalLight | null;
    const sky = hemi?.isEnabled() ? hemi.intensity : 0;
    if (hemi) {
      hemi.diffuse.scaleToRef(sky, this.sky);
      hemi.groundColor.scaleToRef(sky, this.groundLight);
    } else {
      this.sky.set(0.5, 0.5, 0.5);
      this.groundLight.set(0.5, 0.5, 0.5);
    }
    const shine = sun?.isEnabled() ? sun.intensity * SUN_ON_DUST : 0;
    if (sun) sun.diffuse.scaleToRef(shine, this.sunColor);
    else this.sunColor.set(0, 0, 0);
    this.material.setColor3("sky", this.sky);
    this.material.setColor3("groundLight", this.groundLight);
    this.material.setColor3("sunColor", this.sunColor);
    this.material.setVector3("sunDirection", sun ? sun.direction.normalizeToRef(this.sunDirection) : DOWN);
    for (let i = 0; i < 3; i++) {
      const light = lights[i];
      const on = light && light.intensity > 0 ? light.intensity * SPELL_ON_DUST : 0;
      this.lightPositions[i * 3] = light?.position.x ?? 0;
      this.lightPositions[i * 3 + 1] = light?.position.y ?? 0;
      this.lightPositions[i * 3 + 2] = light?.position.z ?? 0;
      this.lightColors[i * 3] = (light?.diffuse.r ?? 0) * on;
      this.lightColors[i * 3 + 1] = (light?.diffuse.g ?? 0) * on;
      this.lightColors[i * 3 + 2] = (light?.diffuse.b ?? 0) * on;
      this.lightRanges[i] = light?.range ?? 1;
    }
    this.material.setArray3("lightPosition", this.lightPositions);
    this.material.setArray3("lightColor", this.lightColors);
    this.material.setFloats("lightRange", this.lightRanges);
  }
}
