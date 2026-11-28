// Couronne hors-jeu de la carte : au-delà du bord, le monde continue sur RIM_WIDTH m (voir « Bord de la carte » dans
// gdd.md). Le sol prolonge celui du bord puis remonte en collines irrégulières qui ferment l'horizon ; une forêt la
// couvre, différente selon la rive du bord le plus proche (Aube : feuillus et pins ; Crépuscule : bois mort, arbres
// tordus, rochers). Là où l'eau sort de la carte, la couronne reste basse et sans arbres (la rivière y continue).
// Rien n'est enregistré dans la carte : tout se déduit du bord, de façon reproductible. Sans 3D : testé par
// mapRim.test.ts.
import { BANK } from "./bankLighting";
import { noise } from "./pathTrace";

export const RIM_WIDTH = 40;
// Hauteur des collines au fond de la couronne (m).
const RIM_RISE = 9;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Point du bord de la carte le plus proche de (x, z), et distance au-delà du bord (0 dedans).
export function nearestEdge(x: number, z: number, half: number): { cx: number; cz: number; d: number } {
  const cx = Math.max(-half, Math.min(half, x));
  const cz = Math.max(-half, Math.min(half, z));
  return { cx, cz, d: Math.hypot(x - cx, z - cz) };
}

export interface RimEdge {
  // Hauteur du sol au bord.
  height(cx: number, cz: number): number;
  // Part d'eau au bord (0 : terre, 1 : la rivière sort ici).
  wet(cx: number, cz: number): number;
  // Rive du bord (BANK).
  bank(cx: number, cz: number): number;
  // Chemin qui sort de la carte ici : part de chemin (0 à 1) et couche de la peinture la plus présente (-1 : aucune).
  path(cx: number, cz: number): { share: number; layer: number };
}

// La rivière qui sort ne va pas jusqu'au fond de la couronne : elle se perd entre les collines entre RIVER_FADE m du
// bord (où elle commence à se resserrer) et RIVER_END m (où il n'en reste rien).
export const RIVER_FADE = 10;
export const RIVER_END = 22;

// Part d'eau en (x, z) hors de la carte : celle du bord le plus proche, qui s'efface en s'éloignant.
export function rimWet(x: number, z: number, half: number, edge: RimEdge): number {
  const { cx, cz, d } = nearestEdge(x, z, half);
  return edge.wet(cx, cz) * (1 - smooth(RIVER_FADE, RIVER_END, d));
}

// Les chemins qui sortent de la carte continuent dans la couronne et se perdent dans la forêt entre PATH_FADE et
// PATH_END m du bord.
export const PATH_FADE = 14;
export const PATH_END = 26;

// Part de chemin en (x, z) hors de la carte.
export function rimPath(x: number, z: number, half: number, edge: RimEdge): number {
  const { cx, cz, d } = nearestEdge(x, z, half);
  return edge.path(cx, cz).share * (1 - smooth(PATH_FADE, PATH_END, d));
}

// Hauteur du sol de la couronne en (x, z) (hors de la carte).
export function rimHeight(x: number, z: number, half: number, edge: RimEdge, seed: number): number {
  const { cx, cz, d } = nearestEdge(x, z, half);
  const base = edge.height(cx, cz);
  const rise = RIM_RISE * smooth(3, RIM_WIDTH, d) * (0.55 + 0.45 * noise(x, z, 14, seed)) + 1.4 * noise(x, z, 5, seed + 1) * smooth(2, 10, d);
  // Un chemin passe au creux : les collines s'écartent pour lui.
  return base + Math.max(0, rise) * (1 - rimWet(x, z, half, edge)) * (1 - 0.7 * rimPath(x, z, half, edge));
}

export interface RimProp {
  asset: string;
  x: number;
  z: number;
  ry: number;
  scale: number;
}

