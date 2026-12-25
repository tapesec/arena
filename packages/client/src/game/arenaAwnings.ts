import { Constants } from "@babylonjs/core/Engines/constants";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

// The awnings over the stands of the 3v3 arena and what holds them (gallows, crossbeams, spikes), painted by hand
// (2026-12-25): one picture for all, made by scripts/paint-arena-awnings.py, so one draw once merged with the decor. They
// take the place of the plain models of the kit, piece for piece and at the same sizes (see "awning" in
// scripts/build-arena-kit.py), in the anchors of the map: the editor moves them as any decor.
const PICTURE_URL = new URL("./arenaAwnings.webp", import.meta.url).href;
const PICTURE = 1024;

// (Also the name that lets the near ones dissolve, see NEAR_CUT in halfLight.ts.)
export const AWNING_MATERIAL = "arena-awnings";

// Half the width of a cloth, how far it reaches and how far it comes down (sizes of the kit; the map sets them at 1.5).
const HALF = 15.7 * Math.sin(Math.PI / 24) - 0.12;
const REACH = 2;
const FALL = 1.115;
// The gallows: height of the post, length of the arm.
const POST = 2.67;
const ARM = 0.97;

// Places in the picture, in its pixels: x, y, width, height.
type Area = [number, number, number, number];
const CLOTHS = ["Toile_Blanche", "Toile_Or", "Toile_Violette", "Toile_Bleue"];
const SPIKES = ["Pointe_Or", "Pointe_Argent"];
const IRON: Area = [302, 878, 92, 140];
const ROPE: Area = [406, 878, 92, 140];
const WOOD_LENGTH = 3.6;

// Multiplied to the picture: the stands are graded darker and duller than the sand (see STANDS in halfLight.ts), what
// crowns them must still shine.
type Shade = [number, number, number];
const ABOVE: Shade = [1.5, 1.45, 1.4];
const UNDER: Shade = [0.7, 0.58, 0.8];
const SHINE: Shade[] = [[1.9, 1.6, 1.1], [1.6, 1.6, 1.7]];

// Name of the piece in the kit, without its folder.
const pieceOf = (asset: string) => /^arena-kit\/(.+)$/.exec(asset)?.[1] ?? "";
export const isPaintedAwning = (asset: string) => [...CLOTHS, ...SPIKES, "Potence", "Barre_Auvent"].includes(pieceOf(asset));

export interface ArenaAwnings {
  // Hangs the painted piece that stands for this decor under its anchor.
  hang(asset: string, anchor: TransformNode): void;
  dispose(): void;
}

