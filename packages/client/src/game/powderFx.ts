import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { AUTO_SHOT_RELEASE, autoShotFlight } from "@arena/shared";
import { BILLOWS, BILLOW_GLSL } from "./billows";
import { refreshWorld } from "./bones";
import { BODY_CENTER } from "./codeVisuals";
import type { SpellLight } from "./spellLights";
import { SpriteLayer } from "./spriteLayer";
import { twin, type Rehearsal } from "./rehearsal";

// What the Nightrunner shoots is no magic (the designer, 2026-12-30): fire, lead and smoke out of the blunderbuss, a bolt of
// wood and steel out of the crossbow, that stays planted a moment in what it hits.

// Shape 0: a tongue of fire along its x (0 at the muzzle); 1: the burst at the muzzle, facing the camera; 2: hot lead or a
// spark, its head at the far end. vLook: shape, alpha, heat (1 white-hot, 0 dying), seed.
Effect.ShadersStore.powderFireFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
uniform float time;
vec3 fire(float heat) {
  vec3 tone = heat > 0.72 ? vec3(1.0, 0.97, 0.78) : heat > 0.46 ? vec3(1.0, 0.8, 0.28) : heat > 0.2 ? vec3(1.0, 0.48, 0.1) : vec3(0.78, 0.18, 0.05);
  return tone * color;
}
void main() {
  float seed = vLook.w;
  float heat;
  if (vLook.x < 0.5) {
    float along = vUV.x * 0.5 + 0.5;
    float ragged = 0.16 * sin(along * 15.0 + seed * 7.0) + 0.1 * sin(along * 31.0 - seed * 11.0);
    float half_ = pow(max(along, 0.0), 0.45) * pow(max(1.0 - along, 0.0), 0.75) * 1.45 * (1.0 + ragged);
    float inside = 1.0 - abs(vUV.y + 0.12 * sin(along * 9.0 + seed * 5.0) * along) / max(half_, 0.001);
    if (inside < 0.0) discard;
    heat = inside * 0.75 + (1.0 - along) * 0.45 - 0.32 * (1.0 - vLook.z);
  } else if (vLook.x < 1.5) {
    float r = length(vUV);
    float a = atan(vUV.y, vUV.x) + seed;
    float spikes = 0.42 + 0.3 * pow(abs(sin(a * 3.5)), 3.0) + 0.24 * pow(abs(sin(a * 5.0 + 1.3)), 4.0);
    if (r > spikes) discard;
    heat = 1.15 - r / spikes - 0.3 * (1.0 - vLook.z);
  } else {
    float along = vUV.x * 0.5 + 0.5;
    float inside = 1.0 - abs(vUV.y) / max(0.001, smoothstep(0.0, 0.85, along) * sqrt(max(0.0, 1.0 - pow(max(along, 0.0), 8.0))));
    if (inside < 0.0) discard;
    heat = along * 0.7 + inside * 0.3 - 0.5 * (1.0 - vLook.z);
  }
  gl_FragColor = vec4(fire(heat), vLook.y);
}`;

// Shape below 8: a puff (its whole part: which picture; the rest: how much of it has worn away); 8: the air behind a bolt.
Effect.ShadersStore.powderSmokeFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
${BILLOW_GLSL}
void main() {
  if (vLook.x > 7.5) {
    float along = vUV.x * 0.5 + 0.5;
    float a = (1.0 - vUV.y * vUV.y) * along * along;
    gl_FragColor = vec4(vec3(0.95, 0.96, 0.92), a * vLook.y);
    return;
  }
  vec4 puff = billow(floor(vLook.x), vUV);
  float gone = fract(vLook.x);
  float a = puff.a * smoothstep(gone, gone + 0.4, puff.b + 0.41);
  float light = puff.r;
  vec3 tone = color * (0.5 + 0.24 * smoothstep(0.2, 0.32, light) + 0.24 * smoothstep(0.42, 0.55, light) + 0.22 * smoothstep(0.66, 0.8, light));
  // Lit by the fire while it is fresh.
  tone = mix(tone, vec3(1.0, 0.62, 0.24), vLook.z);
  gl_FragColor = vec4(tone, a * vLook.y);
}`;

