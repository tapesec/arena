// The shape of the Dawn Blade's fighting umbrella (a youzhisan, the Chinese oil-paper umbrella), at any opening. Every
// rigid part keeps its size and its place on the part that carries it, whatever the opening: the blade at the end of the
// pole, and the tip at the end of each rib. Only the angle of the ribs changes; the paper folds between them, and the
// struts and their ring follow.
// The pole runs along +y: the hand holds it at the origin, the canopy is hinged near its far end and opens back towards
// the hand. Meters.

type Point = [number, number, number];
type Tone = [number, number, number];

export const UMBRELLA = {
  ribs: 16,
  // The grip goes from -grip to grip; the ribs hang from the hinge, their length without their tip.
  grip: 0.13,
  hinge: 0.8,
  rib: 0.52,
  tip: 0.085,
  blade: 0.24,
  // Angle of the ribs from the pole, closed and open (radians).
  closed: (5.5 * Math.PI) / 180,
  open: (76 * Math.PI) / 180,
  // Where the struts hold the ribs (share of the rib), and their length (share of the rib).
  strutAt: 0.46,
  strut: 0.475,
} as const;

// Rows of the paper along a rib.
const ROWS = 6;
// Deepest fold of the paper (share of the distance to the pole).
const SHOWN_FOLD = 0.12;

const BAMBOO: Tone = [0.8, 0.52, 0.22];
const DARK_BAMBOO: Tone = [0.55, 0.31, 0.13];
const GOLD: Tone = [1, 0.73, 0.27];
const PORCELAIN: Tone = [0.97, 0.95, 0.9];
const TEAL: Tone = [0.05, 0.31, 0.35];
const SAFFRON: Tone = [0.96, 0.66, 0.13];

export interface UmbrellaPart {
  positions: number[];
  indices: number[];
}

export interface UmbrellaShape {
  // Pole, grip, ring, struts, ribs, tips and blade: flat faces, with their light and shade painted on (see painted).
  frame: UmbrellaPart & { colors: number[] };
  // uvs: seen from the front, the middle of the picture on the hinge. colors: the shade in its folds, deeper when closed.
  paper: UmbrellaPart & { uvs: number[]; colors: number[] };
}

// A tone in the light (1) or in the shade (towards 0): shade turns to a warm red rather than to grey.
export function painted(tone: Tone, light: number): Tone {
  const shade = 1 - Math.min(1, light);
  return [tone[0] * (1 - shade * 0.7), tone[1] * (1 - shade), tone[2] * (1 - shade)];
}

export function ribAngle(open: number): number {
  return UMBRELLA.closed + (UMBRELLA.open - UMBRELLA.closed) * open;
}

// A point of a rib, at this distance from the hinge.
export function ribPoint(rib: number, along: number, open: number): Point {
  const angle = ribAngle(open);
  const turn = (rib * 2 * Math.PI) / UMBRELLA.ribs;
  // (The ribs are hinged round a small crown, not all at the same point.)
  const out = 0.016 + along * Math.sin(angle);
  return [out * Math.cos(turn), UMBRELLA.hinge - along * Math.cos(angle), out * Math.sin(turn)];
}

// Height of the sliding ring: the struts keep their length.
export function ringHeight(open: number): number {
  const [x, y] = ribPoint(0, UMBRELLA.strutAt * UMBRELLA.rib, open);
  const length = UMBRELLA.strut * UMBRELLA.rib;
  return y - Math.sqrt(Math.max(0, length * length - (x - 0.022) * (x - 0.022)));
}

