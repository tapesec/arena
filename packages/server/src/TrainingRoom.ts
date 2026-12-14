import { Room, ServerError, type AuthContext, type Client, type RoomException, type RoomMethodName } from "colyseus";
import { StateView } from "@colyseus/schema";
import {
  CONTROL_RULES,
  NO_INPUT,
  SPELL_RANGE,
  STICK_DISTANCE,
  TICK_RATE,
  TRAINING_ALLY_ID,
  TRAINING_CAPTURE_RADIUS,
  TRAINING_MAP,
  TRAINING_END_MESSAGE,
  TRAINING_NEXT_MESSAGE,
  TRAINING_NPC_ID,
  TRAINING_ORDERS,
  TRAINING_PATH,
  TRAINING_STELE,
  TRAINING_INTRO_SECONDS,
  TRAINING_STEPS,
  TRAINING_STEP_MESSAGE,
  TRAINING_WAYPOINT_MESSAGE,
  TRAINING_KEYS_DONE_MESSAGE,
  MOVE_WAYPOINT_RADIUS,
  moveWaypoints,
  cleanName,
  distance,
  facingTowards,
  getClass,
  isOrderId,
  startFacingOf,
  startZoneOf,
  trainingStele,
  withMap,
  type AbilityUsedEvent,
  type ClassId,
  type CombatEvent,
  type ControlRules,
  type EffectKind,
  type InterruptEvent,
  type TrainingEndReason,
  type TrainingStep,
  type TrainingStepId,
} from "@arena/shared";
import { CombatSystem } from "./CombatSystem";
import { ControlSystem } from "./control/ControlSystem";
import { BotBrain } from "./bots/BotBrain";
import { createBotBrain } from "./bots/classBots";
import { dispatchOrder } from "./bots/orders";
import { Pathfinder } from "./bots/Pathfinder";
import { removeEffect } from "./combat/effectStore";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { ArenaState, ControlZoneState, LoadingState, PickupState, PlayerState } from "./state";
import { sanitizeInput } from "./ArenaRoom";
import { reportError } from "./errorReporting";
import { browserFamily, sanitizePerf, telemetry, visitorOf } from "./telemetry";

// Tutoriel (décidé le 2026-12-11) : une salle pour un seul joueur, sur l'arène d'entraînement de 40 × 40 m
// (maps/entrainement.json). Le joueur y affronte un PNJ au centre, qui ne meurt pas, en suivant les étapes de
// TRAINING_STEPS : la salle annonce chacune au client (qui en affiche la bulle) et passe à la suivante quand le joueur a
// fait ce qu'elle demande, ou, pour une explication, quand il appuie sur « Suivant » (le combat est alors en pause).
// Pas de brouillard de guerre. La partie « objectifs » ajoute une stèle (contrôle de zones, une seule zone) et des bots.
//
// Le serveur n'a qu'une carte en vigueur, celle des parties : chaque appel de la salle (commandes, tic) tourne sur
// l'arène d'entraînement le temps de son exécution (withMap).

const NPC_ID = TRAINING_NPC_ID;
const NPC_NAME = "Brakk";
const NPC_CLASS: ClassId = "lame";
// Sous cette part de leur vie, le joueur et le PNJ la retrouvent toute : personne ne meurt.
const MIN_HP = 0.3;
// Place du PNJ face à l'Arcaniste : assez loin pour le voir venir (il marche vers le joueur à l'étape de la Nova).
const NPC_FAR = { x: 0, z: 6 };
// Allié blessé de la partie Prêtre : un Gardien, près du joueur, à qui il reste peu de vie.
const ALLY_ID = TRAINING_ALLY_ID;
const ALLY_NAME = "Aldric";
const ALLY_SPOT = { x: 3, z: -5 };
const ALLY_HP = 0.4;
// Durée de root (secondes) tenue pendant l'étape où il faut le briser.
const ROOT_HELD = 4;
// Immunités que laisse un contrôle à sa fin (voir CombatSystem), retirées à Brakk pendant les actions.
const NPC_IMMUNITIES: EffectKind[] = ["immuneMez", "immuneStun", "immuneRoot"];