interface Bit {
  kind: "tongue" | "star" | "lead" | "spark" | "puff";
  age: number;
  life: number;
  at: Vector3;
  // Its speed (m/s) and how fast the air stops it (per second); how it falls (m/s², below 0: it rises).
  speed: Vector3;
  drag: number;
  fall: number;
  // Tongue: its tip from its foot; the others: not used.
  reach: Vector3;
  size: number;
  grown: number;
  seed: number;
  heat: number;
}

const FLASH = { color: new Color3(1, 0.62, 0.22), radius: 7.5, intensity: 1.7, time: 0.16 };
const GRAVITY = 9;
const LEAD = 9;
const FAN = 0.2;
const REACH = 7;
const LEAD_SPEED = 75;
const NONE = new Vector3();

export class PowderFx {
  private readonly fire: SpriteLayer;
  private readonly smoke: SpriteLayer;
  private bits: Bit[] = [];
  private flashes: { at: Vector3; age: number }[] = [];
  private wakes: { from: Vector3; to: Vector3; alpha: number }[] = [];
  private time = 0;
  private busy = false;
  private readonly end = new Vector3();

  constructor(scene: Scene, billows: RawTexture) {
    // ("fx-": it takes the glow of the spells, see spellGlow.ts; the smoke must not.)
    this.fire = new SpriteLayer(scene, "fx-powder-fire", "powderFire", Color3.White(), 160);
    this.smoke = new SpriteLayer(scene, "powder-smoke", "powderSmoke", new Color3(0.8, 0.76, 0.72), 160, { name: "billows", texture: billows, round: true });
  }

  // The blunderbuss goes off: from its muzzle towards aim (a unit); the target is `gap` m away. near: how hard it strikes (0 to 1).
  blast(muzzle: Vector3, aim: Vector3, gap: number, near: number) {
    const across = Vector3.Cross(aim, Vector3.UpReadOnly).normalize();
    const rise = Vector3.Cross(across, aim);
    const way = (aside: number, up: number) => aim.add(across.scale(aside)).addInPlace(rise.scale(up)).normalize();
    const r = Math.random;
    this.flashes.push({ at: muzzle.add(aim.scale(0.5)), age: 0 });
    this.add("star", 0.09, muzzle.add(aim.scale(0.15)), { size: 1.9, heat: 1 });
    // The fire: one long tongue ahead, others about it.
    for (let i = 0; i < 6; i++) {
      const length = i ? 1.1 + 0.8 * r() : 2.7;
      this.add("tongue", i ? 0.1 + 0.05 * r() : 0.14, muzzle, { reach: way(i ? (r() - 0.5) * 1.1 : 0, i ? (r() - 0.5) * 0.8 : 0).scale(length), size: i ? 0.55 : 0.95, heat: 1 });
    }
    // The lead, fanning out.
    const reach = Math.min(REACH, Math.max(gap, 3));
    for (let i = 0; i < LEAD; i++) {
      const speed = way(((i / (LEAD - 1)) * 2 - 1) * FAN, (r() - 0.5) * 0.12).scale(LEAD_SPEED * (0.85 + 0.3 * r()));
      this.add("lead", (reach * (0.8 + 0.2 * r())) / LEAD_SPEED, muzzle.add(aim.scale(0.4)), { speed, size: 0.13, heat: 0.9 });
    }
    for (let i = 0; i < 12; i++) this.add("spark", 0.18 + 0.25 * r(), muzzle, { speed: way((r() - 0.5) * 1.5, r() * 0.9 - 0.2).scale(5 + 9 * r()), drag: 3, fall: GRAVITY, size: 0.07, heat: 0.8 });
    // A brief cloud: thrown out of the barrel, stopped by the air, then it rises and wears away.
    for (let i = 0; i < 11; i++) {
      const far = i / 10;
      this.add("puff", 0.55 + 0.5 * r(), muzzle.add(aim.scale(0.2)), { speed: way((r() - 0.5) * (0.4 + 0.5 * far), (r() - 0.35) * 0.5).scale(1.5 + 8.5 * far), drag: 5.5, fall: -1.1, size: 0.35, grown: 1 + 0.6 * r(), heat: 0.75 });
    }
    // Where it lands: sparks thrown back, and dust.
    const hit = muzzle.add(aim.scale(Math.max(0, gap - 0.45)));
    this.strike(hit, aim, 5 + Math.round(9 * near), 2 + Math.round(3 * near), 0.9 + 0.7 * near);
  }

