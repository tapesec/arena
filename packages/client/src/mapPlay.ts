// Mode jeu de l'éditeur de carte : un personnage du jeu qu'on promène sur la carte en cours d'édition, avec la caméra et
// le déplacement « moderne » du jeu (les touches font courir dans les directions de l'écran, clic droit pour tourner la
// caméra, molette pour zoomer). Les décors qui bloquent le passage l'arrêtent (voir mapWalk.ts) ; il suit le relief.
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { inputToDirection, MOVE_SPEED, NO_INPUT, WATER_SLOW, type MoveInput } from "@arena/shared";
import { CameraController } from "./game/CameraController";
import { CharacterAnimator } from "./game/CharacterAnimator";
import type { CharacterAssets, CharacterInstance } from "./game/characterAssets";
import { gameCharacter } from "./game/gameAppearances";
import { KeyboardInput } from "./game/KeyboardInput";
import { TUNING } from "./game/tuning";
import { pushOut, WALK_RADIUS, type WalkObstacle } from "./mapWalk";

// Lissage de la vitesse mesurée (choix de l'animation de déplacement), comme PlayerVisual.
const VELOCITY_SMOOTHING = 12;
// Plus grand pas de déplacement d'un coup (m), sous le rayon du personnage.
const MAX_SUBSTEP = 0.25;
// Plus haute marche qu'on monte sans sauter (m), hauteur de la poitrine (m), pesanteur d'une chute (m/s²).
export const STEP_UP = 0.6;
const CHEST = 1.4;
const GRAVITY = 25;
// Portée du regard à hauteur de genou (m, en plus du pas).
const KNEE_REACH = 0.3;

export interface PlayWorld {
  // Hauteur du sol (m).
  height(x: number, z: number): number;
  // Décors qui bloquent le passage.
  obstacles: readonly WalkObstacle[];
  // Moitié du côté de la carte (m).
  half: number;
  // Décors praticables : le dessus le plus haut sous « top » en (x, z) (null : aucun), et vrai si un décor coupe le
  // segment horizontal de (x, y, z) dans la direction (dx, dz), sur « length » m.
  surface(x: number, z: number, top: number): number | null;
  hits(x: number, y: number, z: number, dx: number, dz: number, length: number): boolean;
  // Eau peinte en (x, z) (rivière : ralentit, voir WATER_SLOW).
  water(x: number, z: number): boolean;
}

export class MapPlayer {
  readonly root: TransformNode;
  private controller: CameraController;
  private keyboard: KeyboardInput;
  private keys: MoveInput = { ...NO_INPUT };
  private model: CharacterInstance | null = null;
  private animator: CharacterAnimator | null = null;
  private disposed = false;
  private forward = 0;
  // Vitesse de chute (m/s, vers le bas).
  private fall = 0;
  private right = 0;

  constructor(
    scene: Scene,
    canvas: HTMLCanvasElement,
    assets: CharacterAssets,
    classId: string,
    camp: number,
    start: { x: number; z: number; facing: number },
    private readonly world: PlayWorld,
    // Échap : sortie du mode jeu.
    onExit: () => void,
    // Personnage chargé (ou introuvable).
    onLoaded: (ok: boolean) => void,
  ) {
    this.root = new TransformNode("map-player", scene);
    this.root.position.set(start.x, world.height(start.x, start.z), start.z);
    // Apparition au sol, ou sur une marche praticable qui le dépasse à peine (pas sur un tablier ou un toit au-dessus).
    this.root.position.y = this.groundAt(start.x, start.z, this.root.position.y);
    this.root.rotation.y = start.facing;
    this.controller = new CameraController(scene, canvas);
    this.controller.camera.minZ = 0.3;
    this.controller.camera.maxZ = 2000;
    this.controller.faceTowards(start.facing);
    this.controller.follow(this.root.position);
    this.keyboard = new KeyboardInput(
      (input) => (this.keys = input),
      (action) => {
        if (action === "clearTarget") onExit();
        else if (action === "resetCamera") this.controller.reset(this.root.rotation.y);
      },
    );
    void assets
      .create(classId, this.root, undefined, gameCharacter(classId, camp))
      .then((model) => {
        if (!model || this.disposed) {
          model?.dispose();
          if (!this.disposed) onLoaded(false);
          return;
        }
        this.model = model;
        for (const mesh of model.meshes) mesh.isPickable = false;
        this.animator = new CharacterAnimator(model.animations, model.set, TUNING[classId]);
        onLoaded(true);
      })
      .catch((error: unknown) => {
        console.error(`Personnage ${classId} : chargement impossible`, error);
        if (!this.disposed) onLoaded(false);
      });
  }

