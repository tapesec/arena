// Modelage du relief de la carte (onglet Carte, mode « Relief ») : la grille des hauteurs (un point par mètre, voir
// GameMap.heights) modifiée au pinceau, en continu tant que le clic est maintenu. Sans 3D : testé par
// terrainSculpt.test.ts.

type SculptMode = "raise" | "lower" | "flatten" | "smooth";

export interface SculptBrush {
  mode: SculptMode;
  // Rayon (m).
  radius: number;
  // Part du rayon à pleine force (1 : bord net ; 0 : fondu depuis le centre).
  hardness: number;
  // Force (0 à 1).
  strength: number;
}

// Rectangle de points de la grille [x0, x1[ × [z0, z1[.
export interface HeightRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

// Union de deux rectangles (null : vide).
export function unionRect(a: HeightRect | null, b: HeightRect | null): HeightRect | null {
  if (!a) return b;
  if (!b) return a;
  return { x0: Math.min(a.x0, b.x0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), z1: Math.max(a.z1, b.z1) };
}

// Un geste annulable sur le relief : les hauteurs du rectangle avant et après.
export interface HeightPatch {
  rect: HeightRect;
  before: Float32Array;
  after: Float32Array;
}

// Vitesses à pleine force, au centre du pinceau : monter ou creuser (m/s), aplanir et adoucir (part de l'écart rattrapée
// par seconde).
export const RAISE_SPEED = 3;
const FLATTEN_RATE = 6;
const SMOOTH_RATE = 6;
// Hauteurs permises (m).
const MIN_HEIGHT = -20;
export const MAX_HEIGHT = 40;

export class HeightGrid {
  readonly side: number;
  readonly half: number;
  // Hauteurs (m), partagées avec MapGrids.heights.
  readonly heights: Float32Array;

  constructor(size: number, heights: Float32Array) {
    this.side = size + 1;
    this.half = size / 2;
    if (heights.length !== this.side * this.side) throw new Error("relief : taille de grille inattendue");
    this.heights = heights;
  }

  heightAt(ix: number, iz: number): number {
    return this.heights[iz * this.side + ix];
  }

  // Un pas du pinceau centré en (x, z), pendant dt secondes. « target » : hauteur visée pour aplanir. Renvoie les points
  // touchés (null : aucun).
  sculpt(x: number, z: number, brush: SculptBrush, dt: number, target = 0): HeightRect | null {
    const r = Math.max(brush.radius, 0.5);
    const cx = x + this.half;
    const cz = z + this.half;
    const rect = {
      x0: Math.max(0, Math.ceil(cx - r)),
      z0: Math.max(0, Math.ceil(cz - r)),
      x1: Math.min(this.side, Math.floor(cx + r) + 1),
      z1: Math.min(this.side, Math.floor(cz + r) + 1),
    };
    if (rect.x0 >= rect.x1 || rect.z0 >= rect.z1) return null;
    const inner = Math.min(1, Math.max(0, brush.hardness));
    const strength = Math.min(1, Math.max(0, brush.strength));
    // Adoucir : moyenne des voisins, lue avant toute modification de ce pas.
    const source = brush.mode === "smooth" ? this.heights.slice() : this.heights;
    for (let iz = rect.z0; iz < rect.z1; iz++) {
      for (let ix = rect.x0; ix < rect.x1; ix++) {
        const d = Math.hypot(ix - cx, iz - cz) / r;
        if (d >= 1) continue;
        const weight = strength * (d <= inner ? 1 : smooth(1 - (d - inner) / (1 - inner)));
        if (weight <= 0) continue;
        const i = iz * this.side + ix;
        const h = this.heights[i];
        let next = h;
        if (brush.mode === "raise") next = h + RAISE_SPEED * weight * dt;
        else if (brush.mode === "lower") next = h - RAISE_SPEED * weight * dt;
        else if (brush.mode === "flatten") next = h + (target - h) * Math.min(1, FLATTEN_RATE * weight * dt);
        else next = h + (this.average(source, ix, iz) - h) * Math.min(1, SMOOTH_RATE * weight * dt);
        this.heights[i] = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, next));
      }
    }
    return rect;
  }

  // Moyenne des 9 points autour de (ix, iz) (ceux qui existent).
  private average(heights: Float32Array, ix: number, iz: number): number {
    let sum = 0;
    let count = 0;
    for (let z = Math.max(0, iz - 1); z <= Math.min(this.side - 1, iz + 1); z++) {
      for (let x = Math.max(0, ix - 1); x <= Math.min(this.side - 1, ix + 1); x++) {
        sum += heights[z * this.side + x];
        count++;
      }
    }
    return sum / count;
  }

  snapshot(rect: HeightRect, heights: Float32Array = this.heights): Float32Array {
    const width = rect.x1 - rect.x0;
    const out = new Float32Array(width * (rect.z1 - rect.z0));
    for (let iz = rect.z0; iz < rect.z1; iz++) {
      const row = iz * this.side + rect.x0;
      out.set(heights.subarray(row, row + width), (iz - rect.z0) * width);
    }
    return out;
  }

  restore(rect: HeightRect, data: Float32Array) {
    const width = rect.x1 - rect.x0;
    for (let iz = rect.z0; iz < rect.z1; iz++) this.heights.set(data.subarray((iz - rect.z0) * width, (iz - rect.z0 + 1) * width), iz * this.side + rect.x0);
  }
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}
