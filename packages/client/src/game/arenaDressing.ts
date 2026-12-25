import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Material } from "@babylonjs/core/Materials/material";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import { keptForStories, tellStories } from "./arenaStories";
import { seededRandom } from "./seededRandom";

// What time left at the foot of the walls of the sky arena (2026-12-25): fallen stones all round; dry grass and ivy in
// flower on the half of Dawn, crystals and dark creepers on that of Dusk. Organic or sharp shapes against the dressed
// stone, all of it within reach of the walls, low and without collision: the fight has the sand to itself. The walls have
// their own wear (a plinth, stones replaced or fallen, cracks), and the stands their seats: long pale slabs that tell one
// row from the next, rugs and cushions of each camp. Built here, in two materials (two draws once merged with the
// decor), rather than modelled: nothing to download.

// Inner face of the track wall, from the middle line of the stadium, and the stretch of the latter (m).
export const WALL = 18;
const STRETCH = 3.75;
const WALL_TOP = 2.9;

export type Point = [number, number, number];
export type Random = () => number;

const STONE_DAWN = ["#b9a88f", "#a8967e", "#c7b79c"];
const STONE_DUSK = ["#7d7a9c", "#6c6a8c", "#8d8aa8"];
const GRASS = ["#b9a24a", "#9c9a46", "#cdb45c", "#86913f"];
const IVY = ["#6f8a3a", "#5d7a35", "#839a45"];
const FLOWERS = ["#ffd35a", "#fff0b8"];
const CREEPER = ["#5266a8", "#465a98", "#6f68b8"];
const BUDS = ["#8fd0ff", "#b79bff"];
const CRYSTAL = ["#7d5cff", "#9a7bff", "#5f7dff"];

// A decor of the map that carries some of the dressing: what is set on it fades with it (see MapStage.buildFaders).
export interface Support {
  key: string;
  x: number;
  z: number;
}

// Triangles gathered with their colors, flat shaded, apart for each support.
export class Shapes {
  private parts = new Map<string, { positions: number[]; colors: number[] }>();
  private part = this.open("");

  private open(key: string) {
    let part = this.parts.get(key);
    if (!part) this.parts.set(key, (part = { positions: [], colors: [] }));
    return part;
  }

  // What follows is set on the nearest of these supports (none: on the ground, it never fades).
  on(supports: Support[], x: number, z: number) {
    let best: Support | null = null;
    let far = Infinity;
    for (const support of supports) {
      const distance = Math.hypot(support.x - x, support.z - z);
      if (distance < far) [best, far] = [support, distance];
    }
    this.part = this.open(best?.key ?? "");
  }

  // lights: how bright each corner is, a gradient painted over the face.
  triangle(a: Point, b: Point, c: Point, color: Color3, light: number | [number, number, number] = 1) {
    this.part.positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) {
      const l = typeof light === "number" ? light : light[i];
      this.part.colors.push(color.r * l, color.g * l, color.b * l, 1);
    }
  }

  quad(a: Point, b: Point, c: Point, d: Point, color: Color3, light: number | [number, number, number, number] = 1) {
    const [la, lb, lc, ld] = typeof light === "number" ? [light, light, light, light] : light;
    this.triangle(a, b, c, color, [la, lb, lc]);
    this.triangle(a, c, d, color, [la, lc, ld]);
  }

  // One model per support, and its copy in place (what the merge of the decor takes, see decorMerge.ts).
  build(name: string, material: Material, scene: Scene): { key: string; model: Mesh; mesh: InstancedMesh }[] {
    const built = [];
    for (const [key, { positions, colors }] of this.parts) {
      if (!positions.length) continue;
      const data = new VertexData();
      data.positions = positions;
      data.colors = colors;
      data.indices = Array.from({ length: positions.length / 3 }, (_, i) => i);
      data.normals = [];
      VertexData.ComputeNormals(data.positions, data.indices, data.normals);
      const model = new Mesh(`${name}-${key}`, scene);
      data.applyToMesh(model);
      model.material = material;
      model.isPickable = false;
      model.receiveShadows = true;
      const mesh = model.createInstance(`${name}-${key}`);
      mesh.isPickable = false;
      model.setEnabled(false);
      built.push({ key, model, mesh });
    }
    return built;
  }
}

