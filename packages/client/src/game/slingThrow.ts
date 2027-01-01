import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Matrix } from "@babylonjs/core/Maths/math.vector";
import { getAbility } from "@arena/shared";

// The throw of the Mirage's sling, posed phase by phase (2026-12-30) after a slow-motion film of a Balearic slinger (the
// designer's reference: https://www.youtube.com/watch?v=ZU7R_pw-4tY): the arm goes back at full length, chest turned away and the
// sling trailing behind; it passes over her head, elbow first, the sling still behind; it whips forward and is straight as
// the glass leaves; then it falls across her body, chest turned the other way. No clip of the library is as ample.

// To the side of the throwing hand, up, towards the target.
type Way = readonly [number, number, number];
export interface SweepKey {
  // Since the order (s): the glass leaves at AUTO_SHOT_RELEASE (0.3), at VOLLEY.release for a volley.
  at: number;
  upper: Way;
  fore: Way;
  sling: Way;
  // Of the chest (degrees): turned to the side of the throwing hand, leaning towards the target.
  turn: number;
  lean: number;
  // 1: told from where the body faces, whatever the target (a hand at its own hip); 0 when left out.
  home?: number;
}
export type Sweep = readonly SweepKey[];

export const SLING_THROW: Sweep = [
  { at: 0, upper: [0.5, -0.8, -0.35], fore: [0.3, -0.65, -0.7], sling: [0.15, -0.7, -0.7], turn: 14, lean: 0 },
  { at: 0.1, upper: [0.6, -0.05, -0.8], fore: [0.4, 0.05, -0.92], sling: [0.15, -0.2, -0.97], turn: 44, lean: -8 },
  { at: 0.18, upper: [0.62, 0.62, -0.48], fore: [0.2, 0.8, -0.56], sling: [0, 0.15, -1], turn: 36, lean: -9 },
  { at: 0.24, upper: [0.5, 0.8, 0.32], fore: [0.12, 0.92, -0.3], sling: [0, 0.55, -0.83], turn: 8, lean: 3 },
  { at: 0.3, upper: [0.28, 0.42, 0.86], fore: [0.08, 0.34, 0.94], sling: [0, 0.8, 0.6], turn: -22, lean: 13 },
  { at: 0.37, upper: [-0.02, -0.08, 1], fore: [-0.14, -0.14, 0.98], sling: [-0.08, -0.05, 1], turn: -38, lean: 17 },
  { at: 0.48, upper: [-0.3, -0.55, 0.78], fore: [-0.62, -0.56, 0.55], sling: [-0.36, -0.56, 0.75], turn: -42, lean: 14 },
  { at: 0.64, upper: [0, -0.85, 0.5], fore: [-0.4, -0.55, 0.73], sling: [0.12, -0.74, 0.66], turn: -20, lean: 5 },
];

