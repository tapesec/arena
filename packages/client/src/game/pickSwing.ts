// The blow of a pickaxe of the Builder (the designer, 2027-01-01, after https://www.youtube.com/watch?v=wMzuli7enQ0 from
// 2:25 to 2:27): one great circle at his side. Hands wide apart, he lets the head drop behind his hip, knees bent; it goes up
// behind him, his upper hand pushing it, until it stands over him at arm's length; then that hand slides down to the other
// as it comes over, and he folds in two over the blow. Laid over the run (see mountPickaxe): his legs never stop. His left
// hand is the one near the head: the circle is at his left.

// The blow lands (s): the damage is already told when it starts, no time to lose.
export const PICK_LANDS = 0.46;
export const PICK_SWING_LENGTH = 1.2;

// Each part of him has its own times, [s, value]; smooth from one to the next, without a stop on the way.
type Track = readonly (readonly [number, number])[];
const TRACKS = {
  // How much of the blow shows over the way he carries it.
  share: [[0, 0], [0.1, 1], [0.75, 1], [PICK_SWING_LENGTH, 0]],
  // The wrist of the hand near the butt, around the middle of his shoulders: its angle (degrees: 0 ahead, 90 up), how far
  // (m), and to his right (m). At his belt, then up before his face, then down with the blow.
  hands: [[0, -62], [0.14, -60], [0.24, -32], [0.33, 42], [0.37, 44], [PICK_LANDS, -28], [0.54, -52], [0.72, -50], [PICK_SWING_LENGTH, -45]],
  reach: [[0, 0.5], [0.14, 0.5], [0.24, 0.42], [0.34, 0.5], [PICK_LANDS, 0.64], [0.54, 0.62], [0.75, 0.58], [PICK_SWING_LENGTH, 0.55]],
  right: [[0, 0.2], [0.14, 0.06], [0.33, 0], [PICK_LANDS, 0], [0.75, 0.04], [PICK_SWING_LENGTH, 0.3]],
  // Where the haft points (degrees: 0 ahead, 90 up, 180 behind him, more: behind and down), and how far it hangs to his
  // right (below 0: to his left, clear of his hip and of his head).
  haft: [[0, 190], [0.13, 202], [0.2, 176], [0.27, 132], [0.34, 92], [0.39, 52], [PICK_LANDS, -32], [0.53, -58], [0.72, -52], [PICK_SWING_LENGTH, 10]],
  tilt: [[0, -1], [0.13, -0.75], [0.22, -0.6], [0.34, -0.12], [PICK_LANDS, 0], [0.75, 0], [PICK_SWING_LENGTH, -0.4]],
  // The other hand on the haft (m from the first): near the head, until it slides down to it.
  slide: [[0, 0.62], [0.27, 0.62], [0.34, 0.5], [PICK_LANDS, 0.2], [0.75, 0.22], [PICK_SWING_LENGTH, 0.6]],
  // His back (degrees, ahead), his shoulders (degrees, to his right: he turns to where the head is, then throws them into it).
  lean: [[0, 0], [0.13, 12], [0.24, 0], [0.34, -16], [PICK_LANDS, 46], [0.55, 68], [0.72, 62], [PICK_SWING_LENGTH, 0]],
  coil: [[0, 0], [0.14, -34], [0.24, -28], [0.35, -6], [PICK_LANDS, 12], [0.6, 10], [PICK_SWING_LENGTH, 0]],
  // His weight: how far his hips go down (m; up as he stretches), and ahead (m).
  drop: [[0, 0], [0.13, 0.15], [0.24, 0.07], [0.34, -0.02], [PICK_LANDS, 0.17], [0.55, 0.24], [0.74, 0.18], [PICK_SWING_LENGTH, 0]],
  shift: [[0, 0], [0.14, -0.14], [0.28, -0.07], [PICK_LANDS, 0.16], [0.6, 0.14], [PICK_SWING_LENGTH, 0]],
  // Standing, his legs work too: onto the back one, his right, as the pickaxe goes back, then onto the other. His hips:
  // to his right (m), and turned to his right (degrees).
  sway: [[0, 0], [0.14, 0.07], [0.26, 0.03], [PICK_LANDS, -0.06], [0.62, -0.05], [PICK_SWING_LENGTH, 0]],
  twist: [[0, 0], [0.14, -24], [0.26, -14], [PICK_LANDS, 16], [0.62, 13], [PICK_SWING_LENGTH, 0]],
  // His left foot, the one ahead as he stands, steps into the blow, down just before it lands, then comes back: how far ahead, how high (m). The heel of
  // the other comes up (degrees).
  step: [[0, 0], [0.18, 0], [0.42, 0.26], [0.8, 0.26], [1.1, 0], [PICK_SWING_LENGTH, 0]],
  lift: [[0, 0], [0.18, 0], [0.31, 0.15], [0.42, 0], [0.8, 0], [0.95, 0.07], [1.1, 0], [PICK_SWING_LENGTH, 0]],
  heel: [[0, 0], [0.28, 0], [PICK_LANDS, 26], [0.75, 24], [1, 0], [PICK_SWING_LENGTH, 0]],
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

// From one pose to another (k: 0 to 1), the haft the shorter way round, and the foot lifted to
// where it goes.
export function mixed(from: PickPose, to: PickPose, k: number): PickPose {
  const haft = from.haft + 360 * Math.round((to.haft - from.haft) / 360);
  const pose = Object.fromEntries(Object.entries({ ...from, haft }).map(([name, value]) => [name, value + (to[name as keyof PickPose] - value) * k])) as PickPose;
  pose.lift += 4 * k * (1 - k) * 0.3 * Math.abs(from.step - to.step);
  return pose;
}

// Null once it is over.
export function pickPose(time: number): PickPose | null {
  if (!(time >= 0) || time >= PICK_SWING_LENGTH) return null;
  return Object.fromEntries(Object.entries(TRACKS).map(([name, track]) => [name, along(track, time)])) as PickPose;
}
