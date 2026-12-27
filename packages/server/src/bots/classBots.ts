import {
  GARDIEN_ASSIST_DURATION,
  HEAL_ORDER_DURATION,
  MELEE_RANGE,
  SONG_RANGE,
  SONG_SPEED_CALM,
  spellRange,
  RAMPART_RADIUS,
  hasLineOfSight,
  distance,
  BOSS_TEAM,
  getAbility,
  guardZoneOf,
  positionRelativeTo,
  type ClassId,
  type EffectKind,
  type OrderId,
  type OrderReply,
} from "@arena/shared";
import type { CombatSystem } from "../CombatSystem";
import type { PlayerRuntime } from "../PlayerRuntime";
import { BotBrain, CASTER_CLASSES, isCaster, isMelee } from "./BotBrain";
import type { Pathfinder } from "./Pathfinder";

// Priorité de cible des Lames et des Arcanistes : lanceurs de sorts, puis Lames, puis Gardiens.
const DAMAGE_PRIORITY: ClassId[][] = [CASTER_CLASSES, ["lame"], ["gardien"]];

// Gardien : distance minimale de la Charge, rayon du Cri de ralliement, contrôles qu'il retire.
const CHARGE_MIN = getAbility("charge")?.minRange ?? 10;
const RALLY_RADIUS = getAbility("rallyCry")?.radius ?? 20;
// Guard: its zone around the Guardian (m), and how long after a melee blow the ward counts as struck (s).
const GUARD_RADIUS = guardZoneOf(getAbility("guard"))?.radius ?? 8;
const GUARD_STRUCK = 1.5;
const RALLY_CONTROLS: EffectKind[] = ["mez", "root"];

// Barde : rayon du Mez de zone.
const AOE_MEZ_RADIUS = getAbility("aoeMez")?.radius ?? 10;

// Prêtre : rayons de l'Intervention divine et du Soin de groupe.
const DIVINE_INTERVENTION_RADIUS = getAbility("divineIntervention")?.radius ?? 30;
const GROUP_HEAL_RADIUS = getAbility("groupHeal")?.radius ?? 30;

// Les ordres ponctuels (réveiller, buffer) sont abandonnés s'ils ne sont pas faits dans ce délai (secondes).
const ONE_SHOT_ORDER_DURATION = 10;
// "Speed up my cooldowns": the Bard sings Second Wind near the player at most this long (seconds), so that a long
// cooldown (an ultimate) does not keep him on a leash.
const SECOND_WIND_ORDER_DURATION = 30;
// Portée à laquelle les soigneurs et le Barde se placent pour lancer un sort à un allié (portée des sorts : 30 m).
const SUPPORT_REACH = 28;
const SUPPORT_APPROACH = 24;

// No ability of the player is cooling down: the song of Second Wind would bring it nothing ("hasten" order).
function cooldownsDone(player: PlayerRuntime, now: number): boolean {
  return ![...player.cooldowns.values()].some((readyAt) => readyAt > now);
}

// Distance que les lanceurs de sorts cherchent à garder avec l'ennemi (la portée des sorts est de 30 m).
const CASTER_MIN_DISTANCE = 15;
const CASTER_MAX_DISTANCE = 26;

// Rayon dans lequel un ennemi de mêlée fait fuir un lanceur de sorts (en plus d'un coup reçu) : celui de la
// Déflagration, pour qu'une mêlée assez proche pour l'empêcher fasse aussi fuir.
const CASTER_DANGER_RADIUS = 5;
// Distance minimale gardée face à un lanceur de sorts ennemi (moins dangereux au contact).
const CASTER_VS_CASTER_MIN_DISTANCE = 8;

export function createBotBrain(player: PlayerRuntime, combat: CombatSystem, pathfinder: Pathfinder): BotBrain {
  switch (player.classDef.id) {
    case "lame":
      return new LameBot(player, combat, pathfinder);
    case "arcaniste":
      return new ArcanisteBot(player, combat, pathfinder);
    case "pretre":
      return new PretreBot(player, combat, pathfinder);
    case "barde":
      return new BardeBot(player, combat, pathfinder);
    case "gardien":
      return new GardienBot(player, combat, pathfinder);
  }
}

// --- Lame : traque les lanceurs de sorts et cherche à frapper dans le dos ---

class LameBot extends BotBrain {
  protected think() {
    if (this.decides) this.decide(false);
    else this.thinkLegacy();
  }

  protected thinkUrgent() {
    if (this.decides) this.decide(true);
  }

  // Décision par scores (règle botScores) : l'ancienne liste, avec deux arbitrages de plus. Le Coup de pied part sur
  // tout ennemi qui incante à portée de frappe, pas seulement sur sa cible, et une hésitation ne le retarde pas ; un
  // ennemi presque mort à quelques mètres passe avant sa cible habituelle.
  private decide(urgentOnly: boolean) {
    const enemies = this.enemies();
    const casting = this.isReady("kick") ? this.nearest(enemies.filter((e) => e.state.castAbility !== "" && !e.castProtected && this.distanceTo(e) <= MELEE_RANGE)) : undefined;
    // Pas sous l'ordre « Assistez-moi » : la cible du joueur passe avant.
    const finish = this.assistTarget() ? undefined : this.weakest(enemies, FINISH_HP, MELEE_FINISH_REACH);
    const target = this.pickTarget(DAMAGE_PRIORITY);
    this.choose(
      [
        casting && { name: "coupe une incantation", score: 80, urgent: true, act: () => this.useAside("kick", casting) },
        finish && { name: "achève un ennemi", score: 70, act: () => this.strike(finish) },
        target && { name: "attaque", score: 50, act: () => this.strike(target) },
        { name: "suit le plan", score: 10, act: () => this.advance() },
      ],
      urgentOnly,
    );
  }

  // Rejoint sa cible et la frappe : Sprint de loin, Évasion sous les coups, Rage pour achever, combos, puis coups de dos et de flanc.
  private strike(target: PlayerRuntime) {
    this.meleeAttack(target);
    // Sprint pour rejoindre une cible lointaine.
    if (this.distanceTo(target) > 15) this.tryUse("sprint");
    if (this.distanceTo(target) > 6) return;

    // Évasion quand on se fait frapper et que la vie baisse ; Rage pour achever.
    const underAttack = this.combat.now - this.self.lastMeleeHitAt < 2;
    if (underAttack && this.hpRatio(this.self) < 0.6) this.tryUse("evasion");
    if (this.distanceTo(target) <= MELEE_RANGE && this.hpRatio(target) < 0.7) this.tryUse("rage");
    // Combos d'abord : ils ne partent que juste après leur ouverture.
    const combo = { backstab: "poisonBlade", poisonBlade: "gangrene", flankStrike: "armorBreak" }[this.self.state.comboAbility];
    if (combo && this.tryUse(combo, target)) return;

    const position = positionRelativeTo(target.state, this.self.state);
    if (position === "back" && this.tryUse("backstab", target)) return;
    if (position === "side" && !target.has("snare") && this.tryUse("flankStrike", target)) return;

    // Contourne la cible pour se placer dans son dos.
    const behind = {
      x: target.state.x - Math.sin(target.state.facing) * 1.6,
      z: target.state.z - Math.cos(target.state.facing) * 1.6,
    };
    if (position !== "back") this.moveTo(behind, 0.4);
  }

