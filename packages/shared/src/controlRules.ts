// Règles du mode « contrôle de zones », réglées dans l'éditeur (onglet Mode de jeu, fichier controlRules.json) et lues
// par le serveur et le client.
import file from "./controlRules.json";

export interface ControlRules {
  // General combat settings (all modes, 3v3 included). Global cooldown (s): after any ability, the others wait this
  // long (decided on 2026-12-20). Stopping a song does not start it, and a melee technique waits for it before it
  // fires.
  globalCooldown: number;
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
  // Délai (s) entre la mort d'un joueur et son retour dans sa zone de départ.
  respawnInterval: number;
  // Durée (min) de la partie avant la mort définitive pour les deux camps.
  matchMinutes: number;
  // Rayon (m) de la zone protégée autour de chaque zone de départ : aucun sort ni coup à travers sa limite, dans un
  // sens comme dans l'autre, et rien à y ramasser.
  spawnProtectionRadius: number;
  // Resserrement (à la finale ou à la fin du temps) : rayon final (m) autour du centre de la carte, durée (s), et part
  // des points de vie perdue chaque seconde hors de la zone (%).
  shrinkMinRadius: number;
  shrinkSeconds: number;
  shrinkDamagePercent: number;
  // Bots : poids du tirage de la stratégie de chaque équipe (au début du combat et à chaque zone prise) entre deux
  // groupes, bloc et rôles par classe (voir server/src/bots/zonePlanner.ts).
  botWeightGroups: number;
  botWeightBloc: number;
  botWeightRoles: number;
  // Bots : détour accepté (m) pour ramasser un soleil ou une lune en chemin, et rayon (m) où ils vont en chercher quand
  // la zone qu'ils tiennent est calme (dans les zones voisines, neutres ou adverses : rien à ramasser dans la sienne).
  botPickupDetour: number;
  botRoamRange: number;
  // Commandant des bots (décidé le 2026-12-08, voir server/src/bots/commander.ts) : 1, chaque équipe de bots note ses
  // objectifs toutes les secondes et répartit ses bots ; 0, l'ancien tirage au sort ci-dessus.
  botCommander: number;
  // Note de chaque objectif : prendre une zone neutre, prendre une zone adverse, défendre une zone attaquée, garder une
  // zone tenue et calme, ramasser les soleils ou lunes.
  botScoreCapture: number;
  botScoreSteal: number;
  botScoreDefend: number;
  botScoreHold: number;
  botScorePickups: number;
  // Points retirés par tranche de 10 m entre un bot (ou son équipe) et l'objectif ; bonus de l'objectif déjà en cours
  // (pour ne pas en changer sans cesse) ; bonus des zones adverses quand tous les adversaires sont morts (au prorata
  // des morts) ; bonus de l'objectif le plus proche du chef humain de l'équipe.
  botDistanceCost: number;
  botCommitBonus: number;
  botPushBonus: number;
  botHumanPull: number;
  // Taille minimale d'un groupe d'attaque (zone adverse, ou zone où des ennemis sont en vue) ; gardiens laissés sur
  // chaque zone tenue et calme (0 par défaut : en duel contre l'ancien tirage, 73 % de victoires sans gardien contre
  // 59 % avec un) ; rayon (m) du regroupement : un bot en route attend ses coéquipiers à la zone de repli
  // tant que le groupe n'est pas au complet dans ce rayon (0 : chacun y va seul).
  botGroupMin: number;
  botGuards: number;
  botRegroupRadius: number;
  // Équipe décimée (décidé le 2026-12-09) : avec moins de bots en vie que ceci, l'équipe ne retourne pas au combat au
  // compte-gouttes ; ceux qui réapparaissent attendent à la zone de repli d'être assez nombreux (0 : chacun repart seul).
  botRegroupAlive: number;
  // Cible désignée : 1, les bots d'un même groupe attaquent le même ennemi (le plus fragile à leur portée) ; 0, chacun
  // choisit sa cible.
  botFocus: number;
  // Le Kraken comme objectif du commandant (décidé le 2026-12-09) : note de départ de l'objectif (0 : jamais ; elle
  // monte quand les adversaires sont morts ou occupés loin de lui et quand il est entamé, baisse avec les ennemis en vue
  // près de lui, voir bots/commander.ts ; jamais pendant qu'une zone de son camp est attaquée), et nombre de bots qu'il
  // faut pouvoir y envoyer ensemble (5 depuis le Jet des abysses revu le 2026-12-09 ; 7 auparavant).
  botScoreBoss: number;
  botBossGroup: number;
  // Décisions par scores (les cinq classes) : 1, le bot note ses actions possibles et joue la meilleure (une urgence
  // n'attend pas la fin d'une hésitation) ; 0, l'ancienne liste de priorités.
  botScores: number;
  // Imperfections des bots : délai (s) pour remarquer un ennemi qui apparaît, entre ces deux valeurs ; décisions sautées
  // (hésitation, %) ; cibles prises au hasard (%).
  botReactionMin: number;
  botReactionMax: number;
  botHesitation: number;
  botWrongTarget: number;
  // Boss neutre (le Kraken, décidé le 2026-12-06) : apparition (minutes de combat), points de vie, Fracas des abysses
  // (colonnes d'eau sous ses cibles, revu le 2026-12-07 : dégâts, rayon d'une colonne, intervalle, préavis des ronds au
  // sol, portée : une colonne sous chaque ennemi à moins de bossSlamReach m de lui, aucun Fracas sinon (2026-12-08),
  // temps en l'air), Jet des abysses (bolts de poison sur sa cible : dégâts à l'impact, dégâts du poison sur
  // bossBoltDotSeconds, intervalle entre deux salves de 3 ; revu le 2026-12-09 : 200 à l'impact au lieu de 150, toutes
  // les 6 s au lieu de 8, à la place de l'ancien tir de base de 800 toutes les 2,5 s, retiré), régénération (PV/s) quand personne n'est à portée, bonus de dégâts (%) du camp qui l'achève et sa durée (s).
  bossSpawnMinutes: number;
  bossHp: number;
  bossSlamDamage: number;
  bossSlamRadius: number;
  bossSlamInterval: number;
  bossSlamWarning: number;
  bossSlamReach: number;
  bossSlamLift: number;
  bossBoltDamage: number;
  bossBoltDot: number;
  bossBoltDotSeconds: number;
  bossBoltInterval: number;
  bossRegen: number;
  bossBuffPercent: number;
  bossBuffSeconds: number;
}

