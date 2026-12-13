// Remontée des erreurs du jeu publié vers Sentry (décidé le 2026-12-06) : erreurs seulement, ni suivi des performances
// (la télémétrie du serveur s'en charge, voir renderScale.ts) ni rejeu de session. Organisation Sentry hébergée aux
// États-Unis (choix de l'utilisateur) : aucune donnée personnelle (ni pseudo, ni adresse IP : option « Prevent Storing
// of IP Addresses » de l'organisation).
//
// Chargé après le démarrage du jeu (import dynamique) : le kit ne pèse pas sur le premier affichage. Il ne travaille
// que quand une erreur survient ; pas de fil d'Ariane des clics ni de la console. Garde-fou : un même message n'est
// envoyé qu'une fois par visite, et MAX_PER_MINUTE rapports par minute au plus (une erreur à chaque image ne doit ni
// ralentir le jeu ni épuiser le quota).
//
// Seulement en production (pas en développement ni sur localhost). La version du jeu (VITE_RELEASE, l'empreinte du
// commit) relie chaque erreur au déploiement et à ses source maps (envoyées par @sentry/vite-plugin, voir
// vite.config.ts).

import { isStaleVersion } from "./staleChunks";

// Adresse d'envoi du projet « arena » : publique par nature (elle figure dans le code de toute page qui l'utilise).
const DSN = "https://81bc8a831d9b36741c140991aed4c4ae@o235698.ingest.us.sentry.io/4512555967840256";
const MAX_PER_MINUTE = 5;

// Last time the page was hidden or left (other app, locked screen, closed tab): network requests cut off then fail
// ("Load failed", "Failed to fetch") without any bug. Recorded from the start, before the kit loads.
let lastHiddenAt = 0;
// Last time the page became visible again after being hidden.
let lastShownAt = 0;
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") lastHiddenAt = Date.now();
    else if (lastHiddenAt) lastShownAt = Date.now();
  });
  addEventListener("pagehide", () => (lastHiddenAt = Date.now()));
}
// A network failure this close to the page being hidden, or to its return, counts as caused by leaving: a phone
// suspends the page in the background, and its cut-off requests often fail only when the player comes back.
const LEFT_WINDOW_MS = 30_000;
// Browser fetch failures, failed module imports, and Babylon loader failures with no HTTP status (request cut off).
const NETWORK_ERROR =
  /load failed|failed to fetch|networkerror|network error|importing a module script failed|dynamically imported module|unable to load from|loadfileerror.*status 0/i;

// Context tags of an error: was the page visible, how long since it was hidden, was the device online, is it a network
// failure. A network failure after the page was left (or offline) is grouped in one Sentry issue, archived there: kept
// and counted, without raising an alert.
function contextOf(text: string): { tags: Record<string, string>; left: boolean } {
  const hiddenAgo = lastHiddenAt ? Date.now() - lastHiddenAt : null;
  const hidden = document.visibilityState === "hidden";
  const online = navigator.onLine;
  const network = NETWORK_ERROR.test(text);
  const now = Date.now();
  const recentlyHidden = (hiddenAgo !== null && hiddenAgo < LEFT_WINDOW_MS) || (lastShownAt > 0 && now - lastShownAt < LEFT_WINDOW_MS);
  return {
    tags: {
      page_visible: String(!hidden),
      hidden_ago: hiddenAgo === null ? "never" : hiddenAgo < 5_000 ? "<5s" : hiddenAgo < LEFT_WINDOW_MS ? "<30s" : ">30s",
      online: String(online),
      network_error: String(network),
    },
    left: network && (hidden || recentlyHidden || !online),
  };
}

// Errors reported before the kit is loaded (or while it loads), sent once it is ready.
let capture: ((error: unknown) => void) | null = null;
const pending: unknown[] = [];

// Reports an error the game caught itself (the crash screen): uncaught ones are picked up by Sentry's global handlers.
export function reportError(error: unknown) {
  if (capture) capture(error);
  else if (pending.length < MAX_PER_MINUTE) pending.push(error);
}

// Hosts of the published game. Anything else (vite dev, npm run preview:mobile on a LAN address, an Amp orb, a
// tunnel) is a development copy whose errors must not reach Sentry.
const PRODUCTION_HOSTS = ["twilightrift.io", "winorwipe.com"];

function isPublishedGame(): boolean {
  // VITE_RELEASE is only set by the deploy workflow's build (.github/workflows/deploy.yml).
  if (!import.meta.env.PROD || !import.meta.env.VITE_RELEASE) return false;
  const host = location.hostname;
  return PRODUCTION_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function startErrorReporting() {
  if (!isPublishedGame()) return;
  void import("./sentryClient")
    .then((Sentry) => {
      const seen = new Set<string>();
      let windowStart = 0;
      let sent = 0;
      Sentry.init({
        dsn: DSN,
        release: import.meta.env.VITE_RELEASE,
        environment: "production",
        // Aucune donnée personnelle : ni utilisateur, ni cookies, ni en-têtes, ni corps de requêtes, ni paramètres d'adresse
        // (l'invitation y met l'identifiant de la partie).
        dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
        // Pas de suivi des performances (pas de tracesSampleRate : le suivi n'est pas chargé) ni de rejeu.
        integrations: (defaults) => [
          // Ni fil d'Ariane de la console, ni celui des clics : le reste (requêtes, changements de page) suffit.
          ...defaults.filter((integration) => integration.name !== "Breadcrumbs" && integration.name !== "Console"),
          Sentry.breadcrumbsIntegration({ dom: false }),
        ],
        async beforeSend(event, hint) {
          // Errors of a tab running an outdated version, about to reload (staleChunks.ts).
          if (await isStaleVersion()) return null;
          const error = hint.originalException;
          // Clé stable d'une même erreur (le nom et le message, ou le type et la valeur relevés par Sentry).
          const exception = event.exception?.values?.[0];
          const message =
            error instanceof Error
              ? `${error.name}: ${error.message}`
              : String(event.message ?? (exception ? `${exception.type}: ${exception.value}` : String(error)));
          const context = contextOf(message);
          // A failure after leaving the page and the same message while playing are counted apart.
          const key = `${context.left ? "left" : "live"} ${message}`;
          if (seen.has(key)) return null;
          const now = Date.now();
          if (now - windowStart > 60_000) {
            windowStart = now;
            sent = 0;
          }
          if (sent >= MAX_PER_MINUTE) return null;
          seen.add(key);
          sent++;
          event.tags = { ...event.tags, ...context.tags };
          if (context.left) {
            event.fingerprint = ["network-error-page-left"];
            event.level = "warning";
            event.tags.cause = navigator.onLine ? "page_left" : "offline";
          }
          return event;
        },
      });
      Sentry.setTags(deviceTags());
      capture = (error) => Sentry.captureException(error);
      pending.splice(0).forEach(capture);
    })
    .catch(() => {
      // Kit introuvable (bloqueur de publicités, réseau) : le jeu continue sans remontée d'erreurs.
    });
}

// Indices sur l'appareil, sans identifier personne : taille d'écran arrondie à 50 px, densité, tactile, cœurs.
function deviceTags(): Record<string, string> {
  const round = (value: number) => String(Math.round(value / 50) * 50);
  return {
    screen: `${round(screen.width)}x${round(screen.height)}`,
    dpr: String(Math.round(devicePixelRatio * 100) / 100),
    touch: String(matchMedia("(pointer: coarse)").matches),
    cores: String(navigator.hardwareConcurrency ?? "?"),
  };
}
