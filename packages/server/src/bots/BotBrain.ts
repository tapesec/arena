import {
  ARENA_SIZE,
  BOSS_TEAM,
  CONTROL_RULES,
  MELEE_RANGE,
  NO_INPUT,
  MOVE_SPEED,
  normalizeAngle,
  PLAYER_RADIUS,
  START_ZONES,
  type StartZone,
  directionToInput,
  distance,
  getAbility,
  isInsideObstacle,
  isOffensive,
  type ClassId,
  type MatchPhase,
  type MoveInput,
  ORDER_BUFFS,
  type OrderId,
  type OrderReply,
  type Position,
  isZoneOrder,
  ZONE_ORDER_DURATION,
  type WallLine,
} from "@arena/shared";
import type { CombatSystem } from "../CombatSystem";
import type { PlayerRuntime } from "../PlayerRuntime";
import type { Pathfinder } from "./Pathfinder";
import { onTheRun, pursuitPoint } from "./pursuit";
import { spawnShielded } from "../combat/targeting";

// Ce qu'un bot sait de la partie : uniquement ce que son équipe voit (brouillard de guerre).
export interface BotWorld {
  phase: MatchPhase;
  players: Map<string, PlayerRuntime>;
  visible: Set<string>;
  // Endroits où un coup annoncé va tomber (colonnes d'eau du Kraken) : à quitter avant qu'il tombe.
  hazards?: readonly { x: number; z: number; radius: number }[];
}

export const CASTER_CLASSES: ClassId[] = ["arcaniste", "pretre", "barde"];
const MELEE_CLASSES: ClassId[] = ["lame", "gardien"];
// Combattant au contact, ou lanceur de sorts.
export const isMelee = (p: PlayerRuntime): boolean => MELEE_CLASSES.includes(p.classDef.id);
export const isCaster = (p: PlayerRuntime): boolean => CASTER_CLASSES.includes(p.classDef.id);

// Fréquence des décisions (le déplacement, lui, est ajusté à chaque tick).
const THINK_INTERVAL = 0.25;
// However clumsy a bot (errors above 1), it still thinks some of the time and picks the right target some of the time
// (at errors 1, the editor's own values, capped as before).
const HESITATION_MAX = 0.75;
export const WRONG_TARGET_MAX = 0.6;
function errorChance(base: number, errors: number, cap: number): number {
  return Math.min(errors > 1 ? cap : 0.9, base * errors);
}
// Pursuit (see pursuit.ts): a target moving faster than this (m/s) is on the run; closer than PURSUIT_MIN_GAP (m),
// the bot simply closes in; other melee allies chasing it count when within PURSUIT_TEAM_RANGE (m) of it.
const PURSUIT_MIN_SPEED = 2;
const PURSUIT_MIN_GAP = 4;
const PURSUIT_TEAM_RANGE = 18;
// Smoothing of the speeds read from positions (share of the new reading).
const MOTION_SMOOTHING = 0.5;
// Pursuit: another melee ally must be this much closer to the target (m) to take over the chase (no swapping of roles
// between two chasers side by side).
const CHASER_MARGIN = 2;
// Recalcul régulier du chemin, la destination pouvant bouger (cible en mouvement).
const REPATH_INTERVAL = 1;
const NO_WALLS: readonly WallLine[] = [];
// Distance à partir de laquelle un point de passage est considéré comme atteint.
const WAYPOINT_REACHED = 0.6;
// Temps sans avancer avant de considérer le bot comme bloqué et de recalculer son chemin.
const STUCK_TIME = 1;
// Distance parcourue à chaque décision de fuite.
const FLEE_DISTANCE = 8;
// Distance aux bords de l'arène en dessous de laquelle on évite de fuir ou d'explorer.
const EDGE_MARGIN = 10;
// Distance à laquelle un lanceur de sorts suit son escorte quand aucun ennemi n'est en vue.
const ESCORT_DISTANCE = 3;
// Fuite : distance au reste du groupe (m) au-delà de laquelle le fuyard est attiré vers lui.
const FLEE_REGROUP_DISTANCE = 12;
// Angles essayés (en degrés) si la direction de fuite idéale est bloquée.
const FLEE_ANGLES = [0, 30, -30, 60, -60, 90, -90, 120, -120];

// Suivez-moi : distance à laquelle chaque bot suit le joueur (tirée au hasard pour qu'ils ne s'empilent pas).
const FOLLOW_MIN_DISTANCE = 2.5;
const FOLLOW_MAX_DISTANCE = 5;
// Suivi d'office du début du combat (voir followHumansAtStart) : il cesse si le joueur suivi ne s'éloigne pas d'au
// moins 1 m de sa position pendant ce temps (secondes), pour qu'un joueur absent ne retienne pas toute son équipe.
const START_FOLLOW_IDLE = 15;
// Chef d'une équipe sans humain : longueur minimale de chaque étape d'exploration (mètres).
const SCOUT_MIN_LEG = 25;
// Durée maximale de l'exploration au hasard du chef (secondes).
const SCOUT_MAX_TIME = 45;

// Ordre donné par un joueur (roue de la molette) : qui l'a donné, sa cible (Assistez-moi), et jusqu'à quand il vaut.
export interface BotOrder {
  kind: OrderId;
  issuer: PlayerRuntime;
  target: PlayerRuntime | null;
  until: number;
  // Donné d'office au début du combat, et non par le joueur.
  automatic?: boolean;
}

// Plan d'équipe en contrôle de zones (voir zonePlanner.ts, ArenaRoom.updateBotPlans) : où se tenir quand aucun ennemi
// n'est en vue, et les soleils ou lunes que son camp peut ramasser.
export interface BotPlan {
  // Point à tenir (pied d'une stèle, centre de la carte en finale) et rayon où se placer autour.
  goal: Position;
  spread: number;
  pickups: readonly Position[];
  // Détour accepté pour ramasser (mètres) ; Infinity : le bot ramasse partout (rôle libre).
  pickupRange: number;
  // Défense d'une zone attaquée : passe avant le suivi d'office du chef humain.
  urgent?: boolean;
  // Distance au point à tenir au-delà de laquelle un ennemi n'est pas poursuivi (sauf s'il vient au bot) ; Infinity :
  // chasse partout (finale).
  leash: number;
  // Bots qui tiennent le même point (son groupe) : un Gardien protège un lanceur de son groupe.
  group?: ReadonlySet<string>;
  // Balade (zone tenue calme) : pickupRange se compte depuis le point à tenir, et non depuis le bot.
  roam?: boolean;
  // Cercle de prise d'une zone à prendre ou à défendre : le bot y reste, même pour combattre ou lancer ses sorts (sa
  // présence compte pour la prise).
  anchor?: { x: number; z: number; radius: number };
  // Zones à quitter au plus vite, avant tout combat : la zone de départ protégée de l'adversaire (on y prend des coups
  // sans pouvoir les rendre), et l'extérieur de la zone de jeu qui se resserre (centre et rayon).
  avoid?: { x: number; z: number; radius: number };
  arena?: { x: number; z: number; radius: number };
  // Cible désignée de son groupe (commandant, règle botFocus) : les bots qui choisissent une cible prennent celle-ci.
  focus?: string;
  // Objectif « attaquer le Kraken » (commandant, ou ordre d'un joueur) : il compte alors parmi les ennemis du bot ; la
  // mêlée va au contact, les lanceurs de sorts restent à distance du point à tenir (sa place).
  boss?: boolean;
}

