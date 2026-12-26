import type { Material } from "@babylonjs/core/Materials/material";
import { MultiMaterial } from "@babylonjs/core/Materials/multiMaterial";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";

// Fusion du décor fixe en jeu (portage mobile, 2026-11-30) : chaque modèle de décor différent coûtait un dessin pour la
// scène et un pour la carte d'ombres, même copié 13 fois (une centaine de modèles à l'écran : plus de 300 dessins par
// image, trop pour un téléphone). Les pièces des décors qui ne bougent ni ne changent jamais sont recopiées, à leur
// place, dans un maillage par matériau et par carré de CHUNK mètres : quelques dizaines de dessins, et le tri par
// champ de la caméra garde son effet (un carré hors champ n'est pas dessiné).
// Luminosité de chaque décor (« shade » de l'éditeur, une couleur par copie) : reportée dans les couleurs de sommets.

const CHUNK = 24;

export interface MergeItem {
  // Pièces du décor (copies légères des modèles chargés).
  meshes: AbstractMesh[];
  x: number;
  z: number;
  // Color multiplied to the piece: its brightness times its tint.
  color: [number, number, number];
  castsShadow: boolean;
  // Pieces that must still be hidden on their own once merged (a wall that fades in front of the character, see
  // MapStage.updateOccluders): the name they are hidden by, the same for the pieces of a group.
  tag?: string;
  // Added to where its parts of this material read their picture, across (whole turns: a picture that holds several, see
  // arenaStone.ts).
  shift?: (material: Material) => number;
  // Another color for its parts of this material (those painted in the colors of their camp take no tint).
  colorOf?: (material: Material) => [number, number, number] | undefined;
}

interface Piece {
  source: Mesh;
  world: Matrix;
  // Color multiplied to the piece: its brightness times its tint.
  color: [number, number, number];
  tag?: string;
  shift: number;
}

// A merged piece that can be hidden: where it was (its model and place, for a stand-in), and its box in the world.
export interface HideablePiece {
  source: Mesh;
  world: Matrix;
  color: [number, number, number];
  shift: number;
  min: Vector3;
  max: Vector3;
}

// Pieces of the merged decor hidden on their own: their triangles are folded into degenerate ones (three times the
// same vertex, which draw nothing) and put back. The index buffer is sent again only when one of its pieces changes.
export class HideablePieces {
  readonly pieces = new Map<string, HideablePiece[]>();
  private parts = new Map<string, { mesh: Mesh; start: number; count: number }[]>();
  private indices = new Map<Mesh, { original: Uint32Array; current: Uint32Array; dirty: boolean }>();

  add(tag: string, piece: HideablePiece, mesh: Mesh, original: Uint32Array, start: number, count: number) {
    this.pieces.set(tag, [...(this.pieces.get(tag) ?? []), piece]);
    this.parts.set(tag, [...(this.parts.get(tag) ?? []), { mesh, start, count }]);
    if (!this.indices.has(mesh)) this.indices.set(mesh, { original, current: original.slice(), dirty: false });
  }

  // Frees the JavaScript copy of the vertices of the merged meshes that hold such pieces (the graphics card keeps
  // its own), as MapStage.releaseDecorData does for the others: their indices stay, sent again as pieces hide.
  // Geometry.clearCachedData would empty the indices too, and the next updateIndices would then rebuild the submesh.
  releaseVertices() {
    for (const mesh of this.indices.keys()) {
      for (const kind of mesh.getVerticesDataKinds()) {
        const buffer = (mesh.getVertexBuffer(kind) as unknown as { _buffer?: { _data: unknown } } | null)?._buffer;
        if (buffer) buffer._data = null;
      }
    }
  }

  has(mesh: Mesh): boolean {
    return this.indices.has(mesh);
  }

  setHidden(tag: string, hidden: boolean) {
    for (const { mesh, start, count } of this.parts.get(tag) ?? []) {
      const data = this.indices.get(mesh)!;
      if (hidden) data.current.fill(data.original[start], start, start + count);
      else data.current.set(data.original.subarray(start, start + count), start);
      data.dirty = true;
    }
  }

  // Sends the index buffers changed since the last call.
  flush() {
    for (const [mesh, data] of this.indices) {
      if (!data.dirty) continue;
      data.dirty = false;
      mesh.updateIndices(data.current, 0, true);
    }
  }
}

