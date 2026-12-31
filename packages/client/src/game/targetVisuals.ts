import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { boomerangOf, CLASSES, classCatalogue, getAbility, haloOf, strikesOf, type AbilityDef, type CombatEvent, type EffectKind } from "@arena/shared";
import { momentLength, statusKindsOf, tuningOf, zoneCenterIsTarget, type AbilityAnimation, type AnimationTuning } from "./abilityAnimations";
import { AbilityEffectPlayer, effectPosition, type Scenery } from "./abilityEffects";
import { projectileDirection, projectilePosition } from "./projectilePaths";
import type { ParticleFactory } from "./particles";
import type { PlayerVisual } from "./PlayerVisual";
import { flightTime, isProjectile, launchDelay, projectileDelay } from "./spellFx";
import { isMeleeBlow } from "./commonSounds";

// Ce que subissent les cibles d'une compétence, réglé sur animation-lab.html (voir AbilityAnimation) :
// - à l'impact (arrivée du projectile, sinon départ du sort), une réaction et des effets sur chaque cible touchée ;
// - tant que dure l'état laissé par la compétence (mez, root, buff…), des effets sur la cible ;
// - sur une zone d'effet, des effets posés une seule fois en son centre.

// What it does on its target shows as each of its blows lands, not at the cast: several strikes, a spell that flies.
// (Or a blow with a run-up, that may be lost too.)
const landsLater = (ability: AbilityDef | undefined) => !!strikesOf(ability) || !!ability?.bolt || !!boomerangOf(ability) || (!!ability?.release && !!ability.meleeStrike);
// Événements qui montrent qu'une compétence de zone a atteint un joueur.
const LANDED = new Set<CombatEvent["kind"]>(["damage", "heal", "cc", "buff", "debuff", "cleanse", "resurrect", "taunt", "absorbed", "blocked"]);
// Événements qui montrent qu'une compétence à cible unique a manqué sa cible : l'impact annoncé n'a pas lieu (une
// attaque de mêlée bloquée est annulée en entier, comme une esquive : ni effets ni son d'impact).
const MISSED = new Set<CombatEvent["kind"]>(["evaded", "parried", "immune", "absorbed", "blocked", "missed"]);
// Un impact peut encore être annulé tant qu'il n'a pas commencé, ou à peine (compétence instantanée : l'issue
// arrive juste après le départ du sort).
const CANCEL_GRACE = 0.05;
// Two outcomes of one strike (shield broken, then the damage left) come within this time; shorter than the time
// between two strikes.
const SAME_STRIKE = 0.2;

// Temps (secondes) pendant lequel les joueurs atteints par une compétence de zone sont rattachés à son lancement :
// le serveur envoie ses effets juste après elle.
const AREA_WINDOW = 0.3;

interface Impact {
  targetId: string;
  // Camp of the caster's character when the ability landed (picks the effects kept to one camp).
  camp: number | undefined;
  // One strike of several (Smite): who dealt it, and whether it has just broken a Divine Shield (the damage left
  // comes as a second outcome of the same strike).
  strike?: { sourceId: string; brokeShield: boolean };
  abilityId: string;
  entry: AbilityAnimation;
  // Temps depuis l'impact (négatif tant que le projectile vole).
  age: number;
  length: number;
  reacted: boolean;
  // Sounds muted: the blow killed its target, which has its own sound (GameAudio).
  silent?: boolean;
  player: AbilityEffectPlayer;
}

// Projectile réglé en vol : parti de from (relevé au départ du sort), il suit sa cible.
interface Flight {
  casterId: string;
  casterTeam: number | undefined;
  casterCamp: number | undefined;
  targetId: string;
  entry: AbilityAnimation;
  age: number;
  duration: number;
  from: Vector3;
  yaw: number;
  seed: number;
  at: Vector3;
  aim: Vector3;
  player: AbilityEffectPlayer;
}

