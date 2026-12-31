import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import { terrainHeight } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import type { CharacterAssets, PlacedProp } from "./characterAssets";
import { GroundCracks } from "./groundCracks";
import type { SpellLight } from "./spellLights";

// A mirror of the Mirage (2026-12-30): one of her sails planted in the sand. It snaps open like a fan, sways a little as
// a sail does, flashes when it shoots, and bursts into glass at the first blow.

// In public/models/ (made by scripts/build-marksman-gear.py, copied by scripts/assemble-marksman-gear.mjs).
export const MIRROR_FILE = "summons/mirror.glb";
// A little taller than her.
const HEIGHT = 2.1;
const OPEN = 0.28;
const FLASH = 0.35;
// Its glass.
const PALETTE = "glace";
const GLOW = new Color3(1, 0.86, 0.6);

export function preloadMirror(assets: CharacterAssets) {
  void assets.prop(MIRROR_FILE);
}

export class MirrorModel {
  private readonly body: TransformNode;
  private model: PlacedProp | null = null;
  private cracks: GroundCracks | null = null;
  private time = 0;
  private flashAt = -Infinity;
  private readonly seed = Math.random() * 6;
  private readonly middle = new Vector3();
  private readonly planted = new Vector3();
  private alive = true;
  private disposed = false;

  constructor(private scene: Scene, private root: TransformNode, private bolts: BoltFx, assets: CharacterAssets) {
    this.body = new TransformNode("mirror-body", scene);
    this.body.parent = root;
    this.body.scaling.setAll(0.01);
    void assets.prop(MIRROR_FILE).then((prop) => {
      // (Broken while it loaded.)
      if (!prop || this.disposed || !this.alive) return;
      this.model = prop.place(this.body, HEIGHT);
    });
  }

  // It shoots, or answers her.
  flash() {
    this.flashAt = this.time;
  }

  // The middle of its glass, where its rays leave from and come back to.
  glass(): Vector3 {
    this.root.getAbsolutePosition().addToRef(UP, this.middle);
    return this.middle;
  }

  update(dt: number, alive: boolean) {
    if (this.disposed) return;
    if (this.alive && !alive) this.shatter();
    this.alive = alive;
    const at = this.root.getAbsolutePosition();
    // She has traded places with it: planted again, there.
    const moved = this.time > 0 && Vector3.DistanceSquared(at, this.planted) > 1;
    if (!alive || moved) this.cracks?.leave();
    if (this.cracks?.update(dt) === false) {
      this.cracks.dispose();
      this.cracks = null;
    }
    if (!alive) return;
    if (this.time === 0 || moved) {
      this.time = 0;
      this.planted.copyFrom(at);
      this.cracks?.dispose();
      this.cracks = new GroundCracks(this.scene, at.x, at.z, 0.9, 5, terrainHeight);
      this.bolts.burst(PALETTE, this.glass().clone(), Vector3.Up(), 0.7);
      this.flashAt = 0;
    }
    this.time += dt;
    // A fan that snaps open, past its width, then settles.
    const s = Math.min(1, this.time / OPEN) - 1;
    const open = Math.max(0.05, 1 + 2.7 * s * s * s + 1.7 * s * s);
    const flash = Math.max(0, 1 - (this.time - this.flashAt) / FLASH);
    this.body.scaling.set(open * (1 + 0.08 * flash), Math.min(1, 0.4 + open * 0.6) * (1 + 0.05 * flash), 1);
    // Its glass to whoever watches: seen edge on, it would be a stick.
    const camera = this.scene.activeCamera?.globalPosition;
    const yaw = camera ? Math.atan2(camera.x - at.x, camera.z - at.z) - this.root.rotation.y : 0;
    Quaternion.RotationYawPitchRollToRef(yaw + Math.sin(this.time * 1.3 + this.seed) * 0.05, -0.1 + Math.sin(this.time * 1.9 + this.seed) * 0.025 - 0.12 * flash, 0, (this.body.rotationQuaternion ??= new Quaternion()));
  }

  private shatter() {
    const at = this.glass().clone();
    this.bolts.burst(PALETTE, at, Vector3.Up(), 1.5);
    this.bolts.tonguesAt(PALETTE, at, Vector3.Up());
    this.model?.dispose();
    this.model = null;
  }

  lights(out: SpellLight[]) {
    if (!this.alive || this.disposed) return;
    const p = this.root.getAbsolutePosition();
    const flash = Math.max(0, 1 - (this.time - this.flashAt) / FLASH);
    out.push({ x: p.x, y: p.y + 1.1, z: p.z, radius: 3, intensity: 0.25 + 0.7 * flash, color: GLOW });
  }

  dispose() {
    this.disposed = true;
    this.model?.dispose();
    this.cracks?.dispose();
    this.body.dispose();
  }
}
const UP = new Vector3(0, 1.15, 0);
