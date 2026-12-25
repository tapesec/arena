import type { Color3 } from "@babylonjs/core/Maths/math.color";
import { atStand, atWall, CRACK, HOLLOW, type Point, type Random, type Shapes, type Support, WALL } from "./arenaDressing";

// Small stories told by the decor of the sky arena (2026-12-25), each in a place chosen for it, one strong detail to a
// zone: on the walls that face the camera (x > 0) and in the stands above them. The drapes have theirs in halfLight.ts
// (DRAPE_PAINT), the sand its footprints in scripts/paint-arena-floor.py.
//  - Two mosaics, one to a camp, of the same duel: in each, the champion of the house stands and the other is down.
//  - Dawn: a blade broken off in the wall; the count of its wins scratched by its supporters, and a moon crossed out;
//    a barrel and mugs in the stands; one flower grown between two slabs.
//  - Dusk: the claws of a beast; a spell still smouldering in the stone; its own count, and a sun crossed out;
//    mushrooms that glow in the stands, and three at the foot of the wall.

// Where the walls are kept free of other wear: angle from the side gate, half width.
const MOSAIC = { turn: 0.825, half: 0.112 };
const KEPT = {
  dawn: [MOSAIC, { turn: 0.41, half: 0.045 }, { turn: 0.245, half: 0.03 }],
  dusk: [MOSAIC, { turn: 0.388, half: 0.045 }, { turn: 0.25, half: 0.03 }, { turn: 0.585, half: 0.035 }],
};
export const keptForStories = (dawn: boolean, turn: number, half: number) => KEPT[dawn ? "dawn" : "dusk"].some((kept) => Math.abs(turn - kept.turn) < kept.half + half);

interface Tools {
  matte: Shapes;
  glowing: Shapes;
  walls: Support[];
  stands: Support[];
  toned: (hex: string) => Color3;
  random: Random;
}

export function tellStories(tools: Tools) {
  for (const dawn of [true, false]) mosaic(tools, dawn);
  brokenBlade(tools, 0.41);
  claws(tools, 0.388);
  smoulder(tools, 0.25);
  count(tools, true, 0.245);
  count(tools, false, 0.585);
  refreshments(tools);
  mushrooms(tools);
  flower(tools);
}

// Drawing on the wall as seen from the sand: u to the right and v up (m), from a point of the wall at this angle.
function board({ matte, walls }: Tools, dawn: boolean, turn: number, height: number) {
  // The half of Dawn is on the left of who faces that wall.
  const way = dawn ? -1 : 1;
  const point = (u: number, v: number, out = HOLLOW): Point => {
    const { x, z } = atWall(dawn, turn + (way * u) / WALL, out);
    return [x, height + v, z];
  };
  const { x, z } = atWall(dawn, turn, 0);
  matte.on(walls, x, z);
  // A stroke of the chisel, wider in its middle.
  const stroke = (u0: number, v0: number, u1: number, v1: number, wide: number, color: Color3, light = 1, out = HOLLOW) => {
    const long = Math.hypot(u1 - u0, v1 - v0) || 1;
    const [nu, nv] = [(-(v1 - v0) / long) * wide * 0.5, ((u1 - u0) / long) * wide * 0.5];
    const [mu, mv] = [(u0 + u1) / 2, (v0 + v1) / 2];
    matte.triangle(point(u0, v0, out), point(mu + nu, mv + nv, out), point(mu - nu, mv - nv, out), color, light);
    matte.triangle(point(u1, v1, out), point(mu - nu, mv - nv, out), point(mu + nu, mv + nv, out), color, light);
  };
  return { point, stroke };
}

const COLUMNS = 42;
const LINES = 15;
const TILE = 0.088;
// f skin, c the color of the camp, b dark, s steel.
const STANDING = ["....h.....", "...ff....s", "...ff...s.", "..cccc.s..", ".cccccbs..", ".cbccb....", ".cbcc.....", "..ccc.....", "..ccc.....", "..b.b.....", ".b...b....", ".b...b...."];
const FALLEN = [".....s......", "......s.....", "...cc..s....", ".fccccc..bb.", "ffcccccbbbb."];

