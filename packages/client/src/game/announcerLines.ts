// What the two announcers of the arena say, always in English: every line exists in both voices, one file each
// (public/voices/<voice>/<line>.m4a, made by scripts/build-voices.mjs). Read under Node too: no browser code here.
import type { KillFeat } from "@arena/shared";
import { CHARACTER_NAMES } from "../characters";

export const VOICES = ["cora", "tyler"] as const;
export type Voice = (typeof VOICES)[number];

export const voiceFile = (voice: Voice, line: string) => `voices/${voice}/${line}.m4a`;

// Before the gates of the first round rise, by the one announcer who does it.
export const WELCOME = voiceFile("tyler", "Welcome");

// What the merchant of each camp (Dawn, Dusk) says when the shop opens: "Take a boost before the next round!" (shop.say.hello).
export const MERCHANT_VOICES = ["voices/merchants/dawn.m4a", "voices/merchants/dusk.m4a"] as const;

// The opening of the home (see HomeFilm): the drawing and its narrator, the sounds of the fights, then the name of the game.
export const HOME_VOICES = { intro: "voices/home/intro.m4a", fights: "voices/home/fights.m4a", title: "voices/home/title.m4a" } as const;

// At the end of the match, by camp (Dawn, Dusk).
export const VICTORY_LINES = ["Dawn-wins-the-match", "Dusk-wins-the-match"] as const;

// The words for an ability used at the right moment (see timely.* in i18n).
export const WORDS = { cast: "Spell-Breaker", charge: "Charge-Breaker", dodge: "Untouchable" } as const;

// What the crowd does for whoever paid it (see shared/shop.ts): it throws a stone, or a banana peel. Each said once
// in a match, the first time.
export const CROWD_LINES = {
  stone: ["Looks-like-the-crowd-wants-in", "The-crowd-has-picked-a-side", "Straight-from-the-cheap-seats", "The-fans-are-throwing-rocks-now"],
  banana: ["Is-that-a-banana-peel", "Somebody-in-the-stands-brought-fruit", "Careful-the-crowd-is-making-a-mess"],
} as const;

// Each character has their own way of ending someone, in two lines (K: who struck, X: who fell).
export const KILL_LINES: Readonly<Record<string, readonly [string, string]>> = {
  Bront: ["K-flattens-X", "K-brings-the-thunder-down-on-X"],
  Cirra: ["K-blows-X-away", "K-takes-X-by-storm"],
  Kasa: ["K-cuts-X-down-to-size", "K-slices-right-through-X"],
  Ambrose: ["K-lays-X-to-rest", "K-sends-X-to-a-better-place"],
  Zahra: ["K-shatters-X", "K-makes-X-vanish"],
  Jabal: ["K-drops-the-roof-on-X", "K-digs-a-grave-for-X"],
  Gloam: ["K-buries-X", "K-swallows-X-whole"],
  Vesper: ["K-turns-out-the-lights-on-X", "K-says-goodnight-to-X"],
  Rue: ["K-makes-X-regret-it", "X-will-rue-this-day"],
  Lull: ["K-puts-X-to-sleep-for-good", "K-sings-X-a-last-lullaby"],
  Knave: ["K-collects-the-bounty-on-X", "K-blasts-X-into-the-night"],
  Tolla: ["K-rings-the-last-bell-for-X", "The-bell-tolls-for-X"],
};

// The big moments, said in the place of the line of the kill.
export const FEAT_LINES: Readonly<Record<KillFeat, string>> = {
  firstBlood: "First-blood-goes-to-K",
  double: "Double-kill-K-is-on-fire",
  wipe: "K-wipes-them-all-out",
  lastStanding: "K-is-the-last-one-standing",
};

const fill = (line: string, killer: string, victim = "") => line.replace("K", killer).replace("X", victim);

export const killLine = (killer: string, victim: string, take: 0 | 1): string | undefined => {
  const line = KILL_LINES[killer]?.[take];
  return line && fill(line, killer, victim);
};
export const featLine = (feat: KillFeat, name: string) => fill(FEAT_LINES[feat], name);

// Every line that a match between these characters may need.
export function linesOf(dawn: readonly string[], dusk: readonly string[]): string[] {
  const lines = new Set<string>([...Object.values(WORDS), ...Object.values(CROWD_LINES).flat(), ...VICTORY_LINES]);
  for (const [team, others] of [[dawn, dusk], [dusk, dawn]]) {
    for (const name of team) {
      for (const victim of others) for (const take of [0, 1] as const) lines.add(killLine(name, victim, take) ?? "");
      for (const feat of Object.keys(FEAT_LINES) as KillFeat[]) lines.add(featLine(feat, name));
    }
  }
  lines.delete("");
  return [...lines];
}

// Every file of both voices, and of the merchants (for the publication, see productionAssets.ts).
export function allVoiceFiles(): string[] {
  const names = Object.values(CHARACTER_NAMES);
  const of = (camp: 0 | 1) => names.map((pair) => pair![camp]).filter((name) => name !== undefined);
  const lines = linesOf(of(0), of(1));
  return [WELCOME, ...MERCHANT_VOICES, ...VOICES.flatMap((voice) => lines.map((line) => voiceFile(voice, line)))];
}
