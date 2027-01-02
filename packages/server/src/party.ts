import { randomInt } from "node:crypto";
import type { matchMaker } from "colyseus";
import { PARTY_GRACE, SKIRMISH_TEAM_SIZE, newPartyCode, type OpenRoom, type PartyPlace } from "@arena/shared";

// Rooms of the 3v3 (gdd-3v3.md, "Salons"). A Colyseus room is one match; a party is what lasts from one to
// the next: its members and their places, its host, the score of the evening. Kept in memory: a restart of the server
// forgets the score, but the same link opens the party again.

export const PARTY_PLACES = SKIRMISH_TEAM_SIZE * 2;
// A party nobody is in any more is forgotten after this delay (its score with it).
const FORGOTTEN_AFTER_MS = 30 * 60 * 1000;

// Nobody has done anything in the lobby for so long: the room leaves the list, then closes (a forgotten tab).
const UNLISTED_AFTER_MS = 10 * 60 * 1000;
export const CLOSED_AFTER_MS = 30 * 60 * 1000;
// A room opened from the home screen waits this long for its first player. For a shorter while, those who press Play too
// are sent there: two at the same moment play together.
const EXPECTED_MS = 60_000;
const OFFERED_MS = 15_000;

const WORDS = ["amber", "ash", "cedar", "cobalt", "comet", "coral", "crow", "dune", "ember", "fern", "flint", "fox", "frost", "hazel", "iris", "jade", "lotus", "lynx", "maple", "mist", "nova", "onyx", "opal", "otter", "raven", "ruby", "sage", "tiger", "tulip", "zinc"];
export const newPassword = () => WORDS[randomInt(WORDS.length)] + randomInt(10, 100);

export type Refusal = "full" | "kicked";

export interface Member {
  // Number shown to the other members: the token stays secret, it is what gives the place back.
  id: string;
  token: string;
  name: string;
  team: number;
  classId: string;
  // Its composed bar for this class (see shared, writeBar).
  bar: string;
  // Its connections: session, and the match (room) it belongs to.
  sessions: Map<string, string>;
  // Of its last connection, "" if unknown.
  address: string;
  // Last sign of life in a lobby (ms).
  activeAt: number;
  // Without any connection: until when its place is kept (ms).
  keptUntil: number;
}

export interface RunningMatch {
  roomId: string;
  score: () => { round: number; wins0: number; wins1: number };
  // Turns a member out of it.
  expel: (token: string) => void;
  // Holds a connection for a member who comes from the lobby, to take the place of a bot (see SkirmishRoom, entrants).
  reserve: (options: { code: string; token: string; name: string; skill?: number; visitor?: { id: string; since: number; src: string }; session?: string }) => ReturnType<typeof matchMaker.reserveSeatFor>;
  // The same in the stands, or null if they are full.
  watch: (options: { token: string; name: string }) => ReturnType<typeof matchMaker.reserveSeatFor> | null;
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
  // Number in the list of rooms.
  readonly id = `r${STARTED}${++partyCount}`;
  // Asked of those who come from the list ("": open to all). The link is enough: a room opened by a link starts closed.
  password = newPassword();
  // Since when someone is there, and the last sign of life in its lobby.
  openedAt: number;
  activeAt: number;
  // Its first player is on their way: until when it is kept, and offered to others.
  expectedUntil = 0;
  offeredUntil = 0;
  private readonly kickedTokens = new Set<string>();
  private readonly kickedAddresses = new Set<string>();
  private hostToken: string | null = null;
  // Decides while the host is elsewhere, instead of the oldest member there, who did nothing.
  private standInToken: string | null = null;
  private memberCount = 0;

  constructor(
    readonly code: string,
    now: number,
  ) {
    this.emptySince = this.openedAt = this.activeAt = now;
  }

  isKicked(token: string, address = ""): boolean {
    return this.kickedTokens.has(token) || (!this.members.has(token) && this.kickedAddresses.has(address));
  }

  // Why this player cannot come in, or null.
  refusal(token: string, now: number, address = ""): Refusal | null {
    this.sweep(now);
    if (this.isKicked(token, address)) return "kicked";
    return !this.members.has(token) && this.members.size >= PARTY_PLACES ? "full" : null;
  }

  // (After refusal.)
  enter(token: string, sessionId: string, roomId: string, address = "", now = Date.now()): Member {
    let member = this.members.get(token);
    if (!member) {
      member = { id: `m${++this.memberCount}`, token, name: "", team: -1, classId: "", bar: "", sessions: new Map(), address, activeAt: now, keptUntil: 0 };
      if (this.members.size === 0) this.openedAt = now;
      this.members.set(token, member);
    }
    this.hostToken ??= token;
    member.sessions.set(sessionId, roomId);
    // The host is back: next time they are away, the oldest one there decides again.
    if (token === this.hostToken && roomId === this.lobbyId) this.standInToken = null;
    member.address = address;
    this.touch(member, now);
    return member;
  }