function mosaic(tools: Tools, dawn: boolean) {
  const { matte, toned, random } = tools;
  const { point } = board(tools, dawn, MOSAIC.turn, 0.98);
  const ours = dawn ? "#a83f26" : "#7a56c8";
  const theirs = dawn ? "#6a4bb0" : "#c98a30";
  const hues: Record<string, string> = { f: "#e3b98e", b: "#33283a", s: "#e8ecf2", h: dawn ? "#ffd765" : "#cfd8ff" };
  const sky = dawn ? ["#e2cba0", "#ecd8b0", "#d8be92"] : ["#34406f", "#3c4a7e", "#2e3862"];
  const ground = dawn ? "#8e5f3c" : "#4a3f63";
  const frame = dawn ? "#e0a63a" : "#aab4d8";
  // The picture, tile by tile, from its top left.
  // Its subject (told apart: it is what must be read, few of its tiles are lost).
  const subject = (c: number, l: number) => (STANDING[l - 2]?.[c - 7] ?? ".") !== "." || (FALLEN[l - 9]?.[c - 23] ?? ".") !== "." || Math.hypot(c - 21.5, l - 4.6) < 4.6;
  const mortar = toned(dawn ? "#4d3a34" : "#1c1a30");
  const drawn = (c: number, l: number): string => {
    if (l === 0 || l === LINES - 1 || c === 0 || c === COLUMNS - 1) return (c + l) % 4 === 0 ? hues.b : frame;
    const standing = STANDING[l - 2]?.[c - 7];
    if (standing && standing !== ".") return standing === "c" ? ours : hues[standing];
    const fallen = FALLEN[l - 9]?.[c - 23];
    if (fallen && fallen !== ".") return fallen === "c" ? theirs : hues[fallen];
    if (l > 11) return ground;
    // The light of the house, high between them.
    const [x, y] = [c - 21.5, l - 4.6];
    const far = Math.hypot(x, y);
    if (dawn) {
      if (far < 2.3) return "#ffcf52";
      if (far < 4.6 && Math.cos(Math.atan2(y, x) * 8) > 0.35) return "#eda53a";
    } else {
      if (far < 3 && Math.hypot(x - 1.4, y + 0.7) > 2.5) return "#e4e9ff";
      if ((c * 7 + l * 13) % 37 === 0) return "#c9d2ff";
    }
    return sky[(c * 5 + l * 3 + ((c * l) % 4)) % sky.length];
  };
  for (let l = 0; l < LINES; l++) {
    for (let c = 0; c < COLUMNS; c++) {
      // Tiles are lost by patches, most at the corners and along the foot.
      const patch = Math.sin(c * 0.42 + (dawn ? 1.2 : 4.1)) + Math.sin(l * 0.75 + c * 0.23) + Math.sin(c * 0.17 - l * 0.5 + 2);
      const edge = Math.max(0, Math.abs(c - COLUMNS / 2) / (COLUMNS / 2) - 0.72) * 2.4 + Math.max(0, l - LINES + 4) * 0.22;
      if (patch + edge + random() * 0.7 > (subject(c, l) ? 3.3 : 2.35)) continue;
      const gap = 0.007;
      const [u, v] = [(c - COLUMNS / 2) * TILE, (LINES - l) * TILE];
      matte.quad(point(u - 0.01, v - TILE - 0.01, CRACK), point(u + TILE + 0.01, v - TILE - 0.01, CRACK), point(u + TILE + 0.01, v + 0.01, CRACK), point(u - 0.01, v + 0.01, CRACK), mortar);
      const lean = () => (random() - 0.5) * 0.008;
      const light = 0.84 + random() * 0.3;
      matte.quad(point(u + gap + lean(), v - TILE + gap), point(u + TILE - gap, v - TILE + gap + lean()), point(u + TILE - gap + lean(), v - gap), point(u + gap, v - gap + lean()), toned(drawn(c, l)), light);
    }
  }
}