// A place at the foot of the wall: the point `off` metres in front of it, and the unit vector towards the sand. turn: the
// angle around the half circle of its camp, from one side gate (0) to the other (π).
export function atWall(dawn: boolean, turn: number, off: number) {
  const side = dawn ? 1 : -1;
  const x = Math.cos(turn);
  const z = Math.sin(turn) * side;
  return { x: x * (WALL - off), z: z * (WALL - off) + STRETCH * side, nx: -x, nz: -z };
}

// The pens open in the middle of each half circle: nothing there.
const clear = (turn: number) => Math.abs(turn - Math.PI / 2) > 0.34;
// Where plants climb: between the drapes hung on the wall (at 0.314, 0.655 and 0.995 from each side gate). Few of them
// (2026-12-25: one on each wall the camera faces, one on each of the others), not at the same place in the two camps.
const PLANTS = { dawn: [0.485, Math.PI - 0.825], dusk: [1.115, Math.PI - 0.485] };

export interface ArenaDressing {
  // Copies to merge with the decor, by the key of what carries them ("": nothing).
  parts: { key: string; mesh: InstancedMesh }[];
  dispose(): void;
}

// walls, stands: the pieces of the map around the sand, and those of the rows of seats.
export function createArenaDressing(scene: Scene, walls: Support[], stands: Support[]): ArenaDressing {
  const random = seededRandom(29);
  const matte = new Shapes();
  const glowing = new Shapes();
  // (Vertex colors are read as linear ones.)
  const colors = new Map<string, Color3>();
  const toned = (hex: string) => {
    if (!colors.has(hex)) colors.set(hex, Color3.FromHexString(hex).toLinearSpace());
    return colors.get(hex)!;
  };
  const color = (list: string[]) => toned(list[Math.floor(random() * list.length)]);

  for (const dawn of [true, false]) {
    // Fallen stones, by heaps: a large one or two and smaller ones around.
    for (const turn of spots(random, 9, 0.1)) {
      const count = 3 + Math.floor(random() * 4);
      for (let i = 0; i < count; i++) {
        const size = i === 0 ? 0.34 + random() * 0.16 : 0.1 + random() * 0.17;
        const at = atWall(dawn, turn + (random() - 0.5) * 0.11, size * 0.8 + random() * (i === 0 ? 0.1 : 0.9));
        block(matte, random, at.x, at.z, size, color(dawn ? STONE_DAWN : STONE_DUSK));
      }
    }
    // Climbing plants, down from the top of the wall or up from its foot.
    for (const turn of dawn ? PLANTS.dawn : PLANTS.dusk) {
      const falls = random() < 0.6;
      const root = atWall(dawn, turn, 0);
      matte.on(walls, root.x, root.z);
      for (let strand = 0; strand < 7; strand++) {
        climber(matte, random, dawn, turn + (strand - 3) * 0.017 + (random() - 0.5) * 0.012, falls, () => color(dawn ? IVY : CREEPER), () => color(dawn ? FLOWERS : BUDS));
      }
    }
    matte.on([], 0, 0);
    if (dawn) {
      for (const turn of spots(random, 20, 0.02)) {
        const tufts = 2 + Math.floor(random() * 4);
        for (let i = 0; i < tufts; i++) {
          const at = atWall(true, turn + (random() - 0.5) * 0.09, 0.15 + random() * random() * 1.5);
          tuft(matte, random, at.x, at.z, () => color(GRASS));
        }
      }
    } else {
      for (const turn of spots(random, 4, 0.12)) {
        const shards = 4 + Math.floor(random() * 4);
        for (let i = 0; i < shards; i++) {
          const at = atWall(false, turn + (random() - 0.5) * 0.07, 0.2 + random() * 0.65);
          const height = i === 0 ? 0.95 + random() * 0.45 : 0.25 + random() * 0.5;
          crystal(glowing, random, at.x, at.z, at.nx, at.nz, height, color(CRYSTAL));
        }
      }
    }
  }

  const draw = dice(11);
  const pick = (list: string[]) => toned(list[Math.floor(draw() * list.length)]);
  wearWalls(matte, walls, pick);
  furnishStands(matte, stands, pick);
  tellStories({ matte, glowing, walls, stands, toned, random: dice(41) });

  const leaves = new PBRMaterial("arena-dressing", scene);
  leaves.metallic = 0;
  leaves.roughness = 1;
  leaves.backFaceCulling = false;
  leaves.twoSidedLighting = true;
  const crystals = new PBRMaterial("arena-crystals", scene);
  crystals.metallic = 0;
  crystals.roughness = 0.35;
  // Lit from within: still seen at night, when the grade of the half darkens everything.
  crystals.emissiveColor = new Color3(0.2, 0.12, 0.55);
  const parts = [...matte.build("arena-dressing", leaves, scene), ...glowing.build("arena-crystals", crystals, scene)];
  return {
    parts,
    dispose() {
      for (const { model } of parts) model.dispose();
      leaves.dispose();
      crystals.dispose();
    },
  };
}

