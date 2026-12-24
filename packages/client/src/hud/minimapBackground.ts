import { ARENA_MAP, MATCH_MAP, type GameMap } from "@arena/shared";
import { GroundPaintGrid } from "../groundPaint";
import { loadMatchMap } from "../matchMap";

// Fond de la minicarte : la carte vue du dessus, dessinée une fois d'après la peinture du sol (une couleur par couche,
// mélangées selon leurs poids) et les décors qui bloquent le passage. Nord en haut : x vers la droite, z vers le haut.

// Couleur de chaque couche de peinture (proche de la texture en aplat) ; une couche inconnue compte comme de l'herbe.
const LAYER_COLORS: Record<string, [number, number, number]> = {
  "flat-grass": [124, 182, 74],
  "flat-grass-dark": [93, 154, 60],
  "flat-path": [201, 166, 107],
  "flat-earth": [156, 118, 80],
  "flat-paving": [167, 163, 154],
  "flat-stone": [141, 143, 147],
  "flat-sand": [226, 207, 150],
  "flat-water": [79, 143, 201],
  grass: [110, 160, 70],
  "grass-dark": [85, 130, 60],
  dirt: [170, 135, 90],
  earth: [140, 105, 75],
  paving: [160, 155, 145],
  flagstone: [150, 150, 150],
  rock: [130, 130, 130],
  water: [79, 143, 201],
};
const DEFAULT_COLOR: [number, number, number] = [124, 182, 74];
const BLOCK_COLOR = "rgba(60, 52, 44, 0.85)";

const cached = new Map<GameMap, Promise<HTMLCanvasElement>>();

// Image de la carte (une case de peinture par pixel), construite une fois par carte (le tutoriel montre celle des
// parties).
export function minimapBackground(map: GameMap = ARENA_MAP): Promise<HTMLCanvasElement> {
  let image = cached.get(map);
  if (!image) {
    image = build(map);
    cached.set(map, image);
    // A failed download (see matchMap.ts) is tried again the next time.
    image.catch(() => cached.delete(map));
  }
  return image;
}

async function build(map: GameMap): Promise<HTMLCanvasElement> {
  if (map === MATCH_MAP) await loadMatchMap();
  const grid = await GroundPaintGrid.fromMap(map.size, map.paint);
  const side = grid.side;
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(side, side);
  const colors = grid.layers.map((layer) => LAYER_COLORS[layer] ?? DEFAULT_COLOR);
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const cell = row * side + col;
      let r = 0;
      let g = 0;
      let b = 0;
      let total = 0;
      for (let layer = 0; layer < colors.length; layer++) {
        const weight = grid.mix[layer >> 2][cell * 4 + (layer & 3)];
        if (!weight) continue;
        r += colors[layer][0] * weight;
        g += colors[layer][1] * weight;
        b += colors[layer][2] * weight;
        total += weight;
      }
      // La première rangée de la grille est au sud (z = -size/2) : en bas de l'image.
      const pixel = ((side - 1 - row) * side + col) * 4;
      image.data[pixel] = total ? r / total : DEFAULT_COLOR[0];
      image.data[pixel + 1] = total ? g / total : DEFAULT_COLOR[1];
      image.data[pixel + 2] = total ? b / total : DEFAULT_COLOR[2];
      image.data[pixel + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  // Décors qui bloquent le passage (maisons, murs, rochers…), dans leur boîte tournée.
  const scale = side / map.size;
  const half = map.size / 2;
  ctx.fillStyle = BLOCK_COLOR;
  for (const box of map.play?.boxes ?? []) {
    if (!box.move) continue;
    ctx.save();
    ctx.translate((box.x + half) * scale, (half - box.z) * scale);
    // Repère de la boîte (voir MapGeometry : local = rotation de ry du décalage) ; z local vers le haut de l'image.
    ctx.rotate(box.ry);
    ctx.fillRect(box.minX * scale, -box.maxZ * scale, (box.maxX - box.minX) * scale, (box.maxZ - box.minZ) * scale);
    ctx.restore();
  }
  return canvas;
}
