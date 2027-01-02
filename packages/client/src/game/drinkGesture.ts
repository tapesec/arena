import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { reach } from "./staffCarry";
import { along } from "./pickSwing";

// A potion drunk in the middle of the fight: the free hand brings a flask to the lips, the head goes back, the flask is
// emptied, then it is gone. Salts are only held under the nose. Laid over the animation after it is computed (like
// golfSwing.ts), on one arm and the head: the legs never stop. All is put back before the next animation step.

export const DRINK_LENGTH = 1.05;
// What was drunk starts to work (s).
export const DRINK_WORKS = 0.3;
// Seconds, then: how much of the gesture shows; how far the flask is tipped (degrees: 0 upright, 90 lying, its neck to the
// lips); how far back the head goes (degrees).
const SHARE = [[0, 0], [0.14, 1], [0.82, 1], [DRINK_LENGTH, 0]] as const;
const TIPPED = [[0, 0], [0.16, 25], [0.34, 118], [0.68, 128], [0.85, 40], [DRINK_LENGTH, 20]] as const;
const BACK = [[0, 0], [0.16, 6], [0.36, 30], [0.68, 34], [DRINK_LENGTH, 0]] as const;
const SNIFF_TIPPED = [[0, 0], [0.2, 14], [0.8, 20], [DRINK_LENGTH, 0]] as const;
const SNIFF_BACK = [[0, 0], [0.2, -12], [0.36, -10], [0.5, 24], [0.75, 18], [DRINK_LENGTH, 0]] as const;
// In lengths of the arm: the lips from the head's bone, ahead and up.
const LIPS = { ahead: 0.34, up: 0.12 };
// Where the hand holds the flask, along its height.
const HELD = 0.45;
// From the hand to the middle of the flask (m).
const PALM = 0.15;
const RAD = Math.PI / 180;
const UP = new Vector3(0, 1, 0);

export interface DrinkGesture {
  stop(): void;
}

// flask: its foot at its origin, its neck up, one unit high; shown for the time of the gesture, then given up (setEnabled).
export function drinkGesture(scene: Scene, root: TransformNode, bones: Map<string, TransformNode>, weapons: TransformNode[], flask: Mesh, sniffed: boolean): DrinkGesture | null {
  const head = bones.get("Head") ?? bones.get("head") ?? bones.get("neck_01");
  const arms = (["l", "r"] as const).map((side) => [bones.get(`upperarm_${side}`), bones.get(`lowerarm_${side}`), bones.get(`hand_${side}`)]);
  if (!head || arms.flat().some((bone) => !bone)) return null;
  const holding = (hand: TransformNode) => weapons.filter((node) => !node.isDisposed() && node.parent === hand);
  const [left, right] = arms as TransformNode[][];
  const arm = !holding(left[2]).length || holding(right[2]).length ? left : right;
  const side = arm === left ? -1 : 1;
  const moved = [...arm, head];
  for (const bone of moved) bone.rotationQuaternion ??= Quaternion.FromEulerVector(bone.rotation);
  const base = moved.map(() => new Quaternion());
  // (A shield in that hand is out of the way meanwhile.)
  const put = holding(arm[2]).map((node) => ({ node, scaling: node.scaling.clone() }));
  // (Gone to the belt, or knocked away, meanwhile: no longer ours.)
  const held = (node: TransformNode) => !node.isDisposed() && node.parent === arm[2];
  const size = flask.scaling.y;

  let time = 0;
  let written = false;
  const restore = () => {
    if (!written) return;
    written = false;
    moved.forEach((bone, i) => bone.rotationQuaternion!.copyFrom(base[i]));
    for (const { node, scaling } of put) if (held(node)) node.scaling.copyFrom(scaling);
  };
  const before = scene.onBeforeAnimationsObservable.add(restore, undefined, true);
  const stop = () => {
    scene.onBeforeAnimationsObservable.remove(before);
    scene.onBeforeRenderObservable.remove(after);
    restore();
    flask.setEnabled(false);
  };
  // (After what the gear lays on the same arm: a hand on a barrel, on a haft, under a book. See marksmanGear.ts.)
  const after = scene.onBeforeRenderObservable.add(() => {
    restore();
    time += scene.getEngine().getDeltaTime() / 1000;
    if (time >= DRINK_LENGTH || root.isDisposed()) return stop();
    moved.forEach((bone, i) => base[i].copyFrom(bone.rotationQuaternion!));
    for (const one of put) if (held(one.node)) one.scaling.copyFrom(one.node.scaling);
    written = true;
    const share = along(SHARE, time);
    const facing = root.rotation.y;
    const ahead = new Vector3(Math.sin(facing), 0, Math.cos(facing));
    const aside = new Vector3(ahead.z, 0, -ahead.x);

    // The head goes back, about the line of the shoulders.
    const world = refreshWorld(head.parent as TransformNode);
    const about = Vector3.TransformNormal(aside, world.clone().invert()).normalize();
    const angle = -along(sniffed ? SNIFF_BACK : BACK, time) * RAD * (world.determinant() < 0 ? -1 : 1);
    head.rotationQuaternion = Quaternion.RotationAxis(about, angle).multiply(head.rotationQuaternion!);

    // The hand, where it holds a flask whose neck is at the lips.
    const at = (node: TransformNode) => refreshWorld(node).getTranslation();
    const length = Vector3.Distance(at(arm[0]), at(arm[1])) + Vector3.Distance(at(arm[1]), at(arm[2]));
    const tipped = along(sniffed ? SNIFF_TIPPED : TIPPED, time) * RAD;
    const neck = UP.scale(Math.cos(tipped)).addInPlace(ahead.scale(-Math.sin(tipped)));
    const lips = at(head).addInPlace(ahead.scale(LIPS.ahead * length)).addInPlaceFromFloats(0, LIPS.up * length, 0);
    // (In the fingers, not through the hand: a little to the other side, and ahead.)
    const palm = aside.scale(-side * 0.5).addInPlace(Vector3.Cross(neck, aside).scaleInPlace(-0.85)).normalize().scaleInPlace(PALM);
    reach(arm, lips.subtract(neck.scale(size * (1 - HELD))).subtractInPlace(palm), aside.scale(side).addInPlaceFromFloats(0, -0.7, 0));
    if (share < 1) [...arm].forEach((bone, i) => Quaternion.SlerpToRef(base[i], bone.rotationQuaternion!, share, bone.rotationQuaternion!));
    for (const { node } of put) if (held(node)) node.scaling.scaleInPlace(Math.max(0.001, 1 - share));

    const shown = Math.max(0.001, Math.min(1, time / 0.1, (DRINK_LENGTH - time) / 0.15));
    flask.setEnabled(true);
    flask.scaling.setAll(size * shown);
    flask.rotationQuaternion = Quaternion.FromUnitVectorsToRef(UP, neck, flask.rotationQuaternion ?? new Quaternion());
    flask.position.copyFrom(at(arm[2])).subtractInPlace(neck.scale(size * shown * HELD)).addInPlace(palm.scale(shown));
  });
  return {
    stop: () => {
      if (time < DRINK_LENGTH) stop();
      time = DRINK_LENGTH;
    },
  };
}