// The end of a great sword, driven in and snapped, the stone split around it.
function brokenBlade(tools: Tools, turn: number) {
  const { matte, toned } = tools;
  const { point, stroke } = board(tools, true, turn, 1.45);
  const dark = toned("#3b2f2e");
  for (const [u, v] of [[-0.42, 0.24], [0.36, 0.34], [0.46, -0.1], [-0.3, -0.32], [0.1, -0.46]]) stroke(0, 0, u, v, 0.07, dark, 1, CRACK);
  const steel = toned("#cdd3dc");
  const [root, end] = [0.02, 0.85];
  // Out of the wall, up and aside; snapped aslant.
  const along = (share: number, side: number, lift: number): Point => point(0.4 * share + 1.5 * side, 0.5 * share + 1.5 * lift, root + (end - root) * share);
  matte.quad(along(0, -0.1, 0), along(1, -0.08, 0.08), along(0.93, 0, 0.05), along(0, 0, 0.05), steel, [0.55, 1.25, 1.35, 0.6]);
  matte.quad(along(0, 0, 0.05), along(0.93, 0, 0.05), along(0.84, 0.08, -0.05), along(0, 0.1, 0), steel, [0.4, 0.85, 0.8, 0.4]);
}

// Four furrows, deep, their lower lip catching the light.
function claws(tools: Tools, turn: number) {
  const { toned } = tools;
  const { stroke } = board(tools, false, turn, 1.5);
  const [dark, lip] = [toned("#1f1a2c"), toned("#a58d86")];
  for (let i = 0; i < 4; i++) {
    const [u, long] = [(i - 1.5) * 0.2, [0.75, 1, 0.95, 0.62][i]];
    const [u0, v0, u1, v1] = [u + 0.32 * long, 0.75 * long, u - 0.32 * long, -0.75 * long];
    stroke(u0 + 0.035, v0 - 0.03, u1 + 0.035, v1 - 0.03, 0.13, lip, 1, CRACK);
    stroke(u0, v0, u1, v1, 0.12, dark);
  }
}

// Where a spell struck: scorched stone, and splinters of it that still burn violet.
function smoulder(tools: Tools, turn: number) {
  const { matte, glowing, walls, toned, random } = tools;
  const { point } = board(tools, false, turn, 1.55);
  const { x, z } = atWall(false, turn, 0);
  glowing.on(walls, x, z);
  const [scorch, core] = [toned("#221a38"), toned("#b07cff")];
  const rays = 11;
  for (let i = 0; i < rays; i++) {
    const [a, b, c] = [i, i + 0.5, i + 1].map((k) => (k / rays) * Math.PI * 2);
    const reach = 0.36 + random() * 0.2;
    matte.triangle(point(0, 0, CRACK), point(Math.cos(a) * 0.24, Math.sin(a) * 0.24, CRACK), point(Math.cos(b) * reach, Math.sin(b) * reach, CRACK), scorch);
    matte.triangle(point(0, 0, CRACK), point(Math.cos(b) * reach, Math.sin(b) * reach, CRACK), point(Math.cos(c) * 0.24, Math.sin(c) * 0.24, CRACK), scorch);
    if (i % 2) continue;
    const thin = 0.035;
    const tip = reach * 0.85;
    glowing.triangle(point(Math.cos(b) * tip, Math.sin(b) * tip, 0.06), point(Math.cos(b + 1.6) * thin, Math.sin(b + 1.6) * thin, 0.06), point(Math.cos(b - 1.6) * thin, Math.sin(b - 1.6) * thin, 0.06), core, 1.2);
  }
}

