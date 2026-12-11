import {
  ARMOR_BREAK_BONUS,
  CHARGE_MAX_DURATION,
  CHARGE_SPEED_MULTIPLIER,
  CRIT_CHANCE,
  CRIT_MULTIPLIER,
  DOT_INTERVAL,
  EVASION_CHANCE,
  GANGRENE_HEAL_FACTOR,
  GUARD_BLOCK_CHANCE,
  GUARD_RANGE,
  HOT_INTERVAL,
  IMMUNITY_DURATION,
  INTERCEPT_RANGE,
  MOVE_SPEED,
  ROLL_COOLDOWN,
  ROLL_DISTANCE,
  ROLL_DURATION,
  ROLL_ID,
  forwardOf,
  moveDirection,
  RAMPART_RADIUS,
  NO_INPUT,
  SHIELD_BLOCK_CHANCE,
  SONG_RANGE,
  SONG_SPEED_CALM,
  TAUNT_DAMAGE_FACTOR,
  TAUNT_HALT_DURATION,
  TECHNIQUE_GCD,
  COMBO_WINDOW,
  barAbilities,
  chainStep,
  distance,
  facingTowards,
  getAbility,
  hasLineOfSight,
  isFacing,
  movesBody,
  isInMeleeRange,
  isMagic,
  isOffensive,
  stepMovement,
  simulateMovement,
  lockReleased,
  type AbilityDef,
  type AbilityEffect,
  type AbilityUsedEvent,
  type CombatEvent,
  type CooldownEvent,
  type CrowdControl,
  type EffectKind,
  type GameErrorCode,
  type GameErrorMessage,
  type InterruptEvent,
  type InterruptReason,
  type KillEvent,
  lastStandBonus,
  type MoveInput,
  type Position,
  BOSS_TEAM,
  CONTROL_RULES,
} from "@arena/shared";
import { initVitals, type ActiveEffect, type PlayerRuntime } from "./PlayerRuntime";
import { addEffect, removeEffect } from "./combat/effectStore";
import { affectedBy, areEnemies, areaCenter, pickTarget, shieldError, spawnShielded, validateTarget } from "./combat/targeting";
import { comboError, costOf, dexterityFactor, isSong, powerFactor, splitHealShares, stopsSong, updateRegen, withFalloff } from "./combat/rules";

// Ce dont le système de combat a besoin pour communiquer avec les clients.
export interface CombatOutput {
  // involved : joueurs concernés, pour ne prévenir que ceux qui peuvent voir l'événement.
  broadcast(type: string, message: unknown, involved: string[]): void;
  sendTo(playerId: string, type: string, message: unknown): void;
  // À tous les joueurs, sans tenir compte de ce qu'ils voient (annonce des éliminations).
  announce?(type: string, message: unknown): void;
}

// Immunité associée à chaque type de contrôle.
const IMMUNITY_EFFECTS: Record<CrowdControl, EffectKind> = { mez: "immuneMez", stun: "immuneStun", root: "immuneRoot" };

// Effets posés par un joueur sur d'autres, qui disparaissent à sa mort ou à son départ.
const LINKED_EFFECTS: EffectKind[] = ["buffHp", "buffStrength", "buffDexterity", "guarded", "intercept", "taunted"];

// Distance à laquelle la Charge s'arrête devant sa cible (bien à portée de mêlée).
const CHARGE_STOP_DISTANCE = 1.5;

// Contrôles que le Cri de ralliement retire quand ils viennent d'un sort.
const MAGIC_CONTROLS: EffectKind[] = ["mez", "stun", "root", "snare", "oblivion"];

// Effets de mobilité dont la Ballade rythmée protège (et qu'elle retire).
const MOBILITY_EFFECTS: EffectKind[] = ["root", "snare"];

// Identifiant des dégâts du resserrement (hors de la zone de jeu) dans les événements de combat et les éliminations.
export const ZONE_DAMAGE_ID = "zone";

// Toutes les règles de combat. La salle Colyseus ne fait que lui transmettre les commandes.
// Comment une attaque de mêlée a été évitée (null : elle porte).
type Avoidance = "evaded" | "absorbed" | "blocked" | "immune" | null;

export class CombatSystem {
  readonly players = new Map<string, PlayerRuntime>();
  // Positions des joueurs au début du tic en cours.
  private tickStart = new Map<string, Position>();
  // Limite de déplacement optionnelle (zone de départ pendant la préparation).
  confine: ((player: PlayerRuntime, pos: Position) => Position) | null = null;
  // Boss neutre (voir bots/BossBrain.ts) : dégâts infligés et soins donnés, pour sa table de menace.
  onDamage: ((source: PlayerRuntime, target: PlayerRuntime, amount: number) => void) | null = null;
  onHeal: ((source: PlayerRuntime, target: PlayerRuntime, amount: number) => void) | null = null;
  // Temps écoulé depuis le début de la partie, en secondes.
  private time = 0;

  get now(): number {
    return this.time;
  }

  // Dernière élimination et son instant (le récap de fin dit si c'est elle qui a terminé la partie).
  lastKill: { event: KillEvent; time: number } | null = null;

  constructor(
    private out: CombatOutput,
    private random: () => number = Math.random,
  ) {}

  add(player: PlayerRuntime) {
    this.players.set(player.id, player);
  }

  remove(id: string) {
    const player = this.players.get(id);
    if (!player) return;
    this.removeLinkedEffects(player);
    this.players.delete(id);
  }

  // --- Commandes des joueurs ---

  // seq : numéro de la commande envoyée par le client (prédiction de son déplacement) ; absent pour les bots.
  setInput(id: string, input: MoveInput, seq?: number) {
    const player = this.players.get(id);
    if (!player) return;
    player.input = input;
    // Se déplacer lâche le suivi dès la commande reçue, pas au tic suivant : un appui bref, lâché avant ce tic, serait
    // perdu, et le suivi ramènerait le personnage vers sa cible alors qu'il s'en est écarté à l'écran.
    if (player.state.lock && lockReleased(input, true, [])) player.state.lock = "";
    if (seq !== undefined) {
      player.state.inputSeq = seq;
      player.state.inputTime = 0;
    }
  }

  setTarget(id: string, targetId: string | null) {
    const player = this.players.get(id);
    if (!player) return;
    const next = targetId && targetId !== id && this.players.has(targetId) ? targetId : null;
    // Changer de cible lâche le suivi (voir stickToEnemy).
    if (next !== player.targetId) player.state.lock = "";
    player.targetId = next;
  }

  // Suivi automatique de la cible (stick, décidé le 2026-12-05, à la place de la touche C et du bouton « suivre ») :
  // activer l'attaque ou lancer une technique de mêlée contre un ennemi fait courir vers lui et le garder à portée,
  // en lui faisant face. Il s'arrête quand on avance, recule ou pivote, quand on change de cible, quand on meurt, quand
  // on est contrôlé, quand la cible disparaît (voir updateLock) ou quand on lance un sort à incantation. Il ne reprend
  // pas tout seul : il faut relancer une technique de mêlée ou réactiver l'attaque. Rooté, on suit quand même : le
  // personnage fait face à la cible et avance dès que le root le permet. Pas pour les bots : ils se placent eux-mêmes
  // (voir BotBrain), et le suivi les tirerait vers leur cible chaque fois qu'ils s'arrêtent.
  // Pas pendant une incantation (le suivi la couperait), ni vers un ennemi dans sa zone de départ protégée (aucun coup
  // n'y porte, voir spawnShielded).
  private stickToEnemy(player: PlayerRuntime) {
    if (player.state.isBot || player.state.castAbility) return;
    const target = player.targetId ? this.players.get(player.targetId) : undefined;
    if (!target?.alive || !this.areEnemies(player, target) || player.incapacitated || spawnShielded(player, target)) return;
    player.state.lock = "stick";
  }