// Rend les maillages créés ; les pièces fusionnées sont détruites. Les pièces qui ne s'y prêtent pas restent telles
// quelles (squelette, plusieurs matériaux, attributs particuliers).
// chunk: side of the squares the decor is cut into (meters); a small map, all of it in view, needs only one.
export function mergeStaticDecor(
  scene: Scene,
  items: MergeItem[],
  chunk = CHUNK,
): { merged: Mesh[]; casters: Mesh[]; pieces: number; hideable: HideablePieces } {
  const groups = new Map<string, { material: Material; side: number; casts: boolean; pieces: Piece[] }>();
  const done: AbstractMesh[] = [];
  const boxes = new Map<Piece, { min: Vector3; max: Vector3 }>();
  for (const item of items) {
    // Floored as 0 (not -0) when the chunk is endless: one key.
    const cx = Math.floor(item.x / chunk) || 0;
    const cz = Math.floor(item.z / chunk) || 0;
    for (const mesh of item.meshes) {
      const source = mesh instanceof InstancedMesh ? mesh.sourceMesh : null;
      if (!source || !mergeable(source)) continue;
      const material = source.material!;
      const key = `${material.uniqueId}|${source.sideOrientation}|${source.isVerticesDataPresent(VertexBuffer.UVKind) ? 1 : 0}|${item.castsShadow ? 1 : 0}|${cx},${cz}`;
      let group = groups.get(key);
      if (!group) groups.set(key, (group = { material, side: source.sideOrientation, casts: item.castsShadow, pieces: [] }));
      const piece: Piece = { source, world: mesh.computeWorldMatrix(true).clone(), color: item.colorOf?.(material) ?? item.color, tag: item.tag, shift: item.shift?.(material) ?? 0 };
      group.pieces.push(piece);
      if (item.tag) {
        const box = mesh.getBoundingInfo().boundingBox;
        boxes.set(piece, { min: box.minimumWorld.clone(), max: box.maximumWorld.clone() });
      }
      done.push(mesh);
    }
  }
  const merged: Mesh[] = [];
  const casters: Mesh[] = [];
  const hideable = new HideablePieces();
  for (const [key, group] of groups) {
    const { mesh, indices, starts } = buildMesh(scene, `decor-merged-${key}`, group.pieces);
    group.pieces.forEach((piece, i) => {
      if (!piece.tag) return;
      const { min, max } = boxes.get(piece)!;
      const start = starts[i];
      const end = i + 1 < starts.length ? starts[i + 1] : indices.length;
      hideable.add(piece.tag, { source: piece.source, world: piece.world, color: piece.color, shift: piece.shift, min, max }, mesh, indices, start, end - start);
    });
    mesh.material = group.material;
    // Même sens des faces que les pièces d'origine (le miroir de leur matrice est déjà reporté dans les triangles).
    mesh.sideOrientation = group.side;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
    merged.push(mesh);
    if (group.casts) casters.push(mesh);
  }
  for (const mesh of done) mesh.dispose();
  return { merged, casters, pieces: done.length, hideable };
}

function mergeable(source: Mesh): boolean {
  if (!source.material || source.material instanceof MultiMaterial) return false;
  if (source.skeleton || source.morphTargetManager) return false;
  if (source.subMeshes?.length !== 1) return false;
  if (!source.isVerticesDataPresent(VertexBuffer.PositionKind) || !source.isVerticesDataPresent(VertexBuffer.NormalKind)) return false;
  if (!source.getIndices()) return false;
  // Attributs qu'on ne recopie pas : la pièce reste à part.
  for (const kind of [VertexBuffer.TangentKind, VertexBuffer.UV2Kind, VertexBuffer.MatricesIndicesKind]) {
    if (source.isVerticesDataPresent(kind)) return false;
  }
  return true;
}

interface SourceData {
  positions: Float32Array | number[];
  normals: Float32Array | number[];
  uvs: Float32Array | number[] | null;
  colors: Float32Array | number[] | null;
  colorSize: number;
  indices: ArrayLike<number>;
}

