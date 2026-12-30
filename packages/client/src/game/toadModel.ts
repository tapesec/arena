import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { CharacterAssets, PlacedProp } from "./characterAssets";
import type { SoundName } from "../audio/AudioManager";
import { keepsakeOf } from "./keepsakes";
import { roundPieces } from "./roundPieces";

// The creature an Arcanist changes an enemy into (2026-12-30, ~/devProject/tripo-out/crapaud/): Cirra's grumpy toad,
// Vesper's furious ball of shadow. Models made with Tripo Studio, moved in code. The toad leaps, squashed at each landing,
// its throat blown up as it croaks; the ball stamps along on its two feet, rocking, and bristles as it grumbles. On its
// head, a sign of who it was (keepsakes.ts).

interface Creature {
  file: string;
  // Its height (m), and where a sign sits on its head: [height, ahead, its size].
  height: number;
  head: [number, number, number];
  // One step: its length (m), how high it goes, how far it rocks from side to side and nods (radians).
  step: { length: number; height: number; rock: number; nod: number };
  cry: SoundName;
  // Swelling as it cries: the whole body (share), and its throat, a ball of its own (its place and size).
  bristle: number;
  throat?: { at: [number, number, number]; size: [number, number, number]; hex: string };
}

// By camp of the Arcanist.
const CREATURES: Creature[] = [
  {
    file: "summons/toad.glb",
    height: 1.2,
    head: [1.12, 0.12, 0.8],
    step: { length: 0.95, height: 0.5, rock: 0, nod: 0.35 },
    cry: "coassement",
    bristle: 0.03,
    throat: { at: [0, 0.42, 0.36], size: [0.72, 0.5, 0.5], hex: "#f0dfb4" },
  },
  {
    file: "summons/shadow-ball.glb",
    height: 1.3,
    head: [1.2, 0, 0.9],
    step: { length: 0.42, height: 0.12, rock: 0.2, nod: 0.06 },
    cry: "ronchonnement",
    bristle: 0.16,
  },
];
export const CREATURE_FILES = CREATURES.map((creature) => creature.file);

// Both against the sizes above, sign included (a little smaller, asked for on 2026-12-30).
const SIZE = 0.87;
const APPEAR = 0.22;
// Cries (s): the first, then one every so often; how long it stays swollen.
const CRY = { first: 0.35, every: 1.5, more: 1.1, swollen: 0.55 };

// Loaded ahead of the first cast of an Arcanist of this camp.
export function preloadCreature(assets: CharacterAssets, camp: number) {
  void assets.prop((CREATURES[camp] ?? CREATURES[0]).file);
}

export class ToadModel {
  private creature: Creature;
  private body: TransformNode;
  private sign: TransformNode;
  private model: PlacedProp | null = null;
  private throat: Mesh | null = null;
  private pieces: Mesh[] = [];
  private materials: StandardMaterial[] = [];
  private time = Math.random() * 3;
  private age = 0;
  private hop = 0;
  private side = 1;
  // How many times it has cried so far, and its cry (for GameAudio).
  croaks = 0;
  readonly cry: SoundName;
  private nextCry = CRY.first;
  private cryAge = Infinity;
  private lastX: number;
  private lastZ: number;
  private speed = 0;
  private disposed = false;

  // casterCamp: of the Arcanist. was: the class and camp of whom it was.
  constructor(
    private scene: Scene,
    private root: TransformNode,
    assets: CharacterAssets,
    casterCamp: number,
    was: { classId: string; camp: number },
  ) {
    this.creature = CREATURES[casterCamp] ?? CREATURES[0];
    this.cry = this.creature.cry;
    this.body = new TransformNode("toad-body", scene);
    this.body.parent = root;
    this.lastX = root.position.x;
    this.lastZ = root.position.z;
    void assets.prop(this.creature.file).then((prop) => {
      // (Itself again while it loaded.)
      if (!prop || this.disposed) return;
      this.body.setEnabled(true);
      this.model = prop.place(this.body, this.creature.height);
    });
    const plain = this.material(0.3);
    const { throat, head } = this.creature;
    if (throat) {
      this.throat = this.piece(roundPieces([{ at: [0, 0, 0], size: throat.size, hex: throat.hex }]), plain, this.body);
      this.throat.position.set(...throat.at);
      // (Half inside the model: its line would show as a hole.)
      this.throat.renderOutline = false;
    }
    this.sign = new TransformNode("toad-sign", scene);
    this.sign.parent = this.body;
    this.sign.position.set(0, head[0], head[1]);
    this.sign.scaling.setAll(head[2]);
    const keepsake = keepsakeOf(was.classId, was.camp);
    if (keepsake?.pieces.length) this.piece(roundPieces(keepsake.pieces), plain, this.sign);
    if (keepsake?.glow) this.piece(roundPieces(keepsake.glow), this.material(0.75), this.sign);
    this.body.scaling.setAll(0.01);
    this.body.setEnabled(false);
  }

