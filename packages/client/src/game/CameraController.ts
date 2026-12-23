import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

// Isometric view, tilted about 46° from the vertical (55° before 2026-11-19: steeper, walls hide the player less and
// the view reaches further around them). Facing north by default, as in a match and the tutorial (see faceTowards).
const DEFAULT_ALPHA = -Math.PI / 2;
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

// Fixed camera (decided 2026-11-30, for the phone and tablet port): it follows the player without ever turning. Its
// orientation is set by faceTowards (north up in a match, see Game.updateCamera); only the wheel changes something
// (the zoom).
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

  // How much further the view reaches on the ground towards the top of the screen than towards the bottom, from the
  // followed point (metres, at the current zoom): the tilted camera sees about twice as far up (24 m against 12.6 m at
  // the default zoom). Shifting the followed point by this much mirrors the two.
  reachGap(): number {
    const radius = this.camera.radius;
    const height = radius * Math.cos(BETA);
    const back = radius * Math.sin(BETA);
    const down = Math.PI / 2 - BETA;
    const up = height / Math.tan(down - FOV / 2) - back;
    const near = back - height / Math.tan(down + FOV / 2);
    return up - near;
  }

  // shiftZ: how far the view is moved south of the followed point (north camp, see Game.updateCamera). hearAt: where
  // sounds are heard from (the player, not the view's centre moved by the shift or the combat framing).
  follow(position: Vector3, shiftZ = 0, hearAt: { x: number; z: number } = position) {
    this.camera.target.copyFrom(position);
    this.camera.target.z -= shiftZ;
    this.listenerPoint.x = hearAt.x;
    this.listenerPoint.z = hearAt.z;
  }

  // Where sounds are heard from (see follow).
  get listener(): { readonly x: number; readonly z: number } {
    return this.listenerPoint;
  }
  private listenerPoint = { x: 0, z: 0 };

  // Place la caméra dans le dos d'un personnage orienté selon facing (sans changer zoom ni inclinaison).
  // Inverse de yaw : la caméra regarde vers (sin facing, cos facing) quand α = atan2(-cos, -sin).
  faceTowards(facing: number) {
    this.camera.alpha = Math.atan2(-Math.cos(facing), -Math.sin(facing));
  }

  // A shot away from the game view (the gates of the 3v3 arena rising): blend 1 looks along facing, tilted at beta, from
  // radius meters; 0 is the game view, and in between a glide from one to the other. To call at every frame after
  // faceTowards, which sets the direction of the game view. The zoom of the player is given back at the end.
  private gameRadius: number | null = null;
  shot(blend: number, facing: number, beta: number, radius: number) {
    if (blend <= 0) {
      if (this.gameRadius === null) return;
      this.camera.radius = this.gameRadius;
      this.camera.beta = BETA;
      this.gameRadius = null;
      return;
    }
    this.gameRadius ??= this.camera.radius;
    const from = this.camera.alpha;
    const turn = Math.atan2(-Math.cos(facing), -Math.sin(facing)) - from;
    // The short way round.
    this.camera.alpha = from + Math.atan2(Math.sin(turn), Math.cos(turn)) * blend;
    this.camera.beta = BETA + (beta - BETA) * blend;
    this.camera.radius = this.gameRadius + (radius - this.gameRadius) * blend;
  }

  // Moves the picture without moving the view point (shares of the height of the view, see cameraShake.ts): shadows, map
  // and sounds, which follow the point looked at, are left alone.
  offsetPicture(x: number, y: number) {
    const height = 2 * this.camera.radius * Math.tan(this.camera.fov / 2);
    this.camera.targetScreenOffset.set(x * height, y * height);
  }

  // Zoom par défaut (l'orientation ne change pas).
  resetZoom() {
    this.camera.radius = DEFAULT_RADIUS;
  }

  private handleWheel = (event: WheelEvent) => {
    event.preventDefault();
    // Not during a shot: the zoom is the player's, given back when it ends.
    if (this.gameRadius !== null) return;
    const radius = this.camera.radius * (1 + event.deltaY * ZOOM_SPEED);
    this.camera.radius = Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, radius));
  };

  // Pas de menu contextuel du navigateur sur le jeu.
  private preventDefault = (event: Event) => event.preventDefault();
}
