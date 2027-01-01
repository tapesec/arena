import {
  CHARGE_SPEED,
  PERMANENT,
  isIncapacitated,
  isTurning,
  normalizeAngle,
  lockReleased,
  simulateMovement,
  type MoveInput,
  type MovementBody,
  type MovementEffect,
  type Body,
  type Position,
  type WallLine,
} from "@arena/shared";

// Prédiction du déplacement de son propre personnage : sans elle, il ne bouge qu'au retour du serveur (ping + tic
// serveur + lissage). Le client numérote chaque commande envoyée et retient combien de temps il l'a tenue. Le serveur
// renvoie la dernière commande reçue et le temps passé depuis sous cette commande : on repart de la position du
// serveur et on rejoue, avec le même calcul (simulateMovement), ce qu'il n'a pas encore appliqué. Les petits écarts
// (gigue du réseau) sont résorbés en douceur ; un grand écart (charge, contrôle) est rattrapé d'un coup.
//
// What is left to replay is everything sent since the moment the server had got to when it sent that position. That
// moment cannot be read from one update alone: the server applies a command for a whole step as soon as it has it,
// so "command 12, applied for 50 ms" only says the moment lies somewhere in a 50 ms window, which moves from one
// update to the next with the way commands and server steps fall. Taken from each update separately, the replay grew
// and shrank and the character ran in jerks (its name shook above its head). The server sends its simulation time
// with every update: the predictor works out how that clock relates to its own (see sync) and reads the moment from
// it, so that what is replayed shrinks by exactly one server step at each update.

// Pas de rejeu, celui du serveur (20 tics par seconde) : un pas plus long pourrait traverser un obstacle.
const REPLAY_STEP = 1 / 20;
// Vitesse à laquelle un écart avec le serveur se résorbe (par seconde), et écart au-delà duquel on se recale net.
const CORRECTION_RATE = 10;
const SNAP_DISTANCE = 3;
// Garde-fou : commandes en attente de réponse au plus.
const MAX_PENDING = 200;

interface Segment {
  seq: number;
  input: MoveInput;
  // When the command was sent, on the predictor's clock (s): between sentAt, the image before, and sentBy, the image
  // after (commands leave between two images). The command is held from sentAt until the next one's sentAt.
  sentAt: number;
  sentBy: number;
}

// Slack on the earliest moment the server can have got to (s): its steps are not all exactly as long, and its time is
// sent rounded to the millisecond.
const SYNC_SLACK = 0.005;

// Ce que le serveur dit de notre personnage (état synchronisé).
export interface ServerBody extends MovementBody {
  lock: string;
  inputSeq: number;
  inputTime: number;
  effects: Iterable<MovementEffect>;
}

// Ce qui est affiché : position et orientation, et si l'image vient d'être recalée net (l'animation de course ne doit
// pas y voir un déplacement).
export interface PredictedBody extends MovementBody {
  snapped: boolean;
}

export interface PredictionContext {
  // Position de la cible verrouillable (null sans cible), à la même mise à jour du serveur que notre position, et sa
  // vitesse : pendant le rejeu, la cible continue d'avancer (sinon le stick vise une cible figée et se fait corriger
  // à chaque mise à jour, d'où des saccades en la poursuivant).
  target: Position | null;
  targetVelocity: Position;
  targetAlive: boolean;
  confine: ((pos: Position) => Position) | null;
  // Simulation time of the server (ms) sent with the position: its clock, whatever the network does to arrival times.
  serverTime: number;
  // Ice walls standing (the Arcanist's Ice Wall): held behind them as on the server.
  walls?: readonly WallLine[];
  // Enemy golems, and mirrors: nobody walks through one.
  bodies?: readonly Body[];
}

export class MovementPredictor {
  private segments: Segment[] = [];
  private nextSeq = 1;
  // The predictor's clock (s): time spent predicting.
  private clock = 0;
  // Our clock at the moment the server had got to in our commands when it sent "base" (-Infinity: none applied yet).
  private baseAt = -Infinity;
  // Server time of "base" (s).
  private baseTime = NaN;
  // What to add to the server's time to get that moment: sync, between the bounds every update so far allows.
  private sync = NaN;
  private syncLow = -Infinity;
  private syncHigh = Infinity;
  // Dernière position serveur prise en compte (pour mesurer la correction quand elle change).
  private base: ServerBody | null = null;
  // Cible vue à cette même mise à jour (position et vitesse) : rejouer l'ancienne position avec la nouvelle cible
  // fausserait la correction.
  private baseTarget: { target: Position | null; velocity: Position } = { target: null, velocity: { x: 0, z: 0 } };
  private baseKey = "";
  // Écart avec la position prédite, résorbé peu à peu (position et orientation).
  private offset = { x: 0, z: 0, facing: 0 };
  // Prédiction active à l'image précédente ; reprise pas encore signalée au jeu.
  private active = false;
  private restarted = false;

  // Nouvelle commande envoyée au serveur : son numéro.
  send(input: MoveInput): number {
    const seq = this.nextSeq++;
    this.segments.push({ seq, input, sentAt: this.clock, sentBy: Infinity });
    if (this.segments.length > MAX_PENDING) this.segments.shift();
    return seq;
  }

