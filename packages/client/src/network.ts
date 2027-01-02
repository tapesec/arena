import { Client, type Room } from "@colyseus/sdk";
import type { MatchSeat } from "./store";
import { PARTY_ROOM, type EnterRefusal, type OpenRoom, type SentSkill, type WatchRefusal } from "@arena/shared";
import { partyToken } from "./party";
import { currentVisit, currentVisitor } from "./visitor";

// Par défaut, on passe par la même adresse que la page : en développement, Vite redirige /colyseus vers le serveur de
// jeu ; en production, c'est le serveur de jeu lui-même qui sert la page. Ça fonctionne en local, depuis un autre PC
// du réseau, ou à travers un tunnel ngrok. VITE_SERVER_URL permet de viser directement un autre serveur.
// Version compilée servie par « vite preview » (npm run preview:mobile) : comme en développement, via /colyseus.
const viaVite = import.meta.env.DEV || import.meta.env.VITE_LOCAL_PREVIEW === "1";
const serverUrl = import.meta.env.VITE_SERVER_URL ?? (viaVite ? `${window.location.origin}/colyseus` : window.location.origin);
const client = new Client(serverUrl);
// Événements de l'accueil (voir homeEvents.ts), reçus par le serveur de jeu.
export const EVENTS_URL = `${serverUrl}/events`;

// What led into a room, told to the server for the conversion funnel (its list: telemetry.ts, entryOf). home: a button of
// the home screen; invite: the one of an invitation link; link: a direct play link; again: "Play again" at the end of a
// match; watch: from the stands; rejoin: back after a cut, an error, or a match that closed meanwhile.
export type Entry = "home" | "invite" | "link" | "again" | "watch" | "rejoin";

// Rooms open now, for the list of the home screen (see server/src/rooms.ts).
export async function fetchRooms(): Promise<OpenRoom[]> {
  const response = await fetch(`${serverUrl}/rooms`);
  if (!response.ok) throw new Error(`rooms: ${response.status}`);
  return ((await response.json()) as { rooms: OpenRoom[] }).rooms;
}

async function askRoom<Answer = { code?: string; error?: EnterRefusal }>(path: "play" | "enter" | "watch", request: Record<string, unknown>): Promise<Answer> {
  // (Plain text: no preliminary request when the server has another address than the page.)
  const response = await fetch(`${serverUrl}/rooms/${path}`, { method: "POST", body: JSON.stringify({ token: partyToken(), ...request }) });
  if (!response.ok) throw new Error(`rooms/${path}: ${response.status}`);
  return (await response.json()) as Answer;
}

// Code of a room of the list, which lets one in, or why not.
export const enterRoom = (id: string, password: string) => askRoom("enter", { id, password });

// "Play": the best room open to all, or a new one (create: always a new one). onRoom: told its code.
export async function playRoom(create: boolean, name: string, skill: SentSkill, from: Entry, onRoom: (code: string) => void): Promise<Room> {
  for (let tries = 3; ; tries--) {
    const { code } = await askRoom("play", { create });
    if (!code) throw new Error("rooms/play");
    try {
      const room = await joinParty(code, name, skill, from);
      onRoom(code);
      return room;
    } catch (error) {
      // Someone else took its last place meanwhile: the next one.
      if (tries <= 1 || !(error instanceof Error) || error.message !== "full") throw error;
    }
  }
}

// Watching a room (its number in the list, or its code): the match being played, from the stands. Without a match, asked
// again until one starts. onRoom: told its number; onWait: no match for now.
const WATCH_AGAIN_MS = 3000;
export async function watchRoom(room: { id?: string; code?: string }, name: string, events: { stopped: () => boolean; onRoom: (id: string) => void; onWait: () => void }): Promise<Room | null> {
  let waiting = false;
  for (;;) {
    // (A hidden tab asks nothing: the match it would load is not seen.)
    if (!document.hidden || !waiting) {
      const answer = await askRoom<{ id?: string; seat?: MatchSeat; error?: WatchRefusal }>("watch", { ...room, name }).catch((error: unknown) => {
        if (!waiting) throw error;
        return { id: undefined, seat: undefined, error: "waiting" as const };
      });
      if (events.stopped()) return null;
      if (answer.id) events.onRoom(answer.id);
      if (answer.seat) {
        const watched = await client.consumeSeatReservation(answer.seat).catch(() => null);
        if (watched) return watched;
      } else if (answer.error && answer.error !== "waiting") throw new Error(`watch.${answer.error}`);
      if (events.stopped()) return null;
      waiting = true;
      events.onWait();
    }
    await new Promise((resolve) => setTimeout(resolve, WATCH_AGAIN_MS));
    if (events.stopped()) return null;
  }
}

// A room (see server/src/party.ts): its lobby, opened if it is not.
export async function joinParty(code: string, name: string, skill: SentSkill, from: Entry): Promise<Room> {
  const visitor = currentVisitor();
  const session = currentVisit();
  const options = { code, token: partyToken(), name, ...skill, from, ...(visitor && { visitor }), ...(session && { session }) };
  try {
    return await client.joinOrCreate(PARTY_ROOM, options);
  } catch (error) {
    // Its match started just before we came in: the lobby of the next one.
    if (error instanceof Error && error.message === "started") return client.joinOrCreate(PARTY_ROOM, options);
    throw error;
  }
}

// From the lobby of a private room into its match being played: the seat its server holds (message "matchSeat"). The match
// may have ended meanwhile: back to the lobby.
export async function takeMatchSeat(seat: MatchSeat, code: string, name: string, skill: SentSkill): Promise<Room> {
  try {
    return await client.consumeSeatReservation(seat);
  } catch {
    return joinParty(code, name, skill, "rejoin");
  }
}
