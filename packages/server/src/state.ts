import { schema, t, type SchemaType } from "@colyseus/schema";

// Effet actif affiché par les clients (durée restante en secondes, -1 = permanent).
export const EffectState = schema(
  {
    kind: t.string().default(""),
    remaining: t.float32().default(0),
    // Durée totale à la pose ou au dernier rafraîchissement (-1 = permanent) : cadran qui se vide dans le HUD.
    duration: t.float32().default(-1),
    // Joueur à l'origine de l'effet (affichage du lien entre un Gardien et son protégé).
    source: t.string().default(""),
    // Valeur propre à l'effet (part de vitesse perdue d'un snare) : le client en a besoin pour prédire son déplacement.
    value: t.float32().default(0),
  },
  "EffectState",
);
export type EffectState = SchemaType<typeof EffectState>;

// Avancement du chargement d'un joueur (écran de chargement) : visible de tous, adversaires compris, sans la classe.
export const LoadingState = schema(
  {
    name: t.string().default(""),
    team: t.uint8().default(0),
    isBot: t.boolean().default(false),
    // En pourcentage (les bots n'ont rien à charger : 100).
    progress: t.uint8().default(0),
  },
  "LoadingState",
);
export type LoadingState = SchemaType<typeof LoadingState>;

// A member of a private room (see party.ts), seen by all of them, whatever their camp. session: theirs in this room ("" if
// they are not in it); place: a PartyPlace; asks: number of the member of the other camp they want to trade places with, or "";
// refusedBy: the one who has just said no.
export const PartyMemberState = schema(
  {
    name: t.string().default(""),
    team: t.uint8().default(0),
    session: t.string().default(""),
    ready: t.boolean().default(false),
    leader: t.boolean().default(false),
    place: t.string().default("lobby"),
    asks: t.string().default(""),
    refusedBy: t.string().default(""),
  },
  "PartyMemberState",
);
export type PartyMemberState = SchemaType<typeof PartyMemberState>;

// An ice wall standing, or a Guardian's rift open (kind; see shared/iceWalls.ts): its middle line on the ground, half its
// thickness, and its life in seconds. Known to everyone: one's own character is held behind it.
export const IceWallState = schema(
  {
    x1: t.float32().default(0),
    z1: t.float32().default(0),
    x2: t.float32().default(0),
    z2: t.float32().default(0),
    half: t.float32().default(0),
    kind: t.string().default("ice"),
    duration: t.float32().default(0),
    team: t.uint8().default(0),
    owner: t.string().default(""),
    // The pillar whose shadow this is, or which lies here: its number when it stood (0: none).
    pillar: t.uint32().default(0),
  },
  "IceWallState",
);
export type IceWallState = SchemaType<typeof IceWallState>;

// An umbrella planted by a Dawn Blade: its place, the radius it shelters (m), its life (s), its team.
export const ShelterState = schema(
  {
    x: t.float32().default(0),
    z: t.float32().default(0),
    radius: t.float32().default(0),
    duration: t.float32().default(0),
    team: t.uint8().default(0),
  },
  "ShelterState",
);
export type ShelterState = SchemaType<typeof ShelterState>;

// A cloud of smoke of a Nightrunner: its place, its radius (m), its life (s), his team.
export const SmokeState = schema(
  {
    x: t.float32().default(0),
    z: t.float32().default(0),
    radius: t.float32().default(0),
    duration: t.float32().default(0),
    team: t.uint8().default(0),
  },
  "SmokeState",
);
export type SmokeState = SchemaType<typeof SmokeState>;

// A stick of dynamite laid by a Builder: its place, its life (s), his team, who he is. Everyone sees it.
export const DynamiteState = schema(
  {
    x: t.float32().default(0),
    z: t.float32().default(0),
    duration: t.float32().default(0),
    team: t.uint8().default(0),
    owner: t.string().default(""),
    // When it was laid (ms, as ArenaState.time): who arrives later sees its fuse burnt as far.
    laidAt: t.uint32().default(0),
  },
  "DynamiteState",
);
export type DynamiteState = SchemaType<typeof DynamiteState>;

// A trap of a Nightrunner: its place, his team, who he is, and how long it takes to be ready (s): his enemies lose sight of it then.
export const TrapState = schema(
  {
    x: t.float32().default(0),
    z: t.float32().default(0),
    team: t.uint8().default(0),
    owner: t.string().default(""),
    arms: t.float32().default(0),
    // When it was laid (time of the match): whoever arrives later does not see it being laid.
    laidAt: t.float32().default(0),
  },
  "TrapState",
);
export type TrapState = SchemaType<typeof TrapState>;

