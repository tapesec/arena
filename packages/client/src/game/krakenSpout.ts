import { CONTROL_RULES } from "@arena/shared";
import { LOW_POWER } from "../touch";

// Fracas des abysses du Kraken (revu le 2026-12-07) : vu des joueurs. Pendant le préavis, des ronds concentriques
// naissent au pied des cibles (aux points annoncés par le serveur) ; puis une colonne d'eau jaillit à chaque point,
// monte et retombe en pluie (gerbes, écume, ronds). Particules de l'ambiance (voir ambience.ts : kraken-touch,
// kraken-column, kraken-splash, kraken-foam, kraken-ring). Le joueur projeté en l'air : PlayerVisual.lift.

// Le monde vu des effets du Kraken : une surface où poser les particules, et leur lancement.
export interface SpoutWorld {
  // Hauteur de la surface en (x, z). Pour KrakenSpouts (colonnes du Fracas, qui jaillissent aussi sur la berge) : le sol,
  // ou l'eau qui le recouvre (surfaceAt). Pour BossIntro et BossWater : l'eau seule (waterAt, -Infinity sans eau).
  surface(x: number, z: number): number;
  emit(name: string, x: number, y: number, z: number, count?: number, scale?: number): void;
}

// Un rond de préavis toutes les RING_EVERY secondes par point ; colonne : particules montantes, gerbes autour.
const RING_EVERY = 0.22;
const COLUMN_PARTICLES = 140;
// Réserve de la sorte « kraken-column » (ambience.ts), un peu moins sur téléphone (voir AMBIENCE_DENSITY).
const COLUMN_POOL = LOW_POWER ? 190 : 540;
// Idem pour les gerbes et l'écume autour des colonnes (« kraken-splash » 260, « kraken-foam » 90, moins sur téléphone) :
// moins de bouffées par colonne quand elles sont nombreuses (une par joueur proche, jusqu'à 16).
const SPLASH_POOL = LOW_POWER ? 80 : 240;
const FOAM_POOL = LOW_POWER ? 26 : 80;
// Rayon final (m) des ronds « kraken-touch » et « kraken-ring » à l'échelle 1 (environ 0,44 × taille × (1 + grow)) :
// mis à l'échelle du rayon d'une colonne.
const TOUCH_RING_RADIUS = 1.27;
const KRAKEN_RING_RADIUS = 3.8;

interface Warning {
  x: number;
  z: number;
  left: number;
  timer: number;
}

export class KrakenSpouts {
  private warnings: Warning[] = [];

  constructor(private readonly world: SpoutWorld) {}

  // Préavis : des ronds au pied des cibles pendant « seconds ».
  warn(spots: { x: number; z: number }[], seconds: number) {
    for (const spot of spots) this.warnings.push({ x: spot.x, z: spot.z, left: seconds, timer: 0 });
  }

  // La colonne jaillit à chaque point (les ronds de ces points s'arrêtent).
  erupt(spots: { x: number; z: number }[]) {
    this.warnings = this.warnings.filter((w) => !spots.some((s) => Math.hypot(s.x - w.x, s.z - w.z) < 0.5));
    const radius = CONTROL_RULES.bossSlamRadius;
    // Toutes les colonnes jaillissent ensemble : la réserve de particules est partagée entre elles.
    const count = Math.max(1, spots.length);
    const perColumn = Math.min(COLUMN_PARTICLES, Math.floor(COLUMN_POOL / count));
    const bursts = Math.max(1, Math.min(8, Math.floor(FOAM_POOL / count)));
    const perBurst = Math.max(1, Math.min(5, Math.floor(SPLASH_POOL / (count * bursts))));
    for (const spot of spots) {
      const y = this.world.surface(spot.x, spot.z) + 0.05;
      this.world.emit("kraken-column", spot.x, y, spot.z, perColumn);
      this.world.emit("kraken-ring", spot.x, y, spot.z, 1, (radius * 1.3) / KRAKEN_RING_RADIUS);
      for (let i = 0; i < bursts; i++) {
        const angle = (i / bursts) * Math.PI * 2 + Math.random() * 0.5;
        const at = radius * (0.6 + Math.random() * 0.5);
        const x = spot.x + Math.cos(angle) * at;
        const z = spot.z + Math.sin(angle) * at;
        this.world.emit("kraken-splash", x, this.world.surface(x, z) + 0.05, z, perBurst);
        this.world.emit("kraken-foam", x, this.world.surface(x, z) + 0.03, z);
      }
    }
  }

  update(dt: number) {
    const radius = CONTROL_RULES.bossSlamRadius;
    for (const warning of this.warnings) {
      warning.left -= dt;
      warning.timer -= dt;
      if (warning.timer > 0) continue;
      // Beaucoup de points à la fois (réserve de ronds partagée, plus petite sur téléphone) : des ronds plus espacés.
      warning.timer = RING_EVERY * Math.max(1, this.warnings.length / (LOW_POWER ? 3 : 8));
      // Des ronds serrés au début, qui s'élargissent jusqu'au rayon de la colonne à l'approche du jaillissement.
      const y = this.world.surface(warning.x, warning.z) + 0.04;
      this.world.emit("kraken-touch", warning.x, y, warning.z, 1, radius / TOUCH_RING_RADIUS);
    }
    // Sans point annoncé (presque toujours), pas de nouvelle liste.
    if (this.warnings.some((w) => w.left <= 0)) this.warnings = this.warnings.filter((w) => w.left > 0);
  }

  clear() {
    this.warnings = [];
  }
}
