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