// Ce que fait le PNJ à chaque étape : rien, marcher jusqu'au joueur (sans frapper), ou le frapper.
type NpcMode = "idle" | "approach" | "attack" | "stele";
const NPC_MODES: Partial<Record<TrainingStepId, NpcMode>> = {
  frostNova: "approach",
  rootBroken: "attack",
  interrupt: "attack",
  interrupted: "attack",
  concentration: "attack",
  protect: "attack",
  contested: "stele",
};
// Étape où Brakk s'en prend à Aldric (le joueur doit le soigner) ; aux autres, c'est le joueur qu'il vise.
const NPC_VS_ALLY: TrainingStepId = "protect";
// Aldric ne descend pas sous cette part de sa vie (il ne meurt pas, mais le soin reste utile), sauf à l'étape protect :
// sans soin, il y meurt sous les coups de Brakk, et le joueur la recommence (étape allyDied).
const ALLY_MIN_HP = 0.25;
// Vie d'Aldric au début de l'étape protect : une quinzaine de secondes sous les coups de Brakk avant de mourir.
const PROTECT_HP = 0.25;
// Partie « objectifs » : une stèle au centre de l'arène (zone A), dans un cercle plus petit et prise plus vite qu'en
// partie ; l'étape capture passe quand la prise a fait CAPTURE_SHOWN du chemin. Brakk attend au nord (BRAKK_OUT), vient
// disputer la stèle, et y retourne une fois frappé.
const STELE = TRAINING_STELE;
const TRAINING_RULES: ControlRules = { ...CONTROL_RULES, captureRadius: TRAINING_CAPTURE_RADIUS, captureSeconds: 8, neutralizeSeconds: 5, pickupInterval: Infinity };
const CAPTURE_SHOWN = 0.3;
const BRAKK_OUT = { x: 6, z: 9 };
// Soleil à ramasser : hors du cercle, dans une zone sans stèle (on ne ramasse pas dans une zone de son camp).
const PICKUP_SPOT = { x: 8, z: -3 };
const PICKUP_ZONE = 1;
// Bots de la fin : deux alliés près du joueur, trois ennemis qui tiennent la stèle (sans riposter), blessés (vie à
// ENEMY_HP) ; ils ne descendent pas sous ENEMY_MIN_HP avant la dernière étape, où il faut en abattre un.
interface TrainingBot {
  id: string;
  name: string;
  classId: ClassId;
  team: number;
  spot: { x: number; z: number };
}
const TRAINING_BOTS: TrainingBot[] = [
  { id: "bot-lame", name: "Kaelen", classId: "lame", team: 0, spot: { x: -3, z: -9 } },
  { id: "bot-arcaniste", name: "Lyra", classId: "arcaniste", team: 0, spot: { x: 3, z: -9 } },
  { id: "bot-gardien-e", name: "Morvak", classId: "gardien", team: 1, spot: { x: -3, z: 2.5 } },
  { id: "bot-lame-e", name: "Sylas", classId: "lame", team: 1, spot: { x: 0, z: 3.5 } },
  { id: "bot-pretre-e", name: "Vesna", classId: "pretre", team: 1, spot: { x: 3, z: 2.5 } },
];
const ENEMY_HP = 0.4;
// Vie des ennemis au début de l'étape finish : l'assaut dure une dizaine de secondes.
const FINISH_HP = 0.6;
// Étape finish : Lyra lance un Trait de feu toutes les BOLT_EVERY_MS millisecondes (2 s d'incantation, 2 s de pause).
const BOLT_EVERY_MS = 4000;
const ENEMY_MIN_HP = 0.2;
// En développement, le client peut demander à commencer à une étape (?step=<id>), pour tester la fin du tutoriel.
const IS_DEV = process.env.NODE_ENV !== "production";
// Délai entre un Trait de feu qui touche et l'étape suivante : le projectile a le temps d'arriver à l'écran.
const LANDING_DELAY = 1;

export class TrainingRoom extends Room<{ state: ArenaState }> {
  maxClients = 1;
  state = new ArenaState();

  private combat = new CombatSystem({
    broadcast: (type, message) => {
      this.broadcast(type, message);
      this.onCombat(type, message);
    },
    sendTo: (playerId, type, message) => this.clients.getById(playerId)?.send(type, message),
    announce: (type, message) => this.broadcast(type, message),
  });
  private elapsedMs = 0;
  private playerId: string | null = null;
  private stepIndex = 0;
  // Étape de la Concentration : le joueur l'a activée (son Trait de feu suivant tient malgré les coups).
  private concentrated = false;
  // Étape protect : Brakk a déjà frappé Aldric (le soin compte ensuite).
  private allyHit = false;
  // Étape réussie : la suivante vient dans ce délai (secondes), le combat continuant d'ici là ; 0 : rien en attente.
  private advanceIn = 0;
  // Move step: the circle to reach next (see moveWaypoints) and where the circles are (set when the tutorial starts).
  private waypoint = 0;
  // Move step: the circles are out (the player pressed each movement key, see TRAINING_KEYS_DONE_MESSAGE).
  private keysDone = false;
  private waypoints: { x: number; z: number }[] = [];
  // Stèle de l'arène (partie « objectifs »), et Brakk chassé du cercle à l'étape contested.
  private control = new ControlSystem({
    rules: TRAINING_RULES,
    control: { cuts: [0.323, 0.61], steles: [STELE] },
    frame: null,
    validSpot: () => true,
    randomPoint: () => STELE,
    events: {
      pickupAdded: (pickup) => {
        const state = new PickupState();
        state.x = pickup.x;
        state.z = pickup.z;
        state.zone = pickup.zone;
        this.state.pickups.set(String(pickup.id), state);
      },
      pickupRemoved: (pickup, by, byId) => {
        this.state.pickups.delete(String(pickup.id));
        if (by === undefined) return;
        this.broadcast("pickup", { x: pickup.x, z: pickup.z, camp: by, by: byId });
        if (this.step.id === "pickup" && by === 0) this.next();
      },
    },
  });
  private chased = false;
  // Étape de départ demandée en développement.
  private startStep: TrainingStepId = TRAINING_STEPS[0].id;
  // Entonnoir du tutoriel (télémétrie) : le navigateur et l'identifiant de visiteur du joueur (comme en partie, voir
  // ArenaRoom.onAuth), comment le tutoriel a été lancé, le bouton par lequel il en est sorti (null : page fermée ou
  // connexion perdue), et le moment où l'étape en cours a commencé (millisecondes de salle).
  private who: Record<string, string | number | boolean> = {};
  private endReason: TrainingEndReason | null = null;
  private stepStartedMs = 0;
  // Titre d'arrivée (TRAINING_INTRO_SECONDS) : jusqu'à ce moment (millisecondes de salle), rien ne bouge et l'étape de
  // départ n'a pas commencé ; 0 ensuite.
  private introUntilMs = 0;
  // Vitesse de calcul de l'appareil du joueur (voir perf), en ms ; null tant qu'elle n'est pas arrivée.
  private cpuMs: number | null = null;
  // 1 if the browser gives a WebGPU adapter (see client renderScale.ts, detectWebGpu); null while unknown.
  private webgpu: number | null = null;
  // Engine the game draws with (client game/engine.ts); null while unknown.
  private renderer: "webgl" | "webgpu" | null = null;
  // Room time when the player joined: start of their loading (measured until start()).
  private joinedMs = 0;
  // The player's page was hidden during loading (reported by the client): the loading time includes that pause.
  private hiddenWhileLoading = false;
  // Étape finish : moment (millisecondes de salle) où Lyra peut lancer son prochain Trait de feu.
  private boltReadyMs = 0;
  // Bots alliés (les ennemis, passifs, n'ont pas de cerveau) ; chemins sur l'arène d'entraînement.
  private bots: BotBrain[] = [];
  private pathfinder: Pathfinder | null = null;

