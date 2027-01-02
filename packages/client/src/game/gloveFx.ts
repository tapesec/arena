import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { AUTO_SHOT_RELEASE } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import { BODY_CENTER } from "./codeVisuals";
import { GroundHits, Later, type HeightAt } from "./fxBits";
import type { FxMarks } from "./fxMarks";
import { PICK_LANDS } from "./pickSwing";
import type { SpellLight } from "./spellLights";

// The gloves of the shop: one basic attack in three strikes double (see shared/shop.ts), and this is how one knows it, in
// the style of the spells (direction-artistique-sorts.md). The fist lights up in gold as the blow leaves; where it lands, a
// big golden star, sparks flying off all around it, a ring on the ground, and a short freeze of the bodies. Its number is
// golden too, with a "×2" (WorldOverlay).

export const GLOVES = new Color3(1, 0.68, 0.1);
export const GLOVES_PALETTE = "gants";

// The flame in the fist: its size (1: that of a bolt in the hand), the time it takes to grow, and to go once it has struck.
const FIST = { size: 1.25, grow: 0.08, fade: 0.2 };
const STAR = 1.9;
const SPARKS = { count: 7, from: 0.3, to: 1.5, run: 0.13, width: 0.17 };
const RING = { radius: 1.5, time: 0.4 };
const FLASH = { radius: 4, intensity: 0.8, time: 0.3 };
const STOP = 0.07;
// In front of the body struck, on the striker's side (m), or the star would be inside it.
const FRONT = 0.45;

// What it needs of a character (PlayerVisual).
export interface GloveActor {
  root: TransformNode;
  isAlive: boolean;
  // Out of our sight: nothing may give it away.
  unseen: boolean;
  state: { classId: string };
  handPosition(out: Vector3, which?: "free" | "staff"): Vector3;
  hitStop(seconds: number): void;
}

interface Fist {
  actor: GloveActor;
  hand: (out: Vector3) => Vector3;
  flame: Mesh;
  halo: Mesh;
  age: number;
  // When the blow lands (or the shot leaves): it goes out.
  until: number;
}

export class GloveFx {
  private fists: Fist[] = [];
  private flashes: { at: Vector3; age: number }[] = [];
  private readonly later = new Later();
  private readonly hits: GroundHits;
  private readonly at = new Vector3();

  constructor(scene: ConstructorParameters<typeof GroundHits>[0], private bolts: BoltFx, marks: FxMarks, heightAt: HeightAt) {
    this.hits = new GroundHits(scene, marks, heightAt);
  }

  // A shot leaves: from the hand (or the gun, the wand) that fires it.
  onShot(shooter: GloveActor, target: TransformNode, hand: () => Vector3 | null) {
    if (shooter.unseen) return;
    this.light(shooter, (out) => out.copyFrom(hand() ?? shooter.handPosition(out)), AUTO_SHOT_RELEASE);
    this.later.in(AUTO_SHOT_RELEASE, () => {
      const from = hand();
      if (!from || !shooter.isAlive || shooter.unseen || target.isDisposed()) return;
      this.bolts.tonguesAt(GLOVES_PALETTE, from.clone(), target.getAbsolutePosition().subtract(shooter.root.getAbsolutePosition()).normalize());
    });
  }

  // A blow starts: it lands in about `lands` seconds (told by `land` when the blade is followed, see MeleeFx).
  onBlow(striker: GloveActor, lands: number) {
    if (!striker.unseen) this.light(striker, (out) => striker.handPosition(out, "staff"), lands);
  }

  // The Builder's pickaxe: no one follows its iron, it always lands at the same moment.
  onPickaxe(striker: GloveActor, target: GloveActor) {
    this.onBlow(striker, PICK_LANDS);
    this.later.in(PICK_LANDS, () => this.land(striker, target));
  }

