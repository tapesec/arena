// Applause of a spectator, built for its own body: the two arms are bent so that the hands meet in front of the
// chest, then part, in a loop. A clap borrowed from another body would leave the hands apart on most of our models
// (other arm length, other shoulder width), so each model gets its own, worked out once from its skeleton.
import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

// Bones of an arm moved by the applause; the rest of the body keeps the pose it has.
export const CLAP_BONES = /^(upperarm|lowerarm)_[lr]$/;

const FPS = 30;
// Frames of one clap: hands apart, together, held together, apart again.
const KEYS = [0, 4, 5, 9];
// Where the wrists are when the hands meet and how far they part, in shoulder widths: in front of the chest, just
// below the shoulders. The gaps are those of the wrists: the hands reach further in.
const FORWARD = 0.75;
const DOWN = 0.2;
const TOGETHER = 0.3;
const APART = 0.8;

function local(node: TransformNode): Quaternion {
  return node.rotationQuaternion ?? Quaternion.FromEulerVector(node.rotation);
}

// Place and rotation of a bone in the frame of an ancestor (the skeleton only: no mirrored model root in between).
function matrixIn(node: TransformNode, top: TransformNode): Matrix {
  let matrix = Matrix.Identity();
  for (let n: TransformNode | null = node; n && n !== top; n = n.parent as TransformNode | null) {
    matrix = matrix.multiply(Matrix.Compose(n.scaling, local(n), n.position));
  }
  return matrix;
}
function positionIn(node: TransformNode, top: TransformNode): Vector3 {
  return matrixIn(node, top).getTranslation();
}
function rotationIn(node: TransformNode | null, top: TransformNode): Quaternion {
  const chain: TransformNode[] = [];
  for (let n = node; n && n !== top; n = n.parent as TransformNode | null) chain.unshift(n);
  let rotation = Quaternion.Identity();
  for (const n of chain) rotation = rotation.multiply(local(n));
  return rotation;
}

// Turns a bone so that the direction from it to `from` becomes the direction to `to` (both in the frame of `top`).
function aim(node: TransformNode, from: Vector3, to: Vector3, top: TransformNode) {
  const origin = positionIn(node, top);
  const turn = Quaternion.FromUnitVectorsToRef(from.subtract(origin).normalize(), to.subtract(origin).normalize(), new Quaternion());
  const parent = rotationIn(node.parent as TransformNode | null, top);
  node.rotationQuaternion = Quaternion.Inverse(parent).multiply(turn.multiply(rotationIn(node, top))).normalize();
}

// Bends an arm (shoulder, elbow, wrist) so that the wrist reaches the target, the elbow kept towards `pole`.
function reach(upper: TransformNode, lower: TransformNode, hand: TransformNode, target: Vector3, pole: Vector3, top: TransformNode) {
  const shoulder = positionIn(upper, top);
  const a = Vector3.Distance(shoulder, positionIn(lower, top));
  const b = Vector3.Distance(positionIn(lower, top), positionIn(hand, top));
  const toTarget = target.subtract(shoulder);
  const d = Math.max(Math.abs(a - b) + 1e-3, Math.min(a + b - 1e-3, toTarget.length()));
  const dir = toTarget.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  const side = pole.subtract(dir.scale(Vector3.Dot(pole, dir))).normalize();
  const elbow = shoulder.add(dir.scale(along)).add(side.scale(Math.sqrt(Math.max(0, a * a - along * along))));
  aim(upper, positionIn(lower, top), elbow, top);
  aim(lower, positionIn(hand, top), shoulder.add(dir.scale(d)), top);
}

// The applause of a character whose bones are given by name, in its pose of the moment (call it at rest, before any
// animation plays). Null when a bone is missing.
export function clapAnimation(scene: Scene, bones: ReadonlyMap<string, TransformNode>): AnimationGroup | null {
  const get = (name: string) => bones.get(name);
  const pelvis = get("pelvis");
  const top = pelvis?.parent as TransformNode | null | undefined;
  const arms = (["l", "r"] as const).map((s) => ({ upper: get(`upperarm_${s}`), lower: get(`lowerarm_${s}`), hand: get(`hand_${s}`) }));
  const foot = get("foot_l");
  const toe = get("ball_l");
  if (!pelvis || !top || !foot || !toe || arms.some((arm) => !arm.upper || !arm.lower || !arm.hand)) return null;
  const [left, right] = arms as { upper: TransformNode; lower: TransformNode; hand: TransformNode }[];

  // Frame of the body, from its own shape: up along the trunk, right from one shoulder to the other, forward where the feet point.
  const shoulderL = positionIn(left.upper, top);
  const shoulderR = positionIn(right.upper, top);
  const middle = shoulderL.add(shoulderR).scale(0.5);
  const width = Vector3.Distance(shoulderL, shoulderR);
  const across = shoulderR.subtract(shoulderL).normalize();
  const up = middle.subtract(positionIn(pelvis, top));
  up.subtractInPlace(across.scale(Vector3.Dot(up, across))).normalize();
  const forward = Vector3.Cross(up, across).normalize();
  if (Vector3.Dot(forward, positionIn(toe, top).subtract(positionIn(foot, top))) < 0) forward.scaleInPlace(-1);
  const centre = middle.add(forward.scale(FORWARD * width)).subtract(up.scale(DOWN * width));

  const group = new AnimationGroup("Clap", scene);
  for (const [index, arm] of [left, right].entries()) {
    const outwards = across.scale(index === 0 ? -1 : 1);
    const rest = [local(arm.upper).clone(), local(arm.lower).clone()];
    const poses = [APART, TOGETHER].map((gap) => {
      arm.upper.rotationQuaternion = rest[0].clone();
      arm.lower.rotationQuaternion = rest[1].clone();
      // Elbows down, barely out: the forearms come up side by side and the hands meet flat, without crossing.
      reach(arm.upper, arm.lower, arm.hand, centre.add(outwards.scale((gap * width) / 2)), up.scale(-1).add(outwards.scale(0.25)), top);
      return [local(arm.upper).clone(), local(arm.lower).clone()];
    });
    arm.upper.rotationQuaternion = rest[0];
    arm.lower.rotationQuaternion = rest[1];
    for (const [bone, node] of [arm.upper, arm.lower].entries()) {
      const animation = new Animation(`clap:${node.name}`, "rotationQuaternion", FPS, Animation.ANIMATIONTYPE_QUATERNION, Animation.ANIMATIONLOOPMODE_CYCLE);
      animation.setKeys(KEYS.map((frame, key) => ({ frame, value: poses[key === 1 || key === 2 ? 1 : 0][bone] })));
      group.addTargetedAnimation(animation, node);
    }
  }
  return group;
}
