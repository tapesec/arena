import { openSync, writeSync } from "node:fs";
import type { MoveInput } from "@arena/shared";

// Événements de jeu pour l'observabilité : une ligne JSON par événement dans TELEMETRY_FILE (en production
// /var/log/arena/events.log, envoyé à CloudWatch Logs par l'agent CloudWatch ; voir infra/main/observability.tf, qui en
// tire les métriques et le tableau de bord). Sans TELEMETRY_FILE (développement, tests), rien n'est écrit.
//
// Personal data: no IP address, no nickname. Only the browser family, the class played, counters, and, for player
// return measurement (decided 2026-12-10), an ID drawn at random in the browser (tied to no nickname or IP address),
// with its first-visit day and source (see visitorOf, and client/src/visitor.ts).

// Un joueur est « actif » à partir de ce nombre d'actions dans une partie (les autres : onglet ouvert puis abandonné,
// robot).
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

// Actions d'un joueur pendant une partie : commencer à se déplacer, lancer une compétence, choisir une cible, activer
// l'attaque, donner un ordre aux bots. Les entrées de déplacement arrivent en continu : seul le début d'un mouvement
// compte.
export class ActionCounter {
  private counts = new Map<string, number>();
  private moving = new Map<string, boolean>();

  move(id: string, input: MoveInput): void {
    const moving = input.up || input.down || input.left || input.right;
    if (moving && !this.moving.get(id)) this.add(id);
    this.moving.set(id, moving);
  }

  add(id: string): void {
    this.counts.set(id, (this.counts.get(id) ?? 0) + 1);
  }

  get(id: string): number {
    return this.counts.get(id) ?? 0;
  }

  forget(id: string): void {
    this.counts.delete(id);
    this.moving.delete(id);
  }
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

// Performances d'affichage envoyées par le client (packages/client/src/game/renderScale.ts) : densité de l'écran,
// densité du rendu, images/s moyennes et basses (10e centile), baisses de résolution tentées et annulation de la
// dernière (1 : sans effet, le processeur freine). Valeurs bornées et arrondies ; null si le message est invalide.
export interface RenderPerf {
  dpr: number;
  scale: number;
  fps: number;
  fps_low: number;
  drops: number;
  reverted: number;
  // Vitesse de calcul de l'appareil (client renderScale.ts, cpuBenchmark), en ms : environ 2 sur un Mac récent.
  cpu_ms?: number;
  // 1 if the browser gives a WebGPU adapter, 0 otherwise (client renderScale.ts, detectWebGpu).
  webgpu?: number;
  // Engine the game drew with (client game/engine.ts): "webgpu" only in the trial behind ?webgpu.
  renderer?: "webgl" | "webgpu";
  // Détail moyen d'une image (voir client renderScale.ts, breakdown) : « ms_<partie> » en millisecondes, « draws ».
  [part: `ms_${string}`]: number;
  draws?: number;
}

// Détail d'une image : 40 clés au plus, « ms_ » suivi de lettres, chiffres et soulignés (30 caractères au plus).
const BREAKDOWN_KEY = /^ms_[a-z0-9_]{1,30}$/;
const MAX_BREAKDOWN_KEYS = 40;

export function sanitizePerf(message: unknown): RenderPerf | null {
  const m = (message ?? {}) as Record<string, unknown>;
  const num = (value: unknown, min: number, max: number, digits = 0) =>
    typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? Number(value.toFixed(digits)) : null;
  const perf = {
    dpr: num(m.dpr, 0.25, 8, 2),
    scale: num(m.scale, 0.25, 8, 2),
    fps: num(m.fps, 0, 1000),
    fps_low: num(m.fpsLow, 0, 1000),
    drops: num(m.drops, 0, 10),
    reverted: num(m.reverted, 0, 1),
  };
  if (!Object.values(perf).every((v) => v !== null)) return null;
  const result = perf as RenderPerf;
  const cpu = num(m.cpuMs, 0, 1000, 1);
  if (cpu !== null) result.cpu_ms = cpu;
  if (m.webgpu === 0 || m.webgpu === 1) result.webgpu = m.webgpu;
  if (m.renderer === "webgl" || m.renderer === "webgpu") result.renderer = m.renderer;
  const breakdown = m.breakdown;
  if (breakdown && typeof breakdown === "object" && !Array.isArray(breakdown)) {
    let kept = 0;
    for (const [key, value] of Object.entries(breakdown as Record<string, unknown>)) {
      if (kept >= MAX_BREAKDOWN_KEYS) break;
      if (key === "draws") {
        const draws = num(value, 0, 100000);
        if (draws !== null) result.draws = draws;
        continue;
      }
      const ms = num(value, 0, 10000, 1);
      if (!BREAKDOWN_KEY.test(key) || ms === null) continue;
      result[key as `ms_${string}`] = ms;
      kept++;
    }
  }
  return result;
}

// Banc de mesure des performances du client (?bench, voir client game/perfBench.ts) : images/s et durée des images à
// chaque étape. Étapes connues seulement, valeurs bornées ; aplati en champs « <étape>_fps », « <étape>_ms »…
const BENCH_STEPS: Record<string, string> = {
  complet: "full",
  "sans interface": "no_hud",
  "sans ombres": "no_shadows",
  "sans particules": "no_particles",
  "sans squelettes": "no_skeletons",
  "sans décor": "no_decor",
  "sans herbe": "no_grass",
  "résolution 1": "res1",
  "résolution minuscule": "res_tiny",
  "rendu arrêté": "no_render",
  "complet (fin)": "full_end",
};
export function sanitizeBench(message: unknown): Record<string, number> | null {
  const results = (message as { results?: unknown } | null)?.results;
  if (!Array.isArray(results) || results.length > 20) return null;
  const fields: Record<string, number> = {};
  for (const result of results) {
    const r = (result ?? {}) as Record<string, unknown>;
    const key = typeof r.step === "string" ? BENCH_STEPS[r.step] : undefined;
    if (!key) continue;
    for (const [name, value] of [["fps", r.fps], ["ms", r.ms], ["ms_high", r.msHigh]] as const) {
      if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 10000) fields[`${key}_${name}`] = Number(value.toFixed(1));
    }
  }
  return Object.keys(fields).length ? fields : null;
}

// Accueil du jeu (entonnoir avant la partie, décidé le 2026-12-12) : événements envoyés par la page (client
// homeEvents.ts) sur POST /events, avant toute connexion à une salle. Seuls ces événements et ces champs passent, bornés ;
// le navigateur est tiré du User-Agent, comme en partie. Pas d'adresse IP ni de pseudo. « session » : un identifiant tiré
// au hasard à chaque ouverture de la page, gardé en mémoire seulement ; le visiteur (visitorOf) n'existe qu'après la
// première partie ou le premier tutoriel.
const HOME_EVENTS = new Set(["home_view", "home_click", "home_leave"]);
const HOME_BUTTONS = new Set(["play", "training", "language", "credits"]);
const HOME_AUTO = new Set(["training", "play", "none"]);
const LANGUAGE = /^[a-z]{2}$/;
export function sanitizeHomeEvent(message: unknown, userAgent: string | undefined, today: number): Fields | null {
  const m = (message ?? {}) as Record<string, unknown>;
  if (typeof m.event !== "string" || !HOME_EVENTS.has(m.event)) return null;
  if (typeof m.session !== "string" || !UUID.test(m.session)) return null;
  const fields: Fields = { event: m.event, session: m.session, ...browserFamily(userAgent) };
  const seconds = m.seconds;
  if (typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 && seconds <= 86_400) fields.seconds = Math.round(seconds);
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
