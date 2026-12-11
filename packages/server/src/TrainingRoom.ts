import { Room, type Client } from "colyseus";
import { StateView } from "@colyseus/schema";
import { TICK_RATE, TRAINING_MAP, cleanName, getClass, startFacingOf, startZoneOf, withMap, type ClassId } from "@arena/shared";
import { CombatSystem } from "./CombatSystem";
import { PlayerRuntime, initVitals } from "./PlayerRuntime";
import { ArenaState, LoadingState, PlayerState } from "./state";
import { sanitizeInput } from "./ArenaRoom";
import { telemetry } from "./telemetry";

// Tutoriel (décidé le 2026-12-11) : une salle pour un seul joueur, sur l'arène d'entraînement de 40 × 40 m
// (maps/entrainement.json, bordée par la forêt de l'éditeur). Il y affronte un PNJ au centre, qui ne fait rien et ne
// meurt pas. Ni bots, ni contrôle de zones, ni brouillard de guerre : il voit tout.
//
// Le serveur n'a qu'une carte en vigueur, celle des parties : chaque appel de la salle (commandes, tic) tourne sur
// l'arène d'entraînement le temps de son exécution (withMap).

// Le PNJ : son identifiant, son nom, sa classe et sa place (le centre de l'arène, tourné vers l'entrée).
const NPC_ID = "pnj";
const NPC_NAME = "Brakk";
const NPC_CLASS: ClassId = "lame";
// Classe du joueur au début du tutoriel : le corps à corps d'abord.
const PLAYER_CLASS: ClassId = "gardien";
// Sous cette part de sa vie, le PNJ la retrouve toute : il ne meurt pas.
const NPC_MIN_HP = 0.3;

export class TrainingRoom extends Room<{ state: ArenaState }> {
  maxClients = 1;
  state = new ArenaState();

  private combat = new CombatSystem({
    broadcast: (type, message) => this.broadcast(type, message),
    sendTo: (playerId, type, message) => this.clients.getById(playerId)?.send(type, message),
    announce: (type, message) => this.broadcast(type, message),
  });
  private elapsedMs = 0;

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
    toggleAttack: (client: Client) => this.onMap(() => this.combat.toggleAttack(client.sessionId)),
    cast: (client: Client, message: unknown) =>
      this.onMap(() => {
        const abilityId = (message as { abilityId?: unknown } | null)?.abilityId;
        if (typeof abilityId === "string") this.combat.useAbility(client.sessionId, abilityId);
      }),
    roll: (client: Client) => this.onMap(() => this.combat.roll(client.sessionId)),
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
    player.classId = PLAYER_CLASS;
    this.state.players.set(client.sessionId, player);
    this.state.playerCount = 1;
    this.addLoadingEntry(client.sessionId, 0);
    // Il voit tout : lui-même et le PNJ.
    client.view = new StateView();
    this.state.players.forEach((p) => client.view!.add(p));
    telemetry("training_join", { room: this.roomId });
  }

  onLeave(client: Client) {
    telemetry("training_leave", { room: this.roomId, phase: this.state.phase, seconds: Math.round(this.elapsedMs / 1000) });
    this.onMap(() => this.combat.remove(client.sessionId));
    this.state.players.delete(client.sessionId);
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
    this.combat.tick(dt);
    const npc = this.combat.players.get(NPC_ID);
    if (npc && npc.state.hp < npc.state.maxHp * NPC_MIN_HP) npc.state.hp = npc.state.maxHp;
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
      const npc = id === NPC_ID;
      const spot = npc ? { x: 0, z: 0 } : startZoneOf(0, false);
      player.x = spot.x;
      player.z = spot.z;
      player.facing = npc ? startFacingOf(1, false) : startFacingOf(0, false);
      this.combat.add(new PlayerRuntime(id, player, classDef));
    });
  }
}