  // Ancienne liste de priorités (règle botScores à 0).
  private thinkLegacy() {
    const target = this.pickTarget(DAMAGE_PRIORITY);
    if (!target) return this.advance();

    this.meleeAttack(target);
    // Sprint pour rejoindre une cible lointaine.
    if (this.distanceTo(target) > 15) this.tryUse("sprint");
    if (this.distanceTo(target) > 6) return;

    // Évasion quand on se fait frapper et que la vie baisse ; Rage pour achever.
    const underAttack = this.combat.now - this.self.lastMeleeHitAt < 2;
    if (underAttack && this.hpRatio(this.self) < 0.6) this.tryUse("evasion");
    if (this.distanceTo(target) <= MELEE_RANGE && this.hpRatio(target) < 0.7) this.tryUse("rage");
    // Coup de pied sur un lanceur qui incante : interruption et silence.
    if (target.state.castAbility && !target.castProtected && this.tryUse("kick", target)) return;

    // Combos d'abord : ils ne partent que juste après leur ouverture.
    const combo = { backstab: "poisonBlade", poisonBlade: "gangrene", flankStrike: "armorBreak" }[this.self.state.comboAbility];
    if (combo && this.tryUse(combo, target)) return;

    const position = positionRelativeTo(target.state, this.self.state);
    if (position === "back" && this.tryUse("backstab", target)) return;
    if (position === "side" && !target.has("snare") && this.tryUse("flankStrike", target)) return;

    // Contourne la cible pour se placer dans son dos.
    const behind = {
      x: target.state.x - Math.sin(target.state.facing) * 1.6,
      z: target.state.z - Math.cos(target.state.facing) * 1.6,
    };
    if (position !== "back") this.moveTo(behind, 0.4);
  }
}

// --- Lanceurs de sorts : fuient la mêlée et gardent leurs distances ---

abstract class CasterBot extends BotBrain {
  // Fuit si un ennemi de mêlée est au contact. Retourne vrai si le bot fuit (ou reste à finir son incantation).
  // Pendant une incantation, on ne fuit pas : bouger l'interromprait à coup sûr, alors qu'un coup peut ne pas venir ou
  // être évité ; si un coup l'interrompt, la fuite reprend au tour suivant (décidé le 2026-11-21 : les bots
  // perdaient jusqu'à 150 incantations par partie en fuyant pendant qu'ils incantaient).
  protected evadeMelee(): boolean {
    const threats = this.meleeThreats(CASTER_DANGER_RADIUS);
    if (threats.length === 0) return false;
    if (this.isCasting) return true;
    // Acculé : on reste se battre (la suite de think) au lieu de rester planté.
    return this.flee(threats);
  }

  // Ni trop près ni trop loin de l'ennemi le plus proche. Retourne vrai si la position est bonne.
  protected holdPosition(): boolean {
    const enemy = this.nearest(this.enemies());
    if (!enemy) {
      this.advance();
      return false;
    }
    return this.keepDistance(enemy, this.minDistanceFrom(enemy), CASTER_MAX_DISTANCE);
  }

  // On garde plus de distance avec un combattant de mêlée qu'avec un lanceur de sorts.
  protected minDistanceFrom(enemy: PlayerRuntime): number {
    return isMelee(enemy) ? CASTER_MIN_DISTANCE : CASTER_VS_CASTER_MIN_DISTANCE;
  }

  // Soigneur allié (un Prêtre) à portée de course : l'abri d'un lanceur très blessé.
  protected shelter(): PlayerRuntime | undefined {
    return this.nearest(this.otherAllies().filter((a) => a.classDef.id === "pretre" && this.distanceTo(a) <= REFUGE_RANGE));
  }

  // Cet abri, s'il faut encore s'en rapprocher.
  protected refuge(): PlayerRuntime | undefined {
    const healer = this.shelter();
    return healer && this.distanceTo(healer) > REFUGE_DISTANCE + 2 ? healer : undefined;
  }

  // Ennemi au centre du plus grand groupe d'ennemis satisfaisant le critère, avec sa taille.
  protected bestGroup(radius: number, eligible: (p: PlayerRuntime) => boolean): { center?: PlayerRuntime; size: number } {
    const enemies = this.enemies().filter(eligible);
    let best: { center?: PlayerRuntime; size: number } = { size: 0 };
    for (const center of enemies) {
      const size = enemies.filter((e) => distance(e.state, center.state) <= radius).length;
      if (size > best.size) best = { center, size };
    }
    return best;
  }
}

// Décisions par scores. Arcaniste : il achève un ennemi sous cette part de sa vie ; sous cette part de la sienne et
// visé par un ennemi, il se replie vers un Prêtre à moins de REFUGE_RANGE m, jusqu'à REFUGE_DISTANCE m de lui.
// (Essayé le 2026-12-08 et retiré : fuir vers un Gardien allié plutôt qu'à l'opposé de la mêlée faisait perdre, 42 %
// de victoires sur 600 duels.)
const FINISH_HP = 0.25;
// Mêlée (Lame, Gardien) : distance à laquelle un ennemi presque mort vaut de quitter sa cible.
const MELEE_FINISH_REACH = 8;
// Gardien : il n'achève pas un ennemi à plus de cette distance de son protégé.
const WARD_LEASH = 15;
const RETREAT_HP = 0.35;
const REFUGE_RANGE = 45;
const REFUGE_DISTANCE = 10;
// Prêtre : besoin de soin en plus pour un allié que l'on frappe (part de vie) ; une mêlée qui le vise à moins de
// RUSH_DISTANCE m le fait reculer avant le contact.
const HEAL_UNDER_FIRE = 0.15;
const RUSH_DISTANCE = 10;

// Distance en deçà de laquelle un ennemi prend assez de dégâts de Déflagration pour qu'elle vaille le coup.
const BLAST_REACH = 5;
// Nombre d'ennemis tout près pour dépenser Concentration sur une Déflagration : depuis que Concentration se recharge en
// 30 s, la garder pour les grosses mêlées évite une Déflagration ininterruptible à chaque accrochage.
const BLAST_CONCENTRATION_MIN = 3;
// La Nova de givre (7 m) vaut le coup quand un ennemi de mêlée est déjà assez près (dans sa zone).
const NOVA_REACH = 6;

// Arcaniste : gros dégâts à distance ; Nova de givre quand la mêlée arrive, Trait de givre pour la ralentir ;
// Déflagration quand plusieurs ennemis sont collés à lui ; Near sight sur les lanceurs de sorts ; Brûlure, puis
// Trait de feu. Puissance arcanique dès qu'il a une cible.
class ArcanisteBot extends CasterBot {
  protected think() {
    if (this.decides) this.decide(false);
    else this.thinkLegacy();
  }

  protected thinkUrgent() {
    if (this.decides) this.decide(true);
  }