type Pick = (list: string[]) => Color3;

// Draws from 0 to 1, the same at every load, where several in a row decide on one thing (those of seededRandom follow
// each other too closely for that: the rows of seats came out with hardly a rug).
function dice(seed: number): Random {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Stones of the wall itself, in the shade of its texture.
const WALL_DAWN = ["#8d7d6d", "#7b6e63", "#97866f", "#857a72"];
const WALL_DUSK = ["#7f6c66", "#6d5f64", "#7d6a60", "#73687a"];

// The drapes hung on the wall, as angles from the nearest side gate: nothing stands out of the wall behind them.
const DRAPES = [0.314, 0.655, 0.995];
const behindDrape = (turn: number, margin: number) => DRAPES.some((drape) => Math.abs(Math.min(turn, Math.PI - turn) - drape) < margin);

// How far in front of the wall what is drawn on it stands (m): the wall is made of flat facets, whose middles come up to
// 2 cm inside its circle.
export const CRACK = 0.034;
export const HOLLOW = 0.04;

// Unevenness of the wall of the track: made of one repeated stone texture, it needs stones of its own.
function wearWalls(shapes: Shapes, walls: Support[], pick: Pick) {
  const random = dice(57);
  for (const dawn of [true, false]) {
    const tones = dawn ? WALL_DAWN : WALL_DUSK;
    // A point of the wall: angle, height, and how far out of it.
    const at = (turn: number, y: number, out: number): Point => {
      const { x, z } = atWall(dawn, turn, out);
      return [x, y, z];
    };
    const set = (turn: number) => {
      const { x, z } = atWall(dawn, turn, 0);
      shapes.on(walls, x, z);
    };
    // A dressed stone standing out of the wall, its edges cut.
    const stone = (from: number, to: number, low: number, high: number, out: number, color: Color3) => {
      const cut = Math.min(0.05, out);
      const side = cut / WALL;
      const [a, b, c, d] = [at(from + side, low + cut, out), at(to - side, low + cut, out), at(to - side, high - cut, out), at(from + side, high - cut, out)];
      const [e, f, g, h] = [at(from, low, 0), at(to, low, 0), at(to, high, 0), at(from, high, 0)];
      shapes.quad(a, b, c, d, color, [0.86, 0.86, 1.04, 1.04]);
      shapes.quad(d, c, g, h, color, 1.35);
      shapes.quad(e, f, b, a, color, 0.5);
      shapes.quad(e, a, d, h, color, 0.95);
      shapes.quad(b, f, g, c, color, 0.7);
    };
    // The plinth: a course of great stones at the foot, uneven, some gone.
    for (let turn = 0.09; turn < Math.PI - 0.09; ) {
      const long = (0.9 + random() * 1.1) / WALL;
      if (clear(turn) && clear(turn + long) && random() > 0.1) {
        set(turn + long / 2);
        stone(turn + 0.001, turn + long - 0.001, -0.05, 0.4 + random() * 0.16, 0.07 + random() * 0.03, pick(tones));
      }
      turn += long;
    }
    // Stones replaced over time, a shade paler or darker, not quite in line.
    for (const turn of spots(random, 24, 0.1)) {
      const half = (0.36 + random() * 0.32) / WALL;
      if (behindDrape(turn, 0.036 + half) || keptForStories(dawn, turn, half)) continue;
      set(turn);
      const low = 0.6 + random() * 1.75;
      stone(turn - half, turn + half, low, low + 0.44 + random() * 0.12, 0.025 + random() * 0.035, pick(tones));
    }
    const dark = pick([dawn ? "#4a3b36" : "#26233d"]);
    // Stones fallen out: a dark hollow, its lower edge catching the light.
    for (const turn of spots(random, 9, 0.12)) {
      const half = (0.2 + random() * 0.22) / WALL;
      if (behindDrape(turn, 0.036 + half) || keptForStories(dawn, turn, half)) continue;
      set(turn);
      const low = 0.7 + random() * 1.5;
      const high = low + 0.28 + random() * 0.16;
      const skew = () => (random() - 0.5) * 0.2;
      const [a, b, c, d] = [at(turn - half, low + skew(), HOLLOW), at(turn + half, low + skew(), HOLLOW), at(turn + half * 0.9, high + skew(), HOLLOW), at(turn - half * 0.85, high + skew(), HOLLOW)];
      shapes.quad(a, b, c, d, dark, [1.5, 1.5, 0.55, 0.55]);
      shapes.quad([a[0], a[1] - 0.06, a[2]], [b[0], b[1] - 0.06, b[2]], b, a, pick(tones), 1.25);
    }
    // Cracks, down from the coping.
    for (const turn of spots(random, 8, 0.12)) {
      if (behindDrape(turn, 0.07) || keptForStories(dawn, turn, 0.02)) continue;
      set(turn);
      let [angle, y] = [turn, 2.98];
      const steps = 5 + Math.floor(random() * 6);
      for (let i = 0; i < steps; i++) {
        const next = angle + ((random() - 0.5) * 0.36) / WALL;
        const down = y - 0.12 - random() * 0.2;
        const [wide, thin] = [(0.05 * (1 - i / steps)) / WALL, (0.05 * (1 - (i + 1) / steps)) / WALL];
        shapes.quad(at(angle - wide, y, CRACK), at(angle + wide, y, CRACK), at(next + thin, down, CRACK), at(next - thin, down, CRACK), dark, 0.8);
        [angle, y] = [next, down];
      }
    }
  }
}

// The rows of seats (see seating_profile in scripts/build-arena-kit.py, at the scale of the map).
const ROWS = 4;
const FIRST_SEAT = 18.6;
const TREAD = 1.35;
const FIRST_HEIGHT = 2.4;
const RISE = 0.75;
// The stairs up the stands: angle from the side gate, half width (m).
const STAIRS = { turn: 0.655, half: 1.4 };
const PEN = 1.31;

// Slabs of the seats, worn and dusty.
const SEATS_DAWN = ["#a39382", "#93867a", "#ae9b83", "#8d8278"];
const SEATS_DUSK = ["#7a7690", "#6b6884", "#87829a", "#75708a"];
const RUGS_DAWN = ["#c98a2e", "#b5532f", "#c4a873", "#96602a"];
const RUGS_DUSK = ["#5b3f9a", "#3b4f9e", "#7a4a9c", "#2f6a8a"];

// A place on a row: along it (m, at its front edge, from the middle of the arena: the straight side, then the curve) and
// back from its edge; right: on the side of x > 0.
export function atStand(dawn: boolean, right: boolean, row: number, along: number, back: number, y = FIRST_HEIGHT + row * RISE): Point {
  const front = FIRST_SEAT + row * TREAD;
  const turn = Math.max(0, along - STRETCH) / front;
  const r = front + back;
  const x = Math.cos(turn) * r;
  const z = Math.sin(turn) * r + Math.min(along, STRETCH);
  return [right ? x : -x, y, dawn ? z : -z];
}

function furnishStands(shapes: Shapes, stands: Support[], pick: Pick) {
  const random = dice(83);
  for (const dawn of [true, false]) {
    for (const right of [true, false]) {
      for (let row = 0; row < ROWS; row++) {
        const front = FIRST_SEAT + row * TREAD;
        const level = FIRST_HEIGHT + row * RISE;
        const end = STRETCH + PEN * front;
        const at = (along: number, back: number, y: number) => atStand(dawn, right, row, along, back, y);
        const stairs = STRETCH + STAIRS.turn * front;
        const free = (from: number, to: number) => to < stairs - STAIRS.half || from > stairs + STAIRS.half;
        // A sheet or slab laid on the front of the step: top, front and ends.
        const lay = (from: number, to: number, first: number, last: number, low: number, high: number, color: Color3, bright: number) => {
          const [a, b, c, d] = [at(from, first, high), at(to, first, high), at(to, last, high), at(from, last, high)];
          const [e, f, g, h] = [at(from, first, low), at(to, first, low), at(to, last, low), at(from, last, low)];
          // Worn pale along the front, dusty towards the back.
          // In three lengths, each corner a little apart: broad stains, as a brush would leave them.
          const wear = () => 0.88 + random() * 0.24;
          let [frontLight, backLight] = [1.18 * wear(), 0.8 * wear()];
          for (let i = 0; i < 3; i++) {
            const [p, q] = [from + ((to - from) * i) / 3, from + ((to - from) * (i + 1)) / 3];
            const [nextFront, nextBack] = [1.18 * wear(), 0.8 * wear()];
            shapes.quad(at(p, first, high), at(q, first, high), at(q, last, high), at(p, last, high), color, [frontLight * bright, nextFront * bright, nextBack * bright, backLight * bright]);
            [frontLight, backLight] = [nextFront, nextBack];
          }
          shapes.quad(e, f, b, a, color, [0.55 * bright, 0.55 * bright, 0.85 * bright, 0.85 * bright]);
          shapes.quad(e, a, d, h, color, 0.7 * bright);
          shapes.quad(f, g, c, b, color, 0.7 * bright);
        };
        for (let along = 0.05; along < end - 0.5; ) {
          const long = Math.min(end - along, 1.5 + random() * 1.2);
          const [from, to] = [along + 0.03, along + long - 0.03];
          along += long;
          if (!free(from, to)) continue;
          const middle = at((from + to) / 2, 0.5, 0);
          shapes.on(stands, middle[0], middle[2]);
          const kind = random();
          if (kind > 0.07) {
            // Now and then one is broken short.
            const stop = kind < 0.16 ? from + (to - from) * 0.6 : to;
            lay(from, stop, -0.08, 0.6 + random() * 0.06, level - 0.09, level + 0.05 + random() * 0.03, pick(dawn ? SEATS_DAWN : SEATS_DUSK), 0.88 + random() * 0.24);
          }
          const rugs = dawn ? RUGS_DAWN : RUGS_DUSK;
          if (random() < 0.3) {
            // A rug over the seat, falling down its front, with a band along its hem.
            const wide = 0.75 + random() * 0.6;
            const start = from + random() * Math.max(0, to - from - wide);
            const [own, band] = [pick(rugs), pick(rugs)];
            const fall = level - 0.32 - random() * 0.2;
            lay(start, start + wide, -0.086, 0.62, level + 0.02, level + 0.1, own, 1);
            // Two stripes across it.
            for (const share of [0.12, 0.76]) {
              const [p, q] = [start + wide * share, start + wide * (share + 0.12)];
              shapes.quad(at(p, -0.086, level + 0.106), at(q, -0.086, level + 0.106), at(q, 0.62, level + 0.106), at(p, 0.62, level + 0.106), band, [1.1, 1.1, 0.8, 0.8]);
              shapes.quad(at(p, -0.097, fall), at(q, -0.097, fall), at(q, -0.093, level + 0.1), at(p, -0.093, level + 0.1), band, [0.6, 0.6, 0.9, 0.9]);
            }
            shapes.quad(at(start, -0.092, fall), at(start + wide, -0.092, fall), at(start + wide, -0.088, level + 0.06), at(start, -0.088, level + 0.06), own, [0.55, 0.7, 1, 0.9]);
            shapes.quad(at(start, -0.096, fall), at(start + wide, -0.096, fall), at(start + wide, -0.096, fall + 0.1), at(start, -0.096, fall + 0.1), band, 0.85);
          } else if (random() < 0.2) {
            // A cushion.
            const start = from + random() * Math.max(0, to - from - 0.55);
            lay(start, start + 0.55, 0, 0.55, level + 0.04, level + 0.13, pick(rugs), 0.9);
          }
        }
      }
    }
  }
}

// Angles spread around a half circle, unevenly, away from the pen.
function spots(random: Random, count: number, margin: number): number[] {
  const list: number[] = [];
  for (let i = 0; i < count; i++) list.push(margin + ((i + 0.15 + random() * 0.7) / count) * (Math.PI - 2 * margin));
  return list.filter(clear);
}

// A rough block, tilted, a little sunk in the sand.
function block(shapes: Shapes, random: Random, x: number, z: number, size: number, color: Color3) {
  const turn = random() * Math.PI;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const tilt = (random() - 0.5) * 0.7;
  const long = size * (0.9 + random() * 0.6);
  const corners: Point[] = [];
  for (const up of [-1, 1]) {
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const shrink = up > 0 ? 0.82 : 1;
      const u = a * long * shrink * (0.88 + random() * 0.24);
      const v = b * size * 0.8 * shrink * (0.88 + random() * 0.24);
      corners.push([x + u * cos - v * sin, size * 0.42 + up * size * 0.55 + u * tilt, z + u * sin + v * cos]);
    }
  }
  const [a, b, c, d, e, f, g, h] = corners;
  // The top paler, as the coping of the walls.
  shapes.quad(e, h, g, f, color, 1.25);
  shapes.quad(a, e, f, b, color);
  shapes.quad(b, f, g, c, color, 0.9);
  shapes.quad(c, g, h, d, color);
  shapes.quad(d, h, e, a, color, 0.9);
}

