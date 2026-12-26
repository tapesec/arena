import { arenaPicture } from "../pictures";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

// The drapes of the track wall that face the camera of the 3v3 arena, painted by hand (2026-12-25): one picture for the
// six, made by scripts/paint-arena-drapes.py, on a cloth with real folds. They take the place of the model of the kit, in
// its anchor: the editor moves them as any decor, and they fade with their wall. The six across, seen from
// behind, keep the plain model.
const PICTURE_URL = arenaPicture("arenaDrapes");

// Their decors on the map, in the order of the picture: Dawn then Dusk, from the starting pen to the side gate.
export const PAINTED_DRAPES = ["a284", "a285", "a286", "a290", "a291", "a292"];

// Sizes of one of them in the picture (m), those of the script; the decors are set on the map at 1.5 times their size.
const WIDE = 1.2;
const TOP = -0.8;
const BOTTOM = 3.1;
const SCALE = 1.5;
// What the mesh covers: the cloth ends inside, cut out by the picture.
const HALF = 0.55;
const COLUMNS = 14;
// (BEND: past the lip of the coping, which would show through a cloth that fell before it.)
const BEND = -0.02;
const ROWS = [-0.79, -0.4, -0.06, BEND, 0, ...Array.from({ length: 12 }, (_, i) => ((i + 1) / 12) * 3.06)];

export interface ArenaDrapes {
  // Hangs one of the six (its rank) under its anchor.
  hang(rank: number, anchor: TransformNode): void;
  dispose(): void;
}

export function createArenaDrapes(scene: Scene): ArenaDrapes {
  const picture = new Texture(PICTURE_URL, scene, false, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  picture.wrapU = picture.wrapV = Texture.CLAMP_ADDRESSMODE;
  picture.anisotropicFilteringLevel = 4;
  picture.hasAlpha = true;
  const material = new PBRMaterial("arena-drapes", scene);
  material.albedoTexture = picture;
  material.useAlphaFromAlbedoTexture = true;
  material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  material.alphaCutOff = 0.5;
  material.metallic = 0;
  material.roughness = 1;
  // (Its back is against the wall.)
  material.backFaceCulling = false;
  const models = new Map<number, Mesh>();
  const modelOf = (rank: number) => {
    let model = models.get(rank);
    if (!model) {
      model = new Mesh(`arena-drape-${rank}`, scene);
      cloth(rank).applyToMesh(model);
      model.material = material;
      model.receiveShadows = true;
      model.setEnabled(false);
      models.set(rank, model);
    }
    return model;
  };
  return {
    hang(rank, anchor) {
      modelOf(rank).createInstance(`arena-drape-${rank}`).parent = anchor;
    },
    dispose() {
      for (const model of models.values()) model.dispose();
      material.dispose();
      picture.dispose();
    },
  };
}

// Laid on the top of the wall, bent over its edge, then falling: x across, y up, z towards the sand (the axes of the anchor).
function cloth(rank: number): VertexData {
  const data = new VertexData();
  const [positions, uvs, indices]: number[][] = [[], [], []];
  for (const down of ROWS) {
    for (let i = 0; i <= COLUMNS; i++) {
      const across = (i / COLUMNS) * 2 * HALF - HALF;
      const fall = Math.max(0, down / 3);
      // The long folds of the picture.
      const seed = rank + 1;
      const fold = Math.sin(2 * Math.PI * (2.5 * (across / 1.08 + 0.5) + 0.13 * Math.sin(2.2 * fall + seed)) + 1.7 * seed);
      const out = down === BEND ? 0.128 : down < 0 ? 0.1 + down : 0.14 + 0.05 * fall * (1 + fold) + 0.03 * Math.sin(Math.min(1, fall) * Math.PI);
      // (Seen from the sand, the left of the picture is on the side of +x.)
      positions.push(-across / SCALE, (down < 0 ? 0.021 : -0.042 - down) / SCALE, out / SCALE);
      uvs.push((rank + across / WIDE + 0.5) / PAINTED_DRAPES.length, (down - TOP) / (BOTTOM - TOP));
    }
  }
  const across = COLUMNS + 1;
  for (let j = 0; j + 1 < ROWS.length; j++) {
    for (let i = 0; i < COLUMNS; i++) {
      const at = j * across + i;
      indices.push(at, at + 1, at + across, at + 1, at + across + 1, at + across);
    }
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  // Whichever way the triangles turn: up on the wall, towards the sand below.
  for (let i = 0; i < normals.length; i += 3) {
    if (normals[i + 1] + normals[i + 2] < 0) for (let k = 0; k < 3; k++) normals[i + k] *= -1;
  }
  Object.assign(data, { positions, uvs, indices, normals });
  return data;
}
