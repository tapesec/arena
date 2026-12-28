// Peinture du sol de la carte (voir GroundPaint dans @arena/shared) : poids des couches par case, rangés comme les deux
// textures RGBA qui les affichent (couches 0 à 3, puis 4 à 7). Sans 3D.
import {
  decodePaintWeights,
  GROUND_PAINT_LAYERS,
  GROUND_PAINT_RESOLUTION,
  type GroundPaint,
} from "@arena/shared";

export class GroundPaintGrid {
  // Côté (cases) et taille de la carte (m).
  readonly side: number;
  readonly size: number;
  // Poids des couches 0 à 3 puis 4 à 7, en RGBA par case (prêts pour les textures).
  readonly mix: [Uint8Array, Uint8Array];
  readonly layers: string[];

  private constructor(size: number, layers: string[]) {
    if (layers.length !== GROUND_PAINT_LAYERS) throw new Error(`peinture du sol : ${GROUND_PAINT_LAYERS} couches attendues`);
    this.size = size;
    this.side = size * GROUND_PAINT_RESOLUTION;
    this.layers = layers;
    const cells = this.side * this.side;
    this.mix = [new Uint8Array(cells * 4), new Uint8Array(cells * 4)];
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

  // Somme des poids de quelques couches sous le point (x, z) (0 hors de la carte), sans allocation.
  weightSum(x: number, z: number, layers: number[]): number {
    const cell = this.cellAt(x, z);
    if (cell < 0) return 0;
    let sum = 0;
    for (const layer of layers) sum += this.mix[layer >> 2]?.[cell * 4 + (layer & 3)] ?? 0;
    return sum;
  }

  // Case sous le point (x, z) de la carte, ou -1 hors de la carte.
  cellAt(x: number, z: number): number {
    const half = this.size / 2;
    const ix = Math.floor((x + half) * GROUND_PAINT_RESOLUTION);
    const iz = Math.floor((z + half) * GROUND_PAINT_RESOLUTION);
    if (ix < 0 || iz < 0 || ix >= this.side || iz >= this.side) return -1;
    return iz * this.side + ix;
  }
}
