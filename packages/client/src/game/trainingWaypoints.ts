import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { MOVE_WAYPOINT_RADIUS } from "@arena/shared";

// Tutorial, move step: the glowing circle to walk into (see moveWaypoints), and a quick flash where one was reached.
// The meshes are built once and moved from circle to circle.

const GOLD = new Color3(1, 0.82, 0.38);
// Pulse of the circle (seconds per beat) and how much it breathes.
const PULSE_SECONDS = 1.1;
const PULSE_SCALE = 0.08;
// Flash where a circle was reached: it widens and fades out in FLASH_SECONDS.
const FLASH_SECONDS = 0.45;
const FLASH_GROWTH = 1.2;
// Height above the ground, enough not to flicker into it.
const LIFT = 0.06;

export class TrainingWaypoints {
  private root: TransformNode;
  private ring: Mesh;
  private fill: Mesh;
  private fillMaterial: StandardMaterial;
  private flash: Mesh;
  private flashMaterial: StandardMaterial;
  private time = 0;
  private flashLeft = 0;

  constructor(
    scene: Scene,
    // Height of the ground under a point (the decor's surface, not just the terrain).
    private surface: (x: number, z: number) => number,
  ) {
    this.root = new TransformNode("training-waypoint", scene);
    const ringMaterial = this.material(scene, "training-waypoint-ring", 0.95);
    this.fillMaterial = this.material(scene, "training-waypoint-fill", 0.22);
    this.flashMaterial = this.material(scene, "training-waypoint-flash", 0);
    this.ring = CreateTorus("training-waypoint-ring", { diameter: MOVE_WAYPOINT_RADIUS * 2, thickness: 0.12, tessellation: 48 }, scene);
    this.ring.material = ringMaterial;
    this.ring.parent = this.root;
    this.fill = CreateDisc("training-waypoint-fill", { radius: MOVE_WAYPOINT_RADIUS, tessellation: 48 }, scene);
    this.fill.rotation.x = Math.PI / 2;
    this.fill.material = this.fillMaterial;
    this.fill.parent = this.root;
    this.flash = CreateTorus("training-waypoint-flash", { diameter: MOVE_WAYPOINT_RADIUS * 2, thickness: 0.3, tessellation: 48 }, scene);
    this.flash.material = this.flashMaterial;
    this.flash.setEnabled(false);
    for (const mesh of [this.ring, this.fill, this.flash]) {
      mesh.isPickable = false;
      mesh.receiveShadows = false;
    }
    this.root.setEnabled(false);
  }

  private material(scene: Scene, name: string, alpha: number): StandardMaterial {
    const material = new StandardMaterial(name, scene);
    material.disableLighting = true;
    material.diffuseColor = Color3.Black();
    material.specularColor = Color3.Black();
    material.emissiveColor = GOLD;
    material.alpha = alpha;
    material.alphaMode = Constants.ALPHA_ADD;
    material.disableDepthWrite = true;
    material.backFaceCulling = false;
    return material;
  }

  // Shows the circle at this point, or hides it (null).
  show(at: { x: number; z: number } | null) {
    this.root.setEnabled(!!at);
    if (at) this.root.position.set(at.x, this.surface(at.x, at.z) + LIFT, at.z);
  }

  // A circle was reached here: a flash that widens and fades.
  burst(at: { x: number; z: number }) {
    this.flash.position.set(at.x, this.surface(at.x, at.z) + LIFT, at.z);
    this.flash.setEnabled(true);
    this.flashLeft = FLASH_SECONDS;
  }

  update(dt: number) {
    if (this.root.isEnabled()) {
      this.time += dt;
      const beat = (Math.sin((this.time / PULSE_SECONDS) * Math.PI * 2) + 1) / 2;
      this.ring.scaling.setAll(1 + beat * PULSE_SCALE);
      this.fillMaterial.alpha = 0.14 + beat * 0.14;
    }
    if (this.flashLeft > 0) {
      this.flashLeft -= dt;
      const done = 1 - Math.max(0, this.flashLeft) / FLASH_SECONDS;
      this.flash.scaling.setAll(1 + done * FLASH_GROWTH);
      this.flashMaterial.alpha = 1 - done;
      if (this.flashLeft <= 0) this.flash.setEnabled(false);
    }
  }

  dispose() {
    for (const mesh of [this.ring, this.fill, this.flash]) {
      mesh.material?.dispose();
      mesh.dispose();
    }
    this.root.dispose();
  }
}