// Kraken : distance (m) à laquelle les lanceurs de sorts se tiennent de lui (hors de portée de son Fracas, à portée de
// sorts) ; marge (m) prise autour d'une colonne d'eau annoncée.
const BOSS_STANDOFF = 22;
const HAZARD_MARGIN = 1.2;

// Un ennemi qui vise ce bot d'aussi loin que ceci (m, un peu plus que la portée des sorts) est combattu, même loin du
// point à tenir : un bot riposte à qui le bombarde.
const RETALIATE_RANGE = 34;
// Cercle de prise : en deçà (m), le rappel au cercle ne laisse aucun déplacement ; portée (m) au-delà du cercle d'un
// bot de mêlée qui y est retenu ; portée (m) de ses soins au-delà du cercle.
const ANCHOR_STUCK = 1.5;
const MELEE_ANCHOR_REACH = 3;
const ANCHOR_SUPPORT_RANGE = 24;
// Marge (m) pour sortir d'une zone dangereuse (zone protégée adverse, extérieur de la zone de jeu).
const ESCAPE_MARGIN = 3;
// Un bot ne part pas ramasser avec un ennemi à moins de ceci (m).
const PICKUP_SAFE_RANGE = 15;
// Plan d'équipe : un soigneur ne traverse pas la carte pour un allié plus loin que ceci (m).
const PLAN_SUPPORT_RANGE = 40;

// Un ennemi plus près que ceci (m) est toujours combattu, même loin du point à tenir.
const SELF_DEFENSE_RANGE = 10;

// Erreur humaine : les bots ne sont pas des machines parfaites. Modifiable (les tests la coupent).
// Réglée dans l'éditeur (onglet Mode de jeu, « Imperfections des bots »).
export const HUMAN_ERRORS = {
  enabled: true,
  // Délai (en secondes) avant de remarquer un ennemi qui vient d'apparaître.
  // Lus dans les règles à chaque usage : la simulation peut les changer après le chargement.
  get reactionMin() {
    return Math.min(CONTROL_RULES.botReactionMin, CONTROL_RULES.botReactionMax);
  },
  get reactionMax() {
    return Math.max(CONTROL_RULES.botReactionMin, CONTROL_RULES.botReactionMax);
  },
  // Probabilité de laisser passer une décision : hésitation, distraction. Retarde tout,
  // y compris les soins, la fuite et les interruptions.
  get hesitation() {
    return CONTROL_RULES.botHesitation / 100;
  },
  // Probabilité, en choisissant une nouvelle cible, de prendre un ennemi au hasard plutôt que le meilleur.
  get wrongTarget() {
    return CONTROL_RULES.botWrongTarget / 100;
  },
};

// Décision par scores (règle botScores, décidée le 2026-12-08, voir classBots.ts) : une action possible, sa note (0 à
// 100) et ce qu'elle fait. act retourne faux si elle n'a rien pu faire (sort pas prêt, acculé…) : la suivante est
// alors essayée. urgent : une hésitation ne la retarde pas (soin vital, fuite).
export interface Choice {
  name: string;
  score: number;
  urgent?: boolean;
  act: () => boolean | void;
}

// Base commune des bots : perception, utilisation des compétences et déplacements.
// Chaque classe définit son comportement dans think() (voir classBots.ts).
// Un bot joue avec les mêmes commandes qu'un joueur : il ne fait que choisir quoi envoyer.
export class BotBrain {
  protected world!: BotWorld;
  private destination: Position | null = null;
  private stopDistance = 0;
  private path: Position[] = [];
  // La dernière recherche n'a trouvé aucun chemin.
  private pathMissing = false;
  // The ice walls the path was worked out with.
  private pathWalls: readonly WallLine[] | null = null;
  private repathTimer = 0;
  // Décalage aléatoire pour que les bots ne réfléchissent pas tous au même moment.
  private thinkTimer = Math.random() * THINK_INTERVAL;
  // Mémoire et exploration quand aucun ennemi n'est en vue.
  private lastSeenEnemy: Position | null = null;
  private exploreTarget: Position | null = null;
  // Début du combat d'une équipe sans humain (voir followHumansAtStart) : attente jusqu'à holdUntil, et le chef
  // explore la carte au hasard (scouting) jusqu'au premier ennemi aperçu.
  private holdUntil = -Infinity;
  private scouting = false;
  private scoutUntil = Infinity;
  private visitedEnemyZone = false;
  private lastInput: MoveInput = NO_INPUT;
  private lastPosition: Position | null = null;
  private stuckTime = 0;
  // Instant (temps de la partie) à partir duquel chaque ennemi visible est remarqué.
  private noticedAt = new Map<string, number>();
  // Ordre en cours (un seul à la fois : un nouvel ordre remplace le précédent).
  order: BotOrder | null = null;
  private followDistance = FOLLOW_MIN_DISTANCE + Math.random() * (FOLLOW_MAX_DISTANCE - FOLLOW_MIN_DISTANCE);
  // Suivi d'office : dernière position où le joueur suivi a bougé, et quand.
  private guideMark: { x: number; z: number; at: number } | null = null;
  // Suivi d'office mis de côté par un ordre ponctuel (buff, soin, vitesse…) : il reprend quand cet ordre est fini.
  private resumeFollow: BotOrder | null = null;

  // Zone de départ de chaque équipe (la salle la règle d'après les camps tirés au sort).
  startZones: StartZone[] = START_ZONES;
  // Contrôle de zones : plan donné par la salle (null : comportement d'avant, vers le camp adverse) ; place de ce bot
  // autour du point à tenir (angle et part du rayon, tirés une fois : les bots ne s'empilent pas).
  plan: BotPlan | null = null;
  // Décisions par scores pour les classes qui en ont (règle botScores ; la salle peut l'imposer par équipe pour mesurer
  // une IA contre l'autre), et dernière action choisie (pour l'affichage des intentions).
  scored = CONTROL_RULES.botScores >= 1;
  // Mesure d'une classe contre elle-même : ce bot garde ses anciennes listes de priorités, sans rien changer d'autre.
  lists = false;
  protected get decides(): boolean {
    return this.scored && !this.lists;
  }
  intent = "";
  // How error-prone this bot is, against the rules of the game (1): reaction delays, hesitations and wrong targets are
  // multiplied by it (the 3v3 format makes the opponents of a newcomer clumsier, see SkirmishRoom).
  errors = 1;
  // How slowly it thinks (multiplies the time between its decisions; 1: every THINK_INTERVAL), and the chance that its
  // urgent decisions (interrupting, saving an ally, fleeing) still go through when it hesitates (1: always). Both lowered
  // for the clumsy opponents of the 3v3 format (SkirmishBotLevel).
  pace = 1;
  reflexes = 1;
  // Misjudgement of its scored decisions (0: none): each score is shifted at random by up to this many points, so a
  // clumsy bot sometimes picks a worse action (3v3 format, SkirmishBotLevel.misjudge).
  judgement = 0;
  // Objectif donné par le plan de son équipe, en clair (« prend B », « défend A »…), pour le même affichage.
  mission = "";
  private planSpot = { angle: Math.random() * Math.PI * 2, reach: Math.sqrt(Math.random()) };