  // Décision par scores (règle botScores) : les réflexes de l'ancienne liste gardent leur ordre (Déflagration, Nova de
  // givre, fuite devant la mêlée, ralentir, attaquer), avec deux arbitrages de plus : achever un ennemi presque mort
  // passe avant sa cible habituelle, et un Arcaniste très blessé que l'on vise se replie vers un soigneur.
  private decide(urgentOnly: boolean) {
    // Une incantation en cours va au bout (bouger l'interromprait).
    if (this.isCasting) return;
    const self = this.self;
    const enemies = this.enemies();
    const closeEnemies = enemies.filter((e) => this.distanceTo(e) <= BLAST_REACH);
    const rootable = this.meleeThreats(NOVA_REACH).filter((e) => !e.has("root") && !e.has("immuneRoot") && !e.has("magicImmune"));
    const threats = this.meleeThreats(CASTER_DANGER_RADIUS);
    const approaching = enemies.find((e) => isMelee(e) && this.distanceTo(e) <= 15 && !e.has("snare") && !e.has("root"));
    const reach = spellRange(getAbility("firebolt")!, self.has("nearSight"));
    const finish = enemies
      .filter((e) => this.hpRatio(e) < FINISH_HP && this.distanceTo(e) <= reach && hasLineOfSight(self.state, e.state))
      .sort((a, b) => a.state.hp - b.state.hp)[0];
    // Très blessé et visé, avec un Prêtre allié à portée de course : il s'en rapproche, puis se bat de là sans s'en
    // éloigner (ni va-et-vient entre le repli et l'attaque). Immobilisé, il se bat sur place.
    const sheltering = this.hpRatio(self) < RETREAT_HP && enemies.some((e) => e.targetId === self.id) && this.shelter() !== undefined;
    const healer = sheltering && !self.immobilized ? this.refuge() : undefined;
    const target = this.pickTarget(DAMAGE_PRIORITY);
    this.choose(
      [
        closeEnemies.length >= 2 && { name: "Déflagration", score: 85, urgent: true, act: () => this.blast(closeEnemies) },
        rootable.length > 0 && this.isReady("frostNova") && { name: "Nova de givre", score: 83, urgent: true, act: () => this.nova(rootable) },
        threats.length > 0 && { name: "fuit la mêlée", score: 80, urgent: true, act: () => this.flee(threats) },
        healer && { name: "se replie vers un soigneur", score: 72, urgent: true, act: () => this.moveTo(healer.state, REFUGE_DISTANCE) },
        finish && { name: "achève un ennemi", score: 70, act: () => (this.stop(), this.tryUse("firebolt", finish)) },
        approaching && { name: "ralentit la mêlée", score: 60, act: () => this.tryUse("frostbolt", approaching) },
        target && { name: "attaque", score: 50, act: () => this.attack(target, sheltering) },
        { name: "suit le plan", score: 10, act: () => this.advance() },
      ],
      urgentOnly,
    );
  }

  // Plusieurs ennemis tout près : Déflagration, seulement si la mêlée ne peut pas l'interrompre (voir thinkLegacy).
  private blast(closeEnemies: PlayerRuntime[]): boolean {
    const meleeContact = closeEnemies.some((e) => isMelee(e));
    const protectedBlast =
      this.self.has("concentration") ||
      (closeEnemies.length >= BLAST_CONCENTRATION_MIN && this.isReady("concentration") && this.combat.canUse(this.self.id, "blast", true) && this.tryUse("concentration"));
    return (!meleeContact || protectedBlast || this.self.has("root")) && this.tryUse("blast");
  }

  // La mêlée arrive : Nova de givre, protégée par Concentration au contact.
  private nova(rootable: PlayerRuntime[]): boolean {
    const contact = rootable.some((e) => this.distanceTo(e) <= MELEE_RANGE + 0.5);
    if (contact && this.isReady("concentration") && this.tryUse("concentration") && this.tryUse("frostNova")) return true;
    return this.tryUse("frostNova");
  }

  // Se place puis lance ses sorts sur sa cible (voir thinkLegacy). hold : à l'abri près d'un soigneur, il ne se déplace
  // pas vers sa cible : il lance ses sorts si elle est à portée et en vue, sinon il attend là.
  private attack(target: PlayerRuntime, hold = false): boolean {
    const d = this.distanceTo(target);
    if (hold) {
      this.stop();
      if (d > spellRange(getAbility("firebolt")!, this.self.has("nearSight")) || !hasLineOfSight(this.self.state, target.state)) return true;
      this.tryUse("arcanePower");
      if (!target.has("burning") && this.tryUse("burn", target)) return true;
      this.tryUse("firebolt", target);
      return true;
    }
    if (!hasLineOfSight(this.self.state, target.state) && d >= this.minDistanceFrom(target)) {
      this.moveTo(target.state, 1);
      return true;
    }
    if (this.self.has("nearSight")) {
      const reach = spellRange(getAbility("firebolt")!, true) - 1;
      if (isMelee(target) && !target.has("root")) {
        this.holdPosition();
        return true;
      }
      if (d > reach) {
        this.moveTo(target.state, reach - 1);
        return true;
      }
    } else if (!this.keepDistance(target, this.minDistanceFrom(target), CASTER_MAX_DISTANCE)) return true;
    this.stop();
    this.tryUse("arcanePower");
    if (isCaster(target) && !target.has("nearSight") && this.tryUse("nearSight", target)) return true;
    if (!target.has("burning") && this.tryUse("burn", target)) return true;
    this.tryUse("firebolt", target);
    return true;
  }

  // Ancienne liste de priorités (règle botScores à 0).
  private thinkLegacy() {
    // Plusieurs ennemis tout près : Déflagration. Avec la mêlée à portée de frappe, ses coups l'interrompraient : on ne
    // la lance que protégée par Concentration (déjà active, ou dépensée s'ils sont nombreux), ou rooté (fuir est inutile) ;
    // sinon on fuit d'abord (evadeMelee, plus bas, à la même distance).
    const closeEnemies = this.enemies().filter((e) => this.distanceTo(e) <= BLAST_REACH);
    if (closeEnemies.length >= 2 && !this.isCasting) {
      const meleeContact = closeEnemies.some((e) => isMelee(e));
      const protectedBlast =
        this.self.has("concentration") ||
        (closeEnemies.length >= BLAST_CONCENTRATION_MIN &&
          this.isReady("concentration") &&
          this.combat.canUse(this.self.id, "blast", true) &&
          this.tryUse("concentration"));
      if ((!meleeContact || protectedBlast || this.self.has("root")) && this.tryUse("blast")) return;
    }
    // La mêlée arrive : Nova de givre (protégée par Concentration au contact) pour s'en débarrasser.
    const rootable = this.meleeThreats(NOVA_REACH).filter((e) => !e.has("root") && !e.has("immuneRoot") && !e.has("magicImmune"));
    if (rootable.length > 0 && !this.isCasting && this.isReady("frostNova")) {
      const contact = rootable.some((e) => this.distanceTo(e) <= MELEE_RANGE + 0.5);
      if (contact && this.isReady("concentration") && this.tryUse("concentration") && this.tryUse("frostNova")) return;
      if (this.tryUse("frostNova")) return;
    }
    if (this.evadeMelee()) return;
    if (this.isCasting) return;

    // Un ennemi de mêlée qui approche : on le ralentit avant qu'il arrive.
    const approaching = this.enemies().find(
      (e) => isMelee(e) && this.distanceTo(e) <= 15 && !e.has("snare") && !e.has("root"),
    );
    if (approaching && this.tryUse("frostbolt", approaching)) return;

    const target = this.pickTarget(DAMAGE_PRIORITY);
    if (!target) return this.advance();
    const d = this.distanceTo(target);
    // Cible cachée par un obstacle, et pas trop près : on se rapproche jusqu'à la voir (arrêt tout contre : la
    // réflexion suivante change de branche dès que la vue est acquise). Trop près, keepDistance s'en occupe.
    if (!hasLineOfSight(this.self.state, target.state) && d >= this.minDistanceFrom(target)) return this.moveTo(target.state, 1);
    // Near sight : portée réduite ; on se rapproche à portée, sauf d'une mêlée libre (elle serait vite au contact).
    const nearSighted = this.self.has("nearSight");
    if (nearSighted) {
      const reach = spellRange(getAbility("firebolt")!, true) - 1;
      const dangerous = isMelee(target) && !target.has("root");
      if (dangerous) return this.holdPosition();
      if (d > reach) return this.moveTo(target.state, reach - 1);
    } else if (!this.keepDistance(target, this.minDistanceFrom(target), CASTER_MAX_DISTANCE)) return;
    // En place, cible en vue : on ne bouge plus (un sort à incantation doit partir immobile).
    this.stop();

    this.tryUse("arcanePower");
    // Un lanceur de sorts ennemi : sa portée réduite le force à venir au contact.
    if (isCaster(target) && !target.has("nearSight") && this.tryUse("nearSight", target)) return;
    if (!target.has("burning") && this.tryUse("burn", target)) return;
    this.tryUse("firebolt", target);
  }
}

