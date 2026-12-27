import { CLASSES, EFFECTS, getAbility, type ClassId, type EffectKind, BOSSES, isBoss, SUMMONS, isSummon } from "@arena/shared";
import { ABILITIES_EN, CLASSES_EN, EFFECTS_EN } from "./content.en";
import { currentLanguage } from "./language";

// Noms du contenu du jeu (compétences, effets, classes) dans la langue courante. Le français vient de @arena/shared ;
// l'identifiant sert de repli si un texte manque.

export function abilityName(id: string): string {
  if (currentLanguage() === "en") return ABILITIES_EN[id]?.name ?? id;
  return getAbility(id)?.name ?? id;
}

export function abilityDescription(id: string): string {
  if (currentLanguage() === "en") return ABILITIES_EN[id]?.description ?? "";
  return getAbility(id)?.description ?? "";
}

export function effectLabel(kind: string): string {
  if (currentLanguage() === "en") return EFFECTS_EN[kind as EffectKind] ?? kind;
  return EFFECTS[kind as EffectKind]?.label ?? kind;
}

const SUMMON_NAMES_EN = { fireElemental: "Fire elemental" };

export function className(id: string): string {
  // Boss neutre : son nom (le même dans les deux langues).
  if (isBoss(id)) return BOSSES[id].name;
  // Summoned units (the Arcanist's fire elementals).
  if (isSummon(id)) return currentLanguage() === "en" ? SUMMON_NAMES_EN[id] : SUMMONS[id].name;
  if (currentLanguage() === "en") return CLASSES_EN[id as ClassId]?.name ?? id;
  return CLASSES[id as ClassId]?.name ?? id;
}

export function classRole(id: string): string {
  if (currentLanguage() === "en") return CLASSES_EN[id as ClassId]?.role ?? "";
  return CLASSES[id as ClassId]?.role ?? "";
}

export function classSummary(id: string): string {
  if (currentLanguage() === "en") return CLASSES_EN[id as ClassId]?.summary ?? "";
  return CLASSES[id as ClassId]?.summary ?? "";
}

// What each class of the 3v3 format does, in a few words (lobby); the role for the others.
const CLASS_LINES: Partial<Record<string, { fr: string; en: string }>> = {
  gardien: { fr: "Encaisse et protège", en: "Takes hits and protects" },
  pretre: { fr: "Soigne et relève", en: "Heals and revives" },
  arcaniste: { fr: "Frappe de loin", en: "Strikes from afar" },
  lame: { fr: "Frappe de près", en: "Strikes up close" },
};

export function classLine(id: string): string {
  return CLASS_LINES[id]?.[currentLanguage()] ?? classRole(id);
}
