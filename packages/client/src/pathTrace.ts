// Tracé de chemin (éditeur de carte, mode « Chemin ») : une ligne brisée cliquée sur la carte devient un chemin peint,
// aux bords usés et irréguliers, avec en option des décors semés le long. Deux styles, un par rive (voir « Le lore de la
// nouvelle arène » dans gdd.md) : l'Aube (pavés entretenus, bords nets, fleurs et lanternes) et le Crépuscule (dalles
// disjointes, trous de terre, épines et tombes). Sans 3D : testé par pathTrace.test.ts.
import { GROUND_PAINT_RESOLUTION, type MapCollision } from "@arena/shared";
import type { GroundPaintGrid, PaintRect } from "./groundPaint";
import { random } from "./scatter";

export type PathStyle = "aube" | "crepuscule";
export const PATH_STYLES: Record<PathStyle, string> = { aube: "Aube (pavés entretenus)", crepuscule: "Crépuscule (dalles en ruine)" };

export interface PathPoint {
  x: number;
  z: number;
}

// Décor semé le long du chemin (position et rotation calculées ; la hauteur est celle du sol, plus « above »).
export interface PathProp {
  asset: string;
  x: number;
  z: number;
  ry: number;
  scale: number;
  // Collision imposée (sinon celle du catalogue) : les décors du bord ne coupent pas la vue.
  collision?: MapCollision;
  above?: number;
}

// Couches de la peinture utilisées (identifiants de GroundPaint.layers).
const LAYERS = { grass: "flat-grass", dark: "flat-grass-dark", earth: "flat-earth", paving: "flat-paving", stone: "flat-stone", path: "flat-path" };
// Couches qu'un chemin peut recouvrir (pas l'eau ni le sable du lit de la rivière).
const SOFT = [LAYERS.grass, LAYERS.dark, LAYERS.earth, LAYERS.paving, LAYERS.stone, LAYERS.path];

// Décors du bord : pièce, poids du tirage, collision imposée, alignée sur le chemin, hauteur au-dessus du sol.
interface PropDef {
  assets: string[];
  weight: number;
  collision?: MapCollision;
  aligned?: boolean;
  above?: number;
}
const PROPS: Record<PathStyle, { spacing: number; defs: PropDef[] }> = {
  aube: {
    spacing: 7,
    defs: [
      { assets: ["hf-nature/Flower_Daisy_01", "hf-nature/Flower_Tulip_01", "hf-nature/Flower_Poppy_01"], weight: 4 },
      { assets: ["hf-nature/Bush_Flowering_01"], weight: 1 },
      { assets: ["hf-village/LampPost_Wood_01"], weight: 1.5, collision: "move" },
      { assets: ["hf-village/Fence_Rail_02"], weight: 1.5, aligned: true },
      { assets: ["hf-temple/Shrine_Roadside_Stone_01"], weight: 0.3, collision: "move" },
    ],
  },
  crepuscule: {
    spacing: 6,
    defs: [
      { assets: ["hf-nature/Rock_Flat_01", "hf-nature/Rock_Flat_03"], weight: 2 },
      { assets: ["hf-temple/Bush_Thorn_Dead_01"], weight: 1.5 },
      { assets: ["hf-temple/Gravestone_Broken_01"], weight: 1 },
      { assets: ["hf-temple/Lantern_Grave_Post_01"], weight: 1, collision: "move" },
      { assets: ["hf-dungeon/Bones_Pile_01"], weight: 0.7 },
      { assets: ["hf-temple/Fence_Iron_Broken_01"], weight: 1, aligned: true },
      { assets: ["hf-temple/Wisp_Spirit_01"], weight: 0.5, above: 1.3 },
    ],
  },
};
// Taille des décors semés (celle des autres décors Hearthfold de la carte).
const PROP_SCALE = 1.3;

// Distance (m) du point (x, z) à la ligne brisée.
export function polylineDistance(points: PathPoint[], x: number, z: number): number {
  if (points.length === 1) return Math.hypot(x - points[0].x, z - points[0].z);
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const lx = b.x - a.x;
    const lz = b.z - a.z;
    const len2 = lx * lx + lz * lz;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * lx + (z - a.z) * lz) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - a.x - t * lx, z - a.z - t * lz));
  }
  return best;
}

// Bruit de valeur lissé, reproductible (de -1 à 1).
function hash(x: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise(x: number, z: number, scale: number, seed: number): number {
  const fx = x / scale;
  const fz = z / scale;
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const sx = tx * tx * (3 - 2 * tx);
  const sz = tz * tz * (3 - 2 * tz);
  const a = hash(ix, iz, seed);
  const b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed);
  const d = hash(ix + 1, iz + 1, seed);
  const top = a + (b - a) * sx;
  const bottom = c + (d - c) * sx;
  return 2 * (top + (bottom - top) * sz) - 1;
}