interface Zone {
  abilityId: string;
  casterId: string;
  // Camp du lanceur, relevé au lancement (il peut ensuite sortir du champ de vision).
  casterTeam: number | undefined;
  casterCamp: number | undefined;
  entry: AbilityAnimation;
  age: number;
  length: number;
  // Joueur au centre de la zone (la cible d'un sort offensif, sinon le lanceur) : le centre est relevé à l'impact.
  centerId: string;
  yaw: number;
  radius: number;
  center: Vector3 | null;
  player: AbilityEffectPlayer;
}

interface StatusRun {
  abilityId: string;
  // Camp of the caster's character when the status began.
  camp: number | undefined;
  entry: AbilityAnimation | undefined;
  age: number;
  player: AbilityEffectPlayer;
}

interface AreaCast {
  casterId: string;
  // Camp of the caster's character at the cast.
  camp: number | undefined;
  abilityId: string;
  kinds: string[];
  age: number;
  delay: number;
  hit: Set<string>;
}

export class TargetVisuals {
  private impacts: Impact[] = [];
  private zones: Zone[] = [];
  private flights: Flight[] = [];
  private localTeam: number | null = null;
  // Camp of the caster's character at the last cast of an ability with several strikes ("caster:ability").
  private strikeCamps = new Map<string, number | undefined>();
  private areaCasts: AreaCast[] = [];
  // États en cours sur chaque joueur : type d'état → compétence d'origine et ses effets.
  private statuses = new Map<string, Map<string, StatusRun>>();
  // Dernière position de chaque joueur, et depuis combien de temps il est immobile (effets « seulement en
  // mouvement »).
  private lastPositions = new Map<string, { x: number; z: number; still: number }>();
  // Dernière compétence (et son auteur) qui a atteint chaque joueur, pour chaque type d'état qu'elle laisse.
  private origins = new Map<string, Map<string, { abilityId: string; source: string }>>();

  constructor(
    private particles: ParticleFactory,
    private tuning: AnimationTuning,
    private scenery: Scenery = { marks: null, objects: null },
  ) {}

  // La réaction d'un coup reçu est celle réglée pour l'impact de la compétence (le jeu ne joue pas la sienne).
  handlesReaction(targetId: string, abilityId: string): boolean {
    return this.impacts.some((impact) => impact.targetId === targetId && sameAbility(impact.abilityId, abilityId) && !!impact.entry.impact?.reaction);
  }

  // Les effets de l'état en cours sur ce joueur sont réglés (ils remplacent les particules d'état du code).
  hasTunedStatus(playerId: string, kind: string): boolean {
    return this.statuses.get(playerId)?.get(kind)?.entry?.status !== undefined;
  }

