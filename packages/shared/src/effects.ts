// Effets actifs sur un personnage, synchronisés vers les clients pour l'affichage.
export type EffectKind =
  | "mez"
  | "stun"
  | "root"
  // Changed into a toad by an Arcanist: wanders, unable to act, until the first damage.
  | "toad"
  | "snare"
  | "immuneMez"
  | "immuneStun"
  | "immuneRoot"
  | "immuneDisarm"
  | "immuneEntranced"
  | "immunePacified"
  | "immuneFeared"
  | "evasion"
  | "rage"
  | "concentration"
  | "guardZone"
  | "intercept"
  | "guardCone"
  | "buffHp"
  | "buffStrength"
  // Barde : chants (vitesse, recharges hâtées), buff dextérité, Oubli (prochain sort sans effet), Ballade rythmée.
  | "speed"
  | "secondWind"
  | "buffDexterity"
  | "oblivion"
  | "ballad"
  // The Arcanist's Bubble (value: the damage it can still absorb).
  | "bubble"
  // Provoqué par un Gardien : moins de dégâts sur tout autre que lui.
  | "taunted"
  // Arrêt net très court (provocation) : ne bouge plus, mais peut agir.
  | "halted"
  // Cri de ralliement : immunisé aux contrôles magiques.
  | "magicImmune"
  // Rempart : le Gardien ne peut plus rien faire, son groupe proche est protégé de la mêlée.
  | "rampart"
  | "meleeImmune"
  // Guardian drafts (2026-12-16): spells sent back, melee hits blocked in a cone, no weapon hit.
  | "spellReflect"
  | "disarmed"
  // Caught by a Guardian's idol: walks to it and strikes it, whatever its player asks.
  | "entranced"
  // Priest catalogue (2026-12-17): next heal instant, damage absorbed, weapon hits missed, neither attack nor cast.
  | "quickened"
  | "divineShield"
  | "blinded"
  | "pacified"
  // Arcaniste : portée des sorts réduite, dot de feu, sorts critiques.
  | "nearSight"
  | "burning"
  | "arcanePower"
  // Prêtre : soin sur la durée (un par Prêtre).
  | "renew"
  // Lame : ne peut plus lancer de sort (Coup de pied), vitesse doublée, poison (dot), soins reçus réduits (Gangrène),
  // dégâts de mêlée reçus augmentés (Brise armure).
  | "silenced"
  | "sprint"
  | "poisoned"
  | "gangrene"
  // The Dusk Blade's Open Wound: heals less, like Gangrene.
  | "openWound"
  | "armorBroken"
  // The Dusk Blade (3v3): bleeding (value: how many bleeds, one effect per Blade), scattered into bats (nobody touches
  // her), her damage heals her.
  | "bleeding"
  | "batSwarm"
  | "bloodMoon"
  // The Dawn Blade (3v3): her Glints (value: how many), her umbrellas open.
  | "glint"
  | "parasol"
  // Prey of a Nightrunner (value: what it will have to pay at the end).
  | "contract"
  // The Builder: his pickaxe is on its way, he does not strike.
  | "weaponAway"
  // The Necromancer (3v3): rotting (dot), fleeing whatever its player asks.
  | "blighted"
  | "feared"
  // The Necromancer, more (2027-01-01): losing some of its greatest life (value: how much so far), bound to her.
  | "withered"
  | "baleLink"
  // The Mirage: nobody of the other team sees her.
  | "vanished"
  // The Nightrunner: poisoned by his bolt (dot, and heals less), at gunpoint (its next action costs it dear), his raven on it.
  | "venom"
  | "heldUp"
  | "raven";

export type EffectCategory = "control" | "debuff" | "immunity" | "buff";

