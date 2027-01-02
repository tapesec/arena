import { readItem, writeItem } from "./storage";

// Player return measurement (decided 2026-12-10): an ID drawn at random on the first click on "Play" and kept in the
// browser, with the day of that first click and where the player came from. It is tied to nothing else (no nickname,
// no IP address, no account) and is only used to count, per arrival day, the players who come back the next day and
// 7 days later (see scripts/retention.ts). Erased after 13 months, as the CNIL requires for consent-exempt audience
// measurement; players can opt out from the home screen credits. Exception: a developer link ("?src=dev") creates it as
// soon as the page opens (markDevBrowser).

export interface Visitor {
  // Random ID (UUID).
  id: string;
  // Day of the first click on "Play", in days since 1970-01-01 (UTC).
  since: number;
  // Source: the src parameter of a campaign link, else the referring site, else "direct".
  src: string;
}

const KEY = "arena.visitor";
// Value kept when the player opts out.
const OPTED_OUT = "opted-out";
// ID lifetime (days): 13 months at most.
export const VISITOR_LIFETIME_DAYS = 395;
// Source of developers' games ("?src=dev" links): never counted (see server/src/retention.ts).
export const DEV_SOURCE = "dev";
const DAY_MS = 86_400_000;
// This visit: an ID drawn at random when the page opens, kept in memory only. The home screen events carry it, and so does
// each game joined from this page: the conversion funnel (home, lobby, match, next match) counts visits.
const visit = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : null;
// Value returned by readItem when storage cannot be read (distinct from a missing key).
const UNREADABLE = "\u0000";

// UTC day of an instant, in days since 1970-01-01.
export function dayOf(ms: number): number {
  return Math.floor(ms / DAY_MS);
}

// Source of a visit: the src parameter of a campaign link ("?src=reddit"), else the referring site's host name (never
// its path or query; "other" for an IP address or an internal network name), else "direct". Reduced to a few safe
// characters.
export function sourceOf(search: string, referrer: string, ownHost: string): string {
  const src = new URLSearchParams(search).get("src");
  const clean = (value: string) => value.toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 64);
  if (src && clean(src)) return clean(src);
  try {
    const host = new URL(referrer).hostname;
    if (!host || host === ownHost) return "direct";
    if (!host.includes(".") || /^[\d.]+$/.test(host) || host.includes(":")) return "other";
    return clean(host.replace(/^www\./, "")) || "direct";
  } catch {
    // No referrer (typed address, bookmark, app): a direct visit.
    return "direct";
  }
}

export interface VisitorStore {
  read(): string | null;
  write(value: string): void;
}
const browserStore: VisitorStore = { read: () => readItem(KEY, UNREADABLE), write: (value) => writeItem(KEY, value) };

// This browser's visitor, sent with a game: the saved one if under 13 months old, else a new one, saved for later
// visits. null: the player opted out, or the browser keeps nothing (private browsing, blocked storage) — a new visitor
// on every game would skew the figures.
export function currentVisitor(
  now = Date.now(),
  location: { search: string; hostname: string } = window.location,
  referrer = document.referrer,
  store: VisitorStore = browserStore,
): Visitor | null {
  const text = store.read();
  if (text === UNREADABLE || text === OPTED_OUT || refusedNow) return null;
  const today = dayOf(now);
  const saved = parse(text);
  // Developer link: this browser stops counting, even if it already had a visitor.
  const dev = isDevLink(location.search);
  if (saved && today - saved.since < VISITOR_LIFETIME_DAYS && saved.since <= today) {
    if (!dev || saved.src === DEV_SOURCE) return saved;
    const marked = { ...saved, src: DEV_SOURCE };
    store.write(JSON.stringify(marked));
    return marked;
  }
  const visitor: Visitor = { id: randomId(), since: today, src: sourceOf(location.search, referrer, location.hostname) };
  store.write(JSON.stringify(visitor));
  // Write refused (storage full or blocked): no visitor.
  return store.read() === JSON.stringify(visitor) ? visitor : null;
}

const isDevLink = (search: string) => sourceOf(search, "", "") === DEV_SOURCE;

// On page load: opening a developer link ("?src=dev") is enough to stop counting this browser, without a click on
// "Play". Only on that link is an ID saved before the first game. Nothing if the player opted out.
export function markDevBrowser(
  now = Date.now(),
  location: { search: string; hostname: string } = window.location,
  store: VisitorStore = browserStore,
) {
  if (isDevLink(location.search)) currentVisitor(now, location, "", store);
}

// The saved visitor, without creating one (home screen events: before the first click on "Play", there is none, except on a developer link).
export function knownVisitor(now = Date.now(), store: VisitorStore = browserStore): Visitor | null {
  const saved = parse(store.read());
  return saved && dayOf(now) - saved.since < VISITOR_LIFETIME_DAYS && saved.since <= dayOf(now) ? saved : null;
}

// On page load: an ID older than 13 months is erased, even if the player never starts another game.
export function expireVisitor(now = Date.now(), store: VisitorStore = browserStore) {
  const saved = parse(store.read());
  if (saved && dayOf(now) - saved.since >= VISITOR_LIFETIME_DAYS) store.write("");
}

// Opting out of (or back into) audience measurement, from the home screen credits.
// Retenu aussi pour la page en cours : un navigateur qui n'écrit rien (stockage bloqué) respecte le refus jusqu'à sa
// fermeture.
let refusedNow = false;

export function measureRefused(store: VisitorStore = browserStore): boolean {
  return refusedNow || store.read() === OPTED_OUT;
}

// null: the player opted out, or the page is not secure (plain http).
export const currentVisit = (store: VisitorStore = browserStore): string | null => (measureRefused(store) ? null : visit);

export function refuseMeasure(refused: boolean, store: VisitorStore = browserStore) {
  refusedNow = refused;
  store.write(refused ? OPTED_OUT : "");
}

// Random UUID. crypto.randomUUID only exists on secure pages (https, localhost): for a plain-http test from the local
// network, the same format from getRandomValues.
function randomId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function parse(text: string | null): Visitor | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<Visitor>;
    if (typeof value.id === "string" && Number.isInteger(value.since) && typeof value.src === "string") return value as Visitor;
  } catch {
    // Corrupted value: a new visitor.
  }
  return null;
}