  // Une compétence part (fin d'incantation, ou compétence instantanée).
  onAbility(casterId: string, abilityId: string, targetId: string, players: Map<string, PlayerVisual>) {
    const ability = getAbility(abilityId);
    const entry = tuningOf(this.tuning, abilityId);
    // Un sort lancé sur soi (soin) n'a pas de trajet.
    const projectile = isProjectile(abilityId) && !!targetId && targetId !== casterId;
    const from = players.get(casterId)?.root.position;
    const to = players.get(targetId)?.root.position;
    const gap = from && to ? Math.hypot(from.x - to.x, from.z - to.z) : 0;
    const delay = projectile ? projectileDelay(abilityId, gap) : 0;
    if (projectile && entry?.projectile?.enabled && targetId) this.launch(casterId, targetId, entry, players, launchDelay(abilityId), flightTime(abilityId, gap));
    // Compétence à cible unique (ou impact de la Charge, qui n'est pas une compétence de la barre).
    // A halo left where the caster stands (Step of Light): a zone of its own, placed now, before the caster moves.
    const halo = haloOf(ability);
    const leaver = halo && entry?.zone?.length ? players.get(casterId) : undefined;
    if (halo && leaver) {
      this.zones.push({
        abilityId,
        casterId,
        casterTeam: leaver.state.team,
        casterCamp: leaver.camp,
        entry: entry!,
        age: 0,
        length: momentLength(entry!.zone!),
        centerId: casterId,
        yaw: yawOf(leaver.root),
        radius: halo.radius,
        center: leaver.root.getAbsolutePosition().clone(),
        player: new AbilityEffectPlayer(this.particles, this.scenery),
      });
    }
    if (!ability?.radius) {
      // Several strikes, or a spell that really flies (and may be lost): the impact is played by each strike that lands
      // (onCombat), not at the cast.
      const strikes = landsLater(ability);
      if (strikes) this.strikeCamps.set(`${casterId}:${abilityId}`, players.get(casterId)?.camp);
      this.reached(targetId || casterId, casterId, abilityId, strikes ? undefined : entry, delay, players.get(casterId)?.camp);
      return;
    }
    this.areaCasts.push({ casterId, camp: players.get(casterId)?.camp, abilityId, kinds: statusKindsOf(abilityId), age: 0, delay, hit: new Set() });
    if (entry?.zone?.length) {
      const caster = players.get(casterId);
      this.zones.push({
        abilityId,
        casterId,
        casterTeam: caster?.state.team,
        casterCamp: caster?.camp,
        entry,
        age: -delay,
        length: momentLength(entry.zone),
        centerId: zoneCenterIsTarget(abilityId) && targetId ? targetId : casterId,
        yaw: caster ? yawOf(caster.root) : 0,
        radius: ability.radius,
        center: null,
        player: new AbilityEffectPlayer(this.particles, this.scenery),
      });
    }
  }

  // Issue d'une compétence sur un joueur : atteint par une compétence de zone, ou manqué par une compétence à cible
  // unique.
  onCombat(event: CombatEvent) {
    // A melee blow that kills plays its own sound (GameAudio) in place of its tuned impact sounds. Its impact has not
    // started yet: the outcome comes right after the ability, before the next frame.
    if (event.kind === "damage" && event.killed && isMeleeBlow(event)) {
      for (const impact of this.impacts) {
        if (impact.targetId === event.targetId && sameAbility(impact.abilityId, event.abilityId) && !impact.reacted) impact.silent = true;
      }
    }
    // One strike of several landed (damage, or taken by a Divine Shield or a Bubble): its own impact, on whoever takes it (the
    // caster, for a reflected strike).
    const shielded = event.kind === "absorbed" && !!event.detail;
    if ((event.kind === "damage" || shielded) && !event.dot && landsLater(getAbility(event.abilityId))) {
      const camp = this.strikeCamps.get(`${event.sourceId}:${event.abilityId}`) ?? this.strikeCamps.get(`${event.targetId}:${event.abilityId}`);
      // A strike that breaks a shield sends two outcomes (absorbed, then the damage left): one impact only.
      const same = (impact: Impact) => impact.targetId === event.targetId && impact.abilityId === event.abilityId && impact.strike?.sourceId === event.sourceId;
      const broke = event.kind === "damage" ? this.impacts.find((impact) => same(impact) && impact.strike!.brokeShield && impact.age < SAME_STRIKE) : undefined;
      if (broke) {
        broke.strike!.brokeShield = false;
        return;
      }
      const before = this.impacts.length;
      this.reached(event.targetId, event.sourceId, event.abilityId, tuningOf(this.tuning, event.abilityId), 0, camp);
      // The impact just started, if the ability has one.
      if (this.impacts.length > before) this.impacts[before].strike = { sourceId: event.sourceId, brokeShield: !!event.detail?.endsWith("Broken") };
      return;
    }
    // A shield taking damage is not a miss: the ability's other effects still land.
    if (event.kind === "absorbed" && event.detail) return;
    if (MISSED.has(event.kind)) {
      this.missed(event.targetId, event.sourceId, event.abilityId);
      return;
    }
    if (!LANDED.has(event.kind)) return;
    const cast = this.areaCasts.find((c) => c.casterId === event.sourceId && c.abilityId === event.abilityId);
    if (!cast || cast.hit.has(event.targetId)) return;
    cast.hit.add(event.targetId);
    this.reached(event.targetId, event.sourceId, event.abilityId, tuningOf(this.tuning, event.abilityId), cast.delay - cast.age, cast.camp);
  }