// A tornado of a Mirage: where it is now, its radius (m), its life (s), her team.
export const TornadoState = schema(
  {
    x: t.float32().default(0),
    z: t.float32().default(0),
    radius: t.float32().default(0),
    duration: t.float32().default(0),
    team: t.uint8().default(0),
  },
  "TornadoState",
);
export type TornadoState = SchemaType<typeof TornadoState>;

// L'état synchronisé automatiquement vers tous les clients.
// Colyseus n'envoie que les champs modifiés à chaque patch.
export const PlayerState = schema(
  {
    name: t.string().default(""),
    // Joueur contrôlé par le serveur.
    isBot: t.boolean().default(false),
    // 3v3 lobby: ready to start (the match starts when every player there is).
    ready: t.boolean().default(false),
    classId: t.string().default(""),
    // 3v3: the bar this player composed (see shared, writeBar; "": the starter one), or the one drawn for a bot. In the lobby, only its team sees it.
    bar: t.string().default(""),
    // A summoned unit (classId a SummonId, the Arcanist's fire elementals): who summoned it.
    owner: t.string().default(""),
    // A specter: the character it was, its class and its camp ("gardien-1").
    guise: t.string().default(""),
    team: t.uint8().default(0),
    x: t.float32().default(0),
    z: t.float32().default(0),
    // Orientation en radians (0 = vers +z, angle croissant en tournant à droite).
    facing: t.float32().default(0),
    // Verrou sur la cible : "stick" (la suivre : attaque ou technique de mêlée, voir CombatSystem.stickToEnemy), "" sinon.
    lock: t.string().default(""),
    // Prédiction du déplacement par le client : numéro de la dernière commande reçue, et temps de simulation passé
    // depuis sous cette commande.
    inputSeq: t.uint32().default(0),
    inputTime: t.float32().default(0),
    colorIndex: t.uint8().default(0),
    hp: t.uint16().default(0),
    maxHp: t.uint16().default(0),
    // Mode attaque activé : le personnage frappe sa cible dès qu'elle est à portée.
    attacking: t.boolean().default(false),
    // Technique de mêlée en attente du prochain coup d'arme ("" si aucune).
    queuedAbility: t.string().default(""),
    // Technique qui a porté au dernier coup d'arme : un combo qui la suit peut partir au coup suivant ("" si aucune).
    comboAbility: t.string().default(""),
    // Sa cible : le combo ne part que sur elle.
    comboTarget: t.string().default(""),
    // A reactive technique (Riposte) can be used: number of the block that opened it, 0 when closed.
    blockOpen: t.uint8().default(0),
    // Le Gardien fonce sur sa cible (Charge).
    charging: t.boolean().default(false),
    // Movement imposed by the server ("knockback", "pull", "leap"; "" none): the client stops predicting, and draws
    // the arc of a flight.
    forced: t.string().default(""),
    // Arc drawn in the air during that movement: top of the bell (meters, 0 on the ground) and seconds in the air.
    forcedHeight: t.float32().default(0),
    forcedAirTime: t.float32().default(0),
    // Disarmed: where its weapons lie (meaningful only while the "disarmed" effect lasts).
    weaponsX: t.float32().default(0),
    weaponsZ: t.float32().default(0),
    // Chant du Barde en cours (id de la compétence : speedSong, secondWind ; "" si aucun).
    song: t.string().default(""),
    // Incantation en cours ("" si aucune), visible de tous pour pouvoir l'interrompre.
    castAbility: t.string().default(""),
    castElapsed: t.float32().default(0),
    castDuration: t.float32().default(0),
    // Number of the cast, one more at each cast started: tells a new cast from one set back by a hit (see castPushback).
    castSeq: t.uint16().default(0),
    // Target of the cast in progress (session id; "" none): seen by all, so that a spell can mark it as it builds
    // (the circle of runes of Smite under its target).
    castTarget: t.string().default(""),
    effects: t.array(EffectState),
  },
  "PlayerState",
);
export type PlayerState = SchemaType<typeof PlayerState>;

// Private room: a member who came during the match, and takes the place of a bot when a round begins.
export const EntrantState = schema(
  {
    name: t.string().default(""),
    team: t.uint8().default(0),
    classId: t.string().default(""),
    bar: t.string().default(""),
  },
  "EntrantState",
);
export type EntrantState = SchemaType<typeof EntrantState>;

// Someone who watches the match from the stands: their name, and which seat (see client/src/spectators.ts, places).
export const WatcherState = schema({ name: t.string().default(""), place: t.uint8().default(0) }, "WatcherState");
export type WatcherState = SchemaType<typeof WatcherState>;

