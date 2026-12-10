import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { BossWater } from "./bossModel";

// Eau verdie autour du Kraken (2026-12-08) et nénuphars posés dessus (voir BossModel) : rayon (m), opacité au plus fort,
// vitesse à laquelle elle suit sa consigne (par seconde), lente rotation (rad/s) ; elle s'efface quand il meurt ou
// retourne au fond.
const STAIN_RADIUS = 10;
const STAIN_ALPHA = 0.55;
const STAIN_RATE = 1.2;
const STAIN_SPIN = 0.04;
// Nénuphars sur l'eau verte (2026-12-08) : pièces du décor de la carte, nombre, distance à sa place (m), taille (posés
// au-dessus du disque vert, qui les cacherait) ; ils s'ouvrent avec l'eau verte et se referment quand elle s'efface, et
// flottent un peu.
const LILY_ASSETS = ["kk-hex/waterlily_A", "kk-hex/waterlily_B", "hf-nature/LilyPad_Pond_01"];
const LILY_COUNT = 3;
const LILY_RING = [4.5, 8.5] as const;
const LILY_SCALE = [1.7, 2.3] as const;
const LILY_TRIES = 10;

export class KrakenStain {
  // Consigne (0 à 1 ; réglée pendant son arrivée), niveau actuel, disque posé sur l'eau.
  goal = 1;
  private level = 0;
  private mesh: Mesh | null = null;
  private lilies: { node: TransformNode; x: number; z: number; scale: number; phase: number }[] | null = null;
  // Horloge du flottement des nénuphars.
  private time = 0;

  constructor(private readonly scene: Scene) {}

  // À chaque image : le disque suit la consigne (nulle quand il meurt, dying), posé sur l'eau à sa place.
  update(dt: number, water: BossWater | null, place: Vector3 | null, dying: boolean) {
    this.time += dt;
    const goal = dying ? 0 : Math.min(1, Math.max(0, this.goal));
    this.level += (goal - this.level) * Math.min(1, dt * STAIN_RATE);
    if (!water || !place) return;
    const surface = water.surface(place.x, place.z);
    if (!Number.isFinite(surface)) return;
    const mesh = (this.mesh ??= this.createStain());
    mesh.position.set(place.x, surface + 0.03, place.z);
    mesh.rotation.y += STAIN_SPIN * dt;
    mesh.material!.alpha = this.level * STAIN_ALPHA;
    mesh.setEnabled(this.level > 0.005);
    this.updateLilies(dt, water, place);
  }

  // Nénuphars posés une fois, quand l'eau verte apparaît et que les décors sont chargés (une pièce absente est sautée),
  // à des angles bien écartés autour de sa place, sur une eau libre (ni berge, ni ponton, ni barque : jusqu'à
  // LILY_TRIES essais chacun, sinon pas de nénuphar).
  private updateLilies(dt: number, water: BossWater, place: Vector3) {
    if (!this.lilies) {
      if (this.level < 0.05 || !water.propsLoaded()) return;
      const start = Math.random() * Math.PI * 2;
      this.lilies = [];
      for (let i = 0; i < LILY_COUNT; i++) {
        const scale = LILY_SCALE[0] + Math.random() * (LILY_SCALE[1] - LILY_SCALE[0]);
        let spot: { x: number; z: number } | null = null;
        for (let k = 0; k < LILY_TRIES && !spot; k++) {
          const angle = start + (i / LILY_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * (0.8 + k * 0.3);
          const radius = LILY_RING[0] + Math.random() * (LILY_RING[1] - LILY_RING[0]);
          const x = Math.cos(angle) * radius;
          const z = Math.sin(angle) * radius;
          if (water.open(place.x + x, place.z + z, scale * 0.6)) spot = { x, z };
        }
        const node = spot ? water.prop(LILY_ASSETS[i % LILY_ASSETS.length]) : null;
        if (!spot || !node) continue;
        node.rotation.y = Math.random() * Math.PI * 2;
        this.lilies.push({ node, x: spot.x, z: spot.z, scale, phase: Math.random() * Math.PI * 2 });
      }
    }
    // Ouverture : ils ne paraissent qu'une fois l'eau bien verte.
    const open = Math.min(1, Math.max(0, (this.level - 0.3) / 0.6));
    for (const lily of this.lilies) {
      const size = lily.scale * open * open * (3 - 2 * open);
      lily.node.setEnabled(size > 0.01);
      lily.node.scaling.setAll(Math.max(size, 0.001));
      const x = place.x + lily.x;
      const z = place.z + lily.z;
      const surface = water.surface(x, z);
      lily.node.position.set(x, (Number.isFinite(surface) ? surface : place.y) + 0.1 + Math.sin(this.time * 1.3 + lily.phase) * 0.03, z);
      lily.node.rotation.y += 0.02 * Math.sin(this.time * 0.5 + lily.phase) * dt;
    }
  }

  private createStain(): Mesh {
    const mesh = CreateDisc("kraken-stain", { radius: STAIN_RADIUS, tessellation: 48 }, this.scene);
    mesh.rotation.x = Math.PI / 2;
    mesh.isPickable = false;
    // Taches de vert plus ou moins sombres, fondues vers le bord (texture dessinée une fois).
    const size = 256;
    const texture = new DynamicTexture("kraken-stain", { width: size, height: size }, this.scene, false);
    const ctx = texture.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, size, size);
    const blot = (x: number, y: number, r: number, color: string) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color);
      g.addColorStop(1, "rgba(40, 110, 20, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    };
    blot(size / 2, size / 2, size / 2, "rgba(70, 160, 30, 0.9)");
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2 + Math.random() * 0.5;
      const at = size * (0.12 + Math.random() * 0.2);
      blot(size / 2 + Math.cos(angle) * at, size / 2 + Math.sin(angle) * at, size * (0.12 + Math.random() * 0.1), i % 2 ? "rgba(120, 220, 60, 0.6)" : "rgba(30, 80, 15, 0.6)");
    }
    texture.update();
    texture.hasAlpha = true;
    const material = new StandardMaterial("kraken-stain", this.scene);
    material.diffuseTexture = texture;
    material.opacityTexture = texture;
    material.emissiveColor = new Color3(0.35, 0.6, 0.2);
    material.disableLighting = true;
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.zOffset = -2;
    mesh.material = material;
    // Après l'eau (alphaIndex 0, voir mapStage.ts) et avant les particules posées sur l'eau (alphaIndex 1, voir
    // ambience.ts) : l'encre du Kraken, à 1 cm au-dessus, passait sous elle et ne se voyait pas ; à égalité avec l'eau,
    // la rivière pouvait la recouvrir selon la place de la caméra.
    mesh.alphaIndex = 0.5;
    return mesh;
  }

  dispose() {
    if (this.mesh) {
      this.mesh.material?.dispose(true, true);
      this.mesh.dispose();
    }
    for (const lily of this.lilies ?? []) lily.node.dispose();
  }
}
