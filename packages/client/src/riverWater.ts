// Rivière en profondeur : l'eau peinte (couche « flat-water ») devient un lit creusé sous une vraie surface d'eau.
// Sur la grille du relief (un point par mètre) :
// - la surface de l'eau prolonge le sol des berges (moyenne des berges voisines, étalée sur l'eau) ;
// - la profondeur va de 12 cm au premier mètre d'eau (chevilles) à MAX_DEPTH (genoux) à partir de 3,5 m du bord, en
//   pente douce (une berge abrupte se voyait en dents de scie à travers l'eau, la grille ne faisant qu'un mètre) ;
// - « creuser le lit » abaisse le sol sous l'eau à surface - profondeur (jamais plus haut qu'avant : refaire ne creuse
//   pas davantage, et une eau repeinte se creuse à son tour).
// Sans 3D : testé par riverWater.test.ts.

export const MAX_DEPTH = 0.55;
const EDGE_DEPTH = 0.12;
// Distance au bord (m) à partir de laquelle la profondeur est pleine.
const FULL_DEPTH_AT = 3.5;

export interface RiverField {
  side: number;
  // Point d'eau (1) ou de terre (0).
  water: Uint8Array;
  // Hauteur de la surface de l'eau (m ; sur la terre : le sol).
  surface: Float32Array;
  // Profondeur voulue (m ; 0 sur la terre).
  depth: Float32Array;
  // Distance au bord le plus proche (m, en pas de la grille ; 0 sur la terre).
  distance: Float32Array;
  // Point de terre le plus proche (indice ; lui-même sur la terre ; -1 : aucun).
  nearestLand: Int32Array;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// « heights » : grille du relief (side × side points, side = taille + 1) ; « isWater(ix, iz) » : eau en ce point.
export function riverField(heights: Float32Array, side: number, isWater: (ix: number, iz: number) => boolean, maxDepth = MAX_DEPTH): RiverField {
  const count = side * side;
  const water = new Uint8Array(count);
  for (let iz = 0; iz < side; iz++) for (let ix = 0; ix < side; ix++) if (isWater(ix, iz)) water[iz * side + ix] = 1;

  // Distance au bord et point de terre le plus proche : parcours en largeur depuis toute la terre (8 voisins, pas de
  // 1 m ou de √2 m).
  const distance = new Float32Array(count).fill(Infinity);
  const nearestLand = new Int32Array(count).fill(-1);
  let queue: number[] = [];
  for (let i = 0; i < count; i++) {
    if (water[i]) continue;
    distance[i] = 0;
    nearestLand[i] = i;
    queue.push(i);
  }
  // Quelques passes suffisent pour une distance à √2 près (la largeur d'une rivière se compte en mètres).
  while (queue.length) {
    const next: number[] = [];
    for (const i of queue) {
      const ix = i % side;
      const iz = (i / side) | 0;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const nx = ix + dx;
          const nz = iz + dz;
          if (nx < 0 || nz < 0 || nx >= side || nz >= side) continue;
          const j = nz * side + nx;
          const d = distance[i] + (dx && dz ? Math.SQRT2 : 1);
          if (d < distance[j] - 1e-6) {
            distance[j] = d;
            nearestLand[j] = nearestLand[i];
            next.push(j);
          }
        }
    }
    queue = next;
  }

  const depth = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    if (!water[i]) continue;
    const d = Number.isFinite(distance[i]) ? distance[i] : FULL_DEPTH_AT;
    depth[i] = EDGE_DEPTH + (maxDepth - EDGE_DEPTH) * smoothstep(1, FULL_DEPTH_AT, d);
  }

  // Surface : la terre garde son sol ; l'eau part du sol de la berge la plus proche, puis est lissée (moyenne des
  // voisins) pour qu'elle ne fasse pas de marches entre deux berges de hauteurs différentes.
  const surface = new Float32Array(count);
  for (let i = 0; i < count; i++) surface[i] = water[i] && nearestLand[i] >= 0 ? heights[nearestLand[i]] : heights[i];
  const scratch = new Float32Array(count);
  for (let pass = 0; pass < 60; pass++) {
    scratch.set(surface);
    for (let i = 0; i < count; i++) {
      if (!water[i]) continue;
      const ix = i % side;
      const iz = (i / side) | 0;
      let sum = 0;
      let n = 0;
      if (ix > 0) (sum += scratch[i - 1]), n++;
      if (ix < side - 1) (sum += scratch[i + 1]), n++;
      if (iz > 0) (sum += scratch[i - side]), n++;
      if (iz < side - 1) (sum += scratch[i + side]), n++;
      surface[i] = sum / n;
    }
  }
  return { side, water, surface, depth, distance, nearestLand };
}

// Lit creusé : chaque point d'eau descend à surface - profondeur s'il est plus haut. Renvoie le nombre de points
// abaissés (« heights » est modifié).
export function digRiverBed(heights: Float32Array, field: RiverField): number {
  let changed = 0;
  for (let i = 0; i < heights.length; i++) {
    if (!field.water[i]) continue;
    const bed = field.surface[i] - field.depth[i];
    if (heights[i] > bed + 1e-3) {
      heights[i] = bed;
      changed++;
    }
  }
  return changed;
}