export function createArenaAwnings(scene: Scene): ArenaAwnings {
  const picture = new Texture(PICTURE_URL, scene, false, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  picture.wrapU = picture.wrapV = Texture.CLAMP_ADDRESSMODE;
  picture.anisotropicFilteringLevel = 4;
  const material = new PBRMaterial(AWNING_MATERIAL, scene);
  material.albedoTexture = picture;
  material.metallic = 0;
  material.roughness = 1;
  const models = new Map<string, Mesh>();
  const modelOf = (piece: string) => {
    let model = models.get(piece);
    if (!model) {
      model = new Mesh(`arena-awning-${piece}`, scene);
      build(piece).toData().applyToMesh(model);
      model.material = material;
      model.receiveShadows = true;
      model.setEnabled(false);
      models.set(piece, model);
    }
    return model;
  };
  return {
    hang(asset, anchor) {
      const piece = pieceOf(asset);
      modelOf(piece).createInstance(`arena-awning-${piece}`).parent = anchor;
    },
    dispose() {
      for (const model of models.values()) model.dispose();
      material.dispose();
      picture.dispose();
    },
  };
}

function build(piece: string): Faces {
  const faces = new Faces();
  if (CLOTHS.includes(piece)) cloth(faces, CLOTHS.indexOf(piece));
  else if (SPIKES.includes(piece)) spike(faces, SPIKES.indexOf(piece));
  else if (piece === "Potence") gallows(faces);
  else crossbeam(faces);
  return faces;
}

interface Corner {
  at: Vector3;
  // In the picture, in its pixels.
  u: number;
  v: number;
  normal?: Vector3;
}

// Triangles seen from one side. Axes of the anchor: y up, z towards the sand.
class Faces {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private colors: number[] = [];

  // A flat face, or one with a normal at each corner, that looks towards out; shade: multiplied to the picture.
  face(corners: Corner[], out: Vector3, shade: Shade = [1, 1, 1]) {
    for (let i = 1; i + 1 < corners.length; i++) {
      let [a, b, c] = [corners[0], corners[i], corners[i + 1]];
      // (The engine shows the side this product points to.)
      let flat = Vector3.Cross(a.at.subtract(b.at), c.at.subtract(b.at));
      if (flat.lengthSquared() < 1e-12) continue;
      if (Vector3.Dot(flat, out) < 0) {
        [b, c] = [c, b];
        flat = flat.negate();
      }
      flat.normalize();
      for (const { at, u, v, normal } of [a, b, c]) {
        this.positions.push(at.x, at.y, at.z);
        const n = normal ?? flat;
        const side = Vector3.Dot(n, flat) < 0 ? -1 : 1;
        this.normals.push(n.x * side, n.y * side, n.z * side);
        this.uvs.push(u / PICTURE, v / PICTURE);
        this.colors.push(...shade, 1);
      }
    }
  }

  toData(): VertexData {
    const data = new VertexData();
    data.positions = this.positions;
    data.normals = this.normals;
    data.uvs = this.uvs;
    data.colors = this.colors;
    data.indices = Array.from({ length: this.positions.length / 3 }, (_, i) => i);
    return data;
  }
}

// How far the valance comes down: four scallops (the script paints its cord along the same line).
const drop = (u: number) => 0.16 + 0.26 * Math.abs(Math.sin(4 * Math.PI * u)) ** 0.7;

// From the stone down to the crossbeam, slack in its middle, and its valance; seen from above and, in its own shade, from below.
function cloth(faces: Faces, rank: number) {
  const [left, top] = [512 * (rank % 2) + 6, 400 * Math.floor(rank / 2) + 6];
  const at = (u: number, v: number) => {
    const slack = Math.sin(Math.PI * v) * (0.14 + 0.5 * Math.max(0, Math.sin(Math.PI * u)) ** 1.5);
    const fold = 0.018 * Math.sin(Math.PI * v) * Math.sin(u * 2 * Math.PI * 5 + rank);
    // (Seen from the sand, the left of the picture is on the side of +x.)
    return new Vector3((1 - 2 * u) * HALF, -FALL * v - slack + fold, REACH * v);
  };
  const corner = (u: number, v: number): Corner => {
    const e = 0.01;
    const normal = Vector3.Cross(at(u + e, v).subtract(at(u - e, v)), at(u, v + e).subtract(at(u, v - e))).normalize();
    return { at: at(u, v), u: left + u * 500, v: top + v * 328, normal };
  };
  const up = new Vector3(0, 1, 0.3);
  const front = new Vector3(0, 0, 1);
  const [columns, rows] = [14, 8];
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows; j++) {
      const [u0, u1, v0, v1] = [i / columns, (i + 1) / columns, j / rows, (j + 1) / rows];
      const quad = [corner(u0, v0), corner(u1, v0), corner(u1, v1), corner(u0, v1)];
      faces.face(quad, up, ABOVE);
      faces.face(quad, up.negate(), UNDER);
    }
  }
  const steps = 32;
  const hem = (u: number, low: boolean): Corner => {
    const down = low ? drop(u) : 0;
    const wave = low ? 0.03 + 0.025 * Math.sin(u * 2 * Math.PI * 8) : 0;
    return { at: at(u, 1).add(new Vector3(0, -down, wave)), u: left + u * 500, v: top + 329 + (down / 0.42) * 59 };
  };
  for (let i = 0; i < steps; i++) {
    const [u0, u1] = [i / steps, (i + 1) / steps];
    const quad = [hem(u0, false), hem(u1, false), hem(u1, true), hem(u0, true)];
    faces.face(quad, front, ABOVE);
    faces.face(quad, front.negate(), UNDER);
  }
}

// From the foot up: half its width across the corners, height, and where that is in the picture (from the top of its area).
const SPIKE: [number, number, number][] = [
  [0.105, 0, 142],
  [0.105, 0.07, 126],
  [0.05, 0.1, 120],
  [0.05, 0.19, 119],
  [0.095, 0.2, 118],
  [0.095, 0.26, 105],
  [0.05, 0.28, 104],
  [0.05, 0.35, 90],
  [0.125, 0.36, 89],
  [0.125, 0.42, 75],
  [0.045, 0.45, 68],
  [0.135, 0.6, 46],
  [0, 1.02, 2],
];

