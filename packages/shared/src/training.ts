import type { ClassId } from "./classes";

// Étapes du tutoriel (décidé le 2026-12-11), jouées dans l'ordre sur l'arène d'entraînement (voir
// server/src/TrainingRoom.ts) : la salle sait à quelle étape on en est et l'annonce au client par le message
// TRAINING_STEP_MESSAGE ; le client affiche la bulle de l'étape (ses textes, et l'élément de l'interface qu'elle
// montre).
//   explain : une explication ; le combat est en pause, le bouton « Suivant » (TRAINING_NEXT_MESSAGE) passe à la suite.
//   Certaines explications laissent le combat tourner (voir TrainingRoom) et peuvent attendre un événement avant de
//   proposer « Suivant » : le message de l'étape porte alors wait: true, puis wait: false.
//   action : le joueur doit faire quelque chose (cibler, frapper, lancer un sort…) ; la salle passe à la suite quand
//   c'est fait.
export type TrainingStepKind = "explain" | "action";

export interface TrainingStep {
  id: string;
  kind: TrainingStepKind;
  // Classe du joueur pendant l'étape : le corps à corps (Gardien), un lanceur de sorts (Arcaniste), puis un soigneur
  // (Prêtre).
  classId: ClassId;
  // Compétence dont parle l'étape : sa touche dans le texte, sa case mise en avant. Pendant le tutoriel, la barre ne
  // montre que les compétences déjà présentées pour la classe en cours (toutes à l'étape « abilities »).
  ability?: string;
  // Étape de rattrapage, hors du fil (ni comptée ni atteinte par « Suivant ») : la salle y envoie le joueur qui a
  // échoué, et son bouton « Recommencer » le ramène à l'étape retry.
  retry?: string;
}

export const TRAINING_STEPS = [
  // Se déplacer, avant tout le reste (le personnage est déjà un Gardien).
  { id: "move", kind: "action", classId: "gardien" },
  // Gardien : la cible, l'attaque automatique, une technique, le stun, puis les indicateurs (le cadre de la cible
  // montre alors l'icône du stun).
  { id: "welcome", kind: "explain", classId: "gardien" },
  { id: "target", kind: "action", classId: "gardien" },
  { id: "autoAttack", kind: "action", classId: "gardien" },
  { id: "autoAttackDone", kind: "explain", classId: "gardien" },
  { id: "enemyMarker", kind: "explain", classId: "gardien" },
  { id: "powerStrike", kind: "action", classId: "gardien", ability: "powerStrike" },
  { id: "shieldBash", kind: "action", classId: "gardien", ability: "shieldBash" },
  { id: "stunned", kind: "explain", classId: "gardien" },
  { id: "targetFrame", kind: "explain", classId: "gardien" },
  // Arcaniste : l'incantation, le root et ce qui le casse, l'interruption par les coups, la Concentration.
  { id: "arcanist", kind: "explain", classId: "arcaniste" },
  { id: "firebolt", kind: "action", classId: "arcaniste", ability: "firebolt" },
  { id: "casting", kind: "explain", classId: "arcaniste" },
  { id: "frostNova", kind: "action", classId: "arcaniste", ability: "frostNova" },
  { id: "rooted", kind: "explain", classId: "arcaniste" },
  { id: "breakRoot", kind: "action", classId: "arcaniste", ability: "firebolt" },
  { id: "rootBroken", kind: "explain", classId: "arcaniste" },
  { id: "interrupt", kind: "action", classId: "arcaniste", ability: "firebolt" },
  { id: "interrupted", kind: "explain", classId: "arcaniste" },
  { id: "concentration", kind: "action", classId: "arcaniste", ability: "concentration" },
  { id: "concentrated", kind: "explain", classId: "arcaniste", ability: "firebolt" },
  { id: "concentrationCast", kind: "action", classId: "arcaniste", ability: "firebolt" },
  { id: "arcanistDone", kind: "explain", classId: "arcaniste" },
  // Prêtre : cibler un allié, le soigner, le soigner sous les coups de Brakk, le buffer ; puis la barre complète, et
  // la partie.
  { id: "priest", kind: "explain", classId: "pretre" },
  { id: "targetAlly", kind: "action", classId: "pretre" },
  { id: "heal", kind: "action", classId: "pretre", ability: "heal" },
  { id: "protect", kind: "action", classId: "pretre", ability: "heal" },
  // Aldric est mort sous les coups de Brakk : le joueur reprend l'étape protect.
  { id: "allyDied", kind: "explain", classId: "pretre", retry: "protect" },
  { id: "buff", kind: "action", classId: "pretre", ability: "buffHp" },
  { id: "buffed", kind: "explain", classId: "pretre" },
  { id: "abilities", kind: "explain", classId: "pretre" },
  { id: "done", kind: "explain", classId: "pretre" },
] as const satisfies readonly TrainingStep[];

export type TrainingStepId = (typeof TRAINING_STEPS)[number]["id"];

// Messages de la salle du tutoriel : l'étape en cours (serveur vers client, { step }), et « Suivant » (client vers
// serveur, sur une étape d'explication).
export const TRAINING_STEP_MESSAGE = "trainingStep";
export const TRAINING_NEXT_MESSAGE = "trainingNext";

// Identifiant et nom du PNJ de l'arène d'entraînement.
export const TRAINING_NPC_ID = "pnj";
// Allié blessé de la partie Prêtre.
export const TRAINING_ALLY_ID = "allie";

// Étapes du fil (sans les rattrapages), pour « Étape n sur total » et pour « Suivant ».
export const TRAINING_PATH: readonly TrainingStepId[] = (TRAINING_STEPS as readonly TrainingStep[]).filter((step) => !step.retry).map((step) => step.id as TrainingStepId);

// Compétences présentées jusqu'à cette étape, pour la classe de l'étape ; null : toute la barre (étape « abilities »
// et suivantes).
export function trainingAbilities(stepId: TrainingStepId): Set<string> | null {
  const index = TRAINING_STEPS.findIndex((step) => step.id === stepId);
  const abilitiesAt = TRAINING_STEPS.findIndex((step) => step.id === "abilities");
  if (index < 0 || index >= abilitiesAt) return null;
  const classId = TRAINING_STEPS[index].classId;
  const shown = new Set<string>();
  for (const step of TRAINING_STEPS.slice(0, index + 1) as readonly TrainingStep[]) {
    if (step.classId === classId && step.ability) shown.add(step.ability);
  }
  return shown;
}
