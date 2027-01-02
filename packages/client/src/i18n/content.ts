import { CLASSES, EFFECTS, getAbility, shopItem, type ClassId, type EffectKind, SUMMONS, isSummon } from "@arena/shared";
import { ABILITIES_EN, CLASSES_EN, EFFECTS_EN } from "./content.en";
import { CHARACTER_NAMES } from "../characters";
import { t } from "./index";
import { currentLanguage } from "./language";

// Noms du contenu du jeu (compétences, effets, classes) dans la langue courante. Le français vient de @arena/shared ;
// l'identifiant sert de repli si un texte manque.

export function abilityName(id: string): string {
  // (What was bought in the shop acts like an ability: a potion drunk, a stone received.)
  if (shopItem(id)) return t(`item.${shopItem(id)!.id}`);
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

const SUMMON_NAMES_EN = { fireElemental: "Fire elemental", idol: "Idol", mirrorImage: "Mirror image", mirror: "Mirror", golem: "Golem", ballista: "Ballista", specter: "Specter" };

export function className(id: string): string {
  // Summoned units (the Arcanist's fire elementals).
  if (isSummon(id)) return currentLanguage() === "en" ? SUMMON_NAMES_EN[id] : SUMMONS[id].name;
  if (currentLanguage() === "en") return CLASSES_EN[id as ClassId]?.name ?? id;
  return CLASSES[id as ClassId]?.name ?? id;
}

// The name of a character: of its class, in its camp. A summoned unit has none: what it is.
export function characterName(classId: string, camp: number): string {
  return CHARACTER_NAMES[classId]?.[camp] ?? className(classId);
}

// The class after the name of a character (« Bront, le Gardien », "Bront, the Guardian").
const CLASS_TITLES_FR: Partial<Record<string, string>> = { gardien: "le Gardien", arcaniste: "l’Arcaniste", lame: "la Lame", pretre: "le Prêtre", tireur: "le Tireur", batisseur: "le Bâtisseur", necromancien: "la Nécromancienne" };

export function classTitle(id: string): string {
  if (currentLanguage() === "en") return `the ${className(id)}`;
  return CLASS_TITLES_FR[id] ?? className(id);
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
  pretre: { fr: "Soigne et repousse", en: "Heals and repels" },
  arcaniste: { fr: "Frappe de loin", en: "Strikes from afar" },
  lame: { fr: "Frappe de près", en: "Strikes up close" },
};

// Sheet of the class in the lobby of the 3v3 format, when its bar there does not do what the summary of the class says:
// the Priest has neither Resurrection nor its buffs.
const SKIRMISH_SUMMARIES: Partial<Record<string, { fr: string; en: string }>> = {
  pretre: {
    fr: "Garde l'équipe en vie, foudroie ses cibles et repousse les ennemis trop proches.",
    en: "Keeps the team alive, smites targets and pushes back enemies who get too close.",
  },
};

export function skirmishSummary(id: string): string {
  return SKIRMISH_SUMMARIES[id]?.[currentLanguage()] ?? classSummary(id);
}

export function classLine(id: string): string {
  return CLASS_LINES[id]?.[currentLanguage()] ?? classRole(id);
}
