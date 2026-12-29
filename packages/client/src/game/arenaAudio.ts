import { ROUND_RUNNING, type MatchPhase } from "@arena/shared";
import { audio } from "../audio/AudioManager";
import { ANNOUNCER_RECIPES } from "./announcer";
import { MUSIC } from "./commonSounds";

// Sounds of a 3v3 round (decided on 2026-12-20, in the place of the arena's music): when the fight starts, the
// stinger of one's camp (a fanfare for Dawn, a darker one for Dusk); under the fight, war drums in a loop; now and
// then, a war horn. All stop when the round is decided.
// Written whole ("jeu:" is GAME_SOUND): scripts/deploy-assets.ts finds the sound groups the game uses by their quoted name.
const ARENA_STINGER: Record<number, string> = { 0: "jeu:fanfareAube", 1: "jeu:fanfareCrepuscule" };
export const WAR_HORN = "jeu:corDeGuerre";
// Sound groups to load with the game (the drums are music, see MUSIC.warDrums).
export const ARENA_SOUND_RECIPES = [...Object.values(ARENA_STINGER), WAR_HORN, ...ANNOUNCER_RECIPES];
const STINGER_VOLUME = 1;
const DRUMS_VOLUME = 0.7;
// The drums come in under the stinger (seconds after the start of the fight), and fade in this long.
const DRUMS_DELAY = 1.5;
const DRUMS_FADE = 3;
const HORN_VOLUME = 0.75;
// Wait before a war horn (seconds): the first after the opening, then at random in this span.
const HORN_FIRST = [18, 30] as const;
const HORN_EVERY = [25, 50] as const;

const between = ([low, high]: readonly [number, number]) => low + Math.random() * (high - low);

export class ArenaAudio {
  private fighting = false;
  private drums: { stop(fade?: number): void } | null = null;
  // Bumped at each start and stop: a loop that arrives after its round is over is stopped at once.
  private round = 0;
  private drumsIn = 0;
  private hornIn = 0;

  constructor() {
    // The drums ready for the first round (loaded after the loading screen, see AudioManager.loadMusic).
    audio.loadMusicLoop(MUSIC.warDrums).catch(() => undefined);
  }

  // Each frame: the phase of the match, the result of the round, one's camp (0 Dawn, 1 Dusk).
  update(dt: number, phase: MatchPhase, roundWinner: number, camp: number) {
    const fighting = phase === "fighting" && roundWinner === ROUND_RUNNING;
    if (fighting && !this.fighting) this.start(camp);
    else if (!fighting && this.fighting) this.stop();
    this.fighting = fighting;
    if (!fighting) return;
    if (this.drumsIn > 0) {
      this.drumsIn -= dt;
      if (this.drumsIn <= 0) this.startDrums();
    }
    this.hornIn -= dt;
    if (this.hornIn <= 0) {
      this.hornIn = between(HORN_EVERY);
      void audio.playTrack(WAR_HORN, { volume: HORN_VOLUME, priority: true });
    }
  }

  private start(camp: number) {
    this.round++;
    void audio.playTrack(ARENA_STINGER[camp] ?? ARENA_STINGER[0], { volume: STINGER_VOLUME, priority: true });
    this.drumsIn = DRUMS_DELAY;
    this.hornIn = between(HORN_FIRST);
  }

  private startDrums() {
    const round = this.round;
    void audio.playMusicLoop(MUSIC.warDrums, DRUMS_VOLUME, DRUMS_FADE).then((drums) => {
      if (round === this.round && this.fighting) this.drums = drums;
      else drums?.stop(0.1);
    });
  }

  private stop() {
    this.round++;
    this.drumsIn = 0;
    this.drums?.stop();
    this.drums = null;
  }

  dispose() {
    this.stop();
    this.fighting = false;
  }
}