function tuft(shapes: Shapes, random: Random, x: number, z: number, color: () => Color3) {
  const blades = 7 + Math.floor(random() * 6);
  const size = 0.32 + random() * 0.38;
  for (let i = 0; i < blades; i++) {
    const turn = random() * Math.PI * 2;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const lean = size * (0.15 + random() * 0.55);
    const height = size * (0.6 + random() * 0.6);
    const half = 0.022 + random() * 0.022;
    const foot: Point = [x + cos * 0.05, 0, z + sin * 0.05];
    const [left, right]: Point[] = [[foot[0] - sin * half, 0, foot[2] + cos * half], [foot[0] + sin * half, 0, foot[2] - cos * half]];
    const middle: Point = [foot[0] + cos * lean * 0.35, height * 0.62, foot[2] + sin * lean * 0.35];
    const tip: Point = [foot[0] + cos * lean, height, foot[2] + sin * lean];
    const own = color();
    shapes.triangle(left, right, middle, own, 0.75);
    shapes.triangle([middle[0] - sin * half * 0.8, middle[1] - 0.04, middle[2] + cos * half * 0.8], [middle[0] + sin * half * 0.8, middle[1] - 0.04, middle[2] - cos * half * 0.8], tip, own, 1.2);
  }
}

// A strand of leaves against the wall, wandering a little, thinner towards its end.
function climber(shapes: Shapes, random: Random, dawn: boolean, turn: number, falls: boolean, leaf: () => Color3, flower: () => Color3) {
  const length = 0.8 + random() * 1.9;
  let angle = turn;
  for (let done = 0; done < length; done += 0.1) {
    angle += (random() - 0.5) * 0.006;
    const y = falls ? WALL_TOP - done : 0.1 + done;
    if (y < 0.05 || y > WALL_TOP) break;
    const off = 0.05 + random() * 0.09;
    const at = atWall(dawn, angle + (random() - 0.5) * 0.013, off);
    // Along the wall, and out of it.
    const [sx, sz] = [-at.nz, at.nx];
    const bloom = random() < 0.09;
    const size = bloom ? 0.075 : (0.1 + random() * 0.09) * (1 - (0.45 * done) / length);
    const roll = (random() - 0.5) * 1.6;
    const [across, down] = [Math.cos(roll) * size, Math.sin(roll) * size];
    const point = (u: number, v: number, out: number): Point => [at.x + sx * u + at.nx * out, y + v, at.z + sz * u + at.nz * out];
    const out = 0.05 + random() * 0.05;
    // A pointed leaf folded along its middle.
    const [tip, stem] = [point(down * 1.1, -Math.cos(roll) * size * 1.25, out), point(-down * 0.7, Math.cos(roll) * size * 0.8, 0)];
    const own = bloom ? flower() : leaf();
    shapes.triangle(stem, point(across, down, 0.02), tip, own, 1.12);
    shapes.triangle(stem, tip, point(-across, -down, 0.02), own, 0.82);
  }
}

