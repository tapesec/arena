// The two announcers of the arena, Cora and Tyler: they welcome the crowd, call the deaths (heard by everyone) and say the
// word of an ability used at the right moment (heard by whoever succeeded). What they say and when: commentary.ts.
import { getAbility, SKIRMISH, type KillEvent } from "@arena/shared";
import { assetUrl } from "../assets";
import { audio } from "../audio/AudioManager";
import { CHARACTER_NAMES } from "../characters";
import { VOICES, WELCOME, linesOf, voiceFile } from "./announcerLines";
import { Commentary, type Word } from "./commentary";
import { afterLoadingScreen } from "./loadGate";

const VOLUME = 1;
// The echo at the end of every recording (s): someone else may speak over it.
const ECHO = 0.9;
// A line whose file takes longer than this to come (s) is not said.
const LATE = 1;
// The welcome is for whoever sees the opening from its start: its length must end with the gates (SKIRMISH.gateDelay).
const WELCOME_LATE = 1.5;
// Files downloaded at the same time.
const DOWNLOADS = 4;

const clock = () => performance.now() / 1000;

// The word for an ability used at the right moment (no `timely` field: the dodge of the Bat Swarm).
export const wordFor = (abilityId: string): Word => getAbility(abilityId)?.timely?.against ?? "dodge";

// Files already downloaded, still encoded (decoded when they are said: a few milliseconds, instead of tens of megabytes
// for a whole match). Kept from match to match.
const FILES = new Map<string, Promise<ArrayBuffer | null>>();
function load(file: string): Promise<ArrayBuffer | null> {
  let loading = FILES.get(file);
  if (!loading) {
    loading = fetch(assetUrl(file))
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(String(response.status)))))
      .catch((error: unknown) => {
        console.warn(`Announcer: ${file} did not load`, error);
        // Tried again next time.
        FILES.delete(file);
        return null;
      });
    FILES.set(file, loading);
  }
  return loading;
}

export class Announcer {
  private readonly commentary = new Commentary((file) => this.play(file));
  private playing: { stop(): void } | null = null;
  private prepared = "";
  private disposed = false;
  private welcomed = false;
  // The results of the match are up: a line still loading is not said over them.
  private hushed = false;

  constructor() {
    // Needed as soon as the arena shows, unlike the rest.
    void load(WELCOME);
  }

  // Downloads, behind the game, the lines that these fighters may need.
  prepare(fighters: Iterable<{ classId: string; team: number }>) {
    const teams: [Set<string>, Set<string>] = [new Set(), new Set()];
    for (const { classId, team } of fighters) {
      const name = CHARACTER_NAMES[classId]?.[team];
      if (name) teams[team].add(name);
    }
    if (!teams[0].size || !teams[1].size) return;
    const [dawn, dusk] = teams.map((names) => [...names].sort());
    const key = `${dawn}/${dusk}`;
    if (key === this.prepared) return;
    this.prepared = key;
    const files = linesOf(dawn, dusk).flatMap((line) => VOICES.map((voice) => voiceFile(voice, line)));
    void afterLoadingScreen().then(() => {
      for (let i = 0; i < DOWNLOADS; i++) void this.download(files, key);
    });
  }

  private async download(files: string[], key: string) {
    while (files.length && !this.disposed && key === this.prepared) await load(files.shift()!);
  }

  // The opening of the match is shown, begun `elapsed` seconds ago.
  opening(elapsed: number) {
    if (this.welcomed) return;
    this.welcomed = true;
    if (elapsed <= Math.min(WELCOME_LATE, SKIRMISH.gateDelay)) this.commentary.welcome(clock());
  }

  wellTimed(abilityId: string) {
    this.commentary.word(wordFor(abilityId), clock());
  }

  kill(event: KillEvent) {
    this.commentary.kill(event, clock());
  }

  // then: once the winning camp has been named (or could not be).
  matchWon(winner: number, then: () => void) {
    this.commentary.matchWon(winner, clock(), then);
  }

  hush() {
    this.commentary.hush();
    this.playing?.stop();
    this.playing = null;
    this.hushed = true;
  }

  update() {
    this.commentary.update(clock());
  }

  private async play(file: string): Promise<number | null> {
    const asked = clock();
    const data = await load(file);
    if (!data) return null;
    // (A copy: decoding takes the bytes away.)
    const buffer = await audio.output.context.decodeAudioData(data.slice(0)).catch(() => null);
    if (!buffer || this.disposed || this.hushed || clock() - asked > LATE) return null;
    this.playing = audio.playVoice(buffer, VOLUME);
    return this.playing && clock() - asked + buffer.duration - ECHO;
  }

  dispose() {
    this.disposed = true;
    this.playing?.stop();
    this.playing = null;
  }
}
