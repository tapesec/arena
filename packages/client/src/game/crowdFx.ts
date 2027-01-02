import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { CreateIcoSphere } from "@babylonjs/core/Meshes/Builders/icoSphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { Scene } from "@babylonjs/core/scene";
import { SHOP, type CrowdThrow } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import { twin, type Rehearsal } from "./rehearsal";
import type { FxMarks } from "./fxMarks";
import { GroundHits } from "./fxBits";
import { PotionFx, type Drinker } from "./potionFx";
import type { SpellLight } from "./spellLights";
import type { Puffs } from "./worksFx";

// What was bought in the shop, seen in the fight: the stone and the banana flying from the stands, the peels on the sand,
// and the potions drunk (potionFx.ts). Shapes made here: nothing to download.

// Rise of a throw in the middle of its way (m): the stone goes straight to its prey, the banana is lobbed.
const ARC = { stone: 0.9, banana: 3.2 };
// Turns on the way.
const SPIN = { stone: 1.5, banana: 2.5 };
// The peel settles in this long (s).
const SETTLES = 0.22;
// The ribbon behind them: its palette, and its width (m).
const TRAIL = { stone: ["ambre", 0.5], banana: ["pretre", 0.36] } as const;
const SHOCK = new Color3(1, 0.72, 0.35);

interface Thrown {
  mesh: Mesh;
  item: CrowdThrow["item"];
  from: Vector3;
  to: Vector3;
  age: number;
  flight: number;
}
interface Peel {
  mesh: Mesh;
  ring: Mesh;
  age: number;
}

export class CrowdFx {
  private readonly stone: Mesh;
  private readonly banana: Mesh;
  private readonly peel: Mesh;
  private readonly ring: Mesh;
  private readonly materials: StandardMaterial[] = [];
  private readonly thrown: Thrown[] = [];
  private readonly peels = new Map<string, Peel>();
  private heightAt: (x: number, z: number) => number = () => 0;

  private readonly hits: GroundHits;
  readonly potions: PotionFx;

  constructor(private scene: Scene, private bolts: BoltFx, marks: FxMarks, private puffs: Puffs) {
    this.hits = new GroundHits(scene, marks, (x, z) => this.heightAt(x, z));
    this.potions = new PotionFx(scene, this.hits);
    const yellow = this.material("banana", Color3.White(), 0.42);
    this.stone = pebble(scene);
    this.stone.material = this.material("crowd-stone", new Color3(0.72, 0.68, 0.66), 0.3);
    this.banana = wholeBanana(scene);
    this.banana.material = yellow;
    this.peel = openPeel(scene);
    this.peel.material = yellow;
    this.ring = CreateTorus("peel-ring", { diameter: SHOP.banana.radius * 2, thickness: 0.045, tessellation: 32 }, scene);
    const light = this.material("peel-ring", new Color3(1, 0.85, 0.3), 1);
    light.alpha = 0.55;
    this.ring.material = light;
    for (const model of [this.stone, this.banana, this.peel, this.ring]) {
      model.isPickable = false;
      model.setEnabled(false);
    }
  }

  // Shown once under the ground while the game loads: nothing left to make ready at the first throw.
  rehearse(): Rehearsal {
    const meshes = [this.stone, this.banana, this.peel, this.ring].map((model) => {
      const mesh = twin(model, `${model.name}-rehearsal`);
      mesh.position.y = -60;
      mesh.alwaysSelectAsActiveMesh = true;
      return mesh;
    });
    const potions = this.potions.rehearse();
    return {
      meshes: [...meshes, ...potions.meshes],
      done: () => {
        for (const mesh of meshes) mesh.dispose();
        potions.done();
      },
    };
  }