// Prêtre : soigner avant tout, purifier, ressusciter, puis buffer.
class PretreBot extends CasterBot {
  protected prepare() {
    this.stop();
    if (!this.isCasting) this.buffAllies();
  }

  protected think() {
    if (this.decides) this.decide(false);
    else this.thinkLegacy();
  }

  protected thinkUrgent() {
    if (this.decides) this.decide(true);
  }

  // Décision par scores (règle botScores) : les priorités de l'ancienne liste deviennent des notes, avec des arbitrages
  // de plus : le soin instantané d'un allié mourant part même sous les coups (il n'arrête pas la fuite), le blessé
  // que l'on frappe passe avant un blessé tranquille, une mêlée qui fonce sur lui le fait reculer avant le contact, et
  // une hésitation ne retarde ni un soin vital ni une fuite.
  private decide(urgentOnly: boolean) {
    const self = this.self;
    const threats = this.meleeThreats(CASTER_DANGER_RADIUS);
    // Sous les coups et blessé : soin instantané sur soi (il n'empêche rien d'autre).
    if (threats.length > 0 && this.hpRatio(self) < 0.5) this.tryUse("instantHeal", self);
    // Une incantation en cours va au bout (bouger l'interromprait).
    if (this.isCasting) return;
    const now = this.combat.now;
    const allies = this.supportedAllies();
    const enemies = this.enemies();
    // Besoin de soin : la vie qui manque, un peu plus pour celui que l'on frappe (coup de mêlée récent, ou sort ennemi
    // en cours sur lui).
    const underFire = (a: PlayerRuntime) => now - a.lastMeleeHitAt < 2 || enemies.some((e) => e.state.castAbility !== "" && e.castTargetId === a.id);
    const need = (a: PlayerRuntime) => 1 - this.hpRatio(a) + (underFire(a) ? HEAL_UNDER_FIRE : 0);
    const byNeed = allies.filter((a) => this.hpRatio(a) < 0.8).sort((a, b) => need(b) - need(a));
    const critical = allies.filter((a) => this.hpRatio(a) < 0.35).sort((a, b) => this.hpRatio(a) - this.hpRatio(b))[0];
    const safe = !enemies.some((e) => this.distanceTo(e) < CASTER_MIN_DISTANCE);
    const deadNearby = this.deadAllies().filter((a) => this.distanceTo(a) <= DIVINE_INTERVENTION_RADIUS);
    const hurtNearby = allies.filter((a) => this.hpRatio(a) < 0.75 && this.distanceTo(a) <= GROUP_HEAL_RADIUS);
    const hurt = byNeed[0];
    const dead = this.nearest(this.deadAllies());
    const enemy = this.nearest(enemies);
    const rusher = enemies.find((e) => isMelee(e) && e.targetId === self.id && this.distanceTo(e) <= RUSH_DISTANCE && !e.has("root") && !e.has("mez"));
    const order = this.order?.kind === "heal" || this.order?.kind === "buff";
    this.choose(
      [
        critical && this.isReady("instantHeal") && { name: "soin d'urgence", score: 90, urgent: true, act: () => this.tryUse("instantHeal", critical) },
        threats.length > 0 && { name: "fuit la mêlée", score: 87, urgent: true, act: () => this.flee(threats) },
        order && { name: "obéit à un ordre", score: 85, act: () => this.obeyOrder() },
        safe && deadNearby.length >= 2 && { name: "Intervention divine", score: 75, act: () => this.tryUse("divineIntervention") },
        hurtNearby.length >= 3 && { name: "soin de groupe", score: 70, act: () => this.tryUse("groupHeal") },
        hurt && { name: "soigne", score: 45 + 35 * Math.min(1, need(hurt)), act: () => this.healAlly(hurt) },
        rusher && { name: "recule devant la mêlée", score: 60, act: () => this.flee([rusher]) },
        dead && safe && { name: "relève un mort", score: 50, act: () => this.raise(dead) },
        { name: "buffe", score: 30, act: () => this.buffAllies() },
        enemy && this.distanceTo(enemy) < this.minDistanceFrom(enemy) && { name: "s'écarte", score: 25, act: () => this.flee([enemy]) },
        { name: "suit le plan", score: 10, act: () => this.advance() },
      ],
      urgentOnly,
    );
  }

  // Soigne un blessé, en s'approchant si besoin (hors de portée, ou caché par un obstacle).
  private healAlly(hurt: PlayerRuntime): boolean {
    const self = this.self;
    if (this.distanceTo(hurt) > SUPPORT_REACH) {
      this.moveTo(hurt.state, SUPPORT_APPROACH);
      return true;
    }
    if (hurt !== self && !hasLineOfSight(self.state, hurt.state)) {
      this.moveTo(hurt.state, 1);
      return true;
    }
    this.stop();
    // Un blessé léger sans Renouveau de ce Prêtre : un soin sur la durée.
    const renewed = hurt.effects.some((e) => e.kind === "renew" && e.sourceId === self.id);
    if (this.hpRatio(hurt) > 0.6 && !renewed && this.tryUse("renew", hurt)) return true;
    return this.tryUse("heal", hurt);
  }

  private raise(dead: PlayerRuntime): boolean {
    if (this.distanceTo(dead) > SUPPORT_REACH) {
      this.moveTo(dead.state, SUPPORT_APPROACH);
      return true;
    }
    return this.tryUse("resurrect", dead);
  }

  // Ancienne liste de priorités (règle botScores à 0).
  private thinkLegacy() {
    const self = this.self;
    if (this.meleeThreats(CASTER_DANGER_RADIUS).length > 0 && this.hpRatio(self) < 0.5) this.tryUse("instantHeal", self);
    if (this.evadeMelee()) return;
    if (this.isCasting) return;
    if (this.obeyOrder()) return;

    // Contrôle de zones : les alliés à portée raisonnable (pas de traversée de la carte pour un soin).
    const allies = this.supportedAllies();
    const byHealth = [...allies].sort((a, b) => this.hpRatio(a) - this.hpRatio(b));

    // 1. Urgence : soin instantané.
    const critical = byHealth.find((a) => this.hpRatio(a) < 0.35);
    if (critical && this.tryUse("instantHeal", critical)) return;

    // 2. Plusieurs alliés morts autour, sans ennemi trop près : Intervention divine.
    const safe = !this.enemies().some((e) => this.distanceTo(e) < CASTER_MIN_DISTANCE);
    const deadNearby = this.deadAllies().filter((a) => this.distanceTo(a) <= DIVINE_INTERVENTION_RADIUS);
    if (safe && deadNearby.length >= 2 && this.tryUse("divineIntervention")) return;

    // 3. Plusieurs blessés autour : soin de groupe.
    const hurtNearby = allies.filter((a) => this.hpRatio(a) < 0.75 && this.distanceTo(a) <= GROUP_HEAL_RADIUS);
    if (hurtNearby.length >= 3 && this.tryUse("groupHeal")) return;

    // 4. Soigner le plus blessé, en s'approchant si besoin.
    const hurt = byHealth.find((a) => this.hpRatio(a) < 0.8);
    if (hurt) {
      if (this.distanceTo(hurt) > SUPPORT_REACH) return this.moveTo(hurt.state, SUPPORT_APPROACH);
      // Blessé caché par un obstacle : on se rapproche jusqu'à le voir (arrêt tout contre : la réflexion suivante
      // change de branche dès que la vue est acquise).
      if (hurt !== self && !hasLineOfSight(self.state, hurt.state)) return this.moveTo(hurt.state, 1);
      this.stop();
      // Un blessé léger sans Renouveau de ce Prêtre : un soin sur la durée.
      const renewed = hurt.effects.some((e) => e.kind === "renew" && e.sourceId === self.id);
      if (this.hpRatio(hurt) > 0.6 && !renewed && this.tryUse("renew", hurt)) return;
      if (this.tryUse("heal", hurt)) return;
    }

    // 5. Relever un allié mort si aucun ennemi n'est trop près.
    const dead = this.nearest(this.deadAllies());
    if (dead && safe) {
      if (this.distanceTo(dead) > SUPPORT_REACH) return this.moveTo(dead.state, SUPPORT_APPROACH);
      if (this.tryUse("resurrect", dead)) return;
    }

    // 6. Buffs, en gardant de quoi soigner.
    if (this.buffAllies()) return;

    // 7. Rester loin des ennemis, près des alliés.
    const enemy = this.nearest(this.enemies());
    if (enemy && this.distanceTo(enemy) < this.minDistanceFrom(enemy) && this.flee([enemy])) return;
    this.advance();
  }