export const DEFAULT_CONTROL_RULES: ControlRules = {
  captureRadius: 8,
  captureSeconds: 30,
  neutralizeSeconds: 30,
  crowdFull: 3,
  crowdSpeed: 2,
  zoneIncomePerMinute: 100,
  killReward: 25,
  pickupInterval: 12,
  pickupValue: 25,
  pickupMaxPerZone: 5,
  victoryThreshold: 1000,
  respawnInterval: 60,
  matchMinutes: 15,
  spawnProtectionRadius: 15,
  shrinkMinRadius: 25,
  shrinkSeconds: 120,
  shrinkDamagePercent: 10,
  botWeightGroups: 40,
  botWeightBloc: 30,
  botWeightRoles: 30,
  botPickupDetour: 25,
  botRoamRange: 40,
  botCommander: 1,
  botScoreCapture: 100,
  botScoreSteal: 120,
  botScoreDefend: 150,
  botScoreHold: 30,
  botScorePickups: 40,
  botDistanceCost: 10,
  botCommitBonus: 30,
  botPushBonus: 80,
  botHumanPull: 50,
  botGroupMin: 3,
  botGuards: 0,
  botRegroupRadius: 25,
  botRegroupAlive: 4,
  botFocus: 1,
  botScoreBoss: 60,
  botBossGroup: 5,
  botScores: 1,
  globalCooldown: 0.75,
  botReactionMin: 0.3,
  botReactionMax: 0.8,
  botHesitation: 15,
  botWrongTarget: 15,
  bossSpawnMinutes: 2,
  bossHp: 15000,
  bossSlamDamage: 900,
  bossSlamRadius: 1.5,
  bossSlamInterval: 6.5,
  bossSlamWarning: 2,
  bossSlamReach: 10,
  bossSlamLift: 1,
  bossBoltDamage: 200,
  bossBoltDot: 300,
  bossBoltDotSeconds: 10,
  bossBoltInterval: 6,
  bossRegen: 1000,
  bossBuffPercent: 20,
  bossBuffSeconds: 120,
};

