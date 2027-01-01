import type { Color3 } from "@babylonjs/core/Maths/math.color";

// Light given off by a spell under way (a bolt, a flame in the hand, an impact, a zone): where it is, how far it
// reaches (m), how strong it is now (about 0 to 1.5) and its color. The ground shows it as a pool of light (see
// MapStage), the nearest characters receive it (see SpellLighting).
export interface SpellLight {
  x: number;
  y: number;
  z: number;
  radius: number;
  intensity: number;
  color: Color3;
  // A steady light someone wears: it only takes the places the spells leave.
  worn?: boolean;
}

// The strongest first, those worn after all the spells.
export const spellsFirst = (a: SpellLight, b: SpellLight) => Number(!!a.worn) - Number(!!b.worn) || b.intensity - a.intensity;
