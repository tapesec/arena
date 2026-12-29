import { getAbility } from "@arena/shared";
import { audio } from "../audio/AudioManager";

// The announcer of the arena: a voice that says the word shown on the portrait when an ability is used at the right
// moment (see timely.* in i18n), always in English. Heard by whoever succeeded, and by nobody else.
// Written whole ("jeu:" is GAME_SOUND): scripts/deploy-assets.ts finds the sound groups the game uses by their quoted name.
const WORDS = { cast: "jeu:voixBriseSort", charge: "jeu:voixBriseCharge", dodge: "jeu:voixIntouchable" };
export const ANNOUNCER_RECIPES = Object.values(WORDS);
const VOLUME = 1;
// She does not talk over herself: a word that comes sooner than this (s) after the last one is not said.
const GAP = 1.4;

let lastWord = -Infinity;

// The recipe of the word for an ability used at the right moment (no `timely` field: the dodge of the Bat Swarm).
export const wordFor = (abilityId: string) => WORDS[getAbility(abilityId)?.timely?.against ?? "dodge"];

// Returns whether she speaks.
export function announceWellTimed(abilityId: string): boolean {
  const now = performance.now() / 1000;
  if (now - lastWord < GAP) return false;
  lastWord = now;
  void audio.playTrack(wordFor(abilityId), { volume: VOLUME, priority: true });
  return true;
}
