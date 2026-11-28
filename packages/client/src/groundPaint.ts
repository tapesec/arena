// Peinture du sol de la carte (voir GroundPaint dans @arena/shared) : poids des couches par case, rangés comme les deux
// textures RGBA qui les affichent (couches 0 à 3, puis 4 à 7), pinceau, copies pour l'annulation. Sans 3D : testée par
// groundPaint.test.ts.
import {
  decodePaintWeights,
  encodePaintWeights,
  GROUND_PAINT_LAYERS,
  GROUND_PAINT_RESOLUTION,
  type GroundPaint,
} from "@arena/shared";

export interface Brush {
  // Couche peinte (indice dans GroundPaint.layers).
  layer: number;
  // Rayon (m).
  radius: number;
  // Part du rayon peinte à pleine force (1 : bord net ; 0 : fondu depuis le centre).
  hardness: number;
  // Force d'une touche du pinceau (0 à 1) : à 1, la couche remplace tout au centre.
  strength: number;
}

// Rectangle de cases [x0, x1[ × [z0, z1[.
export interface PaintRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

// Un coup de pinceau annulable : les poids du rectangle avant et après (8 octets par case).
export interface PaintPatch {
  rect: PaintRect;
  before: Uint8Array;
  after: Uint8Array;
}

export class GroundPaintGrid {
  // Côté (cases) et taille de la carte (m).
  readonly side: number;
  readonly size: number;
  // Poids des couches 0 à 3 puis 4 à 7, en RGBA par case (prêts pour les textures).
  readonly mix: [Uint8Array, Uint8Array];
  readonly layers: string[];

  constructor(size: number, layers: string[], mix?: [Uint8Array, Uint8Array]) {
    if (layers.length !== GROUND_PAINT_LAYERS) throw new Error(`peinture du sol : ${GROUND_PAINT_LAYERS} couches attendues`);
    this.size = size;
    this.side = size * GROUND_PAINT_RESOLUTION;
    this.layers = layers;
    const cells = this.side * this.side;
    this.mix = mix ?? [new Uint8Array(cells * 4), new Uint8Array(cells * 4)];
    if (!mix) for (let c = 0; c < cells; c++) this.mix[0][c * 4] = 255;
  }

  static async fromMap(size: number, paint: GroundPaint): Promise<GroundPaintGrid> {
    const grid = new GroundPaintGrid(size, paint.layers);
    const cells = grid.side * grid.side;
    const planes = await decodePaintWeights(paint.data, cells * GROUND_PAINT_LAYERS);
    for (let layer = 0; layer < GROUND_PAINT_LAYERS; layer++) {
      const target = grid.mix[layer >> 2];
      const channel = layer & 3;
      const plane = layer * cells;
      for (let c = 0; c < cells; c++) target[c * 4 + channel] = planes[plane + c];
    }
    return grid;
  }

  async toMap(): Promise<GroundPaint> {
    const cells = this.side * this.side;
    const planes = new Uint8Array(cells * GROUND_PAINT_LAYERS);
    for (let layer = 0; layer < GROUND_PAINT_LAYERS; layer++) {
      const source = this.mix[layer >> 2];
      const channel = layer & 3;
      const plane = layer * cells;
      for (let c = 0; c < cells; c++) planes[plane + c] = source[c * 4 + channel];
    }
    return { layers: [...this.layers], data: await encodePaintWeights(planes) };
  }

  // Poids des 8 couches d'une case (tests, aperçu).
  weightsAt(x: number, z: number): number[] {
    const cell = this.cellAt(x, z);
    if (cell < 0) return [];
    return [...this.mix[0].subarray(cell * 4, cell * 4 + 4), ...this.mix[1].subarray(cell * 4, cell * 4 + 4)];
  }

  // Somme des poids de quelques couches sous le point (x, z) (0 hors de la carte), sans allocation.
  weightSum(x: number, z: number, layers: number[]): number {
    const cell = this.cellAt(x, z);
    if (cell < 0) return 0;
    let sum = 0;
    for (const layer of layers) sum += this.mix[layer >> 2]?.[cell * 4 + (layer & 3)] ?? 0;
    return sum;
  }

  // Distance (m) de chaque case à la plus proche case « nue », où ces couches font la moitié ou moins (rien n'y pousse) :
  // 0 sur une case nue. Deux passes (distance de chanfrein, voisins droits et diagonaux) : rapide sur toute la carte.
  bareDistance(layers: number[]): Float32Array {
    const side = this.side;
    const far = side * 2;
    const dist = new Float32Array(side * side);
    for (let cell = 0; cell < dist.length; cell++) {
      let sum = 0;
      for (const layer of layers) sum += this.mix[layer >> 2]?.[cell * 4 + (layer & 3)] ?? 0;
      dist[cell] = sum > 127 ? far : 0;
    }
    const D = Math.SQRT2;
    const relax = (cell: number, other: number, step: number) => {
      if (dist[other] + step < dist[cell]) dist[cell] = dist[other] + step;
    };
    for (let z = 0; z < side; z++) {
      for (let x = 0; x < side; x++) {
        const c = z * side + x;
        if (x > 0) relax(c, c - 1, 1);
        if (z > 0) {
          relax(c, c - side, 1);
          if (x > 0) relax(c, c - side - 1, D);
          if (x < side - 1) relax(c, c - side + 1, D);
        }
      }
    }
    for (let z = side - 1; z >= 0; z--) {
      for (let x = side - 1; x >= 0; x--) {
        const c = z * side + x;
        if (x < side - 1) relax(c, c + 1, 1);
        if (z < side - 1) {
          relax(c, c + side, 1);
          if (x < side - 1) relax(c, c + side + 1, D);
          if (x > 0) relax(c, c + side - 1, D);
        }
      }
    }
    for (let cell = 0; cell < dist.length; cell++) dist[cell] /= GROUND_PAINT_RESOLUTION;
    return dist;
  }