  // hand: where whoever throws it holds it.
  throw({ item, to, flight }: CrowdThrow, hand: { x: number; y: number; z: number }) {
    const mesh = twin(this[item], `thrown-${item}`);
    mesh.setEnabled(true);
    const from = new Vector3(hand.x, hand.y, hand.z);
    mesh.position.copyFrom(from);
    const end = new Vector3(to.x, this.heightAt(to.x, to.z) + 0.15, to.z);
    this.thrown.push({ mesh, item, from, to: end, age: 0, flight });
    const [palette, width] = TRAIL[item];
    this.bolts.streak(palette, from, end, flight, { width, arc: ARC[item], tail: 0.6, fade: 0.2 });
    this.bolts.burst(palette, from, Vector3.Up(), 0.8, false);
  }

  // The peels, as the server has them.
  sync(peels: Map<string, { x: number; z: number }> | undefined, heightAt: (x: number, z: number) => number) {
    this.heightAt = heightAt;
    peels?.forEach(({ x, z }, id) => {
      if (this.peels.has(id)) return;
      const mesh = twin(this.peel, `peel-${id}`);
      const ring = twin(this.ring, `peel-ring-${id}`);
      const y = heightAt(x, z);
      mesh.position.set(x, y + 0.03, z);
      mesh.rotation.y = Number(id) * 1.7;
      ring.position.set(x, y + 0.04, z);
      mesh.setEnabled(true);
      ring.setEnabled(true);
      this.peels.set(id, { mesh, ring, age: 0 });
    });
    for (const [id, { mesh, ring }] of this.peels) {
      if (peels?.has(id)) continue;
      // (Gone under a foot, or with the round.)
      this.puffs(mesh.position.clone(), Vector3.Up(), 3, 0.7);
      mesh.dispose();
      ring.dispose();
      this.peels.delete(id);
    }
  }

  drink(item: string, drinker: Drinker) {
    this.potions.drink(item, drinker);
  }

  lights(out: SpellLight[]) {
    this.potions.lights(out);
    this.hits.lights(out);
  }

  update(dt: number) {
    this.potions.update(dt);
    this.hits.update(dt);
    for (let i = this.thrown.length - 1; i >= 0; i--) {
      const flying = this.thrown[i];
      const { mesh, item, from, to, flight } = flying;
      flying.age += dt;
      const t = flying.age / flight;
      if (t >= 1) {
        if (item === "stone") {
          // (The ring is as wide as the blow.)
          this.puffs(to, Vector3.Up(), 9, 1.5);
          this.bolts.burst("ambre", to.add(new Vector3(0, 0.4, 0)), Vector3.Up(), 1.3, false);
          this.hits.ring(to, SHOP.stone.radius * 1.15, 0.4, SHOCK);
          this.hits.crack(to, SHOP.stone.radius * 0.9, 6, 1.2);
        }
        mesh.dispose();
        this.thrown.splice(i, 1);
        continue;
      }
      Vector3.LerpToRef(from, to, t, mesh.position);
      mesh.position.y += ARC[item] * 4 * t * (1 - t);
      const turn = t * SPIN[item] * 2 * Math.PI;
      mesh.rotation.set(turn, turn * 0.4, item === "banana" ? 0.6 : 0);
    }
    for (const peel of this.peels.values()) {
      if (peel.age > SETTLES) continue;
      peel.age += dt;
      const s = Math.min(1, peel.age / SETTLES);
      peel.mesh.scaling.set(0.5 + 0.5 * s, 1.6 - 0.6 * s, 0.5 + 0.5 * s);
    }
  }

  dispose() {
    this.potions.dispose();
    this.hits.clear();
    for (const { mesh } of this.thrown) mesh.dispose();
    for (const { mesh, ring } of this.peels.values()) {
      mesh.dispose();
      ring.dispose();
    }
    for (const model of [this.stone, this.banana, this.peel, this.ring]) model.dispose();
    for (const material of this.materials) material.dispose();
  }

  // glow: its own light, to be seen at night as by day.
  private material(name: string, color: Color3, glow: number): StandardMaterial {
    const material = new StandardMaterial(name, this.scene);
    material.diffuseColor = color;
    material.emissiveColor = color.scale(glow);
    material.specularColor = Color3.Black();
    material.disableLighting = glow >= 1;
    material.backFaceCulling = false;
    this.materials.push(material);
    return material;
  }
}

