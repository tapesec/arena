import type { matchMaker } from "colyseus";
import { PARTY_GRACE, SKIRMISH_TEAM_SIZE, type PartyPlace } from "@arena/shared";

// Private rooms of the 3v3 (gdd-3v3.md, "Salons privés"). A Colyseus room is one match; a party is what lasts from one to
// the next: its members and their places, its host, the score of the evening. Kept in memory: a restart of the server
// forgets the score, but the same link opens the party again.

export const PARTY_PLACES = SKIRMISH_TEAM_SIZE * 2;
// A party nobody is in any more is forgotten after this delay (its score with it).
const FORGOTTEN_AFTER_MS = 30 * 60 * 1000;

export type Refusal = "full";

export interface Member {
  // Number shown to the other members: the token stays secret, it is what gives the place back.
  id: string;
  token: string;
  name: string;
  team: number;
  classId: string;
  // Its connections: session, and the match (room) it belongs to.
  sessions: Map<string, string>;
  // Without any connection: until when its place is kept (ms).
  keptUntil: number;
}

export interface RunningMatch {
  roomId: string;
  score: () => { round: number; wins0: number; wins1: number };
  // Holds a connection for a member who comes from the lobby, to take the place of a bot (see SkirmishRoom, entrants).
  reserve: (options: { code: string; token: string; name: string; skill?: number }) => ReturnType<typeof matchMaker.reserveSeatFor>;
}

export class Party {
  // In order of arrival: the next host is the oldest one.
  readonly members = new Map<string, Member>();
  // Matches won by each camp since the party opened.
  readonly wins: [number, number] = [0, 0];
  // The room where the next match is being prepared, and the match being played.
  lobbyId: string | null = null;
  match: RunningMatch | null = null;
  emptySince: number;
  private hostToken: string | null = null;
  private memberCount = 0;

  constructor(
    readonly code: string,
    now: number,
  ) {
    this.emptySince = now;
  }

  // Why this player cannot come in, or null.
  refusal(token: string, now: number): Refusal | null {
    this.sweep(now);
    return !this.members.has(token) && this.members.size >= PARTY_PLACES ? "full" : null;
  }

  // (After refusal.)
  enter(token: string, sessionId: string, roomId: string): Member {
    let member = this.members.get(token);
    if (!member) {
      member = { id: `m${++this.memberCount}`, token, name: "", team: -1, classId: "", sessions: new Map(), keptUntil: 0 };
      this.members.set(token, member);
    }
    this.hostToken ??= token;
    member.sessions.set(sessionId, roomId);
    return member;
  }

  // keep: the place is held for a while (lost connection, end of a match), otherwise it is free at once.
  leave(token: string, sessionId: string, keep: boolean, now: number) {
    const member = this.members.get(token);
    if (!member?.sessions.delete(sessionId) || member.sessions.size > 0) return;
    if (keep) member.keptUntil = now + PARTY_GRACE * 1000;
    else this.remove(token, now);
  }

  // Places taken in a camp, by those in the lobby and by those still in the match or gone for a moment: everyone finds
  // their camp again.
  count(team: number): number {
    return [...this.members.values()].filter((m) => m.team === team).length;
  }

  // Frees the places kept long enough, as of when they were (nobody may have looked since).
  sweep(now: number) {
    for (const member of [...this.members.values()]) if (member.sessions.size === 0 && now >= member.keptUntil) this.remove(member.token, member.keptUntil);
  }

  get host(): Member | null {
    return this.hostToken === null ? null : (this.members.get(this.hostToken) ?? null);
  }

  // Who decides in the lobby: the host, or, while they are elsewhere, the oldest member there.
  leader(): Member | null {
    const host = this.host;
    if (host && this.placeOf(host) === "lobby") return host;
    return [...this.members.values()].find((m) => this.placeOf(m) === "lobby") ?? null;
  }

  placeOf(member: Member): PartyPlace {
    const rooms = [...member.sessions.values()];
    if (this.lobbyId !== null && rooms.includes(this.lobbyId)) return "lobby";
    return this.match !== null && rooms.includes(this.match.roomId) ? "match" : "away";
  }

  forgotten(now: number): boolean {
    this.sweep(now);
    return this.members.size === 0 && this.lobbyId === null && this.match === null && now - this.emptySince >= FORGOTTEN_AFTER_MS;
  }

  private remove(token: string, now: number) {
    this.members.delete(token);
    if (this.members.size === 0) this.emptySince = now;
    if (this.hostToken === token) this.hostToken = this.members.keys().next().value ?? null;
  }
}

const parties = new Map<string, Party>();

// The party of this code, opened if it is not: an old link works again.
export function openParty(code: string, now = Date.now()): Party {
  for (const [key, party] of parties) if (party.forgotten(now)) parties.delete(key);
  let party = parties.get(code);
  if (!party) parties.set(code, (party = new Party(code, now)));
  return party;
}

// Secret drawn by the browser tab, which gives a member their place back.
const TOKEN = /^[0-9a-f]{32}$/;
export const cleanToken = (value: unknown): string | null => (typeof value === "string" && TOKEN.test(value) ? value : null);