  protected refuseOrder(kind: OrderId, issuer: PlayerRuntime): OrderReply | null {
    if (kind === "heal" && issuer.state.hp >= issuer.state.maxHp) return "full";
    return null;
  }

  protected orderDuration(kind: OrderId): number {
    if (kind === "heal") return HEAL_ORDER_DURATION;
    return kind === "buff" ? ONE_SHOT_ORDER_DURATION : Infinity;
  }

  // Soigne-moi : le joueur passe avant tout le monde jusqu'à être à pleine vie. Buff please : ses buffs manquants.
  // Retourne vrai si le Prêtre s'en occupe (déplacement ou sort).
  private obeyOrder(): boolean {
    const order = this.order;
    if (order?.kind !== "heal" && order?.kind !== "buff") return false;
    const issuer = order.issuer;
    const missing = order.kind === "buff" ? this.missingBuffs(issuer) : [];
    const done = order.kind === "heal" ? issuer.state.hp >= issuer.state.maxHp : missing.length === 0;
    if (done) {
      this.order = null;
      return false;
    }
    if (this.distanceTo(issuer) > SUPPORT_REACH) {
      this.moveTo(issuer.state, SUPPORT_APPROACH);
      return true;
    }
    if (order.kind === "buff") return missing.some((buff) => this.tryUse(buff, issuer));
    if (this.hpRatio(issuer) < 0.35 && this.tryUse("instantHeal", issuer)) return true;
    return this.tryUse("heal", issuer);
  }

  // Buff de vie pour tous, buff de puissance pour tous les combattants (il augmente aussi les sorts et les soins). Retourne vrai si un buff est lancé.
  private buffAllies(): boolean {
    for (const ally of this.allies()) {
      if (this.needsBuff(ally, "buffHp") && this.tryUse("buffHp", ally)) return true;
    }
    for (const ally of this.allies()) {
      if (this.needsBuff(ally, "buffStrength") && this.tryUse("buffStrength", ally)) return true;
    }
    return false;
  }

  // L'allié n'a pas ce buff, et aucun autre Prêtre n'est déjà en train de le lui lancer.
  private needsBuff(ally: PlayerRuntime, buff: "buffHp" | "buffStrength"): boolean {
    if (ally.has(buff)) return false;
    return !this.allies().some(
      (p) => p !== this.self && p.state.castAbility === buff && p.castTargetId === ally.id,
    );
  }
}

// Barde : Réveil d'un allié mezzé, Ballade rythmée quand le groupe est entravé, Mez de zone, Oubli, Mez ciblé, Buff
// dextérité ; Chant de second souffle en combat, Chant de vitesse sinon.
const SONG_COMBAT_LINGER = 8;
const SPEED_ORDER_DURATION = 15;
class BardeBot extends CasterBot {
  // Le Kraken n'est pas une cible pour ses contrôles (Mez, Oubli) : face à lui, le Barde chante et buffe à distance.
  protected enemies(): PlayerRuntime[] {
    return super.enemies().filter((p) => p.state.team !== BOSS_TEAM);
  }

  protected prepare() {
    this.stop();
    this.ensureSong(true);
    this.buffAllies();
  }

  protected think() {
    if (this.decides) this.decide(false);
    else this.thinkLegacy();
  }

  protected thinkUrgent() {
    if (this.decides) this.decide(true);
  }

  // Décision par scores (règle botScores) : les priorités de l'ancienne liste deviennent des notes, avec trois
  // arbitrages de plus. Un Mez de zone vaut d'autant plus qu'il prend d'ennemis ; l'Oubli vise d'abord le sort lancé
  // sur un allié à moins de la moitié de sa vie, et passe alors avant le Mez qui dégage un lanceur allié ; très blessé
  // et visé, le Barde se replie vers un Prêtre et y reste. Une hésitation ne retarde ni la fuite ni ce repli.
  private decide(urgentOnly: boolean) {
    if (!urgentOnly) this.ensureSong();
    // Une incantation en cours va au bout (bouger l'interromprait).
    if (this.isCasting) return;
    const self = this.self;
    const allies = this.allies();
    const enemies = this.enemies();
    const threats = this.meleeThreats(CASTER_DANGER_RADIUS);
    const order = this.order?.kind === "hasten" || this.order?.kind === "awaken" || this.order?.kind === "buff";
    const mezzed = allies.find((a) => a !== self && a.has("mez") && this.distanceTo(a) <= SUPPORT_REACH);
    const hindered = allies.filter((a) => a.has("root") || a.has("snare")).length;
    const mezGroup = this.bestGroup(AOE_MEZ_RADIUS, (e) => !e.has("mez") && !e.has("immuneMez"));
    const hitters = this.casterHitters(allies);
    // Ennemis qui incantent, celui qui vise l'allié le plus entamé d'abord.
    const aimedHp = (e: PlayerRuntime) => {
      const aimed = allies.find((a) => a.id === e.castTargetId);
      return aimed ? this.hpRatio(aimed) : 1;
    };
    const reach = spellRange(getAbility("silence")!, self.has("nearSight"));
    const caster = enemies
      .filter((e) => e.state.castAbility !== "" && !e.has("oblivion") && this.distanceTo(e) <= reach && hasLineOfSight(self.state, e.state))
      .sort((a, b) => aimedHp(a) - aimedHp(b))[0];
    const approaching = enemies.find((e) => isMelee(e) && this.distanceTo(e) <= 12 && this.worthMezzing(e));
    // Très blessé et visé, avec un Prêtre allié à portée de course : il s'en rapproche, puis reste là (pas de
    // va-et-vient entre le repli et sa place face à l'ennemi). Immobilisé, il agit sur place.
    const sheltering = this.hpRatio(self) < RETREAT_HP && enemies.some((e) => e.targetId === self.id) && this.shelter() !== undefined;
    const healer = sheltering && !self.immobilized ? this.refuge() : undefined;
    this.choose(
      [
        threats.length > 0 && { name: "fuit la mêlée", score: 87, urgent: true, act: () => this.flee(threats) },
        order && { name: "obéit à un ordre", score: 85, act: () => this.obeyOrder() },
        mezzed && { name: "réveille un allié", score: 82, act: () => this.tryUse("awaken", mezzed) },
        hindered >= 3 && { name: "Ballade rythmée", score: 78, act: () => this.tryUse("ballad") },
        mezGroup.size >= 2 && { name: "Mez de zone", score: Math.min(84, 68 + 3 * mezGroup.size), act: () => this.tryUse("aoeMez", mezGroup.center) },
        healer && { name: "se replie vers un soigneur", score: 72, urgent: true, act: () => this.moveTo(healer.state, REFUGE_DISTANCE) },
        hitters.length > 0 && { name: "dégage un lanceur allié", score: 66, act: () => hitters.some((e) => this.tryUse("mez", e)) },
        caster && { name: "Oubli", score: aimedHp(caster) < 0.5 ? 68 : 60, act: () => this.tryUse("silence", caster) },
        approaching && { name: "endort la mêlée qui approche", score: 55, act: () => this.tryUse("mez", approaching) },
        { name: "buffe", score: 30, act: () => this.buffAllies() },
        sheltering ? { name: "reste près du soigneur", score: 10, act: () => this.stop() } : { name: "tient sa distance", score: 10, act: () => void this.holdPosition() },
      ],
      urgentOnly,
    );
  }