// A rough stone, with flat faces.
function pebble(scene: Scene): Mesh {
  const mesh = CreateIcoSphere("crowd-stone", { radius: 0.3, subdivisions: 2, flat: true, updatable: true }, scene);
  const at = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  for (let i = 0; i < at.length; i += 3) {
    // (The same push for the corners that meet.)
    const push = 1 + 0.16 * Math.sin(at[i] * 17 + at[i + 1] * 29 + at[i + 2] * 23);
    at[i] *= push * 1.15;
    at[i + 1] *= push * 0.85;
    at[i + 2] *= push;
  }
  mesh.updateVerticesData(VertexBuffer.PositionKind, at);
  mesh.convertToFlatShadedMesh();
  return mesh;
}

type Shade = readonly [number, number, number];
const SKIN: Shade = [1, 0.8, 0.14];
const RIDGE: Shade = [1, 0.9, 0.38];
const SHADED: Shade = [0.86, 0.58, 0.08];
const FLESH: Shade = [1, 0.95, 0.74];
const VEIN: Shade = [0.9, 0.76, 0.42];
const BROWN: Shade = [0.34, 0.2, 0.08];
const GREEN: Shade = [0.66, 0.76, 0.2];
const mixed = (a: Shade, b: Shade, k: number): Shade => [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * Math.max(0, Math.min(1, k))) as unknown as Shade;

// A whole banana: five soft edges, a stalk a little green, brown at both ends.
function wholeBanana(scene: Scene): Mesh {
  const ROWS = 20;
  const AROUND = 10;
  const [radius, angle] = [0.46, 2.1];
  const shape = new Shape();
  for (let i = 0; i <= ROWS; i++) {
    const t = i / ROWS;
    const a = (t - 0.5) * angle;
    const out = new Vector3(Math.sin(a), -Math.cos(a), 0);
    const middle = out.scale(radius).addInPlaceFromFloats(0, radius, 0);
    // Stalk, belly, then the blunt end.
    const thick = t < 0.14 ? 0.04 + 0.012 * (0.14 - t) * 7 : 0.04 + 0.1 * Math.sin(Math.PI * Math.min(1, (t - 0.14) / 0.88)) ** 0.55;
    for (let j = 0; j <= AROUND; j++) {
      const b = (j / AROUND) * Math.PI * 2;
      const edge = j % 2 === 0;
      const r = thick * (edge ? 1.07 : 0.95);
      const skin = mixed(mixed(edge ? RIDGE : SKIN, SHADED, edge ? 0 : 0.25), GREEN, 1 - (t - 0.1) / 0.14);
      shape.add(middle.add(out.scale(Math.cos(b) * r)).addInPlaceFromFloats(0, 0, Math.sin(b) * r), t < 0.03 || t > 0.965 ? BROWN : skin);
    }
  }
  shape.grid(0, ROWS, AROUND);
  return shape.mesh("crowd-banana", scene);
}