  messages = {
    input: (client: Client, message: unknown) =>
      this.onMap(() => {
        const seq = (message as { seq?: unknown } | null)?.seq;
        const validSeq = typeof seq === "number" && Number.isInteger(seq) && seq >= 0 && seq <= 0xffffffff ? seq : undefined;
        this.combat.setInput(client.sessionId, sanitizeInput(message), validSeq);
      }),
    target: (client: Client, message: unknown) =>
      this.onMap(() => {
        const targetId = (message as { targetId?: unknown } | null)?.targetId;
        // Titre d'arrivée : pas encore de cible (l'étape de la cible passerait sans être lue).
        if (this.introUntilMs) return;
        this.combat.setTarget(client.sessionId, typeof targetId === "string" ? targetId : null);
      }),
    // Pendant une explication, pas de compétence. L'attaque peut s'activer : la réactiver reprend le suivi (et,
    // à l'étape autoAttackDone, où le combat tourne, les coups), comme l'explique cette étape.
    toggleAttack: (client: Client) =>
      this.onMap(() => this.state.phase === "fighting" && !this.introUntilMs && this.combat.toggleAttack(client.sessionId)),
    cast: (client: Client, message: unknown) =>
      this.onMap(() => {
        const abilityId = (message as { abilityId?: unknown } | null)?.abilityId;
        if (typeof abilityId === "string" && this.acting) this.combat.useAbility(client.sessionId, abilityId);
      }),
    // Roue d'ordres, aux étapes qui la font utiliser : seulement l'ordre demandé (la roue grise les autres).
    order: (client: Client, message: unknown) =>
      this.onMap(() => {
        const { order, botId } = (message as { order?: unknown; botId?: unknown } | null) ?? {};
        const issuer = this.player;
        if (!isOrderId(order) || !this.acting || order !== TRAINING_ORDERS[this.step.id] || !issuer?.alive) return;
        // « Prenez A » à un allié en cible ; « Assistez-moi » sur un ennemi en cible.
        const target = issuer.targetId ? this.combat.players.get(issuer.targetId) : undefined;
        if (order === "takeA" && (typeof botId !== "string" || !this.bots.some((bot) => bot.player.id === botId))) return;
        if (order === "assist" && (!target?.alive || target.state.team === issuer.state.team)) return;
        const visible = new Set(this.combat.players.keys());
        const replies = dispatchOrder(order, issuer, this.bots, this.combat.players, visible, typeof botId === "string" ? botId : undefined);
        for (const reply of replies) client.send("botReply", reply);
        if (replies.some((reply) => reply.reply === order)) this.next();
      }),
    // Sortie par un bouton : « Jouer une partie » ne compte que depuis la dernière étape (sinon, c'est un « Passer »).
    [TRAINING_END_MESSAGE]: (_client: Client, message: unknown) => {
      const reason = (message as { reason?: unknown } | null)?.reason;
      if (reason !== "skip" && reason !== "done") return;
      const last = this.state.phase === "fighting" && this.step.id === TRAINING_PATH[TRAINING_PATH.length - 1];
      this.endReason = reason === "done" && !last ? "skip" : reason;
    },
    // Move step: the player pressed each movement key (on touch, sent right away); the first circle appears.
    [TRAINING_KEYS_DONE_MESSAGE]: () => {
      if (this.state.phase !== "fighting" || this.introUntilMs || this.step.id !== "move" || this.keysDone) return;
      this.keysDone = true;
      this.broadcast(TRAINING_WAYPOINT_MESSAGE, { index: 0 });
    },
    [TRAINING_NEXT_MESSAGE]: () =>
      this.onMap(() => {
        if (this.state.phase !== "fighting" || this.step.kind !== "explain") return;
        const retry = (this.step as TrainingStep).retry as TrainingStepId | undefined;
        if (retry) this.goTo(retry);
        else if (this.step.id !== TRAINING_PATH[TRAINING_PATH.length - 1]) this.next();
      }),
    // Avancement du chargement du client, en pourcentage : le tutoriel commence quand il a tout chargé.
    loadProgress: (client: Client, message: unknown) => {
      const progress = (message as { progress?: unknown } | null)?.progress;
      if (typeof progress !== "number" || !Number.isFinite(progress)) return;
      if ((message as { hidden?: unknown }).hidden === true) this.hiddenWhileLoading = true;
      const entry = this.state.loading.get(client.sessionId);
      if (entry) entry.progress = Math.max(0, Math.min(100, Math.floor(progress)));
    },
    // Les autres messages du jeu (mesures, ordres aux bots…) n'ont pas cours ici : ignorés, au lieu de déconnecter le
    // joueur (ce que fait Colyseus d'un message sans destinataire).
    // Relevés d'affichage du client : seule la vitesse de calcul de l'appareil est gardée, pour l'entonnoir (appareils lents).
    perf: (_client: Client, message: unknown) => {
      const perf = sanitizePerf(message);
      if (perf?.cpu_ms !== undefined) this.cpuMs = perf.cpu_ms;
      if (perf?.webgpu !== undefined) this.webgpu = perf.webgpu;
      if (perf?.renderer !== undefined) this.renderer = perf.renderer;
    },
    _: () => {},
  };