  // It lands, at `at` (null: in front of the target).
  land(striker: GloveActor, target: GloveActor, at: Vector3 | null = null, melee = true) {
    if (target.root.isDisposed() || striker.root.isDisposed() || target.unseen) return;
    const feet = target.root.getAbsolutePosition();
    const way = feet.subtract(striker.root.getAbsolutePosition());
    way.y = 0;
    if (way.lengthSquared() < 1e-4) way.set(0, 0, 1);
    way.normalize();
    const center = at?.clone() ?? feet.add(new Vector3(0, BODY_CENTER, 0)).subtractInPlace(way.scale(FRONT));
    // (No white puffs, unlike a bolt: gold only.)
    this.bolts.burst(GLOVES_PALETTE, center, way, STAR, false);
    this.bolts.tonguesAt(GLOVES_PALETTE, center, way);
    // Sparks all around it, across the way of the blow, leaning back towards whoever struck.
    const side = new Vector3(way.z, 0, -way.x);
    const turn = Math.random() * Math.PI;
    for (let i = 0; i < SPARKS.count; i++) {
      const angle = turn + (i / SPARKS.count) * Math.PI * 2;
      const out = side.scale(Math.cos(angle)).addInPlaceFromFloats(0, Math.sin(angle), 0).subtractInPlace(way.scale(0.35)).normalize();
      const reach = SPARKS.to * (0.75 + Math.random() * 0.5);
      this.bolts.streak(GLOVES_PALETTE, center.add(out.scale(SPARKS.from)), center.add(out.scale(reach)), SPARKS.run, { width: SPARKS.width, tail: 0.6, fade: 0.12, light: false });
    }
    this.hits.ring(feet, RING.radius, RING.time, GLOVES);
    this.flashes.push({ at: center, age: 0 });
    target.hitStop(STOP);
    if (!melee) return;
    striker.hitStop(STOP);
    for (const fist of this.fists) if (fist.actor === striker) fist.until = Math.min(fist.until, fist.age);
  }

  update(dt: number) {
    this.later.update(dt);
    this.hits.update(dt);
    for (const flash of this.flashes) flash.age += dt;
    this.flashes = this.flashes.filter((flash) => flash.age < FLASH.time);
    this.fists = this.fists.filter((fist) => {
      fist.age += dt;
      const gone = fist.age - fist.until;
      if (gone >= FIST.fade || !fist.actor.isAlive || fist.actor.unseen || fist.actor.root.isDisposed()) {
        this.put(fist);
        return false;
      }
      const size = FIST.size * Math.min(1, fist.age / FIST.grow) * (1 - Math.max(0, gone) / FIST.fade) * (1 + 0.12 * Math.sin(fist.age * 34));
      this.bolts.placeFlame(fist.flame, fist.halo, fist.hand(this.at), size);
      return true;
    });
  }

  lights(out: SpellLight[]) {
    this.hits.lights(out);
    for (const { at, age } of this.flashes) out.push({ x: at.x, y: at.y, z: at.z, radius: FLASH.radius, intensity: FLASH.intensity * (1 - age / FLASH.time) ** 2, color: GLOVES });
    for (const { flame } of this.fists) out.push({ x: flame.position.x, y: flame.position.y, z: flame.position.z, radius: 2.5, intensity: 0.5, color: GLOVES });
  }

  clear() {
    for (const fist of this.fists) this.put(fist);
    this.fists = [];
    this.flashes = [];
    this.later.clear();
    this.hits.clear();
  }

  private light(actor: GloveActor, hand: Fist["hand"], until: number) {
    const flame = this.bolts.takePiece("flame", GLOVES_PALETTE);
    const halo = this.bolts.takePiece("halo", GLOVES_PALETTE);
    if (!flame || !halo) return;
    this.bolts.placeFlame(flame, halo, hand(this.at), 0);
    this.fists.push({ actor, hand, flame, halo, age: 0, until });
  }

  private put({ flame, halo }: Fist) {
    this.bolts.givePiece(flame);
    this.bolts.givePiece(halo);
  }
}
