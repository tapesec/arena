import { openSync, writeSync } from "node:fs";

// Événements de jeu pour l'observabilité : une ligne JSON par événement dans TELEMETRY_FILE (en production
// /var/log/arena/events.log, envoyé à CloudWatch Logs par l'agent CloudWatch ; voir infra/main/observability.tf, qui en
// tire les métriques et le tableau de bord). Sans TELEMETRY_FILE (développement, tests), rien n'est écrit.
//
// Personal data: no IP address, no nickname. Only the browser family, the class played, counters, and, for player
// return measurement (decided 2026-12-10), an ID drawn at random in the browser (tied to no nickname or IP address),
// with its first-visit day and source (see visitorOf, and client/src/visitor.ts).

// A player counts as active from this many actions in a match (the others: a tab opened then left alone, a robot).
export const ACTIVE_PLAYER_ACTIONS = 5;

// Fréquence des relevés (joueurs connectés, en partie).
const SNAPSHOT_INTERVAL_MS = 60_000;

type Fields = Record<string, string | number | boolean | null>;

// Descripteur du fichier, ouvert au premier événement ; null : télémétrie désactivée (pas de fichier, ou erreur).
let output: number | null | undefined;

// Une erreur d'écriture (disque plein, droits…) ne doit jamais arrêter le jeu : la télémétrie se désactive.
function disable(error: unknown): null {
  console.error(`Télémétrie désactivée : ${error instanceof Error ? error.message : String(error)}`);
  output = null;
  return null;
}

function fileDescriptor(): number | null {
  if (output === undefined) {
    const file = process.env.TELEMETRY_FILE;
    try {
      output = file ? openSync(file, "a") : null;
    } catch (error) {
      return disable(error);
    }
  }
  return output;
}

// Écriture synchrone : quelques lignes par minute, et rien n'est perdu quand le serveur s'arrête (process.exit).
export function telemetry(event: string, fields: Fields = {}): void {
  const fd = fileDescriptor();
  if (fd === null) return;
  try {
    writeSync(fd, `${JSON.stringify({ ts: new Date().toISOString(), event, ...fields })}\n`);
  } catch (error) {
    disable(error);
  }
}

// Famille de navigateur tirée du User-Agent (HeadlessChrome : navigateur automatisé, donc probablement un robot).
export function browserFamily(userAgent: string | null | undefined): { browser: string; mobile: boolean } {
  const ua = userAgent ?? "";
  const mobile = /Mobi|Android|iPhone|iPad/i.test(ua);
  const browser = /HeadlessChrome/.test(ua)
    ? "HeadlessChrome"
    : /Edg\//.test(ua)
      ? "Edge"
      : /OPR\/|Opera/.test(ua)
        ? "Opera"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Chrome\/|CriOS\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : ua
                ? "Autre"
                : "Inconnu";
  return { browser, mobile };
}

// Visitor ID sent by the browser when joining a game: kept only if it has the expected shape (a UUID, a plausible
// first-visit day, a source of a few safe characters); otherwise nothing. The fields join the "join" and
// "player_result" events.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SOURCE = /^[a-z0-9._-]{1,64}$/;
// Earliest accepted first-visit day (2026-01-01), and allowed lead over the server clock (days).
const FIRST_DAY = 20454;
const CLOCK_SLACK = 1;
export function visitorOf(options: unknown, today: number): { visitor: string; since: number; src: string } | Record<string, never> {
  const value = (options as { visitor?: unknown } | null)?.visitor as { id?: unknown; since?: unknown; src?: unknown } | undefined;
  if (!value || typeof value !== "object") return {};
  const { id, since, src } = value;
  if (typeof id !== "string" || !UUID.test(id)) return {};
  if (typeof since !== "number" || !Number.isInteger(since) || since < FIRST_DAY || since > today + CLOCK_SLACK) return {};
  return { visitor: id, since, src: typeof src === "string" && SOURCE.test(src) ? src : "unknown" };
}

// The visit (one opening of the page) a player joins from, the same as in the home screen events ("session"): it ties the
// steps of the conversion funnel together. Kept only if it is a UUID.
export function visitOf(options: unknown): { session: string } | Record<string, never> {
  const session = (options as { session?: unknown } | null)?.session;
  return typeof session === "string" && UUID.test(session) ? { session } : {};
}