  private get step() {
    return TRAINING_STEPS[this.stepIndex];
  }

  private get acting(): boolean {
    return this.state.phase === "fighting" && !this.introUntilMs && this.step.kind === "action";
  }

  // Le combat tourne : pendant les actions, et pendant les explications qui le montrent (l'attaque automatique qui
  // frappe).
  private get live(): boolean {
    const id = this.step.id;
    return this.acting || (this.state.phase === "fighting" && id === "autoAttackDone");
  }

  private get player(): PlayerRuntime | undefined {
    return this.playerId ? this.combat.players.get(this.playerId) : undefined;
  }

  private get npc(): PlayerRuntime | undefined {
    return this.combat.players.get(NPC_ID);
  }

  onCreate() {
    this.state.phase = "loading";
    this.state.matchSize = 1;
    this.state.teamSize = 1;
    const npc = new PlayerState();
    npc.name = NPC_NAME;
    npc.isBot = true;
    npc.team = 1;
    npc.classId = NPC_CLASS;
    npc.colorIndex = 1;
    this.state.players.set(NPC_ID, npc);
    this.addLoadingEntry(NPC_ID, 100);
    this.setSimulationInterval((deltaMs) => this.onMap(() => this.update(deltaMs / 1000)), 1000 / TICK_RATE);
    this.setPatchRate(1000 / TICK_RATE);
  }

  // No authentication: only the browser family, the random visitor ID (player return measurement, see visitorOf) and
  // how the tutorial was opened are kept, for the tutorial funnel.
  onAuth(_client: Client, options: unknown, context: AuthContext) {
    const today = Math.floor(Date.now() / 86_400_000);
    const origin = (options as { origin?: unknown } | null)?.origin;
    this.who = {
      ...browserFamily(context.headers?.get?.("user-agent")),
      ...visitorOf(options, today),
      origin: origin === "first" || origin === "button" ? origin : "unknown",
    };
    return true;
  }

  onJoin(client: Client, options?: { name?: unknown; step?: unknown }) {
    if (IS_DEV && TRAINING_PATH.includes(options?.step as TrainingStepId)) this.startStep = options!.step as TrainingStepId;
    const player = new PlayerState();
    player.name = cleanName(typeof options?.name === "string" ? options.name : "") || "Recrue";
    player.team = 0;
    player.classId = TRAINING_STEPS[0].classId;
    this.playerId = client.sessionId;
    this.joinedMs = this.elapsedMs;
    this.state.players.set(client.sessionId, player);
    this.state.playerCount = 1;
    this.addLoadingEntry(client.sessionId, 0);
    // Il voit tout : lui-même et le PNJ.
    client.view = new StateView();
    this.state.players.forEach((p) => client.view!.add(p));
    telemetry("training_join", { room: this.roomId, ...this.who });
  }

  // Sans ce gestionnaire, une erreur dans le tic de la salle arrêterait tout le serveur, parties comprises (voir
  // ArenaRoom.onUncaughtException).
  onUncaughtException(error: RoomException, methodName: RoomMethodName) {
    const cause = error.cause ?? error;
    if (cause instanceof ServerError) return;
    reportError(cause, `tutoriel:${methodName}`);
  }

  onLeave(client: Client) {
    // reason : skip (« Passer le tutoriel »), done (« Jouer une partie » à la fin), quit (page fermée ou connexion
    // perdue pendant le tutoriel), loading (partie avant la fin du chargement). Pendant le titre d'arrivée : step intro.
    const fighting = this.state.phase === "fighting" && !this.introUntilMs;
    const intro = this.state.phase === "fighting" && !!this.introUntilMs;
    telemetry("training_leave", {
      room: this.roomId,
      reason: this.endReason ?? (this.state.phase === "fighting" ? "quit" : "loading"),
      step: fighting ? this.step.id : intro ? "intro" : this.state.phase,
      index: fighting ? this.stepIndex : -1,
      step_seconds: fighting ? Math.round((this.elapsedMs - this.stepStartedMs) / 1000) : 0,
      seconds: Math.round(this.elapsedMs / 1000),
      mobile: this.who.mobile ? 1 : 0,
      ...(this.cpuMs !== null && { cpu_ms: this.cpuMs }),
      ...(this.webgpu !== null && { webgpu: this.webgpu }),
      ...(this.renderer !== null && { renderer: this.renderer }),
      origin: this.who.origin ?? "unknown",
      // Left while loading: how far the download had gone (percent).
      ...(this.state.phase === "loading" && { load_percent: this.state.loading.get(client.sessionId)?.progress ?? 0 }),
    });
    this.onMap(() => this.combat.remove(client.sessionId));
    this.state.players.delete(client.sessionId);
    this.playerId = null;
  }

  private onMap<T>(fn: () => T): T {
    return withMap(TRAINING_MAP, fn);
  }

  private addLoadingEntry(id: string, progress: number) {
    const player = this.state.players.get(id)!;
    const entry = new LoadingState();
    entry.name = player.name;
    entry.team = player.team;
    entry.isBot = player.isBot;
    entry.progress = progress;
    this.state.loading.set(id, entry);
  }

