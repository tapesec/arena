import { Client, type Room } from "@colyseus/sdk";
import type { TrainingOrigin } from "@arena/shared";
import type { Invite } from "./invite";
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

// Joins the game waiting for players, or opens a new one, under the nickname typed on the home screen. With an invite
// link: the inviter's game, in their team. The visitor ID (see visitor.ts) goes with the request, for player return
// measurement.
export function joinArena(name: string, invite: Invite | null): Promise<Room> {
  const visitor = currentVisitor();
  const options = visitor ? { name, visitor } : { name };
  return invite ? client.joinById(invite.roomId, { ...options, team: invite.team }) : client.joinOrCreate("arena", options);
}

// The 3v3 format, in the gladiator arena (see server/src/SkirmishRoom.ts): the match waiting for players, or a new one.
// skill: the level the opposing bots play at (see SKIRMISH_SKILL), from the difficulty the browser keeps.
export function joinSkirmish(name: string, skill: number): Promise<Room> {
  const visitor = currentVisitor();
  return client.joinOrCreate("arena3v3", visitor ? { name, skill, visitor } : { name, skill });
}

// Tutoriel : une salle à soi, sur l'arène d'entraînement (voir server/src/TrainingRoom.ts).
// En développement, ?step=<id> commence à cette étape (le serveur l'ignore en production). L'identifiant de visiteur et
// l'origin (première visite ou bouton de l'accueil) servent à l'entonnoir du tutoriel.
export function joinTraining(name: string, origin: TrainingOrigin): Promise<Room> {
  const step = import.meta.env.DEV ? new URLSearchParams(location.search).get("step") : null;
  const visitor = currentVisitor();
  return client.create("training", { name, origin, ...(visitor && { visitor }), ...(step && { step }) });
}
