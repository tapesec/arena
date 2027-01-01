import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { createCrouch, turnBone } from "./crouch";

// The Veil Leap (the designer, 2027-01-01: "fun and acrobatic"): a back somersault. Arms thrown up, she goes over backwards
// curled up, her knees in her hands, opens with her sails spread, and lands low, arms out. Posed over whatever the body
// plays, for as long as the leap the server gives.

// In her own frame, which turns with her: to the side of the limb, up, ahead.
type Way = readonly [number, number, number];
export interface FlipKey {
  // Share of the flight (above 1: landed).
  at: number;
  upper: Way;
  fore: Way;
  thigh: Way;
  calf: Way;
  // Of the back, forwards (degrees).
  curl: number;
}
export const FLIP: readonly FlipKey[] = [
  { at: 0, upper: [0.35, -0.6, 0.7], fore: [0.1, 0.2, 1], thigh: [0.08, -0.95, 0.3], calf: [0.05, -0.9, -0.45], curl: 10 },
  { at: 0.14, upper: [0.3, 0.95, 0.1], fore: [0.15, 1, -0.1], thigh: [0.08, -1, -0.05], calf: [0.05, -1, -0.1], curl: -18 },
  { at: 0.34, upper: [0.35, -0.45, 0.85], fore: [-0.1, -0.75, 0.65], thigh: [0.14, 0.35, 0.93], calf: [0.05, -0.85, -0.5], curl: 38 },
  { at: 0.66, upper: [0.35, -0.45, 0.85], fore: [-0.1, -0.75, 0.65], thigh: [0.14, 0.35, 0.93], calf: [0.05, -0.85, -0.5], curl: 38 },
  { at: 0.86, upper: [0.95, 0.25, 0.1], fore: [0.95, 0.35, 0.1], thigh: [0.12, -0.8, 0.6], calf: [0.08, -0.98, 0.15], curl: 8 },
  { at: 1, upper: [0.9, 0.1, -0.25], fore: [0.85, 0.3, 0.1], thigh: [0.16, -0.85, 0.5], calf: [0.1, -0.95, -0.25], curl: 14 },
  { at: 1.2, upper: [0.85, -0.2, -0.5], fore: [0.8, 0.1, -0.3], thigh: [0.16, -0.85, 0.5], calf: [0.1, -0.95, -0.25], curl: 34 },
];
// When she starts to go over and has gone round (shares of the flight).
const TURNS = { from: 0.06, to: 0.94 };
// How long she takes to come into it and to straighten up once landed (s), how low she lands (m).
const IN = 0.05;
const LANDS = { time: 0.42, drop: 0.42, back: 0.12 };
// Stopped on her way by a wall, she comes round this much faster; hardly gone over, she comes back instead. Given up (dead,
// thrown by someone), she is upright again in this long (s).
const HURRIES = 4;
const GIVES_UP = 0.12;
// Of her ankles once her feet are flat (share of the height of her hips).
const ANKLE = 0.175;

const smooth = (t: number) => t * t * (3 - 2 * t);
const share = (t: number, from: number, to: number) => Math.max(0, Math.min(1, (t - from) / (to - from)));

// How far over she is (radians, backwards) at this share of the flight.
export const flipTurn = (at: number) => 2 * Math.PI * smooth(share(at, TURNS.from, TURNS.to));

const mix = (a: Way, b: Way, t: number) => new Vector3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
export function flipPose(at: number) {
  const next = FLIP.findIndex((key) => key.at > at);
  const b = FLIP[next < 0 ? FLIP.length - 1 : next];
  const a = FLIP[next < 0 ? FLIP.length - 1 : Math.max(0, next - 1)];
  const t = a === b ? 0 : smooth(share(at, a.at, b.at));
  return { upper: mix(a.upper, b.upper, t), fore: mix(a.fore, b.fore, t), thigh: mix(a.thigh, b.thigh, t), calf: mix(a.calf, b.calf, t), curl: a.curl + (b.curl - a.curl) * t };
}

export interface Somersault {
  // She leaves the ground, for this long (s).
  play(seconds: number): void;
  // She is no longer carried.
  land(): void;
  // Something else has her: no more of it.
  stop(): void;
  // From the opening to the ground: her sails are spread.
  readonly open: boolean;
  dispose(): void;
}

const BACK = [["spine_01", 0.3], ["spine_02", 0.35], ["spine_03", 0.35]] as const;

