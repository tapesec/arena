// Ciblage des compétences : cible choisie, raison d'un refus, centre et personnages touchés d'une zone d'effet. Ne lit
// que la liste des joueurs.

import {
  resistsChange,
  distance,
  inGuardCone,
  ignoresLineOfSight,
  isFacing,
  isMagic,
  isOffensive,
  positionRelativeTo,
  revivesInArea,
  spellRange,
  type AbilityDef,
  type GameErrorCode,
  type Position,
} from "@arena/shared";
import { isPlanted, type ActiveEffect, type PlayerRuntime } from "../PlayerRuntime";

// Nothing cuts the sight from one to the other (see CombatSystem.sees).
export type Sight = (from: Position, to: Position) => boolean;

// The bleeds of this source on the target (one effect, its value: how many).
export function bleedOf(source: PlayerRuntime, target: PlayerRuntime): ActiveEffect | undefined {
  return target.effects.find((e) => e.kind === "bleeding" && e.sourceId === source.id);
}

// The mark of this Nightrunner on the target.
export function contractOf(source: PlayerRuntime, target: PlayerRuntime): ActiveEffect | undefined {
  return target.effects.find((e) => e.kind === "contract" && e.sourceId === source.id);
}

// Équipes opposées.
export function areEnemies(a: PlayerRuntime, b: PlayerRuntime): boolean {
  return a.state.team !== b.state.team;
}

// The Dusk Blade scattered into bats: nothing hostile reaches her (her bleeds go on).
export function untouchable(source: PlayerRuntime, target: PlayerRuntime): boolean {
  return areEnemies(source, target) && target.has("batSwarm");
}

// Détermine la cible de la compétence selon son type.
export function pickTarget(players: ReadonlyMap<string, PlayerRuntime>, caster: PlayerRuntime, ability: AbilityDef): string | null {
  if (ability.target === "self" || ability.target === "enemiesAround") return caster.id;
  const current = caster.targetId ? players.get(caster.targetId) : undefined;
  if (ability.target === "deadAnyone") {
    // The dead one targeted, else the nearest. (None: the caster, which is refused.)
    const dead = (p: PlayerRuntime) => !p.alive && !p.owner;
    if (current && dead(current)) return current.id;
    const near = (p: PlayerRuntime) => distance(p.state, caster.state);
    return [...players.values()].filter(dead).sort((a, b) => near(a) - near(b))[0]?.id ?? caster.id;
  }
  if (ability.target === "ally") {
    // Sans allié vivant ciblé, un soin ou un buff s'applique au lanceur.
    return current?.alive && !areEnemies(caster, current) && !isPlanted(current) ? current.id : caster.id;
  }
  return current?.id ?? null;
}

// Retourne la raison du refus à envoyer au joueur, ou null si la cible convient.
export function validateTarget(players: ReadonlyMap<string, PlayerRuntime>, caster: PlayerRuntime, ability: AbilityDef, targetId: string, sees: Sight): GameErrorCode | null {
  const target = players.get(targetId);
  if (!target) return "targetNotFound";
  // Intervention divine : il faut au moins un allié mort dans la zone.
  if (revivesInArea(ability) && affectedBy(players, caster, ability, targetId, sees).length === 0) {
    return "noDeadAllyInRange";
  }
  if (ability.target === "self" || ability.target === "enemiesAround") return null;

  const enemy = areEnemies(caster, target);
  if (ability.target === "enemy" && !enemy) return "notHostile";
  const anyone = ability.target === "otherAnyone" || ability.target === "deadAnyone";
  if (ability.target !== "enemy" && !anyone && enemy) return "hostile";
  if (untouchable(caster, target)) return "scattered";
  if (ability.target === "otherAlly" && (target === caster || isPlanted(target))) return "needOtherAlly";
  if (ability.target === "otherAnyone" && target === caster) return "noTarget";
  if (ability.target === "deadAnyone") {
    if (target.alive || target.owner) return "noDead";
  } else if (ability.target === "deadAlly") {
    if (target.alive) return "targetNotDead";
  } else if (!target.alive) {
    return "targetDead";
  }
  if (resistsChange(ability, target.state.classId)) return "summoned";

  if (target !== caster) {
    // Near sight : la portée des sorts du lanceur est réduite (une incantation finit donc hors de portée).
    const reduced = isMagic(ability) && caster.has("nearSight");
    const range = spellRange(ability, caster.has("nearSight"));
    if (distance(caster.state, target.state) > range) return reduced ? "outOfRangeNearSight" : "outOfRange";
    if (ability.minRange && distance(caster.state, target.state) < ability.minRange) return "tooClose";
    if (!sees(caster.state, target.state)) return "noLineOfSight";
  }
  if (ability.needsBleed && !bleedOf(caster, target)) return "needBleed";
  if (isOffensive(ability) && !isFacing(caster.state, target.state)) return "notFacing";
  if (ability.position && positionRelativeTo(target.state, caster.state) !== ability.position) {
    return ability.position === "back" ? "needBack" : "needSide";
  }
  return null;
}

// Centre d'une zone d'effet : la cible pour une compétence visant un ennemi, le lanceur sinon.
export function areaCenter(players: ReadonlyMap<string, PlayerRuntime>, caster: PlayerRuntime, ability: AbilityDef, targetId: string): PlayerRuntime {
  return ability.target === "enemy" ? (players.get(targetId) ?? caster) : caster;
}

// Cible unique, ou tous les personnages concernés dans la zone d'effet.
export function affectedBy(players: ReadonlyMap<string, PlayerRuntime>, caster: PlayerRuntime, ability: AbilityDef, targetId: string, sees: Sight): PlayerRuntime[] {
  const target = players.get(targetId);
  if (!target) return [];
  if (!ability.radius) return [target];

  const offensive = isOffensive(ability);
  // Une compétence qui ressuscite (Intervention divine) touche les alliés morts de la zone.
  const revives = revivesInArea(ability);
  const center = areaCenter(players, caster, ability, targetId);
  // Une déflagration autour du lanceur touche tout ce qui est dans le rayon, obstacles compris ; de même, le Soin de
  // groupe soigne et l'Intervention divine relève tous les alliés de la zone, même derrière un obstacle.
  const throughWalls = ignoresLineOfSight(ability);
  return [...players.values()].filter(
    (p) =>
      p.alive !== revives &&
      areEnemies(caster, p) === offensive &&
      !(offensive && untouchable(caster, p)) &&
      distance(center.state, p.state) <= ability.radius! &&
      (!ability.cone || inGuardCone(caster.state, { angle: ability.cone, length: ability.radius! }, p.state)) &&
      (throughWalls || sees(center.state, p.state)),
  );
}
