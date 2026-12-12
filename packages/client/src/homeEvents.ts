import { currentLanguage } from "./i18n/language";
import { EVENTS_URL } from "./network";
import { trainingDone } from "./hud/TrainingBar";
import { DEV_SOURCE, knownVisitor, measureRefused, sourceOf, type Visitor } from "./visitor";

// Entonnoir de l'accueil (décidé le 2026-12-12) : arrivée sur l'accueil, boutons touchés, départ de la page depuis
// l'accueil, avec le temps écoulé. Envoyés au serveur de jeu (server/src/homeEvents.ts), qui les écrit dans CloudWatch
// avec le reste. Rien si le joueur a refusé la mesure d'audience. « session » : tirée au hasard à l'ouverture de la
// page, gardée en mémoire seulement ; le visiteur (visitor.ts) n'existe qu'après la première partie ou le premier
// tutoriel.
export type HomeButton = "play" | "training" | "language" | "credits";
// Ce que l'accueil a fait de lui-même : tutoriel lancé à la première visite, partie lancée par un lien direct.
export type HomeAuto = "training" | "play" | "none";

const session = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : null;
let shownAt: number | null = null;
// Départ déjà envoyé pour cet affichage de l'accueil.
let leftSent = false;
const pageSource = sourceOf(location.search, document.referrer, location.hostname);

function send(event: string, fields: Record<string, unknown> = {}, visitor: Visitor | null = knownVisitor()) {
  if (!session || measureRefused()) return;
  // Navigateur de développeur (lien ?src=dev une fois) : toutes ses visites sont marquées, comme ses parties.
  const src = visitor?.src === DEV_SOURCE ? DEV_SOURCE : pageSource;
  const body = JSON.stringify({ event, session, lang: currentLanguage(), src, ...(visitor && { visitor }), ...fields });
  try {
    if (navigator.sendBeacon?.(EVENTS_URL, body)) return;
  } catch {
    // Envoi refusé : on tente fetch.
  }
  void fetch(EVENTS_URL, { method: "POST", body, keepalive: true }).catch(() => {});
}

const seconds = () => (shownAt === null ? undefined : (performance.now() - shownAt) / 1000);

// Accueil affiché (première fois de la page, ou retour après une partie).
export function homeShown(auto: HomeAuto) {
  shownAt = performance.now();
  leftSent = false;
  send("home_view", { auto, first: !trainingDone() });
}

// Bouton de l'accueil touché. « Jouer » : le visiteur, créé à ce moment (voir network.ts joinArena), est passé par
// l'appelant.
export function homeClicked(button: HomeButton, visitor?: Visitor | null) {
  send("home_click", { button, seconds: seconds() }, visitor === undefined ? knownVisitor() : visitor);
}

// L'accueil n'est plus affiché (partie, tutoriel).
export function homeHidden() {
  shownAt = null;
}

// Page fermée ou cachée (autre onglet, autre appli) pendant l'accueil, une fois par affichage : sur téléphone, un onglet
// passé en arrière-plan peut être fermé sans autre événement. Le joueur peut donc revenir ensuite : les départs sans
// jouer sont les sessions de home_view sans home_click « play ».
const left = () => {
  if (shownAt === null || leftSent) return;
  leftSent = true;
  send("home_leave", { seconds: seconds() });
};
window.addEventListener("pagehide", left);
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && left());