  toggleAttack(id: string) {
    const player = this.players.get(id);
    if (!player?.alive) return;
    // Attaque déjà active mais suivi lâché (le joueur s'est déplacé) : la réactiver reprend le suivi, au lieu de la
    // couper (décidé le 2026-12-11). Un second appui la coupe.
    if (player.state.attacking && !player.state.lock) {
      this.stickToEnemy(player);
      if (player.state.lock) {
        if (player.targetId) this.turnTowardsEnemy(player, player.targetId);
        return;
      }
    }
    player.state.attacking = !player.state.attacking;
    if (player.state.attacking) {
      this.noteAction(player);
      if (player.targetId) this.turnTowardsEnemy(player, player.targetId);
      this.stickToEnemy(player);
    }
    // Couper l'attaque annule la technique en attente et l'enchaînement d'un combo, et arrête le suivi.
    if (!player.state.attacking) {
      player.state.lock = "";
      player.state.queuedAbility = "";
      this.clearCombo(player);
    }
  }

  // Se tourner tout seul vers l'ennemi visé (décidé le 2026-11-19, pour les débutants) : en lançant une compétence
  // contre lui ou en activant l'attaque, le personnage qui ne lui fait pas face pivote une fois vers lui, comme un /face
  // automatique. Pas de verrou : il peut se détourner ensuite. Pas sous mez ni stun (rooté, il peut pivoter).
  private turnTowardsEnemy(player: PlayerRuntime, targetId: string) {
    const target = this.players.get(targetId);
    if (!target?.alive || !this.areEnemies(player, target) || player.incapacitated) return;
    if (isFacing(player.state, target.state)) return;
    player.state.facing = facingTowards(player.state, target.state);
    // Clic droit tenu : la commande impose l'orientation de la souris à chaque tic ; elle suit la rotation jusqu'à la
    // prochaine commande (le client tourne aussi sa caméra vers la cible avant d'envoyer la compétence).
    if (player.input.steer) player.input = { ...player.input, yaw: player.state.facing };
  }

  // Tourne le personnage vers sa cible sans le déplacer (équivalent du /face de DAoC).
  faceTarget(id: string) {
    const player = this.players.get(id);
    const target = player?.targetId ? this.players.get(player.targetId) : undefined;
    if (player?.alive && !player.incapacitated && target) {
      player.state.facing = facingTowards(player.state, target.state);
    }
  }

  // Vrai si la compétence peut être utilisée maintenant sur la cible actuelle (utilisé par les bots).
  // ignoreMovement : vérifier comme si le lanceur était immobile (il s'arrêtera juste avant d'incanter).
  canUse(casterId: string, abilityId: string, ignoreMovement = false): boolean {
    const caster = this.players.get(casterId);
    const ability = getAbility(abilityId);
    if (!caster?.alive || !ability || !caster.classDef.abilities.includes(abilityId)) return false;
    // Ce que l'appui lancerait vraiment (étape suivante d'un enchaînement, voir chainedAbility).
    const used = this.chainedAbility(caster, ability);
    if (used.melee && this.time < caster.techniqueReadyAt) return false;
    if (this.checkCanUse(caster, used, ignoreMovement)) return false;
    const targetId = pickTarget(this.players, caster, used);
    return !!targetId && !validateTarget(this.players, caster, used, targetId) && !comboError(used, caster.state.comboAbility, caster.state.comboTarget, targetId);
  }

  useAbility(casterId: string, abilityId: string) {
    const caster = this.players.get(casterId);
    const pressed = getAbility(abilityId);
    if (!caster?.alive || !pressed || !caster.classDef.abilities.includes(abilityId)) return;
    const ability = this.chainedAbility(caster, pressed);

    // Suivre sa cible (voir stickToEnemy), c'est bouger : pas d'incantation tant que le suivi fait avancer. Mais lancer
    // un sort à incantation lâche le suivi (décidé le 2026-11-21) : si seul le suivi le faisait bouger, ce mouvement ne
    // bloque pas le sort ; le suivi n'est lâché qu'au démarrage réel de l'incantation (un sort refusé, hors de portée
    // par exemple, le laisse en place).
    const onlyStickMoves = caster.state.lock === "stick" && !movesBody(caster.input);
    const error = this.checkCanUse(caster, ability, onlyStickMoves);
    if (error) return this.sendError(caster, error);

    const targetId = pickTarget(this.players, caster, ability);
    if (!targetId) return this.sendError(caster, "noTarget");
    if (ability.target === "enemy") this.turnTowardsEnemy(caster, targetId);

    // Technique de mêlée : elle part aussitôt (voir fireQueuedTechnique) ; sinon elle attend le contact (le suivi
    // automatique y mène) ou la fin de la recharge commune. Ses conditions (position, endurance) sont vérifiées au
    // moment où elle part. L'attaque automatique s'active avec elle.
    if (ability.melee) {
      const target = this.players.get(targetId);
      if (!target?.alive) return this.sendError(caster, "targetDead");
      if (!this.areEnemies(caster, target)) return this.sendError(caster, "notHostile");
      const combo = comboError(ability, caster.state.comboAbility, caster.state.comboTarget, targetId);
      if (combo) return this.sendError(caster, combo, ability.after);
      this.noteAction(caster);
      // La case appuyée est gardée : l'étape de l'enchaînement est choisie au moment où la technique part (si le
      // combo expire entre-temps, c'est la première technique qui part).
      caster.state.queuedAbility = pressed.id;
      caster.queuedTargetId = targetId;
      caster.state.attacking = true;
      this.stickToEnemy(caster);
      this.fireQueuedTechnique(caster);
      this.updateAutoAttack(caster, 0);
      return;
    }

    const targetError = validateTarget(this.players, caster, ability, targetId);
    if (targetError) return this.sendError(caster, targetError);
    // Ballade rythmée : agir (autre chose que se déplacer) la fait perdre ; couper son chant ne compte pas.
    // Chant de vitesse : lancer ou couper un chant ne compte pas comme une action.
    if (!stopsSong(caster, ability)) this.endBallad(caster);
    if (!isSong(ability)) caster.lastEngagedAt = this.time;

    if (ability.castTime === 0) {
      this.resolveAbility(caster, ability, targetId);
      return;
    }
    // L'incantation lâche le suivi : sinon, la cible qui s'éloigne ferait avancer le lanceur et l'interromprait.
    if (caster.state.lock === "stick") caster.state.lock = "";
    // Concentration protège la prochaine incantation, puis disparaît.
    const concentration = caster.getEffect("concentration");
    // Les incantations du Kraken (Fracas des abysses) ne s'interrompent pas : sinon, frappé sans cesse, il ne le lancerait jamais.
    caster.castProtected = !!concentration || caster.state.team === BOSS_TEAM;
    if (concentration) removeEffect(caster, concentration);

    caster.state.castAbility = ability.id;
    caster.state.castElapsed = 0;
    // Buff dextérité : incantation plus rapide.
    caster.state.castDuration = ability.castTime * dexterityFactor(caster);
    caster.castTargetId = targetId;
  }

  // --- Simulation ---

  tick(dt: number) {
    this.time += dt;
    const alive = [...this.players.values()].filter((p) => p.alive);
    for (const p of alive) this.updateEffectTimers(p, dt);
    for (const p of alive) this.updateDerivedEffects(p);
    // Le suivi vise la cible là où elle était au début du tic, quel que soit l'ordre des déplacements : le client
    // prédit son propre déplacement de la même façon.
    this.tickStart = new Map(alive.map((p) => [p.id, { x: p.state.x, z: p.state.z }]));
    for (const p of alive) {
      this.updateMovement(p, dt);
      updateRegen(p, dt);
    }
    // Les actions sont résolues après tous les déplacements, sur des positions à jour.
    for (const p of alive) {
      if (!p.alive) continue;
      this.updateCast(p, dt);
      this.updateAutoAttack(p, dt);
    }
  }

  // Déplacements seuls, le temps du combat arrêté (effets, recharges, incantations et coups figés) : le tutoriel
  // pendant ses explications, où le joueur peut bouger sans que rien d'autre ne change.
  tickMovement(dt: number) {
    const alive = [...this.players.values()].filter((p) => p.alive);
    this.tickStart = new Map(alive.map((p) => [p.id, { x: p.state.x, z: p.state.z }]));
    for (const p of alive) this.updateMovement(p, dt);
  }