// open: 0 closed, 1 open (a little more is allowed, for a canopy that overshoots as it snaps open).
// bare: thrown like a saw, without its pole, its struts nor its blade.
export function umbrellaShape(open: number, bare = false): UmbrellaShape {
  const frame = { positions: [] as number[], colors: [] as number[], indices: [] as number[] };

  const triangle = (a: Point, b: Point, c: Point, ta: Tone, tb: Tone, tc: Tone) => {
    const first = frame.positions.length / 3;
    frame.positions.push(...a, ...b, ...c);
    frame.colors.push(...ta, 1, ...tb, 1, ...tc, 1);
    // (Babylon looks at a face from the side where its corners turn this way.)
    frame.indices.push(first, first + 2, first + 1);
  };
  // A straight piece from a to b, with these radii at its ends. side: which way its first edge looks; flat: how thick it
  // is across that way (1: round). light: at each end; cut: how much darker every other face is, like a cut stone.
  const piece = (a: Point, b: Point, ra: number, rb: number, sides: number, tone: Tone, side: Point = [1, 0, 0], flat = 1, light: [number, number] = [1, 1], cut = 0) => {
    const axis = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const across = unit(cross(axis, side));
    const facing = cross(across, axis);
    const corner = (at: Point, radius: number, i: number): Point => {
      const angle = (i * 2 * Math.PI) / sides;
      const u = Math.cos(angle) * radius;
      const v = Math.sin(angle) * radius * flat;
      return [at[0] + facing[0] * u + across[0] * v, at[1] + facing[1] * u + across[1] * v, at[2] + facing[2] * u + across[2] * v];
    };
    for (let i = 0; i < sides; i++) {
      const [a0, a1, b0, b1] = [corner(a, ra, i), corner(a, ra, i + 1), corner(b, rb, i), corner(b, rb, i + 1)];
      const [ta, tb] = light.map((l) => painted(tone, l * (i % 2 ? 1 - cut : 1)));
      if (ra > 0) triangle(a0, a1, b0, ta, ta, tb);
      if (rb > 0) triangle(a1, b1, b0, ta, tb, tb);
      if (ra > 0) triangle(a, a1, a0, ta, ta, ta);
      if (rb > 0) triangle(b, b0, b1, tb, tb, tb);
    }
  };
  const post = (from: number, to: number, r0: number, r1: number, sides: number, tone: Tone, light?: [number, number], cut = 0.1) =>
    piece([0, from, 0], [0, to, 0], r0, r1, sides, tone, undefined, 1, light, cut);

  const { grip, hinge, rib, tip, blade, ribs } = UMBRELLA;
  if (!bare) {
    // The pole, and the bamboo grip with its knuckles.
    // (In the shade of the canopy at its far end.)
    post(grip, hinge * 0.6, 0.014, 0.014, 8, BAMBOO, [0.6, 1]);
    post(hinge * 0.6, hinge, 0.014, 0.014, 8, BAMBOO, [1, 0.45]);
    const knuckles = 4;
    for (let i = 0; i < knuckles; i++) {
      const from = -grip + (i * 2 * grip) / knuckles;
      const middle = from + grip / knuckles;
      post(from, middle, 0.021, 0.027, 8, i % 2 ? DARK_BAMBOO : BAMBOO, [0.5, 1]);
      post(middle, from + (2 * grip) / knuckles, 0.027, 0.021, 8, i % 2 ? DARK_BAMBOO : BAMBOO, [1, 0.5]);
    }
    post(-grip - 0.035, -grip, 0.02, 0.034, 8, GOLD, [0.55, 1], 0.25);
    // Its tassel, short: a long one would go into the hips of its bearer.
    piece([0.02, -grip - 0.02, 0], [0.034, -grip - 0.05, 0], 0.004, 0.004, 4, TEAL);
    piece([0.034, -grip - 0.05, 0], [0.036, -grip - 0.066, 0], 0.012, 0.012, 6, GOLD, undefined, 1, [1, 0.7], 0.3);
    piece([0.036, -grip - 0.066, 0], [0.04, -grip - 0.14, 0], 0.011, 0.022, 6, SAFFRON, undefined, 1, [0.55, 1], 0.25);
  }

  // Beyond the hinge: the gold cap, the porcelain one, and the blade.
  post(hinge - 0.012, hinge + 0.03, 0.034, 0.04, 10, GOLD, [0.55, 1], 0.25);
  post(hinge + 0.03, hinge + 0.075, 0.034, 0.02, 10, PORCELAIN, [0.68, 1], 0.12);
  post(hinge + 0.075, hinge + 0.09, 0.026, 0.026, 10, GOLD, [0.65, 1], 0.25);
  if (!bare) {
    const neck = hinge + 0.09;
    piece([0, neck, 0], [0, neck + blade * 0.35, 0], 0.018, 0.048, 4, PORCELAIN, [1, 0, 0], 0.4, [0.55, 0.92], 0.24);
    piece([0, neck + blade * 0.35, 0], [0, neck + blade * 0.86, 0], 0.048, 0.013, 4, PORCELAIN, [1, 0, 0], 0.4, [0.92, 1], 0.24);
    piece([0, neck + blade * 0.86, 0], [0, neck + blade, 0], 0.013, 0, 4, GOLD, [1, 0, 0], 0.4, [0.8, 1], 0.3);
  }

  const ring = ringHeight(open);
  if (!bare) post(ring - 0.03, ring + 0.012, 0.026, 0.026, 10, GOLD, [0.65, 1], 0.25);

  for (let i = 0; i < ribs; i++) {
    const turn = (i * 2 * Math.PI) / ribs;
    const outward: Point = [Math.cos(turn), 0, Math.sin(turn)];
    const at = (along: number) => ribPoint(i, along, open);
    // (Along the outer side of the paper; thin near the hinge, where they touch when closed.)
    piece(at(0), at(rib), 0.002, 0.0055, 4, BAMBOO, outward, 1, [0.55, 1], 0.2);
    // The tip carries on the rib: a gold socket, a porcelain point.
    piece(at(rib - 0.008), at(rib + 0.018), 0.011, 0.012, 6, GOLD, outward, 1, [0.6, 1], 0.25);
    piece(at(rib + 0.018), at(rib + 0.018 + tip * 0.35), 0.008, 0.017, 4, PORCELAIN, outward, 0.7, [0.6, 0.92], 0.24);
    piece(at(rib + 0.018 + tip * 0.35), at(rib + 0.018 + tip), 0.017, 0, 4, PORCELAIN, outward, 0.7, [0.92, 1], 0.24);
    if (!bare) piece([0.022 * outward[0], ring, 0.022 * outward[2]], at(UMBRELLA.strutAt * rib), 0.004, 0.004, 4, DARK_BAMBOO, outward, 1, [1, 0.6]);
  }
  return { frame, paper: paperShape(open) };
}

