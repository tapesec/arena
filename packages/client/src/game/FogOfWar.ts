import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import { ARENA, ARENA_SIZE, EYE_HEIGHT, VISION_RANGE, terrainHeight, type Position } from "@arena/shared";
import { IS_TOUCH } from "../touch";
import { createTerrainMesh } from "./terrainMesh";

// Une case par mètre : la texture est étirée sur l'arène, le filtrage adoucit les bords.
const CELLS = ARENA_SIZE;
// Le champ de vision d'un allié n'est recalculé que s'il s'est déplacé d'au moins cette distance.
const RECOMPUTE_DISTANCE = 0.75;
// Nombre maximal de champs de vision recalculés par image : le coût est étalé, sans pic.
// Un seul (deux avant le 2026-11-30 : trop lourd sur téléphone).
const MAX_RECOMPUTES_PER_FRAME = 1;
// Fondu et envoi de la texture à la carte graphique : au plus une fois par FADE_INTERVAL secondes.
const FADE_INTERVAL = 1 / 30;
// Opacité du brouillard sur les zones non visibles.
const FOG_OPACITY = 0.62;
// Vitesse à laquelle une case s'éclaircit ou s'assombrit (fondu plutôt que saut).
const FADE_RATE = 6;
// Juste au-dessus du sol, sous les personnages.
const FOG_HEIGHT = 0.04;
const FOG_COLOR = [8, 10, 14];

export interface FogWatcher extends Position {
  id: string;
}

// Champ de vision d'un allié, calculé depuis la position indiquée.
interface Viewshed {
  x: number;
  z: number;
  // Indices des cases visibles (quelques milliers au plus, sur 22 500).
  cells: Uint32Array;
}

// Temps passé dans chaque étape (mesure des images, voir renderScale), si branché.
export type FogProfiler = (name: string, since: number) => number;

// Brouillard de guerre affiché : assombrit le sol hors de la vue de son équipe.
// Mêmes règles que le serveur (voir computeTeamVisibility) : à portée de vue d'un allié vivant,
// sans obstacle ni relief entre eux. Chaque allié a son champ de vision, recalculé quand il bouge.
export class FogOfWar {
  private mesh: Mesh;
  // Texture remplie directement depuis un tableau d'octets (RGBA) : pas de canvas 2D, dont la copie vers la carte
  // graphique coûtait jusqu'à 100 ms par image sur iPhone (mesuré le 2026-11-30) pendant les fondus.
  private texture: RawTexture;
  private pixels: Uint8Array;
  // Opacité voulue et opacité affichée de chaque case (0 = visible, 1 = dans le brouillard).
  private target = new Float32Array(CELLS * CELLS).fill(1);
  private shown = new Float32Array(CELLS * CELLS).fill(1);
  private viewsheds = new Map<string, Viewshed>();
  // Nombre d'alliés qui voient chaque case : un champ de vision recalculé ne touche que ses propres cases, au lieu de
  // refaire toute la grille pour chaque allié.
  private coverage = new Uint8Array(CELLS * CELLS);
  // Cases en cours de fondu (opacité affichée pas encore arrivée à l'opacité voulue) : le fondu ne parcourt qu'elles.
  private fading: number[] = [];
  private isFading = new Uint8Array(CELLS * CELLS);
  private fadeElapsed = 0;
  profile: FogProfiler | null = null;

