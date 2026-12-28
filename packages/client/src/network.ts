import { Client, type Room } from "@colyseus/sdk";
import type { MatchSeat } from "./store";
import { PARTY_ROOM } from "@arena/shared";
import { partyToken } from "./party";
import { currentVisitor } from "./visitor";

// Par défaut, on passe par la même adresse que la page : en développement, Vite redirige /colyseus vers le serveur de
// jeu ; en production, c'est le serveur de jeu lui-même qui sert la page. Ça fonctionne en local, depuis un autre PC
// du réseau, ou à travers un tunnel ngrok. VITE_SERVER_URL permet de viser directement un autre serveur.
// Version compilée servie par « vite preview » (npm run preview:mobile) : comme en développement, via /colyseus.
const viaVite = import.meta.env.DEV || import.meta.env.VITE_LOCAL_PREVIEW === "1";
const serverUrl = import.meta.env.VITE_SERVER_URL ?? (viaVite ? `${window.location.origin}/colyseus` : window.location.origin);
const client = new Client(serverUrl);
// Événements de l'accueil (voir homeEvents.ts), reçus par le serveur de jeu.
export const EVENTS_URL = `${serverUrl}/events`;

// The 3v3 format, in the gladiator arena (see server/src/SkirmishRoom.ts): the match waiting for players, or a new one.
// skill: the level the opposing bots play at (see SKIRMISH_SKILL), from the difficulty the browser keeps. The visitor ID (see
// visitor.ts) goes with the request, for player return measurement.
export function joinSkirmish(name: string, skill: number): Promise<Room> {
  const visitor = currentVisitor();
  return client.joinOrCreate("arena3v3", visitor ? { name, skill, visitor } : { name, skill });
}

// A private room (see server/src/party.ts): its lobby, opened if it is not.
export async function joinParty(code: string, name: string, skill: number): Promise<Room> {
  const visitor = currentVisitor();
  const options = { code, token: partyToken(), name, skill, ...(visitor && { visitor }) };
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
export async function takeMatchSeat(seat: MatchSeat, code: string, name: string, skill: number): Promise<Room> {
  try {
    return await client.consumeSeatReservation(seat);
  } catch {
    return joinParty(code, name, skill);
  }
}
