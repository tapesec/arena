import { Room, type Client } from "colyseus";
import { StateView } from "@colyseus/schema";
import {
  NO_INPUT,
  STICK_DISTANCE,
  TICK_RATE,
  TRAINING_ALLY_ID,
  TRAINING_MAP,
  TRAINING_NEXT_MESSAGE,
  TRAINING_NPC_ID,
  TRAINING_PATH,
  TRAINING_STEPS,
  TRAINING_STEP_MESSAGE,
  cleanName,
  distance,
  facingTowards,
  getClass,
  startFacingOf,
  startZoneOf,
  withMap,
  type AbilityUsedEvent,
  type ClassId,
  type CombatEvent,
  type EffectKind,
  type InterruptEvent,
  type TrainingStep,
  type TrainingStepId,
} from "@arena/shared";
import { CombatSystem } from "./CombatSystem";
import { removeEffect } from "./combat/effectStore";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { ArenaState, LoadingState, PlayerState } from "./state";
import { sanitizeInput } from "./ArenaRoom";
import { telemetry } from "./telemetry";

// Tutoriel (décidé le 2026-12-11) : une salle pour un seul joueur, sur l'arène d'entraînement de 40 × 40 m
// (maps/entrainement.json). Le joueur y affronte un PNJ au centre, qui ne meurt pas, en suivant les étapes de
// TRAINING_STEPS : la salle annonce chacune au client (qui en affiche la bulle) et passe à la suivante quand le joueur a
// fait ce qu'elle demande, ou, pour une explication, quand il appuie sur « Suivant » (le combat est alors en pause).
// Ni bots, ni contrôle de zones, ni brouillard de guerre.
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
// Distance (mètres, cumulée) à parcourir à l'étape move : un peu moins de 2 s de course.
const MOVE_GOAL = 10;
// Durée de root (secondes) tenue pendant l'étape où il faut le briser.
const ROOT_HELD = 4;
// Immunités que laisse un contrôle à sa fin (voir CombatSystem), retirées à Brakk pendant les actions.
const NPC_IMMUNITIES: EffectKind[] = ["immuneMez", "immuneStun", "immuneRoot"];

