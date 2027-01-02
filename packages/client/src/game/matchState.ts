import type { TornadoShown } from "./duneFx";
import type { TrapShown } from "./trapFx";
import type { SmokeShown } from "./smokeFx";
import type { ShelterShown } from "./umbrellasAway";
import type { MatchPhase, PartyAnnounce, PartyPlace, Purse } from "@arena/shared";

// Ce que le client lit de l'état de la partie synchronisé par le serveur (voir server/src/state.ts). Avant le premier
// état reçu, les champs sont encore absents (phase comprise) : ce type décrit l'état une fois reçu, d'où les tests
// défensifs restés à quelques endroits.
export interface MatchStateView {
  phase: MatchPhase;
  phaseTimeLeft: number;
  winner: number;
  // Horloge du serveur (ms), avancée à chaque tick.
  time: number;
  // Rayon de la zone de jeu qui se resserre (0 : aucun).
  shrinkRadius?: number;
  // 3v3 format (see server/src/state.ts): round, rounds won, result of the round, camera over the arena, gates up,
  // players of each team in the lobby.
  round?: number;
  wins0?: number;
  wins1?: number;
  roundWinner?: number;
  // Id of its best player ("" while it is played).
  roundBest?: string;
  botsAuto?: boolean;
  intro?: boolean;
  gatesOpen?: boolean;
  // The shop is open; what each player holds (the other team's: told when the gates rise).
  shop?: boolean;
  purses?: Map<string, PurseView>;
  // Banana peels on the sand.
  peels?: Map<string, { x: number; z: number; team: number }>;
  humans0?: number;
  humans1?: number;
  // Écran de chargement : progression de chaque joueur de la partie.
  loading?: Map<string, { name: string; team: number; isBot: boolean; progress: number }>;
  // Ice walls, rifts, pillars and nets (see WallKind), by number.
  iceWalls?: Map<string, IceWallView>;
  // Umbrellas planted (the Dawn Blade's), by number.
  shelters?: Map<string, ShelterShown>;
  // The Nightrunners' smoke.
  smokes?: Map<string, SmokeShown>;
  // The Nightrunner's traps, the Mirage's sand tornadoes.
  traps?: Map<string, TrapShown>;
  tornadoes?: Map<string, TornadoShown>;
  // The Builders' sticks of dynamite.
  dynamites?: Map<string, { x: number; z: number; duration: number; team: number; owner: string; laidAt: number }>;
  // Private room (party "": public match), see server/src/state.ts.
  party?: string;
  partyMembers?: Map<string, { name: string; team: number; session: string; ready: boolean; leader: boolean; place: PartyPlace; asks: string; refusedBy: string }>;
  partyWins0?: number;
  partyWins1?: number;
  partyRound?: number;
  partyRoundWins0?: number;
  partyRoundWins1?: number;
  partyAnnounce?: PartyAnnounce;
  partyPassword?: string;
  partyHost?: string;
  // Come during the match, by session: they take the place of a bot when a round begins.
  entrants?: Map<string, { name: string; team: number; classId: string }>;
  // Those who only watch, by session: name, and seat in the stands.
  watchers?: Map<string, { name: string; place: number }>;
}

export interface PurseView extends Purse {
  ready: boolean;
  earned: number;
}

export interface IceWallView {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  half: number;
  duration: number;
  kind: string;
  team: number;
  owner?: string;
  pillar?: number;
}
