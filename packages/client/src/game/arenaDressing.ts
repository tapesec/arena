import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import { seededRandom } from "./seededRandom";

// What time left at the foot of the walls of the sky arena (2026-12-25): fallen stones all round; dry grass and ivy in
// flower on the half of Dawn, crystals and dark creepers on that of Dusk. Organic or sharp shapes against the dressed
// stone, all of it within reach of the walls, low and without collision: the fight has the sand to itself. Built here,
// in two meshes (two draws), rather than modelled: nothing to download.

// Inner face of the track wall, from the middle line of the stadium, and the stretch of the latter (m).
const WALL = 18;
const STRETCH = 3.75;
const WALL_TOP = 2.9;

type Point = [number, number, number];
type Random = () => number;

const STONE_DAWN = ["#b9a88f", "#a8967e", "#c7b79c"];
const STONE_DUSK = ["#7d7a9c", "#6c6a8c", "#8d8aa8"];
const GRASS = ["#b9a24a", "#9c9a46", "#cdb45c", "#86913f"];
const IVY = ["#6f8a3a", "#5d7a35", "#839a45"];
const FLOWERS = ["#ffd35a", "#fff0b8"];
const CREEPER = ["#5266a8", "#465a98", "#6f68b8"];
const BUDS = ["#8fd0ff", "#b79bff"];
const CRYSTAL = ["#7d5cff", "#9a7bff", "#5f7dff"];

// Triangles gathered with their colors, flat shaded.
class Shapes {
  private positions: number[] = [];
  private colors: number[] = [];

  triangle(a: Point, b: Point, c: Point, color: Color3, light = 1) {
    this.positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.colors.push(color.r * light, color.g * light, color.b * light, 1);
  }

  quad(a: Point, b: Point, c: Point, d: Point, color: Color3, light = 1) {
    this.triangle(a, b, c, color, light);
    this.triangle(a, c, d, color, light);
  }

  mesh(name: string, scene: Scene): Mesh {
    const data = new VertexData();
    data.positions = this.positions;
    data.colors = this.colors;
    data.indices = this.positions.map((_, i) => i).slice(0, this.positions.length / 3);
    data.normals = [];
    VertexData.ComputeNormals(data.positions, data.indices, data.normals);
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    return mesh;
  }
}

// A place at the foot of the wall: the point `off` metres in front of it, and the unit vector towards the sand. turn: the
// angle around the half circle of its camp, from one side gate (0) to the other (π).
function atWall(dawn: boolean, turn: number, off: number) {
  const side = dawn ? 1 : -1;
  const x = Math.cos(turn);
  const z = Math.sin(turn) * side;
  return { x: x * (WALL - off), z: z * (WALL - off) + STRETCH * side, nx: -x, nz: -z };
}

// The pens open in the middle of each half circle: nothing there.
const clear = (turn: number) => Math.abs(turn - Math.PI / 2) > 0.34;
// Where plants climb: between the drapes hung on the wall (at 0.314, 0.655 and 0.995 from each side gate), not in every
// gap, so that they do not read as a pattern.
const PLANTS = [0.17, 0.485, 1.115, Math.PI - 0.825, Math.PI - 0.485, Math.PI - 1.13];

export function createArenaDressing(scene: Scene): { meshes: Mesh[]; dispose(): void } {
  const random = seededRandom(29);
  const matte = new Shapes();
  const glowing = new Shapes();
  // (Vertex colors are read as linear ones.)
  const colors = new Map<string, Color3>();
  const color = (list: string[]) => {
    const hex = list[Math.floor(random() * list.length)];
    if (!colors.has(hex)) colors.set(hex, Color3.FromHexString(hex).toLinearSpace());
    return colors.get(hex)!;
  };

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
    for (const turn of PLANTS) {
      const falls = random() < 0.6;
      for (let strand = 0; strand < 7; strand++) {
        climber(matte, random, dawn, turn + (strand - 3) * 0.017 + (random() - 0.5) * 0.012, falls, () => color(dawn ? IVY : CREEPER), () => color(dawn ? FLOWERS : BUDS));
      }
    }
    if (dawn) {
      for (const turn of spots(random, 20, 0.02)) {
        const tufts = 2 + Math.floor(random() * 4);
        for (let i = 0; i < tufts; i++) {
          const at = atWall(true, turn + (random() - 0.5) * 0.09, 0.15 + random() * random() * 1.5);
          tuft(matte, random, at.x, at.z, () => color(GRASS));
        }
      }
    } else {
      for (const turn of spots(random, 9, 0.05)) {
        const shards = 4 + Math.floor(random() * 4);
        for (let i = 0; i < shards; i++) {
          const at = atWall(false, turn + (random() - 0.5) * 0.07, 0.2 + random() * 0.65);
          const height = i === 0 ? 0.95 + random() * 0.45 : 0.25 + random() * 0.5;
          crystal(glowing, random, at.x, at.z, at.nx, at.nz, height, color(CRYSTAL));
        }
      }
    }
  }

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
  const plain = matte.mesh("arena-dressing", scene);
  plain.material = leaves;
  const shining = glowing.mesh("arena-crystals", scene);
  shining.material = crystals;
  return {
    meshes: [plain, shining],
    dispose() {
      for (const mesh of [plain, shining]) mesh.dispose(false, true);
    },
  };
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
  // Faces wound outwards; the top paler, as the coping of the walls.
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
    shapes.quad(ring(-0.05, 0.8, k), ring(shoulder, 1, k), ring(shoulder, 1, k + 1), ring(-0.05, 0.8, k + 1), color, light);
    shapes.triangle(ring(shoulder, 1, k), tip, ring(shoulder, 1, k + 1), color, light * 1.35);
  }
}