// The volley of the Glass Bead: when its first bead leaves, then one at each turn of the sling (s); how big their shock is, and
// how far apart they hit (m: aside, up).
const { release, volley } = getAbility("glassBead")!.bolt!;
export const VOLLEY = { release, ...volley!, scale: 0.6, aside: [[0, 0], [0.22, 0.18], [-0.2, -0.16]] } as const;
// When its last bead leaves (s since the order).
export const VOLLEY_ENDS = VOLLEY.release + (VOLLEY.count - 1) * VOLLEY.every;
const TURN_KEYS = 8;
// Her arm is up (s since the order).
export const RAISED = 0.1;
// Where the sling points at this moment of the volley.
export function whirlWay(time: number, out: Vector3): Vector3 {
  const turn = ((time - VOLLEY.release) / VOLLEY.every) * Math.PI * 2;
  return out.set(Math.sin(turn), 0.14, Math.cos(turn)).normalize();
}
// Her arm up, the sling flat above her head, this far round (radians, from the target).
function overHead(at: number, turn: number): SweepKey {
  // Her hand draws a small circle, a quarter turn ahead of the sling.
  const [x, z] = [Math.cos(turn) * 0.24, -Math.sin(turn) * 0.24];
  return { at, upper: [0.52, 0.74, 0.12], fore: [-0.1 + x, 0.95, 0.1 + z], sling: [Math.sin(turn), 0.14, Math.cos(turn)], turn: 12 + 5 * Math.cos(turn), lean: -2 };
}
// While she casts (the designer, 2027-01-01): it turns slowly above her, a turn in `every` seconds, for as long as it takes (at
// most `lasts`). Behind her at each whole turn: she throws from there (slingSnap).
export const SLOW_WHIRL = { every: 0.75, raised: 0.25, lasts: 6 };
export function slowWhirl({ every, raised, lasts } = SLOW_WHIRL): Sweep {
  const keys: SweepKey[] = [SLING_THROW[0]];
  const step = every / TURN_KEYS;
  for (let i = Math.ceil(raised / step); i * step <= lasts; i++) keys.push(overHead(i * step, (i / TURN_KEYS) * Math.PI * 2 + Math.PI));
  return keys;
}
// The bead she prepares meanwhile (the designer, 2027-01-01): small and dull at first, it grows and lights up; the ribbon behind
// it nearly closes its circle. It flashes `tell` seconds before it leaves, early enough to be seen and answered, and stays hot.
export const CHARGE = { tell: 0.6, size: [0.6, 1.9], turn: [0.25, 0.92] } as const;
// age: how far the cast is, duration: its whole length (s). size: of the bead; ribbon: what it shows of its way (s); since: the
// flash (s, below 0 before it).
export function chargeAt(age: number, duration: number): { share: number; size: number; ribbon: number; since: number } {
  const share = Math.max(0, Math.min(1, age / Math.max(0.1, duration)));
  const mix = ([from, to]: readonly [number, number]) => from + (to - from) * share;
  return { share, size: mix(CHARGE.size), ribbon: mix(CHARGE.turn) * SLOW_WHIRL.every, since: age - (duration - CHARGE.tell) };
}
// Its gesture (the designer, 2026-12-30): her arm goes up and her wrist whirls the sling flat above her head, very fast; a bead
// leaves at each turn, as the sling points at the target.
export function slingWhirl(): Sweep {
  const { release: after, every } = VOLLEY;
  const keys: SweepKey[] = [SLING_THROW[0]];
  const last = VOLLEY_ENDS;
  const step = every / TURN_KEYS;
  for (let i = -Math.floor((after - RAISED) / step + 1e-6); after + i * step <= last + 1e-6; i++) {
    keys.push(overHead(after + i * step, (i / TURN_KEYS) * Math.PI * 2));
  }
  return [
    ...keys,
    { at: last + 0.08, upper: [0.12, 0.2, 0.97], fore: [0, 0.12, 0.99], sling: [0, 0.15, 0.99], turn: -24, lean: 11 },
    { at: last + 0.2, upper: [-0.22, -0.45, 0.86], fore: [-0.5, -0.5, 0.7], sling: [-0.3, -0.5, 0.8], turn: -34, lean: 10 },
    { at: last + 0.36, upper: [0, -0.85, 0.5], fore: [-0.4, -0.55, 0.73], sling: [0.12, -0.74, 0.66], turn: -16, lean: 4 },
  ];
}