  // heightAt : surface sur laquelle poser le voile (le sol, ou l'eau là où elle le recouvre).
  constructor(scene: Scene, heightAt: (x: number, z: number) => number = terrainHeight) {
    // Le brouillard épouse le relief, juste au-dessus du sol.
    this.mesh = createTerrainMesh("fog", scene, FOG_HEIGHT, ARENA_SIZE, heightAt);
    this.mesh.isPickable = false;

    this.pixels = new Uint8Array(CELLS * CELLS * 4);
    for (let i = 0; i < CELLS * CELLS; i++) {
      this.pixels[i * 4] = FOG_COLOR[0];
      this.pixels[i * 4 + 1] = FOG_COLOR[1];
      this.pixels[i * 4 + 2] = FOG_COLOR[2];
      this.pixels[i * 4 + 3] = FOG_OPACITY * 255;
    }
    // Première ligne du tableau = bord -z de l'arène (voir markCell). Pas d'inversion à l'envoi (invertY) : sur iPhone,
    // le navigateur la fait au processeur à chaque mise à jour.
    this.texture = RawTexture.CreateRGBATexture(this.pixels, CELLS, CELLS, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
    this.texture.name = "fogTexture";
    this.texture.hasAlpha = true;
    this.texture.wrapU = Texture.CLAMP_ADDRESSMODE;
    this.texture.wrapV = Texture.CLAMP_ADDRESSMODE;

    const material = new StandardMaterial("fogMaterial", scene);
    material.diffuseTexture = this.texture;
    material.useAlphaFromDiffuseTexture = true;
    material.disableLighting = true;
    material.emissiveColor = Color3.Black();
    material.specularColor = Color3.Black();
    this.mesh.material = material;
    this.setEnabled(false);
  }

  // Surface du voile changée (l'eau de la carte, connue une fois le décor chargé) : maillage refait, même matériau.
  setSurface(heightAt: (x: number, z: number) => number) {
    const scene = this.mesh.getScene();
    const enabled = this.mesh.isEnabled();
    const material = this.mesh.material;
    this.mesh.dispose();
    this.mesh = createTerrainMesh("fog", scene, FOG_HEIGHT, ARENA_SIZE, heightAt);
    this.mesh.isPickable = false;
    this.mesh.material = material;
    this.mesh.setEnabled(enabled);
  }

  dispose() {
    this.texture.dispose();
    this.mesh.dispose();
  }

  setEnabled(enabled: boolean) {
    if (enabled === this.mesh.isEnabled()) return;
    this.mesh.setEnabled(enabled);
    // À la réactivation, on repart de champs de vision recalculés.
    if (enabled) {
      for (const id of [...this.viewsheds.keys()]) this.setViewshed(id, null);
    }
  }

  // watchers : alliés vivants (dont soi-même).
  update(dt: number, watchers: FogWatcher[]) {
    if (!this.mesh.isEnabled()) return;
    let t = performance.now();
    this.updateViewsheds(watchers);
    if (this.profile) t = this.profile("brouillard·vue", t);
    this.fadeElapsed += dt;
    if (this.fadeElapsed < FADE_INTERVAL) return;
    const changed = this.fade(this.fadeElapsed);
    this.fadeElapsed = 0;
    if (this.profile) t = this.profile("brouillard·fondu", t);
    if (!changed) return;
    this.texture.update(this.pixels);
    if (this.profile) this.profile("brouillard·envoi", t);
  }

  // Remplace le champ de vision d'un allié (null : retiré) et note les cases dont la visibilité change.
  private setViewshed(id: string, next: Viewshed | null) {
    const previous = this.viewsheds.get(id);
    if (previous) for (const i of previous.cells) if (--this.coverage[i] === 0) this.startFade(i);
    if (next) {
      for (const i of next.cells) if (this.coverage[i]++ === 0) this.startFade(i);
      this.viewsheds.set(id, next);
    } else this.viewsheds.delete(id);
  }

  private startFade(i: number) {
    this.target[i] = this.coverage[i] > 0 ? 0 : 1;
    if (this.isFading[i]) return;
    this.isFading[i] = 1;
    this.fading.push(i);
  }

  // Recalcule les champs de vision des alliés qui ont bougé, les plus déplacés d'abord.
  private updateViewsheds(watchers: FogWatcher[]) {
    const present = new Set(watchers.map((w) => w.id));
    for (const id of [...this.viewsheds.keys()]) if (!present.has(id)) this.setViewshed(id, null);
    const moved = watchers
      .map((w) => {
        const known = this.viewsheds.get(w.id);
        return { watcher: w, distance: known ? Math.hypot(w.x - known.x, w.z - known.z) : Infinity };
      })
      .filter((m) => m.distance >= RECOMPUTE_DISTANCE)
      .sort((a, b) => b.distance - a.distance)
      .slice(0, MAX_RECOMPUTES_PER_FRAME);
    for (const { watcher } of moved) this.setViewshed(watcher.id, computeViewshed(watcher));
  }

  // Rapproche l'opacité affichée de l'opacité voulue, pour les seules cases en cours de fondu. Vrai si l'une a changé.
  private fade(dt: number): boolean {
    const step = 1 - Math.exp(-FADE_RATE * dt);
    const list = this.fading;
    let kept = 0;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      const delta = this.target[i] - this.shown[i];
      if (Math.abs(delta) < 0.002) {
        this.shown[i] = this.target[i];
        this.isFading[i] = 0;
      } else {
        this.shown[i] += delta * step;
        list[kept++] = i;
      }
      this.pixels[i * 4 + 3] = this.shown[i] * FOG_OPACITY * 255;
    }
    const changed = list.length > 0;
    list.length = kept;
    return changed;
  }
}

