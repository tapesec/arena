// Végétation dispersée (voir ScatterRule dans @arena/shared) : tirage des touffes d'une règle sur la carte. Déterministe
// (même règle, même sol : mêmes touffes), sans 3D : testé par scatter.test.ts.
import type { ScatterRule } from "@arena/shared";

export interface ScatterItem {
  asset: string;
  x: number;
  z: number;
  ry: number;
  scale: number;
}

// Nombre maximal de touffes d'une règle (au-delà, l'affichage et le fichier deviendraient trop lourds).
export const MAX_SCATTER = 60000;

// Générateur pseudo-aléatoire (mulberry32) : rapide, reproductible.
// Touffes d'une règle sur la couronne : tirées seulement dans les quatre bandes autour de la carte (jusqu'à « reach » m
// du bord), à la densité de la règle sur la surface de ces bandes (le plafond porte sur elles seules).
export function rimScatterItems(rule: ScatterRule, half: number, reach: number, allowed: (x: number, z: number) => boolean | number): ScatterItem[] {
  if (!rule.assets.length || rule.density <= 0) return [];
  const next = random((rule.seed ^ 0x2f6b) >>> 0);
  const luck = random((rule.seed ^ 0x6c8e9cf5) >>> 0);
  const outer = half + reach;
  // Nord et sud sur toute la largeur, est et ouest entre les deux.
  const bands = [
    [-outer, half, 2 * outer, reach],
    [-outer, -outer, 2 * outer, reach],
    [half, -half, reach, 2 * half],
    [-outer, -half, reach, 2 * half],
  ];
  const area = bands.reduce((sum, [, , w, h]) => sum + w * h, 0);
  const count = Math.min(MAX_SCATTER, Math.round(rule.density * area));
  const items: ScatterItem[] = [];
  for (let i = 0; i < count; i++) {
    let pick = next() * area;
    let band = bands[0];
    for (const b of bands) {
      band = b;
      if (pick < b[2] * b[3]) break;
      pick -= b[2] * b[3];
    }
    const x = band[0] + next() * band[2];
    const z = band[1] + next() * band[3];
    const asset = rule.assets[Math.floor(next() * rule.assets.length)];
    const ry = next() * Math.PI * 2;
    const scale = rule.minScale + next() * (rule.maxScale - rule.minScale);
    const chance = Number(allowed(x, z));
    if (chance >= 1 || luck() < chance) items.push({ asset, x, z, ry, scale });
  }
  return items;
}

export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Touffes d'une règle sur une carte carrée de « size » m centrée sur l'origine ; « allowed » donne la chance qu'une touffe
// pousse en un point (faux ou 0 : rien, sous l'eau ou hors des couches ; vrai ou 1 : toujours ; entre les deux : la
// lisière). Les tirages se font toujours dans le même ordre, et la chance a sa propre suite de tirages : changer le sol
// ne déplace pas les touffes qui restent, et une règle sans lisière garde ses touffes.
export function scatter(rule: ScatterRule, size: number, allowed: (x: number, z: number) => boolean | number): ScatterItem[] {
  if (!rule.assets.length || rule.density <= 0) return [];
  const next = random(rule.seed);
  const luck = random(rule.seed ^ 0x5bd1e995);
  const count = Math.min(MAX_SCATTER, Math.round(rule.density * size * size));
  const half = size / 2;
  const items: ScatterItem[] = [];
  for (let i = 0; i < count; i++) {
    const x = next() * size - half;
    const z = next() * size - half;
    const asset = rule.assets[Math.floor(next() * rule.assets.length)];
    const ry = next() * Math.PI * 2;
    const scale = rule.minScale + next() * (rule.maxScale - rule.minScale);
    const chance = Number(allowed(x, z));
    const draw = luck();
    if (chance >= 1 || draw < chance) items.push({ asset, x, z, ry, scale });
  }
  return items;
}
