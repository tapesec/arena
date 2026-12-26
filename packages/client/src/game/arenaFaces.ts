import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";

// What the painted pieces of the 3v3 arena are built with (see arenaAwnings.ts, arenaCarvings.ts).

// A place in a picture, in its pixels: x, y, width, height.
export type Area = [number, number, number, number];
// Multiplied to the picture; above 1, brighter than painted.
export type Shade = [number, number, number];

export interface Corner {
  at: Vector3;
  // In the picture, in its pixels.
  u: number;
  v: number;
  normal?: Vector3;
}

// Triangles seen from one side. Axes of the anchor: y up, z towards the sand.
export class Faces {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private colors: number[] = [];

  // Size of the picture.
  constructor(
    private wide: number,
    private tall: number,
  ) {}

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
        this.uvs.push(u / this.wide, v / this.tall);
        this.colors.push(...shade, 1);
      }
    }
  }

  get empty() {
    return !this.positions.length;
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