// Bornes de chaque réglage (l'éditeur s'y tient ; un fichier modifié à la main y est ramené).
export const CONTROL_RULE_LIMITS: Record<keyof ControlRules, { min: number; max: number; step: number }> = {
  captureRadius: { min: 2, max: 30, step: 0.5 },
  captureSeconds: { min: 1, max: 300, step: 1 },
  neutralizeSeconds: { min: 1, max: 300, step: 1 },
  crowdFull: { min: 1, max: 8, step: 1 },
  crowdSpeed: { min: 1, max: 5, step: 0.1 },
  zoneIncomePerMinute: { min: 0, max: 1000, step: 5 },
  killReward: { min: 0, max: 500, step: 5 },
  pickupInterval: { min: 1, max: 300, step: 1 },
  pickupValue: { min: 0, max: 500, step: 1 },
  pickupMaxPerZone: { min: 0, max: 20, step: 1 },
  victoryThreshold: { min: 50, max: 10000, step: 50 },
  respawnInterval: { min: 5, max: 300, step: 5 },
  matchMinutes: { min: 1, max: 60, step: 1 },
  spawnProtectionRadius: { min: 0, max: 60, step: 1 },
  shrinkMinRadius: { min: 5, max: 150, step: 1 },
  shrinkSeconds: { min: 10, max: 600, step: 5 },
  shrinkDamagePercent: { min: 0, max: 100, step: 1 },
  botWeightGroups: { min: 0, max: 100, step: 5 },
  botWeightBloc: { min: 0, max: 100, step: 5 },
  botWeightRoles: { min: 0, max: 100, step: 5 },
  botPickupDetour: { min: 0, max: 80, step: 1 },
  botRoamRange: { min: 0, max: 120, step: 1 },
  botCommander: { min: 0, max: 1, step: 1 },
  botScoreCapture: { min: 0, max: 500, step: 5 },
  botScoreSteal: { min: 0, max: 500, step: 5 },
  botScoreDefend: { min: 0, max: 500, step: 5 },
  botScoreHold: { min: 0, max: 500, step: 5 },
  botScorePickups: { min: 0, max: 500, step: 5 },
  botDistanceCost: { min: 0, max: 100, step: 1 },
  botCommitBonus: { min: 0, max: 200, step: 5 },
  botPushBonus: { min: 0, max: 500, step: 5 },
  botHumanPull: { min: 0, max: 500, step: 5 },
  botGroupMin: { min: 1, max: 8, step: 1 },
  botGuards: { min: 0, max: 4, step: 1 },
  botRegroupRadius: { min: 0, max: 60, step: 1 },
  botRegroupAlive: { min: 0, max: 10, step: 1 },
  botFocus: { min: 0, max: 1, step: 1 },
  botScoreBoss: { min: 0, max: 300, step: 5 },
  botBossGroup: { min: 1, max: 10, step: 1 },
  botScores: { min: 0, max: 1, step: 1 },
  globalCooldown: { min: 0, max: 3, step: 0.05 },
  botReactionMin: { min: 0, max: 3, step: 0.05 },
  botReactionMax: { min: 0, max: 3, step: 0.05 },
  botHesitation: { min: 0, max: 80, step: 1 },
  botWrongTarget: { min: 0, max: 80, step: 1 },
  bossSpawnMinutes: { min: 0, max: 60, step: 0.5 },
  bossHp: { min: 1000, max: 100000, step: 500 },
  bossSlamDamage: { min: 0, max: 5000, step: 50 },
  bossSlamRadius: { min: 1, max: 20, step: 0.5 },
  bossSlamInterval: { min: 2, max: 60, step: 0.5 },
  bossSlamWarning: { min: 0.5, max: 5, step: 0.1 },
  bossSlamReach: { min: 3, max: 30, step: 0.5 },
  bossSlamLift: { min: 0, max: 3, step: 0.1 },
  bossBoltDamage: { min: 0, max: 2000, step: 10 },
  bossBoltDot: { min: 0, max: 3000, step: 10 },
  bossBoltDotSeconds: { min: 1, max: 30, step: 1 },
  bossBoltInterval: { min: 2, max: 60, step: 0.5 },
  bossRegen: { min: 0, max: 10000, step: 50 },
  bossBuffPercent: { min: 0, max: 100, step: 1 },
  bossBuffSeconds: { min: 10, max: 600, step: 5 },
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
