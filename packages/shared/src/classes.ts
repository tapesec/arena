import { MAX_ENDURANCE, MAX_MANA, type ResourceType } from "./combat";
import { getAbility } from "./abilities";

export type ClassId = "gardien" | "arcaniste" | "pretre" | "barde" | "lame";
// Boss neutres (troisième camp, voir BOSS_TEAM) : pas jouables, absents de l'écran de choix.
export type BossId = "kraken";
export type UnitClassId = ClassId | BossId;

export type Passive = "shieldBlock";

export interface ClassDef {
  id: ClassId;
  name: string;
  role: string;
  // Une phrase pour présenter la classe à un nouveau joueur (écran de choix ; reprise du GDD).
  summary: string;
  maxHp: number;
  resource: ResourceType;
  // Attaque automatique de mêlée (valeurs provisoires, non fixées par le GDD).
  autoAttack: { damage: number; interval: number };
  // Compétences dans l'ordre de la barre (touches 1, 2, 3…), sur deux rangées de 4 (décidé le 2026-11-19) : 1 à 4, ce
  // qu'on enchaîne pour attaquer ou soigner, dans l'ordre d'usage (combos côte à côte) ; 5 à 7, contrôle, défense et
  // soutien ; 8, l'ultime.
  abilities: string[];
  // Compétences « à débloquer » déjà programmées, pas encore dans la barre (la progression viendra plus tard).
  unlockable?: string[];
  passives: Passive[];
}

// L'ordre compte : c'est celui de l'écran de choix (de gauche à droite), et la première classe est celle qu'un joueur
// a d'office en arrivant (voir ArenaRoom.onJoin).
const list: ClassDef[] = [
  {
    id: "gardien",
    name: "Gardien",
    role: "Tank",
    summary: "Protège les alliés vulnérables et tient la ligne de front.",
    maxHp: 1600,
    resource: "endurance",
    autoAttack: { damage: 55, interval: 2 },
    abilities: ["powerStrike", "shieldBash", "cripplingStrike", "charge", "guard", "taunt", "rallyCry", "rampart"],
    // Interception : retirée de la barre (8 compétences par classe), gardée pour plus tard.
    // Then the catalogue for the 3v3 format (2026-12-16): resolved by the server, but not on a bar yet (to unlock).
    unlockable: [
      "intercept",
      "batteringRam",
      "chainPull",
      "protectiveLeap",
      "spellReflect",
      "sacrificeLink",
      "riposte",
      "weaponThrow",
    ],
    passives: ["shieldBlock"],
  },
  {
    id: "arcaniste",
    name: "Arcaniste",
    role: "Dégâts magiques",
    summary: "Gros dégâts à distance, à condition d'être protégé.",
    maxHp: 900,
    resource: "mana",
    autoAttack: { damage: 30, interval: 2.5 },
    abilities: ["firebolt", "burn", "frostbolt", "blast", "frostNova", "nearSight", "concentration", "arcanePower"],
    unlockable: ["freeze", "bubble"],
    passives: [],
  },
  {
    id: "pretre",
    name: "Prêtre",
    role: "Healer",
    summary: "Garde le groupe en vie, relève les morts et le renforce.",
    maxHp: 1100,
    resource: "mana",
    autoAttack: { damage: 30, interval: 2.5 },
    abilities: ["heal", "renew", "instantHeal", "groupHeal", "buffHp", "buffStrength", "resurrect", "divineIntervention"],
    // The catalogue for the 3v3 format (2026-12-17): resolved by the server, but not on a bar yet (to unlock).
    unlockable: ["smite", "divineShield", "lightPillar", "blind", "wordOfRest", "holyShockwave", "faithCall", "lightStep"],
    passives: [],
  },
  {
    id: "barde",
    name: "Barde",
    role: "Contrôle de foule",
    summary: "Neutralise le groupe adverse et contrôle le rythme du combat.",
    maxHp: 1000,
    resource: "mana",
    autoAttack: { damage: 30, interval: 2.5 },
    abilities: ["mez", "aoeMez", "silence", "awaken", "speedSong", "secondWind", "buffDexterity", "ballad"],
    passives: [],
  },
  {
    id: "lame",
    name: "Lame",
    role: "Dégâts mêlée",
    summary: "Traque et élimine les cibles fragiles, en priorité les casters.",
    maxHp: 1300,
    resource: "endurance",
    autoAttack: { damage: 70, interval: 2 },
    abilities: ["backstab", "poisonBlade", "gangrene", "flankStrike", "kick", "evasion", "sprint", "rage"],
    unlockable: ["armorBreak"],
    passives: [],
  },
];

export const CLASSES: Record<ClassId, ClassDef> = Object.fromEntries(list.map((c) => [c.id, c])) as Record<
  ClassId,
  ClassDef
>;

export const CLASS_LIST = list;

// Le Kraken (décidé le 2026-12-06) : boss neutre qui surgit de l'étang au milieu de la partie (combat en pause le temps de son arrivée). Ses points de vie
// sont ceux des règles (CONTROL_RULES.bossHp, appliqués à son apparition) ; ses attaques : son Jet des abysses (salves de
// trois bolts de poison sur sa cible) et le Fracas des abysses (colonnes d'eau annoncées au pied des ennemis proches)
// (voir server/src/bots/BossBrain.ts).
export type BossDef = Omit<ClassDef, "id"> & { id: BossId };
export const BOSSES: Record<BossId, BossDef> = {
  kraken: {
    id: "kraken",
    name: "Kraken",
    role: "Boss",
    summary: "Monstre des profondeurs : le camp qui l'achève reçoit sa faveur et frappe plus fort pour un temps.",
    maxHp: 15000,
    resource: "mana",
    // Pas d'attaque de mêlée : il ne bouge pas et tire son Jet des abysses (BossBrain).
    autoAttack: { damage: 0, interval: 2.5 },
    abilities: ["krakenSlam", "krakenBolt"],
    passives: [],
  },
};

export function getClass(id: string): ClassDef | undefined {
  return Object.prototype.hasOwnProperty.call(CLASSES, id) ? CLASSES[id as ClassId] : undefined;
}

export function isBoss(id: string): id is BossId {
  return Object.prototype.hasOwnProperty.call(BOSSES, id);
}

// Every ability of a class: its bar, then the ones to unlock (the catalogue the editor lists).
export function classCatalogue(classDef: ClassDef): string[] {
  return [...classDef.abilities, ...(classDef.unlockable ?? [])];
}

// Compétences qui ont une case sur la barre : toutes, sauf les suites de combo (elles s'enchaînent sur la case de la
// première technique, voir chainStep).
export function barAbilities(classDef: ClassDef): string[] {
  return classDef.abilities.filter((id) => !getAbility(id)?.after);
}

export function maxResource(resource: ResourceType): number {
  return resource === "mana" ? MAX_MANA : MAX_ENDURANCE;
}