  // Ennemis de mêlée qui frappent un lanceur de sorts allié, et qu'un Mez ciblé peut tenir.
  private casterHitters(allies: PlayerRuntime[]): PlayerRuntime[] {
    return allies
      .filter((a) => a !== this.self && isCaster(a) && this.combat.now - a.lastMeleeHitAt < 2)
      .map((a) => this.world.players.get(a.lastMeleeAttackerId ?? ""))
      .filter((e): e is PlayerRuntime => !!e && e.alive && this.world.visible.has(e.id) && this.worthMezzing(e));
  }

  // Ancienne liste de priorités (règle botScores à 0).
  private thinkLegacy() {
    this.ensureSong();
    if (this.evadeMelee()) return;
    if (this.isCasting) return;
    if (this.obeyOrder()) return;
    const allies = this.allies();

    // 1. Réveiller un allié mezzé (pas soi-même : on ne peut rien faire sous mez).
    const mezzed = allies.find((a) => a !== this.self && a.has("mez") && this.distanceTo(a) <= SUPPORT_REACH);
    if (mezzed && this.tryUse("awaken", mezzed)) return;

    // 2. Ballade rythmée : au moins trois alliés rootés ou ralentis.
    if (allies.filter((a) => a.has("root") || a.has("snare")).length >= 3 && this.tryUse("ballad")) return;

    // 3. Mez de zone sur au moins deux ennemis ni mezzés ni immunisés.
    const mezGroup = this.bestGroup(AOE_MEZ_RADIUS, (e) => !e.has("mez") && !e.has("immuneMez"));
    if (mezGroup.size >= 2 && this.tryUse("aoeMez", mezGroup.center)) return;

    // 4. Dégager un lanceur de sorts allié : Mez sur la mêlée qui le frappe (il se casse aux dégâts, mais il gagne du
    // temps pour fuir ou finir son sort).
    // Pas pour se dégager soi-même : le coup suivant couperait l'incantation.
    const hitters = allies
      .filter((a) => a !== this.self && isCaster(a) && this.combat.now - a.lastMeleeHitAt < 2)
      .map((a) => this.world.players.get(a.lastMeleeAttackerId ?? ""))
      .filter((e): e is PlayerRuntime => !!e && e.alive && this.world.visible.has(e.id) && this.worthMezzing(e));
    if (hitters.some((e) => this.tryUse("mez", e))) return;

    // 5. Oubli sur un ennemi en train d'incanter : son sort n'aura aucun effet.
    const caster = this.enemies().find((e) => e.state.castAbility !== "" && !e.has("oblivion"));
    if (caster && this.tryUse("silence", caster)) return;

    // 6. Mez ciblé sur un ennemi de mêlée qui approche.
    const approaching = this.enemies().find(
      (e) => isMelee(e) && this.distanceTo(e) <= 12 && this.worthMezzing(e),
    );
    if (approaching && this.tryUse("mez", approaching)) return;

    // 7. Buff dextérité, en gardant de quoi contrôler.
    if (this.buffAllies()) return;

    this.holdPosition();
  }

  // Buff dextérité sur un allié qui ne l'a pas encore. Retourne vrai si un buff est lancé.
  private buffAllies(): boolean {
    const ally = this.allies().find((a) => !a.has("buffDexterity") && this.distanceTo(a) <= SUPPORT_REACH);
    return !!ally && this.tryUse("buffDexterity", ally);
  }

  protected refuseOrder(kind: OrderId, issuer: PlayerRuntime): OrderReply | null {
    if (kind === "awaken") {
      if (!issuer.has("mez")) return "notMezzed";
      if (!this.isReady("awaken")) return "cooldown";
    }
    // Vitesse : un Barde qui la chante déjà laisse l'ordre à un autre Barde (celui qui chante le second souffle).
    if (kind === "speed" && this.self.state.song === "speedSong" && this.combat.now >= this.combatSongUntil && this.order?.kind !== "hasten")
      return "alreadySinging";
    if (kind === "hasten" && cooldownsDone(issuer, this.combat.now)) return "ready";
    return null;
  }

  protected orderDuration(kind: OrderId): number {
    // Vitesse : il suffit de reprendre le Chant de vitesse (voir receiveOrder).
    if (kind === "speed") return 0;
    if (kind === "hasten") return SECOND_WIND_ORDER_DURATION;
    return kind === "awaken" || kind === "buff" ? ONE_SHOT_ORDER_DURATION : Infinity;
  }

  // Réveille-moi, Buff please, et rester à portée de chant pour « accélère mes recharges ». Retourne vrai si le Barde s'en
  // occupe (déplacement ou sort).
  private obeyOrder(): boolean {
    const order = this.order;
    if (!order) return false;
    const issuer = order.issuer;
    if (order.kind === "hasten") {
      if (cooldownsDone(issuer, this.combat.now)) {
        this.order = null;
        return false;
      }
      if (this.distanceTo(issuer) <= SUPPORT_APPROACH) return false;
      this.moveTo(issuer.state, SUPPORT_APPROACH - 4);
      return true;
    }
    if (order.kind !== "awaken" && order.kind !== "buff") return false;
    const done = order.kind === "awaken" ? !issuer.has("mez") : this.missingBuffs(issuer).length === 0;
    if (done) {
      this.order = null;
      return false;
    }
    if (this.distanceTo(issuer) > SUPPORT_REACH) {
      this.moveTo(issuer.state, SUPPORT_APPROACH);
      return true;
    }
    return this.tryUse(order.kind === "awaken" ? "awaken" : "buffDexterity", issuer);
  }

  // Un Mez ciblé qui tiendra : pas sur un ennemi mezzé, immunisé, stun, ou qu'un allié frappe déjà (le mez casserait aussitôt,
  // et le suivant tiendrait moitié moins).
  private worthMezzing(enemy: PlayerRuntime): boolean {
    if (enemy.has("mez") || enemy.has("immuneMez") || enemy.has("stun")) return false;
    return !this.allies().some(
      (a) => a.targetId === enemy.id && a.state.attacking && distance(a.state, enemy.state) <= MELEE_RANGE + 1,
    );
  }

  // Chant de second souffle en combat, Chant de vitesse sinon (décidé le 2026-11-21). En combat, le Chant de vitesse
  // ne sert plus aux alliés engagés (il se coupe dès qu'ils agissent ou sont touchés) : dès que deux alliés à portée de
  // chant sont engagés, le Barde passe au second souffle, et ne revient à la vitesse qu'après SONG_COMBAT_LINGER
  // secondes sans allié engagé. Un ordre l'emporte : « accélère mes recharges » (second souffle) ou « vitesse » (Chant de
  // vitesse pendant SPEED_ORDER_DURATION secondes).
  private ensureSong(preparing = false) {
    if (this.order?.kind === "hasten" && cooldownsDone(this.order.issuer, this.combat.now)) this.order = null;
    const now = this.combat.now;
    // Engagés : alliés (sans compter le Barde) qui ont agi ou été touchés récemment, avec un ennemi en vue (les buffs
    // de la préparation ne comptent pas).
    const engaged =
      !preparing && super.enemies().length > 0
        ? this.allies().filter(
            (a) => a !== this.self && this.distanceTo(a) <= SONG_RANGE && now - a.lastEngagedAt < SONG_SPEED_CALM,
          ).length
        : 0;
    if (engaged >= 2) this.combatSongUntil = now + SONG_COMBAT_LINGER;
    const wanted =
      this.order?.kind === "hasten"
        ? "secondWind"
        : now < this.speedOrderUntil || now >= this.combatSongUntil
          ? "speedSong"
          : "secondWind";
    if (this.self.state.song !== wanted) this.tryUse(wanted);
  }

