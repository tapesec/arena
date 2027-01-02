// Who says what, and when, among the two announcers: never two lines at once, the most important when several come
// together. No sound here (see announcer.ts), so that it can be tested.
import type { KillEvent, KillFeat } from "@arena/shared";
import { CHARACTER_NAMES } from "../characters";
import { CROWD_LINES, VICTORY_LINES, VOICES, WELCOME, WORDS, featLine, killLine, voiceFile } from "./announcerLines";

// A death is announced this long after it (s): what falls together is judged together, and the seal breaks first.
const GATHER = 0.3;
// A death still unsaid after this long (s), because another line was being said, is old news.
const STALE = 3.5;
// The breath between the last death of the match and the name of the winners (s).
const BREATH = 0.25;
// While a file starts, before its length is known (s).
const STARTING = 3;

const RANK: Record<KillFeat | "kill", number> = { kill: 0, firstBlood: 1, double: 2, wipe: 3, lastStanding: 4 };

export type Word = keyof typeof WORDS;
export type CrowdAct = keyof typeof CROWD_LINES;

interface Pending {
  line: string;
  rank: number;
  at: number;
  // Who the line says is the last one standing.
  standing?: string;
}

export class Commentary {
  private pending: Pending | null = null;
  // A death that a word went before, while another one came: said first.
  private held: Pending | null = null;
  // The line being said is a word.
  private wording = false;
  // It is about this act of the crowd: whatever else there is to say cuts it short.
  private crowding: CrowdAct | null = null;
  // When the last word was said: the time it took does not make a death older (see age).
  private lastWord = { from: -Infinity, until: -Infinity };
  private busyUntil = -Infinity;
  private said = 0;
  // The end of the match, to be told once the last death has been: the winning camp, and what follows the words.
  private finale: { winner: number; at: number; then: () => void; told: boolean } | null = null;
  // What the crowd did that has been talked about, to the end of the line: once in a match for each.
  private crowdTold = new Set<CrowdAct>();
  // The take last said by each killer on each victim.
  private takes = new Map<string, 0 | 1>();

  // say: plays a file (word: that of an ability well timed), and gives how long its words last (s), or null when it could
  // not play.
  constructor(
    private readonly say: (file: string, word: boolean) => Promise<number | null>,
    private readonly random: () => number = Math.random,
    // Silences the line being said, or still loading.
    private readonly stop: () => void = () => {},
  ) {}

  welcome(now: number) {
    this.start(WELCOME, now);
  }

  // What was being said is cut short: the floor is free.
  cut() {
    this.said++;
    this.busyUntil = -Infinity;
    this.crowding = null;
    this.stop();
  }

  // Heard at once or not at all: a word that comes late says nothing any more (it is on the portrait anyway).
  // It goes before a death not announced yet, which waits for it. Gives whether it is said.
  word(word: Word, now: number): boolean {
    if (this.taken(now) || this.held || this.finale) return false;
    this.start(this.voiced(WORDS[word]), now, true);
    return true;
  }

  // The crowd takes part: told the first time it throws each thing (decided on 2027-01-02). The least of what there is to
  // say: when something else is being said, or cuts it short, it is for the next throw of the same thing.
  crowd(act: CrowdAct, now: number) {
    if (this.crowdTold.has(act) || now < this.busyUntil || this.pending || this.held || this.finale) return;
    const lines = CROWD_LINES[act];
    this.start(this.voiced(lines[Math.min(lines.length - 1, Math.floor(this.random() * lines.length))]), now);
    this.crowding = act;
  }

  private taken(now: number): boolean {
    return now < this.busyUntil && !this.crowding;
  }

  kill(event: KillEvent, now: number) {
    const victim = nameOf(event.victimClass, event.victimTeam);
    // The last one standing falls too, at the same moment: there is none.
    if (victim && this.pending?.standing === victim) this.pending = null;
    if (victim && this.held?.standing === victim) this.held = null;
    const next = this.lineOf(event, victim, now);
    // (Without the word, the one before would have been said already.)
    if (next && this.pending && !this.held && this.wording && now < this.busyUntil && now - this.pending.at > GATHER) {
      this.held = this.pending;
      this.pending = null;
    }
    if (next && (!this.pending || next.rank >= this.pending.rank || this.age(this.pending, now) > STALE)) this.pending = next;
  }

  // The match is over: the camp that wins it is named after the line of the last death, then the rest follows (`then`,
  // called once, at once if nothing can be heard).
  matchWon(winner: number, now: number, then: () => void) {
    this.finale = { winner, at: now, then, told: false };
  }

  // The results are shown without waiting any longer: nothing more is said.
  hush() {
    this.finale = null;
    this.pending = null;
    this.held = null;
  }

  // At every frame.
  update(now: number) {
    this.sayPending(now);
    const finale = this.finale;
    // (The last death may still be on its way.)
    if (!finale || this.held || this.pending || now < finale.at + GATHER || now < this.busyUntil + (finale.told ? 0 : BREATH)) return;
    const line = VICTORY_LINES[finale.winner];
    if (!finale.told && line) {
      finale.told = true;
      this.start(this.voiced(line), now);
      return;
    }
    this.finale = null;
    finale.then();
  }

  private sayPending(now: number) {
    const next = this.held ?? this.pending;
    if (!next || now < next.at + GATHER || this.taken(now)) return;
    if (next === this.held) this.held = null;
    else this.pending = null;
    if (this.age(next, now) <= STALE) this.start(this.voiced(next.line), now);
  }

  // How long a death has waited (s), but for a word.
  private age({ at }: Pending, now: number): number {
    return now - at - Math.max(0, this.lastWord.until - Math.max(at, this.lastWord.from));
  }

  private lineOf(event: KillEvent, victim: string | undefined, now: number): Pending | null {
    const feat = event.feat;
    const hero = feat && nameOf(feat.classId, feat.team);
    if (feat && hero) return { line: featLine(feat.kind, hero), rank: RANK[feat.kind], at: now, ...(feat.kind === "lastStanding" && { standing: hero }) };
    // (Nobody's kill: the shrinking zone.)
    const killer = nameOf(event.killerClass ?? "", event.killerTeam);
    if (!killer || !victim || event.killerTeam === event.victimTeam) return null;
    const pair = `${killer}>${victim}`;
    const last = this.takes.get(pair);
    const take = last === undefined ? (this.random() < 0.5 ? 0 : 1) : last === 0 ? 1 : 0;
    const line = killLine(killer, victim, take);
    if (!line) return null;
    this.takes.set(pair, take);
    return { line, rank: RANK.kill, at: now };
  }

  private voiced = (line: string) => voiceFile(VOICES[Math.min(VOICES.length - 1, Math.floor(this.random() * VOICES.length))], line);

  private start(file: string, now: number, word = false) {
    if (this.crowding) {
      if (now < this.busyUntil) this.crowdTold.delete(this.crowding);
      this.cut();
    }
    const turn = ++this.said;
    this.wording = word;
    this.busyUntil = now + STARTING;
    void this.say(file, word).then((seconds) => {
      if (turn !== this.said) return;
      this.busyUntil = now + (seconds ?? 0);
      // (Null: it could not play.)
      if (this.crowding && seconds !== null) this.crowdTold.add(this.crowding);
      if (word) this.lastWord = { from: now, until: this.busyUntil };
    });
  }
}

const nameOf = (classId: string, team: number): string | undefined => CHARACTER_NAMES[classId]?.[team];