  private update(dt: number) {
    this.elapsedMs += dt * 1000;
    this.state.time = Math.round(this.elapsedMs);
    if (this.state.phase === "loading") {
      let loaded = this.clients.length > 0;
      this.state.loading.forEach((entry) => (loaded &&= entry.progress >= 100));
      if (loaded) this.start();
      return;
    }
    const player = this.player;
    const npc = this.npc;
    if (!player) return;
    // Titre d'arrivée : personne ne bouge ; l'étape de départ commence quand il s'efface (son temps n'en compte rien).
    if (this.introUntilMs) {
      if (this.elapsedMs < this.introUntilMs) return;
      this.introUntilMs = 0;
      this.stepStartedMs = this.elapsedMs;
      this.goTo(this.startStep);
    }
    // Explication en cours : le combat est figé (effets, recharges, coups, incantation), mais le joueur peut se
    // déplacer et réactiver son attaque pour reprendre le suivi ; Brakk, lui, ne bouge pas.
    if (!this.live) {
      for (const id of [NPC_ID, ...TRAINING_BOTS.map((bot) => bot.id)]) this.combat.setInput(id, NO_INPUT);
      this.combat.tickMovement(dt);
      return;
    }
    // Rien ne manque pour réussir l'étape : recharges finies, ressource pleine.
    player.cooldowns.clear();
    if (player.state.maxMana) player.state.mana = player.state.maxMana;
    if (player.state.maxEndurance) player.state.endurance = player.state.maxEndurance;
    if (npc) {
      // Ni immunité aux contrôles pour Brakk : un stun ou un root fini, le joueur peut le refaire aussitôt.
      for (const effect of [...npc.effects]) if (NPC_IMMUNITIES.includes(effect.kind)) removeEffect(npc, effect);
      // Le root à briser n'expire pas : le joueur a le temps de lire, puis d'incanter son Trait de feu.
      const root = this.step.id === "breakRoot" ? npc.getEffect("root") : undefined;
      if (root) root.remaining = Math.max(root.remaining, ROOT_HELD);
      this.driveNpc(npc, player);
    }
    this.driveBots(dt);
    this.combat.tick(dt);
    for (const unit of [player, npc]) if (unit && unit.state.hp < unit.state.maxHp * MIN_HP) unit.state.hp = unit.state.maxHp;
    // Bots : les alliés ne tombent pas ; les ennemis pas avant la dernière étape.
    for (const bot of TRAINING_BOTS) {
      const unit = this.combat.players.get(bot.id);
      const floor = bot.team === 0 ? MIN_HP : this.step.id === "finish" ? 0 : ENEMY_MIN_HP;
      if (unit?.alive && unit.state.hp < unit.state.maxHp * floor) unit.state.hp = Math.round(unit.state.maxHp * floor);
    }
    if (trainingStele(this.step.id)) this.updateControl(dt, player);
    const ally = this.combat.players.get(ALLY_ID);
    if (ally && this.step.id !== "protect") ally.state.hp = Math.max(ally.state.hp, Math.round(ally.state.maxHp * ALLY_MIN_HP));
    if (this.advanceIn > 0) {
      this.advanceIn -= dt;
      if (this.advanceIn <= 0) this.next();
      return;
    }
    // Étapes qui se vérifient à chaque tic (les autres suivent les événements du combat, voir onCombat).
    if (this.step.id === "move") this.checkWaypoint(player.state);
    else if (this.step.id === "target" && player.targetId === NPC_ID) this.next();
    else if (this.step.id === "protect" && ally && !ally.alive) this.goTo("allyDied");
    else if (this.step.id === "targetAlly" && player.targetId === ALLY_ID) this.next();
    // Plus de root sans que le joueur l'ait brisé (il ne devrait pas expirer) : on le lui refait poser.
    else if (this.step.id === "breakRoot" && !npc?.has("root")) this.goTo("frostNova");
    else if (this.step.id === "capture" && this.control.zones[0].capturer === 0 && this.control.zones[0].progress >= CAPTURE_SHOWN) this.next();
    else if (this.step.id === "contested" && this.control.zones[0].owner === 0) this.next();
    else if (this.step.id === "finish" && TRAINING_BOTS.some((bot) => bot.team === 1 && this.combat.players.get(bot.id)?.alive === false)) this.next();
  }

  // Le PNJ marche vers sa victime (le joueur, ou Aldric) jusqu'au contact, puis, s'il doit frapper, active son attaque
  // automatique.
  private driveNpc(npc: PlayerRuntime, player: PlayerRuntime) {
    const mode = NPC_MODES[this.step.id] ?? "idle";
    // Stèle : Brakk entre dans le cercle pour bloquer la prise ; frappé, il repart au nord.
    if (mode === "stele") {
      const goal = this.chased ? BRAKK_OUT : STELE;
      const far = distance(npc.state, goal) > (this.chased ? 0.5 : TRAINING_CAPTURE_RADIUS - 1.5);
      this.combat.setInput(NPC_ID, far ? { ...NO_INPUT, up: true, steer: true, yaw: facingTowards(npc.state, goal) } : NO_INPUT);
      npc.state.attacking = false;
      return;
    }
    const victim = (this.step.id === NPC_VS_ALLY && this.combat.players.get(ALLY_ID)) || player;
    const towards = facingTowards(npc.state, victim.state);
    const far = distance(npc.state, victim.state) > STICK_DISTANCE + 0.3;
    if (mode === "idle") this.combat.setInput(NPC_ID, NO_INPUT);
    else this.combat.setInput(NPC_ID, far ? { ...NO_INPUT, up: true, steer: true, yaw: towards } : { ...NO_INPUT, steer: true, yaw: towards });
    const attacking = mode === "attack";
    if (attacking) npc.targetId = victim.id;
    npc.state.attacking = attacking;
  }

