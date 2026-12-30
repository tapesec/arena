import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinderVertexData } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphereVertexData } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorusVertexData } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";

// Small objects built in code: a few plain shapes in one mesh, a color each (vertex colors).

export interface Piece {
  // ball (default) and tube fill a box of 1 m; a cone points up, its base below; a ring lies flat, 1 m across.
  shape?: "ball" | "cone" | "tube" | "ring";
  // Its center, its size (m), its turn about x, y, z (radians).
  at: [number, number, number];
  size: [number, number, number];
  turn?: [number, number, number];
  hex: string;
}

const SHAPES = {
  ball: () => CreateSphereVertexData({ diameter: 1, segments: 6 }),
  cone: () => CreateCylinderVertexData({ height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 14 }),
  tube: () => CreateCylinderVertexData({ height: 1, diameter: 1, tessellation: 18 }),
  ring: () => CreateTorusVertexData({ diameter: 0.9, thickness: 0.1, tessellation: 28 }),
};

export function roundPieces(pieces: Piece[]): VertexData {
  const all = { positions: [] as number[], normals: [] as number[], colors: [] as number[], indices: [] as number[] };
  const made = new Map<string, VertexData>();
  const [p, n] = [new Vector3(), new Vector3()];
  for (const { shape = "ball", at, size, hex, turn = [0, 0, 0] } of pieces) {
    let data = made.get(shape);
    if (!data) made.set(shape, (data = SHAPES[shape]()));
    const color = Color3.FromHexString(hex);
    const rotation = Quaternion.RotationYawPitchRoll(turn[1], turn[0], turn[2]);
    const placed = Matrix.Compose(new Vector3(...size), rotation, new Vector3(...at));
    const turned = Matrix.Compose(new Vector3(1 / size[0], 1 / size[1], 1 / size[2]), rotation, Vector3.Zero());
    const first = all.positions.length / 3;
    const { positions, normals, indices } = data;
    for (let i = 0; i < positions!.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(positions![i], positions![i + 1], positions![i + 2], placed, p);
      Vector3.TransformNormalFromFloatsToRef(normals![i], normals![i + 1], normals![i + 2], turned, n);
      n.normalize();
      all.positions.push(p.x, p.y, p.z);
      all.normals.push(n.x, n.y, n.z);
      all.colors.push(color.r, color.g, color.b, 1);
    }
    for (const index of indices!) all.indices.push(first + index);
  }
  return Object.assign(new VertexData(), all);
}