  // L'impact annoncé n'a pas lieu, et la compétence n'a pas posé ses états.
  private missed(targetId: string, source: string, abilityId: string) {
    this.impacts = this.impacts.filter((impact) => {
      if (impact.targetId !== targetId || !sameAbility(impact.abilityId, abilityId) || impact.age > CANCEL_GRACE) return true;
      impact.player.stopAll();
      return false;
    });
    const origins = this.origins.get(targetId);
    for (const [kind, origin] of origins ?? []) {
      if (origin.source === source && sameAbility(origin.abilityId, abilityId)) origins!.delete(kind);
    }
  }

  // localTeam : camp du joueur (effets « couleur du camp »).
  update(dt: number, players: Map<string, PlayerVisual>, localTeam: number | null = null) {
    this.localTeam = localTeam;
    for (const cast of this.areaCasts) cast.age += dt;
    this.areaCasts = this.areaCasts.filter((cast) => cast.age <= AREA_WINDOW);
    for (const id of this.origins.keys()) if (!players.has(id)) this.origins.delete(id);
    this.updateStatuses(dt, players);
    this.impacts = this.impacts.filter((impact) => this.updateImpact(impact, dt, players));
    this.zones = this.zones.filter((zone) => this.updateZone(zone, dt, players));
    this.flights = this.flights.filter((flight) => this.updateFlight(flight, dt, players));
  }

  dispose() {
    for (const impact of this.impacts) impact.player.stopAll();
    for (const zone of this.zones) zone.player.stopAll();
    for (const flight of this.flights) flight.player.stopAll();
    this.flights = [];
    for (const runs of this.statuses.values()) for (const run of runs.values()) run.player.stopAll();
    this.impacts = [];
    this.zones = [];
    this.areaCasts = [];
    this.statuses.clear();
    this.origins.clear();
    this.strikeCamps.clear();
  }

  // Le joueur est dans le camp du joueur local (inconnu : undefined, la couleur du camp n'est pas appliquée).
  private ally(player: PlayerVisual | undefined): boolean | undefined {
    return this.allyTeam(player?.state.team);
  }

  private allyTeam(team: number | undefined): boolean | undefined {
    if (team === undefined || this.localTeam === null) return undefined;
    return team === this.localTeam;
  }

  // Départ d'un projectile réglé, du point de départ du lanceur.
  // wait: seconds before the projectile leaves (a thrown weapon waits for the end of the gesture); duration: its flight.
  private launch(casterId: string, targetId: string, entry: AbilityAnimation, players: Map<string, PlayerVisual>, wait: number, duration: number) {
    const caster = players.get(casterId);
    const projectile = entry.projectile!;
    const from = new Vector3();
    if (caster?.character) {
      effectPosition(caster.character, { recipe: "", start: 0, end: 0, anchor: projectile.from, offset: projectile.fromOffset }, 0, from);
    } else if (caster) from.copyFrom(caster.root.getAbsolutePosition()).y += BODY_HEIGHT;
    else return;
    this.flights.push({
      casterId,
      casterTeam: caster.state.team,
      casterCamp: caster.camp,
      targetId,
      entry,
      age: -wait,
      duration,
      from,
      yaw: yawOf(caster.root),
      seed: Math.random() * 1000,
      at: from.clone(),
      aim: new Vector3(0, 0, 1),
      player: new AbilityEffectPlayer(this.particles, this.scenery),
    });
  }

