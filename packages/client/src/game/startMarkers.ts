import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import { START_ZONES, terrainHeight } from "@arena/shared";

// Couleurs vues par le joueur local, comme les tenues : son camp en bleu, celui d'en face en rouge.
const ALLY = Color3.FromHexString("#2c5cb8");
const ENEMY = Color3.FromHexString("#b8302c");
// Bannières de part et d'autre de la sortie du camp, vers le centre de la carte (angle depuis cette direction).
const BANNER_SPREAD = (50 * Math.PI) / 180;
const POLE_HEIGHT = 4.2;
const FLAG_WIDTH = 1.1;
const FLAG_HEIGHT = 1.8;

// Repères des zones de départ pendant l'attente et la préparation : la limite du camp (on y est confiné) et deux
// bannières à sa sortie, aux couleurs de l'équipe du joueur local. Ils disparaissent au début du combat.
export class StartMarkers {
  private meshes: Mesh[] = [];
  // Matériaux colorés de chaque zone (anneau et drapeaux), dans l'ordre de START_ZONES.
  private colored: StandardMaterial[] = [];
  private allyZone = -1;
  private shown = true;

  constructor(scene: Scene) {
    const poleMaterial = new StandardMaterial("start-pole", scene);
    poleMaterial.diffuseColor = Color3.FromHexString("#5a3d24");
    poleMaterial.specularColor = Color3.Black();
    START_ZONES.forEach((zone, index) => {
      const ground = terrainHeight(zone.x, zone.z);
      const material = new StandardMaterial(`start-zone-${index}`, scene);
      material.disableLighting = true;
      material.alpha = 0.75;
      this.colored.push(material);

      const ring = CreateTorus(`start-ring-${index}`, { diameter: zone.radius * 2, thickness: 0.12, tessellation: 96 }, scene);
      ring.position.set(zone.x, ground + 0.05, zone.z);
      ring.scaling.y = 0.2;
      ring.material = material;
      this.meshes.push(ring);

      // Sortie du camp : vers le centre de la carte.
      const inward = Math.atan2(-zone.x, -zone.z);
      for (const side of [-1, 1]) {
        const angle = inward + side * BANNER_SPREAD;
        const x = zone.x + Math.sin(angle) * (zone.radius - 0.6);
        const z = zone.z + Math.cos(angle) * (zone.radius - 0.6);
        const base = terrainHeight(x, z);
        const pole = CreateCylinder(`start-pole-${index}`, { height: POLE_HEIGHT, diameter: 0.16, tessellation: 8 }, scene);
        pole.position.set(x, base + POLE_HEIGHT / 2, z);
        pole.material = poleMaterial;
        // Drapeau suspendu au sommet, tourné vers le centre de la carte.
        const flag = CreateBox(`start-flag-${index}`, { width: FLAG_WIDTH, height: FLAG_HEIGHT, depth: 0.05 }, scene);
        flag.position.set(x + Math.cos(inward) * side * 0.6, base + POLE_HEIGHT - 0.25 - FLAG_HEIGHT / 2, z - Math.sin(inward) * side * 0.6);
        flag.rotation.y = inward;
        flag.material = material;
        this.meshes.push(pole, flag);
      }
    });
    for (const mesh of this.meshes) {
      mesh.isPickable = false;
      mesh.freezeWorldMatrix();
    }
    this.applyColors();
  }

  // Zone du camp du joueur local (-1 : inconnue, les zones gardent les couleurs des équipes 0 et 1), et repères affichés
  // ou non.
  update(allyZone: number, shown: boolean) {
    if (allyZone !== this.allyZone) {
      this.allyZone = allyZone;
      this.applyColors();
    }
    if (shown !== this.shown) {
      this.shown = shown;
      for (const mesh of this.meshes) mesh.setEnabled(shown);
    }
  }

  private applyColors() {
    this.colored.forEach((material, index) => {
      const ally = this.allyZone < 0 ? index === 0 : index === this.allyZone;
      material.emissiveColor = ally ? ALLY : ENEMY;
    });
  }

  dispose() {
    for (const mesh of this.meshes) mesh.dispose();
    for (const material of this.colored) material.dispose();
  }
}
