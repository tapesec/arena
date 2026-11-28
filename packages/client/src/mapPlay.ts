// Mode jeu de l'éditeur de carte : un personnage du jeu qu'on promène sur la carte en cours d'édition, avec la caméra et
// le déplacement « moderne » du jeu (les touches font courir dans les directions de l'écran, clic droit pour tourner la
// caméra, molette pour zoomer). Les décors qui bloquent le passage l'arrêtent (voir mapWalk.ts) ; il suit le relief.
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { inputToDirection, MOVE_SPEED, NO_INPUT, type MoveInput } from "@arena/shared";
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

export interface PlayWorld {
  // Hauteur du sol (m).
  height(x: number, z: number): number;
  // Décors qui bloquent le passage.
  obstacles: readonly WalkObstacle[];
  // Moitié du côté de la carte (m).
  half: number;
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
      // Par petits pas : quand l'image ralentit, un grand pas traverserait une palissade fine.
      const steps = Math.ceil((MOVE_SPEED * dt) / MAX_SUBSTEP);
      const step = (MOVE_SPEED * dt) / steps;
      const limit = this.world.half - WALK_RADIUS;
      for (let i = 0; i < steps; i++) {
        const pushed = pushOut({ x: root.position.x + dir.x * step, z: root.position.z + dir.z * step }, root.position.y, this.world.obstacles);
        root.position.x = Math.min(limit, Math.max(-limit, pushed.x));
        root.position.z = Math.min(limit, Math.max(-limit, pushed.z));
      }
    }
    root.position.y = this.world.height(root.position.x, root.position.z);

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