  // false : le projectile est arrivé (ou sa cible a disparu).
  private updateFlight(flight: Flight, dt: number, players: Map<string, PlayerVisual>): boolean {
    flight.age += dt;
    // Not left yet (a thrown weapon waits for the end of the gesture).
    if (flight.age < 0) return true;
    const target = players.get(flight.targetId);
    const projectile = flight.entry.projectile!;
    if (!target || flight.age >= flight.duration) {
      flight.player.stopAll();
      return false;
    }
    const to = new Vector3();
    if (target.character) effectPosition(target.character, { recipe: "", start: 0, end: 0, anchor: projectile.to, offset: [0, 0, 0] }, 0, to);
    else to.copyFrom(target.root.getAbsolutePosition()).y += BODY_HEIGHT;
    const t = flight.age / flight.duration;
    projectilePosition(projectile, flight.from, to, t, flight.seed, flight.at);
    projectileDirection(projectile, flight.from, to, t, flight.seed, flight.aim);
    flight.player.updateTracks(null, [
      {
        id: "projectile",
        effects: projectile.effects,
        time: flight.age,
        point: { center: flight.at, yaw: flight.yaw, aim: projectile.align ? flight.aim : null },
        ally: this.allyTeam(flight.casterTeam),
        camp: flight.casterCamp,
      },
    ]);
    return true;
  }

  // La compétence atteint un joueur (delay : temps avant l'impact) : on retient d'où viennent ses états, et on
  // lance ce qu'il subit à l'impact.
  private reached(targetId: string, source: string, abilityId: string, entry: AbilityAnimation | undefined, delay: number, camp?: number) {
    let origins = this.origins.get(targetId);
    if (!origins) this.origins.set(targetId, (origins = new Map()));
    for (const kind of statusKindsOf(abilityId)) origins.set(kind, { abilityId, source });
    if (!entry?.impact) return;
    this.impacts.push({
      targetId,
      camp,
      abilityId,
      entry,
      age: -Math.max(0, delay),
      length: momentLength(entry.impact.effects, entry.impact.reaction),
      reacted: false,
      player: new AbilityEffectPlayer(this.particles, this.scenery),
    });
  }

  // false : l'impact est fini.
  private updateImpact(impact: Impact, dt: number, players: Map<string, PlayerVisual>): boolean {
    impact.age += dt;
    const target = players.get(impact.targetId);
    // Une cible tuée par le coup garde ses effets d'impact (sans réaction : elle tombe).
    if (!target || impact.age > impact.length) {
      impact.player.stopAll();
      return false;
    }
    if (impact.age < 0) return true;
    const reaction = impact.entry.impact?.reaction;
    if (!impact.reacted && reaction && target.isAlive) target.playTunedReaction(reaction, !!impact.strike);
    impact.reacted = true;
    impact.player.updateTracks(target.character, [
      { id: impact.abilityId, effects: impact.entry.impact?.effects ?? [], time: impact.age, ally: this.ally(target), silent: impact.silent, camp: impact.camp },
    ]);
    return true;
  }

  private updateZone(zone: Zone, dt: number, players: Map<string, PlayerVisual>): boolean {
    zone.age += dt;
    if (zone.age < 0) return true;
    if (!zone.center) {
      const anchor = players.get(zone.centerId);
      if (!anchor) return false;
      zone.center = anchor.root.getAbsolutePosition().clone();
    }
    if (zone.age > zone.length) {
      zone.player.stopAll();
      return false;
    }
    zone.player.updateTracks(null, [
      {
        id: zone.abilityId,
        effects: zone.entry.zone ?? [],
        time: zone.age,
        zone: { center: zone.center, yaw: zone.yaw, radius: zone.radius },
        ally: this.allyTeam(zone.casterTeam),
        camp: zone.casterCamp,
      },
    ]);
    return true;
  }

