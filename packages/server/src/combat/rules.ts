// Règles de combat pures, sans état du système : recharges hâtées, facteurs de buff, combo, partage des soins,
// atténuation des zones.

import {
  DEXTERITY_FACTOR,
  SECOND_WIND_COOLDOWN_SPEED,
  STRENGTH_BUFF_BONUS,
  distance,
  type AbilityDef,
  type AbilityEffect,
  type GameErrorCode,
} from "@arena/shared";
import type { PlayerRuntime } from "../PlayerRuntime";

// Song of Second Wind of a Bard nearby: the running cooldowns of the player end sooner (they run
// SECOND_WIND_COOLDOWN_SPEED faster). Returns true when a cooldown changed (the player's bar is to be told).
export function hastenCooldowns(player: PlayerRuntime, now: number, dt: number): boolean {
  if (!player.has("secondWind")) return false;
  let changed = false;
  for (const [id, readyAt] of player.cooldowns) {
    if (readyAt <= now) continue;
    player.cooldowns.set(id, Math.max(now, readyAt - dt * SECOND_WIND_COOLDOWN_SPEED));
    changed = true;
  }
  return changed;
}

export function stopsSong(caster: PlayerRuntime, ability: AbilityDef): boolean {
  return caster.state.song === ability.id && isSong(ability);
}

export function dexterityFactor(player: PlayerRuntime): number {
  return player.has("buffDexterity") ? DEXTERITY_FACTOR : 1;
}

// Bonus du buff de puissance, sur les dégâts comme sur les soins du lanceur.
export function powerFactor(source: PlayerRuntime): number {
  return source.has("buffStrength") ? 1 + STRENGTH_BUFF_BONUS : 1;
}

// Combo : la technique d'ouverture (opener) doit avoir porté sur la même cible au coup d'arme précédent.
export function comboError(ability: AbilityDef, opener: string, openerTargetId: string, targetId: string): GameErrorCode | null {
  if (!ability.after || (opener === ability.after && openerTargetId === targetId)) return null;
  return "combo";
}

// Soin réparti (Soin de groupe) : le total, augmenté par le buff de puissance, est partagé au prorata des points de
// vie qui manquent à chacun ; personne n'en reçoit plus qu'il ne lui en manque, le surplus est perdu.
export function splitHealShares(caster: PlayerRuntime, amount: number, targets: PlayerRuntime[]): Map<string, number> {
  const shares = new Map<string, number>();
  const total = amount * powerFactor(caster);
  const missing = targets.map((p) => Math.max(0, p.state.maxHp - p.state.hp));
  const totalMissing = missing.reduce((sum, value) => sum + value, 0);
  targets.forEach((p, i) => {
    // Arrondi à l'unité inférieure : le total distribué ne dépasse jamais le soin.
    shares.set(p.id, totalMissing <= total ? missing[i] : Math.floor((total * missing[i]) / totalMissing));
  });
  return shares;
}

// Chant du Barde (à activer ou couper).
export function isSong(ability: AbilityDef): boolean {
  return ability.effects.some((effect) => effect.type === "toggleSong");
}

// Dégâts décroissants du centre vers le bord d'une zone d'effet (edgeAmount au bord du rayon).
export function withFalloff(effect: AbilityEffect, ability: AbilityDef, center: PlayerRuntime, target: PlayerRuntime, caster = center): AbilityEffect {
  // More to one that rots (Bale Bolt).
  if (effect.type === "damage" && effect.blighted && target.has("blighted")) return { ...effect, amount: effect.blighted };
  // Less from afar (Buckshot).
  if (effect.type === "damage" && effect.fade) {
    const { from, amount } = effect.fade;
    const share = Math.min(1, Math.max(0, (distance(caster.state, target.state) - from) / (ability.range - from)));
    return { ...effect, amount: Math.round(effect.amount + (amount - effect.amount) * share) };
  }
  if (effect.type !== "damage" || effect.edgeAmount === undefined || !ability.radius) return effect;
  const ratio = Math.min(1, distance(center.state, target.state) / ability.radius);
  return { ...effect, amount: Math.round(effect.amount + (effect.edgeAmount - effect.amount) * ratio) };
}