  // Sol sous (x, z) pour des pieds à « feet » : le relief, ou le dessus d'un décor praticable à portée de marche.
  private groundAt(x: number, z: number, feet: number): number {
    const terrain = this.world.height(x, z);
    const surface = this.world.surface(x, z, feet + STEP_UP);
    return surface === null ? terrain : Math.max(terrain, surface);
  }

  // Un petit pas de (dx, dz) ; faux s'il est arrêté par un décor praticable trop haut pour être monté.
  private move(dx: number, dz: number): boolean {
    const length = Math.hypot(dx, dz);
    if (length < 1e-9) return false;
    const p = this.root.position;
    const feet = p.y;
    const ux = dx / length;
    const uz = dz / length;
    // Au-dessus d'une marche (au centre et sur les deux épaules : une barrière ajourée arrête aussi), regardé de près
    // (KNEE_REACH : une rampe raide, qui monte de moins d'une marche sur cette distance, ne compte pas comme un mur), et à
    // hauteur de poitrine, plus le rayon du personnage.
    const side = WALK_RADIUS * 0.7;
    const rays: [number, number, number][] = [
      [STEP_UP + 0.1, 0, KNEE_REACH],
      [STEP_UP + 0.1, side, KNEE_REACH],
      [STEP_UP + 0.1, -side, KNEE_REACH],
      [CHEST, 0, WALK_RADIUS],
    ];
    for (const [h, offset, reach] of rays) {
      if (this.world.hits(p.x + uz * offset, feet + h, p.z - ux * offset, ux, uz, length + reach)) return false;
    }
    const pushed = pushOut({ x: p.x + dx, z: p.z + dz }, feet, this.world.obstacles);
    const limit = this.world.half - WALK_RADIUS;
    p.x = Math.min(limit, Math.max(-limit, pushed.x));
    p.z = Math.min(limit, Math.max(-limit, pushed.z));
    return true;
  }

  get camera(): Camera {
    return this.controller.camera;
  }

  // Un pas : déplacement, sol, collisions, animation, caméra.
  step(dt: number) {
    const root = this.root;
    const { x: x0, z: z0 } = root.position;
    const dir = inputToDirection({ ...this.keys, yaw: this.controller.yaw });
    if (dir.x !== 0 || dir.z !== 0) {
      root.rotation.y = Math.atan2(dir.x, dir.z);
      // Les pieds dans l'eau (pas sur le pont) : plus lent.
      const wading = this.world.water(root.position.x, root.position.z) && root.position.y < this.world.height(root.position.x, root.position.z) + 0.3;
      const distance = MOVE_SPEED * (wading ? 1 - WATER_SLOW : 1) * dt;
      // Par petits pas : quand l'image ralentit, un grand pas traverserait une palissade fine.
      const steps = Math.ceil(distance / MAX_SUBSTEP);
      const step = distance / steps;
      for (let i = 0; i < steps; i++) {
        // Contre un mur praticable (tour, rempart) : on glisse le long, sur l'axe qui reste libre.
        if (!this.move(dir.x * step, dir.z * step) && !this.move(dir.x * step, 0)) this.move(0, dir.z * step);
      }
    }
    // Sol : on monte d'un coup une marche, on suit une pente ou un escalier qui descend, on tombe d'un rebord.
    const ground = this.groundAt(root.position.x, root.position.z, root.position.y);
    if (ground >= root.position.y || (this.fall === 0 && ground >= root.position.y - STEP_UP)) {
      root.position.y = ground;
      this.fall = 0;
    } else {
      this.fall += GRAVITY * dt;
      root.position.y = Math.max(ground, root.position.y - this.fall * dt);
      if (root.position.y === ground) this.fall = 0;
    }

    // Vitesse dans le repère du personnage, lissée : course, pas de côté ou arrêt.
    const vx = (root.position.x - x0) / dt;
    const vz = (root.position.z - z0) / dt;
    const facing = root.rotation.y;
    const k = 1 - Math.exp(-VELOCITY_SMOOTHING * dt);
    this.forward += (vx * Math.sin(facing) + vz * Math.cos(facing) - this.forward) * k;
    this.right += (vx * Math.cos(facing) - vz * Math.sin(facing) - this.right) * k;
    this.animator?.update({
      alive: true,
      castAbility: "",
      castElapsed: 0,
      castDuration: 0,
      stunned: false,
      rooted: false,
      charging: false,
      rampart: false,
      forward: this.forward,
      right: this.right,
    });
    this.controller.follow(root.position);
  }

  dispose() {
    this.disposed = true;
    this.keyboard.dispose();
    this.controller.dispose();
    this.animator?.dispose();
    this.model?.dispose();
    this.controller.camera.dispose();
    this.root.dispose();
  }
}
