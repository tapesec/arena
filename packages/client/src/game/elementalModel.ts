import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { assetUrl } from "../assets";
import { campPalette, type BoltFx } from "./boltFx";
import type { SpellLight } from "./spellLights";

// The Arcanist's fire elemental (decided on 2026-12-20, design no. 4 of the board in
// ~/devProject/tripo-out/elementaires-feu/): a round, grumpy ball of fire with stubby arms and tiny wings of flame,
// flying around its target. Two versions:
// - drawn in code (the default), in the spells' style (direction-artistique-sorts.md): its body is the head of a bolt
//   (pale heart, rim of fire, halo), crowned with flames that lick upwards, two stubby arms of fire, two little wings
//   of flame beating fast, a scowling face in flat dark shapes; it bobs as it flies and leans into its movement;
// - the model made with Tripo Studio (models/summons/fire-elemental.glb), to compare: with ?elemental=tripo in the
//   address, or localStorage "arena.elementalModel" set to "tripo".
// At its death it bursts into flames and goes out.

export const ELEMENTAL_FILE = "models/summons/fire-elemental.glb";
const PALETTE = "flamme";
const BODY_PALETTE = "elementaire";
// Height of its body's centre above the ground (m), its body's size, and its bob.
const HOVER = 1.45;
const BODY = 0.78;
const BOB = 0.12;
const LIGHT = { radius: 3.2, intensity: 0.55, color: new Color3(1, 0.5, 0.15) };
const FACE_COLOR = new Color3(0.22, 0.03, 0.0);

export function elementalVersion(): "code" | "tripo" {
  try {
    const query = new URLSearchParams(window.location.search).get("elemental");
    if (query === "tripo" || query === "code") return query;
    return window.localStorage.getItem("arena.elementalModel") === "tripo" ? "tripo" : "code";
  } catch {
    return "code";
  }
}

export class ElementalModel {
  private body: TransformNode;
  private pieces: Mesh[] = [];
  private head: Mesh | null = null;
  private halo: Mesh | null = null;
  private crown: Mesh[] = [];
  private arms: Mesh[] = [];
  private wings: Mesh[] = [];
  private face: Mesh | null = null;
  private model: AbstractMesh[] = [];
  private time = Math.random() * 10;
  private alive = true;
  private disposed = false;
  private lastX: number;
  private lastZ: number;
  private lean = 0;
  // It bursts out of a puff of fire at its first frame.
  private appeared = false;

  constructor(
    private scene: Scene,
    private root: TransformNode,
    private bolts: BoltFx,
    private camp: number,
    version = elementalVersion(),
  ) {
    this.body = new TransformNode("elemental-body", scene);
    this.body.parent = root;
    this.lastX = root.position.x;
    this.lastZ = root.position.z;
    if (version === "tripo") void this.loadModel();
    else this.build();
  }

  private take(kind: "flame" | "halo" | "head"): Mesh | null {
    const piece = this.bolts.takePiece(kind, campPalette(BODY_PALETTE, this.camp));
    if (!piece) return null;
    piece.parent = this.body;
    piece.rotationQuaternion ??= new Quaternion();
    piece.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
    piece.position.setAll(0);
    this.pieces.push(piece);
    return piece;
  }

  private build() {
    this.head = this.take("head");
    this.head?.scaling.setAll(BODY);
    this.halo = this.take("halo");
    this.halo?.scaling.setAll(BODY * 2.6);
    // Flames on its crown, licking upwards and a little backwards (the hair of design no. 4).
    for (const [x, z, size] of [[0, -0.05, 1.25], [-0.13, -0.09, 0.85], [0.13, -0.09, 0.85], [0, -0.2, 0.75]] as const) {
      const flame = this.take("flame");
      if (!flame) continue;
      flame.position.set(x, BODY * 0.28, z);
      flame.scaling.set(0.26 * size, 0.3 * size, 0.26 * size);
      this.crown.push(flame);
    }
    // Stubby arms: small balls of fire on its sides.
    for (const side of [-1, 1]) {
      const arm = this.take("head");
      if (!arm) continue;
      arm.scaling.setAll(BODY * 0.3);
      arm.position.set(side * BODY * 0.55, -BODY * 0.12, BODY * 0.12);
      this.arms.push(arm);
    }
    // Tiny wings of flame on its back, laid sideways, beating.
    for (let i = 0; i < 2; i++) {
      const wing = this.take("flame");
      if (!wing) continue;
      wing.scaling.set(0.16, 0.24, 0.08);
      this.wings.push(wing);
    }
    this.face = buildFace(this.scene);
    this.face.parent = this.body;
    // Turned up a little towards the camera, which looks down on the fight.
    this.face.position.set(0, BODY * 0.12, BODY * 0.44);
    this.face.rotation.x = -0.45;
  }

  private async loadModel() {
    try {
      const container = await LoadAssetContainerAsync(assetUrl(ELEMENTAL_FILE), this.scene);
      // Gone, or already dead, while it loaded.
      if (this.disposed || !this.alive) {
        container.dispose();
        return;
      }
      container.addAllToScene();
      const top = container.meshes.find((m) => !m.parent);
      if (!top) return;
      top.parent = this.body;
      // The Tripo export stands about a meter tall, its feet at 0: centred on the body, a little smaller.
      top.scaling.setAll(0.75);
      top.position.set(0, -0.4, 0);
      this.model = container.meshes;
      for (const mesh of this.model) mesh.isPickable = false;
    } catch (error) {
      console.error("Fire elemental: Tripo model not loaded, drawn in code instead", error);
      if (!this.disposed) this.build();
    }
    this.halo ??= this.take("halo");
    this.halo?.scaling.setAll(BODY * 2.2);
  }

