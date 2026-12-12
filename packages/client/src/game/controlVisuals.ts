import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { SubMesh } from "@babylonjs/core/Meshes/subMesh";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { ARENA_SIZE, CONTROL_RULES, START_ZONES, type MapControl } from "@arena/shared";
import type { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import { assetUrl } from "../assets";
import { particleRecipe } from "./particleDefs";
import type { ParticleFactory } from "./particles";
import { INSIGNIA_FILES, STELE_FILES } from "./controlFiles";

// Affichage du mode « contrôle de zones » (voir server/src/control/ControlSystem.ts) : la stèle de chaque zone (neutre,
// de l'Aube ou du Crépuscule selon le camp qui la tient), son mât et le drapeau du camp qui monte ou descend avec la
// prise, le cercle de prise au sol qui se remplit, et les soleils et lunes posés au sol.

// Ce que le client lit de l'état d'une zone (server/src/state.ts, ControlZoneState). Camps : 0 l'Aube, 1 le Crépuscule.
export interface ControlZoneView {
  owner: number;
  capturer: number;
  progress: number;
  contested: boolean;
}

export interface PickupView {
  x: number;
  z: number;
  zone: number;
}

// Couleurs des cercles, comme le reste du jeu : son camp en bleu, celui d'en face en rouge (spectateur : l'or de l'Aube,
// le violet du Crépuscule). Les drapeaux, eux, portent l'insigne du camp.
const ALLY_COLOR = Color3.FromHexString("#6fa3ff");
const ENEMY_COLOR = Color3.FromHexString("#ff6f6f");
const CAMP_COLORS = [Color3.FromHexString("#ffc845"), Color3.FromHexString("#a874ff")];
const NEUTRAL_COLOR = Color3.FromHexString("#d8d8d8");
const CONTESTED_COLOR = Color3.White();

function campColor(camp: number, myCamp: number): Color3 {
  if (myCamp === -1) return CAMP_COLORS[camp] ?? NEUTRAL_COLOR;
  return camp === myCamp ? ALLY_COLOR : ENEMY_COLOR;
}

// Hauteur des stèles (m), pied posé au sol.
const STELE_HEIGHT = 3.2;
// Mât : à côté de la stèle, plus haut qu'elle ; drapeau accroché au mât, de cette taille (m).
const MAST_OFFSET = 1.6;
const MAST_HEIGHT = 6;
const FLAG_WIDTH = 1.3;
const FLAG_HEIGHT = 1.95;
// Le drapeau monte ou descend vers sa hauteur à cette vitesse (part de la course par seconde) : sans à-coups entre deux
// mises à jour du serveur.
const FLAG_SPEED = 1.5;
// Cercle de prise : largeur (m) et nombre de segments.
const RING_WIDTH = 0.35;
const RING_SEGMENTS = 96;
// Hauteur (m) du mur de la zone de jeu qui se resserre.
const SHRINK_WALL_HEIGHT = 40;
// Soleils et lunes (2026-12-02) : un faisceau de lumière qui monte du sol (cylindre ouvert, traînées qui défilent vers
// le haut, effacé en montant), et autour une vague de particules qui monte en spirale, réglable dans l'éditeur
// d'effets (animation-lab.html, enregistrée dans particleEffects.json). Doré et vif pour l'Aube (étoiles), argenté et
// plus pâle pour le Crépuscule (croissants). Index : le camp.
const PICKUP_EFFECTS = ["pickupSunRise", "pickupMoonRise"];
const BEAM_COLORS = [new Color3(1, 0.82, 0.35), new Color3(0.62, 0.68, 1)];
// Intensité du faisceau (la lune, plus pâle que le soleil).
const BEAM_STRENGTH = [1, 0.55];
const BEAM_HEIGHT = 5;
const BEAM_DIAMETER = [0.32, 0.5];
// Vitesse de défilement des traînées vers le haut (tours de texture par seconde).
const BEAM_SCROLL = 0.6;

interface ZoneVisual {
  root: TransformNode;
  // Stèle de chaque état : neutre, Aube, Crépuscule.
  steles: (TransformNode | null)[];
  flags: Mesh[];
  // Hauteur actuelle du drapeau (0 : en bas, 1 : en haut) et camp du drapeau affiché (-1 : aucun).
  flagLevel: number;
  flagCamp: number;
  ring: Mesh;
  ringMaterial: StandardMaterial;
  fill: Mesh;
  fillMaterial: StandardMaterial;
  // Segments de l'arc dessinés (-1 : pas encore).
  fillProgress: number;
  fillCamp: number;
}

export class ControlVisuals {
  private zones: ZoneVisual[] = [];
  // Effets en cours par ressource posée au sol (point d'accroche, systèmes, camp affiché).
  private pickups = new Map<string, { at: Vector3; systems: ParticleSystem[]; beam: InstancedMesh | null; camp: number }>();
  // Faisceau de chaque camp : un modèle caché, copié (instances) sous chaque ressource ; ses traînées défilent.
  private beams: Mesh[] = [];
  private beamTextures: Texture[] = [];
  private time = 0;
  private lastDt = 0;
  private disposed = false;
  private containers: AssetContainer[] = [];
  // Limite des zones de départ protégées (une par camp, dans l'ordre de START_ZONES : l'Aube puis le Crépuscule) et mur
  // de la zone de jeu qui se resserre.
  private homeRings: { mesh: Mesh; material: StandardMaterial }[] = [];
  private shrinkWall: Mesh;
  private shrinkMaterial: StandardMaterial;

  constructor(
    private scene: Scene,
    control: MapControl,
    // Usine à particules du jeu (celle des sorts : textures et programmes déjà prêts), mise à jour par son propriétaire.
    private fx: ParticleFactory,
    private heightAt: (x: number, z: number) => number,
    private castShadows: (meshes: Iterable<AbstractMesh>) => void = () => {},
    // Rayon du cercle de prise (le tutoriel en a un plus petit).
    captureRadius = CONTROL_RULES.captureRadius,
  ) {
    const mastMaterial = new StandardMaterial("control-mast", scene);
    mastMaterial.diffuseColor = Color3.FromHexString("#5a3d24");
    mastMaterial.specularColor = Color3.Black();
    const flagMaterials = INSIGNIA_FILES.map((file, camp) => {
      const material = new StandardMaterial(`control-flag-${camp}`, scene);
      material.diffuseTexture = new Texture(assetUrl(file), scene);
      material.emissiveColor = new Color3(0.35, 0.35, 0.35);
      material.specularColor = Color3.Black();
      material.backFaceCulling = false;
      return material;
    });
    control.steles.forEach((stele, index) => {
      const ground = heightAt(stele.x, stele.z);
      const root = new TransformNode(`control-zone-${index}`, scene);
      root.position.set(stele.x, ground, stele.z);
      const mast = CreateCylinder(`control-mast-${index}`, { height: MAST_HEIGHT, diameter: 0.14, tessellation: 8 }, scene);
      mast.parent = root;
      mast.position.set(MAST_OFFSET, MAST_HEIGHT / 2, 0);
      mast.material = mastMaterial;
      const flags = flagMaterials.map((material, camp) => {
        const flag = CreatePlane(`control-flag-${index}-${camp}`, { width: FLAG_WIDTH, height: FLAG_HEIGHT }, scene);
        flag.parent = root;
        flag.material = material;
        flag.setEnabled(false);
        // Il flotte autour de son bord accroché au mât.
        flag.setPivotPoint(new Vector3(-FLAG_WIDTH / 2 - 0.07, 0, 0));
        return flag;
      });
      const ringMaterial = this.glowMaterial(`control-ring-${index}`, NEUTRAL_COLOR, 0.55);
      const ring = this.ringMesh(`control-ring-${index}`, stele, 1, captureRadius - RING_WIDTH * 0.3, captureRadius);
      ring.material = ringMaterial;
      const fillMaterial = this.glowMaterial(`control-fill-${index}`, ALLY_COLOR, 0.9);
      // Arc de prise : le tour complet, construit une fois, un peu au-dessus du cercle ; la prise n'en dessine qu'une part.
      const outer = captureRadius;
      const fill = this.ringMesh(`control-fill-${index}`, stele, 1, outer - RING_WIDTH * 1.6, outer, 0.13);
      fill.material = fillMaterial;
      fill.setEnabled(false);
      for (const mesh of [mast, ...flags, ring]) mesh.isPickable = false;
      castShadows([mast]);
      this.zones.push({ root, steles: [null, null, null], flags, flagLevel: 0, flagCamp: -1, ring, ringMaterial, fill, fillMaterial, fillProgress: -1, fillCamp: -1 });
    });
    [0, 1].forEach((camp) => this.createBeam(camp));
    START_ZONES.forEach((zone, camp) => {
      const radius = Math.max(zone.radius, CONTROL_RULES.spawnProtectionRadius);
      const material = this.glowMaterial(`control-home-${camp}`, NEUTRAL_COLOR, 0.6);
      const mesh = this.ringMesh(`control-home-${camp}`, zone, 1, radius - 0.25, radius);
      mesh.material = material;
      mesh.setEnabled(false);
      this.homeRings.push({ mesh, material });
    });
    // Mur du resserrement : un cylindre ouvert, rayon 1 m, mis à l'échelle du rayon de la zone de jeu.
    this.shrinkWall = CreateCylinder("control-shrink", { height: SHRINK_WALL_HEIGHT, diameter: 2, tessellation: 128, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE }, scene);
    this.shrinkWall.position.y = SHRINK_WALL_HEIGHT / 2 - 4;
    this.shrinkMaterial = this.glowMaterial("control-shrink", Color3.FromHexString("#ff5a3c"), 0.22);
    this.shrinkWall.material = this.shrinkMaterial;
    this.shrinkWall.isPickable = false;
    this.shrinkWall.setEnabled(false);
  }

  // Pendant le combat : limite des zones de départ protégées (bleue chez soi, rouge chez l'adversaire) et mur de la zone
  // de jeu qui se resserre (rayon 0 : pas de resserrement).
  updateArena(fighting: boolean, shrinkRadius: number, myCamp: number) {
    this.homeRings.forEach(({ mesh, material }, camp) => {
      mesh.setEnabled(fighting);
      material.emissiveColor = campColor(camp, myCamp);
    });
    const shrinking = fighting && shrinkRadius > 0 && shrinkRadius < ARENA_SIZE;
    this.shrinkWall.setEnabled(shrinking);
    if (shrinking) {
      this.shrinkWall.scaling.set(shrinkRadius, 1, shrinkRadius);
      this.shrinkMaterial.alpha = 0.18 + Math.sin(this.time * 2) * 0.05;
    }
  }

  // Charge les trois stèles et les place dans chaque zone (en parallèle du reste du chargement).
  async load() {
    const models = await Promise.all(
      STELE_FILES.map(async (file) => {
        try {
          return await LoadAssetContainerAsync(assetUrl(file), this.scene);
        } catch (error) {
          console.error(`Stèle introuvable : ${file}`, error);
          return null;
        }
      }),
    );
    if (this.disposed) {
      for (const container of models) container?.dispose();
      return;
    }
    models.forEach((container, variant) => {
      if (!container) return;
      this.zones.forEach((zone, index) => {
        const entries = container.instantiateModelsToScene((name) => `control-stele-${index}-${variant}-${name}`, false, { doNotInstantiate: true });
        const holder = new TransformNode(`control-stele-${index}-${variant}`, this.scene);
        holder.parent = zone.root;
        for (const node of entries.rootNodes) node.parent = holder;
        // Taille et pied : la stèle Tripo mesure environ 1 m, centrée sur son pivot ; elle est mise à sa hauteur, le
        // pied au sol et centrée sur le point de la stèle.
        const { min, max } = holder.getHierarchyBoundingVectors(true);
        const origin = zone.root.position;
        const scale = STELE_HEIGHT / (max.y - min.y || 1);
        holder.scaling.setAll(scale);
        holder.position.set(-((min.x + max.x) / 2 - origin.x) * scale, -(min.y - origin.y) * scale, -((min.z + max.z) / 2 - origin.z) * scale);
        const meshes = holder.getChildMeshes(false);
        for (const mesh of meshes) mesh.isPickable = false;
        this.castShadows(meshes);
        holder.setEnabled(variant === 0);
        zone.steles[variant] = holder;
      });
      // Le modèle chargé reste : ses copies partagent sa géométrie (libérée avec lui, à la fin de la partie).
      this.containers.push(container);
    });
  }

  // À chaque image : stèles, drapeaux et cercles d'après l'état des zones ; soleils et lunes posés au sol, vus par un
  // joueur de ce camp (-1 : spectateur, tous ramassables).
  update(dt: number, zones: ArrayLike<ControlZoneView> | undefined, pickups: Map<string, PickupView> | undefined, myCamp: number) {
    this.time += dt;
    this.lastDt = dt;
    this.zones.forEach((visual, index) => {
      const zone = zones?.[index];
      if (zone) this.updateZone(visual, zone, dt, myCamp);
    });
    this.updatePickups(pickups, zones, myCamp);
  }

  private updateZone(visual: ZoneVisual, zone: ControlZoneView, dt: number, myCamp: number) {
    // Stèle du camp qui tient la zone.
    const variant = zone.owner === 0 ? 1 : zone.owner === 1 ? 2 : 0;
    visual.steles.forEach((stele, i) => stele?.setEnabled(i === variant));
    // Drapeau : celui du camp qui tient la zone, qui descend pendant qu'on la ramène à neutre ; celui du camp qui la
    // prend, qui monte pendant la prise ; aucun sur une zone neutre sans prise.
    let camp = -1;
    let level = 0;
    if (zone.owner !== -1) {
      camp = zone.owner;
      level = zone.capturer !== -1 && zone.capturer !== zone.owner ? 1 - zone.progress : 1;
    } else if (zone.capturer !== -1) {
      camp = zone.capturer;
      level = zone.progress;
    }
    if (camp !== visual.flagCamp) {
      // Changement de drapeau : le nouveau part de sa hauteur (en bas pour une prise).
      visual.flagCamp = camp;
      visual.flagLevel = level;
    } else {
      const step = FLAG_SPEED * dt;
      visual.flagLevel += Math.max(-step, Math.min(step, level - visual.flagLevel));
    }
    visual.flags.forEach((flag, i) => {
      const shown = i === camp;
      flag.setEnabled(shown);
      if (!shown) return;
      // Du pied du mât (drapeau juste au-dessus du sol) à son sommet ; il flotte un peu au vent.
      const bottom = FLAG_HEIGHT / 2 + 0.3;
      const top = MAST_HEIGHT - FLAG_HEIGHT / 2 - 0.1;
      flag.position.set(MAST_OFFSET + FLAG_WIDTH / 2 + 0.07, bottom + (top - bottom) * visual.flagLevel, 0);
      flag.rotation.y = Math.sin(this.time * 1.7 + flag.uniqueId) * 0.18;
    });
    // Cercle : couleur du camp qui tient la zone ; il clignote en blanc quand elle est contestée.
    const blink = zone.contested && Math.sin(this.time * 10) > 0;
    visual.ringMaterial.emissiveColor = blink ? CONTESTED_COLOR : zone.owner === -1 ? NEUTRAL_COLOR : campColor(zone.owner, myCamp);
    // Arc de la prise en cours, à la couleur du camp qui prend.
    const fillCamp = zone.capturer;
    const progress = fillCamp === -1 ? 0 : zone.progress;
    // Nombre de segments de l'arc : on ne redessine qu'au segment près.
    const segments = Math.round(RING_SEGMENTS * progress);
    if (fillCamp !== visual.fillCamp || segments !== visual.fillProgress) {
      visual.fillCamp = fillCamp;
      visual.fillProgress = segments;
      const fill = visual.fill;
      if (segments > 0) {
        fill.subMeshes = [];
        new SubMesh(0, 0, fill.getTotalVertices(), 0, segments * 6, fill);
        fill.setEnabled(true);
      } else fill.setEnabled(false);
    }
    if (fillCamp !== -1) visual.fillMaterial.emissiveColor = campColor(fillCamp, myCamp);
  }

  // Ressource dans une zone que son camp tient : rien à ramasser, elle est retirée (ses particules s'éteignent) et
  // revient si la zone change de camp.
  private updatePickups(pickups: Map<string, PickupView> | undefined, zones: ArrayLike<ControlZoneView> | undefined, myCamp: number) {
    const seen = new Set<string>();
    // Ce que son camp ramasse (soleil de l'Aube, lune du Crépuscule) ; spectateur : les soleils.
    const camp = myCamp === 1 ? 1 : 0;
    pickups?.forEach((pickup, id) => {
      if (myCamp !== -1 && zones?.[pickup.zone]?.owner === myCamp) return;
      seen.add(id);
      const live = this.pickups.get(id);
      if (live && live.camp === camp) return;
      if (live) this.stopPickup(id);
      const at = new Vector3(pickup.x, this.heightAt(pickup.x, pickup.z), pickup.z);
      const system = particleRecipe(PICKUP_EFFECTS[camp])?.(this.fx, at);
      const beam = this.beams[camp]?.createInstance(`control-beam-${id}`) ?? null;
      if (beam) {
        beam.position.set(at.x, at.y + BEAM_HEIGHT / 2, at.z);
        beam.isPickable = false;
      }
      this.pickups.set(id, { at, systems: system ? [system] : [], beam, camp });
    });
    for (const id of [...this.pickups.keys()]) if (!seen.has(id)) this.stopPickup(id);
    // Traînées du faisceau qui montent.
    for (const texture of this.beamTextures) texture.vOffset = (texture.vOffset - BEAM_SCROLL * this.lastDt) % 1;
  }

  private stopPickup(id: string) {
    const live = this.pickups.get(id);
    for (const system of live?.systems ?? []) system.stop();
    live?.beam?.dispose();
    this.pickups.delete(id);
  }

  // Faisceau d'un camp : cylindre ouvert, éclairé de lui-même et additif (il éclaircit ce qu'il y a derrière). Deux
  // textures dessinées une fois : les traînées verticales (qui défilent) et le fondu, plein au sol, nul en haut.
  private createBeam(camp: number) {
    const scene = this.scene;
    const mesh = CreateCylinder(`control-beam-${camp}`, {
      height: BEAM_HEIGHT,
      diameterBottom: BEAM_DIAMETER[0],
      diameterTop: BEAM_DIAMETER[1],
      tessellation: 16,
      cap: Mesh.NO_CAP,
    }, scene);
    mesh.isPickable = false;
    mesh.isVisible = false;
    const streaks = new DynamicTexture(`control-beam-streaks-${camp}`, { width: 64, height: 128 }, scene, true);
    const ctx = streaks.getContext() as CanvasRenderingContext2D;
    // Dessiné dans la couleur du camp (Babylon ajoute la texture lumineuse à emissiveColor, laissée noire).
    const color = BEAM_COLORS[camp].scale(BEAM_STRENGTH[camp]);
    const rgb = (k: number) => `${Math.round(color.r * k * 255)},${Math.round(color.g * k * 255)},${Math.round(color.b * k * 255)}`;
    ctx.fillStyle = `rgb(${rgb(0.35)})`;
    ctx.fillRect(0, 0, 64, 128);
    // Traînées : des bandes claires de longueurs et d'éclat variés, réparties autour du faisceau.
    let seed = 7 + camp * 13;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 14; i++) {
      const x = random() * 64;
      const y = random() * 128;
      const length = 20 + random() * 50;
      const gradient = ctx.createLinearGradient(0, y, 0, y + length);
      const light = 0.7 + random() * 0.3;
      gradient.addColorStop(0, `rgba(${rgb(light)},0)`);
      gradient.addColorStop(0.5, `rgba(${rgb(light)},1)`);
      gradient.addColorStop(1, `rgba(${rgb(light)},0)`);
      ctx.fillStyle = gradient;
      for (const dy of [0, -128, 128]) ctx.fillRect(x, y + dy, 3 + random() * 5, length);
    }
    streaks.update();
    streaks.wrapV = Texture.WRAP_ADDRESSMODE;
    const fade = new DynamicTexture(`control-beam-fade-${camp}`, { width: 4, height: 64 }, scene, true);
    const fctx = fade.getContext() as CanvasRenderingContext2D;
    const gradient = fctx.createLinearGradient(0, 0, 0, 64);
    // Le haut du canvas va en haut du faisceau (le cylindre a v = 0 au sol, la texture est retournée au chargement) :
    // nul en haut, plein près du sol, un peu adouci au contact du sol. Opacité lue dans la luminosité (getAlphaFromRGB) :
    // des gris opaques, pas de transparence dans le canvas.
    gradient.addColorStop(0, "rgb(0,0,0)");
    gradient.addColorStop(0.45, "rgb(115,115,115)");
    gradient.addColorStop(0.85, "rgb(255,255,255)");
    gradient.addColorStop(1, "rgb(153,153,153)");
    fctx.fillStyle = gradient;
    fctx.fillRect(0, 0, 4, 64);
    fade.update();
    fade.getAlphaFromRGB = true;
    const material = new StandardMaterial(`control-beam-${camp}`, scene);
    material.disableLighting = true;
    // Sans éclairage, la couleur de base s'ajoute telle quelle : noire, seule la lumière propre (emissive) compte.
    material.diffuseColor = Color3.Black();
    material.specularColor = Color3.Black();
    material.emissiveTexture = streaks;
    material.emissiveColor = Color3.Black();
    material.opacityTexture = fade;
    material.alphaMode = Constants.ALPHA_ADD;
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    mesh.material = material;
    this.beams[camp] = mesh;
    this.beamTextures.push(streaks);
  }

  private glowMaterial(name: string, color: Color3, alpha: number): StandardMaterial {
    const material = new StandardMaterial(name, this.scene);
    material.disableLighting = true;
    material.emissiveColor = color;
    material.alpha = alpha;
    material.backFaceCulling = false;
    return material;
  }

  // Couronne posée sur le sol autour de la stèle (à lift m au-dessus), sur une part (0 à 1) du tour, en partant du nord.
  private ringMesh(name: string, center: { x: number; z: number }, part: number, inner: number, outer: number, lift = 0.1): Mesh {
    const mesh = new Mesh(name, this.scene);
    const segments = Math.max(2, Math.ceil(RING_SEGMENTS * part));
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * part * Math.PI * 2;
      for (const r of [inner, outer]) {
        const x = center.x + Math.sin(a) * r;
        const z = center.z + Math.cos(a) * r;
        positions.push(x, this.heightAt(x, z) + lift, z);
      }
      if (i < segments) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.applyToMesh(mesh);
    mesh.isPickable = false;
    return mesh;
  }

  dispose() {
    this.disposed = true;
    for (const zone of this.zones) zone.root.dispose(false, true);
    for (const zone of this.zones) for (const mesh of [zone.ring, zone.fill]) mesh.dispose(false, true);
    for (const id of [...this.pickups.keys()]) this.stopPickup(id);
    for (const beam of this.beams) beam.dispose(false, true);
    for (const container of this.containers) container.dispose();
    for (const { mesh } of this.homeRings) mesh.dispose(false, true);
    this.shrinkWall.dispose(false, true);
  }
}
