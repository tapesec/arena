// Choix du personnage visé par la souris : ceux dont la zone de clic est sous le curseur, sinon (ciblage aimanté) ceux
// dont le centre est à moins de MAGNET_RADIUS pixels du curseur à l'écran.

// Rayon de l'aimant, en pixels CSS.
export const MAGNET_RADIUS = 40;
// Au doigt (téléphone, tablette) : un doigt couvre plus qu'une pointe de souris.
export const TOUCH_MAGNET_RADIUS = 60;

export interface TargetCandidate {
  id: string;
  alive: boolean;
  enemy: boolean;
  // Distance de tri : à la caméra (zones de clic touchées) ou au curseur à l'écran (aimant).
  distance: number;
}

// Un vivant avant un mort, puis un ennemi avant un allié (même pour un soigneur : les alliés se ciblent facilement dans
// la fenêtre de groupe), puis le plus proche.
export function bestCandidate(candidates: readonly TargetCandidate[]): string | null {
  let best: TargetCandidate | null = null;
  for (const c of candidates) {
    if (
      !best ||
      (c.alive !== best.alive ? c.alive : c.enemy !== best.enemy ? c.enemy : c.distance < best.distance)
    ) {
      best = c;
    }
  }
  return best?.id ?? null;
}

// Ciblage automatique des ennemis (Tab, compétence lancée sans cible, cible morte) : seuls les ennemis vivants
// sont candidats, classés selon les critères demandés.
export interface EnemyCandidate {
  id: string;
  distance: number;
  // Aucun obstacle entre le joueur et lui.
  lineOfSight: boolean;
  // À portée de la compétence lancée.
  inRange: boolean;
  // Dans le cône de vision du joueur (pas besoin de se tourner).
  inFront: boolean;
  // Sous mez ou root : le frapper libérerait le contrôle posé par un allié.
  controlled: boolean;
}

export interface EnemyRanking {
  // Préférer un ennemi ni mez ni root.
  preferFree?: boolean;
  // Préférer un ennemi à portée.
  preferInRange?: boolean;
  // Préférer un ennemi devant soi.
  preferFront?: boolean;
}

// Ennemis du meilleur au moins bon : en ligne de vue d'abord, puis selon les préférences (libre, à portée, devant
// soi, dans cet ordre), puis le plus proche.
export function rankEnemies(candidates: readonly EnemyCandidate[], ranking: EnemyRanking = {}): string[] {
  const keys = (c: EnemyCandidate) => [
    c.lineOfSight ? 0 : 1,
    ranking.preferFree && c.controlled ? 1 : 0,
    ranking.preferInRange && !c.inRange ? 1 : 0,
    ranking.preferFront && !c.inFront ? 1 : 0,
    c.distance,
  ];
  return [...candidates]
    .sort((a, b) => {
      const ka = keys(a);
      const kb = keys(b);
      for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
      return 0;
    })
    .map((c) => c.id);
}

// Tab (and the target icon on phones): the enemy it targets, from the enemies ranked best first (rankEnemies). Nearest
// first (3v3, decided 2026-12-16): a press targets the best enemy, or the next one if the best is already the target;
// presses in quick succession (chaining) go on down the list, as WoW's Tab.
export function tabTarget(ranked: readonly string[], current: string | null, chaining: boolean): string | undefined {
  if (ranked.length === 0) return undefined;
  const index = current ? ranked.indexOf(current) : -1;
  if (chaining) return ranked[(index + 1) % ranked.length];
  return index === 0 ? ranked[1 % ranked.length] : ranked[0];
}

// The enemy the thumb points at, dragged from the attack button: the closest to that way (radians), within AIM_CONE of it; the
// nearer of two about as close to it. What was summoned comes after the fighters. Null when nobody is that way.
const AIM_CONE = Math.PI / 4;
export function enemyTowards(angle: number, enemies: readonly { id: string; angle: number; distance: number; summoned: boolean }[]): string | null {
  let best: { id: string; rank: number } | null = null;
  for (const enemy of enemies) {
    const off = Math.abs(Math.atan2(Math.sin(enemy.angle - angle), Math.cos(enemy.angle - angle)));
    if (off > AIM_CONE) continue;
    const rank = off + enemy.distance * 0.01 + (enemy.summoned ? 0.25 : 0);
    if (!best || rank < best.rank) best = { id: enemy.id, rank };
  }
  return best?.id ?? null;
}
