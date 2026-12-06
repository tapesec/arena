import { CONTROL_RULES, MELEE_RANGE, NO_INPUT, directionToInput, distance, hasLineOfSight, type ControlRules, type Position } from "@arena/shared";
import type { CombatSystem } from "../CombatSystem";
import type { PlayerRuntime } from "../PlayerRuntime";
import { addEffect, removeEffect } from "../combat/effectStore";

// Le Kraken (boss neutre, décidé le 2026-12-06), piloté par le serveur.
//
// Menace (à la manière de WoW classique) : chaque point de dégâts qu'on lui inflige donne un point de menace ; un soin
// donné à quelqu'un qu'il a déjà en table en donne la moitié au soigneur. Il frappe celui qui a le plus de menace, mais
// ne change de cible que si un autre dépasse la cible actuelle de 10 % au contact, de 30 % à distance (sinon la cible
// sauterait à chaque coup). La Provocation du Gardien le force sur lui (et le place en tête de la table).
//
// Attaques : coup de tentacule au contact (attaque automatique), « Fracas des abysses » (zone autour de lui, annoncée
// par l'incantation) toutes les bossSlamInterval secondes quand un ennemi est assez près, salves de 3 bolts de poison
// sur sa cible toutes les bossBoltInterval secondes.
//
// Laisse : il ne s'éloigne pas de plus de bossLeash mètres de son point d'apparition. Si sa cible sort de ce cercle, il
// replonge (insensible à tout), retourne à son point, oublie sa table de menace et se régénère (bossRegen PV par
// seconde, aussi tant que personne ne l'occupe).

// Écart entre les bolts d'une salve (s), et nombre de bolts.
const BOLT_GAP = 0.6;
const BOLTS_PER_VOLLEY = 3;
// Changement de cible : part de menace à dépasser au contact et à distance.
const SWITCH_MELEE = 1.1;
const SWITCH_RANGED = 1.3;
// Part de menace donnée au soigneur pour un soin.
const HEAL_THREAT = 0.5;
// Distance (m) à son point d'apparition à partir de laquelle il est arrivé en replongeant.
const HOME_DISTANCE = 1;

export class BossBrain {
  readonly threat = new Map<string, number>();
  private evading = false;
  private slamTimer: number;
  private boltTimer: number;
  private boltsLeft = 0;
  private boltGap = 0;
  // Provocation déjà comptée (un même effet ne relève la menace qu'une fois).
  private tauntSeen: object | null = null;

  constructor(
    private readonly combat: CombatSystem,
    readonly runtime: PlayerRuntime,
    readonly home: Position,
    private readonly rules: ControlRules = CONTROL_RULES,
  ) {
    this.slamTimer = rules.bossSlamInterval;
    this.boltTimer = rules.bossBoltInterval / 2;
  }

  // Dégâts reçus : menace pour leur auteur (sauf pendant qu'il replonge).
  onDamaged(source: PlayerRuntime, amount: number) {
    if (this.evading || !this.runtime.alive || source === this.runtime || amount <= 0) return;
    this.threat.set(source.id, (this.threat.get(source.id) ?? 0) + amount);
  }

  // Soin donné à un joueur déjà dans sa table : la moitié en menace pour le soigneur.
  onHealed(source: PlayerRuntime, target: PlayerRuntime, amount: number) {
    if (this.evading || !this.runtime.alive || amount <= 0 || !this.threat.has(target.id)) return;
    this.threat.set(source.id, (this.threat.get(source.id) ?? 0) + amount * HEAL_THREAT);
  }

  update(dt: number) {
    const boss = this.runtime;
    if (!boss.alive) return;
    if (this.evading) return this.updateEvade(dt);

    this.forgetGone();
    const target = this.pickTarget();
    if (!target) {
      // Personne ne l'occupe : il rentre chez lui et récupère.
      boss.state.attacking = false;
      this.combat.setTarget(boss.id, null);
      this.regen(dt);
      this.walkTo(this.home, HOME_DISTANCE);
      return;
    }
    // Sa cible est sortie de son cercle (ou lui-même l'a quitté) : il replonge.
    if (distance(target.state, this.home) > this.rules.bossLeash || distance(boss.state, this.home) > this.rules.bossLeash + 1) {
      return this.startEvade();
    }
    this.combat.setTarget(boss.id, target.id);
    boss.state.attacking = true;

    // Incantation en cours (Fracas) : il ne bouge pas.
    if (boss.state.castAbility) {
      this.combat.setInput(boss.id, NO_INPUT);
      return;
    }
    this.slamTimer -= dt;
    this.boltTimer -= dt;
    if (this.slamTimer <= 0 && this.enemyWithin(this.rules.bossSlamRadius)) {
      this.slamTimer = this.rules.bossSlamInterval;
      this.combat.setInput(boss.id, NO_INPUT);
      this.combat.useAbility(boss.id, "krakenSlam");
      return;
    }
    if (this.boltsLeft === 0 && this.boltTimer <= 0) {
      this.boltsLeft = BOLTS_PER_VOLLEY;
      this.boltGap = 0;
      this.boltTimer = this.rules.bossBoltInterval;
    }
    if (this.boltsLeft > 0) {
      this.boltGap -= dt;
      if (this.boltGap <= 0) {
        this.boltGap = BOLT_GAP;
        this.boltsLeft--;
        if (hasLineOfSight(boss.state, target.state)) this.combat.useAbility(boss.id, "krakenBolt");
      }
    }
    // Au contact de sa cible, sans quitter son cercle.
    const reach = this.clampToLeash(target.state);
    if (distance(boss.state, target.state) > MELEE_RANGE * 0.8) this.walkTo(reach, 0.3);
    else {
      this.combat.setInput(boss.id, NO_INPUT);
      this.combat.faceTarget(boss.id);
    }
  }

