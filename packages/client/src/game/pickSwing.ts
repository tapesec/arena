// The basic attack of the Builder (the designer, 2026-12-31): a real blow of a pickaxe, both hands, from above his head
// down onto the target. Laid over the run (see mountPickaxe): his legs never stop. Drawn from the great overhead blow of
// our recorded clips (Sword_Heavy_D): he coils, his body goes first, his hands follow and the head of the pickaxe comes
// last, like a whip; his weight goes down with it.

// The blow lands (s): the damage is already told when it starts, no time to lose.
export const PICK_LANDS = 0.38;
export const PICK_SWING_LENGTH = 1.05;

// Each part of him has its own times, [s, value]; smooth from one to the next, without a stop on the way.
type Track = readonly (readonly [number, number])[];
const TRACKS = {
  // How much of the blow shows over the way he carries it.
  share: [[0, 0], [0.13, 1], [0.6, 1], [PICK_SWING_LENGTH, 0]],
  // The wrist of the hand near the butt, around the middle of his shoulders: its angle (degrees: 0 ahead, 90 up), how far
  // (m), and to his right (m: beside his helmet as he raises it).
  hands: [[0, -40], [0.2, 50], [0.26, 58], [0.31, 40], [PICK_LANDS, -22], [0.45, -47], [0.52, -40], [0.75, -30], [PICK_SWING_LENGTH, -40]],
  reach: [[0, 0.5], [0.2, 0.5], [0.28, 0.5], [PICK_LANDS, 0.62], [0.46, 0.56], [0.7, 0.52], [PICK_SWING_LENGTH, 0.55]],
  right: [[0, 0.3], [0.22, 0.15], [0.3, 0.12], [PICK_LANDS, 0.05], [0.7, 0.07], [PICK_SWING_LENGTH, 0.3]],
  // Where the haft points (degrees: 0 ahead, 90 up, more: behind him), and how far it hangs to his right (clear of his head).
  haft: [[0, 65], [0.18, 118], [0.28, 158], [0.32, 128], [PICK_LANDS, 6], [0.44, -28], [0.51, -14], [0.7, 8], [PICK_SWING_LENGTH, 35]],
  tilt: [[0, 0], [0.22, 0.36], [0.3, 0.3], [PICK_LANDS, 0], [PICK_SWING_LENGTH, 0]],
  // The other hand on the haft (m from the first): it slides down to it.
  slide: [[0, 0.6], [0.2, 0.42], [0.3, 0.28], [PICK_LANDS, 0.24], [0.7, 0.28], [PICK_SWING_LENGTH, 0.6]],
  // His back (degrees, ahead), his shoulders (degrees, to his right: he coils, then throws them into it).
  lean: [[0, 0], [0.17, -17], [0.23, -15], [0.33, 24], [0.44, 45], [0.54, 37], [0.75, 14], [PICK_SWING_LENGTH, 0]],
  coil: [[0, 0], [0.18, 24], [0.24, 22], [0.36, -12], [0.45, -17], [0.6, -10], [PICK_SWING_LENGTH, 0]],
  // His weight: how far his hips go down (m; a little up first), and ahead (m).
  drop: [[0, 0], [0.16, -0.015], [0.24, 0], [PICK_LANDS, 0.17], [0.46, 0.22], [0.56, 0.16], [0.75, 0.06], [PICK_SWING_LENGTH, 0]],
  shift: [[0, 0], [0.18, -0.07], [0.24, -0.05], [PICK_LANDS, 0.1], [0.5, 0.09], [PICK_SWING_LENGTH, 0]],
} satisfies Record<string, Track>;

export type PickPose = Record<keyof typeof TRACKS, number>;

// Through the points with no overshoot (Fritsch and Carlson): flat where it turns back, level at both ends.
export function along(track: Track, time: number): number {
  const next = track.findIndex(([t]) => t > time);
  if (next < 0) return track[track.length - 1][1];
  if (next === 0) return track[0][1];
  const slope = (i: number) => (track[i + 1][1] - track[i][1]) / (track[i + 1][0] - track[i][0]);
  const pace = (i: number) => {
    if (i === 0 || i === track.length - 1) return 0;
    const [before, after] = [slope(i - 1), slope(i)];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };
  const [[t0, v0], [t1, v1]] = [track[next - 1], track[next]];
  const span = t1 - t0;
  const k = (time - t0) / span;
  const [k2, k3] = [k * k, k * k * k];
  return v0 * (2 * k3 - 3 * k2 + 1) + pace(next - 1) * span * (k3 - 2 * k2 + k) + v1 * (3 * k2 - 2 * k3) + pace(next) * span * (k3 - k2);
}

// Null once it is over.
export function pickPose(time: number): PickPose | null {
  if (!(time >= 0) || time >= PICK_SWING_LENGTH) return null;
  return Object.fromEntries(Object.entries(TRACKS).map(([name, track]) => [name, along(track, time)])) as PickPose;
}
