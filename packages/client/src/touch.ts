// Téléphones et tablettes (portage mobile, décidé le 2026-11-30) : écran tactile comme pointeur principal. Un PC
// portable à écran tactile garde la souris comme pointeur principal : il reste en commandes PC.
// La classe "touch" sur <html> sert aux styles propres au tactile.
// En développement, ?touch dans l'adresse force les commandes tactiles sur PC (la souris fait le doigt).
export const IS_TOUCH =
  typeof window !== "undefined" &&
  (window.matchMedia("(pointer: coarse)").matches || (import.meta.env.DEV && new URLSearchParams(window.location.search).has("touch")));

// Moteur WebKit (Safari sur Mac, et tous les navigateurs de l'iPhone et de l'iPad) : son JavaScript et son WebGL sont
// deux à trois fois plus lents que ceux de Chrome sur le même travail (mesuré le 2026-12-06 avec ?bench et ?fps).
// En développement, ?webkit le simule ailleurs. Hors de Vite (tests sous Node, qui a un navigator), import.meta.env
// n'existe pas.
export const IS_WEBKIT =
  typeof navigator !== "undefined" &&
  ((/AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|OPR|Firefox/.test(navigator.userAgent)) ||
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (import.meta.env?.DEV && new URLSearchParams(window.location.search).has("webkit")));

// Appareil à ménager : téléphone, tablette ou moteur WebKit. Les réglages coûteux en calcul (particules d'ambiance…)
// y sont réduits.
export const LOW_POWER = IS_TOUCH || IS_WEBKIT;

const HUD_REFERENCE_HEIGHT = 720;
const HUD_MIN_SCALE = 0.55;

export function setupTouchDevice() {
  if (!IS_TOUCH) return;
  document.documentElement.classList.add("touch");
  // Interface en partie réduite selon la hauteur de l'écran : pensée pour un PC (environ 720 px de haut et plus), elle
  // déborderait d'un téléphone en paysage (330 à 430 px). En attendant une mise en page propre au téléphone.
  const scaleHud = () => {
    const scale = Math.max(HUD_MIN_SCALE, Math.min(1, window.innerHeight / HUD_REFERENCE_HEIGHT));
    document.documentElement.style.setProperty("--hud-scale", scale.toFixed(3));
  };
  scaleHud();
  window.addEventListener("resize", scaleHud);
  // Safari (iPhone, iPad) ignore user-scalable=no : on bloque le zoom à deux doigts nous-mêmes.
  const block = (event: Event) => event.preventDefault();
  document.addEventListener("gesturestart", block);
  document.addEventListener("gesturechange", block);
  document.addEventListener(
    "touchmove",
    (event) => {
      if (event.touches.length > 1) event.preventDefault();
    },
    { passive: false },
  );
  // Double tap : pas de zoom grâce au CSS (touch-action, voir html.touch dans styles.css). Bloquer le touchend ici
  // supprimerait aussi le clic des appuis rapprochés sur les boutons.
}

// Plein écran et paysage, quand le navigateur le permet (à appeler pendant un appui : bouton Jouer).
// Chrome Android : plein écran puis verrouillage en paysage. iPad : plein écran, sans verrouillage. iPhone : ni l'un ni
// l'autre (le jeu ajouté à l'écran d'accueil s'ouvre en plein écran, voir manifest.webmanifest) ; l'écran « Tourne ton
// téléphone » prend le relais en portrait.
export function enterMobileFullscreen() {
  // Seulement sur un vrai écran tactile (pas avec ?touch sur PC).
  if (!window.matchMedia("(pointer: coarse)").matches) return;
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  const lockLandscape = () => {
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    orientation?.lock?.("landscape").catch(() => {});
  };
  if (document.fullscreenElement) return lockLandscape();
  try {
    if (root.requestFullscreen) void root.requestFullscreen({ navigationUI: "hide" }).then(lockLandscape, () => {});
    else root.webkitRequestFullscreen?.();
  } catch {
    // Plein écran refusé : le jeu reste jouable dans la page.
  }
}