  // Effets réglés pour chaque état en cours, d'après la compétence qui l'a posé.
  private updateStatuses(dt: number, players: Map<string, PlayerVisual>) {
    for (const [id, runs] of this.statuses) {
      const player = players.get(id);
      for (const [kind, run] of runs) {
        if (player?.isAlive && player.hasEffect(kind as EffectKind)) continue;
        run.player.stopAll();
        runs.delete(kind);
      }
      if (!runs.size) this.statuses.delete(id);
    }
    for (const id of this.lastPositions.keys()) if (!players.has(id)) this.lastPositions.delete(id);
    for (const [id, player] of players) {
      const position = player.root.position;
      const last = this.lastPositions.get(id);
      const fast = !!last && dt > 0 && Math.hypot(position.x - last.x, position.z - last.z) / dt > MOVING_SPEED;
      // Un arrêt très bref (demi-tour) ne coupe pas les effets : il faut rester immobile un moment.
      const still = fast ? 0 : (last?.still ?? STILL_DELAY) + dt;
      const moving = still < STILL_DELAY;
      this.lastPositions.set(id, { x: position.x, z: position.z, still });
      if (!player.isAlive) continue;
      // Un même type d'état peut être là plusieurs fois (Renouveaux de lanceurs différents) : son suivi, rangé par
      // type, n'avance qu'une fois par image.
      const seen = new Set<string>();
      for (const effect of player.state.effects) {
        if (seen.has(effect.kind)) continue;
        seen.add(effect.kind);
        let runs = this.statuses.get(id);
        let run = runs?.get(effect.kind);
        if (!run) {
          this.noticeAreaStatus(id, effect.kind, effect.source);
          const abilityId = this.originOf(id, effect.kind, effect.source, players);
          run = { abilityId, camp: players.get(effect.source)?.camp, entry: abilityId ? tuningOf(this.tuning, abilityId) : undefined, age: 0, player: new AbilityEffectPlayer(this.particles, this.scenery) };
          if (!runs) this.statuses.set(id, (runs = new Map()));
          runs.set(effect.kind, run);
        } else run.age += dt;
        if (run.entry?.status?.length) {
          run.player.updateTracks(player.character, [
            { id: `${effect.kind}:${run.abilityId}`, effects: run.entry.status, time: run.age, ally: this.ally(player), moving, camp: run.camp },
          ]);
        }
      }
    }
  }

  // Un état qui apparaît sur un joueur pendant une compétence de zone de son auteur, sans autre événement
  // (Cri de ralliement) : le joueur a été atteint.
  private noticeAreaStatus(targetId: string, kind: string, source: string) {
    const cast = this.areaCasts.find((c) => c.casterId === source && c.kinds.includes(kind) && !c.hit.has(targetId));
    if (!cast) return;
    cast.hit.add(targetId);
    this.reached(targetId, source, cast.abilityId, tuningOf(this.tuning, cast.abilityId), cast.delay - cast.age, cast.camp);
  }

  // Compétence qui a posé un état : la dernière qui a atteint le joueur avec ce type d'état, sinon celle de la
  // classe de l'auteur qui le pose.
  private originOf(targetId: string, kind: string, source: string, players: Map<string, PlayerVisual>): string {
    const known = this.origins.get(targetId)?.get(kind);
    if (known && known.source === source) return known.abilityId;
    const classId = players.get(source)?.state.classId;
    // The whole catalogue: the author may have put any of it on their bar.
    const candidates = classId && CLASSES[classId] ? classCatalogue(CLASSES[classId]) : [];
    return candidates.find((id) => statusKindsOf(id).includes(kind)) ?? "";
  }
}

// Vitesse (m/s) au-delà de laquelle un joueur se déplace (pas un simple ajustement de position).
const MOVING_SPEED = 0.5;
// Temps (secondes) d'immobilité avant d'arrêter les effets « seulement en mouvement ».
const STILL_DELAY = 0.2;

// Hauteur du milieu du corps, pour un personnage pas encore chargé.
const BODY_HEIGHT = 1.1;

// Orientation d'un personnage autour de la verticale (radians).
function yawOf(node: TransformNode): number {
  return node.rotationQuaternion ? node.rotationQuaternion.toEulerAngles().y : node.rotation.y;
}

// L'impact de la Charge (chargeImpact) arrive avec des événements de combat de la Charge.
function sameAbility(impactId: string, eventId: string): boolean {
  return impactId === eventId || (impactId === "chargeImpact" && eventId === "charge");
}
