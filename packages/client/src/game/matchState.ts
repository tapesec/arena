import type { MatchPhase } from "@arena/shared";

// Ce que le client lit de l'état de la partie synchronisé par le serveur (voir server/src/state.ts). Avant le premier
// état reçu, les champs sont encore absents (phase comprise) : ce type décrit l'état une fois reçu, d'où les tests
// défensifs restés à quelques endroits.
export interface MatchStateView {
  phase: MatchPhase;
  phaseTimeLeft: number;
  playerCount: number;
  matchSize: number;
  winner: number;
  campSwap: boolean;
  alive0: number;
  alive1: number;
  teamSize: number;
  // Horloge du serveur (ms), avancée à chaque tick.
  time: number;
  // Contrôle de zones (server/src/state.ts) : zones A, B, C, ressources de chaque camp (0 : l'Aube, 1 : le Crépuscule),
  // soleils et lunes au sol.
  zones?: ArrayLike<{ owner: number; capturer: number; progress: number; contested: boolean }>;
  resources0?: number;
  resources1?: number;
  pickups?: Map<string, { x: number; z: number; zone: number }>;
  // Finale (des morts sont définitives), temps restant de la partie, camps qui réapparaissent
  // encore (bit 0 : l'Aube, bit 1 : le Crépuscule), rayon de la zone de jeu qui se resserre (0 : aucun).
  final?: boolean;
  matchTimeLeft?: number;
  respawning?: number;
  shrinkRadius?: number;
  // Annonce de la finale : secondes de pause qui restent (0 : le combat tourne).
  pauseLeft?: number;
  // 3v3 format (see server/src/state.ts): round, rounds won, result of the round, camera on the gates, gates up,
  // players of each team in the lobby.
  round?: number;
  wins0?: number;
  wins1?: number;
  roundWinner?: number;
  // Id of its best player ("" while it is played).
  roundBest?: string;
  intro?: boolean;
  gatesOpen?: boolean;
  humans0?: number;
  humans1?: number;
  // Écran de chargement : progression de chaque joueur de la partie.
  loading?: Map<string, { name: string; team: number; isBot: boolean; progress: number }>;
  // Ice walls standing (the Arcanist's Ice Wall), by number.
  iceWalls?: Map<string, IceWallView>;
}

interface IceWallView {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  half: number;
  duration: number;
  team: number;
}