  constructor(
    readonly player: PlayerRuntime,
    protected combat: CombatSystem,
    private pathfinder: Pathfinder,
  ) {}

  update(dt: number, world: BotWorld) {
    if (!this.player.alive) {
      this.order = null;
      this.resumeFollow = null;
      this.stop();
      return;
    }
    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer += THINK_INTERVAL * this.pace;
      this.world = world;
      // L'action affichée est celle de cette réflexion (vide si aucune décision par scores n'est prise).
      this.intent = "";
      this.updateNoticed();
      this.rememberEnemies();
      this.trackMotion();
      if (world.phase === "preparation") this.prepare();
      else if (world.phase === "fighting") {
        this.expireOrder();
        // Attente du départ (équipe sans humain), sauf si un ennemi se montre déjà : l'attente cesse alors pour de bon.
        if (this.enemies().length > 0) this.holdUntil = -Infinity;
        if (this.combat.now < this.holdUntil) {
          this.stop();
          return;
        }
        // Chef éclaireur : il explore tant qu'aucun ennemi n'a été aperçu (ses réflexes de classe, comme rester près
        // d'un protégé, retiendraient toute l'équipe qui le suit).
        if (this.scouting && (this.lastSeenEnemy || this.enemies().length > 0 || this.combat.now > this.scoutUntil)) {
          this.scouting = false;
        }
        if (this.scouting) this.scout();
        // Hésitation : le bot continue ce qu'il faisait au lieu de réagir.
        else if (this.escape() || this.dodge()) {
          // Sortie d'une zone dangereuse, ou d'un coup annoncé : rien d'autre ne compte.
        } else if (!(HUMAN_ERRORS.enabled && Math.random() < errorChance(HUMAN_ERRORS.hesitation, this.errors, HESITATION_MAX))) this.think();
        // Hésitation : seules les urgences passent (décisions par scores), et pas toujours pour un bot maladroit, qui
        // est alors distrait jusqu'à sa prochaine décision (il lâche aussi son attaque automatique).
        else if (Math.random() < this.reflexes) this.thinkUrgent();
        else this.distract();
        if (!this.escaping) this.follow();
      } else this.stop();
    }
    // Every tick, not every decision: a teammate's fresh mez (or Ballad) must not be broken by the next bolt.
    if (this.world?.phase === "fighting") this.keepShooting();
    this.steer(dt);
  }

  // Temps de réaction : un ennemi qui apparaît n'est pris en compte qu'après un court délai.
  private updateNoticed() {
    for (const id of this.noticedAt.keys()) {
      if (!this.world.visible.has(id)) this.noticedAt.delete(id);
    }
    for (const id of this.world.visible) {
      if (this.noticedAt.has(id)) continue;
      const delay = HUMAN_ERRORS.enabled
        ? (HUMAN_ERRORS.reactionMin + Math.random() * (HUMAN_ERRORS.reactionMax - HUMAN_ERRORS.reactionMin)) * this.errors
        : 0;
      this.noticedAt.set(id, this.combat.now + delay);
    }
  }

  // Every enemy will be noticed again after a reaction delay (3v3 format: a new round).
  protected forgetNoticed() {
    this.noticedAt.clear();
  }

  // Retient la position de l'ennemi visible le plus proche, pour y retourner s'il disparaît.
  private rememberEnemies() {
    const enemy = this.nearest(this.enemies());
    if (enemy) {
      this.lastSeenEnemy = { x: enemy.state.x, z: enemy.state.z };
      this.exploreTarget = null;
    }
  }

  // --- Ordres ---

  // Reçoit un ordre d'un joueur de son équipe : retourne la réponse du bot. S'il refuse, il garde son ordre précédent.
  receiveOrder(kind: OrderId, issuer: PlayerRuntime, target: PlayerRuntime | null, automatic = false): OrderReply {
    const refusal = this.refuseOrder(kind, issuer);
    if (refusal) return refusal;
    // Un ordre du joueur qui n'est pas Suivez-moi interrompt le suivi d'office sans l'annuler ; un ordre ponctuel (soin,
    // vitesse…) met de même de côté un ordre de zone, repris ensuite.
    const current = this.order;
    const aside = current && (current.automatic || (isZoneOrder(current.kind) && !isZoneOrder(kind)));
    // Deux ordres ponctuels de suite : l'ordre mis de côté par le premier le reste.
    const ponctual = kind !== "follow" && !isZoneOrder(kind);
    this.resumeFollow = kind !== "follow" && aside ? current : ponctual ? this.resumeFollow : null;
    const duration = isZoneOrder(kind) ? ZONE_ORDER_DURATION : this.orderDuration(kind);
    this.order = { kind, issuer, target, until: this.combat.now + duration, automatic };
    if (automatic) this.guideMark = { x: issuer.state.x, z: issuer.state.z, at: this.combat.now };
    return kind;
  }

  // Raison de ne pas pouvoir obéir (compétence en recharge…), ou null.
  protected refuseOrder(_kind: OrderId, _issuer: PlayerRuntime): OrderReply | null {
    return null;
  }

  // Durée maximale d'un ordre (secondes) ; par défaut, jusqu'au prochain ordre.
  protected orderDuration(_kind: OrderId): number {
    return Infinity;
  }

  // Buffs que ce bot peut lancer et que le joueur n'a pas (Buff please).
  missingBuffs(player: PlayerRuntime): string[] {
    return (ORDER_BUFFS[this.classId] ?? []).filter((buff) => !player.has(buff));
  }

  // Un ordre cesse à la mort ou au départ (déconnexion) de celui qui l'a donné ou de sa cible, ou une fois son temps
  // écoulé.
  private expireOrder() {
    const order = this.order;
    if (!order) return;
    const present = (p: PlayerRuntime) => p.alive && this.world.players.get(p.id) === p;
    if (!present(order.issuer) || (order.target && !present(order.target)) || this.combat.now > order.until) this.order = null;
  }

  // Suivez-moi : tant qu'aucun ennemi n'est en vue, le bot suit le joueur ; au premier ennemi aperçu, l'ordre cesse
  // et le bot engage le combat comme d'habitude.
  private follow() {
    // Le suivi d'office cesse au premier ennemi aperçu ; un ordre de zone mis de côté, lui, reprend après l'ordre
    // ponctuel.
    if (this.enemies().length > 0 && this.resumeFollow?.automatic) this.resumeFollow = null;
    // Ordre ponctuel terminé : le suivi d'office reprend, si le joueur suivi est toujours là.
    const resume = this.resumeFollow;
    if (!this.order && resume) {
      this.resumeFollow = null;
      if (resume.issuer.alive && this.world.players.get(resume.issuer.id) === resume.issuer) this.order = resume;
    }
    if (this.order?.kind !== "follow") return;
    // Défense d'une zone attaquée (contrôle de zones) : le suivi d'office attend.
    if (this.plan?.urgent && this.order.automatic) return;
    if (this.enemies().length > 0 || this.guideIdle()) {
      this.order = null;
      return;
    }
    if (!this.isCasting) this.moveTo(this.order.issuer.state, this.followDistance);
  }

  // Suivi d'office : le joueur suivi n'a pas bougé depuis START_FOLLOW_IDLE secondes.
  private guideIdle(): boolean {
    if (!this.order?.automatic) return false;
    const { x, z } = this.order.issuer.state;
    const now = this.combat.now;
    if (!this.guideMark || distance(this.guideMark, { x, z }) > 1) this.guideMark = { x, z, at: now };
    return now - this.guideMark.at > START_FOLLOW_IDLE;
  }

  // Assistez-moi : la cible du joueur, tant que l'équipe la voit.
  protected assistTarget(): PlayerRuntime | undefined {
    const target = this.order?.kind === "assist" ? this.order.target : null;
    // Le Kraken ne se cache pas : il est toujours en vue.
    return target?.alive && (target.state.team === BOSS_TEAM || this.world.visible.has(target.id)) ? target : undefined;
  }

  // Pendant la préparation, par défaut, on attend sans bouger.
  protected prepare() {
    this.stop();
  }

  // Pendant une hésitation : rien par défaut ; les classes à décisions par scores y jouent leurs urgences.
  protected thinkUrgent() {}

  // Décision par scores : la mieux notée des actions possibles (note > 0), la suivante si elle n'a rien pu faire.
  // urgentOnly : pendant une hésitation, seulement les urgences.
  protected choose(choices: readonly (Choice | null | undefined | false | 0)[], urgentOnly = false) {
    const possible = choices.filter((c): c is Choice => !!c && c.score > 0 && (!urgentOnly || !!c.urgent));
    const judged = new Map(possible.map((c) => [c, c.score + (this.judgement > 0 ? (Math.random() * 2 - 1) * this.judgement : 0)]));
    possible.sort((a, b) => judged.get(b)! - judged.get(a)!);
    for (const choice of possible) {
      if (choice.act() === false) continue;
      this.intent = choice.name;
      return;
    }
  }

  // Comportement par défaut : rejoindre l'ennemi visible le plus proche et le frapper.
  protected think() {
    const enemy = this.nearest(this.enemies());
    if (enemy) this.meleeAttack(enemy);
    else this.advance();
  }

  // --- Perception ---

  protected get self(): PlayerRuntime {
    return this.player;
  }

  protected get classId(): ClassId {
    return this.player.classDef.id;
  }

  protected enemies(): PlayerRuntime[] {
    return [...this.world.players.values()].filter(
      (p) =>
        p.alive &&
        p.state.team !== this.player.state.team &&
        // Le Kraken (boss neutre) : seulement quand c'est l'objectif du bot (plan de l'équipe, ordre « Attaquez le
        // Kraken ») ou la cible d'un « Assistez-moi » ; il est alors toujours en vue.
        (p.state.team !== BOSS_TEAM || this.fightsBoss(p)) &&
        // Zone de départ protégée (contrôle de zones) : un ennemi qu'on ne peut pas toucher n'est pas une cible.
        !spawnShielded(this.player, p) &&
        // Plan d'équipe : on ne poursuit pas un ennemi loin du point à tenir, sauf s'il vient à soi ou s'il nous vise.
        // Pas de laisse en suivant un chef humain ou en obéissant à un autre ordre que de zone : on se bat là où il est.
        (!this.leashed ||
          Math.hypot(p.state.x - this.plan!.goal.x, p.state.z - this.plan!.goal.z) <= this.reach ||
          this.distanceTo(p) <= SELF_DEFENSE_RANGE ||
          (p.targetId === this.player.id && this.distanceTo(p) <= RETALIATE_RANGE && !(this.plan!.anchor && isMelee(this.player)))) &&
        (p.state.team === BOSS_TEAM || (this.noticedAt.get(p.id) ?? Infinity) <= this.combat.now),
    );
  }

  private fightsBoss(boss: PlayerRuntime): boolean {
    return (!!this.plan?.boss && this.leashed) || (this.order?.kind === "assist" && this.order.target === boss);
  }

  // Le Kraken, quand ce bot le combat.
  protected bossEnemy(): PlayerRuntime | undefined {
    return this.enemies().find((p) => p.state.team === BOSS_TEAM);
  }

  // Portée d'action autour du point à tenir : la laisse ; retenu dans un cercle de prise, un bot de mêlée ne vise que ce
  // qu'il peut atteindre sans en sortir.
  private get reach(): number {
    const plan = this.plan!;
    return plan.anchor && isMelee(this.player) ? plan.anchor.radius + MELEE_ANCHOR_REACH : plan.leash;
  }

  // La laisse du plan s'applique : un plan, et aucun ordre autre que de zone (un suivi, une assistance… mènent ailleurs).
  private get leashed(): boolean {
    return !!this.plan && (!!this.plan.urgent || !this.order || isZoneOrder(this.order.kind));
  }

  // Alliés que ce bot soutient (soins) : avec un plan d'équipe, ceux qui ne sont pas à l'autre bout de la carte.
  protected supportedAllies(): PlayerRuntime[] {
    const allies = this.allies();
    if (!this.leashed) return allies;
    // Retenu dans un cercle de prise : les alliés qu'un sort atteint depuis le cercle.
    const anchor = this.plan!.anchor;
    if (anchor) return allies.filter((a) => a === this.player || Math.hypot(a.state.x - anchor.x, a.state.z - anchor.z) <= anchor.radius + ANCHOR_SUPPORT_RANGE);
    return allies.filter((a) => a === this.player || this.distanceTo(a) <= PLAN_SUPPORT_RANGE);
  }

  // Alliés de son groupe (même point à tenir), et les joueurs humains ; sans plan, tous les autres alliés.
  protected groupAllies(): PlayerRuntime[] {
    const group = this.plan?.group;
    const others = this.otherAllies();
    return group && this.leashed ? others.filter((a) => group.has(a.id) || !a.state.isBot) : others;
  }

  // Alliés vivants, soi-même compris.
  // (Not the units summoned by the team, the Arcanist's fire elementals: nobody guards or heals them.)
  protected allies(): PlayerRuntime[] {
    return [...this.world.players.values()].filter((p) => p.alive && !p.owner && p.state.team === this.player.state.team);
  }

  // Alliés vivants, sans soi-même.
  protected otherAllies(): PlayerRuntime[] {
    return this.allies().filter((p) => p !== this.player);
  }

  protected deadAllies(): PlayerRuntime[] {
    return [...this.world.players.values()].filter((p) => !p.alive && !p.owner && p.state.team === this.player.state.team);
  }

  protected distanceTo(other: PlayerRuntime | Position): number {
    const pos = "state" in other ? other.state : other;
    return distance(this.player.state, pos);
  }

  protected nearest(players: PlayerRuntime[]): PlayerRuntime | undefined {
    let best: PlayerRuntime | undefined;
    let bestDistance = Infinity;
    for (const p of players) {
      const d = this.distanceTo(p);
      if (d < bestDistance) {
        bestDistance = d;
        best = p;
      }
    }
    return best;
  }

  // Cible prioritaire : celle du joueur qui a demandé assistance, sinon le premier groupe de classes qui a un représentant visible, puis le plus proche.
  // On garde la cible actuelle tant qu'elle reste dans le meilleur groupe, pour ne pas papillonner.
  protected pickTarget(priorities: ClassId[][]): PlayerRuntime | undefined {
    const assisted = this.assistTarget();
    if (assisted) return assisted;
    const enemies = this.enemies();
    // Cible désignée de son groupe, si ce bot peut la combattre (en vue, à sa portée autour du point à tenir).
    const focus = this.leashed && this.plan?.focus ? enemies.find((p) => p.id === this.plan!.focus) : undefined;
    if (focus) return focus;
    const rank = (p: PlayerRuntime) => {
      const index = priorities.findIndex((group) => group.includes(p.classDef.id));
      return index === -1 ? priorities.length : index;
    };
    const bestRank = Math.min(...enemies.map(rank));
    const candidates = enemies.filter((p) => rank(p) === bestRank);
    const current = candidates.find((p) => p.id === this.player.targetId);
    if (current) return current;
    // Erreur de jugement : de temps en temps, une cible moins pertinente.
    if (HUMAN_ERRORS.enabled && enemies.length > 0 && Math.random() < errorChance(HUMAN_ERRORS.wrongTarget, this.errors, 0.9)) {
      return enemies[Math.floor(Math.random() * enemies.length)];
    }
    return this.nearest(candidates);
  }

  // Ennemis de mêlée proches, ou qui viennent de nous frapper au corps à corps.
  protected meleeThreats(radius: number): PlayerRuntime[] {
    const recentlyHit = this.combat.now - this.player.lastMeleeHitAt < 1.5;
    return this.enemies().filter(
      (p) =>
        (isMelee(p) && this.distanceTo(p) <= radius) ||
        (recentlyHit && p.id === this.player.lastMeleeAttackerId),
    );
  }

  // Ennemi le plus entamé sous cette part de sa vie, à cette distance au plus, que la mêlée peut frapper. Celui que
  // le bot vise déjà reste retenu moitié plus loin (pas de va-et-vient avec sa cible habituelle s'il recule).
  protected weakest(enemies: PlayerRuntime[], hp: number, reach: number): PlayerRuntime | undefined {
    const within = (e: PlayerRuntime) => this.distanceTo(e) <= (e.id === this.player.targetId ? reach * 1.5 : reach);
    return enemies.filter((e) => this.hpRatio(e) < hp && within(e) && !e.has("meleeImmune")).sort((a, b) => a.state.hp - b.state.hp)[0];
  }

  protected get isCasting(): boolean {
    return this.player.state.castAbility !== "";
  }

  protected hpRatio(p: PlayerRuntime): number {
    return p.state.hp / p.state.maxHp;
  }

  // --- Actions ---

  // Tente d'utiliser une compétence (sur la cible donnée, ou sans cible). Retourne vrai si c'est parti.
  // aim: the direction (radians, like facing) of an ability aimed by the player (the Ice Wall).
  protected tryUse(abilityId: string, target?: PlayerRuntime, aim: number | null = null): boolean {
    const ability = getAbility(abilityId);
    // Compétence absente de la barre (à débloquer) : rien à tenter, et la cible ne change pas.
    if (!ability || !this.player.classDef.abilities.includes(abilityId)) return false;
    // Global cooldown running: nothing would go off, and the target is kept.
    if (this.combat.now < this.player.globalReadyAt) return false;
    if (target) this.combat.setTarget(this.player.id, target.id === this.player.id ? null : target.id);
    // Une compétence offensive exige de faire face à la cible.
    if (isOffensive(ability)) this.combat.faceTarget(this.player.id);
    if (!this.combat.canUse(this.player.id, abilityId, true)) return false;
    // Une incantation exige d'être immobile : on ne s'arrête que si elle va vraiment partir.
    if (ability.castTime > 0) this.stop();
    this.combat.useAbility(this.player.id, abilityId, false, aim);
    return true;
  }

  // Compétence instantanée lancée sur un autre que sa cible (Coup de pied, Garde, Provocation…) : le bot retrouve
  // ensuite sa cible, que la compétence soit partie ou non.
  protected useAside(abilityId: string, target: PlayerRuntime): boolean {
    const previous = this.player.targetId;
    const used = this.tryUse(abilityId, target);
    this.combat.setTarget(this.player.id, previous);
    return used;
  }

  // The ability is on this bot's bar (the 3v3 format reduces it to what the player has unlocked).
  protected has(abilityId: string): boolean {
    return this.player.classDef.abilities.includes(abilityId);
  }

  protected isReady(abilityId: string): boolean {
    return this.player.isReady(abilityId, this.combat.now);
  }

  // Caster: its ranged basic attack (a bolt, see ClassDef.autoAttack) stays on at the enemy it targets, wherever it
  // goes; it is cut on a mezzed target, which a bolt would wake up (as a player would), and not turned on under its
  // Rhythmic Ballad, which any action would end. The server holds it during casts and the global cooldown.
  private keepShooting() {
    if (!this.player.classDef.autoAttack.range || this.distracted()) return;
    const target = this.player.targetId ? this.world.players.get(this.player.targetId) : undefined;
    const enemy = !!target?.alive && target.state.team !== this.player.state.team;
    const wanted = enemy && !target!.has("mez") && !this.player.has("ballad");
    if (wanted !== this.player.state.attacking && (wanted || enemy)) this.combat.toggleAttack(this.player.id);
  }

  // Distracted (a clumsy bot missing even an urgency): its auto-attack stops, as a player who lost the thread; a caster's
  // bolt resumes at its next decision, a melee swing only when it decides again to strike (a full decision).
  private distractedUntil = -Infinity;
  private distract() {
    this.distractedUntil = this.combat.now + THINK_INTERVAL * this.pace;
    if (this.player.state.attacking) this.combat.toggleAttack(this.player.id);
  }
  private distracted() {
    return this.combat.now < this.distractedUntil;
  }

  // Rejoint la cible au corps à corps et active l'attaque automatique.
  protected meleeAttack(target: PlayerRuntime) {
    this.combat.setTarget(this.player.id, target.id);
    if (this.distanceTo(target) > MELEE_RANGE - 0.5) {
      const lead = this.pursuit(target);
      if (lead) this.moveTo(lead, 0.5);
      else this.moveTo(target.state, MELEE_RANGE - 1);
    } else {
      this.stop();
      this.combat.faceTarget(this.player.id);
    }
    if (!this.player.state.attacking) this.combat.toggleAttack(this.player.id);
  }

  // Speeds of the players in sight, read from their positions from one decision to the next (as a player sees them
  // move: not from their keys).
  private motion = new Map<string, { x: number; z: number; at: number; vx: number; vz: number; turn: number }>();
  private trackMotion() {
    const now = this.combat.now;
    for (const p of this.world.players.values()) {
      if (!p.alive || !this.world.visible.has(p.id)) {
        this.motion.delete(p.id);
        continue;
      }
      const last = this.motion.get(p.id);
      const dt = last ? now - last.at : 0;
      if (!last || dt > 1) {
        this.motion.set(p.id, { x: p.state.x, z: p.state.z, at: now, vx: 0, vz: 0, turn: 0 });
        continue;
      }
      if (dt < 0.1) continue;
      const vx = (p.state.x - last.x) / dt;
      const vz = (p.state.z - last.z) / dt;
      // A jump no runner makes (blink, leap, knockback, charge, back to the pen): read afresh from here, not smoothed in.
      if (Math.hypot(vx, vz) > MOVE_SPEED * 1.5) {
        this.motion.set(p.id, { x: p.state.x, z: p.state.z, at: now, vx: 0, vz: 0, turn: 0 });
        continue;
      }
      // Turn: how much its heading changed since the last reading (when it moved both times).
      const moving = Math.hypot(vx, vz) > 1 && Math.hypot(last.vx, last.vz) > 1;
      const turn = moving ? normalizeAngle(Math.atan2(vz, vx) - Math.atan2(last.vz, last.vx)) / dt : 0;
      this.motion.set(p.id, {
        x: p.state.x,
        z: p.state.z,
        at: now,
        vx: last.vx + (vx - last.vx) * MOTION_SMOOTHING,
        vz: last.vz + (vz - last.vz) * MOTION_SMOOTHING,
        turn: last.turn + (turn - last.turn) * MOTION_SMOOTHING,
      });
    }
  }

  // Where to run to catch a target on the run (see pursuit.ts): the melee ally nearest to it chases it, the others
  // cut its way; alone, a little ahead of it. None (null): the target stands, comes, or is close: straight at it.
  private pursuit(target: PlayerRuntime): Position | null {
    const seen = this.motion.get(target.id);
    if (!seen || this.distanceTo(target) < PURSUIT_MIN_GAP || this.player.immobilized) return null;
    const velocity = { x: seen.vx, z: seen.vz };
    const self = this.player.state;
    if (!onTheRun(self, target.state, velocity, PURSUIT_MIN_SPEED)) return null;
    const chasers = this.allies().filter(
      (a) => a.targetId === target.id && isMelee(a) && distance(a.state, target.state) <= PURSUIT_TEAM_RANGE,
    );
    // Beyond that range, the bot is no part of the chase yet: it closes in straight (every chaser sees the same group).
    if (distance(self, target.state) > PURSUIT_TEAM_RANGE) return null;
    if (!chasers.includes(this.player)) chasers.push(this.player);
    // The chaser: the nearest, unless within CHASER_MARGIN of another (then the first by id, so that both agree).
    const gap = (p: PlayerRuntime) => distance(p.state, target.state);
    const closest = Math.min(...chasers.map(gap));
    const chaser = chasers.filter((p) => gap(p) <= closest + CHASER_MARGIN).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    const role = chasers.length === 1 ? "alone" : chaser === this.player ? "chaser" : "cutter";
    if (role === "chaser") return null;
    const point = pursuitPoint(self, target.state, velocity, MOVE_SPEED, role, seen.turn);
    // A point behind a wall, a decor or the edge (a target running along it): a shorter lead, down to the target.
    for (const share of [1, 0.7, 0.45, 0.25]) {
      const lead = { x: target.state.x + (point.x - target.state.x) * share, z: target.state.z + (point.z - target.state.z) * share };
      if (!isInsideObstacle(lead, PLAYER_RADIUS) && this.pathfinder.walkable(lead)) return lead;
    }
    return null;
  }

  // Sans ennemi en vue : les lanceurs suivent un allié de mêlée (à défaut, un joueur humain de leur équipe) ;
  // les autres vont là où un ennemi a été vu pour la dernière fois, puis vers le camp adverse, puis explorent.
  protected advance() {
    if (this.plan) {
      this.followPlan(this.plan);
      return;
    }
    if (CASTER_CLASSES.includes(this.classId)) {
      const others = this.otherAllies();
      const escort =
        this.nearest(others.filter((p) => isMelee(p))) ??
        this.nearest(others.filter((p) => !p.state.isBot));
      if (escort) {
        this.moveTo(escort.state, ESCORT_DISTANCE);
        return;
      }
    }
    if (this.lastSeenEnemy && this.distanceTo(this.lastSeenEnemy) > 3) {
      this.moveTo(this.lastSeenEnemy, 2);
      return;
    }
    this.lastSeenEnemy = null;
    if (!this.exploreTarget || this.distanceTo(this.exploreTarget) < 3) {
      this.exploreTarget = this.visitedEnemyZone ? this.randomPoint() : this.startZones[1 - this.player.state.team];
      this.visitedEnemyZone = true;
    }
    this.moveTo(this.exploreTarget, 2);
  }

  // Contrôle de zones : sans ennemi tout proche, un soleil ou une lune à portée de détour, sinon sa place près du point
  // à tenir.
  private followPlan(plan: BotPlan) {
    // Tout ennemi visible compte ici, même loin du point à tenir (pas de ramassage sous son nez).
    const threat = [...this.world.players.values()].some(
      (p) => p.alive && p.state.team !== this.player.state.team && this.world.visible.has(p.id) && this.distanceTo(p) <= PICKUP_SAFE_RANGE,
    );
    if (!threat) {
      let pickup: Position | null = null;
      let best = plan.pickupRange;
      for (const p of plan.pickups) {
        // Balade : la distance se compte depuis le point à tenir (le bot ne s'en éloigne pas de proche en proche).
        // Pendant une prise ou une défense : seulement ce qui est dans le cercle (on ne le quitte pas).
        if (plan.anchor && Math.hypot(p.x - plan.anchor.x, p.z - plan.anchor.z) > plan.anchor.radius) continue;
        const d = plan.roam ? Math.hypot(p.x - plan.goal.x, p.z - plan.goal.z) : this.distanceTo(p);
        if (d < best) {
          best = d;
          pickup = p;
        }
      }
      if (pickup) {
        this.goTo(pickup, 0.3);
        return;
      }
    }
    // Kraken : les lanceurs de sorts s'arrêtent à distance, du côté d'où ils viennent.
    if (plan.boss && CASTER_CLASSES.includes(this.classId)) {
      if (this.distanceTo(plan.goal) > BOSS_STANDOFF + 2) this.moveTo(plan.goal, BOSS_STANDOFF);
      else this.stop();
      return;
    }
    const spot = {
      x: plan.goal.x + Math.cos(this.planSpot.angle) * plan.spread * this.planSpot.reach,
      z: plan.goal.z + Math.sin(this.planSpot.angle) * plan.spread * this.planSpot.reach,
    };
    this.moveTo(this.pathfinder.reachable(spot) ? spot : plan.goal, 1.5);
  }

  // Point libre au hasard dans l'arène, à l'écart des bords, et si possible à au moins minDistance mètres du bot.
  private randomPoint(minDistance = 0): Position {
    const range = ARENA_SIZE / 2 - EDGE_MARGIN;
    for (let attempt = 0; ; attempt++) {
      const point = { x: (Math.random() * 2 - 1) * range, z: (Math.random() * 2 - 1) * range };
      if (isInsideObstacle(point, PLAYER_RADIUS + 0.5)) continue;
      // Ni dans l'eau, ni sur un îlot sans passage (les 200 premiers essais).
      if (attempt < 200 && !this.pathfinder.reachable(point)) continue;
      if (attempt < 50 && this.distanceTo(point) < minDistance) continue;
      return point;
    }
  }

  // Début du combat d'une équipe sans humain : attendre ce temps (secondes) avant d'agir.
  // Sans chef (mort avant le contact), le bot explore lui aussi au hasard au lieu de foncer vers le camp adverse.
  holdStart(seconds: number) {
    this.holdUntil = this.combat.now + seconds;
    this.visitedEnemyZone = true;
  }

  // Chef d'une équipe sans humain : exploration au hasard, étape par étape (ses coéquipiers le suivent).
  private scout() {
    if (!this.exploreTarget || this.distanceTo(this.exploreTarget) < 3) this.exploreTarget = this.randomPoint(SCOUT_MIN_LEG);
    this.moveTo(this.exploreTarget, 2);
  }

  // Début du combat d'une équipe sans humain : ce bot est le chef qui explore.
  // L'exploration au hasard dure au plus SCOUT_MAX_TIME secondes ; ensuite, le chef va vers le camp adverse.
  startScouting() {
    this.scouting = true;
    this.scoutUntil = this.holdUntil + SCOUT_MAX_TIME;
    this.exploreTarget = null;
    this.visitedEnemyZone = false;
  }

  // Reste entre min et max mètres de la cible : s'approche si trop loin, recule si trop près.
  // Retourne vrai si le bot est déjà à bonne distance.
  protected keepDistance(target: PlayerRuntime, min: number, max: number): boolean {
    const d = this.distanceTo(target);
    if (d > max) {
      this.moveTo(target.state, max - 2);
      return false;
    }
    if (d < min) {
      // Acculé (aucune direction de fuite) : on se bat d'ici plutôt que d'attendre sans rien faire.
      return !this.flee([target]);
    }
    return true;
  }

  // S'éloigne des menaces, en se rapprochant si possible de ses alliés. Retourne faux si aucune direction n'est libre
  // (acculé contre un bord ou un obstacle).
  protected flee(threats: PlayerRuntime[]): boolean {
    // Rooté (ou contrôlé) : fuir ne mène nulle part, le bot agit sur place.
    if (this.player.immobilized) return false;
    const pos = this.player.state;
    let dx = 0;
    let dz = 0;
    for (const threat of threats) {
      const vx = pos.x - threat.state.x;
      const vz = pos.z - threat.state.z;
      const d = Math.max(0.5, Math.hypot(vx, vz));
      // Plus la menace est proche, plus elle pèse dans la direction de fuite.
      dx += vx / (d * d);
      dz += vz / (d * d);
    }
    let length = Math.hypot(dx, dz);
    if (length < 1e-6) return false;
    dx /= length;
    dz /= length;

    // Attirance vers le reste du groupe, qui pourra nous protéger.
    const others = this.otherAllies();
    if (others.length > 0) {
      const cx = others.reduce((sum, p) => sum + p.state.x, 0) / others.length;
      const cz = others.reduce((sum, p) => sum + p.state.z, 0) / others.length;
      const toGroup = Math.hypot(cx - pos.x, cz - pos.z);
      // Seulement une fois assez loin du groupe : attiré dès 4 m (ancien réglage, gardé sans les décisions par scores),
      // un fuyard tournait autour d'un allié proche et revenait au contact de la mêlée.
      if (toGroup > (this.scored ? FLEE_REGROUP_DISTANCE : 4)) {
        dx += ((cx - pos.x) / toGroup) * 0.8;
        dz += ((cz - pos.z) / toGroup) * 0.8;
        length = Math.hypot(dx, dz);
        if (length > 1e-6) {
          dx /= length;
          dz /= length;
        }
      }
    }

    // On essaie la direction idéale, puis des directions de plus en plus écartées, en évitant d'abord les bords de
    // l'arène où l'on finirait acculé ; si tout est refusé (combat près d'une zone de départ, proche du bord), on
    // accepte d'approcher du bord plutôt que de rester planté.
    for (const limit of [ARENA_SIZE / 2 - EDGE_MARGIN, ARENA_SIZE / 2 - 2]) {
      for (const degrees of FLEE_ANGLES) {
        const angle = (degrees * Math.PI) / 180;
        const rx = dx * Math.cos(angle) - dz * Math.sin(angle);
        const rz = dx * Math.sin(angle) + dz * Math.cos(angle);
        const point = { x: pos.x + rx * FLEE_DISTANCE, z: pos.z + rz * FLEE_DISTANCE };
        if (Math.abs(point.x) > limit || Math.abs(point.z) > limit) continue;
        if (isInsideObstacle(point, PLAYER_RADIUS + 0.3)) continue;
        // Retenu au bord du cercle de prise dans cette direction : on en essaie une autre.
        if (!this.moveTo(point, 0.5)) continue;
        return true;
      }
    }
    return false;
  }

  // --- Déplacement ---

  // Se rend à moins de stopDistance de la destination, en contournant les obstacles.
  // Contrôle de zones : dans la zone protégée adverse ou hors de la zone de jeu, le bot en sort tout droit (au plus
  // court) avant de faire quoi que ce soit d'autre. Retourne vrai s'il s'en occupe.
  private escaping = false;

  // Coup annoncé (colonne d'eau du Kraken) à l'endroit du bot : il en sort, par le côté libre le plus proche de l'axe
  // qui l'en éloigne. Une hésitation la lui fait manquer pour cette réflexion ; immobilisé, il la subit.
  private dodge(): boolean {
    const hazards = this.world.hazards;
    if (!hazards?.length || this.player.immobilized) return false;
    const pos = this.player.state;
    const inside = (p: Position) => hazards.some((h) => Math.hypot(p.x - h.x, p.z - h.z) <= h.radius + HAZARD_MARGIN);
    if (!inside(pos)) return false;
    if (HUMAN_ERRORS.enabled && Math.random() < HUMAN_ERRORS.hesitation) return false;
    const nearest = hazards.reduce((a, b) => (Math.hypot(pos.x - a.x, pos.z - a.z) <= Math.hypot(pos.x - b.x, pos.z - b.z) ? a : b));
    const d = Math.hypot(pos.x - nearest.x, pos.z - nearest.z);
    // Pile au centre (la colonne naît sous ses pieds) : une direction propre à ce bot.
    const base = d > 0.3 ? Math.atan2(pos.z - nearest.z, pos.x - nearest.x) : this.planSpot.angle;
    const step = nearest.radius + HAZARD_MARGIN + 1.5;
    let exit: Position | null = null;
    for (const degrees of [...FLEE_ANGLES, 150, -150, 180]) {
      const angle = base + (degrees * Math.PI) / 180;
      const point = { x: nearest.x + Math.cos(angle) * step, z: nearest.z + Math.sin(angle) * step };
      if (inside(point) || isInsideObstacle(point, PLAYER_RADIUS + 0.3) || !this.pathfinder.walkable(point)) continue;
      // Pas hors de la zone de jeu qui se resserre.
      const arena = this.plan?.arena;
      if (arena && Math.hypot(point.x - arena.x, point.z - arena.z) > arena.radius - ESCAPE_MARGIN) continue;
      exit = point;
      break;
    }
    if (!exit) return false;
    this.escaping = true;
    this.goTo(exit, 0.3);
    return true;
  }
  private escape(): boolean {
    this.escaping = false;
    const plan = this.plan;
    if (!plan) return false;
    const { x, z } = this.player.state;
    const avoid = plan.avoid;
    if (avoid) {
      const d = Math.hypot(x - avoid.x, z - avoid.z);
      if (d < avoid.radius + ESCAPE_MARGIN) {
        // Vers l'extérieur, dans l'axe qui l'éloigne du centre (vers le point à tenir s'il est pile au centre).
        const dx = d > 0.5 ? (x - avoid.x) / d : plan.goal.x - avoid.x;
        const dz = d > 0.5 ? (z - avoid.z) / d : plan.goal.z - avoid.z;
        const n = Math.hypot(dx, dz) || 1;
        const out = avoid.radius + ESCAPE_MARGIN * 2;
        const base = Math.atan2(dz / n, dx / n);
        // Tout droit vers l'extérieur si possible, sinon le point de sortie atteignable le plus proche de cet axe (un
        // décor ou le bord de la carte peuvent fermer la sortie directe).
        let exit = { x: avoid.x + (dx / n) * out, z: avoid.z + (dz / n) * out };
        for (const degrees of FLEE_ANGLES) {
          const angle = base + (degrees * Math.PI) / 180;
          const point = { x: avoid.x + Math.cos(angle) * out, z: avoid.z + Math.sin(angle) * out };
          const limit = ARENA_SIZE / 2 - 2;
          if (Math.abs(point.x) > limit || Math.abs(point.z) > limit || !this.pathfinder.reachable(point)) continue;
          exit = point;
          break;
        }
        this.escaping = true;
        this.goTo(exit, 1);
        return true;
      }
    }
    const arena = plan.arena;
    if (arena && Math.hypot(x - arena.x, z - arena.z) > arena.radius - ESCAPE_MARGIN) {
      this.escaping = true;
      this.goTo({ x: arena.x, z: arena.z }, Math.max(1, arena.radius * 0.5));
      return true;
    }
    return false;
  }

  // Destination ramenée dans le cercle de prise (plan.anchor) : on y combat et on y lance ses sorts ; un ramassage
  // (followPlan) ou une sortie de zone dangereuse passent par goTo, sans ce rappel.
  // Retourne faux si le rappel au cercle ne laisse aucun déplacement (déjà au bord) : le bot reste et agit d'ici.
  protected moveTo(destination: Position, stopDistance: number): boolean {
    const anchor = this.plan?.anchor;
    if (anchor && this.leashed) {
      const d = Math.hypot(destination.x - anchor.x, destination.z - anchor.z);
      if (d > anchor.radius) {
        destination = { x: anchor.x + ((destination.x - anchor.x) / d) * anchor.radius, z: anchor.z + ((destination.z - anchor.z) / d) * anchor.radius };
        stopDistance = Math.min(stopDistance, 1);
        if (this.distanceTo(destination) < ANCHOR_STUCK) return false;
      }
    }
    this.goTo(destination, stopDistance);
    return true;
  }

  private goTo(destination: Position, stopDistance: number) {
    const moved = !this.destination || distance(this.destination, destination) > 1.5;
    this.destination = { x: destination.x, z: destination.z };
    this.stopDistance = stopDistance;
    if (moved) this.repathTimer = 0;
  }

  protected stop() {
    this.destination = null;
    this.path = [];
    this.setInput(NO_INPUT);
  }

  // Flees and takes that heading at once, not at the end of the tick: what follows in the same decision (a teleport
  // the way the character moves) goes that way.
  protected fleeNow(threats: PlayerRuntime[]): boolean {
    if (!this.flee(threats)) return false;
    this.steer(0);
    return true;
  }

  private steer(dt: number) {
    if (!this.destination) return;
    const pos = this.player.state;
    if (distance(pos, this.destination) <= this.stopDistance) {
      this.stop();
      return;
    }

    this.repathTimer -= dt;
    // An ice wall raised or gone: another way. (Scattered into bats, a Blade goes over them.)
    const walls = this.player.has("batSwarm") ? NO_WALLS : this.combat.walls;
    if (walls !== this.pathWalls) {
      this.pathWalls = walls;
      // (Not all the bots in the same tick.)
      this.repathTimer = Math.min(this.repathTimer, Math.random() * 0.2);
    }
    // Sans chemin possible, on ne recherche pas à chaque tick (une recherche sans issue parcourt toute la grille) : on
    // avance tout droit et on réessaie au prochain recalcul.
    if (this.repathTimer <= 0 || (this.path.length === 0 && !this.pathMissing)) {
      const path = this.pathfinder.findPath(pos, this.destination, walls);
      this.path = path ?? [];
      this.pathMissing = !path;
      this.repathTimer = REPATH_INTERVAL;
    }
    // (Round the end of an ice wall, a waypoint is only reached once the way to the next one is clear.)
    while (
      this.path.length > 1 &&
      distance(pos, this.path[0]) < (this.pathfinder.pastWalls(pos, this.path[1], walls) ? WAYPOINT_REACHED : 0.15)
    )
      this.path.shift();

    const next = this.path[0] ?? this.destination;
    const dx = next.x - pos.x;
    const dz = next.z - pos.z;
    const length = Math.hypot(dx, dz);
    this.setInput(length > 1e-3 ? directionToInput({ x: dx / length, z: dz / length }) : NO_INPUT);
    this.detectStuck(dt);
  }

  // Un bot qui n'avance plus alors qu'il essaie de bouger recalcule son chemin.
  private detectStuck(dt: number) {
    const pos = { x: this.player.state.x, z: this.player.state.z };
    const moving = this.lastInput !== NO_INPUT;
    if (moving && !this.player.immobilized && this.lastPosition && distance(pos, this.lastPosition) < 0.01) {
      this.stuckTime += dt;
      if (this.stuckTime > STUCK_TIME) {
        this.repathTimer = 0;
        this.stuckTime = 0;
      }
    } else {
      this.stuckTime = 0;
    }
    this.lastPosition = pos;
  }

  private setInput(input: MoveInput) {
    if (input === this.lastInput) return;
    this.lastInput = input;
    this.combat.setInput(this.player.id, input);
  }
}
