// Lien d'invitation (sans import.meta.env : le store, chargé par les tests sous Node, l'importe).

// Invitation : la partie et l'équipe de celui qui invite.
export interface Invite {
  roomId: string;
  team: number;
}

// Paramètres du lien d'invitation dans l'adresse de la page.
const INVITE_ROOM = "partie";
const INVITE_TEAM = "equipe";

// Lien d'invitation à partager (WhatsApp, Discord…) : la page d'accueil du jeu, avec la partie et l'équipe.
export function inviteLink(invite: Invite): string {
  const url = new URL("/", window.location.origin);
  url.searchParams.set(INVITE_ROOM, invite.roomId);
  url.searchParams.set(INVITE_TEAM, String(invite.team));
  // Source for player return measurement (see visitor.ts): a friend who came through an invite.
  url.searchParams.set("src", "invite");
  return url.toString();
}

// Invitation lue dans l'adresse de la page, retirée aussitôt de l'adresse (un rechargement ne la réutilise pas).
export function takeInviteFromUrl(): Invite | null {
  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const roomId = url.searchParams.get(INVITE_ROOM);
  const team = Number(url.searchParams.get(INVITE_TEAM));
  if (!roomId) return null;
  url.searchParams.delete(INVITE_ROOM);
  url.searchParams.delete(INVITE_TEAM);
  window.history.replaceState(null, "", url.toString());
  return team === 0 || team === 1 ? { roomId, team } : null;
}