  // Its model is there: until then (or if it never comes) its character stays in sight.
  get ready(): boolean {
    return this.model !== null;
  }

  // glow: light of its own (readable on the night side).
  private material(glow: number): StandardMaterial {
    const material = new StandardMaterial("toad", this.scene);
    material.specularColor = new Color3(0.05, 0.05, 0.05);
    material.emissiveColor = new Color3(glow, glow, glow);
    this.materials.push(material);
    return material;
  }

  private piece(data: VertexData, material: StandardMaterial, parent: TransformNode): Mesh {
    const mesh = new Mesh("toad", this.scene);
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.parent = parent;
    mesh.renderOutline = true;
    mesh.outlineColor = new Color3(0.08, 0.05, 0.1);
    mesh.outlineWidth = 0.02;
    this.pieces.push(mesh);
    return mesh;
  }

  update(dt: number) {
    if (!this.ready) return;
    this.time += dt;
    this.age += dt;
    const { step, bristle } = this.creature;
    const { x, z } = this.root.position;
    const moved = Math.hypot(x - this.lastX, z - this.lastZ);
    this.lastX = x;
    this.lastZ = z;
    this.speed += (Math.min(moved / Math.max(dt, 1e-3), 6) - this.speed) * (1 - Math.exp(-14 * dt));
    // A step under way is finished, even once it stands still.
    const going = this.speed > 0.4;
    if (going || this.hop > 0) {
      this.hop += going ? Math.min(moved, 1) / step.length : dt * 3;
      if (this.hop >= 1) {
        this.hop = going ? this.hop % 1 : 0;
        this.side = -this.side;
      }
    }
    const air = Math.sin(Math.PI * this.hop);
    const landed = this.hop > 0 ? Math.max(0, 1 - air * 3) : 0;
    const breath = Math.sin(this.time * 3) * 0.025;
    this.cryAge += dt;
    if (this.age >= this.nextCry) {
      this.nextCry = this.age + CRY.every + Math.random() * CRY.more;
      this.cryAge = 0;
      this.croaks++;
    }
    const swell = Math.sin(Math.PI * Math.min(1, this.cryAge / CRY.swollen));
    // Out of the puff past its size, then settled.
    const s = Math.min(1, this.age / APPEAR) - 1;
    const grow = SIZE * Math.max(0.01, 1 + 2.7 * s * s * s + 1.7 * s * s) * (1 + bristle * swell);
    const tall = 1 + (0.16 * air - 0.22 * landed) * Math.min(1, step.height / 0.35) + breath;
    this.body.scaling.set(grow * (2 - tall), grow * tall, grow * (2 - tall));
    this.body.position.y = step.height * air;
    this.body.rotation.x = this.hop > 0 ? -step.nod * Math.cos(Math.PI * this.hop) : 0;
    // (Bristling, it shakes with rage.)
    this.body.rotation.z = this.side * step.rock * air + bristle * swell * 0.4 * Math.sin(this.time * 55);
    // The sign follows a little late: it nods as the creature lands.
    this.sign.rotation.x = 0.16 * landed - 0.1 * air + 0.03 * Math.sin(this.time * 2.3);
    this.throat?.scaling.setAll(0.35 + 0.8 * swell);
  }

  dispose() {
    this.disposed = true;
    this.model?.dispose();
    for (const piece of this.pieces) piece.dispose();
    for (const material of this.materials) material.dispose();
    this.sign.dispose();
    this.body.dispose();
  }
}
