import { ROUND_RUNNING, type MatchPhase } from "@arena/shared";
import { audio } from "../audio/AudioManager";
import { MUSIC } from "./commonSounds";

// Sounds of a 3v3 round (decided on 2026-12-20, in the place of the arena's music): when the fight starts, the
// stinger of one's camp (a fanfare for Dawn, a darker one for Dusk); now and then, a war horn, until
// the round is decided. The music goes from the opening to the end of the match without a stop between the rounds, as it
// takes time to build up (asked on 2026-12-29).
// Written whole ("jeu:" is GAME_SOUND): scripts/deploy-assets.ts finds the sound groups the game uses by their quoted name.
const ARENA_STINGER: Record<number, string> = { 0: "jeu:fanfareAube", 1: "jeu:fanfareCrepuscule" };
export const WAR_HORN = "jeu:corDeGuerre";
// Sound groups to load with the game (the fight's music apart, see MUSIC.fight).
export const ARENA_SOUND_RECIPES = [...Object.values(ARENA_STINGER), WAR_HORN];
const STINGER_VOLUME = 1;
// Louder than its file (about -19 LUFS), to be heard under the crowd and the blows; lowered while an announcer speaks
// (see AudioManager.playVoice).
const MUSIC_VOLUME = 1.3;
const MUSIC_FADE = 1;
// A failed download: asked for again after this long (seconds).
const MUSIC_RETRY = 10;
const HORN_VOLUME = 0.75;
// Wait before a war horn (seconds): the first after the opening, then at random in this span.
const HORN_FIRST = [18, 30] as const;
const HORN_EVERY = [25, 50] as const;

const between = ([low, high]: readonly [number, number]) => low + Math.random() * (high - low);

export class ArenaAudio {
  private fighting = false;
  private music: { stop(fade?: number): void } | null = null;
  private musicOn = false;
  // Bumped at each start and stop of the music: a loop that arrives after its match is over is stopped at once.
  private musicTurn = 0;
  private retryIn = 0;
  private hornIn = 0;

  constructor() {
    // The music ready for the first round (the game does not hold the downloads back yet, see loadGate.ts: it comes with the arena).
    audio.loadMusicLoop(MUSIC.fight).catch(() => undefined);
  }

  // Each frame: the phase of the match, the result of the round, one's camp (0 Dawn, 1 Dusk).
  update(dt: number, phase: MatchPhase, roundWinner: number, camp: number) {
    this.setMusic(phase === "preparation" || phase === "fighting");
    if (this.retryIn > 0 && (this.retryIn -= dt) <= 0) this.startMusic();
    const fighting = phase === "fighting" && roundWinner === ROUND_RUNNING;
    if (fighting && !this.fighting) this.start(camp);
    this.fighting = fighting;
    if (!fighting) return;
    this.hornIn -= dt;
    if (this.hornIn <= 0) {
      this.hornIn = between(HORN_EVERY);
      void audio.playTrack(WAR_HORN, { volume: HORN_VOLUME, priority: true });
    }
  }

  private start(camp: number) {
    void audio.playTrack(ARENA_STINGER[camp] ?? ARENA_STINGER[0], { volume: STINGER_VOLUME, priority: true });
    this.hornIn = between(HORN_FIRST);
  }

  private setMusic(on: boolean) {
    if (on === this.musicOn) return;
    this.musicOn = on;
    this.musicTurn++;
    this.retryIn = 0;
    this.music?.stop();
    this.music = null;
    if (on) this.startMusic();
  }

  private startMusic() {
    const turn = this.musicTurn;
    void audio.playMusicLoop(MUSIC.fight, MUSIC_VOLUME, MUSIC_FADE).then((music) => {
      if (turn !== this.musicTurn) return music?.stop(0.1);
      this.music = music;
      if (!music) this.retryIn = MUSIC_RETRY;
    });
  }

  dispose() {
    this.setMusic(false);
    this.fighting = false;
  }
}