// The pistol crossbow of the Nightrunner, drawn from his belt, shot at arm's length and hung back (2026-12-30). after: when
// the bolt leaves (s since the order). Its "sling" is the way the crossbow points.
export const quickDraw = (after: number): Sweep => [
  { at: 0, upper: [0.42, -0.82, -0.3], fore: [-0.1, -0.95, 0.2], sling: [0.2, -0.9, -0.35], turn: 0, lean: 0, home: 1 },
  { at: after * 0.33, upper: [0.56, -0.68, -0.48], fore: [-0.25, -0.9, 0.3], sling: [0.2, -0.9, -0.35], turn: 6, lean: 0, home: 1 },
  { at: after * 0.7, upper: [0.32, -0.3, 0.8], fore: [0.02, 0.3, 0.95], sling: [0, 0.1, 1], turn: -14, lean: 2, home: 0 },
  { at: after, upper: [0.08, -0.06, 1], fore: [0, 0.02, 1], sling: [0, 0.02, 1], turn: -24, lean: 2, home: 0 },
  // The kick.
  { at: after + 0.05, upper: [0.12, 0.02, 1], fore: [0.02, 0.36, 0.93], sling: [0, 0.42, 0.9], turn: -18, lean: -5, home: 0 },
  { at: after + 0.15, upper: [0.12, -0.12, 1], fore: [0, 0.04, 1], sling: [0, 0.04, 1], turn: -20, lean: 0, home: 0 },
  { at: after + 0.32, upper: [0.56, -0.7, -0.44], fore: [-0.22, -0.9, 0.3], sling: [0.2, -0.9, -0.35], turn: 4, lean: 0, home: 1 },
  { at: after + 0.42, upper: [0.42, -0.82, -0.3], fore: [-0.1, -0.95, 0.2], sling: [0.2, -0.9, -0.35], turn: 0, lean: 0, home: 1 },
];
// Tolla's wand, thrown forward from above her shoulder like a whip (2026-12-30). Its "sling" is the way it points.
export const wandFlick = (after: number): Sweep => [
  { at: 0, upper: [0.55, -0.72, 0.2], fore: [0.2, 0.1, 0.95], sling: [0.25, 0.5, 0.83], turn: 0, lean: 0 },
  { at: after * 0.55, upper: [0.85, 0.02, -0.05], fore: [0.35, 0.9, -0.2], sling: [0.2, 0.75, -0.6], turn: 20, lean: -5 },
  { at: after, upper: [0.4, 0, 0.92], fore: [0.02, 0.1, 1], sling: [0, 0.06, 1], turn: -18, lean: 6 },
  { at: after + 0.1, upper: [0.32, -0.2, 0.92], fore: [-0.12, -0.15, 0.98], sling: [-0.1, -0.25, 0.96], turn: -22, lean: 7 },
  { at: after + 0.32, upper: [0.55, -0.72, 0.2], fore: [0.2, 0, 0.98], sling: [0.25, 0.4, 0.88], turn: -4, lean: 1 },
];
// When it leaves the belt, and when it is back there.
export const drawnFrom = (after: number): readonly [number, number] => [after * 0.33, after + 0.32];

// The blunderbuss of the Nightrunner, in both hands (the designer, 2026-12-30): braced at his hip, elbow back, the other
// shoulder ahead for the hand that holds the barrel; the kick throws it up and back. It must be up at once: the shot
// leaves this long after the order (after, s). Its "sling" is the way it points.
export const braced = (after: number): Sweep => [
  { at: 0, upper: [0.68, -0.68, -0.28], fore: [-0.16, -0.06, 0.98], sling: [-0.03, 0.03, 1], turn: 30, lean: 4 },
  { at: after, upper: [0.68, -0.68, -0.28], fore: [-0.16, -0.04, 0.98], sling: [-0.03, 0.03, 1], turn: 30, lean: 5 },
  { at: after + 0.05, upper: [0.72, -0.58, -0.42], fore: [-0.12, 0.12, 0.98], sling: [-0.02, 0.24, 0.97], turn: 37, lean: -5 },
  { at: after + 0.2, upper: [0.68, -0.67, -0.32], fore: [-0.16, -0.02, 0.98], sling: [-0.03, 0.06, 1], turn: 31, lean: 1 },
  { at: after + 0.5, upper: [0.68, -0.7, -0.26], fore: [-0.16, -0.08, 0.98], sling: [-0.03, 0, 1], turn: 28, lean: 1 },
];

