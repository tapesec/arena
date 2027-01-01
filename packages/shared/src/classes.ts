import { getAbility, type AbilityDef } from "./abilities";
import { MARKSMAN_SHOT_SPEED } from "./combat";
import { MOVE_SPEED } from "./constants";

export type ClassId = "gardien" | "arcaniste" | "pretre" | "barde" | "lame" | "tireur" | "batisseur" | "necromancien";
// Units summoned by a player (2026-12-20): on its team, for a while (see server/src/combat/Summons.ts).
export type SummonId = "fireElemental" | "idol" | "mirrorImage" | "mirror" | "golem" | "ballista" | "specter";

export type Passive = "shieldBlock";

export interface ClassDef {
  id: ClassId;
  name: string;
  role: string;
  // Une phrase pour présenter la classe à un nouveau joueur (écran de choix ; reprise du GDD).
  summary: string;
  maxHp: number;
  // Attaque automatique de mêlée (valeurs provisoires, non fixées par le GDD).
  // Basic attack, repeated while the attack is on: a weapon hit in melee, or, with a range (m), a bolt thrown by the free
  // hand, also on the run (the casters, decided on 2026-12-20). Every ability pushes the next one back (global cooldown).
  // speed: of its bolt (m/s), when it is not the common one.
  autoAttack: { damage: number; interval: number; range?: number; speed?: number };
  // Compétences dans l'ordre de la barre (touches 1, 2, 3…), sur deux rangées de 4 (décidé le 2026-11-19) : 1 à 4, ce
  // qu'on enchaîne pour attaquer ou soigner, dans l'ordre d'usage (combos côte à côte) ; 5 à 7, contrôle, défense et
  // soutien ; 8, l'ultime.
  abilities: string[];
  // Compétences « à débloquer » déjà programmées, pas encore dans la barre (la progression viendra plus tard).
  unlockable?: string[];
  passives: Passive[];
}