function spike(faces: Faces, metal: number) {
  const around = (i: number, r: number, y: number) => new Vector3(Math.sin((i * Math.PI) / 2) * r, y, Math.cos((i * Math.PI) / 2) * r);
  for (let i = 0; i < 4; i++) {
    const x = 4 + 72 * (2 * metal + (i % 2));
    const out = around(i + 0.5, 1, 0);
    for (let k = 0; k + 1 < SPIKE.length; k++) {
      const [[r0, y0, v0], [r1, y1, v1]] = [SPIKE[k], SPIKE[k + 1]];
      // (A ledge looks up or down more than out.)
      const look = out.scale(y1 - y0 + 1e-3).add(new Vector3(0, r0 - r1, 0));
      const quad = [
        { at: around(i, r0, y0), u: x + 2, v: 876 + v0 },
        { at: around(i + 1, r0, y0), u: x + 62, v: 876 + v0 },
        { at: around(i + 1, r1, y1), u: r1 ? x + 62 : x + 32, v: 876 + v1 },
        { at: around(i, r1, y1), u: r1 ? x + 2 : x + 32, v: 876 + v1 },
      ];
      faces.face(quad, look, SHINE[metal]);
    }
  }
}

// A squared length of something between two points of the plane across the rows, or along x. area: a patch of the
// picture stretched over each side; none: wood, its grain along the length. ends: whether they are seen.
function bar(faces: Faces, from: Vector3, to: Vector3, wide: number, tall: number, area?: Area, ends = true) {
  const along = to.subtract(from);
  const length = along.length();
  along.normalize();
  const across = Math.abs(along.x) > 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
  const up = Vector3.Cross(along, across).normalize();
  const point = (end: Vector3, a: number, b: number) => end.add(across.scale((a * wide) / 2)).add(up.scale((b * tall) / 2));
  const turns: [number, number][] = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
  const patch = area ?? IRON;
  turns.forEach(([a0, b0], i) => {
    const [a1, b1] = turns[(i + 1) % 4];
    const out = across.scale(a0 + a1).add(up.scale(b0 + b1));
    // Another part of the plank on each side.
    const start = 8 + ((i * 0.29) % 1) * (1008 - Math.min(1, length / WOOD_LENGTH) * 1008);
    const uv = (end: number, edge: number): [number, number] =>
      area ? [area[0] + edge * area[2], area[1] + end * area[3]] : [start + end * Math.min(1, length / WOOD_LENGTH) * 1008, 803 + edge * 66];
    const make = (end: Vector3, e: number, a: number, b: number, edge: number): Corner => {
      const [u, v] = uv(e, edge);
      return { at: point(end, a, b), u, v };
    };
    faces.face([make(from, 0, a0, b0, 0), make(to, 1, a0, b0, 0), make(to, 1, a1, b1, 1), make(from, 0, a1, b1, 1)], out);
  });
  if (!ends) return;
  for (const [end, out] of [[from, along.negate()], [to, along]] as const) {
    faces.face(turns.map(([a, b]) => ({ at: point(end, a, b), u: patch[0] + ((a + 1) / 2) * patch[2], v: patch[1] + ((b + 1) / 2) * patch[2] })), out);
  }
}

// A post on the top row, an arm that reaches over the seats, a brace under it; iron at the foot and the head, rope at the joints.
function gallows(faces: Faces) {
  const p = (y: number, z: number) => new Vector3(0, y, z);
  bar(faces, p(0, 0), p(POST, 0), 0.16, 0.16, undefined, false);
  bar(faces, p(0, 0), p(0.16, 0), 0.19, 0.19, IRON);
  bar(faces, p(POST, 0), p(POST + 0.08, 0), 0.2, 0.2, IRON);
  bar(faces, p(POST - 0.08, 0), p(POST - 0.09, ARM), 0.13, 0.13);
  bar(faces, p(POST - 1, 0), p(POST - 0.13, ARM - 0.35), 0.1, 0.1, undefined, false);
  bar(faces, p(POST - 1.12, 0), p(POST - 0.86, 0), 0.185, 0.185, ROPE);
  bar(faces, p(POST - 0.086, ARM - 0.5), p(POST - 0.088, ARM - 0.32), 0.155, 0.155, ROPE);
}

function crossbeam(faces: Faces) {
  const p = (x: number) => new Vector3(x, 0, 0);
  const end = HALF + 0.15;
  bar(faces, p(-end), p(end), 0.12, 0.12, undefined, false);
  for (const side of [-1, 1]) {
    bar(faces, p(side * (end - 0.04)), p(side * (end + 0.04)), 0.16, 0.16, IRON);
    bar(faces, p(side * (HALF - 0.32)), p(side * (HALF - 0.12)), 0.13, 0.13, ROPE);
  }
}
