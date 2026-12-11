import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { assetUrl } from "../assets";
import { INSIGNIA_FILES } from "./controlFiles";

// Drapeau d'un camp planté au sol (arène d'entraînement du tutoriel : celui de l'Aube) : le mât et l'insigne des
// drapeaux des stèles (voir controlVisuals.ts), qui flotte au vent, en haut du mât.
const MAST_HEIGHT = 6;
const FLAG_WIDTH = 1.3;
const FLAG_HEIGHT = 1.95;

export class CampFlag {
  private root: TransformNode;
  private flag: Mesh;
  private time = 0;

  // ry : sens dans lequel le drapeau se déploie (radians, comme un décor).
  constructor(scene: Scene, camp: number, x: number, ground: number, z: number, ry: number, castShadows: (meshes: Mesh[]) => void) {
    this.root = new TransformNode(`camp-flag-${camp}`, scene);
    this.root.position.set(x, ground, z);
    this.root.rotation.y = ry;
    const mastMaterial = new StandardMaterial("camp-flag-mast", scene);
    mastMaterial.diffuseColor = Color3.FromHexString("#5a3d24");
    mastMaterial.specularColor = Color3.Black();
    const mast = CreateCylinder("camp-flag-mast", { height: MAST_HEIGHT, diameter: 0.14, tessellation: 8 }, scene);
    mast.parent = this.root;
    mast.position.y = MAST_HEIGHT / 2;
    mast.material = mastMaterial;
    const material = new StandardMaterial(`camp-flag-${camp}`, scene);
    material.diffuseTexture = new Texture(assetUrl(INSIGNIA_FILES[camp]), scene);
    material.emissiveColor = new Color3(0.35, 0.35, 0.35);
    material.specularColor = Color3.Black();
    material.backFaceCulling = false;
    this.flag = CreatePlane(`camp-flag-cloth-${camp}`, { width: FLAG_WIDTH, height: FLAG_HEIGHT }, scene);
    this.flag.parent = this.root;
    this.flag.material = material;
    this.flag.position.set(FLAG_WIDTH / 2 + 0.07, MAST_HEIGHT - FLAG_HEIGHT / 2 - 0.1, 0);
    // Il flotte autour de son bord accroché au mât.
    this.flag.setPivotPoint(new Vector3(-FLAG_WIDTH / 2 - 0.07, 0, 0));
    for (const mesh of [mast, this.flag]) mesh.isPickable = false;
    castShadows([mast]);
  }

  update(dt: number) {
    this.time += dt;
    this.flag.rotation.y = Math.sin(this.time * 1.7) * 0.18;
  }

  dispose() {
    this.root.dispose(false, true);
  }
}