  // Événements du combat : l'action demandée par l'étape est-elle faite ?
  private onCombat(type: string, message: unknown) {
    if (this.state.phase !== "fighting" || !this.playerId || this.advanceIn > 0) return;
    const step = this.step.id;
    const onAlly = (event: CombatEvent, abilityId: string) =>
      event.sourceId === this.playerId && event.targetId === ALLY_ID && event.abilityId === abilityId;
    const fromPlayer = (event: CombatEvent, ...abilities: string[]) =>
      event.sourceId === this.playerId && event.targetId === NPC_ID && abilities.includes(event.abilityId);
    if (type === "combat") {
      const event = message as CombatEvent;
      // Un coup esquivé ou bloqué compte aussi : le joueur a bien fait ce qu'on lui demandait.
      const landed = event.kind === "damage" || event.kind === "evaded" || event.kind === "blocked";
      if (step === "autoAttack" && landed && fromPlayer(event, "auto")) this.next();
      else if (step === "powerStrike" && landed && fromPlayer(event, "powerStrike")) this.next();
      else if (step === "shieldBash" && event.kind === "cc" && event.detail === "stun" && fromPlayer(event, "shieldBash")) this.next();
      // Le Trait de feu a touché : l'étape suivante vient une fois le projectile arrivé à l'écran.
      else if (step === "firebolt" && event.kind === "damage" && fromPlayer(event, "firebolt")) this.advanceIn = LANDING_DELAY;
      else if (step === "frostNova" && event.kind === "cc" && event.detail === "root" && fromPlayer(event, "frostNova")) this.next();
      // Le dégât est annoncé avant de briser le root (voir CombatSystem.dealDamage).
      else if (step === "breakRoot" && event.kind === "damage" && event.sourceId === this.playerId && event.targetId === NPC_ID && this.npc?.has("root")) this.next();
      else if (step === "concentration" && this.concentrated && event.kind === "damage" && fromPlayer(event, "firebolt")) this.advanceIn = LANDING_DELAY;
      else if (step === "heal" && event.kind === "heal" && onAlly(event, "heal")) this.next();
      else if (step === "protect" && event.kind === "damage" && event.targetId === ALLY_ID && event.sourceId === NPC_ID) this.allyHit = true;
      else if (step === "protect" && this.allyHit && event.kind === "heal" && onAlly(event, "heal")) this.next();
      else if (step === "buff" && event.kind === "buff" && onAlly(event, "buffHp")) this.next();
      // Brakk frappé dans le cercle : il le quitte, et le joueur cesse de le poursuivre (il resterait hors du cercle).
      else if (step === "contested" && !this.chased && (landed || event.kind === "cc") && event.sourceId === this.playerId && event.targetId === NPC_ID) {
        this.chased = true;
        const player = this.player;
        if (player) {
          player.state.attacking = false;
          player.state.lock = "";
        }
      }
    } else if (type === "ability") {
      const used = message as AbilityUsedEvent;
      if (used.casterId === this.playerId && used.abilityId === "concentration") {
        this.concentrated = true;
      }
    } else if (type === "interrupt") {
      const event = message as InterruptEvent;
      if (step === "interrupt" && event.casterId === this.playerId && event.reason === "damage") this.next();
    }
  }

  // Tout le monde a chargé : le joueur à l'entrée (au sud), le PNJ au centre, face à face.
  private start() {
    // Loading time of the tutorial (from joining to everything loaded), to see where phones lose players.
    telemetry("training_loaded", {
      room: this.roomId,
      load_seconds: Math.round((this.elapsedMs - this.joinedMs) / 100) / 10,
      hidden: this.hiddenWhileLoading ? 1 : 0,
      mobile: this.who.mobile ? 1 : 0,
      ...(this.cpuMs !== null && { cpu_ms: this.cpuMs }),
      ...(this.webgpu !== null && { webgpu: this.webgpu }),
      ...(this.renderer !== null && { renderer: this.renderer }),
      origin: this.who.origin ?? "unknown",
    });
    this.state.phase = "fighting";
    this.state.alive0 = 1;
    this.state.alive1 = 1;
    this.state.loading.clear();
    this.state.players.forEach((player, id) => {
      const classDef = getClass(player.classId)!;
      initVitals(player, classDef);
      this.combat.add(new PlayerRuntime(id, player, classDef));
    });
    this.place(NPC_ID, { x: 0, z: 0 });
    if (this.playerId) this.place(this.playerId, startZoneOf(0, false));
    this.waypoints = moveWaypoints(startZoneOf(0, false), startFacingOf(0, false));
    this.introUntilMs = this.elapsedMs + TRAINING_INTRO_SECONDS * 1000;
  }

  private next() {
    this.goTo(TRAINING_PATH[TRAINING_PATH.indexOf(this.step.id) + 1]);
  }

  // Move step: the player walked into the current circle; the next one lights up, the last one ends the step.
  private checkWaypoint(position: { x: number; z: number }) {
    if (!this.keysDone) return;
    const target = this.waypoints[this.waypoint];
    if (!target || distance(position, target) > MOVE_WAYPOINT_RADIUS) return;
    this.waypoint++;
    this.broadcast(TRAINING_WAYPOINT_MESSAGE, { index: this.waypoint });
    if (this.waypoint >= this.waypoints.length) this.next();
  }

  private announce() {
    this.broadcast(TRAINING_STEP_MESSAGE, { step: this.step.id });
  }

