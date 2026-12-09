import { BOLT_GAP, BOLTS_PER_VOLLEY, BOSS_RANGE_DEFAULT, bossFacing, CONTROL_RULES, SHOT_GAP, SHOTS_PER_VOLLEY, MELEE_RANGE, NO_INPUT, distance, hasLineOfSight, type ControlRules, type Position, type SpoutEvent } from "@arena/shared";
import type { CombatSystem } from "../CombatSystem";
import type { PlayerRuntime } from "../PlayerRuntime";

// Le Kraken (boss neutre, décidé le 2026-12-06, revu le 2026-12-07), piloté par le serveur. Il ne bouge pas de son
// point d'apparition (dans l'étang) et ne vise et ne tire que dans le cercle de sa portée d'aggro (réglée sur la carte,
// MapControl.boss.range).
//
// Menace (à la manière de WoW classique) : chaque point de dégâts qu'on lui inflige donne un point de menace ; un soin
// donné à quelqu'un qu'il a déjà en table en donne la moitié au soigneur. Il vise celui qui a le plus de menace parmi
// ceux à portée (et en vue), mais ne change de cible que si un autre dépasse la cible actuelle de 10 % au contact, de
// 30 % à distance (sinon la cible sauterait à chaque coup). Sa cible sort de portée : il passe au suivant de la table.
// La Provocation du Gardien (à portée) le force sur lui et le place en tête de la table.
//
// Attaques : « Jet des abysses » (son attaque de base, revue le 2026-12-08 : trois projectiles de poison, un par
// tentacule levée, SHOT_GAP secondes d'écart, sur sa cible ; bossShotDamage pour la salve) toutes les bossShotInterval
// secondes, salves de BOLTS_PER_VOLLEY bolts de poison sur sa cible toutes les bossBoltInterval secondes, et toutes
// les bossSlamInterval secondes le « Fracas des abysses » (revu le 2026-12-07) : il se dresse (incantation), des ronds
// se forment au pied de chaque ennemi à moins de bossSlamReach mètres de lui (le corps à corps et ceux tout près ; revu le
// 2026-12-08, personne d'assez près : pas de Fracas, il réessaie toutes les SLAM_RETRY secondes) pendant bossSlamWarning
// secondes, puis une colonne d'eau jaillit à chacun de ces endroits : ceux qui y sont encore (rayon bossSlamRadius) sont blessés et
// projetés en l'air (étourdis bossSlamLift secondes). On l'évite en quittant les ronds.
//
// Personne de sa table à portée pendant RESET_DELAY secondes : il oublie sa table et se régénère (bossRegen PV par
// seconde) tant que personne ne l'occupe.

// Changement de cible : part de menace à dépasser au contact et à distance.
const SWITCH_MELEE = 1.1;
const SWITCH_RANGED = 1.3;
// Part de menace donnée au soigneur pour un soin.
const HEAL_THREAT = 0.5;
// Temps (s) sans personne à portée avant qu'il oublie sa table et se régénère.
const RESET_DELAY = 4;
// Fracas sans personne d'assez près : nouvel essai après ce délai (s).
const SLAM_RETRY = 1;
// Un joueur à plus de sa portée + FORGET_MARGIN m de sa place sort de sa table de menace.
const FORGET_MARGIN = 40;

export class BossBrain {
  readonly threat = new Map<string, number>();
  private readonly range: number;
  private slamTimer: number;
  private boltTimer: number;
  private shotTimer = 0;
  private boltsLeft = 0;
  private boltGap = 0;
  private shotsLeft = 0;
  private shotGap = 0;
  // Temps passé sans cible à portée.
  private idleTime = 0;
  // Dernière Provocation comptée (lanceur et temps restant) : une nouvelle, même rafraîchie, relève la menace.
  private tauntSeen: { sourceId: string; remaining: number } | null = null;
  // Colonnes d'eau en préavis : leurs points, et le temps avant qu'elles jaillissent.
  private spouts: { x: number; z: number }[] = [];
  private spoutTimer = 0;
  // Colonnes annoncées, pas encore jaillies (les bots les évitent).
  get hazards(): { x: number; z: number; radius: number }[] {
    // Mort pendant un préavis : plus de colonnes.
    if (!this.runtime.alive) return [];
    return this.spouts.map((spot) => ({ ...spot, radius: this.rules.bossSlamRadius }));
  }