  // Case sous le point (x, z) de la carte, ou -1 hors de la carte.
  cellAt(x: number, z: number): number {
    const half = this.size / 2;
    const ix = Math.floor((x + half) * GROUND_PAINT_RESOLUTION);
    const iz = Math.floor((z + half) * GROUND_PAINT_RESOLUTION);
    if (ix < 0 || iz < 0 || ix >= this.side || iz >= this.side) return -1;
    return iz * this.side + ix;
  }

  // Une touche du pinceau centrée en (x, z) : chaque case tire ses poids vers la couche peinte, d'autant plus qu'elle
  // est près du centre. Renvoie les cases touchées (null : aucune).
  dab(x: number, z: number, brush: Brush): PaintRect | null {
    const half = this.size / 2;
    const r = brush.radius * GROUND_PAINT_RESOLUTION;
    const cx = (x + half) * GROUND_PAINT_RESOLUTION;
    const cz = (z + half) * GROUND_PAINT_RESOLUTION;
    const rect = {
      x0: Math.max(0, Math.floor(cx - r)),
      z0: Math.max(0, Math.floor(cz - r)),
      x1: Math.min(this.side, Math.ceil(cx + r)),
      z1: Math.min(this.side, Math.ceil(cz + r)),
    };
    if (rect.x0 >= rect.x1 || rect.z0 >= rect.z1) return null;
    const inner = Math.min(1, Math.max(0, brush.hardness));
    const strength = Math.min(1, Math.max(0, brush.strength));
    const layer = brush.layer;
    const r2 = Math.max(r * r, 1e-12);
    const target = this.mix[layer >> 2];
    const channel = layer & 3;
    for (let iz = rect.z0; iz < rect.z1; iz++) {
      const dz = iz + 0.5 - cz;
      // Cases de la ligne dans le cercle.
      const span = r2 - dz * dz;
      if (span <= 0) continue;
      const reach = Math.sqrt(span);
      const from = Math.max(rect.x0, Math.ceil(cx - reach - 0.5));
      const to = Math.min(rect.x1, Math.floor(cx + reach - 0.5) + 1);
      for (let ix = from; ix < to; ix++) {
        const dx = ix + 0.5 - cx;
        const d2 = (dx * dx + dz * dz) / r2;
        if (d2 >= 1) continue;
        const cell = iz * this.side + ix;
        // Déjà entièrement de cette couche : rien à faire.
        if (target[cell * 4 + channel] === 255) continue;
        const d = Math.sqrt(d2);
        const falloff = d <= inner ? 1 : smooth(1 - (d - inner) / (1 - inner));
        const amount = strength * falloff;
        if (amount <= 0) continue;
        // Les autres couches perdent leur part (arrondie vers le bas : une force basse finit par les effacer) ; la
        // couche peinte prend le reste, la somme des poids reste 255.
        let others = 0;
        for (let k = 0; k < GROUND_PAINT_LAYERS; k++) {
          if (k === layer) continue;
          const at = cell * 4 + (k & 3);
          const source = this.mix[k >> 2];
          const w = Math.floor(source[at] * (1 - amount));
          source[at] = w;
          others += w;
        }
        target[cell * 4 + channel] = Math.max(0, 255 - others);
      }
    }
    return rect;
  }

  // Copie des poids d'un rectangle (8 octets par case : couches 0 à 7).
  snapshot(rect: PaintRect, mix: [Uint8Array, Uint8Array] = this.mix): Uint8Array {
    const width = rect.x1 - rect.x0;
    const out = new Uint8Array(width * (rect.z1 - rect.z0) * 8);
    let at = 0;
    for (let iz = rect.z0; iz < rect.z1; iz++) {
      const row = (iz * this.side + rect.x0) * 4;
      out.set(mix[0].subarray(row, row + width * 4), at);
      out.set(mix[1].subarray(row, row + width * 4), at + width * 4);
      at += width * 8;
    }
    return out;
  }

  restore(rect: PaintRect, data: Uint8Array) {
    const width = rect.x1 - rect.x0;
    let at = 0;
    for (let iz = rect.z0; iz < rect.z1; iz++) {
      const row = (iz * this.side + rect.x0) * 4;
      this.mix[0].set(data.subarray(at, at + width * 4), row);
      this.mix[1].set(data.subarray(at + width * 4, at + width * 8), row);
      at += width * 8;
    }
  }

  copyMix(): [Uint8Array, Uint8Array] {
    return [this.mix[0].slice(), this.mix[1].slice()];
  }
}

// Union de deux rectangles (null : vide).
export function unionRect(a: PaintRect | null, b: PaintRect | null): PaintRect | null {
  if (!a) return b;
  if (!b) return a;
  return { x0: Math.min(a.x0, b.x0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), z1: Math.max(a.z1, b.z1) };
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}
