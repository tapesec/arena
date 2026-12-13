import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { CrashBoundary } from "./CrashBoundary";
// Police des titres (Cinzel, licence OFL), hébergée avec le jeu : pas d'appel à Google Fonts (RGPD).
import "@fontsource/cinzel/latin-700.css";
import "@fontsource/cinzel/latin-900.css";
import "./styles.css";
import { setupTouchDevice } from "./touch";
import { startErrorReporting } from "./errorReporting";
import { expireVisitor } from "./visitor";
import { reloadOnStaleChunks } from "./staleChunks";

setupTouchDevice();
reloadOnStaleChunks();
// Audience measurement: an ID older than 13 months is erased as soon as the page opens.
expireVisitor();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CrashBoundary>
      <App />
    </CrashBoundary>
  </StrictMode>,
);

// Remontée des erreurs (production) : après le premier affichage.
setTimeout(startErrorReporting, 0);