  update(dt: number, alive: boolean) {
    if (this.disposed) return;
    if (this.alive && !alive) this.die();
    this.alive = alive;
    if (!alive) return;
    this.time += dt;
    const t = this.time;
    // Bob, and a lean into its movement (forward when it rushes).
    const dx = this.root.position.x - this.lastX;
    const dz = this.root.position.z - this.lastZ;
    this.lastX = this.root.position.x;
    this.lastZ = this.root.position.z;
    const speed = Math.hypot(dx, dz) / Math.max(dt, 1e-3);
    this.lean += (Math.min(0.35, speed * 0.05) - this.lean) * Math.min(1, dt * 6);
    this.body.position.set(0, HOVER + Math.sin(t * 3.1) * BOB, 0);
    this.body.rotation.set(this.lean, 0, Math.sin(t * 2.3) * 0.08);
    if (!this.appeared) {
      this.appeared = true;
      this.bolts.burst(PALETTE, this.root.position.add(new Vector3(0, HOVER, 0)), Vector3.Up(), 0.9);
    }
    this.head?.scaling.setAll(BODY * (1 + Math.sin(t * 9) * 0.03));
    this.halo?.scaling.setAll(BODY * (2.5 + Math.sin(t * 7) * 0.15));
    // The crown's flames flicker in height.
    this.crown.forEach((flame, i) => {
      const base = i === 0 ? 1.25 : i === 3 ? 0.75 : 0.85;
      const flicker = 1 + Math.sin(t * (11 + i * 2.7) + i) * 0.14;
      flame.scaling.y = 0.3 * base * flicker;
    });
    // Arms swinging a little, out of step.
    this.arms.forEach((arm, i) => {
      const side = i === 0 ? -1 : 1;
      arm.position.y = -BODY * 0.12 + Math.sin(t * 4 + i * Math.PI) * 0.04;
      arm.position.x = side * BODY * (0.55 + Math.sin(t * 2.6 + i) * 0.02);
    });
    // Wings beating fast: laid outwards on its back, turning about its back's axis.
    const beat = Math.sin(t * 26) * 0.55;
    this.wings.forEach((wing, i) => {
      const side = i === 0 ? -1 : 1;
      wing.position.set(side * BODY * 0.38, BODY * 0.12, -BODY * 0.38);
      Quaternion.FromEulerAnglesToRef(-0.5, side * 0.3, side * (-1.25 + beat), wing.rotationQuaternion!);
    });
  }

  // Its glow on the ground and on the characters around.
  lights(out: SpellLight[]) {
    if (!this.alive || this.disposed) return;
    const p = this.body.getAbsolutePosition();
    out.push({ x: p.x, y: p.y, z: p.z, radius: LIGHT.radius, intensity: LIGHT.intensity * (0.9 + Math.sin(this.time * 9) * 0.1), color: LIGHT.color });
  }

  // Where its fireballs leave from: in front of its face.
  get launchPoint(): Vector3 {
    const forward = new Vector3(Math.sin(this.root.rotation.y), 0, Math.cos(this.root.rotation.y));
    return this.body.getAbsolutePosition().add(forward.scale(BODY * 0.6));
  }

  private die() {
    const at = this.body.getAbsolutePosition();
    this.bolts.burst(PALETTE, at, Vector3.Up(), 1.1);
    this.hide();
  }

  private hide() {
    for (const piece of this.pieces) {
      piece.parent = null;
      this.bolts.givePiece(piece);
    }
    this.pieces = [];
    this.head = this.halo = null;
    this.crown = [];
    this.arms = [];
    this.wings = [];
    this.face?.dispose(false, true);
    this.face = null;
    for (const mesh of this.model) mesh.dispose();
    this.model = [];
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.hide();
    this.body.dispose();
  }
}

// The scowl of design no. 4, in flat dark shapes on the front of its body (z forward, facing the viewer in front):
// two slanted brows meeting in a frown, two small eyes under them, a downturned mouth.
function buildFace(scene: Scene): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const quad = (points: [number, number][]) => {
    const start = positions.length / 3;
    for (const [x, y] of points) positions.push(x, y, 0);
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  };
  const s = BODY;
  // Brows: thick, low over the nose.
  quad([[-0.28 * s, 0.2 * s], [-0.03 * s, 0.08 * s], [-0.03 * s, 0.14 * s], [-0.28 * s, 0.27 * s]]);
  quad([[0.03 * s, 0.08 * s], [0.28 * s, 0.2 * s], [0.28 * s, 0.27 * s], [0.03 * s, 0.14 * s]]);
  // Eyes: small slanted slits under the brows.
  quad([[-0.22 * s, 0.07 * s], [-0.08 * s, 0.02 * s], [-0.08 * s, 0.07 * s], [-0.2 * s, 0.13 * s]]);
  quad([[0.08 * s, 0.02 * s], [0.22 * s, 0.07 * s], [0.2 * s, 0.13 * s], [0.08 * s, 0.07 * s]]);
  // Mouth: a downturned bar, in two halves.
  quad([[-0.15 * s, -0.17 * s], [0, -0.12 * s], [0, -0.08 * s], [-0.15 * s, -0.12 * s]]);
  quad([[0, -0.12 * s], [0.15 * s, -0.17 * s], [0.15 * s, -0.12 * s], [0, -0.08 * s]]);
  const mesh = new Mesh("elemental-face", scene);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  VertexData.ComputeNormals(positions, indices, (data.normals = []));
  data.applyToMesh(mesh);
  const material = new StandardMaterial("elemental-face", scene);
  material.disableLighting = true;
  material.emissiveColor = FACE_COLOR;
  material.backFaceCulling = false;
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}