// Scratched by supporters: bundles of five, their own emblem, and that of the others crossed out.
function count(tools: Tools, dawn: boolean, turn: number) {
  const { toned } = tools;
  const { stroke } = board(tools, dawn, turn, 1.15);
  const chalk = toned(dawn ? "#f0dfc0" : "#c3c6f0");
  const line = (u0: number, v0: number, u1: number, v1: number) => stroke(u0, v0, u1, v1, 0.045, chalk);
  const sun = (u: number, v: number) => {
    for (let i = 0; i < 8; i++) {
      const [a, b] = [(i / 8) * Math.PI * 2, ((i + 1) / 8) * Math.PI * 2];
      line(u + Math.cos(a) * 0.1, v + Math.sin(a) * 0.1, u + Math.cos(b) * 0.1, v + Math.sin(b) * 0.1);
      line(u + Math.cos(a) * 0.14, v + Math.sin(a) * 0.14, u + Math.cos(a) * 0.21, v + Math.sin(a) * 0.21);
    }
  };
  const moon = (u: number, v: number) => {
    for (let i = 0; i < 7; i++) {
      const [a, b] = [0.7 + (i / 7) * 4.9, 0.7 + ((i + 1) / 7) * 4.9];
      line(u + Math.cos(a) * 0.18, v + Math.sin(a) * 0.18, u + Math.cos(b) * 0.18, v + Math.sin(b) * 0.18);
      line(u + 0.07 + Math.cos(a) * 0.12, v + Math.sin(a) * 0.12, u + 0.07 + Math.cos(b) * 0.12, v + Math.sin(b) * 0.12);
    }
  };
  (dawn ? sun : moon)(-0.26, 0.95);
  (dawn ? moon : sun)(0.27, 0.93);
  line(0.02, 0.7, 0.52, 1.17);
  line(0.03, 1.16, 0.51, 0.71);
  // (Dusk claims one more win than Dawn.)
  for (const [row, marks] of [[0.36, 5], [0.36, 5], [0, dawn ? 4 : 5], [0, 2]].entries()) {
    const [v, number] = marks;
    const from = row % 2 ? 0.08 : -0.45;
    for (let i = 0; i < Math.min(4, number); i++) line(from + i * 0.095, v + 0.02, from + i * 0.095 + 0.02, v + 0.26);
    if (number === 5) line(from - 0.05, v + 0.05, from + 0.36, v + 0.22);
  }
}

// A turned body: rings of [radius, height], closed at its top.
function turned(shapes: Shapes, x: number, y: number, z: number, rings: [number, number][], sides: number, colors: Color3[]) {
  const at = (ring: number, k: number): Point => {
    const a = (k / sides) * Math.PI * 2;
    return [x + Math.cos(a) * rings[ring][0], y + rings[ring][1], z + Math.sin(a) * rings[ring][0]];
  };
  for (let k = 0; k < sides; k++) {
    const light = 0.85 + 0.25 * Math.cos((k / sides) * Math.PI * 2 + 2.2);
    for (let i = 0; i < rings.length - 1; i++) shapes.quad(at(i, k), at(i, k + 1), at(i + 1, k + 1), at(i + 1, k), colors[i % colors.length], light);
    const top = rings.length - 1;
    shapes.triangle([x, y + rings[top][1], z], at(top, k), at(top, k + 1), colors[top % colors.length], 1.15);
  }
}

