import type { MapControl, MapStart } from "./gameMap";

// Découpage par défaut (croquis du 2026-11-29) : limites à 32,3 % et 61 % de l'axe entre les départs (zones A et C de
// même surface sur la carte « arène »), stèles A en haut à droite de sa zone, C en bas à gauche vers l'étang, B à égale
// distance des deux.
export const DEFAULT_CONTROL: MapControl = {
  cuts: [0.323, 0.61],
  steles: [
    { x: 20, z: 57 },
    { x: -2, z: -4.5 },
    { x: -24, z: -66 },
  ],
};

// Nombre de zones de contrôle.
export const CONTROL_ZONE_COUNT = 3;

// Repère des zones : origine au premier départ, direction vers le second, limites en mètres le long de cet axe.
export interface ControlFrame {
  ax: number;
  az: number;
  ux: number;
  uz: number;
  cuts: [number, number];
}

// Repère des zones d'une carte, ou null sans deux départs distincts.
export function controlFrame(starts: readonly MapStart[], control: MapControl = DEFAULT_CONTROL): ControlFrame | null {
  const [a, b] = starts;
  if (!a || !b) return null;
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  if (length < 1) return null;
  return { ax: a.x, az: a.z, ux: (b.x - a.x) / length, uz: (b.z - a.z) / length, cuts: [length * control.cuts[0], length * control.cuts[1]] };
}

// Zone de contrôle d'un point : 0 (A, côté du premier départ), 1 (B, au centre) ou 2 (C) ; B sans repère.
export function controlZoneAt(frame: ControlFrame | null, x: number, z: number): number {
  if (!frame) return 1;
  const s = (x - frame.ax) * frame.ux + (z - frame.az) * frame.uz;
  return s < frame.cuts[0] ? 0 : s < frame.cuts[1] ? 1 : 2;
}