// A six-sided shard, leaning away from the wall.
function crystal(shapes: Shapes, random: Random, x: number, z: number, nx: number, nz: number, height: number, color: Color3) {
  const radius = height * (0.13 + random() * 0.06);
  const lean = height * (0.05 + random() * 0.35);
  const slide = (random() - 0.5) * height * 0.5;
  const [tx, tz] = [nx * lean - nz * slide, nz * lean + nx * slide];
  const turn = random() * Math.PI;
  const ring = (y: number, share: number, k: number): Point => {
    const a = turn + (k * Math.PI) / 3;
    const along = y / height;
    return [x + tx * along + Math.cos(a) * radius * share, y, z + tz * along + Math.sin(a) * radius * share];
  };
  const tip: Point = [x + tx, height, z + tz];
  const shoulder = height * (0.62 + random() * 0.12);
  for (let k = 0; k < 6; k++) {
    // A shade for each facet: read as cut, whatever the light.
    const light = [1.3, 0.8, 1.05, 0.65, 1.15, 0.75][k];
    shapes.quad(ring(-0.05, 0.8, k), ring(-0.05, 0.8, k + 1), ring(shoulder, 1, k + 1), ring(shoulder, 1, k), color, light);
    shapes.triangle(ring(shoulder, 1, k), ring(shoulder, 1, k + 1), tip, color, light * 1.35);
  }
}
