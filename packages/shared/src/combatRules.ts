// Règles générales du combat et imperfections des bots, réglées dans l'éditeur (onglet Mode de jeu, fichier
// combatRules.json) et lues par le serveur.
import file from "./combatRules.json";

export interface CombatRules {
  // Global cooldown (s): after any ability, the others wait this long (decided on 2026-12-20). Stopping a song does not
  // start it, and a melee technique waits for it before it fires.
  globalCooldown: number;
  // Imperfections des bots : délai (s) pour remarquer un ennemi qui apparaît, entre ces deux valeurs ; décisions sautées
  // (hésitation, %) ; cibles prises au hasard (%).
  botReactionMin: number;
  botReactionMax: number;
  botHesitation: number;
  botWrongTarget: number;
}

export const DEFAULT_COMBAT_RULES: CombatRules = {
  globalCooldown: 0.75,
  botReactionMin: 0.3,
  botReactionMax: 0.8,
  botHesitation: 15,
  botWrongTarget: 15,
};

// Bornes de chaque réglage (l'éditeur s'y tient ; un fichier modifié à la main y est ramené).
export const COMBAT_RULE_LIMITS: Record<keyof CombatRules, { min: number; max: number; step: number }> = {
  globalCooldown: { min: 0, max: 3, step: 0.05 },
  botReactionMin: { min: 0, max: 3, step: 0.05 },
  botReactionMax: { min: 0, max: 3, step: 0.05 },
  botHesitation: { min: 0, max: 80, step: 1 },
  botWrongTarget: { min: 0, max: 80, step: 1 },
};

// Valeur ramenée dans les bornes d'un réglage et arrondie à son pas.
export function clampRule(key: keyof CombatRules, value: number): number {
  const { min, max, step } = COMBAT_RULE_LIMITS[key];
  const stepped = Math.round(value / step) * step;
  // Arrondi du pas en virgule flottante (0,1 × 3 = 0,30000000000000004).
  const clean = Number(stepped.toFixed(6));
  return Math.min(max, Math.max(min, clean));
}

// Règles sûres : chaque valeur absente ou invalide reprend la valeur par défaut, les autres sont ramenées dans leurs bornes.
export function normalizeCombatRules(value: unknown): CombatRules {
  const source = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const rules = { ...DEFAULT_COMBAT_RULES };
  for (const key of Object.keys(DEFAULT_COMBAT_RULES) as (keyof CombatRules)[]) {
    const v = source[key];
    if (typeof v === "number" && Number.isFinite(v)) rules[key] = clampRule(key, v);
  }
  return rules;
}

export const COMBAT_RULES: CombatRules = normalizeCombatRules(file);