  // keep: the place is held for a while (lost connection, end of a match), otherwise it is free at once.
  leave(token: string, sessionId: string, keep: boolean, now: number) {
    const member = this.members.get(token);
    if (!member?.sessions.delete(sessionId) || member.sessions.size > 0) return;
    if (keep) member.keptUntil = now + PARTY_GRACE * 1000;
    else this.remove(token, now);
  }

  touch(member: Member, now: number) {
    member.activeAt = this.activeAt = now;
  }

  // Out, and not let in again as long as the room lasts. (An address shared with someone who stays is not refused.)
  kick(member: Member, now: number) {
    this.kickedTokens.add(member.token);
    this.remove(member.token, now);
    if (member.address && ![...this.members.values()].some((m) => m.address === member.address)) this.kickedAddresses.add(member.address);
  }

  // The one who decides does nothing: another takes over. (A host who is elsewhere remains the host.)
  handOver(member: Member, now: number) {
    if (this.leader() === this.host) this.hostToken = member.token;
    else this.standInToken = member.token;
    this.touch(member, now);
  }

  // Someone is there, or expected back in a moment.
  present(now: number): boolean {
    this.sweep(now);
    return this.members.size > 0;
  }

  // Shown in the list, and offered by "Play".
  listed(now: number): boolean {
    return this.present(now) && (this.match !== null || now - this.activeAt < UNLISTED_AFTER_MS);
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
    const standIn = this.standInToken === null ? undefined : this.members.get(this.standInToken);
    if (standIn && this.placeOf(standIn) === "lobby") return standIn;
    return [...this.members.values()].find((m) => this.placeOf(m) === "lobby") ?? null;
  }

  placeOf(member: Member): PartyPlace {
    const rooms = [...member.sessions.values()];
    if (this.lobbyId !== null && rooms.includes(this.lobbyId)) return "lobby";
    return this.match !== null && rooms.includes(this.match.roomId) ? "match" : "away";
  }

  forgotten(now: number): boolean {
    this.sweep(now);
    return this.members.size === 0 && this.lobbyId === null && this.match === null && now >= this.expectedUntil && now - this.emptySince >= FORGOTTEN_AFTER_MS;
  }

  private remove(token: string, now: number) {
    this.members.delete(token);
    if (this.members.size === 0) this.emptySince = now;
    if (this.hostToken === token) this.hostToken = this.members.keys().next().value ?? null;
  }
}

// Rooms of an earlier start of the server are not mistaken for those of this one.
const STARTED = `${Date.now().toString(36)}-`;
let partyCount = 0;
const parties = new Map<string, Party>();

// The party of this code, opened if it is not: an old link works again.
export function openParty(code: string, now = Date.now()): Party {
  for (const [key, party] of parties) if (party.forgotten(now)) parties.delete(key);
  let party = parties.get(code);
  if (!party) parties.set(code, (party = new Party(code, now)));
  return party;
}

export const findParty = (code: string) => parties.get(code);
// By its number, even out of the list (nobody has touched its lobby for a while).
export const partyById = (id: unknown) => [...parties.values()].find((party) => party.id === id);

// The fullest rooms first, then the oldest; those without a place left at the end.
const listedParties = (now: number) =>
  [...parties.values()]
    .filter((party) => party.listed(now))
    .sort((a, b) => Number(a.members.size >= PARTY_PLACES) - Number(b.members.size >= PARTY_PLACES) || b.members.size - a.members.size || a.openedAt - b.openedAt);

export function openRooms(now = Date.now()): OpenRoom[] {
  return listedParties(now).map((party) => {
    const score = party.match?.score();
    return {
      id: party.id,
      host: party.host?.name ?? "",
      camps: [party.count(0), party.count(1)],
      locked: party.password !== "",
      match: score ? { round: Math.max(1, score.round), wins: [score.wins0, score.wins1] } : null,
    };
  });
}

export const roomById = (id: unknown, now = Date.now()) => listedParties(now).find((party) => party.id === id);

// "Play": the first room open to all with a place for this player, or a new one (create: always a new one).
export function partyToPlay(token: string, address: string, create = false, now = Date.now()): Party {
  if (!create) {
    const open = (party: Party) => party.password === "" && party.refusal(token, now, address) === null;
    const found = listedParties(now).find(open) ?? [...parties.values()].find((party) => now < party.offeredUntil && party.members.size === 0 && open(party));
    if (found) return found;
  }
  const party = openParty(newPartyCode(), now);
  party.password = "";
  party.expectedUntil = now + EXPECTED_MS;
  if (!create) party.offeredUntil = now + OFFERED_MS;
  // (Never joined: forgotten right after.)
  party.emptySince = now - FORGOTTEN_AFTER_MS;
  return party;
}

// Secret drawn by the browser tab, which gives a member their place back.
const TOKEN = /^[0-9a-f]{32}$/;
export const cleanToken = (value: unknown): string | null => (typeof value === "string" && TOKEN.test(value) ? value : null);
