import type { ClassId } from "./classes";
import type { OrderId } from "./orders";
import { forwardOf, rightOf } from "./movement";

// Étapes du tutoriel (décidé le 2026-12-11), jouées dans l'ordre sur l'arène d'entraînement (voir
// server/src/TrainingRoom.ts) : la salle sait à quelle étape on en est et l'annonce au client par le message
// TRAINING_STEP_MESSAGE ; le client affiche la bulle de l'étape (ses textes, et l'élément de l'interface qu'elle
// montre).
//   explain : une explication ; le combat est en pause, le bouton « Suivant » (TRAINING_NEXT_MESSAGE) passe à la suite.
//   Certaines explications laissent le combat tourner (voir TrainingRoom).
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

// Titre à l'arrivée dans le tutoriel (voir client/src/hud/TrainingBar) : pendant ce temps, la salle est figée (le joueur
// ne bouge pas) et la première étape n'a pas commencé.
export const TRAINING_INTRO_SECONDS = 3.5;

// Move step, in two parts (decided 2026-12-13). On a keyboard, the player first presses each movement key once; the
// client then sends TRAINING_KEYS_DONE_MESSAGE (on touch, right away). Then glowing circles to walk into, one after the
// other, in a triangle: straight ahead, back and to the left, then back and to the right onto the spawn point (forward,
// backward and diagonal moves). Directions as seen on screen: the fixed camera stands behind the spawn facing (see
// Game.updateCamera). The room says which circle is current with TRAINING_WAYPOINT_MESSAGE ({ index }: 0 when the
// circles appear, the length of the list once done).
export const TRAINING_KEYS_DONE_MESSAGE = "trainingKeysDone";
export const TRAINING_WAYPOINT_MESSAGE = "trainingWaypoint";
// Distance (metres) of the first circle ahead of the spawn point (Brakk stands 7 m ahead, at the centre).
const MOVE_WAYPOINT_AHEAD = 3.5;
// Second circle: this far to the left, and this far ahead of the spawn point.
const MOVE_WAYPOINT_SIDE = 3.5;
const MOVE_WAYPOINT_SIDE_AHEAD = 1;
// Radius (metres) of a circle: the player is in it when its centre is within this distance.
export const MOVE_WAYPOINT_RADIUS = 1.2;

export function moveWaypoints(start: { x: number; z: number }, facing: number): { x: number; z: number }[] {
  const right = rightOf(facing);
  const ahead = forwardOf(facing);
  const at = (forward: number, side: number) => ({ x: start.x + ahead.x * forward + right.x * side, z: start.z + ahead.z * forward + right.z * side });
  return [at(MOVE_WAYPOINT_AHEAD, 0), at(MOVE_WAYPOINT_SIDE_AHEAD, -MOVE_WAYPOINT_SIDE), { x: start.x, z: start.z }];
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
  { id: "powerStrike", kind: "action", classId: "gardien", ability: "powerStrike" },
  { id: "shieldBash", kind: "action", classId: "gardien", ability: "shieldBash" },
  { id: "stunned", kind: "explain", classId: "gardien" },
  { id: "targetFrame", kind: "explain", classId: "gardien" },
  // Arcaniste : l'incantation, le root et ce qui le casse, le recul de l'incantation sous les coups, la Concentration (activée puis
  // suivie d'un Trait de feu, dans la même étape).
  { id: "arcanist", kind: "explain", classId: "arcaniste" },
  { id: "firebolt", kind: "action", classId: "arcaniste", ability: "firebolt" },
  { id: "frostNova", kind: "action", classId: "arcaniste", ability: "frostNova" },
  { id: "rooted", kind: "explain", classId: "arcaniste" },
  { id: "breakRoot", kind: "action", classId: "arcaniste", ability: "firebolt" },
  { id: "rootBroken", kind: "explain", classId: "arcaniste" },
  { id: "interrupt", kind: "action", classId: "arcaniste", ability: "firebolt" },
  { id: "interrupted", kind: "explain", classId: "arcaniste" },
  { id: "concentration", kind: "action", classId: "arcaniste", ability: "concentration" },
  { id: "arcanistDone", kind: "explain", classId: "arcaniste" },
  // Prêtre : cibler un allié, le soigner, le soigner sous les coups de Brakk, le buffer.
  { id: "priest", kind: "explain", classId: "pretre" },
  { id: "targetAlly", kind: "action", classId: "pretre" },
  { id: "heal", kind: "action", classId: "pretre", ability: "heal" },
  { id: "protect", kind: "action", classId: "pretre", ability: "heal" },
  // Aldric est mort sous les coups de Brakk : le joueur reprend l'étape protect.
  { id: "allyDied", kind: "explain", classId: "pretre", retry: "protect" },
  { id: "buff", kind: "action", classId: "pretre", ability: "buffHp" },
  { id: "buffed", kind: "explain", classId: "pretre" },
  // Objectifs d'une partie, de nouveau en Gardien (décidé le 2026-12-12), le barde du camp expliquant : les deux camps et les trois zones sur la carte des
  // parties, la nuit du Crépuscule, une stèle à prendre au centre de l'arène (Brakk vient la disputer), un soleil à
  // ramasser, la finale ; puis deux bots alliés (une Lame, un Arcaniste) contre trois ennemis : « Prenez A » à un allié,
  // « Assistez-moi » sur un ennemi, jusqu'à sa mort. Enfin la barre complète, et la partie.
  { id: "camps", kind: "explain", classId: "gardien" },
  { id: "zones", kind: "explain", classId: "gardien" },
  { id: "dusk", kind: "explain", classId: "gardien" },
  { id: "capture", kind: "action", classId: "gardien" },
  { id: "contested", kind: "action", classId: "gardien", ability: "powerStrike" },
  { id: "pickup", kind: "action", classId: "gardien" },
  { id: "final", kind: "explain", classId: "gardien" },
  { id: "bots", kind: "explain", classId: "gardien" },
  { id: "orderTake", kind: "action", classId: "gardien" },
  { id: "orderAssist", kind: "action", classId: "gardien" },
  { id: "finish", kind: "action", classId: "gardien" },
  { id: "abilities", kind: "explain", classId: "gardien" },
  { id: "done", kind: "explain", classId: "gardien" },
] as const satisfies readonly TrainingStep[];