// root: the character's node (its rotation.y is its facing). Null without the bones it needs.
export function createSomersault(scene: Scene, root: TransformNode, bones: ReadonlyMap<string, TransformNode>): Somersault | null {
  const crouch = createCrouch(scene, bones);
  const pelvis = bones.get("pelvis");
  const limbs = (["r", "l"] as const).map((letter) => ({ side: letter === "r" ? 1 : -1, bones: ["upperarm", "lowerarm", "hand", "thigh", "calf", "foot"].map((name) => bones.get(`${name}_${letter}`)) }));
  if (!crouch || !pelvis || limbs.some((limb) => limb.bones.some((bone) => !bone))) return null;
  const back = BACK.flatMap(([name, part]) => (bones.has(name) ? [{ bone: bones.get(name)!, part }] : []));
  const laid = [pelvis, ...back.map(({ bone }) => bone), ...limbs.flatMap((limb) => [0, 1, 3, 4].map((i) => limb.bones[i]!))];
  const kept = laid.map(() => new Quaternion());
  let written = false;
  let flight = 0;
  // Since she left the ground, then since she landed (s, below 0: not yet).
  let clock = -1;
  let landed = -1;
  let hurried = false;
  // Since it was given up (s, below 0: it was not).
  let stopped = -1;
  // Of her hips above her feet as she leaves (m).
  let stands = 0;

  const restore = () => {
    crouch.begin();
    if (!written) return;
    written = false;
    laid.forEach((bone, i) => bone.rotationQuaternion!.copyFrom(kept[i]));
  };
  const before = scene.onBeforeAnimationsObservable.add(restore, undefined, true);

  // Both feet on the ground, whatever the run still does with them.
  const planted = (letter: "l" | "r", low: number) => {
    const ankle = refreshWorld(bones.get(`foot_${letter}`)!).getTranslation().y - root.getAbsolutePosition().y;
    return { move: new Vector3(0, (stands * ANKLE - ankle) * low, 0), heel: 0 };
  };

  const turned = new Quaternion();
  const point = (bone: TransformNode, next: TransformNode, way: Vector3, axes: readonly Vector3[], side: number, weight: number) => {
    const from = refreshWorld(next).getTranslation().subtract(refreshWorld(bone).getTranslation()).normalize();
    const to = axes[0].scale(way.x * side).addInPlace(axes[1].scale(way.y)).addInPlace(axes[2].scale(way.z)).normalize();
    Quaternion.FromUnitVectorsToRef(from, to, turned);
    turnBone(bone, Quaternion.Slerp(Quaternion.Identity(), turned, weight));
  };

  const after = scene.onAfterAnimationsObservable.add(() => {
    if (clock < 0 || root.isDisposed()) return;
    restore();
    const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    // (Given up: she stays where she was in it, and only straightens up.)
    if (stopped >= 0) stopped += dt;
    else if (landed < 0) {
      clock += dt * (hurried ? HURRIES : 1);
      if (clock >= flight) landed = 0;
    } else landed += dt;
    if (landed >= LANDS.time || stopped >= GIVES_UP) {
      clock = -1;
      return;
    }
    const hips = refreshWorld(pelvis).getTranslation().y - root.getAbsolutePosition().y;
    if (!stands) stands = hips;
    const left = stopped < 0 ? 1 : 1 - stopped / GIVES_UP;
    const down = Math.max(0, landed) / LANDS.time;
    const at = landed < 0 ? clock / flight : 1 + landed / flight;
    const pose = flipPose(at);
    // (Her legs are the crouch's at once on the ground, her arms and back come back little by little.)
    const weight = Math.min(1, clock / IN) * (1 - smooth(share(down, 0.35, 1))) * left;
    laid.forEach((bone, i) => kept[i].copyFrom((bone.rotationQuaternion ??= Quaternion.FromEulerVector(bone.rotation))));
    written = true;

    const facing = root.rotation.y;
    const right = new Vector3(Math.cos(facing), 0, -Math.sin(facing));
    const ahead = new Vector3(Math.sin(facing), 0, Math.cos(facing));
    // (Given up, by the shortest way.)
    const turn = landed < 0 ? flipTurn(at) : 0;
    const over = Quaternion.RotationAxis(right, stopped < 0 ? -turn : -Math.atan2(Math.sin(turn), Math.cos(turn)) * left);
    const axes = [right, Vector3.Up().applyRotationQuaternionInPlace(over), ahead.applyRotationQuaternion(over)];
    if (landed < 0) turnBone(pelvis, over);
    for (const { bone, part } of back) turnBone(bone, Quaternion.RotationAxis(right, ((pose.curl * Math.PI) / 180) * part * weight));
    for (const { side, bones: limb } of limbs) {
      const [upper, fore, hand, thigh, calf, foot] = limb as TransformNode[];
      point(upper, fore, pose.upper, axes, side, weight);
      point(fore, hand, pose.fore, axes, side, weight);
      const legs = landed < 0 ? weight : Math.max(0, 1 - landed / 0.08) * left;
      if (legs <= 0) continue;
      point(thigh, calf, pose.thigh, axes, side, legs);
      point(calf, foot, pose.calf, axes, side, legs);
    }
    if (landed < 0) return;
    // Down at once, then up again. (To a height of its own: a clip that starts meanwhile blends from her hips as they are, low.)
    const low = Math.min(1, landed / 0.07) * (1 - smooth(share(down, 0.3, 1))) * left;
    crouch.lay(ahead.scale(-LANDS.back * low).addInPlaceFromFloats(0, Math.min(0, stands - LANDS.drop - hips) * low, 0), ahead, 0, [planted("l", low), planted("r", low)]);
  });

  return {
    play(seconds) {
      flight = Math.max(0.1, seconds);
      clock = 0;
      landed = -1;
      hurried = false;
      stopped = -1;
      stands = 0;
    },
    land() {
      if (clock >= 0 && landed < 0 && flipTurn(clock / flight) < (2 * Math.PI) / 3) this.stop();
      else hurried = true;
    },
    stop() {
      if (clock >= 0 && stopped < 0) stopped = 0;
    },
    get open() {
      return clock >= 0 && stopped < 0 && (landed < 0 ? clock / flight > 0.68 : landed < 0.25);
    },
    dispose() {
      before.remove();
      after.remove();
      restore();
      crouch.dispose();
    },
  };
}