const AUBE = {
  trees: ["hf-nature/Tree_Oak_01", "hf-nature/Tree_Oak_02", "hf-nature/Tree_Maple_01", "hf-nature/Tree_Maple_02", "hf-nature/Tree_Birch_01", "hf-nature/Tree_Pine_01", "hf-nature/Tree_Pine_02", "hf-nature/Tree_Spruce_01"],
  low: ["hf-nature/Bush_Round_01", "hf-nature/Bush_Round_02", "hf-nature/Bush_Flowering_01", "hf-nature/Rock_Boulder_Mossy_01"],
};
const CREPUSCULE = {
  trees: ["hf-nature/Tree_Dead_01", "hf-nature/Tree_Dead_02", "hf-nature/Tree_Dead_03", "hf-temple/Tree_Gnarled_Crooked_01", "nature/DeadTree_1", "nature/DeadTree_2", "nature/DeadTree_4"],
  low: ["hf-temple/Bush_Thorn_Dead_01", "hf-nature/Rock_Boulder_Mossy_02", "hf-nature/Rock_Tall_01", "hf-nature/Rock_Boulder_03"],
};

// Rochers qui referment le lit là où la rivière se perd.
const RIVER_END_ROCKS = ["hf-nature/Rock_Boulder_Mossy_01", "hf-nature/Rock_Boulder_Mossy_02", "hf-nature/Rock_Cliff_02", "hf-nature/Rock_Boulder_03"];

// Forêt de la couronne : un point tous les 4,6 m environ (décalé au hasard ; 600 pièces environ, plus serait coûteux à
// l'affichage), plus serré en s'éloignant du bord ; des buissons et rochers près du bord, des arbres au-delà.
export function rimProps(half: number, edge: RimEdge, seed: number): RimProp[] {
  let state = seed >>> 0 || 1;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const out: RimProp[] = [];
  const step = 4.6;
  const outer = half + RIM_WIDTH - 2;
  for (let gz = -outer; gz <= outer; gz += step)
    for (let gx = -outer; gx <= outer; gx += step) {
      const x = gx + (random() - 0.5) * step * 0.9;
      const z = gz + (random() - 0.5) * step * 0.9;
      const { cx, cz, d } = nearestEdge(x, z, half);
      if (d < 4 || d > RIM_WIDTH - 2) continue;
      // La rivière qui sort : pas d'arbre dans son lit ni sur ses bords ; là où elle se perd, des rochers la referment.
      const wet = rimWet(x, z, half, edge);
      if (wet > 0.05 || rimPath(x, z, half, edge) > 0.05) continue;
      if (edge.wet(cx, cz) > 0.3 && d > RIVER_FADE + 2 && d < RIVER_END + 6) {
        out.push({ asset: RIVER_END_ROCKS[Math.floor(random() * RIVER_END_ROCKS.length)], x, z, ry: random() * Math.PI * 2, scale: 1.2 + random() * 0.8 });
        continue;
      }
      if (random() > 0.3 + 0.55 * smooth(4, 22, d)) continue;
      const set = edge.bank(cx, cz) === BANK.crepuscule ? CREPUSCULE : AUBE;
      const tree = d > 9 || random() < 0.35;
      const list = tree ? set.trees : set.low;
      out.push({
        asset: list[Math.floor(random() * list.length)],
        x,
        z,
        ry: random() * Math.PI * 2,
        scale: tree ? 1.2 + random() * 0.8 : 1 + random() * 0.6,
      });
    }
  // Limite dans l'eau : là où l'eau touche le bord, une ligne de rochers et de galets juste au-delà (on ne va pas plus
  // loin), à moitié dans l'eau.
  for (const side of [0, 1, 2, 3])
    for (let t = -half; t <= half; t += 1.3) {
      const [cx, cz, nx, nz] = side === 0 ? [t, half, 0, 1] : side === 1 ? [t, -half, 0, -1] : side === 2 ? [half, t, 1, 0] : [-half, t, -1, 0];
      if (edge.wet(cx, cz) < 0.3 || random() < 0.15) continue;
      const d = 0.8 + random() * 1.6;
      const along = (random() - 0.5) * 0.8;
      out.push({
        asset: EDGE_ROCKS[Math.floor(random() * EDGE_ROCKS.length)],
        x: cx + nx * d + nz * along,
        z: cz + nz * d + nx * along,
        ry: random() * Math.PI * 2,
        scale: 0.8 + random() * 0.9,
      });
    }
  return out;
}

// Rochers de la limite dans l'eau.
// Pas de galets : posés au fond du lit (jusqu'à 0,55 m sous l'eau), ils disparaîtraient ; les rochers dépassent.
const EDGE_ROCKS = ["hf-nature/Rock_Boulder_01", "hf-nature/Rock_Boulder_02", "hf-nature/Rock_Boulder_Mossy_01", "hf-nature/Rock_Boulder_04"];
