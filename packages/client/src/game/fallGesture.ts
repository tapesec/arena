import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";

// Someone thrown into the air (Battering Ram, Holy Shockwave, Pillar of Light): its arms beat the air as in a fall, over
// whatever the body plays. Each arm is held out to its side and goes round, one half a turn after the other, the forearm
// trailing behind. Laid over the animation after it is computed, like armSpread.ts and shotGesture.ts.

// Turns a second, how far the arm reaches out, and how wide the circle of the hand is (shares of the arm's length).
const TURNS = 2.1;
const OUT = 0.75;
const CIRCLE = { up: 0.75, ahead: 0.6 };
// The arms are held up a little, as in a fall.
const RAISED = 0.3;
// The forearm follows the arm this much later (share of a turn).
const TRAIL = 0.14;
// Seconds to throw the arms out, and to come back to the animation once landed.
const FADE_IN = 0.1;
const FADE_OUT = 0.22;

interface Arm {
  // The upper arm then the forearm, each with the bone that gives its direction.
  parts: { bone: TransformNode; next: TransformNode; base: Quaternion; late: number }[];
  // 1 right, -1 left.
  side: number;
}

export interface FallGesture {
  // In the air: the arms go on beating until it is false.
  falling: boolean;
  dispose(): void;
}

// Null without the bones of both arms.
export function createFallGesture(scene: Scene, bones: Map<string, TransformNode>): FallGesture | null {
  const arm = (letter: "l" | "r", side: number): Arm | null => {
    const upper = bones.get(`upperarm_${letter}`), fore = bones.get(`lowerarm_${letter}`), hand = bones.get(`hand_${letter}`);
    if (!upper || !fore || !hand) return null;
    for (const bone of [upper, fore]) bone.rotationQuaternion ??= Quaternion.FromEulerVector(bone.rotation);
    return {
      side,
      parts: [
        { bone: upper, next: fore, base: new Quaternion(), late: 0 },
        { bone: fore, next: hand, base: new Quaternion(), late: TRAIL },
      ],
    };
  };
  const right = arm("r", 1), left = arm("l", -1);
  if (!right || !left) return null;
  const arms = [right, left];
  const parts = arms.flatMap((a) => a.parts);

  let weight = 0;
  let time = 0;
  let written = false;
  const lateral = new Vector3();
  const ahead = new Vector3();
  const wanted = new Vector3();
  const current = new Vector3();
  const axis = new Vector3();
  const local = new Vector3();
  const inverse = new Matrix();
  const delta = new Quaternion();

  const gesture: FallGesture = {
    falling: false,
    dispose() {
      scene.onBeforeAnimationsObservable.remove(before);
      scene.onAfterAnimationsObservable.remove(after);
      restore();
    },
  };

  const restore = () => {
    if (!written) return;
    for (const { bone, base } of parts) bone.rotationQuaternion!.copyFrom(base);
    written = false;
  };
  // Put back before the next animation step, before the gestures laid under this one put theirs back.
  const before = scene.onBeforeAnimationsObservable.add(restore, undefined, true);
  const after = scene.onAfterAnimationsObservable.add(() => {
    const dt = scene.getEngine().getDeltaTime() / 1000;
    weight = gesture.falling ? Math.min(1, weight + dt / FADE_IN) : Math.max(0, weight - dt / FADE_OUT);
    if (weight <= 0) {
      time = 0;
      return;
    }
    time += dt;
    for (const { bone, base } of parts) base.copyFrom(bone.rotationQuaternion!);
    written = true;

    // Its sides as the shoulders stand now, and the way it looks.
    refreshWorld(right.parts[0].bone);
    refreshWorld(left.parts[0].bone);
    right.parts[0].bone.getAbsolutePosition().subtractToRef(left.parts[0].bone.getAbsolutePosition(), lateral);
    if (lateral.lengthSquared() < 1e-8) return;
    lateral.normalize();
    Vector3.CrossToRef(lateral, Vector3.UpReadOnly, ahead);
    if (ahead.lengthSquared() < 1e-6) return;
    ahead.normalize();

    for (const { parts: bonesOfArm, side } of arms) {
      for (const { bone, next, late } of bonesOfArm) {
        const turn = (time * TURNS - late + (side > 0 ? 0 : 0.5)) * Math.PI * 2;
        wanted.set(0, RAISED + CIRCLE.up * Math.sin(turn), 0);
        lateral.scaleAndAddToRef(side * OUT, wanted);
        ahead.scaleAndAddToRef(CIRCLE.ahead * Math.cos(turn), wanted);
        wanted.normalize();
        // From where the bone points to there, by the shortest way, in its parent's frame (a mirrored one turns the other
        // way).
        refreshWorld(next);
        next.getAbsolutePosition().subtractToRef(bone.getAbsolutePosition(), current);
        if (current.lengthSquared() < 1e-10) continue;
        current.normalize();
        Vector3.CrossToRef(current, wanted, axis);
        const sine = axis.length();
        if (sine < 1e-4) continue;
        const angle = Math.atan2(sine, Vector3.Dot(current, wanted)) * weight;
        let sign = 1;
        const parent = bone.parent as TransformNode | null;
        if (parent) {
          const world = parent.getWorldMatrix();
          if (world.determinant() < 0) sign = -1;
          world.invertToRef(inverse);
          Vector3.TransformNormalToRef(axis, inverse, local);
        } else local.copyFrom(axis);
        Quaternion.RotationAxisToRef(local.normalize(), sign * angle, delta);
        delta.multiplyToRef(bone.rotationQuaternion!, bone.rotationQuaternion!);
      }
    }
  });
  return gesture;
}