// starts: where the triangles of each piece begin in indices.
function buildMesh(scene: Scene, name: string, pieces: Piece[]): { mesh: Mesh; indices: Uint32Array; starts: number[] } {
  const cache = new Map<Mesh, SourceData>();
  const dataOf = (source: Mesh): SourceData => {
    let data = cache.get(source);
    if (!data) {
      const count = source.getTotalVertices();
      const colors = source.getVerticesData(VertexBuffer.ColorKind);
      data = {
        positions: source.getVerticesData(VertexBuffer.PositionKind)!,
        normals: source.getVerticesData(VertexBuffer.NormalKind)!,
        uvs: source.getVerticesData(VertexBuffer.UVKind),
        colors,
        colorSize: colors ? Math.round(colors.length / count) : 0,
        indices: source.getIndices()!,
      };
      cache.set(source, data);
    }
    return data;
  };
  let vertexCount = 0;
  let indexCount = 0;
  for (const piece of pieces) {
    const data = dataOf(piece.source);
    vertexCount += data.positions.length / 3;
    indexCount += data.indices.length;
  }
  const hasUv = pieces.length > 0 && !!dataOf(pieces[0].source).uvs;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = hasUv ? new Float32Array(vertexCount * 2) : null;
  const colors = new Float32Array(vertexCount * 4);
  const indices = new Uint32Array(indexCount);
  const point = new Vector3();
  const normal = new Vector3();
  const normalMatrix = new Matrix();
  let v = 0;
  let k = 0;
  const starts: number[] = [];
  for (const { source, world, color, shift } of pieces) {
    starts.push(k);
    const data = dataOf(source);
    const count = data.positions.length / 3;
    world.invertToRef(normalMatrix);
    normalMatrix.transposeToRef(normalMatrix);
    for (let i = 0; i < count; i++) {
      Vector3.TransformCoordinatesFromFloatsToRef(data.positions[i * 3], data.positions[i * 3 + 1], data.positions[i * 3 + 2], world, point);
      positions[(v + i) * 3] = point.x;
      positions[(v + i) * 3 + 1] = point.y;
      positions[(v + i) * 3 + 2] = point.z;
      Vector3.TransformNormalFromFloatsToRef(data.normals[i * 3], data.normals[i * 3 + 1], data.normals[i * 3 + 2], normalMatrix, normal);
      normal.normalize();
      normals[(v + i) * 3] = normal.x;
      normals[(v + i) * 3 + 1] = normal.y;
      normals[(v + i) * 3 + 2] = normal.z;
      if (uvs && data.uvs) {
        uvs[(v + i) * 2] = data.uvs[i * 2] + shift;
        uvs[(v + i) * 2 + 1] = data.uvs[i * 2 + 1];
      }
      const c = data.colors;
      const size = data.colorSize;
      colors[(v + i) * 4] = (c ? c[i * size] : 1) * color[0];
      colors[(v + i) * 4 + 1] = (c ? c[i * size + 1] : 1) * color[1];
      colors[(v + i) * 4 + 2] = (c ? c[i * size + 2] : 1) * color[2];
      colors[(v + i) * 4 + 3] = c && size === 4 ? c[i * size + 3] : 1;
    }
    // Copie en miroir (déterminant négatif, comme la racine des modèles glTF) : le moteur inversait le sens des faces
    // au dessin ; une fois les sommets recopiés à leur place, c'est l'ordre des sommets de chaque triangle qui change.
    const mirrored = world.determinant() < 0;
    const src = data.indices;
    for (let t = 0; t < src.length; t += 3) {
      indices[k + t] = v + src[t];
      indices[k + t + 1] = v + (mirrored ? src[t + 2] : src[t + 1]);
      indices[k + t + 2] = v + (mirrored ? src[t + 1] : src[t + 2]);
    }
    v += count;
    k += src.length;
  }
  const vertexData = new VertexData();
  vertexData.positions = positions;
  vertexData.normals = normals;
  if (uvs) vertexData.uvs = uvs;
  vertexData.colors = colors;
  vertexData.indices = indices;
  const mesh = new Mesh(name, scene);
  vertexData.applyToMesh(mesh, false);
  // A mesh with pieces hidden on their own gets an index buffer that can be sent again (see HideablePieces); its
  // vertices stay fixed.
  if (pieces.some((piece) => piece.tag)) mesh.setIndices(indices, null, true);
  mesh.hasVertexAlpha = false;
  return { mesh, indices, starts };
}
