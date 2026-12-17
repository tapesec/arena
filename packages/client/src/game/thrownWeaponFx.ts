import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { CharacterInstance } from "./characterAssets";
import { BODY_CENTER } from "./codeVisuals";

// Thrown weapon (the Guardian's Weapon Throw): the weapon held in the right hand leaves it, spins through the air to
// the target, hits, and is back in the hand at once. The real weapon of the character flies, not a copy: the hand is
// empty meanwhile. It leaves at the end of the throwing gesture (delay).

const THROWING_HAND = "hand_r";
// Turns made in the air.
const TURNS = 2;
// Top of the flight above the straight line, as a share of the distance (capped, meters).
const ARC = 0.05;
const ARC_MAX = 0.8;

interface Thrown {
  character: CharacterInstance;
  target: TransformNode;
  // The weapon in the air, null before it leaves the hand (and when the hand is empty by then).
  flying: Flying | null;
  // Seconds since the weapon left: negative during the gesture.
  age: number;
  flight: number;
  onArrive: () => void;
}

interface Flying {
  node: TransformNode;
  hand: TransformNode;
  // Place in the hand, given back at the end.
  position: Vector3;
  rotation: Vector3;
  quaternion: Quaternion | null;
  scaling: Vector3;
  from: Vector3;
  spinFrom: Quaternion;
}

export class ThrownWeaponFx {
  private thrown: Thrown[] = [];

  // Throws the weapon of the character's right hand at the target: it leaves after delay seconds (the gesture), flies
  // flight seconds, and onArrive is called when it hits. False when the hand holds nothing to throw: the caller draws
  // another projectile.
  launch(character: CharacterInstance, target: TransformNode, delay: number, flight: number, onArrive: () => void): boolean {
    if (character.root.isDisposed() || target.isDisposed() || !this.held(character)) return false;
    const thrown: Thrown = { character, target, flying: null, age: -Math.max(0, delay), flight: Math.max(0.01, flight), onArrive };
    this.thrown.push(thrown);
    if (thrown.age >= 0) thrown.flying = this.release(character);
    return true;
  }

  update(dt: number) {
    for (const thrown of [...this.thrown]) {
      // The caster left (disconnected, out of sight) with its weapon in the air: nothing to give back.
      if (thrown.character.root.isDisposed()) {
        this.thrown = this.thrown.filter((t) => t !== thrown);
        continue;
      }
      const before = thrown.age;
      thrown.age += dt;
      // End of the gesture: the weapon leaves the hand (nothing flies if the hand was emptied meanwhile).
      if (before < 0 && thrown.age >= 0) thrown.flying = this.release(thrown.character);
      if (thrown.age >= thrown.flight || thrown.target.isDisposed()) {
        // A target gone in mid-flight is not hit. The weapon is back in the hand at once.
        if (!thrown.target.isDisposed()) thrown.onArrive();
        this.restore(thrown);
        continue;
      }
      if (thrown.age >= 0) this.place(thrown);
    }
  }

  // Weapons back in the hands at once, without hitting (tuning page restarted, effects cleared).
  clear() {
    for (const thrown of [...this.thrown]) this.restore(thrown);
  }

  private held(character: CharacterInstance): TransformNode | undefined {
    return character.weapons.find((weapon) => !weapon.isDisposed() && (weapon.parent as TransformNode | null)?.name === THROWING_HAND);
  }

  // Detaches the weapon from the hand, keeping its place in the world.
  private release(character: CharacterInstance): Flying | null {
    const node = this.held(character);
    if (!node) return null;
    const hand = node.parent as TransformNode;
    const saved = { position: node.position.clone(), rotation: node.rotation.clone(), quaternion: node.rotationQuaternion?.clone() ?? null, scaling: node.scaling.clone() };
    node.computeWorldMatrix(true);
    node.setParent(null);
    return { node, hand, ...saved, from: node.position.clone(), spinFrom: node.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(node.rotation) };
  }

  private restore(thrown: Thrown) {
    this.thrown = this.thrown.filter((t) => t !== thrown);
    const flying = thrown.flying;
    if (!flying || flying.node.isDisposed() || flying.hand.isDisposed()) return;
    const { node } = flying;
    node.parent = flying.hand;
    node.position.copyFrom(flying.position);
    node.rotation.copyFrom(flying.rotation);
    node.rotationQuaternion = flying.quaternion;
    node.scaling.copyFrom(flying.scaling);
  }

  private place(thrown: Thrown) {
    const flying = thrown.flying;
    if (!flying || flying.node.isDisposed()) return;
    const { node, from } = flying;
    const end = thrown.target.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
    const t = Math.min(1, thrown.age / thrown.flight);
    Vector3.LerpToRef(from, end, t, node.position);
    node.position.y += Math.sin(t * Math.PI) * Math.min(ARC_MAX, Vector3.Distance(from, end) * ARC);
    // End over end, around the flat axis across the flight.
    const along = end.subtract(from);
    const axis = new Vector3(along.z, 0, -along.x);
    if (axis.lengthSquared() < 1e-6) axis.set(1, 0, 0);
    axis.normalize();
    node.rotationQuaternion = Quaternion.RotationAxis(axis, t * TURNS * Math.PI * 2).multiply(flying.spinFrom);
  }
}