function paperShape(open: number): UmbrellaShape["paper"] {
  const { ribs, rib } = UMBRELLA;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const folded = 1 - Math.min(1, open);
  const indices: number[] = [];
  const half = Math.PI / ribs;
  const spread = Math.sin(ribAngle(1));
  const angle = ribAngle(open);
  // On each rib, then on the fold halfway to the next one.
  for (let column = 0; column < ribs * 2; column++) {
    const fold = column % 2 === 1;
    const turn = column * half;
    for (let row = 0; row <= ROWS; row++) {
      const along = 0.02 + ((rib - 0.02) * row) / ROWS;
      let [out, y] = [0.016 + along * Math.sin(angle), UMBRELLA.hinge - along * Math.cos(angle)];
      if (fold) {
        // The paper is as wide as when it is open: what the ribs no longer spread goes inwards. Not all of it: closed,
        // it must still show between the ribs, in stripes.
        const wide = along * spread * Math.sin(half);
        const between = Math.min(wide, along * Math.sin(angle) * Math.sin(half));
        const inwards = Math.min(Math.sqrt(wide * wide - between * between), out * SHOWN_FOLD);
        out = out * Math.cos(half) - inwards * Math.cos(angle);
        y -= inwards * Math.sin(angle);
      }
      positions.push(out * Math.cos(turn), y, out * Math.sin(turn));
      // Closed: dark at the bottom of the folds, and towards the hinge, where they are the tightest.
      const light = (fold ? 1 - 0.22 * folded : 1) * (1 - 0.12 * folded * (1 - row / ROWS));
      colors.push(...painted([1, 1, 1], light), 1);
      const reach = (0.5 * row) / ROWS;
      const shown = fold ? reach * Math.cos(half) : reach;
      uvs.push(0.5 + shown * Math.cos(turn), 0.5 + shown * Math.sin(turn));
    }
  }
  for (let column = 0; column < ribs * 2; column++) {
    for (let row = 0; row < ROWS; row++) {
      const a = column * (ROWS + 1) + row;
      const b = ((column + 1) % (ribs * 2)) * (ROWS + 1) + row;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  return { positions, uvs, colors, indices };
}

function cross(a: Point, b: Point): Point {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function unit(a: Point): Point {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
}