  private goTo(id: TrainingStepId) {
    const index = TRAINING_STEPS.findIndex((step) => step.id === id);
    const previous = this.step;
    this.stepIndex = index;
    const step = this.step;
    if (step.id === "concentration") this.concentrated = false;
    this.allyHit = false;
    this.advanceIn = 0;
    this.waypoint = 0;
    this.keysDone = false;
    const player = this.player;
    // Changement de classe (Gardien, puis Arcaniste) : un nouveau personnage, de retour à l'entrée, et le PNJ plus loin
    // (il viendra au contact pendant les étapes suivantes).
    if (player && step.classId !== player.classDef.id) {
      this.switchClass(player, step.classId);
      this.place(player.id, startZoneOf(0, false));
      this.place(NPC_ID, NPC_FAR);
      if (step.classId === "pretre") this.addAlly();
    }
    // Partie « objectifs » : Aldric s'en va, Brakk attend au nord (aussi en commençant là, en développement).
    if (step.id === "camps" || (previous.id === TRAINING_STEPS[0].id && index > TRAINING_STEPS.findIndex((s) => s.id === "camps"))) {
      this.removeUnit(ALLY_ID);
      this.place(NPC_ID, BRAKK_OUT);
    }
    // La stèle apparaît (neutre) ; Brakk la dispute ; un soleil est posé ; la stèle tombe aux mains du Crépuscule, gardée
    // par trois ennemis, et deux bots rejoignent le joueur (Brakk s'en va).
    if (trainingStele(step.id) && this.state.zones.length === 0) this.state.zones.push(new ControlZoneState());
    if (step.id === "contested") this.chased = false;
    if (step.id === "pickup") this.control.addPickup(PICKUP_SPOT.x, PICKUP_SPOT.z, PICKUP_ZONE);
    if (index >= TRAINING_STEPS.findIndex((s) => s.id === "bots") && index < TRAINING_STEPS.findIndex((s) => s.id === "abilities")) this.addBots();
    // Étape finish : un ennemi tombé d'un seul gros coup avant elle se relève (c'est elle qui demande d'en abattre un),
    // et chacun remonte à FINISH_HP de sa vie : le joueur a le temps de frapper.
    if (step.id === "finish") {
      for (const bot of TRAINING_BOTS) {
        if (bot.team !== 1) continue;
        // Relevé, il repart de toute sa vie (initVitals) : ramené à FINISH_HP comme les autres.
        const dead = this.combat.players.get(bot.id)?.alive === false;
        if (dead) this.combat.respawn(bot.id, bot.spot, facingTowards(bot.spot, STELE));
        const unit = this.combat.players.get(bot.id);
        const hp = unit ? Math.round(unit.state.maxHp * FINISH_HP) : 0;
        if (unit) unit.state.hp = dead ? hp : Math.max(unit.state.hp, hp);
      }
      this.boltReadyMs = 0;
    }
    // Le soin demande un allié blessé, même si le joueur l'a déjà soigné avant.
    const ally = this.combat.players.get(ALLY_ID);
    if (step.id === "heal" && ally) ally.state.hp = Math.round(ally.state.maxHp * ALLY_HP);
    // Étape protect (ou sa reprise, Aldric mort) : Aldric debout, entamé, et Brakk de retour à distance.
    if (step.id === "protect" && ally) {
      this.combat.respawn(ALLY_ID, ALLY_SPOT, startFacingOf(0, false));
      ally.state.hp = Math.round(ally.state.maxHp * PROTECT_HP);
      this.place(NPC_ID, NPC_FAR);
    }
    // Le PNJ qui cesse de frapper range son arme.
    if (NPC_MODES[step.id] !== "attack" && this.npc) this.npc.state.attacking = false;
    // Entonnoir : l'étape atteinte (index : son rang dans TRAINING_STEPS, pour trier), et le temps passé sur la
    // précédente (step_seconds). Au lancement, prev est l'étape elle-même.
    telemetry("training_step", {
      room: this.roomId,
      step: step.id,
      index,
      prev: previous.id,
      prev_index: TRAINING_STEPS.indexOf(previous),
      step_seconds: Math.round((this.elapsedMs - this.stepStartedMs) / 1000),
      seconds: Math.round(this.elapsedMs / 1000),
      mobile: this.who.mobile ? 1 : 0,
      ...(this.cpuMs !== null && { cpu_ms: this.cpuMs }),
      ...(this.webgpu !== null && { webgpu: this.webgpu }),
      ...(this.renderer !== null && { renderer: this.renderer }),
    });
    this.stepStartedMs = this.elapsedMs;
    this.announce();
  }

  // Remplace le personnage du joueur par un de cette classe, vie et ressource pleines, toujours sur le PNJ.
  private switchClass(player: PlayerRuntime, classId: ClassId) {
    const classDef = getClass(classId)!;
    const state = player.state;
    this.combat.remove(player.id);
    state.classId = classId;
    state.attacking = false;
    // Sans quoi le suivi de la classe précédente ferait courir le nouveau personnage sur le PNJ.
    state.lock = "";
    state.queuedAbility = "";
    state.mana = state.maxMana = 0;
    state.endurance = state.maxEndurance = 0;
    initVitals(state, classDef);
    const runtime = new PlayerRuntime(player.id, state, classDef);
    // Le Prêtre commence sans cible : il devra choisir l'allié à soigner.
    runtime.targetId = classId === "pretre" ? null : NPC_ID;
    this.combat.add(runtime);
  }

  // Prise de la stèle et soleils (partie « objectifs ») : le joueur, Brakk (seulement quand le joueur est dans le cercle :
  // il ne fait que disputer la prise) et les bots ; puis l'état envoyé aux clients.
  private updateControl(dt: number, player: PlayerRuntime) {
    const inCircle = (unit: PlayerRuntime) => distance(unit.state, STELE) <= TRAINING_CAPTURE_RADIUS;
    const units = [...this.combat.players.values()].filter((unit) => unit.id !== NPC_ID || inCircle(player));
    this.control.tick(
      dt,
      units.map((unit) => ({ x: unit.state.x, z: unit.state.z, camp: unit.state.team as 0 | 1, alive: unit.alive, id: unit.id })),
    );
    const zone = this.control.zones[0];
    const state = this.state.zones[0];
    if (state) {
      state.owner = zone.owner;
      state.capturer = zone.capturer;
      state.progress = Math.round(zone.progress * 200) / 200;
      state.contested = zone.contested;
    }
    this.state.resources0 = Math.floor(this.control.resources[0]);
    this.state.resources1 = Math.floor(this.control.resources[1]);
  }

