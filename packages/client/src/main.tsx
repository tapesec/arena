import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { CrashBoundary } from "./CrashBoundary";
// Police des titres (Cinzel, licence OFL), hébergée avec le jeu : pas d'appel à Google Fonts (RGPD).
import "@fontsource/cinzel/latin-600.css";
import "@fontsource/cinzel/latin-700.css";
import "@fontsource/cinzel/latin-900.css";
// 3v3 interface: titles (Marcellus) and texts (Barlow), both OFL.
import "@fontsource/marcellus/latin-400.css";
import "@fontsource/barlow/latin-400.css";
import "@fontsource/barlow/latin-600.css";
import "@fontsource/barlow-semi-condensed/latin-400.css";
import "@fontsource/barlow-semi-condensed/latin-600.css";
import "./styles.css";
import "./hud/skirmish/eclipse.css";
import "./hud/skirmish/shop.css";
import "./hud/lobby/lobby.css";
import { setupTouchDevice } from "./touch";
import { startErrorReporting } from "./errorReporting";
import { expireVisitor, markDevBrowser } from "./visitor";
import { reloadOnStaleChunks } from "./staleChunks";

setupTouchDevice();
reloadOnStaleChunks();
// Audience measurement: an ID older than 13 months is erased as soon as the page opens.
expireVisitor();
// Developer link ("?src=dev"): this browser is no longer counted, from this page on.
markDevBrowser();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CrashBoundary>
      <App />
    </CrashBoundary>
  </StrictMode>,
);

// Remontée des erreurs (production) : après le premier affichage.
setTimeout(startErrorReporting, 0);
