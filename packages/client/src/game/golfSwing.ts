import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { pointBone } from "./staffCarry";

// The Guardian's Battering Ram (decided on 2026-12-30): a golf swing. The shield goes onto its back, the weapon grows
// as long as a club, both hands take it far back, and it sweeps low past the feet and up, throwing the target away.
// Laid over the animation after it is computed (like shotGesture.ts), the weapon and the shield included: whatever
// happens, all is put back before the next animation step.

// Seconds into the gesture when the blow lands: AbilityDef.release of the Battering Ram.
export const SWING_IMPACT = 0.4;
const LENGTH = 1.1;
const FADE_IN = 0.1;
const FADE_OUT = 0.25;

// Through the swing: the angle of the hands and that of the weapon around the chest (degrees: 0 down, 90 ahead, below 0
// behind), the turn of the hips and what the chest adds to it (to its right), and how much the weapon has grown.
interface Key {
  t: number;
  hands: number;
  weapon: number;
  hips: number;
  chest: number;
  grown: number;
}
const KEYS: Key[] = [
  { t: 0, hands: -25, weapon: -40, hips: 20, chest: 10, grown: 0 },
  { t: 0.2, hands: -105, weapon: -185, hips: 55, chest: 40, grown: 1 },
  { t: 0.27, hands: -110, weapon: -195, hips: 55, chest: 42, grown: 1 },
  { t: SWING_IMPACT, hands: 25, weapon: 55, hips: 35, chest: 0, grown: 1 },
  { t: 0.54, hands: 125, weapon: 205, hips: 5, chest: -40, grown: 1 },
  { t: 0.68, hands: 138, weapon: 225, hips: 0, chest: -45, grown: 1 },
  { t: 0.85, hands: 138, weapon: 225, hips: 0, chest: -45, grown: 1 },
  { t: LENGTH, hands: 100, weapon: 170, hips: 0, chest: -20, grown: 0 },
];
// The club falls on the target faster and faster.
const DOWNSWING = 3;

// Length of the grown weapon from the hands to its head (m), and how much of that growth its thickness takes.
const CLUB = 2;
const THICKER = 0.45;
// How far the swing leans out, from upright (degrees): the hands, then the weapon, laid flatter not to go into the ground.
const LEAN = { hands: 25, weapon: 52 };
// Room kept between the weapon's head and the ground (m).
const CLEARANCE = 0.22;
// In lengths of the arm: how far the hands go round the chest, how far in front of it, and how far below the shoulders.
const HANDS = { radius: 0.62, front: 0.3, below: 0.15 };
// The left hand holds it this much nearer the butt (m).
const GRIP_GAP = 0.13;
// The head keeps looking at the target: the share of the chest's turn it takes back.
const LOOK_BACK = 0.75;
// The shield on the back: seconds to go there, how far behind the chest and below the shoulders (m).
const SHIELD_TIME = 0.1;
const SHIELD = { back: 0.34, below: 0.12 };

const RAD = Math.PI / 180;
const UP = new Vector3(0, 1, 0);

export interface GolfSwing {
  play(): void;
  // Ends at once, the weapons as they were in the hands (about to be knocked out of them).
  stop(): void;
  // Another gesture begins: the end of this one gives way to it.
  finish(): void;
  // The blow lands: held there for a moment.
  hold(seconds: number): void;
  dispose(): void;
}

// The box of what a node carries, in the node's own frame.
function boxOf(node: TransformNode): { min: Vector3; max: Vector3 } | null {
  const toNode = refreshWorld(node).clone().invert();
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = min.negate();
  for (const mesh of node.getChildMeshes(false)) {
    if (!mesh.getTotalVertices()) continue;
    mesh.computeWorldMatrix(true);
    for (const corner of mesh.getBoundingInfo().boundingBox.vectorsWorld) {
      const at = Vector3.TransformCoordinates(corner, toNode);
      min.minimizeInPlace(at);
      max.maximizeInPlace(at);
    }
  }
  return min.x <= max.x ? { min, max } : null;
}

const UNITS = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
const byLength = (size: Vector3) => [0, 1, 2].sort((a, b) => size.asArray()[a] - size.asArray()[b]);