  // Fin du chant de combat, et de l'ordre « vitesse » (voir ensureSong).
  private combatSongUntil = -Infinity;
  private speedOrderUntil = -Infinity;

  // L'ordre « vitesse » ne dure qu'un instant (le suivi d'office reprend aussitôt) : le Barde retient seulement de
  // chanter la vitesse pendant SPEED_ORDER_DURATION secondes.
  receiveOrder(kind: OrderId, issuer: PlayerRuntime, target: PlayerRuntime | null, automatic = false): OrderReply {
    const reply = super.receiveOrder(kind, issuer, target, automatic);
    if (kind === "speed" && reply === kind) this.speedOrderUntil = this.combat.now + SPEED_ORDER_DURATION;
    return reply;
  }
}

// --- Gardien : protège les lanceurs de sorts attaqués ---

class GardienBot extends BotBrain {
  protected prepare() {
    this.stop();
    const ward = this.chooseWard();
    if (ward) this.ensureGuard(ward);
  }

  protected think() {
    if (this.decides) this.decide(false);
    else this.thinkLegacy();
  }

  protected thinkUrgent() {
    if (this.decides) this.decide(true);
  }

  // Décision par scores (règle botScores) : les priorités de l'ancienne liste deviennent des notes, avec un arbitrage
  // de plus : un ennemi presque mort à quelques mètres passe avant l'ennemi qui ne fait que rôder près du protégé
  // (pas avant celui qui le frappe), et avant sa cible habituelle. Une hésitation ne retarde ni le Rempart ni la
  // Provocation.
  private decide(urgentOnly: boolean) {
    // Pendant la Charge et le Rempart, le Gardien ne peut rien faire d'autre.
    if (this.self.charge || this.self.has("rampart")) return;
    const ward = this.chooseWard();
    const enemies = this.enemies();
    const attacked = !!ward && this.combat.now - ward.lastMeleeHitAt < 3;
    // Réflexes instantanés (le Gardien garde sa cible) : Garde, Interception (à débloquer), Cri de ralliement s'il ne
    // passe pas avant un Rempart à lancer. Chacun lance le global cooldown : ce qui suit attend la réflexion suivante.
    const rampart = this.shouldRampart(ward);
    if (ward) this.ensureGuard(ward);
    if (ward && attacked && this.hpRatio(ward) < 0.4) this.useAside("intercept", ward);
    if (!rampart && this.shouldRally(ward)) this.tryUse("rallyCry");

    const taunted = this.tauntTarget(ward);
    const assisted = this.assistTarget();
    // L'agresseur du protégé, sinon l'ennemi le plus proche de lui.
    const attacker = ward && attacked ? this.world.players.get(ward.lastMeleeAttackerId ?? "") : undefined;
    const striking = attacker?.alive && this.world.visible.has(attacker.id) ? attacker : undefined;
    const prowler = ward && !striking ? this.nearest(enemies.filter((e) => distance(e.state, ward.state) <= 8)) : undefined;
    // Un ennemi presque mort, sans s'éloigner du protégé.
    const finish = this.weakest(enemies.filter((e) => !ward || distance(e.state, ward.state) <= WARD_LEASH), FINISH_HP, MELEE_FINISH_REACH);
    const target = ward ? undefined : this.pickTarget(DAMAGE_PRIORITY);
    // Le protégé est tranquille : Charge sur un lanceur de sorts ennemi, de préférence en pleine incantation.
    const casters = ward ? enemies.filter((e) => isCaster(e) && this.distanceTo(e) >= CHARGE_MIN && !e.has("meleeImmune")) : [];
    const caster = casters.find((e) => e.state.castAbility) ?? this.nearest(casters);
    // Face au Kraken, il tient le boss au contact (sa Provocation le garde sur lui, voir tauntTarget).
    const boss = this.bossEnemy();
    this.choose(
      [
        rampart && { name: "Rempart", score: 90, urgent: true, act: () => this.tryUse("rampart") },
        taunted && { name: "provoque", score: 80, urgent: true, act: () => this.useAside("taunt", taunted) },
        assisted && { name: "assiste son chef", score: 75, act: () => this.engage(assisted) },
        striking && { name: "dégage son protégé", score: 72, act: () => this.engage(striking) },
        finish && { name: "achève un ennemi", score: 65, act: () => this.engage(finish) },
        prowler && { name: "écarte un ennemi de son protégé", score: 60, act: () => this.engage(prowler) },
        boss && { name: "tient le Kraken", score: 55, act: () => this.fight(boss) },
        target && { name: "attaque", score: 50, act: () => this.engage(target) },
        caster && { name: "charge un lanceur de sorts", score: 45, act: () => this.tryCharge(caster) },
        ward && this.distanceTo(ward) > 5 && { name: "rejoint son protégé", score: 30, act: () => this.moveTo(ward.state, 2.5) },
        { name: "suit le plan", score: 10, act: () => this.advance() },
      ],
      urgentOnly,
    );
  }

  // Charge sur une cible lointaine (stun 4 s), sinon corps à corps.
  private engage(target: PlayerRuntime) {
    if (this.distanceTo(target) >= CHARGE_MIN && this.tryCharge(target)) return;
    this.fight(target);
  }

  // Ancienne liste de priorités (règle botScores à 0).
  private thinkLegacy() {
    // Pendant la Charge et le Rempart, le Gardien ne peut rien faire d'autre.
    if (this.self.charge || this.self.has("rampart")) return;
    const ward = this.chooseWard();
    if (ward) this.ensureGuard(ward);

    // Rempart : le groupe est submergé par la mêlée, ou le protégé va mourir sous les coups.
    if (this.shouldRampart(ward) && this.tryUse("rampart")) return;
    // Cri de ralliement : plusieurs alliés pris par des contrôles magiques (instantané, la suite continue).
    if (this.shouldRally(ward)) this.tryUse("rallyCry");

    // Provocation : l'ennemi qui frappe le protégé, ou qui achève un allié (au corps à corps ou par un sort).
    const taunted = this.tauntTarget(ward);
    if (taunted && this.tryUse("taunt", taunted)) return;

    // Assistez-moi : la cible du joueur, en chargeant si elle est loin.
    const assisted = this.assistTarget();
    if (assisted) {
      if (this.distanceTo(assisted) >= CHARGE_MIN && this.tryCharge(assisted)) return;
      return this.fight(assisted);
    }

    if (!ward) {
      const target = this.pickTarget(DAMAGE_PRIORITY);
      if (!target) return this.advance();
      if (this.distanceTo(target) >= CHARGE_MIN && this.tryCharge(target)) return;
      return this.fight(target);
    }

    const attacked = this.combat.now - ward.lastMeleeHitAt < 3;
    // Interception : à débloquer, hors de la barre pour l'instant (tryUse l'ignore alors).
    if (attacked && this.hpRatio(ward) < 0.4) this.tryUse("intercept", ward);

    // L'agresseur du protégé, sinon l'ennemi le plus proche de lui. Loin : Charge (stun 4 s) pour le dégager.
    const attacker = attacked ? this.world.players.get(ward.lastMeleeAttackerId ?? "") : undefined;
    const threat =
      attacker?.alive && this.world.visible.has(attacker.id)
        ? attacker
        : this.nearest(this.enemies().filter((e) => distance(e.state, ward.state) <= 8));
    if (threat && this.distanceTo(threat) >= CHARGE_MIN && this.tryCharge(threat)) return;
    if (threat) return this.fight(threat);

    // Face au Kraken (objectif de l'équipe), il tient le boss au contact.
    const boss = this.bossEnemy();
    if (boss) return this.fight(boss);

    // Le protégé est tranquille : Charge sur un lanceur de sorts ennemi, de préférence en pleine incantation.
    const casters = this.enemies().filter((e) => isCaster(e) && this.distanceTo(e) >= CHARGE_MIN && !e.has("meleeImmune"));
    const caster = casters.find((e) => e.state.castAbility) ?? this.nearest(casters);
    if (caster && this.tryCharge(caster)) return;

    // Rien à signaler : rejoindre le protégé (sa Garde le couvre à 8 m, mais il reste près de lui),
    // puis mener le groupe : le protégé suit le Gardien.
    if (this.distanceTo(ward) > 5) this.moveTo(ward.state, 2.5);
    else this.advance();
  }

