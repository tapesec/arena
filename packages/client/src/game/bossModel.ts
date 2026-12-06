import "@babylonjs/loaders/glTF/2.0/Extensions/EXT_meshopt_compression";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CONTROL_RULES } from "@arena/shared";
import type { Scene } from "@babylonjs/core/scene";
import { assetUrl } from "../assets";

// Le Kraken (boss neutre, décidé le 2026-12-06) : modèle généré avec Tripo Studio (public/models/boss/kraken.glb), sans
// squelette. Il est animé par le code : il flotte en ondulant, se dresse pendant son Fracas des abysses, et sombre
// à sa mort. Un peu plongé dans l'eau (SINK).

export const KRAKEN_FILE = "models/boss/kraken.glb";
// Hauteur du modèle (m) et part plongée sous son point d'ancrage (m).
const HEIGHT = 7;
const SINK = 1.2;
// Ondulation : amplitude (m) et période (s) du flottement, balancement (radians).
const BOB = 0.25;
const BOB_PERIOD = 3.2;
const SWAY = 0.05;
// Il fait toujours face à la caméra du joueur (la caméra est haute : de dos ou de profil, on ne verrait que son
// chapeau) : FRONT_YAW tourne le modèle de Tripo face à elle, TILT le penche un peu vers elle.
const FRONT_YAW = -Math.PI / 2;
const TILT = -0.2;
// Hauteur du cercle d'alerte au-dessus du sol (m) : à la surface de l'étang.
const WARNING_HEIGHT = 0.6;
// Mort : il sombre de SINK_DEAD mètres en SINK_SECONDS.
const SINK_DEAD = 6;
const SINK_SECONDS = 4;

export class BossModel {
  private holder: TransformNode;
  private meshes: AbstractMesh[] = [];
  private time = Math.random() * 10;
  private deathTime: number | null = null;
  private disposed = false;
  // Cercle d'alerte du Fracas des abysses : contour fixe et remplissage qui grandit pendant l'incantation.
  private warning: Mesh;
  private warningFill: Mesh;

  constructor(scene: Scene, parent: TransformNode) {
    this.holder = new TransformNode("kraken", scene);
    this.holder.parent = parent;
    const makeDisc = (name: string, alpha: number) => {
      const disc = CreateDisc(name, { radius: 1, tessellation: 48 }, scene);
      const material = new StandardMaterial(name, scene);
      material.diffuseColor = Color3.Black();
      material.emissiveColor = new Color3(1, 0.15, 0.1);
      material.disableLighting = true;
      material.alpha = alpha;
      material.disableDepthWrite = true;
      disc.material = material;
      disc.isPickable = false;
      disc.rotation.x = Math.PI / 2;
      // Dessiné par-dessus le décor : visible sur les berges comme sur l'eau.
      disc.renderingGroupId = 1;
      disc.parent = parent;
      disc.position.y = WARNING_HEIGHT;
      disc.setEnabled(false);
      return disc;
    };
    this.warning = makeDisc("kraken-warning", 0.22);
    this.warningFill = makeDisc("kraken-warning-fill", 0.35);
    this.warning.scaling.setAll(CONTROL_RULES.bossSlamRadius);
    void LoadAssetContainerAsync(assetUrl(KRAKEN_FILE), scene)
      .then((container) => {
        if (this.disposed) {
          container.dispose();
          return;
        }
        container.addAllToScene();
        const root = container.meshes[0];
        root.parent = this.holder;
        // Mis à l'échelle : HEIGHT mètres de haut, posé sur son point d'ancrage.
        const { min, max } = root.getHierarchyBoundingVectors(true);
        const scale = HEIGHT / Math.max(max.y - min.y, 1e-3);
        root.scaling.scaleInPlace(scale);
        root.position.y -= min.y * scale + SINK;
        this.meshes = container.meshes;
        for (const mesh of this.meshes) mesh.isPickable = false;
      })
      .catch((error: unknown) => console.error("Kraken : chargement impossible", error));
  }

  get loaded(): boolean {
    return this.meshes.length > 0;
  }

  // À chaque image : face à la caméra (cameraYaw : direction du haut de l'écran, parentYaw : orientation de son
  // personnage), flottement, Fracas (il se dresse), mort (il sombre).
  update(dt: number, alive: boolean, slamming: number, cameraYaw: number, parentYaw: number) {
    this.time += dt;
    if (!alive && this.deathTime === null) this.deathTime = 0;
    if (alive) this.deathTime = null;
    const t = this.time;
    let y = Math.sin((t * Math.PI * 2) / BOB_PERIOD) * BOB;
    // Fracas des abysses : il se dresse pendant l'incantation (slamming de 0 à 1), puis retombe.
    y += Math.sin(Math.min(1, slamming) * Math.PI * 0.5) * 1.2;
    if (this.deathTime !== null) {
      this.deathTime += dt;
      y -= Math.min(1, this.deathTime / SINK_SECONDS) * SINK_DEAD;
    }
    this.holder.position.y = y;
    // Cercle d'alerte pendant l'incantation du Fracas : son remplissage atteint le bord quand le coup part.
    const warned = alive && slamming > 0;
    this.warning.setEnabled(warned);
    this.warningFill.setEnabled(warned);
    if (warned) this.warningFill.scaling.setAll(Math.max(0.05, Math.min(1, slamming)) * CONTROL_RULES.bossSlamRadius);
    this.holder.rotation.y = cameraYaw + FRONT_YAW - parentYaw;
    this.holder.rotation.z = Math.sin(t * 0.9) * SWAY;
    this.holder.rotation.x = TILT + Math.sin(t * 0.7 + 1) * SWAY;
  }

  dispose() {
    this.disposed = true;
    for (const mesh of this.meshes) mesh.dispose(false, true);
    for (const disc of [this.warning, this.warningFill]) {
      disc.material?.dispose();
      disc.dispose();
    }
    this.holder.dispose();
  }
}
