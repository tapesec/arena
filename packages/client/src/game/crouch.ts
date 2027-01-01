import type { Observer } from "@babylonjs/core/Misc/observable";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { turnInWorld } from "./slingThrow";

// Turns a bone about itself, by a turn of the world. (The root of a model may be mirrored.)
export function turnBone(bone: TransformNode, turn: Quaternion) {
  const axis = new Vector3(turn.x, turn.y, turn.z);
  const sine = axis.length();
  if (sine < 1e-6) return;
  const parent = refreshWorld(bone.parent as TransformNode);
  const own = turnInWorld(axis.scaleInPlace(1 / sine), 2 * Math.atan2(sine, turn.w), parent, Matrix.Invert(parent), new Quaternion());
  own.multiplyToRef(bone.rotationQuaternion!, bone.rotationQuaternion!);
}

// A foot moved from where the clip has it (world, m), and its heel raised (radians), its toes where they are.
export interface FootStep {
  move: Vector3;
  heel: number;
}

// The hips moved over whatever the clip does: the knees bend as they must, the feet stay where the clip has
// them, or step from there.
export function createCrouch(scene: Scene, bones: ReadonlyMap<string, TransformNode>) {
  const pelvis = bones.get("pelvis");
  const legs = ["l", "r"].map((side) => ["thigh", "calf", "foot"].map((name) => bones.get(`${name}_${side}`)));
  if (!pelvis || legs.flat().some((bone) => !bone)) return null;
  const balls = ["l", "r"].map((side) => bones.get(`ball_${side}`));
  const laid = [pelvis, ...(legs.flat() as TransformNode[])];
  const kept = laid.map(() => new Quaternion());
  const at = new Vector3();
  let written = false;
  let before: Observer<Scene> | null = null;
  const restore = () => {
    if (!written) return;
    laid.forEach((bone, i) => bone.rotationQuaternion!.copyFrom(kept[i]));
    pelvis.position.copyFrom(at);
    written = false;
  };
  const placed = (bone: TransformNode) => refreshWorld(bone).getTranslation();
  return {
    // Put back as the clip has it: before anything is read, each frame.
    begin: restore,
    // move: of the hips (world, m); ahead: where the knees go.
    // twist: of the hips (radians, to his right). feet: left, then right.
    lay(move: Vector3, ahead: Vector3, twist = 0, feet?: readonly [FootStep, FootStep]) {
      if (move.lengthSquared() < 1e-8 && Math.abs(twist) < 1e-4 && !feet) return;
      before ??= scene.onBeforeAnimationsObservable.add(restore, undefined, true);
      laid.forEach((bone, i) => kept[i].copyFrom((bone.rotationQuaternion ??= Quaternion.FromEulerVector(bone.rotation))));
      at.copyFrom(pelvis.position);
      written = true;
      // (Little by little, or the knees would jump as it begins.)
      const forwards = 0.25 * Math.min(1, move.length() / 0.05);
      const heels = legs.map((leg, i) => {
        const toes = balls[i];
        if (!feet?.[i].heel || !toes) return null;
        const ball = placed(toes);
        const along = ball.subtract(placed(leg[2]!));
        along.y = 0;
        return { ball, turn: Quaternion.RotationAxis(Vector3.Cross(Vector3.UpReadOnly, along).normalize(), feet[i].heel) };
      });
      const soles = legs.map((leg, i) => {
        const ankle = placed(leg[2]!);
        const heel = heels[i];
        if (heel) ankle.subtractInPlace(heel.ball).applyRotationQuaternionInPlace(heel.turn).addInPlace(heel.ball);
        return feet ? ankle.addInPlace(feet[i].move) : ankle;
      });
      // (How the clip lays them, the turn of the hips left out.)
      const unturned = Quaternion.RotationAxis(Vector3.UpReadOnly, -twist);
      pelvis.position.addInPlace(Vector3.TransformNormal(move, Matrix.Invert(refreshWorld(pelvis.parent as TransformNode))));
      turnBone(pelvis, Quaternion.RotationAxis(Vector3.UpReadOnly, twist));
      legs.forEach((leg, i) => {
        const [thigh, calf, foot] = leg as TransformNode[];
        const [hip, knee, ankle] = [thigh, calf, foot].map(placed);
        const [a, b] = [Vector3.Distance(hip, knee), Vector3.Distance(knee, ankle)];
        const way = soles[i].subtract(hip);
        const far = Math.max(Math.abs(a - b) + 1e-3, Math.min((a + b) * 0.998, way.length()));
        way.normalize();
        const bend = knee.subtract(hip).scaleInPlace(1 / a).addInPlace(ahead.scale(forwards));
        bend.subtractInPlace(way.scale(Vector3.Dot(bend, way)));
        if (bend.lengthSquared() < 1e-6) return;
        bend.normalize();
        const part = (a * a - b * b + far * far) / (2 * far);
        const joint = way.scale(part).addInPlace(bend.scale(Math.sqrt(Math.max(0, a * a - part * part))));
        const swing = (bone: TransformNode, from: Vector3, to: Vector3) => {
          const turn = Quaternion.FromUnitVectorsToRef(from.normalizeToNew(), to.normalizeToNew(), new Quaternion());
          turnBone(bone, turn);
          return turn;
        };
        const first = swing(thigh, knee.subtract(hip), joint);
        const bent = placed(calf);
        const second = swing(calf, placed(foot).subtract(bent), hip.add(way.scale(far)).subtract(bent));
        // The sole as the clip lays it.
        turnBone(foot, unturned.multiply(Quaternion.Inverse(second.multiply(first))));
        if (heels[i]) turnBone(foot, heels[i]!.turn);
      });
    },
    dispose() {
      before?.remove();
      restore();
    },
  };
}
