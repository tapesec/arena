import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";
import { IS_TOUCH } from "../touch";

// Résolution de la carte d'ombres, et côté (en mètres) de la zone ombrée, centrée sur ce que regarde la caméra :
// limiter la zone garde des ombres nettes sur une carte de 100 m.
// Téléphone et tablette : 1024, quatre fois moins de pixels à dessiner et à lire (ombres un peu plus floues).
const MAP_SIZE = IS_TOUCH ? 1024 : 2048;
// Téléphone et tablette : carte d'ombres refaite une image sur deux (une ombre qui suit avec une image de retard ne se
// voit pas, la carte graphique y gagne autant que le dessin de la scène sans ombres). La zone ombrée ne bouge qu'aux
// mêmes images (voir update) : déplacée entre deux rendus de la carte, elle aurait appliqué l'ancienne carte à la
// nouvelle position, et les ombres clignotaient quand le personnage courait (2026-12-01).
const GAME_EVERY = IS_TOUCH ? 2 : 1;
const GAME_REFRESH_RATE = GAME_EVERY > 1 ? RenderTargetTexture.REFRESHRATE_RENDER_ONCE : RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME;
// 86 m (60 m avant le 2026-11-21) : suit le recul de la caméra (+25 %, puis +15 %).
const AREA = 86;
// Distance à laquelle on place le soleil, en arrière du point regardé, et profondeur de la zone ombrée.
const SUN_DISTANCE = 60;
const DEPTH = 130;
// Les ombres laissent passer un peu de lumière (la lumière ambiante du ciel éclaire aussi les zones à l'ombre).
const DARKNESS = 0.35;

export interface ShadedPlace {
  center: Vector3;
  ux: number;
  uz: number;
  along: number;
  across: number;
  height: number;
}

// Ombres portées du soleil : personnages et décor bâti les projettent ; le sol et le décor les reçoivent.
// (En jeu, le décor de l'arène 3v3 n'en projette pas : son ombre est dessinée sur le sable, voir arenaLight.ts.)
// La nature (des milliers de copies) et les effets n'en projettent pas : ils coûteraient trop cher.
export class Shadows {
  private generator: ShadowGenerator;
  // Du point regardé jusqu'au soleil.
  private toSun: Vector3;

  // Last point looked at, and the direction of the sun the shaded area was placed for.
  private focus = new Vector3();
  private placedFor: Vector3;
  private moved: Observer<Scene> | null;

  constructor(private sun: DirectionalLight) {
    this.toSun = sun.direction.clone().normalize().scale(-SUN_DISTANCE);
    this.placedFor = sun.direction.clone();
    // The sun may move (the hour of a sky arena), after update() in the frame: just before the render, the shaded area
    // is placed again from where it stands now, and its map redrawn at once (an old map read through the new
    // direction would make the shadows swim).
    this.moved = sun.getScene().onBeforeRenderObservable.add(() => {
      const d = this.sun.direction;
      if (Vector3.DistanceSquared(d, this.placedFor) < 1e-10) return;
      this.placedFor.copyFrom(d);
      d.normalizeToRef(this.toSun);
      this.toSun.scaleInPlace(-SUN_DISTANCE);
      this.focus.addToRef(this.toSun, this.sun.position);
      if (this.place) this.frameOnPlace();
      this.generator.getShadowMap()?.resetRefreshCounter();
    });
    sun.autoUpdateExtends = false;
    sun.autoCalcShadowZBounds = false;
    sun.shadowFrustumSize = AREA;
    sun.shadowMinZ = 1;
    sun.shadowMaxZ = DEPTH;

    this.generator = new ShadowGenerator(MAP_SIZE, sun);
    // Bords adoucis par filtrage matériel (WebGL 2), peu coûteux.
    this.generator.usePercentageCloserFiltering = true;
    this.generator.filteringQuality = IS_TOUCH ? ShadowGenerator.QUALITY_LOW : ShadowGenerator.QUALITY_MEDIUM;
    // Décalages qui évitent les taches parasites (une surface qui s'ombre elle-même).
    this.generator.bias = 0.002;
    this.generator.normalBias = 0.02;
    this.generator.setDarkness(DARKNESS);
    const map = this.generator.getShadowMap();
    if (map) map.refreshRate = GAME_REFRESH_RATE;
    // Empreinte prise après le calcul des matrices de l'image (un décor tiré au gizmo n'a sa nouvelle matrice qu'à ce
    // moment), avant le rendu de la carte d'ombres.
    this.observer = sun.getScene().onAfterActiveMeshesEvaluationObservable.add(() => {
      if (this.onDemand) this.refreshIfChanged();
    });
  }
  private observer: Observer<Scene> | null;