// Open on the sand: its stalk up in the middle, and five strips that fall around it, each its own way, yellow outside, the
// pale flesh showing where they curl.
// over: turned over, its flesh to the sky.
const STRIPS = [
  { way: 0.2, length: 0.66, width: 0.15, curl: 0.16, twist: 0.25 },
  { way: 1.5, length: 0.56, width: 0.14, curl: 0.05, twist: -0.5, over: true },
  { way: 2.6, length: 0.7, width: 0.15, curl: 0.2, twist: 0.1 },
  { way: 3.95, length: 0.6, width: 0.15, curl: 0.12, twist: 0.55, over: true },
  { way: 5.2, length: 0.64, width: 0.15, curl: 0.24, twist: -0.3 },
];
function openPeel(scene: Scene): Mesh {
  const ROWS = 14;
  const ACROSS = 6;
  const shape = new Shape();
  for (const { way, length, width, curl, twist, over = false } of STRIPS) {
    const at = (t: number) => {
      const turned = way + twist * t * t;
      const out = 0.04 + length * (t - 0.12 * t * t);
      // Down from the stalk, along the sand, and its tip up again.
      const y = 0.3 * (1 - Math.min(1, t / 0.55)) ** 1.7 + 0.1 * Math.sin(Math.PI * Math.min(1, t / 0.5)) ** 2 * (1 - t) + curl * Math.max(0, (t - 0.62) / 0.38) ** 2 + 0.035;
      return new Vector3(Math.cos(turned) * out, y, Math.sin(turned) * out);
    };
    for (const inner of [false, true]) {
      const first = shape.count;
      for (let i = 0; i <= ROWS; i++) {
        const t = i / ROWS;
        const here = at(t);
        const along = at(Math.min(1, t + 0.02)).subtractInPlace(at(Math.max(0, t - 0.02))).normalize();
        const side = Vector3.Cross(Vector3.Up(), along).normalize();
        const up = Vector3.Cross(along, side);
        const half = width * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.62))) * (1 - Math.max(0, (t - 0.72) / 0.28) ** 2 * 0.85);
        for (let j = 0; j <= ACROSS; j++) {
          const s = (j / ACROSS) * 2 - 1;
          // A ridge in the middle, its edges curling up towards the tip: the flesh shows there.
          const lift = half * (0.3 * (1 - Math.abs(s)) + 0.75 * s * s * t) + (inner ? -0.028 * (1 - s * s) - 0.004 : 0);
          const edge = Math.abs(s) > 0.9;
          const skin = mixed(mixed(SKIN, RIDGE, 1 - Math.abs(s) * 2.5), SHADED, Math.abs(s) * 0.55);
          shape.add(here.add(side.scale(half * s)).addInPlace(up.scale(lift)), (over && t > 0.3 ? !inner : inner) || (edge && t > 0.15) ? mixed(FLESH, VEIN, over ? 0.55 * (1 - Math.abs(s) * 3) : 0) : mixed(skin, BROWN, (t - 0.88) * 9));
        }
      }
      shape.grid(first, ROWS, ACROSS);
    }
  }
  // The stalk, bent, cut brown.
  const first = shape.count;
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const r = 0.085 * (1 - t) ** 1.5 + 0.042;
    for (let j = 0; j <= 6; j++) {
      const b = (j / 6) * Math.PI * 2;
      shape.add(new Vector3(Math.cos(b) * r + 0.1 * t * t, 0.24 + 0.32 * t, Math.sin(b) * r), t > 0.95 ? BROWN : mixed(SKIN, GREEN, t * 1.1));
    }
  }
  shape.add(new Vector3(0.1, 0.565, 0), BROWN);
  shape.grid(first, 6, 6);
  shape.cap(first + 6 * 7, 6, shape.count - 1);
  return shape.mesh("crowd-peel", scene);
}

// Points and their colors, joined in rows.
class Shape {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];

  get count() {
    return this.positions.length / 3;
  }

  add(at: Vector3, shade: Shade) {
    this.positions.push(at.x, at.y, at.z);
    this.colors.push(...shade, 1);
  }

  // From this point on, rows + 1 rows of across + 1 points.
  grid(first: number, rows: number, across: number) {
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < across; j++) {
        const a = first + i * (across + 1) + j;
        const b = a + across + 1;
        this.indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }

  cap(row: number, across: number, middle: number) {
    for (let j = 0; j < across; j++) this.indices.push(row + j, row + j + 1, middle);
  }

  mesh(name: string, scene: Scene): Mesh {
    const data = new VertexData();
    data.positions = this.positions;
    data.colors = this.colors;
    data.indices = this.indices;
    data.normals = [];
    VertexData.ComputeNormals(this.positions, this.indices, data.normals);
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    return mesh;
  }
}
