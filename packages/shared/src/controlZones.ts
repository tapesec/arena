import { ARENA_MAP } from "./arenaMap";
import type { MapControl, MapStart } from "./gameMap";

// Portée d'aggro du Kraken (m) : réglée par carte (MapControl.boss.range), entre ces bornes.
export const BOSS_RANGE_DEFAULT = 30;
export const BOSS_RANGE_MIN = 5;
export const BOSS_RANGE_MAX = 60;
// Hauteur du bas de son modèle par rapport à la surface de l'eau (m), entre ces bornes.
export const BOSS_HEIGHT_DEFAULT = -1.7;
export const BOSS_HEIGHT_MIN = -8;
export const BOSS_HEIGHT_MAX = 4;

// Place du Kraken une fois les réglages de la carte rendus sûrs (voir normalizeControl) : tous ses champs sont donnés,
// sauf l'orientation (absente : il regarde le centre de la carte, voir bossFacing).
export type BossSpot = { x: number; z: number; range: number; y: number; ry?: number };

// Données de contrôle rendues sûres : le Kraken y est toujours placé.
export type NormalizedControl = MapControl & { boss: BossSpot };

// Découpage par défaut (croquis du 2026-11-29) : limites à 32,3 % et 61 % de l'axe entre les départs (zones A et C de
// même surface sur la carte « arène »), stèles A en haut à droite de sa zone, C en bas à gauche vers l'étang, B à égale
// distance des deux.
export const DEFAULT_CONTROL: NormalizedControl = {
  cuts: [0.323, 0.61],
  steles: [
    { x: 20, z: 57 },
    { x: -2, z: -4.5 },
    { x: -24, z: -66 },
  ],
  // Le Kraken : dans l'étang, entre les deux pontons (décidé le 2026-12-06).
  boss: { x: -52, z: -57, range: BOSS_RANGE_DEFAULT, y: BOSS_HEIGHT_DEFAULT },
};

// Nombre de zones de contrôle.
export const CONTROL_ZONE_COUNT = 3;

// Donnée de la carte rendue sûre (fichier ou brouillon modifié à la main) : limites dans 0..1 et dans l'ordre, trois
// stèles (celles qui manquent reprennent la position par défaut) ; sinon le découpage par défaut.
export function normalizeControl(control: MapControl | undefined): NormalizedControl {
  if (!control) return DEFAULT_CONTROL;
  const [a, b] = control.cuts ?? [];
  const valid = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1;
  const cuts: [number, number] = valid(a) && valid(b) && a < b ? [a, b] : DEFAULT_CONTROL.cuts;
  const steles = DEFAULT_CONTROL.steles.map((fallback, i) => {
    const s = control.steles?.[i];
    return s && Number.isFinite(s.x) && Number.isFinite(s.z) ? { x: s.x, z: s.z } : fallback;
  });
  const range = Number.isFinite(control.boss?.range) ? Math.min(BOSS_RANGE_MAX, Math.max(BOSS_RANGE_MIN, control.boss!.range!)) : BOSS_RANGE_DEFAULT;
  const y = Number.isFinite(control.boss?.y) ? Math.min(BOSS_HEIGHT_MAX, Math.max(BOSS_HEIGHT_MIN, control.boss!.y!)) : BOSS_HEIGHT_DEFAULT;
  const spot = control.boss && Number.isFinite(control.boss.x) && Number.isFinite(control.boss.z) ? control.boss : DEFAULT_CONTROL.boss;
  // Orientation gardée seulement si elle a été réglée (sinon : face au centre, voir bossFacing).
  const boss: BossSpot = { x: spot.x, z: spot.z, range, y, ...(Number.isFinite(control.boss?.ry) && { ry: control.boss!.ry! }) };
  return { cuts, steles, boss };
}

// Place du Kraken sur la carte du jeu (l'arène) : la seule à lire en jeu, côté serveur comme côté client.
export const ARENA_BOSS: BossSpot = normalizeControl(ARENA_MAP.control).boss;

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

// Orientation du Kraken sans cible : celle réglée sur la carte, sinon face au centre de la carte (où qu'il soit placé).
export function bossFacing(boss: { x: number; z: number; ry?: number }): number {
  return boss.ry ?? Math.atan2(-boss.x, -boss.z);
}
