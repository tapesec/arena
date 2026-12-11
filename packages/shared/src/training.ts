import type { ClassId } from "./classes";

// Étapes du tutoriel (décidé le 2026-12-11), jouées dans l'ordre sur l'arène d'entraînement (voir
// server/src/TrainingRoom.ts) : la salle sait à quelle étape on en est et l'annonce au client par le message
// TRAINING_STEP_MESSAGE ; le client affiche la bulle de l'étape (ses textes, et l'élément de l'interface qu'elle
// montre).
//   explain : une explication ; le combat est en pause, le bouton « Suivant » (TRAINING_NEXT_MESSAGE) passe à la suite.
//   action : le joueur doit faire quelque chose (cibler, frapper, lancer un sort…) ; la salle passe à la suite quand
//   c'est fait.
export type TrainingStepKind = "explain" | "action";

export interface TrainingStep {
  id: string;
  kind: TrainingStepKind;
  // Classe du joueur pendant l'étape : le corps à corps d'abord (Gardien), puis un lanceur de sorts (Arcaniste).
  classId: ClassId;
}

export const TRAINING_STEPS = [
  // Gardien : la cible, l'attaque automatique, les indicateurs, une technique, le stun.
  { id: "welcome", kind: "explain", classId: "gardien" },
  { id: "target", kind: "action", classId: "gardien" },
  { id: "autoAttack", kind: "action", classId: "gardien" },
  { id: "autoAttackDone", kind: "explain", classId: "gardien" },
  { id: "targetFrame", kind: "explain", classId: "gardien" },
  { id: "enemyMarker", kind: "explain", classId: "gardien" },
  { id: "powerStrike", kind: "action", classId: "gardien" },
  { id: "abilities", kind: "explain", classId: "gardien" },
  { id: "shieldBash", kind: "action", classId: "gardien" },
  { id: "stunned", kind: "explain", classId: "gardien" },
  // Arcaniste : l'incantation, le root et ce qui le casse, l'interruption par les coups, la Concentration.
  { id: "arcanist", kind: "explain", classId: "arcaniste" },
  { id: "firebolt", kind: "action", classId: "arcaniste" },
  { id: "casting", kind: "explain", classId: "arcaniste" },
  { id: "frostNova", kind: "action", classId: "arcaniste" },
  { id: "rooted", kind: "explain", classId: "arcaniste" },
  { id: "breakRoot", kind: "action", classId: "arcaniste" },
  { id: "rootBroken", kind: "explain", classId: "arcaniste" },
  { id: "interrupt", kind: "action", classId: "arcaniste" },
  { id: "interrupted", kind: "explain", classId: "arcaniste" },
  { id: "concentration", kind: "action", classId: "arcaniste" },
  { id: "done", kind: "explain", classId: "arcaniste" },
] as const satisfies readonly TrainingStep[];

export type TrainingStepId = (typeof TRAINING_STEPS)[number]["id"];

// Messages de la salle du tutoriel : l'étape en cours (serveur vers client, { step }), et « Suivant » (client vers
// serveur, sur une étape d'explication).
export const TRAINING_STEP_MESSAGE = "trainingStep";
export const TRAINING_NEXT_MESSAGE = "trainingNext";

// Identifiant et nom du PNJ de l'arène d'entraînement.
export const TRAINING_NPC_ID = "pnj";