  // --- Menace ---

  // Joueurs morts, partis ou bien au-delà de son cercle : retirés de la table.
  private forgetGone() {
    for (const id of this.threat.keys()) {
      const player = this.combat.players.get(id);
      if (!player?.alive || distance(player.state, this.home) > this.rules.bossLeash + 25) this.threat.delete(id);
    }
  }

  private pickTarget(): PlayerRuntime | null {
    const boss = this.runtime;
    // Provocation : sur le Gardien, qui passe en tête de la table.
    const taunt = boss.getEffect("taunted");
    const taunter = taunt ? this.combat.players.get(taunt.sourceId) : undefined;
    if (taunt && taunter?.alive) {
      if (this.tauntSeen !== taunt) {
        this.tauntSeen = taunt;
        const top = Math.max(0, ...this.threat.values());
        this.threat.set(taunter.id, top * SWITCH_MELEE + 1);
      }
      return taunter;
    }
    if (this.threat.size === 0) return null;
    const current = boss.targetId ? this.combat.players.get(boss.targetId) : undefined;
    const currentThreat = current?.alive ? (this.threat.get(current.id) ?? 0) : -1;
    let best: PlayerRuntime | null = current?.alive && currentThreat >= 0 ? current : null;
    let bestThreat = currentThreat;
    for (const [id, value] of this.threat) {
      if (id === current?.id) continue;
      const player = this.combat.players.get(id);
      if (!player?.alive) continue;
      // Pour prendre la cible, dépasser la cible actuelle de 10 % au contact, de 30 % à distance.
      const factor = !best ? 1 : distance(player.state, boss.state) <= MELEE_RANGE ? SWITCH_MELEE : SWITCH_RANGED;
      if (value > bestThreat * factor) {
        best = player;
        bestThreat = value;
      }
    }
    return best;
  }

  // --- Laisse ---

  private startEvade() {
    const boss = this.runtime;
    this.evading = true;
    this.threat.clear();
    this.boltsLeft = 0;
    boss.state.attacking = false;
    this.combat.setTarget(boss.id, null);
    // Incantation abandonnée, et plus rien ne porte jusqu'à son retour.
    boss.state.castAbility = "";
    addEffect(boss, "submerged", 600, boss.id);
  }

  private updateEvade(dt: number) {
    this.regen(dt);
    if (this.walkTo(this.home, HOME_DISTANCE)) return;
    this.evading = false;
    const submerged = this.runtime.getEffect("submerged");
    if (submerged) removeEffect(this.runtime, submerged);
    this.slamTimer = this.rules.bossSlamInterval;
    this.boltTimer = this.rules.bossBoltInterval / 2;
  }

  private regen(dt: number) {
    const state = this.runtime.state;
    state.hp = Math.min(state.maxHp, state.hp + this.rules.bossRegen * dt);
  }

  // Point le plus proche de « to » dans son cercle.
  private clampToLeash(to: Position): Position {
    const d = distance(to, this.home);
    const max = this.rules.bossLeash;
    if (d <= max) return to;
    return { x: this.home.x + ((to.x - this.home.x) / d) * max, z: this.home.z + ((to.z - this.home.z) / d) * max };
  }

  // Avance vers « to » (en ligne droite : il nage dans l'étang). Retourne vrai tant qu'il n'est pas arrivé.
  private walkTo(to: Position, stopDistance: number): boolean {
    const state = this.runtime.state;
    const dx = to.x - state.x;
    const dz = to.z - state.z;
    const length = Math.hypot(dx, dz);
    if (length <= stopDistance) {
      this.combat.setInput(this.runtime.id, NO_INPUT);
      return false;
    }
    this.combat.setInput(this.runtime.id, directionToInput({ x: dx / length, z: dz / length }));
    return true;
  }

  private enemyWithin(radius: number): boolean {
    for (const player of this.combat.players.values()) {
      if (player === this.runtime || !player.alive || player.state.team === this.runtime.state.team) continue;
      if (distance(player.state, this.runtime.state) <= radius) return true;
    }
    return false;
  }
}