// root: the character's node (its rotation.y is its facing). weapons: what its hands hold (the club in the right one, the
// shield in the left one). Null without the bones or the weapon.
export function createGolfSwing(scene: Scene, root: TransformNode, bones: Map<string, TransformNode>, weapons: TransformNode[]): GolfSwing | null {
  const get = (name: string) => bones.get(name);
  const [pelvis, chest, neck] = [get("pelvis"), get("spine_03"), get("neck_01")];
  const spine = [get("spine_01"), get("spine_02"), chest];
  const arms = (["r", "l"] as const).map((side) => [get(`upperarm_${side}`), get(`lowerarm_${side}`), get(`hand_${side}`)]);
  if (!pelvis || !chest || !neck || spine.some((bone) => !bone) || arms.flat().some((bone) => !bone)) return null;
  const [right, left] = arms as TransformNode[][];
  const club = weapons.find((node) => node.parent === right[2]);
  const shield = weapons.find((node) => node.parent === left[2]);
  const clubBox = club && boxOf(club);
  if (!club || !clubBox) return null;

  // The weapon: its long axis, where the hand holds it on that axis, and its head (the end away from the hand).
  const handIn = (node: TransformNode, hand: TransformNode) => Vector3.TransformCoordinates(refreshWorld(hand).getTranslation(), refreshWorld(node).clone().invert());
  const axis = byLength(clubBox.max.subtract(clubBox.min))[2];
  const middle = clubBox.min.add(clubBox.max).scaleInPlace(0.5);
  const holding = handIn(club, right[2]).asArray();
  const [low, high] = [clubBox.min.asArray()[axis], clubBox.max.asArray()[axis]];
  const place = Math.min(high, Math.max(low, holding[axis]));
  const grip = middle.add(UNITS[axis].scale(place - middle.asArray()[axis]));
  const headward = high - place > place - low ? 1 : -1;
  const headLength = headward > 0 ? high - place : place - low;

  // The shield: its middle, the way its face looks (away from the arm) and its height, in its own frame.
  const shieldBox = shield && boxOf(shield);
  const face = (() => {
    if (!shield || !shieldBox) return null;
    const order = byLength(shieldBox.max.subtract(shieldBox.min));
    const center = shieldBox.min.add(shieldBox.max).scaleInPlace(0.5);
    const out = UNITS[order[0]].scale(Vector3.Dot(center.subtract(handIn(shield, left[2])), UNITS[order[0]]) < 0 ? -1 : 1);
    return { center, out, up: UNITS[order[2]] };
  })();

  const turned = [pelvis, ...(spine as TransformNode[]), neck, ...right, ...left];
  for (const bone of turned) bone.rotationQuaternion ??= Quaternion.FromEulerVector(bone.rotation);
  const base = new Map(turned.map((bone) => [bone, new Quaternion()]));
  const held = [club, ...(shield ? [shield] : [])].map((node) => ({ node, hand: node.parent, position: new Vector3(), rotation: new Vector3(), quaternion: null as Quaternion | null, scaling: new Vector3() }));

  let time = Infinity;
  let pause = 0;
  let written = false;
  const inverse = new Matrix();

  const restore = () => {
    if (!written) return;
    written = false;
    for (const [bone, rotation] of base) bone.rotationQuaternion!.copyFrom(rotation);
    for (const { node, hand, position, rotation, quaternion, scaling } of held) {
      if (node.isDisposed() || node.parent !== hand) continue;
      node.position.copyFrom(position);
      node.rotation.copyFrom(rotation);
      node.rotationQuaternion = quaternion;
      node.scaling.copyFrom(scaling);
    }
  };

  // Turns a bone about the world's vertical.
  const turn = (bone: TransformNode, angle: number) => {
    const world = refreshWorld(bone.parent as TransformNode);
    world.invertToRef(inverse);
    const about = Vector3.TransformNormal(UP, inverse).normalize();
    bone.rotationQuaternion = Quaternion.RotationAxis(about, (world.determinant() < 0 ? -1 : 1) * angle).multiply(bone.rotationQuaternion!);
  };

  // An arm to a point of the world, the elbow towards pole.
  const reach = ([upper, lower, hand]: TransformNode[], to: Vector3, pole: Vector3) => {
    const shoulder = refreshWorld(upper).getTranslation();
    const elbow = refreshWorld(lower).getTranslation();
    const [a, b] = [Vector3.Distance(shoulder, elbow), Vector3.Distance(elbow, refreshWorld(hand).getTranslation())];
    const way = to.subtract(shoulder);
    const length = Math.max(Math.abs(a - b) + 1e-3, Math.min(way.length(), (a + b) * 0.985));
    way.normalize();
    const along = (a * a - b * b + length * length) / (2 * length);
    const out = pole.subtract(way.scale(Vector3.Dot(pole, way))).normalize();
    const bend = shoulder.add(way.scale(along)).addInPlace(out.scaleInPlace(Math.sqrt(Math.max(0, a * a - along * along))));
    pointBone(upper, lower.position, bend.subtract(shoulder));
    pointBone(lower, hand.position, shoulder.add(way.scale(length)).subtractInPlace(refreshWorld(lower).getTranslation()));
  };

  const keyAt = (t: number): Key => {
    const next = Math.max(1, KEYS.findIndex((key) => key.t >= t));
    const [from, to] = [KEYS[next - 1], KEYS[next]];
    const share = Math.min(1, Math.max(0, (t - from.t) / (to.t - from.t)));
    // Eased, but for the blow: it comes down faster and faster, and slows down past the target.
    const k = to.t === SWING_IMPACT ? share ** DOWNSWING * 0.6 + share * 0.4 : from.t === SWING_IMPACT ? 1 - (1 - share) ** 2 : share * share * (3 - 2 * share);
    const mix = (name: keyof Key) => from[name] + (to[name] - from[name]) * k;
    return { t, hands: mix("hands"), weapon: mix("weapon"), hips: mix("hips"), chest: mix("chest"), grown: mix("grown") };
  };

  const before = scene.onBeforeAnimationsObservable.add(restore, undefined, true);
  const after = scene.onAfterAnimationsObservable.add(() => {
    if (time >= LENGTH) return;
    const dt = scene.getEngine().getDeltaTime() / 1000;
    if (pause > 0) pause -= dt;
    else time += dt;
    if (time >= LENGTH || held.some(({ node, hand }) => node.isDisposed() || node.parent !== hand)) {
      time = Infinity;
      return;
    }
    for (const [bone, rotation] of base) rotation.copyFrom(bone.rotationQuaternion!);
    for (const one of held) {
      one.position.copyFrom(one.node.position);
      one.rotation.copyFrom(one.node.rotation);
      one.quaternion = one.node.rotationQuaternion?.clone() ?? null;
      one.scaling.copyFrom(one.node.scaling);
    }
    written = true;

    const weight = Math.min(1, time / FADE_IN, (LENGTH - time) / FADE_OUT);
    const pose = keyAt(time);
    const facing = root.rotation.y;
    const ahead = new Vector3(Math.sin(facing), 0, Math.cos(facing));
    const aside = new Vector3(ahead.z, 0, -ahead.x);

    // The body turns side on, then through.
    turn(pelvis, pose.hips * RAD);
    for (const bone of spine as TransformNode[]) turn(bone, (pose.chest * RAD) / spine.length);
    turn(neck, -(pose.hips + pose.chest) * RAD * LOOK_BACK);

    // The hands and the weapon go round the chest, in a plane that leans out.
    const [rightShoulder, leftShoulder] = [refreshWorld(right[0]).getTranslation(), refreshWorld(left[0]).getTranslation()];
    const arm = Vector3.Distance(rightShoulder, refreshWorld(right[1]).getTranslation()) + Vector3.Distance(refreshWorld(right[1]).getTranslation(), refreshWorld(right[2]).getTranslation());
    const yaw = facing + (pose.hips + pose.chest) * RAD;
    const front = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const pivot = rightShoulder.add(leftShoulder).scaleInPlace(0.5).addInPlace(front.scale(HANDS.front * arm)).addInPlaceFromFloats(0, -HANDS.below * arm, 0);
    const round = (angle: number, lean: number) => {
      const out = aside.scale(Math.sin(lean * RAD)).addInPlaceFromFloats(0, -Math.cos(lean * RAD), 0);
      return out.scaleInPlace(Math.cos(angle * RAD)).addInPlace(ahead.scale(Math.sin(angle * RAD)));
    };
    const hands = pivot.add(round(pose.hands, LEAN.hands).scaleInPlace(HANDS.radius * arm));
    const towards = round(pose.weapon, LEAN.weapon);

    const pole = front.scale(-0.4).addInPlaceFromFloats(0, -1, 0);
    reach(right, hands, pole.add(aside.scale(0.6)));
    // Its size now, and the ground: the head stays above it.
    const size = Vector3.TransformNormal(UNITS[axis], refreshWorld(club)).length();
    const natural = headLength * size;
    const stretch = 1 + (Math.max(1, CLUB / natural) - 1) * pose.grown * weight;
    const at = refreshWorld(right[2]).getTranslation();
    const lowest = (root.getAbsolutePosition().y + CLEARANCE - at.y) / (natural * stretch);
    if (towards.y < lowest) {
      const flat = Math.hypot(towards.x, towards.z) || 1;
      const y = Math.min(0.95, lowest);
      const wide = Math.sqrt(1 - y * y) / flat;
      towards.set(towards.x * wide, y, towards.z * wide);
    }
    const own = Vector3.TransformNormal(UNITS[axis].scale(headward), refreshWorld(club).multiply(refreshWorld(right[2]).clone().invert()));
    pointBone(right[2], own, towards);
    // (The left hand on the handle, next to the other.)
    const handle = Vector3.TransformCoordinates(grip, refreshWorld(club));
    const palm = handle.subtract(refreshWorld(right[2]).getTranslation());
    reach(left, handle.subtract(towards.scale(GRIP_GAP)).subtractInPlace(palm), pole.subtract(aside.scale(0.6)));

    // In and out of the swing.
    if (weight < 1) for (const [bone, rotation] of base) Quaternion.SlerpToRef(rotation, bone.rotationQuaternion!, weight, bone.rotationQuaternion!);

    // The weapon grows from where the hand holds it.
    const thick = 1 + (stretch - 1) * THICKER;
    const gripInHand = Vector3.TransformCoordinates(grip, local(club));
    club.scaling.multiplyInPlace(new Vector3(axis === 0 ? stretch : thick, axis === 1 ? stretch : thick, axis === 2 ? stretch : thick));
    club.position.addInPlace(gripInHand.subtract(Vector3.TransformCoordinates(grip, local(club))));

    // The shield, onto the back.
    if (shield && face) {
      const onBack = Math.min(1, time / SHIELD_TIME, (LENGTH - time) / FADE_OUT);
      const world = refreshWorld(shield).clone();
      // Turned so that its face looks behind and its height stands up.
      const back = front.scale(-1);
      const outNow = Vector3.TransformNormal(face.out, world).normalize();
      const first = Quaternion.FromUnitVectorsToRef(outNow, back, new Quaternion());
      const upNow = Vector3.TransformNormal(face.up, world).normalize().applyRotationQuaternion(first);
      upNow.subtractInPlace(back.scale(Vector3.Dot(upNow, back))).normalize();
      // (Upside down is as good: the nearer way.)
      const wantedUp = upNow.y < 0 ? UP.scale(-1) : UP;
      const roll = Math.atan2(Vector3.Dot(Vector3.Cross(upNow, wantedUp), back), Vector3.Dot(upNow, wantedUp));
      const rotate = Quaternion.RotationAxis(back, roll).multiply(first);
      const centerNow = Vector3.TransformCoordinates(face.center, world);
      const shoulders = refreshWorld(right[0]).getTranslation().add(refreshWorld(left[0]).getTranslation()).scaleInPlace(0.5);
      const wanted = shoulders.addInPlace(back.scale(SHIELD.back)).addInPlaceFromFloats(0, -SHIELD.below, 0);
      const moved = world
        .multiply(Matrix.Translation(-centerNow.x, -centerNow.y, -centerNow.z))
        .multiply(Matrix.FromQuaternionToRef(rotate, new Matrix()))
        .multiply(Matrix.Translation(wanted.x, wanted.y, wanted.z));
      const inHand = moved.multiply(refreshWorld(left[2]).clone().invert());
      const [scaling, rotation, position] = [new Vector3(), new Quaternion(), new Vector3()];
      inHand.decompose(scaling, rotation, position);
      const from = shield.rotationQuaternion ?? Quaternion.FromEulerVector(shield.rotation);
      shield.rotationQuaternion = Quaternion.Slerp(from, rotation, onBack);
      Vector3.LerpToRef(shield.position, position, onBack, shield.position);
    }
  });

  // A node's place in its parent, from its own values.
  function local(node: TransformNode): Matrix {
    return Matrix.Compose(node.scaling, node.rotationQuaternion ?? Quaternion.FromEulerVector(node.rotation), node.position);
  }

  return {
    play() {
      time = 0;
      pause = 0;
    },
    stop() {
      time = Infinity;
      restore();
    },
    finish() {
      if (time < LENGTH) time = Math.max(time, LENGTH - FADE_OUT);
    },
    hold(seconds) {
      if (time < LENGTH) pause = Math.max(pause, seconds);
    },
    dispose() {
      scene.onBeforeAnimationsObservable.remove(before);
      scene.onAfterAnimationsObservable.remove(after);
      restore();
    },
  };
}
