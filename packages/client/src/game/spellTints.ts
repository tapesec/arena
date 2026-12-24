import { Color3 } from "@babylonjs/core/Maths/math.color";

// The colors a spell gives to what it comes out of (the moon on the Shadow Priest's back, the hermit's crook).
export interface SpellTint {
  color: Color3;
  tip: Color3;
  // Of its light on the ground and the characters.
  light: Color3;
}

export const tintOf = (color: string, tip: string, light: [number, number, number]): SpellTint => ({ color: Color3.FromHexString(color), tip: Color3.FromHexString(tip), light: new Color3(...light) });
const HEALING = tintOf("#56f08a", "#14875a", [0.35, 1, 0.55]);
const HOLY = tintOf("#ffd23c", "#e0901a", [1, 0.78, 0.3]);
const RADIANT = tintOf("#fff0b8", "#ffb52e", [1, 0.9, 0.6]);
const SKY = tintOf("#9fdcff", "#3f86ff", [0.5, 0.78, 1]);
const LIFE = tintOf("#ff8a94", "#d42f52", [1, 0.42, 0.45]);
const MIGHT = tintOf("#ff9d5a", "#d8451c", [1, 0.5, 0.22]);
const DREAM = tintOf("#cbb0ff", "#7a4be0", [0.7, 0.5, 1]);

// The colors of each of the Priest's spells (one not listed: HOLY, the class's own light).
const SPELL_TINTS: Record<string, SpellTint> = {
  heal: HEALING, renew: HEALING, instantHeal: HEALING, groupHeal: HEALING,
  smite: HOLY, lightPillar: HOLY, blind: RADIANT, holyShockwave: RADIANT, resurrect: RADIANT, divineIntervention: RADIANT,
  lightStep: SKY, divineShield: SKY, faithCall: SKY,
  buffHp: LIFE, buffStrength: MIGHT, wordOfRest: DREAM,
};
export const spellTint = (abilityId: string): SpellTint => SPELL_TINTS[abilityId] ?? HOLY;