const smooth = (e0: number, e1: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// Peint le chemin (largeur « width » m) sur la grille ; renvoie les cases touchées (null : rien, ou couches absentes).
export function paintPath(grid: GroundPaintGrid, points: PathPoint[], style: PathStyle, width: number, seed: number): PaintRect | null {
  if (points.length < 2) return null;
  const index = (id: string) => grid.layers.indexOf(id);
  const L = { grass: index(LAYERS.grass), dark: index(LAYERS.dark), earth: index(LAYERS.earth), core: index(style === "aube" ? LAYERS.paving : LAYERS.stone) };
  if (Object.values(L).some((i) => i < 0)) return null;
  const soft = SOFT.map(index).filter((i) => i >= 0);
  const half = width / 2;
  // Jusqu'où une case peut changer : bord le plus large (3 m, herbe sombre du Crépuscule), plus l'amplitude du bruit
  // (1,25 m) et une demi-case de marge.
  const reach = half + 3 + 1.25 + 0.5;
  const size = grid.size;
  const toCell = (v: number) => Math.floor((v + size / 2) * GROUND_PAINT_RESOLUTION);
  const rect = {
    x0: Math.max(0, toCell(Math.min(...points.map((p) => p.x)) - reach)),
    z0: Math.max(0, toCell(Math.min(...points.map((p) => p.z)) - reach)),
    x1: Math.min(grid.side, toCell(Math.max(...points.map((p) => p.x)) + reach) + 1),
    z1: Math.min(grid.side, toCell(Math.max(...points.map((p) => p.z)) + reach) + 1),
  };
  if (rect.x0 >= rect.x1 || rect.z0 >= rect.z1) return null;
  let touched = false;
  const weights = new Array<number>(grid.layers.length);
  for (let iz = rect.z0; iz < rect.z1; iz++) {
    const z = (iz + 0.5) / GROUND_PAINT_RESOLUTION - size / 2;
    for (let ix = rect.x0; ix < rect.x1; ix++) {
      const x = (ix + 0.5) / GROUND_PAINT_RESOLUTION - size / 2;
      const cell = iz * grid.side + ix;
      for (let l = 0; l < weights.length; l++) weights[l] = grid.mix[l >> 2][cell * 4 + (l & 3)];
      let softSum = 0;
      for (const l of soft) softSum += weights[l];
      // Eau, sable : le chemin s'arrête au bord (le pont fait le passage).
      if (softSum < 200) continue;
      // Écart au bord du chemin (négatif dedans), rendu irrégulier par le bruit.
      const e = polylineDistance(points, x, z) - half + 0.9 * noise(x, z, 2.5, seed) + 0.35 * noise(x, z, 0.9, seed + 1);
      if (e > 3) continue;
      // Composition voulue (parts de 0 à 1) et part de la case qu'elle remplace (1 dans le chemin, puis fondu).
      const target = new Array<number>(weights.length).fill(0);
      let share: number;
      if (style === "aube") {
        // Pavés pleins, bordure nette de terre battue, puis l'herbe d'origine.
        if (e < 0) {
          target[L.core] = 1;
          share = 1;
        } else {
          const earth = 1 - smooth(0.2, 1.1, e);
          target[L.earth] = 1;
          share = earth;
        }
      } else {
        // Dalles disjointes : trous de terre (et un peu d'herbe sombre) au cœur, îlots de dalles au bord, herbe sombre autour.
        const hole = noise(x, z, 1.1, seed + 2);
        if (e < -0.3) {
          if (hole > 0.45) target[noise(x, z, 0.7, seed + 3) > 0.3 ? L.dark : L.earth] = 1;
          else target[L.core] = 1;
          share = 1;
        } else if (e < 0.9) {
          target[hole > 0.05 ? L.earth : L.core] = 1;
          share = 1 - smooth(0.4, 0.9, e) * 0.6;
        } else {
          target[L.dark] = 1;
          share = 1 - smooth(1, 3, e);
        }
      }
      if (share <= 0.01) continue;
      // Mélange : seule la part « douce » de la case change (un reste d'eau ou de sable demeure).
      const soften = softSum / 255;
      let sum = 0;
      for (let l = 0; l < weights.length; l++) {
        const isSoft = soft.includes(l);
        const next = isSoft ? weights[l] * (1 - share) + 255 * soften * share * target[l] : weights[l];
        weights[l] = Math.round(next);
        sum += weights[l];
      }
      // Somme ramenée à 255 sur la couche la plus forte.
      let top = 0;
      for (let l = 1; l < weights.length; l++) if (weights[l] > weights[top]) top = l;
      weights[top] += 255 - sum;
      for (let l = 0; l < weights.length; l++) grid.mix[l >> 2][cell * 4 + (l & 3)] = weights[l];
      touched = true;
    }
  }
  return touched ? rect : null;
}

// Décors semés le long du chemin, de chaque côté, environ tous les « spacing » m (× « spread »).
export function pathProps(points: PathPoint[], style: PathStyle, width: number, seed: number, spread = 1): PathProp[] {
  if (points.length < 2) return [];
  const { spacing, defs } = PROPS[style];
  const next = random(seed);
  const total = defs.reduce((s, d) => s + d.weight, 0);
  const props: PathProp[] = [];
  let carry = next() * spacing * spread;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-6) continue;
    const ux = (b.x - a.x) / len;
    const uz = (b.z - a.z) / len;
    let d = carry;
    while (d < len) {
      const side = next() < 0.5 ? -1 : 1;
      const offset = width / 2 + 0.9 + next() * 1.2;
      let pick = next() * total;
      const def = defs.find((candidate) => (pick -= candidate.weight) < 0) ?? defs[0];
      const asset = def.assets[Math.floor(next() * def.assets.length)];
      // Perpendiculaire au chemin : (uz, -ux).
      const x = a.x + ux * d + uz * offset * side;
      const z = a.z + uz * d - ux * offset * side;
      // Alignée : le long du chemin (axe x local de la pièce sur la direction) ; sinon au hasard.
      const ry = def.aligned ? Math.atan2(-uz, ux) : next() * Math.PI * 2;
      // Pas sur le chemin lui-même (côté intérieur d'un virage, ou tracé qui se recoupe).
      if (polylineDistance(points, x, z) >= width / 2 + 0.8) props.push({ asset, x, z, ry, scale: PROP_SCALE, collision: def.collision, above: def.above });
      d += spacing * spread * (0.6 + next() * 0.8);
    }
    // Ce qui dépasse le segment se reporte sur le suivant (pas de décor de plus à chaque coude).
    carry = d - len;
  }
  return props;
}
