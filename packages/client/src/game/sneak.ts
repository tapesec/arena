import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { createCrouch, turnBone } from "./crouch";

// Stealth (the designer, 2027-01-01, for the Mirage): she keeps her run, but low, knees bent and back rounded, her eyes up.
// Laid over whatever her legs do.

// How low her hips go and how far back (m), how far her back leans (degrees), how long she takes to get there (s), the share of
// the bounce of her stride she keeps.
const SNEAK = { drop: 0.26, back: 0.08, lean: 36, takes: 0.22, bounce: 0.4 };
// How fast the mean height of her hips is known (a second).
const SETTLES = 3;
const BACK_BONES = [["spine_01", 0.3], ["spine_02", 0.35], ["spine_03", 0.35]] as const;
// The share of it her neck undoes: she looks where she goes.
const LOOKS = 0.75;

export interface Sneak {
  on: boolean;
  dispose(): void;
}

// root: the character's node (its rotation.y is its facing).
export function createSneak(scene: Scene, root: TransformNode, bones: ReadonlyMap<string, TransformNode>): Sneak | null {
  const crouch = createCrouch(scene, bones);
  if (!crouch) return null;
  const leaning = [...BACK_BONES, ["neck_01", -LOOKS] as const].flatMap(([name, share]) => (bones.has(name) ? [{ bone: bones.get(name)!, share, kept: new Quaternion() }] : []));
  const pelvis = bones.get("pelvis")!;
  let weight = 0;
  let height = 0;
  let written = false;
  const restore = () => {
    if (!written) return;
    written = false;
    for (const { bone, kept } of leaning) bone.rotationQuaternion!.copyFrom(kept);
  };
  // (Put back first, laid last: the gestures of her arms are under it.)
  const before = scene.onBeforeAnimationsObservable.add(restore, undefined, true);
  const after = scene.onAfterAnimationsObservable.add(() => {
    if (root.isDisposed()) return;
    const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    weight = Math.max(0, Math.min(1, weight + (sneak.on ? dt : -dt) / SNEAK.takes));
    crouch.begin();
    restore();
    if (!(weight > 0)) {
      height = 0;
      return;
    }
    const hips = refreshWorld(pelvis).getTranslation().y - root.getAbsolutePosition().y;
    height = height ? height + (hips - height) * (1 - Math.exp(-SETTLES * dt)) : hips;
    const w = weight * weight * (3 - 2 * weight);
    const facing = root.rotation.y;
    const ahead = new Vector3(Math.sin(facing), 0, Math.cos(facing));
    const right = new Vector3(Math.cos(facing), 0, -Math.sin(facing));
    for (const { bone, kept } of leaning) kept.copyFrom((bone.rotationQuaternion ??= Quaternion.FromEulerVector(bone.rotation)));
    written = true;
    crouch.lay(ahead.scale(-SNEAK.back * w).addInPlaceFromFloats(0, ((height - hips) * (1 - SNEAK.bounce) - SNEAK.drop) * w, 0), ahead);
    const lean = (SNEAK.lean * Math.PI) / 180;
    for (const { bone, share } of leaning) turnBone(bone, Quaternion.RotationAxis(right, lean * share * w));
  });
  const sneak: Sneak = {
    on: false,
    dispose() {
      before.remove();
      after.remove();
      crouch.dispose();
      restore();
    },
  };
  return sneak;
}