export type TrainingStepId = (typeof TRAINING_STEPS)[number]["id"];

// Messages de la salle du tutoriel : l'étape en cours (serveur vers client, { step }), et « Suivant » (client vers
// serveur, sur une étape d'explication).
export const TRAINING_STEP_MESSAGE = "trainingStep";
export const TRAINING_NEXT_MESSAGE = "trainingNext";
// Le joueur quitte le tutoriel par un bouton (client vers serveur, { reason }) : « Passer le tutoriel » (skip) ou
// « Jouer une partie » à la dernière étape (done). Sans ce message, il a fermé la page ou perdu la connexion. Pour
// l'entonnoir du tutoriel (voir TrainingRoom, télémétrie).
export const TRAINING_END_MESSAGE = "trainingEnd";
export type TrainingEndReason = "skip" | "done";
// Comment le tutoriel a été lancé : d'office à la première visite, ou par le bouton de l'accueil.
export type TrainingOrigin = "first" | "button";

// Identifiant et nom du PNJ de l'arène d'entraînement.
export const TRAINING_NPC_ID = "pnj";
// Allié blessé de la partie Prêtre.
export const TRAINING_ALLY_ID = "allie";

// Stèle de l'arène d'entraînement (partie « objectifs ») et rayon de son cercle de prise, plus petit qu'en partie.
export const TRAINING_STELE = { x: 0, z: 0 };
export const TRAINING_CAPTURE_RADIUS = 5;

// Ordre à donner à chaque étape de la roue d'ordres (le seul qu'elle laisse choisir).
export const TRAINING_ORDERS: Partial<Record<TrainingStepId, OrderId>> = { orderTake: "takeA", orderAssist: "assist" };
// Étapes où l'arène est passée dans l'ambiance du Crépuscule (la nuit tombe à « dusk ») : la lumière y suit ensuite le
// camp qui tient la stèle, comme en partie.
export function trainingDusk(stepId: TrainingStepId): boolean {
  const index = TRAINING_STEPS.findIndex((step) => step.id === stepId);
  return index >= TRAINING_STEPS.findIndex((step) => step.id === "dusk") && index < TRAINING_STEPS.findIndex((step) => step.id === "abilities");
}
// La stèle de l'arène est en place (à partir de l'étape capture).
export function trainingStele(stepId: TrainingStepId): boolean {
  return TRAINING_STEPS.findIndex((step) => step.id === stepId) >= TRAINING_STEPS.findIndex((step) => step.id === "capture");
}

// Étapes du fil (sans les rattrapages), pour « Suivant ».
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