// Held at gunpoint: the blunderbuss comes up and stays on its prey, a moment longer than a shot.
export const heldUp = (after: number): Sweep => [
  { at: 0, upper: [0.68, -0.68, -0.28], fore: [-0.16, -0.06, 0.98], sling: [-0.03, -0.1, 1], turn: 26, lean: 2 },
  { at: after, upper: [0.72, -0.4, 0.1], fore: [-0.2, 0.14, 0.97], sling: [-0.03, 0.04, 1], turn: 34, lean: 7 },
  { at: after + 1.5, upper: [0.72, -0.42, 0.08], fore: [-0.2, 0.13, 0.97], sling: [-0.03, 0.03, 1], turn: 34, lean: 6 },
  { at: after + 1.9, upper: [0.68, -0.7, -0.26], fore: [-0.16, -0.08, 0.98], sling: [-0.03, 0, 1], turn: 28, lean: 1 },
];
// The stock of the blunderbuss, swung up from his hip: the barrel goes back over his shoulder, the brass goes first.
export const buttBlow = (after: number): Sweep => [
  { at: 0, upper: [0.6, -0.7, -0.4], fore: [0, 0.1, 0.99], sling: [0, 0.5, 0.86], turn: 40, lean: -4 },
  { at: after, upper: [0.25, -0.15, 0.95], fore: [-0.25, 0.35, 0.9], sling: [0.2, 0.9, -0.38], turn: -18, lean: 15 },
  { at: after + 0.08, upper: [0.15, -0.05, 0.98], fore: [-0.35, 0.3, 0.88], sling: [0.35, 0.8, -0.48], turn: -28, lean: 18 },
  { at: after + 0.28, upper: [0.5, -0.55, 0.4], fore: [-0.2, 0.1, 0.97], sling: [0.05, 0.4, 0.9], turn: 8, lean: 6 },
  { at: after + 0.5, upper: [0.68, -0.7, -0.26], fore: [-0.16, -0.08, 0.98], sling: [-0.03, 0, 1], turn: 28, lean: 1 },
];
// Her sling has turned all through the cast: one last snap, and the bead is gone.
export const slingSnap = (after: number): Sweep => [
  { at: 0, upper: [0.55, 0.6, -0.5], fore: [0.1, 0.8, -0.6], sling: [0.1, 0.5, -0.86], turn: 26, lean: -6 },
  { at: after, upper: [0.3, 0.3, 0.9], fore: [0, 0.35, 0.94], sling: [0, 0.3, 0.95], turn: -10, lean: 8 },
  { at: after + 0.12, upper: [-0.1, -0.3, 0.95], fore: [-0.45, -0.4, 0.8], sling: [-0.3, -0.45, 0.84], turn: -34, lean: 12 },
  { at: after + 0.34, upper: [0, -0.85, 0.5], fore: [-0.4, -0.55, 0.73], sling: [0.12, -0.74, 0.66], turn: -16, lean: 4 },
];

const PARTS = ["upper", "fore", "sling"] as const;
export interface SweepPose {
  upper: Vector3;
  fore: Vector3;
  sling: Vector3;
  turn: number;
  lean: number;
  home: number;
}
export const sweepPose = (): SweepPose => ({ upper: new Vector3(), fore: new Vector3(), sling: new Vector3(), turn: 0, lean: 0, home: 0 });

// A smooth way through the keys, never stopping at one.
function through(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

// The pose at this moment, in the frame of the throw: x to the throwing hand's side, y up, z towards the target.
export function readSweep(keys: Sweep, time: number, out: SweepPose): SweepPose {
  let i = 0;
  while (i < keys.length - 2 && time >= keys[i + 1].at) i++;
  const [a, b, c, d] = [keys[Math.max(0, i - 1)], keys[i], keys[i + 1], keys[Math.min(keys.length - 1, i + 2)]];
  const t = Math.max(0, Math.min(1, (time - b.at) / (c.at - b.at)));
  for (const part of PARTS) out[part].set(through(a[part][0], b[part][0], c[part][0], d[part][0], t), through(a[part][1], b[part][1], c[part][1], d[part][1], t), through(a[part][2], b[part][2], c[part][2], d[part][2], t)).normalize();
  out.turn = (through(a.turn, b.turn, c.turn, d.turn, t) * Math.PI) / 180;
  out.lean = (through(a.lean, b.lean, c.lean, d.lean, t) * Math.PI) / 180;
  out.home = (b.home ?? 0) + ((c.home ?? 0) - (b.home ?? 0)) * t;
  return out;
}

// From the frame of the throw to the world. bearing: of the target (radians); side: 1 for a right hand, -1 for a left one.
export function toWorld(way: Vector3, bearing: number, side: number): Vector3 {
  const [sin, cos, x] = [Math.sin(bearing), Math.cos(bearing), way.x * side];
  return way.set(x * cos + way.z * sin, way.y, -x * sin + way.z * cos);
}

// Turn of a bone (its local rotation) that is this turn of the world. parent: the world matrix of its parent, and its inverse. A
// mirrored frame turns the other way.
export function turnInWorld(axis: Vector3, angle: number, parent: Matrix, inverse: Matrix, out: Quaternion): Quaternion {
  const own = Vector3.TransformNormal(axis, inverse);
  if (own.lengthSquared() < 1e-12) return out.copyFromFloats(0, 0, 0, 1);
  return Quaternion.RotationAxisToRef(own.normalize(), parent.determinant() < 0 ? -angle : angle, out);
}
