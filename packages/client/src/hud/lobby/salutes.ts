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
}

// By class, then by camp (0: Dawn, 1: Dusk).
export const SALUTES: Record<string, readonly [Salute, Salute]> = {
  gardien: [
    // Beats his chest, hammer up.
    { clip: "Mixamo_Taunt_Chest_Thump", idle: "Idle_Loop", turn: 14 },
    // Low on his legs, mace and shield wide open: come on, then.
    { clip: "MonsterTransformation", idle: "Idle_Loop", hold: [0.5, 0.5], turn: 14 },
  ],
  pretre: [
    // A blessing from the donkey's back.
    { clip: "Mixamo_Waving", glow: true, turn: 22 },
    // A little dance under his moon.
    { clip: "Dance_Loop", times: 3, glow: true, turn: -8 },
  ],
  arcaniste: [
    // The planets called overhead.
    { clip: "Arcaniste_AppelCiel", hold: [0.5, 0.5], glow: true, turn: 8 },
    // Floats, arms open.
    { clip: "Arcaniste_Concentration", speed: 0.7, hold: [0.55, 1.1], lift: 0.4, glow: true, turn: 8 },
  ],
  lame: [
    // Both umbrellas open, whirling.
    { clip: "MonsterTransformation", hold: [0.5, 0.6], turn: -22, scale: 1.24 },
    // Her blade dance.
    { clip: "Sword_Regular_Combo", speed: 1.15, turn: -12, scale: 1.24 },
  ],
  tireur: [
    // A wave from under her turban.
    { clip: "Mixamo_Waving", idle: "Idle_Loop", turn: 14 },
    // Arms wide, a gun at the end of each: his bow.
    { clip: "MonsterTransformation", idle: "Idle_Loop", hold: [0.5, 0.5], turn: -14 },
  ],
  // One camp each: the same for both, the table goes by pairs.
  // A blow on the chest, the pickaxe in the other hand.
  batisseur: [
    { clip: "Mixamo_Taunt_Chest_Thump", idle: "Idle_Loop", turn: 14 },
    { clip: "Mixamo_Taunt_Chest_Thump", idle: "Idle_Loop", turn: 14 },
  ],
  // Her wand up, book open: rise.
  necromancien: [
    { clip: "Mixamo_Cast_1H", idle: "Idle_Loop", turn: -10 },
    { clip: "Mixamo_Cast_1H", idle: "Idle_Loop", turn: -10 },
  ],
};

export const saluteClips = () => Object.values(SALUTES).flatMap((pair) => pair.map(({ clip }) => clip));

// Seconds of a whole salute; once: of its clip.
export function saluteLength({ times = 1, hold }: Salute, once: number): number {
  return once * times + (hold?.[1] ?? 0);
}

// Where the clip is (share of the whole clip) this long into its salute.
export function shareAt({ from = 0, to = 1, times = 1, hold }: Salute, once: number, at: number): number {
  let played = at;
  if (hold) {
    const stop = ((hold[0] - from) / (to - from)) * once;
    if (at > stop) played = Math.max(stop, at - hold[1]);
  }
  const share = played >= once * times ? 1 : (played / once) % 1;
  return from + (to - from) * share;
}