// L'ordre compte : c'est celui de l'écran de choix (de gauche à droite), et la première classe est celle qu'un joueur
// a d'office en arrivant (voir SkirmishRoom.onJoin).
const list: ClassDef[] = [
  {
    id: "gardien",
    name: "Gardien",
    role: "Tank",
    summary: "Protège les alliés vulnérables et tient la ligne de front.",
    maxHp: 1600,
    autoAttack: { damage: 55, interval: 2 },
    abilities: ["powerStrike", "shieldBash", "cripplingStrike", "charge", "guard", "taunt", "rallyCry", "rampart"],
    // Interception : retirée de la barre (8 compétences par classe), gardée pour plus tard.
    // Then the catalogue for the 3v3 format (2026-12-16): resolved by the server, but not on a bar yet (to unlock).
    unlockable: [
      "intercept",
      "batteringRam",
      "rift",
      "idol",
      "chainPull",
      "protectiveLeap",
      "spellReflect",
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
    autoAttack: { damage: 40, interval: 2, range: 25 },
    abilities: ["firebolt", "burn", "frostbolt", "blast", "frostNova", "nearSight", "concentration", "arcanePower"],
    // The 3v3 catalogue (2026-12-20): Ice Wall and Fire Elementals.
    unlockable: ["freeze", "bubble", "iceWall", "fireElementals", "mirrorImage", "toad"],
    passives: [],
  },
  {
    id: "pretre",
    name: "Prêtre",
    role: "Healer",
    summary: "Garde le groupe en vie, relève les morts et le renforce.",
    maxHp: 1100,
    autoAttack: { damage: 40, interval: 2, range: 25 },
    abilities: ["heal", "renew", "instantHeal", "groupHeal", "buffHp", "buffStrength", "resurrect", "divineIntervention"],
    // The catalogue for the 3v3 format (2026-12-17): resolved by the server, but not on a bar yet (to unlock).
    unlockable: ["smite", "divineShield", "lightPillar", "holyShockwave", "faithCall", "lightStep"],
    passives: [],
  },
  {
    id: "barde",
    name: "Barde",
    role: "Contrôle de foule",
    summary: "Neutralise le groupe adverse et contrôle le rythme du combat.",
    maxHp: 1000,
    autoAttack: { damage: 40, interval: 2, range: 25 },
    abilities: ["mez", "aoeMez", "silence", "awaken", "speedSong", "secondWind", "buffDexterity", "ballad"],
    passives: [],
  },
  {
    id: "lame",
    name: "Lame",
    role: "Dégâts mêlée",
    summary: "Traque et élimine les cibles fragiles, en priorité les casters.",
    maxHp: 1300,
    autoAttack: { damage: 70, interval: 2 },
    abilities: ["backstab", "poisonBlade", "gangrene", "flankStrike", "kick", "evasion", "sprint", "rage"],
    // Then the bars of the two Blades in the 3v3 format (see CAMP_ABILITIES).
    unlockable: ["armorBreak", "lacerate", "bite", "batSwarm", "bloodMoon", "stalk", "bloodPact", "openWound", "bloodCall", "thrust", "parasol", "sunstroke", "soar", "thrownParasol", "backlight", "plantedParasol", "daybreak"],
    passives: [],
  },
  // The Marksman (2026-12-30): two characters with nothing in common but their distance. The values are the Mirage's; those
  // of the Nightrunner: CAMP_STATS.
  {
    id: "tireur",
    name: "Tireur",
    role: "Dégâts à distance",
    summary: "Tire sans s'arrêter de courir, et choisit d'où partent ses coups.",
    maxHp: 1000,
    autoAttack: { damage: 40, interval: 2, range: 25, speed: MARKSMAN_SHOT_SPEED },
    abilities: ["glassBead", "standingMirror", "passage", "highNoon"],
    unlockable: ["buckshot", "contract", "grapple", "smokeBomb", "vanish", "stunBead", "veilLeap", "ricochet", "sandTornado", "poisonBolt", "handsUp", "gunButt", "wolfTrap", "thievingRaven"],
    passives: [],
  },
  // Two classes of one camp each (2026-12-30, see CAMP_ABILITIES): the Builder in Dawn, the Necromancer in Dusk.
  {
    id: "batisseur",
    name: "Bâtisseur",
    role: "Contrôle du terrain",
    summary: "Dresse des piliers pour couper la route et la vue, puis les fait tomber sur l'ennemi.",
    maxHp: 1350,
    autoAttack: { damage: 100, interval: 2 },
    abilities: ["pillar", "tunnel", "thrownPickaxe", "dynamite"],
    unlockable: ["ballista", "heavyBlow", "minecart", "cigarPuff", "tremor"],
    passives: [],
  },
  {
    id: "necromancien",
    name: "Nécromancien",
    role: "Dégâts sur la durée",
    summary: "Ferme les issues avec ses morts, puis laisse pourrir ce qui reste.",
    maxHp: 950,
    autoAttack: { damage: 40, interval: 2, range: 25 },
    abilities: ["net", "golem", "blight", "dread"],
    unlockable: ["baleBolt", "consumption", "raiseDead", "baleLink"],
    passives: [],
  },
];

export const CLASSES: Record<ClassId, ClassDef> = Object.fromEntries(list.map((c) => [c.id, c])) as Record<
  ClassId,
  ClassDef
>;

export const CLASS_LIST = list;

export function getClass(id: string): ClassDef | undefined {
  return Object.prototype.hasOwnProperty.call(CLASSES, id) ? CLASSES[id as ClassId] : undefined;
}

// The Arcanist's fire elementals (2026-12-20): little flying balls of fire with a grumpy face. One hit point: any hit
// kills one. They fly a little faster than a runner (speed, a multiplier of the run speed) and throw elementalBolt.
export type SummonDef = Omit<ClassDef, "id"> & { id: SummonId; speed: number; attack: string; height: number };
export const SUMMONS: Record<SummonId, SummonDef> = {
  fireElemental: {
    id: "fireElemental",
    name: "Élémentaire de feu",
    role: "Invocation",
    summary: "Petite boule de feu volante invoquée par l'Arcaniste : elle suit sa cible et lui lance des boules de feu.",
    maxHp: 1,
    autoAttack: { damage: 0, interval: 1 },
    abilities: ["elementalBolt"],
    passives: [],
    speed: 1.3,
    attack: "elementalBolt",
    // How high it flies (m, its centre above the ground): the client draws it there.
    height: 1.6,
  },
  // The Guardian's idol: it neither moves nor strikes; its life is the number of hits it takes (set as it is planted).
  idol: {
    id: "idol",
    name: "Idole",
    role: "Invocation",
    summary: "Totem planté par le Gardien : les ennemis fascinés le frappent jusqu'à le détruire.",
    maxHp: 2,
    autoAttack: { damage: 0, interval: 1 },
    abilities: [],
    passives: [],
    speed: 0,
    attack: "",
    height: 0,
  },
  // The Arcanist's image, left where it stood (Mirror Image): it does nothing, and any hit destroys it.
  mirrorImage: {
    id: "mirrorImage",
    name: "Reflet",
    role: "Invocation",
    summary: "Image laissée par l'Arcaniste, qui peut y revenir : n'importe quel coup la détruit.",
    maxHp: 1,
    autoAttack: { damage: 0, interval: 1 },
    abilities: [],
    passives: [],
    speed: 0,
    attack: "",
    height: 0,
  },
  // The Mirage's mirror: it shoots with her (see CombatSystem.fireMirrors), and any hit breaks it.
  mirror: {
    id: "mirror",
    name: "Miroir",
    role: "Invocation",
    summary: "Miroir posé par la Mirage : il tire avec elle, et n'importe quel coup le casse.",
    maxHp: 1,
    autoAttack: { damage: 0, interval: 1 },
    abilities: [],
    passives: [],
    speed: 0,
    attack: "",
    height: 0,
  },
  // The Necromancer's golem: it walks to its target, stands in the way of the enemies (see GOLEM) and strikes. It lives
  // like a fighter: it takes damage, is healed and controlled.
  golem: {
    id: "golem",
    name: "Golem",
    role: "Invocation",
    summary: "Colosse relevé par la Nécromancienne : il poursuit sa cible et barre la route aux ennemis.",
    maxHp: 450,
    autoAttack: { damage: 0, interval: 2 },
    abilities: ["golemBlow"],
    passives: [],
    // 6 m/s.
    speed: 6 / MOVE_SPEED,
    attack: "golemBlow",
    height: 0,
  },
  // The Builder's ballista: it stays where he set it up and shoots at his target. It takes damage like a fighter, but nothing
  // moves, controls or mends it.
  ballista: {
    id: "ballista",
    name: "Baliste",
    role: "Invocation",
    summary: "Baliste montée par le Bâtisseur : elle tire sur sa cible jusqu'à ce qu'on la détruise.",
    maxHp: 300,
    autoAttack: { damage: 0, interval: 2 },
    abilities: ["ballistaBolt"],
    passives: [],
    speed: 0,
    attack: "ballistaBolt",
    height: 0,
  },
  // Someone dead, raised as a specter by the Necromancer: it flies to its target and strikes it. It lives like a fighter.
  specter: {
    id: "specter",
    name: "Spectre",
    role: "Invocation",
    summary: "Un mort relevé par la Nécromancienne : il vole jusqu'à sa cible et la frappe.",
    maxHp: 300,
    autoAttack: { damage: 0, interval: 2 },
    abilities: ["specterTouch"],
    passives: [],
    speed: 1.2,
    attack: "specterTouch",
    height: 0.6,
  },
};

export function isSummon(id: string): id is SummonId {
  return Object.prototype.hasOwnProperty.call(SUMMONS, id);
}

// Neither the Metamorphosis (decided on 2026-12-30), the Contract, the Bale Link nor Hands Up takes on a summoned creature.
export function resistsChange(ability: AbilityDef, targetClass: string): boolean {
  if (isSummon(targetClass) && ability.effects.some((effect) => (effect.type === "cc" && effect.cc === "toad") || effect.type === "contract" || effect.type === "link" || effect.type === "holdUp")) return true;
  // An idol does not bleed: the Blood Pact would cost her life for nothing. Nor does it see: no Backlight.
  return targetClass === "idol" && ability.effects.some((effect) => effect.type === "lifeCost" || effect.type === "pacify");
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

