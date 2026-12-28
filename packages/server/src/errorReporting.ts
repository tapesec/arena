import { readFileSync } from "node:fs";
import * as Sentry from "@sentry/node";

// Remontée des erreurs du serveur de jeu vers Sentry (décidé le 2026-12-06), en production seulement : erreurs non
// rattrapées du processus (le kit les envoie puis laisse le processus s'arrêter, comme avant ; systemd le relance) et
// erreurs des salles (voir SkirmishRoom.onUncaughtException). Pas de suivi des performances, aucune donnée personnelle.
// Le code tourne tel quel avec tsx : les piles d'appels sont lisibles sans source maps.

// Adresse d'envoi du projet « arena-server ».
const DSN = "https://eb21ea45aed8a997c800687c8b824f01@o235698.ingest.us.sentry.io/4512555976097792";
// Empreinte du commit déployé, écrite par la CI (voir .github/workflows/deploy.yml).
const RELEASE_FILE = new URL("../release.txt", import.meta.url);

// What never leaves with an error. The requests the server makes are not noted either: the address of the Discord webhook
// (see announcements.ts) is a secret.
export const PRIVACY = {
  dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
  integrations: [Sentry.nativeNodeFetchIntegration({ breadcrumbs: false })],
  beforeBreadcrumb: (crumb) => (crumb.category === "http" || crumb.category === "fetch" ? null : crumb),
} satisfies Sentry.NodeOptions;

let started = false;

export function startErrorReporting() {
  if (process.env.NODE_ENV !== "production") return;
  // release.txt is only written by the deploy workflow: a server started elsewhere with NODE_ENV=production (local
  // test, Amp orb) reports nothing.
  let release: string | undefined;
  try {
    release = readFileSync(RELEASE_FILE, "utf8").trim() || undefined;
  } catch {
    release = undefined;
  }
  if (!release) return;
  Sentry.init({ ...PRIVACY, dsn: DSN, release, environment: "production" });
  started = true;
}

// Garde-fou : une erreur de la boucle de simulation se répète à chaque tic (20 par seconde). Un même message (et le même
// endroit) n'est écrit et envoyé qu'une fois par REPEAT_MS.
const REPEAT_MS = 10 * 60_000;
const lastSeen = new Map<string, number>();

// Erreur rattrapée par le jeu (salle qui continue) : envoyée avec l'endroit où elle s'est produite.
export function reportError(error: unknown, where: string) {
  const key = `${where}|${error instanceof Error ? error.message : String(error)}`;
  const now = Date.now();
  if (now - (lastSeen.get(key) ?? -Infinity) < REPEAT_MS) return;
  lastSeen.set(key, now);
  console.error(`Erreur (${where}) :`, error);
  if (started) Sentry.captureException(error, { tags: { where } });
}
