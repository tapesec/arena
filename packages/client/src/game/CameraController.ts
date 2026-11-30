import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

// Vue isométrique : caméra en diagonale, inclinée d'environ 46° par rapport à la verticale (55° avant le
// 2026-11-19 : plus plongeante, les murs cachent moins le joueur et on voit plus loin autour de lui).
const DEFAULT_ALPHA = (-3 * Math.PI) / 4;
const BETA = 0.8;
// Distance de la caméra : assez près pour voir les personnages, la molette permet de reculer ou d'approcher.
// 37,4 m (26 m avant le 2026-11-21 : reculée de 25 %, puis de 15 %).
const DEFAULT_RADIUS = 37.4;
const MIN_RADIUS = 10;
const MAX_RADIUS = 55;
const FOV = 0.6;
// Vue par défaut en partie (reprise par le banc de comparaison de l'éditeur d'animations).
export const GAME_CAMERA = { fov: FOV, beta: BETA, radius: DEFAULT_RADIUS };

// Fraction de zoom par cran de molette (deltaY ≈ 100 par cran).
const ZOOM_SPEED = 0.001;

// Caméra fixe (décidé le 2026-11-30, pour le portage sur téléphone et tablette) : elle suit le joueur sans jamais
// tourner. Son orientation est posée une fois (faceTowards, dans le dos du personnage à son apparition) ; seule la
// molette change quelque chose (le zoom).
export class CameraController {
  readonly camera: ArcRotateCamera;

  constructor(
    scene: Scene,
    private canvas: HTMLCanvasElement,
  ) {
    this.camera = new ArcRotateCamera("camera", DEFAULT_ALPHA, BETA, DEFAULT_RADIUS, Vector3.Zero(), scene);
    this.camera.fov = FOV;

    canvas.addEventListener("contextmenu", this.preventDefault);
    canvas.addEventListener("wheel", this.handleWheel, { passive: false });
  }

  dispose() {
    this.canvas.removeEventListener("contextmenu", this.preventDefault);
    this.canvas.removeEventListener("wheel", this.handleWheel);
  }

  // Direction du "haut de l'écran" dans le monde, dans la convention partagée avec le serveur.
  // La caméra regarde vers (-cos α, -sin α), qu'on exprime sous la forme (sin yaw, cos yaw).
  get yaw(): number {
    return Math.atan2(-Math.cos(this.camera.alpha), -Math.sin(this.camera.alpha));
  }

  follow(position: Vector3) {
    this.camera.target.copyFrom(position);
  }

  // Place la caméra dans le dos d'un personnage orienté selon facing (sans changer zoom ni inclinaison).
  // Inverse de yaw : la caméra regarde vers (sin facing, cos facing) quand α = atan2(-cos, -sin).
  faceTowards(facing: number) {
    this.camera.alpha = Math.atan2(-Math.cos(facing), -Math.sin(facing));
  }

  // Zoom par défaut (l'orientation ne change pas).
  resetZoom() {
    this.camera.radius = DEFAULT_RADIUS;
  }

  private handleWheel = (event: WheelEvent) => {
    event.preventDefault();
    const radius = this.camera.radius * (1 + event.deltaY * ZOOM_SPEED);
    this.camera.radius = Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, radius));
  };

  // Pas de menu contextuel du navigateur sur le jeu.
  private preventDefault = (event: Event) => event.preventDefault();
}