  private updateMovement(player: PlayerRuntime, dt: number) {
    const state = player.state;
    player.stickMoving = false;
    // Temps passé sous la dernière commande reçue : le client en déduit ce qu'il lui reste à rejouer (prédiction).
    // Pas pour les bots, qui n'envoient pas de commandes numérotées (inutile de synchroniser ce champ à chaque tic).
    if (state.inputSeq > 0) state.inputTime += dt;
    if (player.roll) return this.updateRoll(player, dt);
    if (player.charge) return this.updateCharge(player, dt);
    this.updateLock(player);
    if (player.incapacitated) return;

    // Même calcul que la prédiction du client (voir simulateMovement). Pivoter n'interrompt pas l'incantation.
    const target = state.lock && player.targetId ? this.players.get(player.targetId) : undefined;
    const confine = this.confine;
    const next = simulateMovement(state, player.input, dt, {
      effects: player.effects,
      lock: state.lock,
      target: target ? (this.tickStart.get(target.id) ?? target.state) : null,
      confine: confine ? (pos) => confine(player, pos) : null,
    });
    state.facing = next.facing;
    player.stickMoving = next.stickMoving;
    if (next.x === state.x && next.z === state.z) return;

    state.x = next.x;
    state.z = next.z;
    // Comme dans DAoC, bouger interrompt l'incantation.
    if (state.castAbility) this.interrupt(player, "move");
  }

  // Lâche le suivi quand il n'a plus lieu d'être.
  private updateLock(player: PlayerRuntime) {
    const state = player.state;
    if (!state.lock) return;
    const target = player.targetId ? this.players.get(player.targetId) : undefined;
    if (lockReleased(player.input, !!target?.alive, player.effects)) state.lock = "";
  }

  private updateCast(caster: PlayerRuntime, dt: number) {
    const state = caster.state;
    if (!state.castAbility) return;
    state.castElapsed = Math.min(state.castDuration, state.castElapsed + dt);
    if (state.castElapsed < state.castDuration) return;

    const ability = getAbility(state.castAbility)!;
    const targetId = caster.castTargetId!;
    this.endCast(caster);
    // La fin d'une incantation est une action, même si le sort ne part pas (Chant de vitesse).
    caster.lastEngagedAt = this.time;

    // Les conditions sont revérifiées à la fin : la cible a pu s'éloigner ou se cacher.
    const error =
      state[ability.resource] < costOf(caster, ability) ? (ability.resource === "mana" ? "noMana" : "noEndurance") : validateTarget(this.players, caster, ability, targetId);
    if (error) return this.sendError(caster, error);
    // Un sort commencé avant la Ballade rythmée la fait perdre en partant.
    this.noteAction(caster);
    this.resolveAbility(caster, ability, targetId);
  }

  private updateAutoAttack(attacker: PlayerRuntime, dt: number) {
    // Le délai entre deux coups s'écoule même hors portée : le premier coup part dès le contact.
    attacker.swingTimer = Math.max(0, attacker.swingTimer - dt);
    if (attacker.state.comboAbility && this.time > attacker.comboExpiresAt) this.clearCombo(attacker);
    if (!attacker.state.attacking || attacker.incapacitated || attacker.roll) return;

    const target = attacker.targetId ? this.players.get(attacker.targetId) : undefined;
    if (!target?.alive || !this.areEnemies(attacker, target)) {
      attacker.state.attacking = false;
      return;
    }
    this.fireQueuedTechnique(attacker);
    // La technique a pu achever la cible.
    if (!target.alive || attacker.swingTimer > 0) return;
    if (!isInMeleeRange(attacker.state, target.state) || !hasLineOfSight(attacker.state, target.state)) return;
    if (!isFacing(attacker.state, target.state)) return;
    // Zone de départ protégée : le coup ne partirait pas ; le joueur est prévenu une fois par coup.
    if (spawnShielded(attacker, target)) {
      attacker.swingTimer = attacker.classDef.autoAttack.interval;
      this.sendError(attacker, shieldError(attacker, target));
      return;
    }

    // Buff dextérité : coups d'arme plus rapprochés.
    const interval = attacker.classDef.autoAttack.interval * dexterityFactor(attacker);
    attacker.swingTimer = interval;
    this.noteAction(attacker);
    this.dealDamage(attacker, target, attacker.classDef.autoAttack.damage, "auto", { melee: true });
  }

  // Chaînes sur un bouton : la case d'une technique lance l'étape suivante de son enchaînement quand la précédente
  // vient de porter sur la cible actuelle (voir chainStep), sinon la technique elle-même.
  private chainedAbility(caster: PlayerRuntime, pressed: AbilityDef): AbilityDef {
    const combo = caster.state.comboTarget === caster.targetId && this.time <= caster.comboExpiresAt ? caster.state.comboAbility : "";
    return getAbility(chainStep(caster.classDef.abilities, pressed.id, combo)) ?? pressed;
  }

  // Technique en attente : elle part dès que la recharge commune est finie et que la cible est à portée, en vue et
  // en face (le suivi automatique y conduit), en plus des coups d'arme. Si ses conditions ne sont pas remplies à ce
  // moment-là (position, endurance, combo), elle est abandonnée et le joueur prévenu.
  private fireQueuedTechnique(caster: PlayerRuntime) {
    const pressed = caster.state.queuedAbility ? getAbility(caster.state.queuedAbility) : undefined;
    if (!pressed) return;
    const target = caster.targetId ? this.players.get(caster.targetId) : undefined;
    // Changer de cible abandonne la technique : elle visait la cible de l'appui.
    if (!target?.alive || !this.areEnemies(caster, target) || caster.targetId !== caster.queuedTargetId) {
      caster.state.queuedAbility = "";
      return;
    }
    if (this.time < caster.techniqueReadyAt || caster.incapacitated || caster.roll || caster.charge) return;
    if (!isInMeleeRange(caster.state, target.state) || !hasLineOfSight(caster.state, target.state) || !isFacing(caster.state, target.state)) return;
    caster.state.queuedAbility = "";
    const queued = this.chainedAbility(caster, pressed);
    // Zone de départ protégée : aucun coup n'y porte.
    if (spawnShielded(caster, target)) return this.sendError(caster, shieldError(caster, target));
    const error =
      this.checkCanUse(caster, queued, true) ??
      validateTarget(this.players, caster, queued, target.id) ??
      comboError(queued, caster.state.comboAbility, caster.state.comboTarget, target.id);
    if (error) return this.sendError(caster, error, error === "combo" ? queued.after : undefined);
    this.noteAction(caster);
    this.clearCombo(caster);
    caster.techniqueReadyAt = this.time + TECHNIQUE_GCD;
    this.sendTechniqueCooldown(caster);
    if (this.resolveAbility(caster, queued, target.id)) {
      caster.state.comboAbility = queued.id;
      caster.state.comboTarget = target.id;
      caster.comboExpiresAt = this.time + COMBO_WINDOW;
    }
  }

  // Recharge commune des techniques, affichée sur leurs cases (sans toucher aux recharges propres, plus longues).
  private sendTechniqueCooldown(player: PlayerRuntime) {
    for (const id of barAbilities(player.classDef)) {
      if (!getAbility(id)?.melee || (player.cooldowns.get(id) ?? 0) > this.time + TECHNIQUE_GCD) continue;
      const event: CooldownEvent = { abilityId: id, duration: TECHNIQUE_GCD };
      this.out.sendTo(player.id, "cooldown", event);
    }
  }

  // --- Compétences ---

  private checkCanUse(caster: PlayerRuntime, ability: AbilityDef, ignoreMovement = false): GameErrorCode | null {
    if (caster.incapacitated) return "incapacitated";
    if (caster.charge) return "charging";
    if (caster.roll) return "rolling";
    if (ability.effects.some((e) => e.type === "charge") && caster.has("root")) return "rooted";
    if (caster.state.castAbility) return "alreadyCasting";
    if (caster.has("silenced") && isMagic(ability)) return "silenced";
    if (!caster.isReady(ability.id, this.time)) return "cooldown";
    if (caster.state[ability.resource] < costOf(caster, ability)) {
      return ability.resource === "mana" ? "noMana" : "noEndurance";
    }
    if (ability.castTime > 0 && caster.isMoving && !ignoreMovement) return "castWhileMoving";
    return null;
  }

