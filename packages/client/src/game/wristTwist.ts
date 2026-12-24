import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

// Turn of the wrists of a character (see Appearance.wristRight / wristLeft, decided on 2026-12-22 for the Dawn
// Guardian, whose sword and shield went into its tower): after the animation, each hand turns about the line of its
// forearm, taking what it holds with it. Always on (every animation), unlike the spread of the arms. The two turns
// mirror each other: the same angle turns both hands the same way relative to the body.
// Not yet combined with a caster's bolt gesture (shotGesture.ts), which would cover the left wrist's turn while it
// throws: to do before a caster gets a wristLeft.

interface Wrist {
  bone: TransformNode;
  angle: number;
  // Rotation of the animation, and whether the turn was added to it (it is then put back before the next animation).
  base: Quaternion;
  written: boolean;
}

// Returns what takes the turn away, or null without the bones of the hands or any turn.
export function twistWrists(scene: Scene, bones: Map<string, TransformNode>, right: number, left: number): (() => void) | null {
  const wrists: Wrist[] = [];
  for (const [name, degrees] of [
    ["hand_r", right],
    ["hand_l", -left],
  ] as const) {
    const bone = bones.get(name);
    if (!bone || !degrees) continue;
    bone.rotationQuaternion ??= Quaternion.FromEulerVector(bone.rotation);
    wrists.push({ bone, angle: (degrees * Math.PI) / 180, base: bone.rotationQuaternion.clone(), written: false });
  }
  if (!wrists.length) return null;

  // Reused from one frame to the next.
  const axis = new Vector3();
  const inverse = new Quaternion();
  const turn = new Quaternion();

  // Before the animations, the rotation without the turn is put back: a paused animation (or a bone without a track)
  // keeps it as it is, and a blend between two animations starts from it.
  const before = scene.onBeforeAnimationsObservable.add(() => {
    for (const w of wrists) {
      if (w.written) w.bone.rotationQuaternion!.copyFrom(w.base);
      w.written = false;
    }
  });
  const after = scene.onAfterAnimationsObservable.add(() => {
    for (const w of wrists) {
      const rotation = w.bone.rotationQuaternion!;
      w.base.copyFrom(rotation);
      // The forearm runs from the elbow to the wrist: the hand's offset in the forearm's frame, brought into the hand's
      // own frame (where the turn is applied, as TransformNode.rotate in local space).
      if (w.bone.position.lengthSquared() < 1e-10) continue;
      w.bone.position.normalizeToRef(axis);
      Quaternion.InverseToRef(rotation, inverse);
      axis.rotateByQuaternionToRef(inverse, axis);
      Quaternion.RotationAxisToRef(axis, w.angle, turn);
      rotation.multiplyInPlace(turn);
      w.written = true;
    }
  });
  return () => {
    before.remove();
    after.remove();
    for (const w of wrists) if (w.written) w.bone.rotationQuaternion!.copyFrom(w.base);
  };
}
