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

// Zone de contrôle (mode « contrôle de zones », voir control/ControlSystem.ts) : camps 0 (l'Aube) et 1 (le
// Crépuscule), -1 : personne. Connue de tous, malgré le brouillard de guerre.
export const ControlZoneState = schema(
  {
    owner: t.int8().default(-1),
    // Camp qui la prend (ou la ramène à neutre si elle est à l'autre camp), -1 si aucune prise n'est entamée.
    capturer: t.int8().default(-1),
    // Avancement de cette prise, de 0 à 1 (arrondi au demi-centième : moins de mises à jour).
    progress: t.float32().default(0),
    // Les deux camps sont dans le cercle : prise figée.
    contested: t.boolean().default(false),
  },
  "ControlZoneState",
);
export type ControlZoneState = SchemaType<typeof ControlZoneState>;

// Soleil ou lune posé au sol, à ramasser (zone : celle où il est posé).
export const PickupState = schema(
  {
    x: t.float32().default(0),
    z: t.float32().default(0),
    zone: t.uint8().default(0),
  },
  "PickupState",
);
export type PickupState = SchemaType<typeof PickupState>;

// An ice wall standing (the Arcanist's Ice Wall, see shared/iceWalls.ts): its middle line on the ground, half its
// thickness, and its life in seconds. Known to everyone: one's own character is held behind it.
export const IceWallState = schema(
  {
    x1: t.float32().default(0),
    z1: t.float32().default(0),
    x2: t.float32().default(0),
    z2: t.float32().default(0),
    half: t.float32().default(0),
    duration: t.float32().default(0),
    team: t.uint8().default(0),
  },
  "IceWallState",
);
export type IceWallState = SchemaType<typeof IceWallState>;

// L'état synchronisé automatiquement vers tous les clients.
// Colyseus n'envoie que les champs modifiés à chaque patch.
export const PlayerState = schema(
  {
    name: t.string().default(""),
    // Joueur contrôlé par le serveur.
    isBot: t.boolean().default(false),
    // Chef d'équipe (premier joueur arrivé dans l'équipe) : il choisit la classe des bots de son équipe.
    leader: t.boolean().default(false),
    // 3v3 lobby: ready to start (the match starts when every player there is).
    ready: t.boolean().default(false),
    classId: t.string().default(""),
    // A summoned unit (classId a SummonId, the Arcanist's fire elementals): who summoned it.
    owner: t.string().default(""),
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
    // Bot, en développement seulement (vide en production) : son objectif et l'action qu'il vient de choisir, affichés
    // au-dessus de sa tête avec ?bots.
    intent: t.string().default(""),
    // Mort en contrôle de zones : secondes (arrondies au-dessus) avant son retour dans sa zone de départ ; 0 sinon.
    respawnIn: t.uint16().default(0),
    // Mode attaque activé : le personnage frappe sa cible dès qu'elle est à portée.
    attacking: t.boolean().default(false),
    // Technique de mêlée en attente du prochain coup d'arme ("" si aucune).
    queuedAbility: t.string().default(""),
    // Technique qui a porté au dernier coup d'arme : un combo qui la suit peut partir au coup suivant ("" si aucune).
    comboAbility: t.string().default(""),
    // Sa cible : le combo ne part que sur elle.
    comboTarget: t.string().default(""),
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
    // Personnages des équipes tirés au sort à chaque partie (décidé le 2026-11-21) : faux, la première équipe prend
    // ceux du camp 1 et la seconde ceux du camp 2 ; vrai, l'inverse.
    campSwap: t.boolean().default(false),
    // Joueurs encore en vie dans chaque équipe pendant le combat : décompte en haut de l'écran (connu de tous, malgré
    // le brouillard de guerre).
    alive0: t.uint8().default(0),
    alive1: t.uint8().default(0),
    // Taille d'une équipe au début du combat (losanges du décompte).
    teamSize: t.uint8().default(0),
    // Nombre de joueurs humains dans la partie et nombre maximal (le reste est joué par des bots).
    playerCount: t.uint8().default(0),
    matchSize: t.uint8().default(0),
    // Filtrée par client (StateView) : chacun ne reçoit que les joueurs que son équipe voit.
    players: t.map(PlayerState).view(),
    // Contrôle de zones : les trois zones (A, B, C), les ressources de chaque camp (0 : soleils de l'Aube, 1 : lunes du
    // Crépuscule) et les soleils et lunes posés au sol.
    zones: t.array(ControlZoneState),
    resources0: t.uint16().default(0),
    resources1: t.uint16().default(0),
    pickups: t.map(PickupState),
    // Finale : un camp a atteint le seuil, ou le temps est écoulé (des morts sont de nouveau définitives).
    final: t.boolean().default(false),
    // Secondes avant la fin du temps de la partie.
    matchTimeLeft: t.float32().default(0),
    // Camps qui réapparaissent encore (bit 0 : l'Aube, bit 1 : le Crépuscule).
    respawning: t.uint8().default(3),
    // Annonce de la finale : secondes de pause qui restent (0 : le combat tourne). Voir FINAL_PAUSE.
    pauseLeft: t.float32().default(0),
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
    gatesOpen: t.boolean().default(false),
    humans0: t.uint8().default(0),
    humans1: t.uint8().default(0),
    // Écran de chargement : tous les joueurs de la partie, sans filtre (rempli au lancement du chargement).
    loading: t.map(LoadingState),
    // Ice walls standing, by number (the Arcanist's Ice Wall).
    iceWalls: t.map(IceWallState),
  },
  "ArenaState",
);
export type ArenaState = SchemaType<typeof ArenaState>;