  // Something hard hits: sparks and dust thrown back along aim.
  strike(at: Vector3, aim: Vector3, sparks: number, puffs: number, scale = 1) {
    const r = Math.random;
    const back = () => new Vector3(-aim.x + (r() - 0.5) * 1.6, 0.35 + r() * 0.9, -aim.z + (r() - 0.5) * 1.6).normalize();
    for (let i = 0; i < sparks; i++) this.add("spark", 0.14 + 0.2 * r(), at, { speed: back().scale((4 + 6 * r()) * scale), drag: 2, fall: GRAVITY, size: 0.07, heat: 0.75 });
    for (let i = 0; i < puffs; i++) this.add("puff", 0.3 + 0.25 * r(), at, { speed: back().scale(2.4 * scale), drag: 5, fall: -0.5, size: 0.2, grown: 0.6 * scale });
  }

  // The air behind a bolt, this frame only.
  wake(from: Vector3, to: Vector3, alpha: number) {
    this.wakes.push({ from: from.clone(), to: to.clone(), alpha });
  }

  private add(kind: Bit["kind"], life: number, at: Vector3, given: Partial<Bit>) {
    this.bits.push({ kind, age: 0, life, at: at.clone(), speed: NONE.clone(), drag: 0, fall: 0, reach: NONE, size: 1, grown: given.size ?? 1, seed: Math.random() * 6.28, heat: 0, ...given });
  }

  update(dt: number) {
    for (const flash of this.flashes) flash.age += dt;
    this.flashes = this.flashes.filter((one) => one.age < FLASH.time);
    if (!this.bits.length && !this.wakes.length && !this.busy) return;
    this.busy = this.bits.length > 0 || this.wakes.length > 0;
    this.time += dt;
    this.fire.begin();
    this.smoke.begin();
    this.bits = this.bits.filter((bit) => (bit.age += dt) < bit.life);
    for (const bit of this.bits) {
      const t = bit.age / bit.life;
      const slow = Math.exp(-bit.drag * dt);
      bit.speed.scaleInPlace(slow);
      bit.speed.y -= bit.fall * dt;
      bit.at.addInPlaceFromFloats(bit.speed.x * dt, bit.speed.y * dt, bit.speed.z * dt);
      const { x, y, z } = bit.at;
      switch (bit.kind) {
        case "tongue": {
          // Out at once, then it shrinks from its foot.
          const out = Math.min(1, 0.55 + t * 1.6);
          bit.reach.scaleToRef(out, this.end).addInPlace(bit.at);
          this.fire.along(0, bit.at, this.end, bit.size * (1 - 0.55 * t * t), 1 - t * t * t, 1 - t, bit.seed);
          break;
        }
        case "star":
          this.fire.facing(1, x, y, z, bit.size * (0.7 + 0.5 * t), bit.size * (0.7 + 0.5 * t), 0, 1 - t * t, 1 - t, bit.seed);
          break;
        case "lead":
        case "spark": {
          // Drawn out behind it by its speed.
          bit.speed.scaleToRef(-(bit.kind === "lead" ? 0.016 : 0.03), this.end).addInPlace(bit.at);
          this.fire.along(2, this.end, bit.at, bit.size, 1 - t * t, bit.heat * (1 - t), bit.seed);
          break;
        }
        case "puff": {
          const s = 1 - t;
          const size = bit.size + (bit.grown - bit.size) * (1 - s * s * s);
          // (Off the whole numbers: the shader reads the picture in it.)
          const worn = Math.min(0.97, Math.max(0.02, (t - 0.3) / 0.7));
          this.smoke.facing((Math.floor(bit.seed * 10) % BILLOWS) + worn, x, y, z, size, size, 0.6 * Math.sin(bit.seed), 0.92, bit.heat * Math.max(0, 1 - bit.age / 0.14), bit.seed);
          break;
        }
      }
    }
    for (const { from, to, alpha } of this.wakes) this.smoke.along(8, from, to, 0.16, alpha, 0, 0);
    this.wakes = [];
    this.fire.flush(this.time);
    this.smoke.flush(this.time);
  }