// What a player bought in the shop and has left to spend, by session like the players (see shared/shop.ts). Each team sees its
// own; that of the other one when the gates rise.
export const PurseState = schema(
  {
    money: t.uint16().default(0),
    crowd: t.string().default(""),
    potion: t.string().default(""),
    jewel: t.string().default(""),
    // Done with the shop: once every player is, the countdown starts.
    ready: t.boolean().default(false),
    // Earned since the round began, shown with its result.
    earned: t.uint16().default(0),
  },
  "PurseState",
);
export type PurseState = SchemaType<typeof PurseState>;

// A banana peel on the sand.
export const PeelState = schema({ x: t.float32().default(0), z: t.float32().default(0), team: t.uint8().default(0) }, "PeelState");
export type PeelState = SchemaType<typeof PeelState>;

export const ArenaState = schema(
  {
    // Phase de la partie (voir MatchPhase) et secondes restantes avant la suivante.
    phase: t.string().default("classSelect"),
    phaseTimeLeft: t.float32().default(0),
    // Temps de simulation écoulé, en millisecondes : le client en déduit la vitesse des autres joueurs (les mises à
    // jour arrivent irrégulièrement, parfois deux à la fois, et un tic ne dure pas toujours 50 ms).
    time: t.uint32().default(0),
    // Équipe gagnante une fois la partie terminée (-1 tant qu'il n'y en a pas).
    winner: t.int8().default(-1),
    // Filtrée par client (StateView) : dans la salle d'attente, chacun ne reçoit que les joueurs de son équipe.
    players: t.map(PlayerState).view(),
    // Rayon de la zone de jeu qui se resserre vers le centre de la carte (0 : pas de resserrement).
    shrinkRadius: t.float32().default(0),
    // 3v3 format (see shared/skirmish.ts, SkirmishRoom): round being played (1 for the first, 0 before), rounds won
    // by each team, result of the round (ROUND_RUNNING while it is played), the camera shows the gates (first round),
    // the gates of the pens are up, and players of each team in the lobby (the places bots do not hold).
    round: t.uint8().default(0),
    wins0: t.uint8().default(0),
    wins1: t.uint8().default(0),
    roundWinner: t.int8().default(-1),
    // Best player of the round that has just ended, both teams together ("" while it is played, or if nobody did anything).
    roundBest: t.string().default(""),
    intro: t.boolean().default(false),
    // The bots follow the skill of the players (false: the host picked their level): only then does the result move it.
    botsAuto: t.boolean().default(true),
    // The shop is open.
    shop: t.boolean().default(false),
    purses: t.map(PurseState).view(),
    peels: t.map(PeelState),
    gatesOpen: t.boolean().default(false),
    humans0: t.uint8().default(0),
    humans1: t.uint8().default(0),
    // Écran de chargement : tous les joueurs de la partie, sans filtre (rempli au lancement du chargement).
    loading: t.map(LoadingState),
    // Ice walls standing, by number (the Arcanist's Ice Wall).
    iceWalls: t.map(IceWallState),
    // Private room: its code ("" in a public match), its members, the matches won by each camp since it opened, and the
    // match still being played while this one is prepared (partyRound: 0 if there is none).
    // (During the match, neither the code nor the password: those who watch did not need them.)
    party: t.string().default(""),
    partyMembers: t.map(PartyMemberState),
    partyWins0: t.uint16().default(0),
    partyWins1: t.uint16().default(0),
    partyRound: t.uint8().default(0),
    partyRoundWins0: t.uint8().default(0),
    partyRoundWins1: t.uint8().default(0),
    // Announcement of the room on Discord (see PartyAnnounce).
    partyAnnounce: t.string().default(""),
    // Its password ("": open to all).
    partyPassword: t.string().default(""),
    // Number of its host, the only one who may ask for it (the leader stands in for them in the lobby).
    partyHost: t.string().default(""),
    // During the match, by session: those who wait for a round to begin.
    entrants: t.map(EntrantState),
    // During the match, by session: those who only watch.
    watchers: t.map(WatcherState),
    // Umbrellas planted, by number (the Dawn Blade's Planted Parasol).
    shelters: t.map(ShelterState),
    // Clouds of smoke, by number (the Nightrunner's Smoke Bomb).
    smokes: t.map(SmokeState),
    // Sticks of dynamite, by number (the Builder).
    dynamites: t.map(DynamiteState),
    // Traps, by number (the Nightrunner), and tornadoes (the Mirage).
    traps: t.map(TrapState),
    tornadoes: t.map(TornadoState),
  },
  "ArenaState",
);
export type ArenaState = SchemaType<typeof ArenaState>;