// Nombre de rayons lancés depuis chaque allié : assez pour ne sauter aucune case à portée de vue.
// Sur téléphone et tablette, un calcul trois fois plus léger (moins de rayons, pas d'un mètre, la taille d'une case) :
// quelques cases manquent au bord de la vue, effacées par le flou du voile.
const RAY_COUNT = IS_TOUCH ? 240 : 360;
// Pas de la grille des hauteurs (voir heights), en mètres.
const RAY_STEP = 0.5;
// Pas d'avancée le long d'un rayon, en mètres (un multiple de RAY_STEP).
const WALK_STEP = IS_TOUCH ? 1 : RAY_STEP;

// Cases visibles depuis une position, par lancer de rayons : le long de chaque rayon, une case est visible
// si un personnage qui s'y tiendrait dépasse la pente la plus haute rencontrée avant lui (même règle que
// la ligne de vue du serveur, à hauteur des yeux). Un décor qui coupe la vue compte comme un relief à sa hauteur : il
// cache ce qui est derrière lui, sauf à le regarder de plus haut.
// Hauteurs du sol et du haut des obstacles qui coupent la vue, relevées une fois tous les RAY_STEP mètres : lues au
// point le plus proche le long des rayons (environ 4 fois plus rapide que d'interroger la géométrie de la carte ; écart
// de 1,5 % des cases, invisible sur un voile flou). L'affichage seulement : le serveur garde les règles exactes.
const GRID_SIDE = Math.round(ARENA_SIZE / RAY_STEP) + 1;
let heightGrid: { ground: Float32Array; sight: Float32Array } | null = null;

function heights() {
  if (heightGrid) return heightGrid;
  const half = ARENA_SIZE / 2;
  const ground = new Float32Array(GRID_SIDE * GRID_SIDE);
  const sight = new Float32Array(GRID_SIDE * GRID_SIDE);
  for (let iz = 0; iz < GRID_SIDE; iz++) {
    for (let ix = 0; ix < GRID_SIDE; ix++) {
      const x = -half + ix * RAY_STEP;
      const z = -half + iz * RAY_STEP;
      ground[iz * GRID_SIDE + ix] = terrainHeight(x, z);
      sight[iz * GRID_SIDE + ix] = ARENA.sightTop(x, z);
    }
  }
  heightGrid = { ground, sight };
  return heightGrid;
}

// Tampons réutilisés d'un calcul à l'autre (pas d'allocation de 22 500 cases à chaque fois).
const seen = new Uint8Array(CELLS * CELLS);
const found: number[] = [];

function computeViewshed(from: Position): Viewshed {
  const cells = seen;
  found.length = 0;
  const half = ARENA_SIZE / 2;
  const range = VISION_RANGE;
  const { ground: groundGrid, sight } = heights();
  const eye = terrainHeight(from.x, from.z) + EYE_HEIGHT;
  markCell(cells, from.x, from.z);

  for (let ray = 0; ray < RAY_COUNT; ray++) {
    const angle = (ray / RAY_COUNT) * Math.PI * 2;
    const dirX = Math.sin(angle);
    const dirZ = Math.cos(angle);
    let horizon = -Infinity;
    for (let d = WALK_STEP; d <= range; d += WALK_STEP) {
      const x = from.x + dirX * d;
      const z = from.z + dirZ * d;
      if (x < -half || x > half || z < -half || z > half) break;
      const index = Math.round((z + half) / RAY_STEP) * GRID_SIDE + Math.round((x + half) / RAY_STEP);
      if ((groundGrid[index] + EYE_HEIGHT - eye) / d >= horizon) markCell(cells, x, z);
      horizon = Math.max(horizon, (sight[index] - eye) / d);
    }
  }
  const list = Uint32Array.from(found);
  for (const i of list) cells[i] = 0;
  return { x: from.x, z: from.z, cells: list };
}

function markCell(cells: Uint8Array, x: number, z: number) {
  const half = ARENA_SIZE / 2;
  const column = Math.min(CELLS - 1, Math.max(0, Math.floor(x + half)));
  // La première ligne de la texture correspond au bord -z de l'arène (texture envoyée sans inversion).
  const row = Math.min(CELLS - 1, Math.max(0, Math.floor(z + half)));
  const i = row * CELLS + column;
  if (cells[i]) return;
  cells[i] = 1;
  found.push(i);
}