  lights(out: SpellLight[]) {
    for (const { at, age } of this.flashes) out.push({ x: at.x, y: at.y, z: at.z, radius: FLASH.radius, intensity: FLASH.intensity * (1 - age / FLASH.time), color: FLASH.color });
  }

  clear() {
    this.bits = [];
    this.flashes = [];
    this.wakes = [];
    this.fire.clear();
    this.smoke.clear();
  }

  dispose() {
    this.fire.dispose();
    this.smoke.dispose();
  }
}

// ---- The bolt of the crossbow.

Effect.ShadersStore.quarrelVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec4 color;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vNormal;
varying vec3 vColor;
void main() {
  vNormal = mat3(world) * normal;
  vColor = color.rgb;
  gl_Position = viewProjection * world * vec4(position, 1.0);
}`;
Effect.ShadersStore.quarrelFragmentShader = `
precision highp float;
varying vec3 vNormal;
varying vec3 vColor;
void main() {
  float light = dot(normalize(vNormal), normalize(vec3(0.4, 1.0, 0.3)));
  gl_FragColor = vec4(vColor * (light > 0.35 ? 1.15 : light > -0.2 ? 0.85 : 0.55), 1.0);
}`;

// Larger than life, to be seen from the game's camera (m): from its tip (the origin) back along -y.
const LENGTH = 1;
// Its tip stops this far before the middle of the body.
const IN_BODY = 0.22;
// Planted: it quivers, stays, then is gone (s).
const PLANTED = 1.1;
const GONE = 0.18;

interface Quarrel {
  by: string;
  age: number;
  // When it leaves, and how long it flies (0 until it has left; fixed beforehand for the Contract).
  release: number;
  flight: number;
  speed?: number;
  nose: () => Vector3 | null;
  target: TransformNode;
  from: Vector3;
  mesh: Mesh | null;
  planted: number | null;
  // Where it is planted and which way it points, from its target (null: from the world).
  hold: { at: Vector3; way: Vector3; inTarget: boolean };
  stopAt?: Vector3;
  // It was already in the air then: it is planted there at once.
  cut?: boolean;
  // A bolt of the ballista: bigger, its feathers the red of the Builder.
  heavy: boolean;
}

export class QuarrelFx {
  private readonly bases: { light: Mesh | null; heavy: Mesh | null } = { light: null, heavy: null };
  private material: ShaderMaterial | null = null;
  private quarrels: Quarrel[] = [];
  private readonly to = new Vector3();
  private readonly way = new Vector3();
  private readonly tail = new Vector3();
  private readonly shake = new Quaternion();

  constructor(private scene: Scene, private powder: PowderFx) {}

  // The crossbow shoots at target: nose gives where from, as the bolt leaves.
  shoot(nose: () => Vector3 | null, target: TransformNode, by = "", release = AUTO_SHOT_RELEASE, flight = 0, speed?: number, heavy = false) {
    this.quarrels.push({ by, heavy, age: 0, release, flight, speed, nose, target, from: new Vector3(), mesh: null, planted: null, hold: { at: new Vector3(), way: new Vector3(), inTarget: false } });
  }

  // The first one in the air from this shooter to this target is stopped here, and stays planted there.
  stop(by: string, target: TransformNode, at: Vector3) {
    const one = this.quarrels.find((q) => q.by === by && q.target === target && q.planted === null && !q.stopAt);
    if (!one) return;
    one.stopAt = at.clone();
    one.cut = !!one.mesh;
  }

  // This target has fallen or changed shape: what is planted in it would hang in the air.
  drop(target: TransformNode) {
    for (const one of this.quarrels) if (one.target === target && one.planted !== null && one.hold.inTarget) one.planted = Math.min(one.planted, one.age - PLANTED);
  }

  update(dt: number) {
    if (!this.quarrels.length) return;
    this.quarrels = this.quarrels.filter((one) => this.step(one, dt));
  }

  // false: it is over.
  private step(one: Quarrel, dt: number): boolean {
    one.age += dt;
    // (Its target gone, what was planted in it has gone with it.)
    if (one.target.isDisposed() || one.mesh?.isDisposed()) {
      one.mesh?.dispose();
      return false;
    }
    if (one.age < one.release) return true;
    if (one.planted !== null) {
      const since = one.age - one.planted;
      const mesh = one.mesh!;
      if (since > PLANTED + GONE) {
        mesh.dispose();
        return false;
      }
      // It moves with what it is in. (Never its child: a character that leaves disposes of the materials of its children,
      // and all the bolts share theirs.)
      if (one.hold.inTarget) {
        // (Vanished: it would give her away.)
        if (!one.target.isEnabled()) {
          mesh.dispose();
          return false;
        }
        const world = refreshWorld(one.target);
        Vector3.TransformCoordinatesToRef(one.hold.at, world, mesh.position);
        Vector3.TransformNormalToRef(one.hold.way, world, this.way);
        this.way.normalize();
      } else this.way.copyFrom(one.hold.way);
      Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, this.way, mesh.rotationQuaternion!);
      Quaternion.RotationAxisToRef(SIDE, 0.16 * Math.sin(since * 75) * Math.exp(-since * 9), this.shake);
      mesh.rotationQuaternion!.multiplyInPlace(this.shake);
      const left = since > PLANTED ? Math.max(0.01, 1 - (since - PLANTED) / GONE) : 1;
      mesh.scaling.setAll(left);
      return true;
    }
    this.to.copyFrom(one.stopAt ?? one.target.getAbsolutePosition());
    if (!one.stopAt) this.to.y += BODY_CENTER;
    if (!one.mesh) {
      one.from.copyFrom(one.nose() ?? this.to);
      one.flight ||= autoShotFlight(Vector3.Distance(one.from, this.to), one.speed);
      one.mesh = this.make(one.heavy ? "heavy" : "light");
    }
    this.to.subtractToRef(one.from, this.way);
    const distance = this.way.length();
    if (distance < 1e-3) this.way.set(0, 0, 1);
    else this.way.scaleInPlace(1 / distance);
    const mesh = one.mesh;
    const share = one.cut ? 1 : Math.min(1, (one.age - one.release) / Math.max(0.01, one.flight));
    const ahead = share * Math.max(0, distance - (one.stopAt ? 0 : IN_BODY));
    mesh.position.copyFrom(one.from).addInPlace(this.way.scaleToRef(ahead, this.tail));
    Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, this.way, mesh.rotationQuaternion!);
    // (It does not come out of the back of the crossbow.)
    mesh.scaling.set(1, Math.min(1, 0.4 + ahead), 1);
    if (share < 1) {
      this.tail.copyFrom(one.from).addInPlace(this.way.scale(Math.max(0, ahead - 3.2)));
      this.powder.wake(this.tail, mesh.position, 0.5);
      return true;
    }
    // Planted.
    mesh.scaling.setAll(1);
    this.powder.strike(mesh.position.subtract(this.way.scale(0.2)), this.way, 4, 3, 0.8);
    one.hold.inTarget = !one.stopAt;
    one.hold.at.copyFrom(mesh.position);
    one.hold.way.copyFrom(this.way);
    if (one.hold.inTarget) {
      const back = Matrix.Invert(refreshWorld(one.target));
      Vector3.TransformCoordinatesToRef(mesh.position, back, one.hold.at);
      Vector3.TransformNormalToRef(this.way, back, one.hold.way);
    }
    one.planted = one.age;
    return true;
  }

  rehearse(): Rehearsal {
    const mesh = this.make("light");
    return { meshes: [mesh], done: () => mesh.dispose() };
  }

  private make(kind: "light" | "heavy"): Mesh {
    const base = (this.bases[kind] ??= this.build(kind === "heavy"));
    const mesh = twin(base, "quarrel");
    mesh.rotationQuaternion = new Quaternion();
    mesh.isPickable = false;
    mesh.setEnabled(true);
    return mesh;
  }

  private build(heavy: boolean): Mesh {
    const part = (options: Parameters<typeof CreateCylinder>[1], y: number, color: Color3) => {
      const mesh = CreateCylinder("quarrel-part", { tessellation: 7, ...options }, this.scene);
      mesh.bakeTransformIntoVertices(TRANSLATE(y));
      return paint(mesh, color);
    };
    const wood = new Color3(0.5, 0.31, 0.17);
    const steel = new Color3(0.72, 0.75, 0.8);
    const jade = new Color3(0.2, 0.85, 0.56);
    const parts = [
      part({ height: LENGTH * 0.8, diameter: 0.08 }, -LENGTH * 0.58, wood),
      part({ height: LENGTH * 0.2, diameterTop: 0, diameterBottom: 0.17, tessellation: 4 }, -LENGTH * 0.1, steel),
      part({ height: LENGTH * 0.05, diameter: 0.105 }, -LENGTH * 0.21, steel),
    ];
    const feathers = heavy ? new Color3(0.86, 0.3, 0.14) : jade;
    // Three feathers, in the color of its master.
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const [top, foot, edge, corner] = [-LENGTH * 0.7, -LENGTH * 0.97, -LENGTH * 0.82, -LENGTH * 1.03];
      const out = 0.17;
      const flat = [0, top, 0, c * out, edge, s * out, c * out, corner, s * out, 0, foot, 0];
      const data = new VertexData();
      // (Both sides.)
      data.positions = [...flat, ...flat];
      data.normals = [...Array(4).fill([-s, 0.3, c]).flat(), ...Array(4).fill([s, 0.3, -c]).flat()];
      data.indices = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6];
      const mesh = new Mesh("quarrel-part", this.scene);
      data.applyToMesh(mesh);
      parts.push(paint(mesh, feathers));
    }
    const base = Mesh.MergeMeshes(parts, true)!;
    base.name = "quarrel";
    if (heavy) base.bakeTransformIntoVertices(Matrix.Scaling(1.9, 1.5, 1.9));
    this.material ??= new ShaderMaterial("quarrel", this.scene, { vertex: "quarrel", fragment: "quarrel" }, { attributes: ["position", "normal", "color"], uniforms: ["world", "viewProjection"] });
    this.material.backFaceCulling = false;
    base.material = this.material;
    base.isPickable = false;
    base.setEnabled(false);
    return base;
  }

  clear() {
    for (const { mesh } of this.quarrels) mesh?.dispose();
    this.quarrels = [];
  }

  dispose() {
    this.clear();
    this.bases.light?.dispose();
    this.bases.heavy?.dispose();
    this.material?.dispose();
    this.bases.light = this.bases.heavy = null;
    this.material = null;
  }
}

const SIDE = new Vector3(1, 0, 0);
const TRANSLATE = (y: number) => Matrix.Translation(0, y, 0);

// One color all over, and only what its shader reads (to merge its parts).
function paint(mesh: Mesh, color: Color3): Mesh {
  const count = mesh.getTotalVertices();
  mesh.setVerticesData("color", Array.from({ length: count }, () => [color.r, color.g, color.b, 1]).flat());
  if (mesh.isVerticesDataPresent("uv")) mesh.removeVerticesData("uv");
  return mesh;
}
