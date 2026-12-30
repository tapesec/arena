import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { CharacterInstance } from "./characterAssets";
import { DisarmMark } from "./disarmMark";
import type { FxMarks } from "./fxMarks";

// Disarm (the Guardian's Riposte): what the target holds in its hands is knocked out of them, spins through the air
// and lands a few meters behind it. The weapons lie there until they come back: flown back to the hands when the
// disarm ends, or as soon as the target has walked onto them (recover). While they lie there, a mark tells their owner to
// pick them up (disarmMark.ts); the others only see the sign above the head (statusFx.ts).

// Bones whose items are knocked away: what is carried on the back or at the belt stays.
const HAND_BONES = new Set(["hand_r", "hand_l"]);
// Flight to the ground and flight back to the hands (seconds).
const THROW_TIME = 0.45;
const DISARM_RETURN_TIME = 0.3;
// Top of the flight above the straight line, turns made in the air, and height the weapon rests at (meters).
const THROW_HEIGHT = 1.3;
const THROW_TURNS = 2.25;
const REST_HEIGHT = 0.12;
// Gap between two weapons on the ground (meters, across the throw).
const SPREAD = 0.7;

interface Flying {
  node: TransformNode;
  hand: TransformNode;
  // Place in the hand, given back at the end.
  position: Vector3;
  rotation: Vector3;
  quaternion: Quaternion | null;
  scaling: Vector3;
  // Flight: from the hand to its spot on the ground, tumbling around axis.
  from: Vector3;
  to: Vector3;
  spinFrom: Quaternion;
  axis: Vector3;
  // Where the flight back starts from (where the weapon was when it began), null before.
  back: Vector3 | null;
}

interface Disarm {
  character: CharacterInstance;
  weapons: Flying[];
  age: number;
  // Seconds on the ground before the weapons fly back; Infinity until recover is called.
  hold: number;
  returning: number | null;
  // Where they lie, the share of the disarm still to go, and the mark over them once they have landed.
  spot: Vector3;
  left: (() => number) | null;
  mark: DisarmMark | null;
}

export class DisarmFx {
  private disarms: Disarm[] = [];

  // heightAt: ground height (the arena's terrain in game, the flat floor of the tuning page).
  constructor(
    private scene: Scene,
    private marks: FxMarks,
    private heightAt: (x: number, z: number) => number,
  ) {}

  // Knocks the hand-held weapons of a character away, distance meters along direction (a flat unit vector, away from
  // the attacker). They come back by themselves after hold seconds (flight included), or earlier with recover.
  // left: the share of the disarm still to go, for the mark over them (null: no mark, they are not the player's own).
  knockAway(character: CharacterInstance, direction: { x: number; z: number }, distance: number, hold: number, left: (() => number) | null = null) {
    this.restore(character);
    character.letGo?.();
    const held = character.weapons.filter((node) => !node.isDisposed() && HAND_BONES.has((node.parent as TransformNode | null)?.name ?? ""));
    if (!held.length) return;
    const center = character.root.getAbsolutePosition();
    const weapons = held.map((node, i): Flying => {
      const hand = node.parent as TransformNode;
      const saved = { position: node.position.clone(), rotation: node.rotation.clone(), quaternion: node.rotationQuaternion?.clone() ?? null, scaling: node.scaling.clone() };
      // Detached from the hand, keeping its place in the world.
      node.computeWorldMatrix(true);
      node.setParent(null);
      const side = (i - (held.length - 1) / 2) * SPREAD;
      const x = center.x + direction.x * distance + direction.z * side;
      const z = center.z + direction.z * distance - direction.x * side;
      return {
        node,
        hand,
        ...saved,
        from: node.position.clone(),
        to: new Vector3(x, this.heightAt(x, z) + REST_HEIGHT, z),
        spinFrom: node.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(node.rotation),
        // Tumbling forward: around the flat axis across the throw.
        axis: new Vector3(direction.z, 0, -direction.x),
        back: null,
      };
    });
    const [x, z] = [center.x + direction.x * distance, center.z + direction.z * distance];
    const spot = new Vector3(x, this.heightAt(x, z), z);
    this.disarms.push({ character, weapons, age: 0, hold: Math.max(THROW_TIME, hold), returning: null, spot, left, mark: null });
  }

  // The character has its weapons back now (it walked onto them): they fly back to its hands.
  recover(character: CharacterInstance) {
    const disarm = this.disarms.find((d) => d.character === character);
    if (disarm && disarm.returning === null) disarm.returning = 0;
  }

  update(dt: number) {
    for (const disarm of [...this.disarms]) {
      // The character left (disconnected, out of sight) while disarmed: nothing to give back.
      if (disarm.character.root.isDisposed()) {
        this.disarms = this.disarms.filter((d) => d !== disarm);
        disarm.mark?.dispose();
        continue;
      }
      disarm.age += dt;
      if (disarm.returning === null && disarm.age >= disarm.hold) disarm.returning = 0;
      if (disarm.returning !== null) {
        disarm.returning += dt;
        if (disarm.returning >= DISARM_RETURN_TIME) {
          this.restore(disarm.character);
          continue;
        }
      }
      for (const weapon of disarm.weapons) this.place(weapon, disarm);
      if (disarm.returning !== null) {
        disarm.mark?.dispose();
        disarm.mark = null;
      } else if (disarm.left && disarm.age >= THROW_TIME) {
        disarm.mark ??= new DisarmMark(this.scene, this.marks, disarm.spot);
        disarm.mark.update(dt, disarm.left(), disarm.weapons);
      }
    }
  }

  // Weapons back in the hands at once (tuning page restarted, character about to be disposed).
  restore(character: CharacterInstance) {
    const disarm = this.disarms.find((d) => d.character === character);
    if (!disarm) return;
    this.disarms = this.disarms.filter((d) => d !== disarm);
    disarm.mark?.dispose();
    for (const weapon of disarm.weapons) {
      if (weapon.node.isDisposed() || weapon.hand.isDisposed()) continue;
      weapon.node.parent = weapon.hand;
      weapon.node.position.copyFrom(weapon.position);
      weapon.node.rotation.copyFrom(weapon.rotation);
      weapon.node.rotationQuaternion = weapon.quaternion;
      weapon.node.scaling.copyFrom(weapon.scaling);
    }
  }

  clear() {
    for (const disarm of [...this.disarms]) this.restore(disarm.character);
  }

  private place(weapon: Flying, disarm: Disarm) {
    const { node } = weapon;
    if (node.isDisposed()) return;
    if (disarm.returning !== null) {
      // Straight back to the hand, wherever it is now.
      if (weapon.hand.isDisposed()) return;
      const t = Math.min(1, disarm.returning / DISARM_RETURN_TIME);
      weapon.back ??= node.position.clone();
      Vector3.LerpToRef(weapon.back, weapon.hand.getAbsolutePosition(), t * t, node.position);
      return;
    }
    const t = Math.min(1, disarm.age / THROW_TIME);
    Vector3.LerpToRef(weapon.from, weapon.to, t, node.position);
    node.position.y += Math.sin(t * Math.PI) * THROW_HEIGHT;
    // Ends tipped over a quarter turn: a blade held upright lies flat.
    node.rotationQuaternion = Quaternion.RotationAxis(weapon.axis, t * THROW_TURNS * Math.PI * 2).multiply(weapon.spinFrom);
  }
}