// Ce que fait le PNJ à chaque étape : rien, marcher jusqu'au joueur (sans frapper), ou le frapper.
type NpcMode = "idle" | "approach" | "attack";
const NPC_MODES: Partial<Record<TrainingStepId, NpcMode>> = {
  frostNova: "approach",
  rootBroken: "attack",
  interrupt: "attack",
  interrupted: "attack",
  concentration: "attack",
  concentrationCast: "attack",
  protect: "attack",
};
// Étape où Brakk s'en prend à Aldric (le joueur doit le soigner) ; aux autres, c'est le joueur qu'il vise.
const NPC_VS_ALLY: TrainingStepId = "protect";
// Aldric ne descend pas sous cette part de sa vie (il ne meurt pas, mais le soin reste utile), sauf à l'étape protect :
// sans soin, il y meurt sous les coups de Brakk, et le joueur la recommence (étape allyDied).
const ALLY_MIN_HP = 0.25;
// Vie d'Aldric au début de l'étape protect : une quinzaine de secondes sous les coups de Brakk avant de mourir.
const PROTECT_HP = 0.25;
// Étape casting : le Trait de feu se fige quand l'incantation a duré CAST_SHOWN_AT secondes, le temps de montrer la
// barre d'incantation (CAST_HOLD secondes), puis repart ; « Suivant » vient une fois le sort arrivé.
const CAST_SHOWN_AT = 0.8;
const CAST_HOLD = 5;
// Délai entre le Trait de feu qui touche, à la fin de la partie Arcaniste, et l'explication qui la conclut : le
// projectile a le temps d'arriver à l'écran.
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
  // Étape casting : temps de pause restant (secondes), et le Trait de feu pas encore arrivé (« Suivant » attend).
  private holdLeft = 0;
  private waiting = false;
  // Étape réussie : la suivante vient dans ce délai (secondes), le combat continuant d'ici là ; 0 : rien en attente.
  private advanceIn = 0;
  // Étape move : distance parcourue par le joueur depuis le début de l'étape.
  private moved = 0;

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
        this.combat.setTarget(client.sessionId, typeof targetId === "string" ? targetId : null);
      }),
    // Pendant une explication, pas de compétence. L'attaque peut s'activer : la réactiver reprend le suivi (et,
    // à l'étape autoAttackDone, où le combat tourne, les coups), comme l'explique cette étape.
    toggleAttack: (client: Client) => this.onMap(() => this.state.phase === "fighting" && this.combat.toggleAttack(client.sessionId)),
    cast: (client: Client, message: unknown) =>
      this.onMap(() => {
        const abilityId = (message as { abilityId?: unknown } | null)?.abilityId;
        if (typeof abilityId === "string" && this.acting) this.combat.useAbility(client.sessionId, abilityId);
      }),
    [TRAINING_NEXT_MESSAGE]: () =>
      this.onMap(() => {
        if (this.state.phase !== "fighting" || this.step.kind !== "explain" || this.waiting) return;
        const retry = (this.step as TrainingStep).retry as TrainingStepId | undefined;
        if (retry) this.goTo(retry);
        else if (this.step.id !== TRAINING_PATH[TRAINING_PATH.length - 1]) this.next();
      }),
    // Avancement du chargement du client, en pourcentage : le tutoriel commence quand il a tout chargé.
    loadProgress: (client: Client, message: unknown) => {
      const progress = (message as { progress?: unknown } | null)?.progress;
      if (typeof progress !== "number" || !Number.isFinite(progress)) return;
      const entry = this.state.loading.get(client.sessionId);
      if (entry) entry.progress = Math.max(0, Math.min(100, Math.floor(progress)));
    },
    // Les autres messages du jeu (mesures, ordres aux bots…) n'ont pas cours ici : ignorés, au lieu de déconnecter le
    // joueur (ce que fait Colyseus d'un message sans destinataire).
    _: () => {},
  };

  private get step() {
    return TRAINING_STEPS[this.stepIndex];
  }

  private get acting(): boolean {
    return this.state.phase === "fighting" && this.step.kind === "action";
  }

  // Le combat tourne : pendant les actions, et pendant les explications qui le montrent (l'attaque automatique qui
  // frappe, le Trait de feu qui repart après la pause).
  private get live(): boolean {
    const id = this.step.id;
    return this.acting || (this.state.phase === "fighting" && (id === "autoAttackDone" || (id === "casting" && this.holdLeft <= 0)));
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

  onJoin(client: Client, options?: { name?: unknown }) {
    const player = new PlayerState();
    player.name = cleanName(typeof options?.name === "string" ? options.name : "") || "Recrue";
    player.team = 0;
    player.classId = TRAINING_STEPS[0].classId;
    this.playerId = client.sessionId;
    this.state.players.set(client.sessionId, player);
    this.state.playerCount = 1;
    this.addLoadingEntry(client.sessionId, 0);
    // Il voit tout : lui-même et le PNJ.
    client.view = new StateView();
    this.state.players.forEach((p) => client.view!.add(p));
    telemetry("training_join", { room: this.roomId });
  }

  onLeave(client: Client) {
    telemetry("training_leave", { room: this.roomId, step: this.state.phase === "fighting" ? this.step.id : this.state.phase, seconds: Math.round(this.elapsedMs / 1000) });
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
    if (!player || !npc) return;
    // Le Trait de feu de l'étape casting s'est perdu avant d'arriver (le joueur a bougé) : il faut le relancer.
    if (this.step.id === "casting" && this.waiting && !player.state.castAbility) return this.goTo("firebolt");
    if (this.step.id === "casting") this.holdLeft -= dt;
    // Explication en cours : le combat est figé (effets, recharges, coups, incantation), mais le joueur peut se
    // déplacer et réactiver son attaque pour reprendre le suivi ; Brakk, lui, ne bouge pas.
    if (!this.live) {
      this.combat.setInput(NPC_ID, NO_INPUT);
      this.combat.tickMovement(dt);
      return;
    }
    // Rien ne manque pour réussir l'étape : recharges finies, ressource pleine.
    player.cooldowns.clear();
    if (player.state.maxMana) player.state.mana = player.state.maxMana;
    if (player.state.maxEndurance) player.state.endurance = player.state.maxEndurance;
    // Ni immunité aux contrôles pour Brakk : un stun ou un root fini, le joueur peut le refaire aussitôt.
    for (const effect of [...npc.effects]) if (NPC_IMMUNITIES.includes(effect.kind)) removeEffect(npc, effect);
    // Le root à briser n'expire pas : le joueur a le temps de lire, puis d'incanter son Trait de feu.
    const root = this.step.id === "breakRoot" ? npc.getEffect("root") : undefined;
    if (root) root.remaining = Math.max(root.remaining, ROOT_HELD);
    this.driveNpc(npc, player);
    const before = { x: player.state.x, z: player.state.z };
    this.combat.tick(dt);
    if (this.step.id === "move") this.moved += distance(before, player.state);
    for (const unit of [player, npc]) if (unit.state.hp < unit.state.maxHp * MIN_HP) unit.state.hp = unit.state.maxHp;
    const ally = this.combat.players.get(ALLY_ID);
    if (ally && this.step.id !== "protect") ally.state.hp = Math.max(ally.state.hp, Math.round(ally.state.maxHp * ALLY_MIN_HP));
    if (this.advanceIn > 0) {
      this.advanceIn -= dt;
      if (this.advanceIn <= 0) this.next();
      return;
    }
    // Étapes qui se vérifient à chaque tic (les autres suivent les événements du combat, voir onCombat).
    if (this.step.id === "move" && this.moved >= MOVE_GOAL) this.next();
    else if (this.step.id === "target" && player.targetId === NPC_ID) this.next();
    else if (this.step.id === "firebolt" && player.state.castAbility === "firebolt" && player.state.castElapsed >= CAST_SHOWN_AT) this.next();
    else if (this.step.id === "protect" && ally && !ally.alive) this.goTo("allyDied");
    else if (this.step.id === "targetAlly" && player.targetId === ALLY_ID) this.next();
    // Plus de root sans que le joueur l'ait brisé (il ne devrait pas expirer) : on le lui refait poser.
    else if (this.step.id === "breakRoot" && !npc.has("root")) this.goTo("frostNova");
  }

  // Le PNJ marche vers sa victime (le joueur, ou Aldric) jusqu'au contact, puis, s'il doit frapper, active son attaque
  // automatique.
  private driveNpc(npc: PlayerRuntime, player: PlayerRuntime) {
    const mode = NPC_MODES[this.step.id] ?? "idle";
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
      else if (step === "casting" && this.waiting && event.kind === "damage" && fromPlayer(event, "firebolt")) {
        this.waiting = false;
        this.announce();
      }
      else if (step === "frostNova" && event.kind === "cc" && event.detail === "root" && fromPlayer(event, "frostNova")) this.next();
      // Le dégât est annoncé avant de briser le root (voir CombatSystem.dealDamage).
      else if (step === "breakRoot" && event.kind === "damage" && event.sourceId === this.playerId && event.targetId === NPC_ID && this.npc?.has("root")) this.next();
      else if (step === "concentrationCast" && this.concentrated && event.kind === "damage" && fromPlayer(event, "firebolt")) this.advanceIn = LANDING_DELAY;
      else if (step === "heal" && event.kind === "heal" && onAlly(event, "heal")) this.next();
      else if (step === "protect" && event.kind === "damage" && event.targetId === ALLY_ID && event.sourceId === NPC_ID) this.allyHit = true;
      else if (step === "protect" && this.allyHit && event.kind === "heal" && onAlly(event, "heal")) this.next();
      else if (step === "buff" && event.kind === "buff" && onAlly(event, "buffHp")) this.next();
    } else if (type === "ability") {
      const used = message as AbilityUsedEvent;
      if (used.casterId === this.playerId && used.abilityId === "concentration") {
        this.concentrated = true;
        // Concentration activée : une pause pour dire de lancer Trait de feu (étape concentrated).
        if (step === "concentration") this.next();
      }
    } else if (type === "interrupt") {
      const event = message as InterruptEvent;
      if (step === "interrupt" && event.casterId === this.playerId && event.reason === "damage") this.next();
    }
  }

  // Tout le monde a chargé : le joueur à l'entrée (au sud), le PNJ au centre, face à face.
  private start() {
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
    this.goTo(TRAINING_STEPS[0].id);
  }

  private next() {
    this.goTo(TRAINING_PATH[TRAINING_PATH.indexOf(this.step.id) + 1]);
  }

  private announce() {
    this.broadcast(TRAINING_STEP_MESSAGE, { step: this.step.id, wait: this.waiting });
  }

  private goTo(id: TrainingStepId) {
    const index = TRAINING_STEPS.findIndex((step) => step.id === id);
    const previous = this.step;
    this.stepIndex = index;
    const step = this.step;
    if (step.id === "concentration") this.concentrated = false;
    this.allyHit = false;
    this.advanceIn = 0;
    this.moved = 0;
    this.waiting = step.id === "casting";
    this.holdLeft = CAST_HOLD;
    const player = this.player;
    // Changement de classe (Gardien, puis Arcaniste) : un nouveau personnage, de retour à l'entrée, et le PNJ plus loin
    // (il viendra au contact pendant les étapes suivantes).
    if (player && step.classId !== player.classDef.id) {
      this.switchClass(player, step.classId);
      this.place(player.id, startZoneOf(0, false));
      this.place(NPC_ID, NPC_FAR);
      if (step.classId === "pretre") this.addAlly();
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
    telemetry("training_step", { room: this.roomId, step: step.id, from: previous.id, seconds: Math.round(this.elapsedMs / 1000) });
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
