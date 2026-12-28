import { existsSync } from "node:fs";
import { join } from "node:path";
import { defineRoom, defineServer, listen } from "colyseus";
import { PARTY_ROOM, SERVER_PORT } from "@arena/shared";
import { announcements } from "./announcements";
import { homeEventsHandler } from "./homeEvents";
import { roomsHandler } from "./rooms";
import { PartyRoom, SkirmishRoom } from "./SkirmishRoom";
import { CLIENT_DIST, createClientServer } from "./staticClient";
import { startSnapshots } from "./telemetry";

// Production (NODE_ENV=production, `npm start`) : le serveur sert aussi la page du jeu construite par `npm run build`.
// Développement : Vite sert la page et redirige /colyseus vers ce serveur.
const PRODUCTION = process.env.NODE_ENV === "production";
if (PRODUCTION && !existsSync(join(CLIENT_DIST, "index.html"))) {
  console.error(`Client introuvable dans ${CLIENT_DIST} : lancer d'abord « npm run build ».`);
  process.exit(1);
}

const server = defineServer({
  rooms: {
    // The 3v3 format, in the gladiator arena.
    arena3v3: defineRoom(SkirmishRoom),
    // The same between friends: one lobby at a time for each code (see party.ts).
    [PARTY_ROOM]: defineRoom(PartyRoom).filterBy(["code"]),
  },
  // Événements de l'accueil (POST /events, voir homeEvents.ts) ; en production, la page du jeu.
  express: (app) => {
    app.use(homeEventsHandler);
    app.use(roomsHandler);
    if (PRODUCTION) app.use(createClientServer());
  },
});

// PORT permet de lancer une autre instance à côté (tests, mise en ligne).
await listen(server, Number(process.env.PORT ?? SERVER_PORT));
startSnapshots();
announcements.start();
server.onBeforeShutdown(() => announcements.closeAll());