  // Au contact : Coup de bouclier (stun), sinon Frappe handicapante dans le dos, sinon Coup puissant.
  // Une technique déjà en attente n'est pas remplacée, sauf un Coup puissant par le Coup de bouclier (le stun dégage
  // le lanceur protégé ; le Coup puissant reviendra au coup suivant).
  private fight(target: PlayerRuntime) {
    this.meleeAttack(target);
    const queued = this.self.state.queuedAbility;
    if (this.distanceTo(target) > MELEE_RANGE || (queued && queued !== "powerStrike")) return;
    if (!target.has("stun") && !target.has("immuneStun") && this.tryUse("shieldBash", target)) return;
    if (queued) return;
    const behind = positionRelativeTo(target.state, this.self.state) === "back";
    if (behind && !target.has("snare") && this.tryUse("cripplingStrike", target)) return;
    this.tryUse("powerStrike", target);
  }

  // Ennemi à provoquer : celui qui frappe le protégé, ou celui qui frappe (ou vise d'un sort) un allié à moins de
  // la moitié de sa vie.
  private tauntTarget(ward: PlayerRuntime | undefined): PlayerRuntime | undefined {
    if (!this.isReady("taunt")) return undefined;
    const enemies = this.enemies();
    // Le Kraken qui vise un autre que lui : la Provocation le ramène sur le Gardien.
    const boss = this.bossEnemy();
    // (Pas s'il vise déjà un autre Gardien : on ne se le dispute pas.)
    const aimed = boss?.targetId ? this.world.players.get(boss.targetId) : undefined;
    if (boss && aimed && aimed !== this.self && aimed.classDef.id !== "gardien" && this.distanceTo(boss) <= spellRange(getAbility("taunt")!, false)) return boss;
    const recent = (p: PlayerRuntime) => this.combat.now - p.lastMeleeHitAt < 2;
    if (ward && recent(ward)) {
      const attacker = enemies.find((e) => e.id === ward.lastMeleeAttackerId);
      if (attacker && !attacker.has("taunted")) return attacker;
    }
    // Une mêlée qui frappe un lanceur de sorts allié : la Provocation lui fait perdre la moitié de ses dégâts sur lui.
    for (const ally of this.allies()) {
      if (ally === this.self || !isCaster(ally) || !recent(ally)) continue;
      const hitter = enemies.find((e) => e.id === ally.lastMeleeAttackerId);
      if (hitter && !hitter.has("taunted")) return hitter;
    }
    const wounded = this.otherAllies().filter((a) => this.hpRatio(a) < 0.5);
    for (const ally of wounded) {
      const hitter = recent(ally) ? enemies.find((e) => e.id === ally.lastMeleeAttackerId) : undefined;
      const caster = enemies.find((e) => e.state.castAbility && e.castTargetId === ally.id);
      const enemy = hitter ?? caster;
      if (enemy && !enemy.has("taunted")) return enemy;
    }
    return undefined;
  }

  // Au moins deux alliés à portée du cri sous un contrôle magique, ou le Gardien lui-même, ou son protégé.
  private shouldRally(ward: PlayerRuntime | undefined): boolean {
    if (!this.isReady("rallyCry")) return false;
    const controlled = (p: PlayerRuntime) => p.effects.some((e) => e.magic && RALLY_CONTROLS.includes(e.kind));
    const near = this.allies().filter((a) => this.distanceTo(a) <= RALLY_RADIUS);
    const count = near.filter(controlled).length;
    return count >= 2 || controlled(this.self) || (!!ward && near.includes(ward) && controlled(ward));
  }

  // Au moins trois ennemis de mêlée au contact du groupe (alliés à 30 m), ou le protégé sous 30 % sous les coups.
  private shouldRampart(ward: PlayerRuntime | undefined): boolean {
    if (!this.isReady("rampart")) return false;
    const group = this.allies().filter((a) => this.distanceTo(a) <= RAMPART_RADIUS);
    const attackers = this.enemies().filter(
      (e) => isMelee(e) && group.some((a) => distance(e.state, a.state) <= MELEE_RANGE + 1),
    );
    if (attackers.length >= 3) return true;
    return !!ward && group.includes(ward) && this.hpRatio(ward) < 0.3 && this.combat.now - ward.lastMeleeHitAt < 2;
  }

  // Assistez-moi : le Gardien n'obéit que GARDIEN_ASSIST_DURATION secondes (il retourne ensuite protéger).
  protected orderDuration(kind: OrderId): number {
    return kind === "assist" ? GARDIEN_ASSIST_DURATION : Infinity;
  }

  // Charge, sauf sur une cible sous Rempart (insensible à la mêlée : ni dégâts ni stun).
  private tryCharge(target: PlayerRuntime): boolean {
    return !target.has("meleeImmune") && this.tryUse("charge", target);
  }

  // Le joueur qui a demandé sa protection ; sinon le lanceur de sorts allié attaqué le plus récemment, sinon le plus
  // proche. Le protégé reste le même tant qu'il est vivant, à moins de 20 m, et attaqué (ou qu'aucun autre ne l'est) : changer
  // de protégé à chaque coup reçu par un autre lanceur faisait reposer la Garde sans arrêt
  // (décidé le 2026-11-21).
  private chooseWard(): PlayerRuntime | undefined {
    if (this.order?.kind === "protect") return this.order.issuer;
    // Un lanceur de son groupe (contrôle de zones : même point à tenir).
    const casters = this.groupAllies().filter((a) => isCaster(a));
    const isAttacked = (c: PlayerRuntime) => this.combat.now - c.lastMeleeHitAt < 3;
    const attacked = casters.filter(isAttacked).sort((a, b) => b.lastMeleeHitAt - a.lastMeleeHitAt);
    const current = casters.find((c) => c.id === this.wardId);
    if (current && this.distanceTo(current) <= 20 && (isAttacked(current) || attacked.length === 0)) return current;
    const ward = attacked[0] ?? this.nearest(casters);
    this.wardId = ward?.id ?? null;
    return ward;
  }

  // The ward chosen last (kept while it is attacked, see chooseWard).
  private wardId: string | null = null;

  // Guard (a zone around the Guardian since 2026-12-20): raised when the ward, within the zone, is struck in the melee.
  private ensureGuard(ward: PlayerRuntime) {
    if (this.self.has("guardZone") || this.combat.now - ward.lastMeleeHitAt > GUARD_STRUCK) return;
    if (this.distanceTo(ward) <= GUARD_RADIUS) this.tryUse("guard");
  }
}
