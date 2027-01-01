import { Color3 } from "@babylonjs/core/Maths/math.color";
import { SPELL_FLIGHT, autoShotFlight, getAbility, getClass } from "@arena/shared";
import type { BoltLook } from "./boltFx";

// Couleurs par "école" de magie.
const FIRE = new Color3(1, 0.45, 0.1);
const FROST = new Color3(0.45, 0.85, 1);
const ARCANE = new Color3(0.75, 0.45, 1);
const NATURE = new Color3(0.4, 1, 0.5);
const HOLY = new Color3(1, 0.88, 0.4);
const PHYSICAL = new Color3(1, 1, 1);
const RAGE = new Color3(1, 0.2, 0.15);
const BLOOD = new Color3(1, 0.09, 0.13);
const SUN = new Color3(1, 0.7, 0.2);
const SPECTRAL = new Color3(0.36, 1, 0.5);
export const BONE = new Color3(0.96, 0.9, 0.68);
const AMBER = new Color3(1, 0.55, 0.14);
const GLASS = new Color3(0.16, 0.92, 0.7);

// Forme de l'effet visuel :
// - projectile : une sphère lumineuse voyage du lanceur à la cible
// - pulse : une sphère qui grossit et s'estompe sur la cible (soin, buff…)
// - melee : un éclair bref à l'impact d'un coup spécial
type FxShape = "projectile" | "pulse" | "melee";

export interface AbilityFx {
  color: Color3;
  shape: FxShape;
  // Cercle au sol à l'arrivée, du rayon de la zone d'effet de la compétence.
  area?: boolean;
}

