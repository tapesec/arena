// Règles du mode « contrôle de zones », réglées dans l'éditeur (onglet Mode de jeu, fichier controlRules.json) et lues
// par le serveur et le client.
import file from "./controlRules.json";

export interface ControlRules {
  // Rayon (m) autour de la stèle où l'on prend la zone.
  captureRadius: number;
  // Durée (s) pour prendre une zone neutre, seul.
  captureSeconds: number;
  // Durée (s) pour ramener à neutre une zone tenue par l'adversaire, seul (ensuite, il faut la prendre).
  neutralizeSeconds: number;
  // Nombre de joueurs sur la stèle à partir duquel la prise va le plus vite.
  crowdFull: number;
  // Vitesse de prise à crowdFull joueurs (×1 seul, en ligne droite entre les deux).
  crowdSpeed: number;
  // Durée (s) pour qu'une prise entamée puis abandonnée retombe à zéro.
  decaySeconds: number;
  // Ressources gagnées par minute pour chaque zone tenue.
  zoneIncomePerMinute: number;
  // Ressources gagnées par élimination.
  killReward: number;
  // Intervalle (s) entre deux soleils ou lunes posés au sol dans une zone (neutre ou adverse pour celui qui ramasse).
  pickupInterval: number;
  // Valeur d'un soleil ou d'une lune ramassé.
  pickupValue: number;
  // Soleils et lunes au sol au plus, par zone.
  pickupMaxPerZone: number;
  // Seuil de ressources qui déclenche la finale (le camp d'en face ne réapparaît plus).
  victoryThreshold: number;
  // Intervalle (s) entre deux vagues de réapparition.
  respawnInterval: number;
  // Durée (min) de la partie avant la mort définitive pour les deux camps.
  matchMinutes: number;
}

export const DEFAULT_CONTROL_RULES: ControlRules = {
  captureRadius: 8,
  captureSeconds: 30,
  neutralizeSeconds: 30,
  crowdFull: 3,
  crowdSpeed: 2,
  decaySeconds: 60,
  zoneIncomePerMinute: 100,
  killReward: 25,
  pickupInterval: 20,
  pickupValue: 10,
  pickupMaxPerZone: 3,
  victoryThreshold: 1000,
  respawnInterval: 60,
  matchMinutes: 15,
};

// Bornes de chaque réglage (l'éditeur s'y tient ; un fichier modifié à la main y est ramené).
export const CONTROL_RULE_LIMITS: Record<keyof ControlRules, { min: number; max: number; step: number }> = {
  captureRadius: { min: 2, max: 30, step: 0.5 },
  captureSeconds: { min: 1, max: 300, step: 1 },
  neutralizeSeconds: { min: 1, max: 300, step: 1 },
  crowdFull: { min: 1, max: 8, step: 1 },
  crowdSpeed: { min: 1, max: 5, step: 0.1 },
  decaySeconds: { min: 1, max: 600, step: 1 },
  zoneIncomePerMinute: { min: 0, max: 1000, step: 5 },
  killReward: { min: 0, max: 500, step: 5 },
  pickupInterval: { min: 1, max: 300, step: 1 },
  pickupValue: { min: 0, max: 500, step: 1 },
  pickupMaxPerZone: { min: 0, max: 20, step: 1 },
  victoryThreshold: { min: 50, max: 10000, step: 50 },
  respawnInterval: { min: 5, max: 300, step: 5 },
  matchMinutes: { min: 1, max: 60, step: 1 },
};

// Valeur ramenée dans les bornes d'un réglage et arrondie à son pas (un nombre de joueurs reste entier).
export function clampRule(key: keyof ControlRules, value: number): number {
  const { min, max, step } = CONTROL_RULE_LIMITS[key];
  const stepped = Math.round(value / step) * step;
  // Arrondi du pas en virgule flottante (0,1 × 3 = 0,30000000000000004).
  const clean = Number(stepped.toFixed(6));
  return Math.min(max, Math.max(min, clean));
}

// Règles sûres : chaque valeur absente ou invalide reprend la valeur par défaut, les autres sont ramenées dans leurs bornes.
export function normalizeControlRules(value: unknown): ControlRules {
  const source = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const rules = { ...DEFAULT_CONTROL_RULES };
  for (const key of Object.keys(DEFAULT_CONTROL_RULES) as (keyof ControlRules)[]) {
    const v = source[key];
    if (typeof v === "number" && Number.isFinite(v)) rules[key] = clampRule(key, v);
  }
  return rules;
}

export const CONTROL_RULES: ControlRules = normalizeControlRules(file);

// Vitesse de prise selon le nombre de joueurs du camp sur la stèle (0 : aucune).
export function captureSpeed(players: number, rules: ControlRules = CONTROL_RULES): number {
  if (players <= 0) return 0;
  if (rules.crowdFull <= 1) return rules.crowdSpeed;
  const t = Math.min(1, (players - 1) / (rules.crowdFull - 1));
  return 1 + (rules.crowdSpeed - 1) * t;
}