  // Annonce des colonnes aux joueurs (ArenaRoom : message « krakenSpout »).
  onSpout: ((event: SpoutEvent) => void) | null = null;

  constructor(
    private readonly combat: CombatSystem,
    readonly runtime: PlayerRuntime,
    // Point d'apparition et portée d'aggro (m ; BOSS_RANGE_DEFAULT si la carte n'en donne pas).
    readonly home: Position & { range?: number; ry?: number },
    private readonly rules: ControlRules = CONTROL_RULES,
  ) {
    this.range = home.range ?? BOSS_RANGE_DEFAULT;
    this.slamTimer = rules.bossSlamInterval;
    this.boltTimer = rules.bossBoltInterval / 2;
  }

  // Dégâts reçus : menace pour leur auteur.
  onDamaged(source: PlayerRuntime, amount: number) {
    if (!this.runtime.alive || source === this.runtime || amount <= 0) return;
    this.threat.set(source.id, (this.threat.get(source.id) ?? 0) + amount);
  }

  // Soin donné à un joueur déjà dans sa table : la moitié en menace pour le soigneur.
  onHealed(source: PlayerRuntime, target: PlayerRuntime, amount: number) {
    if (!this.runtime.alive || amount <= 0 || !this.threat.has(target.id)) return;
    this.threat.set(source.id, (this.threat.get(source.id) ?? 0) + amount * HEAL_THREAT);
  }

  update(dt: number) {
    const boss = this.runtime;
    if (!boss.alive) return;
    // Il ne bouge pas (ni de lui-même, ni poussé) et n'a pas d'attaque de mêlée.
    this.combat.setInput(boss.id, NO_INPUT);
    boss.state.x = this.home.x;
    boss.state.z = this.home.z;
    boss.state.attacking = false;

    this.updateSpouts(dt);
    this.forgetGone();
    const target = this.pickTarget();
    if (!target) {
      this.combat.setTarget(boss.id, null);
      // Sans cible : il revient à son orientation de la carte.
      boss.state.facing = bossFacing(this.home);
      this.boltsLeft = 0;
      this.shotsLeft = 0;
      this.idleTime += dt;
      if (this.idleTime >= RESET_DELAY) {
        this.threat.clear();
        this.regen(dt);
      }
      return;
    }
    this.idleTime = 0;
    this.combat.setTarget(boss.id, target.id);
    this.combat.faceTarget(boss.id);

    // Incantation en cours (Fracas) : rien d'autre.
    if (boss.state.castAbility) return;
    this.slamTimer -= dt;
    this.boltTimer -= dt;
    this.shotTimer -= dt;
    // Une salve du Jet des abysses part en entier (environ 0,3 s : 3 tics à 20 Hz) avant le Fracas ou les bolts.
    if (this.slamTimer <= 0 && this.spouts.length === 0 && this.shotsLeft === 0) {
      if (this.startSpouts()) {
        this.slamTimer = this.rules.bossSlamInterval;
        return;
      }
      this.slamTimer = SLAM_RETRY;
    }
    if (this.boltsLeft === 0 && this.boltTimer <= 0 && this.shotsLeft === 0) {
      this.boltsLeft = BOLTS_PER_VOLLEY;
      this.boltGap = 0;
      this.boltTimer = this.rules.bossBoltInterval;
    }
    if (this.boltsLeft > 0) {
      this.boltGap -= dt;
      if (this.boltGap <= 0) {
        this.boltGap = BOLT_GAP;
        this.boltsLeft--;
        this.combat.useAbility(boss.id, "krakenBolt");
      }
      return;
    }
    if (this.shotsLeft === 0 && this.shotTimer <= 0) {
      this.shotTimer = this.rules.bossShotInterval;
      this.shotsLeft = SHOTS_PER_VOLLEY;
      this.shotGap = 0;
    }
    if (this.shotsLeft > 0) {
      this.shotGap -= dt;
      if (this.shotGap <= 0) {
        this.shotGap = SHOT_GAP;
        this.shotsLeft--;
        this.combat.useAbility(boss.id, "krakenShot");
      }
    }
  }

  // --- Fracas des abysses : colonnes d'eau ---