export const ABILITY_FX: Record<string, AbilityFx> = {
  // Gardien
  guard: { color: PHYSICAL, shape: "pulse" },
  intercept: { color: PHYSICAL, shape: "pulse" },
  shieldBash: { color: HOLY, shape: "melee" },
  charge: { color: PHYSICAL, shape: "pulse" },
  chargeImpact: { color: HOLY, shape: "melee" },
  powerStrike: { color: PHYSICAL, shape: "melee" },
  taunt: { color: RAGE, shape: "pulse" },
  rallyCry: { color: HOLY, shape: "pulse", area: true },
  cripplingStrike: { color: PHYSICAL, shape: "melee" },
  rampart: { color: RAGE, shape: "pulse" },
  // Guardian drafts (2026-12-16): starting points, to tune on the animation page.
  batteringRam: { color: PHYSICAL, shape: "melee" },
  chainPull: { color: PHYSICAL, shape: "projectile" },
  protectiveLeap: { color: HOLY, shape: "pulse" },
  spellReflect: { color: ARCANE, shape: "pulse" },
  riposte: { color: PHYSICAL, shape: "melee" },
  weaponThrow: { color: PHYSICAL, shape: "projectile" },
  // Arcaniste
  firebolt: { color: FIRE, shape: "projectile" },
  blast: { color: FIRE, shape: "pulse", area: true },
  freeze: { color: FROST, shape: "projectile" },
  concentration: { color: ARCANE, shape: "pulse" },
  bubble: { color: ARCANE, shape: "pulse" },
  mirrorImage: { color: ARCANE, shape: "pulse" },
  toad: { color: ARCANE, shape: "pulse" },
  frostbolt: { color: FROST, shape: "projectile" },
  nearSight: { color: ARCANE, shape: "projectile" },
  burn: { color: FIRE, shape: "pulse" },
  frostNova: { color: FROST, shape: "pulse", area: true },
  arcanePower: { color: ARCANE, shape: "pulse" },
  // Prêtre
  heal: { color: NATURE, shape: "pulse" },
  groupHeal: { color: NATURE, shape: "pulse", area: true },
  instantHeal: { color: NATURE, shape: "pulse" },
  buffHp: { color: HOLY, shape: "pulse" },
  buffStrength: { color: HOLY, shape: "pulse" },
  resurrect: { color: HOLY, shape: "pulse" },
  renew: { color: NATURE, shape: "pulse" },
  divineIntervention: { color: HOLY, shape: "pulse", area: true },
  smite: { color: HOLY, shape: "pulse" },
  divineShield: { color: HOLY, shape: "pulse" },
  lightPillar: { color: HOLY, shape: "pulse", area: true },
  holyShockwave: { color: HOLY, shape: "pulse", area: true },
  faithCall: { color: HOLY, shape: "pulse" },
  lightStep: { color: HOLY, shape: "pulse" },
  // Barde
  mez: { color: ARCANE, shape: "projectile" },
  awaken: { color: HOLY, shape: "pulse" },
  aoeMez: { color: ARCANE, shape: "projectile", area: true },
  silence: { color: PHYSICAL, shape: "projectile" },
  speedSong: { color: HOLY, shape: "pulse" },
  secondWind: { color: NATURE, shape: "pulse" },
  buffDexterity: { color: HOLY, shape: "pulse" },
  ballad: { color: HOLY, shape: "pulse" },
  // Lame
  backstab: { color: PHYSICAL, shape: "melee" },
  flankStrike: { color: PHYSICAL, shape: "melee" },
  evasion: { color: PHYSICAL, shape: "pulse" },
  kick: { color: PHYSICAL, shape: "melee" },
  sprint: { color: PHYSICAL, shape: "pulse" },
  poisonBlade: { color: NATURE, shape: "melee" },
  gangrene: { color: NATURE, shape: "melee" },
  armorBreak: { color: PHYSICAL, shape: "melee" },
  rage: { color: RAGE, shape: "pulse" },
  lacerate: { color: BLOOD, shape: "melee" },
  bite: { color: BLOOD, shape: "melee" },
  batSwarm: { color: BLOOD, shape: "pulse" },
  bloodMoon: { color: BLOOD, shape: "pulse" },
  stalk: { color: BLOOD, shape: "pulse" },
  bloodPact: { color: BLOOD, shape: "pulse" },
  openWound: { color: BLOOD, shape: "melee" },
  bloodCall: { color: BLOOD, shape: "pulse" },
  thrust: { color: SUN, shape: "melee" },
  parasol: { color: SUN, shape: "pulse" },
  sunstroke: { color: SUN, shape: "melee" },
  soar: { color: SUN, shape: "pulse" },
  thrownParasol: { color: SUN, shape: "pulse" },
  backlight: { color: SUN, shape: "pulse" },
  plantedParasol: { color: SUN, shape: "pulse" },
  daybreak: { color: SUN, shape: "pulse" },
  // Marksman (drawn by MarksmanFx)
  glassBead: { color: AMBER, shape: "pulse" },
  standingMirror: { color: GLASS, shape: "pulse" },
  passage: { color: GLASS, shape: "pulse" },
  highNoon: { color: SUN, shape: "pulse" },
  buckshot: { color: GLASS, shape: "pulse" },
  contract: { color: GLASS, shape: "pulse" },
  grapple: { color: GLASS, shape: "pulse" },
  smokeBomb: { color: GLASS, shape: "pulse" },
  // (More of hers: duneFx.ts; of his: trapFx.ts.)
  vanish: { color: AMBER, shape: "pulse" },
  stunBead: { color: AMBER, shape: "pulse" },
  ricochet: { color: AMBER, shape: "pulse" },
  sandTornado: { color: AMBER, shape: "pulse" },
  veilLeap: { color: GLASS, shape: "pulse" },
  poisonBolt: { color: GLASS, shape: "pulse" },
  handsUp: { color: GLASS, shape: "pulse" },
  gunButt: { color: GLASS, shape: "pulse" },
  wolfTrap: { color: GLASS, shape: "pulse" },
  thievingRaven: { color: GLASS, shape: "pulse" },
  // Builder (his pillars and his dynamite: worksFx.ts)
  thrownPickaxe: { color: AMBER, shape: "projectile" },
  // (His heavy gear: siegeFx.ts.)
  ballista: { color: AMBER, shape: "pulse" },
  ballistaBolt: { color: AMBER, shape: "pulse" },
  heavyBlow: { color: AMBER, shape: "pulse" },
  minecart: { color: AMBER, shape: "pulse" },
  cigarPuff: { color: AMBER, shape: "pulse" },
  tremor: { color: AMBER, shape: "pulse" },
  // Necromancer (drawn by GraveFx)
  net: { color: BONE, shape: "pulse" },
  golem: { color: BONE, shape: "pulse" },
  blight: { color: BONE, shape: "pulse" },
  dread: { color: BONE, shape: "pulse" },
  // (The green of her dead: baleFx.ts.)
  baleBolt: { color: SPECTRAL, shape: "pulse" },
  consumption: { color: SPECTRAL, shape: "pulse" },
  raiseDead: { color: SPECTRAL, shape: "pulse" },
  baleLink: { color: SPECTRAL, shape: "pulse" },
  specterTouch: { color: SPECTRAL, shape: "pulse" },
};

