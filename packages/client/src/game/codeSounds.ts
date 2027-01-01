import type { SoundName } from "../audio/AudioManager";

// Sons des compétences prévus dans le code (GameAudio les joue tant qu'un moment n'a pas ses sons réglés sur la page
// de réglage, qui les convertit en pistes comme point de départ).

// A sound to play, with its tuning: volume, playback rate (slower = deeper) and delay in seconds. Either a game sound
// (sound) or a catalog sound by name (track, as in the tuned ability tracks).
interface CueTuning {
  volume?: number;
  rate?: number;
  delay?: number;
}
export interface GameCue extends CueTuning {
  sound: SoundName;
  track?: undefined;
}
interface TrackCue extends CueTuning {
  track: string;
  sound?: undefined;
}
export type Cue = GameCue | TrackCue;

// Catalog sounds of the code cues (to preload, and built for the game by scripts/build-sounds.mjs).
export const trackCueRecipes = () =>
  Object.values(ABILITY_SOUNDS).flatMap((sounds) => [...(sounds.cast ?? []), ...(sounds.impact ?? [])].flatMap((cue) => (cue.track !== undefined ? [cue.track] : [])));

// Sounds of an ability: when cast (on the caster) and when it lands (on the target).
export const ABILITY_SOUNDS: Record<string, { cast?: Cue[]; impact?: Cue[] }> = {
  firebolt: { cast: [{ sound: "spellFire" }], impact: [{ sound: "spellFire", rate: 0.8, volume: 0.9 }] },
  blast: { cast: [{ sound: "spellFire", rate: 0.7 }] },
  freeze: { impact: [{ sound: "spellIce" }] },
  mez: { impact: [{ sound: "spellFantasy2" }] },
  aoeMez: { impact: [{ sound: "spellFantasy2" }] },
  concentration: { cast: [{ sound: "spellGeneric" }] },
  frostbolt: { impact: [{ sound: "ICEBrk_Skill_Freeze_Whoosh_Break_Impact_Layered_Movement_Shatter_03" }] },
  nearSight: { impact: [{ sound: "Wind_effects_5" }] },
  burn: { impact: [{ sound: "FIREWhsh_Whoosh_Fire_Deep_Growl_Monster_Saturated_Crisp_03" }] },
  frostNova: { cast: [{ sound: "ICEBrk_Skill_Freeze_Whoosh_Break_Impact_Layered_Movement_Shatter_03", rate: 0.85 }] },
  // Pas encore de son choisi dans le tableur : un son de sort générique, plus grave.
  arcanePower: { cast: [{ sound: "spellGeneric", rate: 0.7 }, { sound: "spellFantasy3", volume: 0.7 }] },
  bubble: { cast: [{ sound: "spellFantasy1", rate: 1.3 }] },
  // The Mirage's own (ElevenLabs, 2026-12-30). (A mirror that breaks is heard in GameAudio.)
  glassBead: { cast: [0, 1, 2].map((i) => ({ sound: "fronde", rate: 1 + 0.07 * i, volume: i ? 0.9 : 1.2, delay: 0.36 + 0.1 * i })) },
  standingMirror: { cast: [{ sound: "miroirPose", volume: 0.8 }] },
  passage: { cast: [{ sound: "passage", volume: 0.8 }] },
  highNoon: { cast: [{ sound: "pleinMidi", volume: 0.65 }] },
  mirrorBurst: { cast: [{ sound: "miroirEclate" }, { sound: "miroirCasse", delay: 0.03, volume: 0.8 }] },
  // The Nightrunner's own (ElevenLabs, 2026-12-30), on the moments of marksmanFx.ts: the blast, the hook that bites.
  buckshot: { cast: [{ sound: "tromblon", delay: 0.07, volume: 1.25 }] },
  contract: { cast: [{ sound: "arbalete", delay: 0.08 }], impact: [{ sound: "carreau", delay: 0.22, volume: 0.9 }, { sound: "spellFantasy2", rate: 0.8 }] },
  grapple: { cast: [{ sound: "grappinLance", volume: 0.8 }], impact: [{ sound: "grappinAccroche", delay: 0.12, volume: 0.9 }] },
  smokeBomb: { cast: [{ sound: "fumigeneExplose", volume: 1.2 }, { sound: "fumigenePropage", delay: 0.12, volume: 0.6 }] },
  // The Builder's pickaxe (the rest of his works, and the bell and the dead of the Necromancer, are heard where they are drawn:
  // see worksFx.ts, netFx.ts and graveFx.ts).
  thrownPickaxe: { cast: [{ sound: "piocheVole", delay: 0.3, volume: 0.9 }], impact: [{ sound: "piocheFrappe", delay: 0.3 }, { sound: "piocheVole", delay: 0.4, volume: 0.5, rate: 1.1 }] },
  // The second set (2027-01-01); the rest is heard where it is drawn: siegeFx.ts, baleFx.ts, duneFx.ts, trapFx.ts.
  ballista: { cast: [{ sound: "balisteMonte" }] },
  baleBolt: { cast: [{ sound: "traitMalefique" }] },
  consumption: { cast: [{ sound: "consomption" }] },
  raiseDead: { impact: [{ sound: "releve", volume: 1.1 }] },
  baleLink: { cast: [{ sound: "lienMalefique" }] },
  vanish: { cast: [{ sound: "mirage" }] },
  stunBead: { cast: [{ sound: "fronde", rate: 0.85 }] },
  veilLeap: { cast: [{ sound: "bondVoiles" }] },
  ricochet: { cast: [{ sound: "fronde", delay: 0.3 }] },
  poisonBolt: { cast: [{ sound: "arbalete", delay: 0.1 }], impact: [{ sound: "carreau", delay: 0.3, volume: 0.9 }] },
  blight: { cast: [{ sound: "mouches", delay: 0.05, volume: 1.6 }] },
  mirrorImage: { cast: [{ sound: "spellFantasy1", rate: 1.2 }] },
  mirrorReturn: { cast: [{ sound: "spellFantasy1", rate: 1.5 }] },
  toad: { impact: [{ sound: "spellFantasy2", rate: 1.3 }] },
  silence: { impact: [{ sound: "spellFantasy1" }] },
  heal: { impact: [{ sound: "Healing_Full" }] },
  groupHeal: { cast: [{ sound: "spellHeal" }] },
  instantHeal: { impact: [{ sound: "spellHeal" }] },
  buffHp: { impact: [{ sound: "spellFantasy0" }] },
  buffStrength: { impact: [{ sound: "spellFantasy0" }] },
  resurrect: { impact: [{ sound: "spellFantasy3" }] },
  renew: { impact: [{ sound: "spellHeal", volume: 0.7 }] },
  divineIntervention: { cast: [{ sound: "spellHeal" }], impact: [{ sound: "spellFantasy3" }] },
  smite: { impact: [{ sound: "spellFantasy1" }] },
  divineShield: { impact: [{ sound: "spellFantasy0" }] },
  lightPillar: { cast: [{ sound: "spellFantasy0" }], impact: [{ sound: "spellFantasy3", delay: 1.2, rate: 0.8 }, { sound: "spellFire", delay: 1.2, rate: 0.6, volume: 0.6 }] },
  holyShockwave: { cast: [{ sound: "spellFantasy3", rate: 1.2 }] },
  faithCall: { impact: [{ sound: "spellHeal", rate: 1.2 }] },
  lightStep: { cast: [{ sound: "spellFantasy1", rate: 1.4 }] },
  // Barde
  awaken: { impact: [{ sound: "spellFantasy4" }] },
  speedSong: { cast: [{ sound: "song" }] },
  secondWind: { cast: [{ sound: "song", rate: 0.85 }] },
  buffDexterity: { impact: [{ sound: "spellFantasy0" }] },
  ballad: { cast: [{ sound: "song", rate: 1.2 }] },
  intercept: { impact: [{ sound: "hitWood" }] },
  // Shield bash (decided 2026-12-13): one heavy swing ending on a thud, instead of wood and soft hits.
  shieldBash: { impact: [{ track: "SWSH_SWING_IMPACTS_Quick_Heavy_Weapon_Swing_To_Thud_Impact_Var_01_part1" }] },
  evasion: { cast: [{ sound: "evade" }] },
  rage: { cast: [{ sound: "crit" }] },
  // Gardien. Charge et Rempart : sons d'impact et de sort en attendant mieux (pas de galop ni de grondement).
  charge: { cast: [{ sound: "swingHeavy", rate: 0.8 }] },
  chargeImpact: { impact: [{ sound: "hitPlateHeavy" }, { sound: "hitSoftHeavy", volume: 0.8 }] },
  taunt: { cast: [{ sound: "provocation_face_me_coward_1" }] },
  rallyCry: { cast: [{ sound: "ralliement_hold_the_line" }] },
  rampart: { cast: [{ sound: "hitPlateHeavy", rate: 0.8 }, { sound: "spellFire", rate: 0.6, volume: 0.7 }] },
  // Guardian drafts (2026-12-16): placeholders from the existing sounds, until theirs are chosen.
  batteringRam: { cast: [{ sound: "swingHeavy" }], impact: [{ sound: "hitPlateHeavy" }] },
  chainPull: { cast: [{ sound: "swingHeavy", rate: 1.2 }], impact: [{ sound: "hitPlateHeavy", rate: 1.2, volume: 0.8 }] },
  protectiveLeap: { cast: [{ sound: "swingHeavy", rate: 0.8 }], impact: [{ sound: "hitWood" }] },
  spellReflect: { cast: [{ sound: "spellFantasy1", rate: 1.3 }] },
  riposte: { impact: [{ sound: "hitPlateHeavy", rate: 1.2 }] },
  weaponThrow: { cast: [{ sound: "swingHeavy", rate: 1.2 }], impact: [{ sound: "hitPlateHeavy" }] },
};