function refreshments({ matte, stands, toned }: Tools) {
  const [wood, hoop, foam, clay, straw] = ["#8a5a34", "#4a4448", "#f4ead2", "#a5563a", "#d8b45c"].map(toned);
  // Against the foot of the next row, clear of the crowd as it is drawn today (see TRIAL in spectators.ts).
  const barrel = atStand(true, true, 1, 14.7, 0.95);
  matte.on(stands, barrel[0], barrel[2]);
  turned(matte, ...barrel, [[0.27, 0], [0.33, 0.2], [0.34, 0.25], [0.35, 0.45], [0.34, 0.5], [0.28, 0.75]], 10, [wood, hoop, wood, wood, hoop, wood]);
  const mug = (along: number, row: number, back: number, lift = 0) => {
    const [x, y, z] = atStand(true, true, row, along, back);
    matte.on(stands, x, z);
    turned(matte, x, y + lift, z, [[0.11, 0], [0.12, 0.22], [0.1, 0.26]], 7, [clay, foam, foam]);
  };
  mug(14.7, 1, 0.95, 0.75);
  mug(14.1, 1, 0.9);
  mug(14.6, 0, 0.9);
  // A straw hat left on the seat.
  const hat = atStand(true, true, 2, 12.6, 0.35);
  matte.on(stands, hat[0], hat[2]);
  turned(matte, hat[0], hat[1] + 0.07, hat[2], [[0.34, 0], [0.33, 0.03], [0.17, 0.05], [0.15, 0.2]], 10, [straw, straw, clay, straw]);
}

function mushroom({ matte, glowing, toned }: Tools, [x, y, z]: Point, size: number) {
  const [stem, cap, rim] = ["#8d86ad", "#1f8f94", "#4a35a8"].map(toned);
  turned(matte, x, y, z, [[size * 0.16, 0], [size * 0.1, size * 0.7]], 6, [stem]);
  turned(glowing, x, y + size * 0.6, z, [[size * 0.5, 0], [size * 0.42, size * 0.2], [size * 0.2, size * 0.38]], 8, [rim, cap, cap]);
}

function mushrooms(tools: Tools) {
  const { matte, glowing, stands, random } = tools;
  for (const [row, along, count] of [[1, 8.6, 5], [0, 13.2, 4], [2, 13.4, 5]]) {
    for (let i = 0; i < count; i++) {
      const at = atStand(false, true, row, along + (i - count / 2) * 0.24, 1.08 + (random() - 0.5) * 0.3);
      for (const shapes of [matte, glowing]) shapes.on(stands, at[0], at[2]);
      mushroom(tools, at, 0.3 + random() * 0.38);
    }
  }
  for (const shapes of [matte, glowing]) shapes.on([], 0, 0);
  // (At the foot of the wall: a light on the sand would be taken for a spell.)
  for (const [turn, off, size] of [[0.6, 0.3, 0.42], [0.575, 0.42, 0.26], [0.62, 0.5, 0.2]]) {
    const { x, z } = atWall(false, turn, off);
    mushroom(tools, [x, 0, z], size);
  }
}

// One flower, in a joint of the slabs along the wall, by the pen of Dawn (on the open sand it would be in the way of
// the fight).
function flower({ matte, toned }: Tools) {
  const { x, z } = atWall(true, 1.19, 1.05);
  matte.on([], 0, 0);
  const [green, petal, heart] = ["#6f8f3c", "#fff3d6", "#f2a62c"].map(toned);
  const top = 0.4;
  matte.quad([x - 0.02, 0, z], [x + 0.02, 0, z], [x + 0.05, top, z], [x + 0.02, top, z], green);
  matte.triangle([x, 0.05, z], [x + 0.2, 0.2, z + 0.06], [x + 0.02, 0.14, z], green, 1.2);
  matte.triangle([x, 0.08, z], [x - 0.18, 0.24, z - 0.05], [x, 0.17, z], green, 0.9);
  for (let i = 0; i < 6; i++) {
    const at = (turn: number, reach: number, lift: number): Point => [x + 0.035 + Math.cos(turn) * reach, top + lift, z + Math.sin(turn) * reach];
    const a = (i / 6) * Math.PI * 2;
    matte.quad(at(a, 0, 0), at(a - 0.38, 0.11, 0.04), at(a, 0.2, 0.05), at(a + 0.38, 0.11, 0.04), petal, i % 2 ? 1 : 0.88);
    matte.triangle(at(a, 0.06, 0.05), at(a + 1.05, 0.06, 0.05), at(0, 0, 0.09), heart, 1.1);
  }
}
