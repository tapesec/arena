// Private rooms of the 3v3 (gdd-3v3.md, "Salons privés"): a code shared as a link gathers friends from match to match.

// Where the link carries the code: https://twilightrift.io/?party=CODE
export const PARTY_PARAM = "party";
// Name of the private rooms on the server.
export const PARTY_ROOM = "party3v3";
// A player gone without leaving (closed tab, lost connection, end screen) keeps their place this long (seconds).
export const PARTY_GRACE = 60;

// Without the letters and digits read one for another (0/O, 1/I/L).
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LENGTH = 8;
const CODE = new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`);

export function newPartyCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return [...bytes].map((byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

// The code as typed or read from a link, or null.
export function cleanPartyCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return CODE.test(code) ? code : null;
}

// Password of a room: letters and digits, without accents nor capitals, so it can be said aloud.
export const PASSWORD_MAX_LENGTH = 16;
export const cleanPassword = (value: unknown): string =>
  typeof value !== "string" ? "" : value.slice(0, 64).normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, PASSWORD_MAX_LENGTH);

// A room of the list (GET /rooms). id: a number, never its code, which is enough to come in.
export interface OpenRoom {
  id: string;
  host: string;
  // Places taken in each camp.
  camps: [number, number];
  locked: boolean;
  // The match being played: its round, and the rounds won by each camp.
  match: { round: number; wins: [number, number] } | null;
}
// Why one does not come in from the list: room gone, no place left, excluded by its host, wrong password, too many tries.
export type EnterRefusal = "gone" | "full" | "kicked" | "wrong" | "wait";
// Why one cannot watch it: gone, no match yet (ask again a little later), no seat left in the stands, excluded by its host.
export type WatchRefusal = "gone" | "waiting" | "full" | "kicked";
// Seats for those who watch a match.
export const MAX_WATCHERS = 12;

// Where a member of a private room is: in its lobby, in the match being played, or gone for a moment.
export type PartyPlace = "lobby" | "match" | "away";

// Announcement of a private room on Discord: "" not possible, "wait" not right now, "ready" its host may ask for it, "on".
export type PartyAnnounce = "" | "wait" | "ready" | "on";
