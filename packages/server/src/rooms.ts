import type { IncomingMessage, ServerResponse } from "node:http";
import { cleanName, cleanPartyCode, cleanPassword, type EnterRefusal, type WatchRefusal } from "@arena/shared";
import { addressOf } from "./address";
import { cleanToken, findParty, openRooms, partyToPlay, roomById, type Party, type RunningMatch } from "./party";

// The list of rooms, and the ways in (gdd-3v3.md, "Salons"). A room is entered with its code, as with an invitation; the
// list never gives it: it is asked for here, with the password if there is one.
//   GET  /rooms                              { rooms }
//   POST /rooms/play   { token, create? }     { code }  the best room open to all, or a new one
//   POST /rooms/enter  { token, id, password? }  { code } or { error }
//   POST /rooms/watch  { token, name, id | code }  { id, seat } or { id?, error }  a seat in the stands of its match

const MAX_BODY = 1024;

// Wrong passwords, in memory: per room, whoever tries, and per address. (A restart forgets them, but the rooms too.)
const ROOM_TRIES = { max: 20, windowMs: 10 * 60_000, blockMs: 10 * 60_000 };
const ADDRESS_TRIES = { max: 5, windowMs: 10 * 60_000, blockMs: 60_000 };

class Tries<Key> {
  private readonly wrong = new Map<Key, { count: number; since: number; blockedUntil: number }>();
  constructor(private readonly limit: typeof ROOM_TRIES) {}

  blocked(key: Key, now: number): boolean {
    return now < (this.wrong.get(key)?.blockedUntil ?? 0);
  }

  add(key: Key, now: number) {
    for (const [k, t] of this.wrong) if (now - t.since >= this.limit.windowMs && now >= t.blockedUntil) this.wrong.delete(k);
    const tries = this.wrong.get(key) ?? { count: 0, since: now, blockedUntil: 0 };
    this.wrong.set(key, tries);
    if (++tries.count < this.limit.max) return;
    Object.assign(tries, { count: 0, since: now, blockedUntil: now + this.limit.blockMs });
  }
}
const roomTries = new Tries<Party>(ROOM_TRIES);
const addressTries = new Tries<string>(ADDRESS_TRIES);

export function enterRoom(request: { id?: unknown; password?: unknown }, token: string, address: string, now = Date.now()): { code: string } | { error: EnterRefusal } {
  const party = roomById(request.id, now);
  if (!party) return { error: "gone" };
  const refusal = party.refusal(token, now, address);
  if (refusal) return { error: refusal };
  if (party.password && !party.members.has(token)) {
    if (roomTries.blocked(party, now) || addressTries.blocked(address, now)) return { error: "wait" };
    if (cleanPassword(request.password) !== party.password) {
      roomTries.add(party, now);
      addressTries.add(address, now);
      return { error: "wrong" };
    }
  }
  return { code: party.code };
}

type WatchAnswer = { id: string; seat: Awaited<NonNullable<ReturnType<RunningMatch["watch"]>>> } | { id?: string; error: WatchRefusal };

// Watching asks for no password, and gives neither the code nor a place of a player.
export async function watchRoom(request: { id?: unknown; code?: unknown; name?: unknown }, token: string, address: string, now = Date.now()): Promise<WatchAnswer> {
  const code = cleanPartyCode(request.code);
  const party = code ? findParty(code) : roomById(request.id, now);
  if (!party || (code && !party.listed(now))) return { error: "gone" };
  const { id } = party;
  if (party.isKicked(token, address)) return { id, error: "kicked" };
  if (!party.match) return { id, error: "waiting" };
  const name = cleanName(typeof request.name === "string" ? request.name : "") || "?";
  try {
    const seat = await party.match.watch({ token, name });
    return seat ? { id, seat } : { id, error: "full" };
  } catch {
    // The match has just ended.
    return { id, error: "waiting" };
  }
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  let body = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    body += chunk;
    if (body.length > MAX_BODY) return null;
  }
  try {
    const value: unknown = JSON.parse(body);
    return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function roomsHandler(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  const path = req.url?.split("?")[0];
  const answer = (status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  if (path === "/rooms" && req.method === "GET") return answer(200, { rooms: openRooms() });
  if (req.method !== "POST" || !["/rooms/play", "/rooms/enter", "/rooms/watch"].includes(path ?? "")) return next();
  void readJson(req)
    .then(async (body) => {
      const token = cleanToken(body?.token);
      if (!body || !token) return answer(400, { error: "badRequest" });
      const address = addressOf(req.headers["x-forwarded-for"], req.socket.remoteAddress);
      if (path === "/rooms/play") return answer(200, { code: partyToPlay(token, address, body.create === true).code });
      answer(200, path === "/rooms/watch" ? await watchRoom(body, token, address) : enterRoom(body, token, address));
    })
    // (Connection cut while it was read.)
    .catch(() => res.destroy());
}