// What led this player into the room (see client/src/network.ts, Entry).
const ENTRIES = new Set(["home", "invite", "link", "again", "watch", "rejoin"]);
export function entryOf(options: unknown): string {
  const from = (options as { from?: unknown } | null)?.from;
  return typeof from === "string" && ENTRIES.has(from) ? from : "unknown";
}

// Salles ouvertes, pour les relevés réguliers.
export interface RoomSnapshot {
  humans: number;
  inMatch: boolean;
}

const rooms = new Map<string, () => RoomSnapshot>();

export function trackRoom(roomId: string, snapshot: () => RoomSnapshot): void {
  rooms.set(roomId, snapshot);
}

export function untrackRoom(roomId: string): void {
  rooms.delete(roomId);
}

export function snapshot(): Fields {
  let online = 0;
  let inMatch = 0;
  let matches = 0;
  for (const read of rooms.values()) {
    const room = read();
    online += room.humans;
    if (room.inMatch) {
      inMatch += room.humans;
      matches++;
    }
  }
  return { online, in_match: inMatch, matches, rooms: rooms.size };
}

// Relevé toutes les minutes, même à zéro joueur (la courbe du tableau de bord reste continue).
export function startSnapshots(): void {
  if (fileDescriptor() === null) return;
  setInterval(() => telemetry("snapshot", snapshot()), SNAPSHOT_INTERVAL_MS).unref();
}

// Accueil du jeu (entonnoir avant la partie, décidé le 2026-12-12) : événements envoyés par la page (client
// homeEvents.ts) sur POST /events, avant toute connexion à une salle. Seuls ces événements et ces champs passent, bornés ;
// le navigateur est tiré du User-Agent, comme en partie. Pas d'adresse IP ni de pseudo. « session » : un identifiant tiré
// au hasard à chaque ouverture de la page, gardé en mémoire seulement ; le visiteur (visitorOf) n'existe qu'après la
// première partie.
const HOME_EVENTS = new Set(["home_view", "home_click", "home_leave"]);
const HOME_BUTTONS = new Set(["play", "language", "credits", "discord", "friends", "rooms", "join", "create", "watch"]);
const HOME_AUTO = new Set(["play", "none"]);
const LANGUAGE = /^[a-z]{2}$/;
export function sanitizeHomeEvent(message: unknown, userAgent: string | undefined, today: number): Fields | null {
  const m = (message ?? {}) as Record<string, unknown>;
  if (typeof m.event !== "string" || !HOME_EVENTS.has(m.event)) return null;
  if (typeof m.session !== "string" || !UUID.test(m.session)) return null;
  const fields: Fields = { event: m.event, session: m.session, ...browserFamily(userAgent) };
  const seconds = m.seconds;
  if (typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 && seconds <= 86_400) fields.seconds = Math.round(seconds);
  // (1, not true: compared as is by Logs Insights.)
  if (m.linked === true) fields.linked = 1;
  if (typeof m.first === "boolean") fields.first = m.first;
  if (typeof m.lang === "string" && LANGUAGE.test(m.lang)) fields.lang = m.lang;
  if (m.event === "home_click") {
    if (typeof m.button !== "string" || !HOME_BUTTONS.has(m.button)) return null;
    fields.button = m.button;
  }
  if (m.event === "home_view" && typeof m.auto === "string" && HOME_AUTO.has(m.auto)) fields.auto = m.auto;
  Object.assign(fields, visitorOf(m, today));
  // Source de cette visite (lien de campagne, site d'origine), pas celle de la première visite du visiteur.
  if (typeof m.src === "string" && SOURCE.test(m.src)) fields.src = m.src;
  return fields;
}

// Garde-fou contre l'envoi en masse : au plus HOME_EVENTS_PER_MINUTE événements de l'accueil par minute pour tout le
// serveur (une poignée par visite) ; au-delà, ignorés jusqu'à la minute suivante.
const HOME_EVENTS_PER_MINUTE = 600;
let homeWindow = 0;
let homeCount = 0;
export function homeEventAllowed(now = Date.now()): boolean {
  const minute = Math.floor(now / 60_000);
  if (minute !== homeWindow) {
    homeWindow = minute;
    homeCount = 0;
  }
  return ++homeCount <= HOME_EVENTS_PER_MINUTE;
}