  // Vrai une seule fois après une reprise de la prédiction : le jeu doit renvoyer les touches tenues (celles envoyées
  // pendant la pause, une charge par exemple, ont été oubliées).
  takeRestart(): boolean {
    const restarted = this.restarted;
    this.restarted = false;
    return restarted;
  }

  // Position et orientation à afficher pour cette image. Sans prédiction (avant la préparation, mort, en charge) :
  // les commandes en attente sont oubliées et on suit le serveur. display : ce qui est affiché à l'image précédente,
  // d'où l'on part en douceur quand la prédiction reprend.
  update(dt: number, server: ServerBody, context: PredictionContext, active: boolean, display: MovementBody): PredictedBody | null {
    if (!active) {
      this.reset();
      return null;
    }
    const starting = !this.active;
    this.active = true;
    if (starting) this.restarted = true;
    this.clock += dt;
    for (let i = this.segments.length - 1; i >= 0 && this.segments[i].sentBy === Infinity; i--) this.segments[i].sentBy = this.clock;

    const key = `${server.x},${server.z},${server.facing},${server.inputSeq},${server.inputTime},${server.lock}`;
    let previous: MovementBody | null = null;
    if (key !== this.baseKey && this.base) previous = this.replay(this.base, this.baseAt, context);
    if (key !== this.baseKey) {
      this.baseKey = key;
      this.base = copyServerBody(server);
      this.baseTarget = {
        target: context.target ? { x: context.target.x, z: context.target.z } : null,
        velocity: { x: context.targetVelocity.x, z: context.targetVelocity.z },
      };
      // Les commandes antérieures à la dernière reçue par le serveur sont faites.
      this.segments = this.segments.filter((s) => s.seq >= server.inputSeq);
      this.baseAt = this.reachedBy(server, context.serverTime / 1000);
    }
    const predicted = this.replay(this.base!, this.baseAt, context);
    if (starting) previous = display;
    if (previous) {
      this.offset.x += previous.x - predicted.x;
      this.offset.z += previous.z - predicted.z;
      this.offset.facing = normalizeAngle(this.offset.facing + previous.facing - predicted.facing);
    }
    let snapped = false;
    if (Math.hypot(this.offset.x, this.offset.z) > SNAP_DISTANCE) {
      this.offset = { x: 0, z: 0, facing: this.offset.facing };
      snapped = true;
    }
    const decay = Math.exp(-CORRECTION_RATE * dt);
    this.offset.x *= decay;
    this.offset.z *= decay;
    this.offset.facing *= decay;
    return {
      x: predicted.x + this.offset.x,
      z: predicted.z + this.offset.z,
      facing: normalizeAngle(predicted.facing + this.offset.facing),
      snapped,
    };
  }

  // Our clock at the moment the server had got to in our commands when it sent this position, at its time "time" (s).
  // The update gives bounds: the server took its first step with the command within one step of receiving it, has
  // not received the next one, and was there before the update reached us. With the server's time, those bounds
  // become bounds on the gap between the two clocks, which does not change from one update to the next: they add up,
  // and the gap is soon known closely. It is moved as little as possible each time, so that it stays put.
  private reachedBy(server: ServerBody, time: number): number {
    // Server time going backwards: another match, the clocks are no longer related.
    if (time < this.baseTime) this.forgetSync();
    const sinceLast = time > this.baseTime ? time - this.baseTime : Infinity;
    this.baseTime = time;
    const index = this.segments.findIndex((s) => s.seq === server.inputSeq);
    // None of the commands still known has been applied: all of them are replayed.
    if (index < 0) return -Infinity;
    const acked = this.segments[index];
    const next: Segment | undefined = this.segments[index + 1];
    let latest = Math.min(acked.sentBy + server.inputTime, this.clock);
    if (next) latest = Math.min(latest, next.sentBy);
    // sinceLast is at least the length of the server's last step (more when updates were missed).
    const earliest = Math.min(latest, Math.max(acked.sentAt, acked.sentAt + server.inputTime - sinceLast - SYNC_SLACK));
    this.syncLow = Math.max(this.syncLow, earliest - time);
    this.syncHigh = Math.min(this.syncHigh, latest - time);
    // Bounds that no longer agree (the connection got faster, the clocks drifted): start again from this update.
    if (this.syncLow > this.syncHigh) {
      this.syncLow = earliest - time;
      this.syncHigh = latest - time;
    }
    // The first guess counts the command from the image before it left, as the replay did until this update (nothing
    // changes on screen when the first answer comes), within the bounds.
    const guess = Number.isNaN(this.sync) ? acked.sentAt + server.inputTime - time : this.sync;
    this.sync = Math.min(this.syncHigh, Math.max(this.syncLow, guess));
    return time + this.sync;
  }

  private forgetSync() {
    this.sync = NaN;
    this.syncLow = -Infinity;
    this.syncHigh = Infinity;
    this.baseTime = NaN;
  }

