import type { SoundName } from "../../audio/AudioManager";

// A sound of a salute: at (seconds since the salute started), over the music of the lobby.
export interface SaluteSound {
  sound: SoundName;
  at: number;
  volume: number;
  // Playback rate (slower: deeper).
  rate?: number;
}

// What a character of the lobby does once when the player picks it: a clip (or a part of it), staged (held on its best
// pose, off the ground…), with what it wears that answers (moon, planets, sun of the crook, umbrellas).
export interface Salute {
  clip: string;
  // At rest, when the class's own stance hides the character (behind its shield).
  idle?: string;
  // Part of the clip played (shares).
  from?: number;
  to?: number;
  speed?: number;
  // Times it is played in a row.
  times?: number;
  // Held there: share of the clip, seconds.
  hold?: readonly [at: number, seconds: number];
  // Rises off the ground (metres), then comes back down.
  lift?: number;
  // What it wears lights up.
  glow?: boolean;
  // Degrees the character is turned from facing us.
  turn: number;
  // Of its size on the stage, against the others.
  scale?: number;
  // Set on the moves, seen image by image: to set again when the clip, its speed or its hold changes.
  sounds: readonly SaluteSound[];
}

// By class, then by camp (0: Dawn, 1: Dusk).
export const SALUTES: Record<string, readonly [Salute, Salute]> = {
  gardien: [
    // Beats his chest, hammer up.
    {
      clip: "Mixamo_Taunt_Chest_Thump", idle: "Idle_Loop", turn: 14,
      sounds: [
        { sound: "salutPlastron", at: 0.8, volume: 0.7 },
        { sound: "salutPlastron", at: 1.35, volume: 0.75 },
        { sound: "salutPlastron", at: 1.9, volume: 0.8 },
        { sound: "salutHa", at: 2.15, volume: 0.6 },
      ],
    },
    // Low on his legs, mace and shield wide open: come on, then.
    {
      clip: "MonsterTransformation", idle: "Idle_Loop", hold: [0.5, 0.5], turn: 14,
      sounds: [
        { sound: "swingHeavy", at: 0.15, volume: 0.4 },
        { sound: "salutGarde", at: 0.55, volume: 0.8 },
        { sound: "salutGrondement", at: 0.85, volume: 0.6 },
      ],
    },
  ],
  pretre: [
    // A blessing from the donkey's back.
    {
      clip: "Mixamo_Waving", glow: true, turn: 22,
      sounds: [
        { sound: "salutBenediction", at: 0.5, volume: 0.5 },
        { sound: "salutAne", at: 2.3, volume: 0.55 },
      ],
    },
    // A little dance under his moon.
    {
      clip: "Dance_Loop", times: 3, glow: true, turn: -8,
      sounds: [
        { sound: "salutFredonnement", at: 0.15, volume: 0.6 },
        { sound: "salutPas", at: 0.45, volume: 0.4 },
        { sound: "salutPas", at: 0.95, volume: 0.4 },
        { sound: "salutPas", at: 1.45, volume: 0.4 },
        { sound: "salutPas", at: 1.95, volume: 0.4 },
        { sound: "salutPas", at: 2.45, volume: 0.4 },
      ],
    },
  ],
  arcaniste: [
    // The planets called overhead.
    {
      clip: "Arcaniste_AppelCiel", hold: [0.5, 0.5], glow: true, turn: 8,
      sounds: [
        { sound: "salutBaton", at: 0.1, volume: 0.5 },
        { sound: "salutPlanetes", at: 0.4, volume: 0.55 },
      ],
    },
    // Floats, arms open.
    {
      clip: "Arcaniste_Concentration", speed: 0.7, hold: [0.55, 1.1], lift: 0.4, glow: true, turn: 8,
      sounds: [
        { sound: "salutBaton", at: 0.1, volume: 0.4, rate: 0.8 },
        { sound: "salutLevitation", at: 0.4, volume: 0.65 },
      ],
    },
  ],
  lame: [
    // Both umbrellas open, whirling.
    {
      clip: "MonsterTransformation", hold: [0.5, 0.6], turn: -22, scale: 1.24,
      sounds: [
        { sound: "swingMelee", at: 0.5, volume: 0.4 },
        { sound: "salutOmbrelleOuvre", at: 0.95, volume: 0.6 },
        { sound: "salutOmbrelleOuvre", at: 1.05, volume: 0.5, rate: 1.1 },
        { sound: "salutOmbrelleTourne", at: 1.25, volume: 0.5 },
      ],
    },
    // Her blade dance.
    {
      clip: "Sword_Regular_Combo", speed: 1.15, turn: -12, scale: 1.24,
      sounds: [
        { sound: "salutSabre", at: 0.55, volume: 0.55 },
        { sound: "salutSabre", at: 1.05, volume: 0.55, rate: 1.1 },
        { sound: "salutSabre", at: 1.35, volume: 0.6 },
        { sound: "salutEclat", at: 2.35, volume: 0.4 },
      ],
    },
  ],
};

export const saluteClips = () => Object.values(SALUTES).flatMap((pair) => pair.map(({ clip }) => clip));

// Sounds of a salute due between two moments of it.
export const soundsBetween = ({ sounds }: Pick<Salute, "sounds">, from: number, to: number) => sounds.filter(({ at }) => at >= from && at < to);

// Seconds of a whole salute; once: of its clip.
export function saluteLength({ times = 1, hold }: Pick<Salute, "times" | "hold">, once: number): number {
  return once * times + (hold?.[1] ?? 0);
}

// Where the clip is (share of the whole clip) this long into its salute.
export function shareAt({ from = 0, to = 1, times = 1, hold }: Omit<Salute, "sounds">, once: number, at: number): number {
  let played = at;
  if (hold) {
    const stop = ((hold[0] - from) / (to - from)) * once;
    if (at > stop) played = Math.max(stop, at - hold[1]);
  }
  const share = played >= once * times ? 1 : (played / once) % 1;
  return from + (to - from) * share;
}
