import type { IncomingMessage, ServerResponse } from "node:http";
import { isRobot, visitorEvent } from "./robots";
import { homeEventAllowed, sanitizeHomeEvent } from "./telemetry";

// Corps d'une requête : un événement en JSON, envoyé par navigator.sendBeacon (texte brut, sans pré-vérification CORS).
const MAX_BODY = 2048;

// POST /events : un événement de l'accueil (voir sanitizeHomeEvent), écrit dans la télémétrie. Répond 204 dans tous
// les cas utiles (rien à lire pour la page) ; 413 si le corps est trop long.
export function homeEventsHandler(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  if (req.method !== "POST" || req.url?.split("?")[0] !== "/events") return next();
  let body = "";
  let tooLong = false;
  req.setEncoding("utf8");
  req.on("data", (chunk: string) => {
    if (tooLong) return;
    body += chunk;
    if (body.length > MAX_BODY) tooLong = true;
  });
  req.on("end", () => {
    if (tooLong) {
      res.statusCode = 413;
      res.end();
      return;
    }
    let message: unknown = null;
    try {
      message = JSON.parse(body);
    } catch {
      // Corps illisible : ignoré.
    }
    const fields = sanitizeHomeEvent(message, req.headers["user-agent"], Math.floor(Date.now() / 86_400_000));
    if (fields && homeEventAllowed()) {
      const { event, ...rest } = fields;
      visitorEvent(isRobot(req.headers["x-forwarded-for"], req.socket.remoteAddress, req.headers["user-agent"]), String(event), rest);
    }
    res.statusCode = 204;
    res.end();
  });
}