  private reset() {
    this.segments = [];
    this.base = null;
    this.baseKey = "";
    this.baseAt = -Infinity;
    this.forgetSync();
    this.offset = { x: 0, z: 0, facing: 0 };
    this.active = false;
  }

  // Rejoue depuis la position du serveur les commandes qu'il n'a pas encore appliquées : tout ce qui a été tenu
  // depuis "from" (our clock at the moment the server had got to, see reachedBy).
  private replay(base: ServerBody, from: number, context: PredictionContext): MovementBody {
    let body: MovementBody = { x: base.x, z: base.z, facing: base.facing };
    let lock = base.lock;
    // Les effets s'écoulent pendant le rejeu, comme sur le serveur (décomptés avant le déplacement) : un root qui
    // expire libère le personnage au bon moment.
    let effects = [...base.effects].map((e) => ({ ...e }));
    // Temps écoulé depuis la position du serveur (position estimée de la cible).
    let elapsed = 0;
    const { target, velocity } = this.baseTarget;
    const last = this.segments[this.segments.length - 1];
    for (let i = 0; i < this.segments.length; i++) {
      const segment = this.segments[i];
      const until = segment === last ? this.clock : this.segments[i + 1].sentAt;
      let remaining = Math.max(0, until - Math.max(segment.sentAt, from));
      while (remaining > 1e-6) {
        // Le tout dernier pas, partiel, est calculé en entier puis pris à proportion : comme le serveur avance par tics
        // entiers, un pas partiel ne donnerait pas le même résultat (au stick, la position avancerait par paliers).
        const fraction = segment === last && remaining < REPLAY_STEP ? remaining / REPLAY_STEP : 1;
        const dt = fraction < 1 ? REPLAY_STEP : Math.min(REPLAY_STEP, remaining);
        remaining -= fraction < 1 ? remaining : dt;
        // La cible là où elle est au début du pas (comme le serveur, qui vise les positions du début du tic).
        const at = elapsed;
        elapsed += dt;
        for (const effect of effects) if (effect.remaining !== PERMANENT) effect.remaining -= dt;
        effects = effects.filter((e) => e.remaining === PERMANENT || e.remaining > 0);
        if (lock && lockReleased(segment.input, context.targetAlive, effects)) lock = "";
        if (isIncapacitated(effects)) continue;
        const next = simulateMovement(body, segment.input, dt, {
          effects,
          lock,
          target: lock && target ? { x: target.x + velocity.x * at, z: target.z + velocity.z * at } : null,
          confine: context.confine,
          walls: context.walls,
          bodies: context.bodies,
        });
        body =
          fraction < 1
            ? {
                x: body.x + (next.x - body.x) * fraction,
                z: body.z + (next.z - body.z) * fraction,
                // Seule la rotation au clavier est progressive ; à la souris ou au verrou, l'orientation est immédiate.
                facing: isTurning(segment.input) && !lock
                  ? normalizeAngle(body.facing + normalizeAngle(next.facing - body.facing) * fraction)
                  : next.facing,
              }
            : { x: next.x, z: next.z, facing: next.facing };
      }
    }
    return body;
  }
}

// Copie champ par champ : l'état synchronisé change sous nos pieds à chaque mise à jour du serveur.
function copyServerBody(server: ServerBody): ServerBody {
  return {
    x: server.x,
    z: server.z,
    facing: server.facing,
    lock: server.lock,
    inputSeq: server.inputSeq,
    inputTime: server.inputTime,
    effects: [...server.effects].map((e) => ({ kind: e.kind, remaining: e.remaining, duration: e.duration, value: e.value })),
  };
}

// Vitesse d'un autre joueur, d'après ses positions envoyées par le serveur et le temps de simulation qui les accompagne
// (l'heure d'arrivée, elle, varie avec le réseau) : sert à prévoir où sera la cible pendant le rejeu. Plafonnée à la
// vitesse d'une charge (au-delà, c'est un recalage, pas un déplacement).
const MAX_TARGET_SPEED = CHARGE_SPEED;

export class VelocityTracker {
  private id: string | null = null;
  private last: Position | null = null;
  private lastTime = 0;
  private velocity = { x: 0, z: 0 };

  // timeMs : temps de simulation du serveur, en millisecondes.
  update(id: string | null, position: Position | null, timeMs: number): Position {
    if (id !== this.id || !position || !this.last || timeMs < this.lastTime) {
      this.id = id;
      this.last = position ? { x: position.x, z: position.z } : null;
      this.lastTime = timeMs;
      this.velocity = { x: 0, z: 0 };
      return this.velocity;
    }
    const seconds = (timeMs - this.lastTime) / 1000;
    if (seconds <= 0) return this.velocity;
    const velocity = { x: (position.x - this.last.x) / seconds, z: (position.z - this.last.z) / seconds };
    const speed = Math.hypot(velocity.x, velocity.z);
    this.velocity = speed > MAX_TARGET_SPEED ? { x: 0, z: 0 } : velocity;
    this.last = { x: position.x, z: position.z };
    this.lastTime = timeMs;
    return this.velocity;
  }
}