export const EFFECTS: Record<EffectKind, { label: string; category: EffectCategory }> = {
  mez: { label: "Mez", category: "control" },
  stun: { label: "Stun", category: "control" },
  root: { label: "Root", category: "control" },
  toad: { label: "Métamorphose", category: "control" },
  snare: { label: "Ralenti", category: "debuff" },
  immuneMez: { label: "Immunisé mez", category: "immunity" },
  immuneStun: { label: "Immunisé stun", category: "immunity" },
  immuneRoot: { label: "Immunisé root", category: "immunity" },
  immuneDisarm: { label: "Immunisé désarmement", category: "immunity" },
  immuneEntranced: { label: "Immunisé fascination", category: "immunity" },
  immunePacified: { label: "Immunisé éblouissement", category: "immunity" },
  immuneFeared: { label: "Immunisé effroi", category: "immunity" },
  evasion: { label: "Évasion", category: "buff" },
  rage: { label: "Rage", category: "buff" },
  concentration: { label: "Concentration", category: "buff" },
  guardZone: { label: "Garde", category: "buff" },
  intercept: { label: "Interception", category: "buff" },
  guardCone: { label: "Bond protecteur", category: "buff" },
  buffHp: { label: "Buff vie", category: "buff" },
  buffStrength: { label: "Buff puissance", category: "buff" },
  speed: { label: "Vitesse", category: "buff" },
  secondWind: { label: "Second souffle", category: "buff" },
  buffDexterity: { label: "Buff dextérité", category: "buff" },
  oblivion: { label: "Oubli", category: "control" },
  ballad: { label: "Ballade rythmée", category: "buff" },
  bubble: { label: "Bulle", category: "buff" },
  taunted: { label: "Provoqué", category: "debuff" },
  halted: { label: "Arrêté", category: "control" },
  magicImmune: { label: "Immunisé magie", category: "immunity" },
  rampart: { label: "Rempart", category: "buff" },
  meleeImmune: { label: "Protégé (Rempart)", category: "buff" },
  spellReflect: { label: "Renvoi de sort", category: "buff" },
  quickened: { label: "Ferveur", category: "buff" },
  divineShield: { label: "Bouclier divin", category: "buff" },
  blinded: { label: "Aveuglé", category: "debuff" },
  pacified: { label: "Ébloui", category: "debuff" },
  disarmed: { label: "Désarmé", category: "control" },
  entranced: { label: "Fasciné", category: "control" },
  nearSight: { label: "Vision réduite", category: "debuff" },
  burning: { label: "Brûlure", category: "debuff" },
  arcanePower: { label: "Puissance arcanique", category: "buff" },
  renew: { label: "Renouveau", category: "buff" },
  silenced: { label: "Silence", category: "control" },
  sprint: { label: "Sprint", category: "buff" },
  poisoned: { label: "Poison", category: "debuff" },
  gangrene: { label: "Gangrène", category: "debuff" },
  openWound: { label: "Plaie ouverte", category: "debuff" },
  bleeding: { label: "Saignement", category: "debuff" },
  batSwarm: { label: "Nuée", category: "buff" },
  bloodMoon: { label: "Lune de sang", category: "buff" },
  glint: { label: "Éclat", category: "buff" },
  parasol: { label: "Ombrelle", category: "buff" },
  contract: { label: "Contrat", category: "debuff" },
  weaponAway: { label: "Pioche lancée", category: "debuff" },
  blighted: { label: "Flétrissure", category: "debuff" },
  feared: { label: "Effrayé", category: "control" },
  armorBroken: { label: "Armure brisée", category: "debuff" },
  withered: { label: "Dépérissement", category: "debuff" },
  baleLink: { label: "Lien maléfique", category: "debuff" },
  vanished: { label: "Mirage", category: "buff" },
  venom: { label: "Empoisonné", category: "debuff" },
  heldUp: { label: "Haut les mains !", category: "debuff" },
  raven: { label: "Corbeau voleur", category: "debuff" },
};

// Durée restante envoyée pour un effet sans limite de temps.
export const PERMANENT = -1;

// The auto attack holds itself back, and goes on by itself afterwards: on a target under a control that a blow would break,
// while oneself is out of sight, which a blow would end, and under Hands Up!, where the first blow costs dear. Abilities go off all the same: breaking it is then a choice.
// (For the players: the bots decide for themselves.)
const BROKEN_BY_BLOWS = ["mez", "root", "toad"];
export function attackHeld(own: Iterable<{ kind: string }>, target: Iterable<{ kind: string }>): boolean {
  for (const effect of own) if (effect.kind === "vanished" || effect.kind === "heldUp") return true;
  for (const effect of target) if (BROKEN_BY_BLOWS.includes(effect.kind)) return true;
  return false;
}