  // Agir (attaquer, lancer une compétence ; pas se déplacer) : la Ballade rythmée se perd, et le Chant de vitesse
  // attend SONG_SPEED_CALM secondes de calme.
  private noteAction(player: PlayerRuntime) {
    this.endBallad(player);
    player.lastEngagedAt = this.time;
  }

  // Ballade rythmée : elle se perd dès qu'on agit (attaquer, lancer une compétence) ; se déplacer ne compte pas.
  private endBallad(player: PlayerRuntime) {
    const ballad = player.getEffect("ballad");
    if (ballad) removeEffect(player, ballad);
  }

  private clearCombo(player: PlayerRuntime) {
    player.state.comboAbility = "";
    player.state.comboTarget = "";
  }

  // Retourne vrai si une attaque de mêlée a porté sur sa cible (ni évitée ni interceptée) : elle ouvre un combo.
  private resolveAbility(caster: PlayerRuntime, ability: AbilityDef, targetId: string): boolean {
    caster.state[ability.resource] -= costOf(caster, ability);
    if (ability.cooldown > 0) {
      this.startCooldown(caster, ability.id, ability.cooldown);
    }
    // Oubli : le premier sort fini pendant l'effet n'a aucun effet (mana dépensé, recharge lancée) et le consomme.
    // Couper son chant n'est pas un sort lancé.
    const oblivion = isMagic(ability) && !stopsSong(caster, ability) ? caster.getEffect("oblivion") : undefined;
    if (oblivion) {
      removeEffect(caster, oblivion);
      return false;
    }
    const used: AbilityUsedEvent = { casterId: caster.id, abilityId: ability.id, targetId };
    this.out.broadcast("ability", used, [caster.id, targetId]);

    const center = areaCenter(this.players, caster, ability, targetId);
    const affected = affectedBy(this.players, caster, ability, targetId);
    const split = ability.effects.find((effect) => effect.type === "splitHeal");
    const shares = split ? splitHealShares(caster, split.amount, affected) : undefined;
    // Technique de mêlée ou coup instantané (Coup de pied) : un coup d'arme, qui peut être évité.
    const meleeAttack = !!ability.melee || !!ability.meleeStrike;
    let landed = false;
    const offensive = isOffensive(ability);
    for (const reached of affected) {
      let target = reached;
      // Pris pour cible par une attaque ou un effet hostile, même évité : le Chant de vitesse attend le calme.
      if (offensive) target.lastEngagedAt = this.time;
      // En pleine roulade : rien d'hostile ne l'atteint (dégâts et effets).
      if (this.rollDodges(caster, target, ability.id)) continue;
      if (meleeAttack) {
        // Attaque spéciale de mêlée : un Gardien qui intercepte la prend en entier à la place de sa cible (dégâts et
        // effets : silence, poison, affaiblissements…). Puis l'évitement est tranché une fois, avant ses effets :
        // esquivée, bloquée au bouclier ou absorbée par une bulle, elle s'arrête en entier.
        const struck = this.redirectToInterceptor(caster, target, ability.id);
        const intercepted = struck !== target;
        target = struck;
        if (spawnShielded(caster, target)) continue;
        if (this.meleeAvoidance(caster, target, ability.id)) continue;
        // Un coup intercepté n'ouvre pas de combo : il n'a pas porté sur sa cible.
        if (!intercepted) landed = true;
      }
      for (const effect of ability.effects) {
        // Les effets suivants ne s'appliquent pas à une cible tuée par le premier.
        if (!target.alive && effect.type !== "resurrect") break;
        this.applyEffect(caster, ability, target, withFalloff(effect, ability, center, target), meleeAttack, shares);
      }
    }
    return landed;
  }

  // Règle du dernier carré active (coupée dans la plupart des tests, qui opposent des équipes de tailles différentes).
  lastStandRule = true;

  // Bonus de dégâts du dernier carré de l'équipe team, d'après les survivants des deux équipes (voir lastStandBonus).
  private lastStand(team: number): number {
    if (!this.lastStandRule) return 0;
    let own = 0;
    let other = 0;
    for (const p of this.players.values()) {
      // Le boss neutre ne compte dans aucune équipe.
      if (!p.alive || p.state.team === BOSS_TEAM) continue;
      if (p.state.team === team) own++;
      else other++;
    }
    return lastStandBonus(own, other);
  }

  // Un Gardien intercepte le coup : il le prend à la place de sa cible, et l'interception est consommée. Renvoie celui
  // qui reçoit le coup (la cible elle-même sans interception).
  private redirectToInterceptor(source: PlayerRuntime, target: PlayerRuntime, abilityId: string): PlayerRuntime {
    const interceptor = this.interceptorOf(target);
    // Un Gardien que le coup ne peut pas atteindre (protection de retour, zone de départ) ne l'intercepte pas : le
    // coup touche sa cible, l'Interception reste en place (sinon le coup se perdait, personne ne le prenait).
    if (!interceptor || spawnShielded(source, interceptor)) return target;
    removeEffect(target, target.getEffect("intercept")!);
    this.emit({ kind: "intercepted", sourceId: source.id, targetId: interceptor.id, abilityId, detail: target.id });
    interceptor.lastEngagedAt = this.time;
    return interceptor;
  }

  // Gardien qui intercepte le prochain coup visant la cible, s'il est vivant et assez proche.
  private interceptorOf(target: PlayerRuntime): PlayerRuntime | undefined {
    const intercept = target.getEffect("intercept");
    const interceptor = intercept ? this.players.get(intercept.sourceId) : undefined;
    // Un Gardien en pleine roulade n'intercepte pas : le coup touche sa cible, l'Interception reste en place.
    return intercept && interceptor?.alive && !interceptor.roll && distance(interceptor.state, target.state) <= INTERCEPT_RANGE
      ? interceptor
      : undefined;
  }

  // Évitement d'une attaque spéciale de mêlée (cible déjà remplacée par son intercepteur), avant ses effets.
  private meleeAvoidance(source: PlayerRuntime, target: PlayerRuntime, abilityId: string): Avoidance {
    target.lastMeleeHitAt = this.time;
    target.lastMeleeAttackerId = source.id;
    return this.avoidMelee(source, target, abilityId);
  }

