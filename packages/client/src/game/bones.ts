import type { Matrix } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";

// Brings the world matrices of a node and its ancestors up to date, from the top (a parent's cached one may hold an
// older pose), and gives the node's.
export function refreshWorld(node: TransformNode): Matrix {
  const parent = node.parent as TransformNode | null;
  if (parent) refreshWorld(parent);
  return node.computeWorldMatrix(true);
}