// Bolt of the casters' ranged basic attack, by class (decided on 2026-12-20): yellow for the Priest, violet for the
// Arcanist, pink for the Bard.
export const BOLT_COLORS: Record<string, Color3> = {
  pretre: new Color3(1, 0.85, 0.25),
  arcaniste: new Color3(0.68, 0.32, 1),
  barde: new Color3(1, 0.42, 0.75),
  // Sea glass: the lights of the Mirage, the lanterns of the Nightrunner; amber: her glass (beadFx.ts).
  tireur: new Color3(0.16, 0.92, 0.7),
  ambre: AMBER,
  // Bone white: the Necromancer (graveFx.ts).
  necromancien: BONE,
  // The green of her spectral dead (baleFx.ts).
  malefique: SPECTRAL,
  // Spells' own palettes: the frost of the Arcanist's Ice Wall (iceWallFx.ts), the fire of its elementals
  // (elementalFx.ts).
  glace: new Color3(0.45, 0.82, 1),
  flamme: new Color3(1, 0.45, 0.1),
  // The heals that fall from the sky (moonFx.ts).
  soin: new Color3(0.25, 0.95, 0.45),
  // The body of a fire elemental: deeper than its bolts, which must stand out from it.
  elementaire: new Color3(1, 0.42, 0.08),
};
// Near white like a bolt's head, a body that stays on screen outshone everything (calmed on 2026-12-23).
export const BOLT_LOOKS: Record<string, BoltLook> = { elementaire: { pale: 0.45 } };

// The class throws bolts as its basic attack (see ClassDef.autoAttack.range), instead of weapon hits.
export function shootsBolts(classId: string): boolean {
  return !!getClass(classId)?.autoAttack.range;
}

// Seconds of flight of a projectile that is only shown (the server resolved the spell as it left): what it does waits
// for it, see outcomeDelay. The spells that really fly (AbilityDef.bolt) take the time of their way, see flightTime.
export const PROJECTILE_TRAVEL_TIME = SPELL_FLIGHT;

// Projectile réglé sur la page de réglage (true, false), sinon undefined : le jeu garde celui du code.
let tunedProjectile: (abilityId: string) => boolean | undefined = () => undefined;

export function setProjectileLookup(lookup: (abilityId: string) => boolean | undefined) {
  tunedProjectile = lookup;
}

// Abilities whose projectile is the caster's own weapon (see thrownWeaponFx.ts): it leaves the hand at the end of the
// throwing gesture, not when the ability is cast.
export const WEAPON_THROWS = new Set(["weaponThrow"]);

// Length of an ability's gesture (seconds), from the tuning in use: the game's, or the tuning page's draft.
let gestureLength: (abilityId: string) => number = () => 0;

export function setGestureLengthLookup(lookup: (abilityId: string) => number) {
  gestureLength = lookup;
}

// Seconds between the cast and the departure of the projectile: none, but for a thrown weapon (its whole gesture).
export function launchDelay(abilityId: string): number {
  return WEAPON_THROWS.has(abilityId) ? gestureLength(abilityId) : 0;
}

// Seconds of flight of an ability's projectile, thrown from this distance (m).
export function flightTime(abilityId: string, gap: number): number {
  const bolt = getAbility(abilityId)?.bolt;
  return bolt ? autoShotFlight(gap, bolt.speed) : PROJECTILE_TRAVEL_TIME;
}

// Seconds between the cast and the arrival of the projectile, thrown from this distance (m).
export function projectileDelay(abilityId: string, gap: number): number {
  return launchDelay(abilityId) + flightTime(abilityId, gap);
}

// Seconds to hold back what the server says an ability did (numbers, sounds, reactions): the flight of a projectile
// that is only shown. None for a spell that really flies: the server says it as it lands.
export function outcomeDelay(abilityId: string): number {
  return isProjectile(abilityId) && !getAbility(abilityId)?.bolt ? PROJECTILE_TRAVEL_TIME : 0;
}

// La compétence envoie un projectile (son effet et ses dégâts attendent son arrivée).
export function isProjectile(abilityId: string): boolean {
  return tunedProjectile(abilityId) ?? ABILITY_FX[abilityId]?.shape === "projectile";
}