  private applyEffect(
    caster: PlayerRuntime,
    ability: AbilityDef,
    target: PlayerRuntime,
    effect: AbilityEffect,
    avoidanceDone = false,
    // Parts du Soin de groupe, par joueur (voir splitHealShares).
    shares?: Map<string, number>,
  ) {
    const magic = isMagic(ability);
    switch (effect.type) {
      case "damage":
        this.dealDamage(caster, target, effect.amount, ability.id, { melee: !!ability.melee || !!ability.meleeStrike, avoidanceDone });
        break;
      case "dot": {
        // Relancer la Brûlure (ou le Poison) la fait repartir de zéro.
        const ticks = Math.round(effect.duration / DOT_INTERVAL);
        const dot = addEffect(target, effect.effect ?? "burning", effect.duration, caster.id, { value: effect.amount / ticks });
        dot.ticks = { abilityId: ability.id, done: 0, total: ticks, kind: "damage" };
        if (effect.effect === "poisoned") this.emit({ kind: "debuff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "poisoned" });
        break;
      }
      case "silence":
        // Contrôle physique quand il vient d'une compétence d'endurance (Coup de pied) : le Cri de ralliement n'en
        // protège pas. Ni immunité ensuite, ni cassé par les dégâts ; relancé, il repart de sa durée.
        if (magic && this.resistsMagic(caster, target, ability.id)) break;
        if (this.bossShrugs(caster, target, ability.id)) break;
        addEffect(target, "silenced", effect.duration, caster.id, { magic });
        // Le chant du Barde se tait : il ne peut pas le relancer tant que dure le silence (c'est une compétence à mana),
        // et devra repayer son activation ensuite.
        target.state.song = "";
        if (target.state.castAbility && !target.castProtected) this.interrupt(target, "silence");
        this.emit({ kind: "cc", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "silenced" });
        break;
      case "debuff":
        addEffect(target, effect.debuff, effect.duration, caster.id);
        this.emit({ kind: "debuff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: effect.debuff });
        break;
      case "oblivion":
        // Contrôle magique (le Cri de ralliement en protège et le retire). Il n'interrompt pas : une incantation en
        // cours qui se termine pendant l'effet est le sort oublié. Relancé, il repart de sa durée.
        if (magic && this.resistsMagic(caster, target, ability.id)) break;
        if (this.bossShrugs(caster, target, ability.id)) break;
        addEffect(target, "oblivion", effect.duration, caster.id, { magic });
        this.emit({ kind: "cc", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "oblivion" });
        break;
      case "ballad":
        // Tous les alliés vivants, quelle que soit leur distance : root et snares retirés, puis immunité.
        for (const ally of this.players.values()) {
          if (!ally.alive || this.areEnemies(caster, ally)) continue;
          for (const active of [...ally.effects]) {
            if (MOBILITY_EFFECTS.includes(active.kind)) removeEffect(ally, active);
          }
          addEffect(ally, "ballad", effect.duration, caster.id);
          this.emit({ kind: "buff", sourceId: caster.id, targetId: ally.id, abilityId: ability.id, detail: "ballad" });
        }
        break;
      case "nearSight":
        // Pas un contrôle magique : le Cri de ralliement ne l'empêche ni ne le retire.
        if (this.bossShrugs(caster, target, ability.id)) break;
        addEffect(target, "nearSight", effect.duration, caster.id);
        this.emit({ kind: "debuff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "nearSight" });
        break;
      case "heal":
        this.heal(caster, target, effect.amount, ability.id);
        break;
      case "splitHeal":
        // Part du soin réparti entre toutes les cibles ; le buff de puissance y est déjà compté.
        this.restoreHp(caster, target, shares?.get(target.id) ?? 0, ability.id);
        break;
      case "hot": {
        // Relancé par le même lanceur, il repart de zéro ; ceux de lanceurs différents se cumulent.
        const ticks = Math.round(effect.duration / HOT_INTERVAL);
        const renew = addEffect(target, "renew", effect.duration, caster.id, { value: effect.amount / ticks, perSource: true });
        renew.ticks = { abilityId: ability.id, done: 0, total: ticks, kind: "heal" };
        this.emit({ kind: "buff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: "renew" });
        break;
      }
      case "cc":
        this.applyControl(caster, target, effect.cc, effect.duration, ability.id, { magic });
        break;
      case "snare":
        if (magic && this.resistsMagic(caster, target, ability.id)) break;
        this.applySnare(caster, target, effect.slow, effect.duration, ability.id, magic);
        break;
      case "charge":
        this.startCharge(caster, target, effect.damage, effect.stun);
        break;
      case "taunt":
        this.applyTaunt(caster, target, effect.duration, ability.id);
        break;
      case "rallyCry":
        // Retire les contrôles magiques déjà en place, puis protège des suivants.
        for (const active of [...target.effects]) {
          if (active.magic && MAGIC_CONTROLS.includes(active.kind)) removeEffect(target, active);
        }
        addEffect(target, "magicImmune", effect.duration, caster.id);
        break;
      case "rampart":
        addEffect(caster, "rampart", effect.duration, caster.id);
        caster.state.attacking = false;
        caster.state.queuedAbility = "";
        caster.state.lock = "";
        break;
      case "cleanse": {
        // Le Réveil retire le mez, pas le stun.
        const control = target.getEffect("mez");
        if (control) removeEffect(target, control);
        this.emit({ kind: "cleanse", sourceId: caster.id, targetId: target.id, abilityId: ability.id });
        break;
      }
      case "resurrect":
        if (target.alive) break;
        target.state.hp = Math.round(target.state.maxHp * effect.hpRatio);
        // Les points de vie rendus par la résurrection comptent dans les soins du récap.
        caster.stats.healing += target.state.hp;
        this.emit({ kind: "resurrect", sourceId: caster.id, targetId: target.id, abilityId: ability.id });
        break;
      case "buff":
        addEffect(target, effect.buff, Infinity, caster.id);
        this.emit({ kind: "buff", sourceId: caster.id, targetId: target.id, abilityId: ability.id, detail: effect.buff });
        break;
      case "status":
        addEffect(target, effect.status, effect.duration, caster.id);
        break;
      case "guard":
        this.toggleGuard(caster, target, ability.id);
        break;
      case "intercept":
        addEffect(target, "intercept", effect.duration, caster.id);
        break;
      case "toggleSong":
        // Un seul chant à la fois : en lancer un autre remplace le premier.
        caster.state.song = caster.state.song === ability.id ? "" : ability.id;
        break;
    }
  }

  // Un Gardien ne protège qu'un allié à la fois ; regarder le même allié retire la garde.
  private toggleGuard(guardian: PlayerRuntime, target: PlayerRuntime, abilityId: string) {
    let wasGuardingTarget = false;
    for (const p of this.players.values()) {
      const guard = p.getEffect("guarded");
      if (guard?.sourceId !== guardian.id) continue;
      if (p === target) wasGuardingTarget = true;
      removeEffect(p, guard);
    }
    if (wasGuardingTarget) {
      this.emit({ kind: "unguard", sourceId: guardian.id, targetId: target.id, abilityId });
      return;
    }
    addEffect(target, "guarded", Infinity, guardian.id);
    this.emit({ kind: "guard", sourceId: guardian.id, targetId: target.id, abilityId });
  }

  // --- Dégâts, soins, contrôles ---

  // avoidanceDone : pour une attaque spéciale de mêlée, l'évitement a déjà été tranché avant ses effets.
  // dot : tic d'un dégât sur la durée, qui n'est pas intercepté et n'interrompt pas l'incantation.
  private dealDamage(
    source: PlayerRuntime,
    target: PlayerRuntime,
    amount: number,
    abilityId: string,
    // melee : coup de mêlée (critique, évitement, Brise armure) ; avoidanceDone : évitement et interception déjà
    // tranchés (attaque spéciale, Charge) ; dot : tic d'un effet sur la durée.
    { melee = false, avoidanceDone = false, dot = false }: { melee?: boolean; avoidanceDone?: boolean; dot?: boolean } = {},
  ) {
    if (!target.alive) return;
    // Zone de départ protégée : un coup, une flèche ou un tic qui passe sa limite ne porte pas.
    if (spawnShielded(source, target)) return;
    // En pleine roulade : ni coup ni tic ne porte (un tic évité ne s'affiche pas, il en tombe un par seconde).
    if (this.rollDodges(source, target, abilityId, dot)) return;
    // Touché (coup, tic, même évité) : le Chant de vitesse attend le calme.
    target.lastEngagedAt = this.time;

    // Interception : le Gardien prend le coup s'il est assez proche (une attaque spéciale l'a déjà tranchée).
    if (!dot && !avoidanceDone) target = this.redirectToInterceptor(source, target, abilityId);
    // Le Gardien qui intercepte peut être, lui, protégé (ou hors d'atteinte depuis une zone protégée).
    if (spawnShielded(source, target)) return;

    // Buff de puissance : plus de dégâts, en mêlée comme avec les sorts (tics compris).
    amount *= powerFactor(source);
    // Faveur du Kraken : le camp qui l'a achevé frappe plus fort (dégâts physiques et magiques).
    if (source.has("krakenBlessing")) amount *= 1 + CONTROL_RULES.bossBuffPercent / 100;
    // Dernier carré : l'équipe en infériorité, réduite à quelques survivants, frappe plus fort.
    amount *= 1 + this.lastStand(source.state.team);
    // Brise armure : la cible subit plus de dégâts de mêlée (attaques automatiques et techniques).
    if (melee && target.has("armorBroken")) amount *= 1 + ARMOR_BREAK_BONUS;

    // Provoqué : la cible d'un Gardien inflige moins de dégâts à tout autre que lui.
    const taunt = source.getEffect("taunted");
    if (taunt && taunt.sourceId !== target.id) amount *= TAUNT_DAMAGE_FACTOR;

    let crit = false;
    if (melee) {
      target.lastMeleeHitAt = this.time;
      target.lastMeleeAttackerId = source.id;
      if (!avoidanceDone && this.avoidMelee(source, target, abilityId)) return;
      crit = source.has("rage") || this.random() < CRIT_CHANCE;
      if (crit) amount *= CRIT_MULTIPLIER;
    } else if (source.has("arcanePower")) {
      // Puissance arcanique : tous les sorts de dégâts sont critiques, tics de la Brûlure compris.
      crit = true;
      amount *= CRIT_MULTIPLIER;
    }
    amount = Math.round(amount);

    const state = target.state;
    const hpBefore = state.hp;
    state.hp = Math.max(0, state.hp - amount);
    const killed = state.hp === 0;
    // Le Kraken ne compte pas dans les statistiques (dégâts, éliminations) : le combat entre joueurs seul.
    const enemy = source.state.team !== state.team && source.state.team !== BOSS_TEAM && state.team !== BOSS_TEAM;
    if (enemy) source.stats.damage += hpBefore - state.hp;
    this.onDamage?.(source, target, hpBefore - state.hp);
    if (killed && enemy) source.stats.kills++;
    this.emit({ kind: "damage", sourceId: source.id, targetId: target.id, abilityId, amount, crit, killed, ...(dot && { dot }), ...(melee && { melee }) });

    if (killed) {
      this.handleDeath(target);
      const kill: KillEvent = {
        victimName: state.name,
        victimTeam: state.team,
        victimClass: state.classId,
        killerName: source.state.name,
        killerTeam: source.state.team,
        abilityId,
      };
      const standing = [...this.players.values()].filter((p) => p.alive && p.state.team === state.team);
      if (standing.length === 1) kill.lastStanding = standing[0].state.name;
      this.lastKill = { event: kill, time: this.time };
      this.out.announce?.("kill", kill);
      return;
    }
    // Tout dégât interrompt l'incantation (sauf Concentration, et sauf un dot) et brise mez et root.
    if (state.castAbility && !target.castProtected && !dot) this.interrupt(target, "damage");
    for (const kind of ["mez", "root"] as const) {
      const control = target.getEffect(kind);
      if (control) removeEffect(target, control);
    }
  }

  // Esquive, bulle, bouclier puis garde. Retourne vrai si le coup est évité.
  // Un personnage neutralisé (mez, stun) n'esquive pas et ne bloque pas ; la bulle et la Garde d'un autre
  // Gardien le protègent toujours.
  private avoidMelee(source: PlayerRuntime, target: PlayerRuntime, abilityId: string): Avoidance {
    const base = { sourceId: source.id, targetId: target.id, abilityId };
    // Rempart : aucune attaque de mêlée ne porte, effets compris.
    if (target.has("meleeImmune")) {
      this.emit({ kind: "immune", ...base, detail: "melee" });
      return "immune";
    }
    const free = !target.incapacitated;
    if (free && target.has("evasion") && this.random() < EVASION_CHANCE) {
      this.emit({ kind: "evaded", ...base });
      return "evaded";
    }
    // Bulle de l'Arcaniste : elle absorbe le coup et disparaît.
    const bubble = target.getEffect("bubble");
    if (bubble) {
      removeEffect(target, bubble);
      this.emit({ kind: "absorbed", ...base });
      return "absorbed";
    }
    if (free && target.classDef.passives.includes("shieldBlock") && this.random() < SHIELD_BLOCK_CHANCE) {
      this.emit({ kind: "blocked", ...base, detail: target.id });
      return "blocked";
    }
    const guard = target.getEffect("guarded");
    const guardian = guard ? this.players.get(guard.sourceId) : undefined;
    if (
      guardian?.alive &&
      !guardian.incapacitated &&
      // La Garde ne joue que si l'allié et le Gardien sont immobiles au moment du coup.
      !guardian.isMoving &&
      !target.isMoving &&
      distance(guardian.state, target.state) <= GUARD_RANGE &&
      this.random() < GUARD_BLOCK_CHANCE
    ) {
      this.emit({ kind: "blocked", ...base, detail: guardian.id });
      return "blocked";
    }
    return null;
  }

  // Soin augmenté par le buff de puissance du lanceur.
  private heal(source: PlayerRuntime, target: PlayerRuntime, amount: number, abilityId: string) {
    this.restoreHp(source, target, amount * powerFactor(source), abilityId);
  }

  // Soin sans bonus, plafonné aux points de vie manquants. L'événement part même à 0 : pour le Soin de groupe, il
  // dit qui la zone a touché.
  // Gangrène : la cible reçoit moins de soins (toutes les sources, parts du Soin de groupe et tics compris).
  private restoreHp(source: PlayerRuntime, target: PlayerRuntime, amount: number, abilityId: string) {
    if (target.has("gangrene")) amount *= GANGRENE_HEAL_FACTOR;
    const healed = Math.min(Math.round(amount), target.state.maxHp - target.state.hp);
    target.state.hp += healed;
    source.stats.healing += healed;
    this.onHeal?.(source, target, healed);
    this.emit({ kind: "heal", sourceId: source.id, targetId: target.id, abilityId, amount: healed });
  }

  // magic : contrôle venu d'un sort (le Cri de ralliement en protège). ignoreImmunity : passe outre l'immunité à ce
  // contrôle (stun de la Charge), tout en la donnant comme d'habitude.
  private applyControl(
    source: PlayerRuntime,
    target: PlayerRuntime,
    cc: CrowdControl,
    duration: number,
    abilityId: string,
    options: { magic?: boolean; ignoreImmunity?: boolean } = {},
  ) {
    // Le stun d'une Charge qui arrive pendant une roulade : déjà esquivé avec ses dégâts.
    if (target.roll && this.areEnemies(source, target)) return;
    if (options.magic && this.resistsMagic(source, target, abilityId)) return;
    if (cc === "root" && this.resistsMobility(source, target, abilityId)) return;
    // Les boss ne se contrôlent pas (ni mez, ni stun, ni root).
    if (target.state.team === BOSS_TEAM) {
      this.emit({ kind: "immune", sourceId: source.id, targetId: target.id, abilityId, detail: cc });
      return;
    }
    const immunity = IMMUNITY_EFFECTS[cc];
    if (target.has(immunity) && !options.ignoreImmunity) {
      this.emit({ kind: "immune", sourceId: source.id, targetId: target.id, abilityId, detail: cc });
      return;
    }
    addEffect(target, cc, duration, source.id, { magic: options.magic });
    source.stats.controls++;
    // Un Gardien mez ou stun perd son Rempart.
    const rampart = cc !== "root" ? target.getEffect("rampart") : undefined;
    if (rampart) removeEffect(target, rampart);
    if (target.charge) this.stopCharge(target);
    // L'immunité démarre dès l'application : impossible de prolonger le contrôle en le relançant.
    // Elle couvre la durée du contrôle, puis IMMUNITY_DURATION de répit après sa fin normale.
    addEffect(target, immunity, duration + IMMUNITY_DURATION, source.id);
    // Mez et stun interrompent toujours ; un root aussi (décidé le 2026-11-21), sauf sous Concentration.
    if (target.state.castAbility && (cc !== "root" || !target.castProtected)) this.interrupt(target, "cc");
    this.emit({ kind: "cc", sourceId: source.id, targetId: target.id, abilityId, detail: cc });
  }

  // Contrôle de zones : un mort réapparaît à cette position, avec toute sa vie et toutes ses ressources.
  respawn(id: string, pos: Position, facing: number) {
    const player = this.players.get(id);
    if (!player || player.alive) return;
    const state = player.state;
    initVitals(state, player.classDef);
    state.x = pos.x;
    state.z = pos.z;
    state.facing = facing;
    // La cible est gardée : le client ne la renvoie que quand elle change.
    player.input = NO_INPUT;
    player.swingTimer = 0;
    this.tickStart.set(id, { x: pos.x, z: pos.z });
  }

  // Dégâts du resserrement (hors de la zone de jeu) : ni tueur, ni évitement ; une mort est annoncée comme les autres.
  zoneDamage(id: string, amount: number) {
    const player = this.players.get(id);
    if (!player?.alive || amount <= 0) return;
    const state = player.state;
    state.hp = Math.max(0, state.hp - Math.round(amount));
    this.emit({ kind: "damage", sourceId: id, targetId: id, abilityId: ZONE_DAMAGE_ID, amount: Math.round(amount), crit: false, killed: state.hp === 0, dot: true });
    if (state.hp > 0) return;
    this.handleDeath(player);
    const kill: KillEvent = { victimName: state.name, victimTeam: state.team, victimClass: state.classId, killerName: "", killerTeam: -1, abilityId: ZONE_DAMAGE_ID };
    const standing = [...this.players.values()].filter((p) => p.alive && p.state.team === state.team);
    if (standing.length === 1) kill.lastStanding = standing[0].state.name;
    this.lastKill = { event: kill, time: this.time };
    this.out.announce?.("kill", kill);
  }

  private handleDeath(player: PlayerRuntime) {
    const state = player.state;
    state.attacking = false;
    state.song = "";
    state.lock = "";
    player.input = NO_INPUT;
    state.queuedAbility = "";
    this.clearCombo(player);
    this.stopCharge(player);
    this.stopRoll(player);
    this.endCast(player);
    for (const effect of [...player.effects]) removeEffect(player, effect);
    this.removeLinkedEffects(player);
  }

  // Retire les buffs, gardes et interceptions qu'un joueur avait posés sur les autres.
  private removeLinkedEffects(source: PlayerRuntime) {
    for (const p of this.players.values()) {
      for (const effect of [...p.effects]) {
        if (effect.sourceId === source.id && LINKED_EFFECTS.includes(effect.kind)) removeEffect(p, effect);
      }
    }
  }

  // --- Effets ---

  private updateEffectTimers(player: PlayerRuntime, dt: number) {
    for (const effect of [...player.effects]) {
      if (!Number.isFinite(effect.remaining)) continue;
      effect.remaining -= dt;
      if (effect.ticks) this.updateTicks(player, effect);
      if (!player.effects.includes(effect)) continue;
      if (effect.remaining <= 0 || (effect.ticks && effect.ticks.done >= effect.ticks.total)) removeEffect(player, effect);
      else effect.view.remaining = effect.remaining;
    }
  }

  // Dégâts ou soin sur la durée : un tic par intervalle écoulé, le dernier à la fin de l'effet.
  private updateTicks(player: PlayerRuntime, effect: ActiveEffect) {
    const ticks = effect.ticks!;
    const source = this.players.get(effect.sourceId);
    if (!source) return removeEffect(player, effect);
    const elapsed = effect.duration - effect.remaining;
    const interval = ticks.kind === "heal" ? HOT_INTERVAL : DOT_INTERVAL;
    while (ticks.done < ticks.total && elapsed >= (ticks.done + 1) * interval - 1e-6 && player.alive) {
      ticks.done++;
      if (ticks.kind === "heal") {
        // Un tic qui ne soigne rien (cible pleine) n'est pas annoncé : pas de « +0 » flottant ni de voix.
        if (player.state.hp < player.state.maxHp) this.heal(source, player, effect.value, ticks.abilityId);
      } else this.dealDamage(source, player, effect.value, ticks.abilityId, { dot: true });
    }
  }

  // Effets qui dépendent de la situation : chants du Barde, Rempart du Gardien.
  private updateDerivedEffects(player: PlayerRuntime) {
    const allies = [...this.players.values()].filter((p) => p.alive && !this.areEnemies(p, player));
    const near = (p: PlayerRuntime, range: number) => distance(p.state, player.state) <= range;

    const singing = (song: string) => allies.some((p) => p.state.song === song && near(p, SONG_RANGE));
    // Chant de vitesse : seulement après SONG_SPEED_CALM secondes sans être touché ni agir.
    // Incanter est une action en cours : pas de bonus pendant l'incantation.
    this.setDerivedEffect(
      player,
      "speed",
      singing("speedSong") && !player.state.castAbility && this.time - player.lastEngagedAt >= SONG_SPEED_CALM,
    );
    this.setDerivedEffect(player, "secondWind", singing("secondWind"));
    // Rempart : le Gardien et ses alliés à RAMPART_RADIUS de lui, y compris ceux qui entrent dans la zone.
    this.setDerivedEffect(
      player,
      "meleeImmune",
      allies.some((p) => p.has("rampart") && near(p, RAMPART_RADIUS)),
    );
  }

  private setDerivedEffect(player: PlayerRuntime, kind: EffectKind, active: boolean) {
    const effect = player.getEffect(kind);
    if (active && !effect) addEffect(player, kind, Infinity, player.id);
    if (!active && effect) removeEffect(player, effect);
  }

  // Un effet déjà présent est rafraîchi plutôt que cumulé.
  // Un seul snare à la fois, et le plus puissant reste jusqu'à la fin de son effet : un snare plus faible est ignoré.
  // À puissance égale, on garde celui qui dure le plus longtemps.
  private applySnare(source: PlayerRuntime, target: PlayerRuntime, slow: number, duration: number, abilityId: string, magic = false) {
    if (this.resistsMobility(source, target, abilityId)) return;
    const current = target.getEffect("snare");
    if (current && (current.value > slow || (current.value === slow && current.remaining >= duration))) return;
    addEffect(target, "snare", duration, source.id, { value: slow, magic });
  }

  // Ballade rythmée : root et snares sont sans effet. Retourne vrai s'il est résisté.
  private resistsMobility(source: PlayerRuntime, target: PlayerRuntime, abilityId: string): boolean {
    if (!target.has("ballad")) return false;
    this.emit({ kind: "immune", sourceId: source.id, targetId: target.id, abilityId, detail: "mobility" });
    return true;
  }

  // Cri de ralliement : un contrôle magique est sans effet. Retourne vrai s'il est résisté.
  private resistsMagic(source: PlayerRuntime, target: PlayerRuntime, abilityId: string): boolean {
    if (!target.has("magicImmune")) return false;
    this.emit({ kind: "immune", sourceId: source.id, targetId: target.id, abilityId, detail: "magic" });
    return true;
  }

  // --- Roulade (voir ROLL_DURATION) ---

  roll(playerId: string) {
    const player = this.players.get(playerId);
    if (!player?.alive || player.roll) return;
    if (player.incapacitated) return this.sendError(player, "incapacitated");
    if (player.charge) return this.sendError(player, "charging");
    // Root, ou arrêt net de la Provocation : immobilisé, il ne roule pas.
    if (player.has("root") || player.has("halted")) return this.sendError(player, "rooted");
    if (!player.isReady(ROLL_ID, this.time)) return this.sendError(player, "rollCooldown");
    const state = player.state;
    // Dans la direction des touches tenues, devant si aucune (pivoter au clavier ne compte pas). Orientation voulue par
    // la commande (mode moderne, clic droit) plutôt que celle du dernier tic, qui peut avoir un temps de retard ou
    // pointer encore vers la cible verrouillée (F, C : une touche de déplacement les lâche au tic suivant).
    const input = player.input;
    const moving = movesBody(input);
    const facing = input.steer && input.yaw !== undefined && (moving || !state.lock) ? input.yaw : state.facing;
    const wanted = moving ? moveDirection(input, facing) : forwardOf(facing);
    const length = Math.hypot(wanted.x, wanted.z) || 1;
    const direction = { x: wanted.x / length, z: wanted.z / length };
    // Le personnage roule face à sa direction (animation de roulade avant), puis retrouve son orientation.
    player.roll = { ...direction, elapsed: 0, facing: state.facing };
    state.facing = Math.atan2(direction.x, direction.z);
    state.rolling = true;
    this.startCooldown(player, ROLL_ID, ROLL_COOLDOWN);
    if (state.castAbility) this.interrupt(player, "move");
    player.lastEngagedAt = this.time;
  }

  // Avance tout droit à vitesse fixe (un snare ne la ralentit pas). Un obstacle l'arrête : le déplacement s'achève
  // dès qu'un pas fait moins de la moitié de sa longueur (on longerait le mur sinon) ; l'invulnérabilité dure quand
  // même ROLL_DURATION.
  private updateRoll(player: PlayerRuntime, dt: number) {
    const roll = player.roll!;
    const step = Math.min(dt, ROLL_DURATION - roll.elapsed);
    roll.elapsed += dt;
    if (!roll.blocked && step > 0) {
      let next = stepMovement(player.state, roll, step, ROLL_DISTANCE / ROLL_DURATION / MOVE_SPEED);
      if (this.confine) next = this.confine(player, next);
      const moved = Math.hypot(next.x - player.state.x, next.z - player.state.z);
      if (moved < (ROLL_DISTANCE / ROLL_DURATION) * step * 0.5) roll.blocked = true;
      else {
        player.state.x = next.x;
        player.state.z = next.z;
      }
    }
    if (roll.elapsed >= ROLL_DURATION - 1e-9) this.stopRoll(player);
  }

  private stopRoll(player: PlayerRuntime) {
    if (!player.roll) return;
    player.state.facing = player.roll.facing;
    player.roll = null;
    player.state.rolling = false;
  }

  // Une attaque ou un effet hostile sur un joueur en pleine roulade est esquivé. silent : sans l'annoncer.
  private rollDodges(source: PlayerRuntime, target: PlayerRuntime, abilityId: string, silent = false): boolean {
    if (!target.roll || !this.areEnemies(source, target)) return false;
    if (!silent) this.emit({ kind: "evaded", sourceId: source.id, targetId: target.id, abilityId });
    return true;
  }

  // --- Gardien : Charge et Provocation ---

  private startCharge(caster: PlayerRuntime, target: PlayerRuntime, damage: number, stun: number) {
    caster.charge = { targetId: target.id, elapsed: 0, stuck: 0, damage, stun };
    caster.state.charging = true;
    caster.state.lock = "";
  }

  private stopCharge(player: PlayerRuntime) {
    player.charge = null;
    player.state.charging = false;
  }

  // Le Gardien fonce droit sur sa cible. Il s'arrête s'il est contrôlé, si la cible meurt, ou s'il reste bloqué par
  // un obstacle ; il frappe dès qu'il est à portée de mêlée.
  private updateCharge(player: PlayerRuntime, dt: number) {
    const charge = player.charge!;
    const state = player.state;
    const target = this.players.get(charge.targetId);
    if (!target?.alive || player.incapacitated || player.has("root")) return this.stopCharge(player);
    charge.elapsed += dt;
    state.facing = facingTowards(state, target.state);
    const snare = player.getEffect("snare");
    const direction = { x: target.state.x - state.x, z: target.state.z - state.z };
    // Le dernier pas s'arrête au contact, sans traverser la cible (à cette vitesse, un pas fait près de 2 m).
    const room = Math.max(0, Math.hypot(direction.x, direction.z) - CHARGE_STOP_DISTANCE);
    const speed = Math.min(CHARGE_SPEED_MULTIPLIER * (snare ? 1 - snare.value : 1), room / (MOVE_SPEED * dt));
    let next = stepMovement(state, direction, dt, speed);
    if (this.confine) next = this.confine(player, next);
    const moved = Math.hypot(next.x - state.x, next.z - state.z);
    state.x = next.x;
    state.z = next.z;

    if (distance(state, target.state) <= CHARGE_STOP_DISTANCE + 0.05) return this.chargeImpact(player, target, charge);
    charge.stuck = moved < 1e-3 ? charge.stuck + dt : 0;
    if (charge.stuck > 0.25 || charge.elapsed > CHARGE_MAX_DURATION) {
      this.stopCharge(player);
      this.sendError(player, "chargeInterrupted");
    }
  }

  // Arrivée de la Charge : dégâts et stun, sans esquive ni blocage, même sur une cible immunisée au stun.
  // Seul le Rempart protège (aucune attaque de mêlée ne porte).
  private chargeImpact(player: PlayerRuntime, target: PlayerRuntime, charge: NonNullable<PlayerRuntime["charge"]>) {
    this.stopCharge(player);
    const impact: AbilityUsedEvent = { casterId: player.id, abilityId: "chargeImpact", targetId: target.id };
    this.out.broadcast("ability", impact, [player.id, target.id]);
    player.state.attacking = true;
    this.noteAction(player);
    target.lastEngagedAt = this.time;
    if (target.has("meleeImmune")) {
      this.emit({ kind: "immune", sourceId: player.id, targetId: target.id, abilityId: "charge", detail: "melee" });
      return;
    }
    this.dealDamage(player, target, charge.damage, "charge", { melee: true, avoidanceDone: true });
    if (target.alive && !spawnShielded(player, target)) this.applyControl(player, target, "stun", charge.stun, "charge", { ignoreImmunity: true });
  }

  // Provocation : la cible s'arrête net, son incantation est interrompue, son attaque s'arrête et elle se tourne vers
  // le Gardien ; pendant la durée, elle inflige moins de dégâts à tout autre que lui (voir dealDamage).
  private applyTaunt(caster: PlayerRuntime, target: PlayerRuntime, duration: number, abilityId: string) {
    addEffect(target, "taunted", duration, caster.id);
    addEffect(target, "halted", TAUNT_HALT_DURATION, caster.id);
    if (target.state.castAbility && !target.castProtected) this.interrupt(target, "taunt");
    target.state.attacking = false;
    target.state.queuedAbility = "";
    target.state.lock = "";
    target.state.facing = facingTowards(target.state, caster.state);
    this.emit({ kind: "taunt", sourceId: caster.id, targetId: target.id, abilityId });
  }

  // --- Utilitaires ---

  // Recharge d'une compétence (ou de la roulade), annoncée au joueur pour sa barre.
  private startCooldown(player: PlayerRuntime, abilityId: string, duration: number) {
    player.cooldowns.set(abilityId, this.time + duration);
    const event: CooldownEvent = { abilityId, duration };
    this.out.sendTo(player.id, "cooldown", event);
  }

  // Colonne d'eau du Kraken (Fracas des abysses, voir BossBrain) : dégâts, puis la cible part en l'air (étourdie
  // « lift » secondes ; une immunité aux étourdissements ou une roulade l'en préservent). Retourne vrai si elle est
  // projetée (vivante et étourdie).
  spoutHit(source: PlayerRuntime, target: PlayerRuntime, amount: number, abilityId: string, lift: number): boolean {
    // Protection de retour : ni dégâts ni projection.
    if (!target.alive || spawnShielded(source, target)) return false;
    this.dealDamage(source, target, amount, abilityId);
    if (!target.alive || lift <= 0) return false;
    // Projeté seulement si cet étourdissement est bien posé (pas déjà étourdi et insensible au suivant).
    const before = target.getEffect("stun")?.remaining ?? 0;
    this.applyControl(source, target, "stun", lift, abilityId);
    return (target.getEffect("stun")?.remaining ?? 0) > before;
  }

  // Les boss ne se laissent ni faire taire, ni faire oublier, ni aveugler (Near sight) : sinon on les priverait de
  // leurs attaques (le Kraken ne fait que tirer et incanter).
  private bossShrugs(caster: PlayerRuntime, target: PlayerRuntime, abilityId: string): boolean {
    if (target.state.team !== BOSS_TEAM) return false;
    this.emit({ kind: "immune", sourceId: caster.id, targetId: target.id, abilityId, detail: "magic" });
    return true;
  }

  private interrupt(caster: PlayerRuntime, reason: InterruptReason) {
    const event: InterruptEvent = { casterId: caster.id, abilityId: caster.state.castAbility, reason };
    this.endCast(caster);
    this.out.broadcast("interrupt", event, [caster.id]);
  }

  private endCast(caster: PlayerRuntime) {
    caster.state.castAbility = "";
    caster.state.castElapsed = 0;
    caster.state.castDuration = 0;
    caster.castTargetId = null;
    caster.castProtected = false;
  }

  private areEnemies(a: PlayerRuntime, b: PlayerRuntime): boolean {
    return areEnemies(a, b);
  }

  private emit(event: CombatEvent) {
    this.out.broadcast("combat", event, [event.sourceId, event.targetId]);
  }

  // Le client affiche le texte dans la langue du joueur ; abilityId : compétence citée (ouverture d'un combo).
  private sendError(player: PlayerRuntime, code: GameErrorCode, abilityId?: string) {
    const message: GameErrorMessage = abilityId ? { code, abilityId } : { code };
    this.out.sendTo(player.id, "error", message);
  }
}

