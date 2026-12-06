import { Client, type Room } from "@colyseus/sdk";
import type { Invite } from "./invite";

// Par défaut, on passe par la même adresse que la page : en développement, Vite redirige /colyseus vers le serveur de
// jeu ; en production, c'est le serveur de jeu lui-même qui sert la page. Ça fonctionne en local, depuis un autre PC
// du réseau, ou à travers un tunnel ngrok. VITE_SERVER_URL permet de viser directement un autre serveur.
// Version compilée servie par « vite preview » (npm run preview:mobile) : comme en développement, via /colyseus.
const viaVite = import.meta.env.DEV || import.meta.env.VITE_LOCAL_PREVIEW === "1";
const serverUrl = import.meta.env.VITE_SERVER_URL ?? (viaVite ? `${window.location.origin}/colyseus` : window.location.origin);
const client = new Client(serverUrl);

// Rejoint la partie en attente de joueurs, ou en ouvre une nouvelle, sous le pseudo saisi à l'accueil. Avec un lien
// d'invitation : la partie de celui qui invite, dans son équipe.
export function joinArena(name: string, invite: Invite | null): Promise<Room> {
  return invite ? client.joinById(invite.roomId, { name, team: invite.team }) : client.joinOrCreate("arena", { name });
}