  // Une colonne sous chaque ennemi assez proche ; false (rien de lancé) s'il n'y en a aucun.
  private startSpouts(): boolean {
    const victims = [...this.combat.players.values()].filter(
      (p) =>
        p !== this.runtime &&
        p.alive &&
        p.state.team !== this.runtime.state.team &&
        distance(p.state, this.runtime.state) <= this.rules.bossSlamReach &&
        this.reachable(p),
    );
    if (!victims.length) return false;
    this.spouts = victims.map((p) => ({ x: p.state.x, z: p.state.z }));
    this.spoutTimer = this.rules.bossSlamWarning;
    // Il se dresse pendant le préavis (l'incantation ne fait rien d'autre : voir krakenSlam).
    this.combat.useAbility(this.runtime.id, "krakenSlam");
    this.onSpout?.({ phase: "warn", spots: this.spouts, seconds: this.spoutTimer });
    return true;
  }

  private updateSpouts(dt: number) {
    if (!this.spouts.length) return;
    this.spoutTimer -= dt;
    if (this.spoutTimer > 0) return;
    const spots = this.spouts;
    this.spouts = [];
    const hit = new Set<string>();
    for (const player of this.combat.players.values()) {
      if (player === this.runtime || !player.alive || player.state.team === this.runtime.state.team) continue;
      // Une seule colonne compte par joueur, même s'il est dans plusieurs.
      if (!spots.some((spot) => distance(spot, player.state) <= this.rules.bossSlamRadius)) continue;
      // Seuls ceux vraiment projetés (pas morts, ni en roulade, ni insensibles à l'étourdissement) s'envolent chez les joueurs.
      if (this.combat.spoutHit(this.runtime, player, this.rules.bossSlamDamage, "krakenSlam", this.rules.bossSlamLift)) hit.add(player.id);
    }
    this.onSpout?.({ phase: "erupt", spots, hit: [...hit] });
  }

  // --- Menace ---

  // Joueurs morts, partis ou bien au-delà de sa portée : retirés de la table.
  private forgetGone() {
    for (const id of this.threat.keys()) {
      const player = this.combat.players.get(id);
      if (!player?.alive || distance(player.state, this.home) > this.range + FORGET_MARGIN) this.threat.delete(id);
    }
  }

  // À portée de ses tirs : assez près et en vue.
  private reachable(player: PlayerRuntime): boolean {
    return distance(player.state, this.runtime.state) <= this.range && hasLineOfSight(this.runtime.state, player.state);
  }

  private pickTarget(): PlayerRuntime | null {
    const boss = this.runtime;
    // Provocation (d'un Gardien à portée) : sur lui, qui passe en tête de la table (une fois par Provocation, rafraîchie
    // comprise).
    const taunt = boss.getEffect("taunted");
    const taunter = taunt ? this.combat.players.get(taunt.sourceId) : undefined;
    if (!taunt) this.tauntSeen = null;
    if (taunt && taunter?.alive && this.reachable(taunter)) {
      const seen = this.tauntSeen;
      if (!seen || seen.sourceId !== taunt.sourceId || taunt.remaining > seen.remaining + 1e-6) {
        const top = Math.max(0, ...this.threat.values());
        this.threat.set(taunter.id, top * SWITCH_MELEE + 1);
      }
      this.tauntSeen = { sourceId: taunt.sourceId, remaining: taunt.remaining };
      return taunter;
    }
    // Candidats : ceux de sa table à portée.
    const candidates = [...this.threat.keys()]
      .map((id) => this.combat.players.get(id))
      .filter((p): p is PlayerRuntime => !!p?.alive && this.reachable(p));
    if (candidates.length === 0) return null;
    const current = candidates.find((p) => p.id === boss.targetId);
    // Pas de cible actuelle à portée : celui qui a le plus de menace.
    if (!current) return candidates.reduce((a, b) => ((this.threat.get(b.id) ?? 0) > (this.threat.get(a.id) ?? 0) ? b : a));
    // Pour lui prendre la cible, dépasser sa menace de 10 % au contact, de 30 % à distance.
    const currentThreat = this.threat.get(current.id) ?? 0;
    let best = current;
    let bestThreat = currentThreat;
    for (const player of candidates) {
      if (player === current) continue;
      const value = this.threat.get(player.id) ?? 0;
      const factor = distance(player.state, boss.state) <= MELEE_RANGE ? SWITCH_MELEE : SWITCH_RANGED;
      if (value > currentThreat * factor && value > bestThreat) {
        best = player;
        bestThreat = value;
      }
    }
    return best;
  }

  private regen(dt: number) {
    const state = this.runtime.state;
    state.hp = Math.min(state.maxHp, state.hp + this.rules.bossRegen * dt);
  }

}