  // Bots alliés : immobiles tant qu'aucun ordre ne leur est donné ; « Prenez A » les mène dans le cercle de la stèle.
  // Ils ne voient les ennemis qu'à la dernière étape (après « Assistez-moi ») : aucun ne tombe avant.
  private driveBots(dt: number) {
    const visible = new Set(this.step.id === "finish" ? this.combat.players.keys() : []);
    for (const bot of this.bots) {
      // Dernière étape : Kaelen, la Lame, va au contact de la cible de « Assistez-moi » et ne la frappe qu'en attaque
      // automatique (ni Rage ni autre technique) ; Lyra, l'Arcaniste, lui lance des Traits de feu à distance. La cible
      // tombe sans hâte : le joueur a le temps de frapper.
      const target = this.step.id === "finish" && bot.order?.kind === "assist" ? bot.order.target : null;
      if (target?.alive) {
        const unit = bot.player;
        const yaw = facingTowards(unit.state, target.state);
        if (unit.classDef.id === "arcaniste") {
          unit.targetId = target.id;
          unit.state.attacking = false;
          // Immobile pendant l'incantation (bouger la couperait) et pendant sa pause ; elle s'approche si la cible est
          // trop loin, ou si le sort ne peut pas partir (un obstacle entre elles), jusqu'au contact au plus.
          if (unit.state.castAbility || this.elapsedMs < this.boltReadyMs) {
            this.combat.setInput(unit.id, NO_INPUT);
            continue;
          }
          this.combat.faceTarget(unit.id);
          const near = distance(unit.state, target.state) <= SPELL_RANGE - 4;
          if (!near || !this.combat.canUse(unit.id, "firebolt")) {
            const contact = distance(unit.state, target.state) <= STICK_DISTANCE;
            this.combat.setInput(unit.id, contact ? NO_INPUT : { ...NO_INPUT, up: true, steer: true, yaw });
            continue;
          }
          this.combat.setInput(unit.id, NO_INPUT);
          this.combat.useAbility(unit.id, "firebolt");
          this.boltReadyMs = this.elapsedMs + BOLT_EVERY_MS;
          continue;
        }
        const far = distance(unit.state, target.state) > STICK_DISTANCE + 0.3;
        this.combat.setInput(unit.id, { ...NO_INPUT, up: far, steer: true, yaw });
        unit.targetId = target.id;
        unit.state.attacking = true;
        continue;
      }
      if (!bot.order) {
        this.combat.setInput(bot.player.id, NO_INPUT);
        continue;
      }
      bot.plan =
        bot.order.kind === "takeA"
          ? { goal: STELE, spread: 2, pickups: [], pickupRange: 0, urgent: true, leash: 12, anchor: { ...STELE, radius: TRAINING_CAPTURE_RADIUS } }
          : null;
      bot.update(dt, { phase: "fighting", players: this.combat.players, visible });
    }
    for (const bot of TRAINING_BOTS) if (bot.team === 1) this.combat.setInput(bot.id, NO_INPUT);
  }

  private addBots() {
    if (this.bots.length) return;
    this.removeUnit(NPC_ID);
    this.pathfinder ??= new Pathfinder();
    for (const bot of TRAINING_BOTS) {
      const state = new PlayerState();
      state.name = bot.name;
      state.isBot = true;
      state.team = bot.team;
      state.classId = bot.classId;
      state.colorIndex = 3 + TRAINING_BOTS.indexOf(bot);
      const classDef = getClass(bot.classId)!;
      initVitals(state, classDef);
      if (bot.team === 1) state.hp = Math.round(state.maxHp * ENEMY_HP);
      this.state.players.set(bot.id, state);
      this.clients.forEach((client) => client.view?.add(state));
      const runtime = new PlayerRuntime(bot.id, state, classDef);
      this.combat.add(runtime);
      this.place(bot.id, bot.spot);
      runtime.state.facing = facingTowards(bot.spot, bot.team === 0 ? STELE : startZoneOf(0, false));
      if (bot.team === 0) this.bots.push(createBotBrain(runtime, this.combat, this.pathfinder));
    }
    this.state.alive1 = 3;
    // Le Crépuscule tient la stèle.
    for (const zone of [this.control.zones[0], this.state.zones[0]]) {
      if (!zone) continue;
      zone.owner = 1;
      zone.capturer = -1;
      zone.progress = 0;
    }
  }

  private removeUnit(id: string) {
    const state = this.state.players.get(id);
    if (!state) return;
    this.combat.remove(id);
    this.clients.forEach((client) => client.view?.remove(state));
    this.state.players.delete(id);
  }

  // L'allié de la partie Prêtre, ajouté au passage en Prêtre (le joueur le voit aussitôt).
  private addAlly() {
    if (this.state.players.has(ALLY_ID)) return;
    const state = new PlayerState();
    state.name = ALLY_NAME;
    state.isBot = true;
    state.team = 0;
    state.classId = "gardien";
    state.colorIndex = 2;
    const classDef = getClass(state.classId)!;
    initVitals(state, classDef);
    state.hp = Math.round(state.maxHp * ALLY_HP);
    this.state.players.set(ALLY_ID, state);
    this.clients.forEach((client) => client.view?.add(state));
    this.combat.add(new PlayerRuntime(ALLY_ID, state, classDef));
    this.place(ALLY_ID, ALLY_SPOT);
  }

  private place(id: string, spot: { x: number; z: number }) {
    const runtime = this.combat.players.get(id);
    if (!runtime) return;
    const npc = id === NPC_ID;
    runtime.state.x = spot.x;
    runtime.state.z = spot.z;
    runtime.state.facing = npc ? startFacingOf(1, false) : startFacingOf(0, false);
    runtime.input = NO_INPUT;
  }
}