  // A small place seen whole (the sky arena): the shaded area stays on it and is cut to its outline as the sun sees it,
  // a flat rectangle under a low sun. The same map covers it with pixels half as long on the ground, and the shadows
  // no longer crawl as one runs. (ux, uz): direction of its length; half sizes (m); height of what receives shadows.
  private place: ShadedPlace | null = null;
  fitTo(place: ShadedPlace | null) {
    this.place = place;
    if (place) this.frameOnPlace();
    else this.sun.shadowFrustumSize = AREA;
    this.generator.getShadowMap()?.resetRefreshCounter();
  }

  private frameOnPlace() {
    const { center, ux, uz, along, across, height } = this.place!;
    this.focus.copyFrom(center);
    center.addToRef(this.toSun, this.sun.position);
    // As the light builds its own view.
    const view = Matrix.LookAtLH(this.sun.position, center, Vector3.UpReadOnly);
    const low = new Vector3(Infinity, Infinity, 0);
    const high = new Vector3(-Infinity, -Infinity, 0);
    for (const a of [-along, along]) {
      for (const b of [-across, across]) {
        for (const y of [0, height]) {
          const corner = Vector3.TransformCoordinates(center.add(new Vector3(ux * a - uz * b, y, uz * a + ux * b)), view);
          low.minimizeInPlace(corner);
          high.maximizeInPlace(corner);
        }
      }
    }
    this.sun.shadowFrustumSize = 0;
    this.sun.shadowOrthoScale = 0;
    this.sun.orthoLeft = low.x;
    this.sun.orthoRight = high.x;
    this.sun.orthoBottom = low.y;
    this.sun.orthoTop = high.y;
  }

  // Ces maillages projettent une ombre (retirés d'eux-mêmes quand ils sont détruits).
  cast(meshes: Iterable<AbstractMesh>) {
    for (const mesh of meshes) this.generator.addShadowCaster(mesh, false);
  }

  // Ces maillages reçoivent les ombres.
  receive(meshes: Iterable<AbstractMesh>) {
    for (const mesh of meshes) mesh.receiveShadows = true;
  }

  // La zone ombrée suit ce que regarde la caméra (à appeler à chaque image). Carte refaite une image sur GAME_EVERY : la
  // zone et la carte changent ensemble, à la même image.
  private frame = 0;
  update(at: Vector3) {
    const focus = this.place ? this.place.center : at;
    this.focus.copyFrom(focus);
    if (!this.onDemand && GAME_EVERY > 1) {
      if (++this.frame % GAME_EVERY !== 0) return;
      focus.addToRef(this.toSun, this.sun.position);
      this.generator.getShadowMap()?.resetRefreshCounter();
      return;
    }
    focus.addToRef(this.toSun, this.sun.position);
  }

  // À la demande (éditeur, rien d'animé) : la carte d'ombres n'est refaite que si quelque chose a changé (zone ombrée,
  // soleil, ou un maillage qui projette une ombre : déplacé, montré, caché, ajouté, retiré) ; sinon l'image d'avant
  // reste, identique. Désactivé : refaite à chaque image (jeu : personnages animés, dont les os ne changent pas la
  // matrice du maillage).
  private onDemand = false;
  private signature = NaN;
  setOnDemand(enabled: boolean) {
    if (enabled === this.onDemand) return;
    this.onDemand = enabled;
    const map = this.generator.getShadowMap();
    if (!map) return;
    map.refreshRate = enabled ? RenderTargetTexture.REFRESHRATE_RENDER_ONCE : GAME_REFRESH_RATE;
    this.signature = NaN;
  }

  private refreshIfChanged() {
    const map = this.generator.getShadowMap();
    if (!map) return;
    const p = this.sun.position;
    const d = this.sun.direction;
    // Empreinte de tout ce qui change la carte d'ombres (updateFlag change à chaque modification d'une matrice).
    let hash = 17;
    const mix = (v: number) => (hash = (Math.imul(hash, 31) + (v | 0)) | 0);
    for (const v of [p.x, p.y, p.z, d.x, d.y, d.z]) mix(Math.round(v * 1e4));
    const list = map.renderList ?? [];
    mix(list.length);
    for (const mesh of list) {
      mix(mesh.getWorldMatrix().updateFlag);
      mix(mesh.isEnabled() && mesh.isVisible ? 1 : 0);
      mix(mesh.uniqueId);
    }
    if (hash !== this.signature) {
      this.signature = hash;
      map.resetRefreshCounter();
    }
  }

  dispose() {
    this.observer?.remove();
    this.observer = null;
    this.moved?.remove();
    this.moved = null;
    this.generator.dispose();
  }
}
