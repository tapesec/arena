import { readdirSync, readFileSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { parseSoundKey } from "./src/audio/scramble";
import { publishedUrl } from "./src/assets";
import { formatGameMap, type GameMap } from "../shared/src/gameMap";

// Serveur de jeu Colyseus vers lequel Vite redirige les requêtes /colyseus.
const GAME_SERVER_URL = process.env.GAME_SERVER_URL ?? "http://localhost:2567";

// Fichiers lus et enregistrés par la page de réglage animation-lab.html (développement), par /__dev-file/<nom> :
// le calage des animations de compétence et les effets à particules (lus par le jeu), et les demandes d'effets
// adressées à Claude.
const DEV_FILES: Record<string, URL> = {
  animationTuning: new URL("./src/game/animationTuning.json", import.meta.url),
  particleEffects: new URL("./src/game/particleEffects.json", import.meta.url),
  groundMarks: new URL("./src/game/groundMarks.json", import.meta.url),
  objects3d: new URL("./src/game/objects3d.json", import.meta.url),
  // Éditeur d'apparence (onglets Apparence et Placement) : apparences des classes et placements des objets.
  appearances: new URL("./src/game/appearances.json", import.meta.url),
  // « Retouche » tab: touch-ups of the animations, by model.
  animationEdits: new URL("./src/game/animationEdits.json", import.meta.url),
  overlays2d: new URL("./src/game/overlays2d.json", import.meta.url),
  soundEdits: new URL("./src/audio/soundEdits.json", import.meta.url),
  // Onglet « Sons communs » : sons communs du jeu remplacés.
  commonSounds: new URL("./src/audio/commonSounds.json", import.meta.url),
  particleRequests: new URL("./particle-requests.json", import.meta.url),
  // Onglet « Mode de jeu » : règles du contrôle de zones (lues par le serveur et le client).
  controlRules: new URL("../shared/src/controlRules.json", import.meta.url),
  // Éditeur de carte (onglet Carte) : l'arène.
  arene: new URL("../shared/src/maps/arene.json", import.meta.url),
  // Arène d'entraînement du tutoriel (éditeur de carte, ?carte=entrainement).
  entrainement: new URL("../shared/src/maps/entrainement.json", import.meta.url),
  // Small arena of the 3v3 format (map editor, ?carte=arene3v3).
  arene3v3: new URL("../shared/src/maps/arene3v3.json", import.meta.url),
};
// The files that are maps: written in their own format.
const MAP_FILES = new Set(["arene", "entrainement", "arene3v3"]);
// Envoi des source maps du jeu publié à Sentry (voir src/errorReporting.ts), lors de la construction en CI : seulement
// avec SENTRY_AUTH_TOKEN (secret du dépôt) ; VITE_RELEASE (empreinte du commit) relie les erreurs à cette version.
const SENTRY_AUTH_TOKEN = process.env.SENTRY_AUTH_TOKEN;
function sentrySourceMaps(): Plugin[] {
  if (!SENTRY_AUTH_TOKEN) return [];
  return [
    sentryVitePlugin({
      org: "lionnel-dupouy",
      project: "arena",
      authToken: SENTRY_AUTH_TOKEN,
      release: { name: process.env.VITE_RELEASE },
      sourcemaps: { filesToDeleteAfterUpload: ["./dist/**/*.map"] },
      telemetry: false,
    }),
  ].flat() as Plugin[];
}

function devFilesEndpoint(): Plugin {
  return {
    name: "dev-files",
    configureServer(server) {
      const handle = (name: (url: string) => string) => (req: IncomingMessage, res: ServerResponse) => {
        void (async () => {
          try {
            const file = DEV_FILES[name(req.url ?? "")];
            if (!file) throw new Error("fichier inconnu");
            if (req.method === "POST") {
              let body = "";
              for await (const chunk of req) body += chunk;
              const data = JSON.parse(body) as unknown;
              if (!data || typeof data !== "object") throw new Error("format invalide");
              const key = name(req.url ?? "");
              // La carte garde son format (un objet par ligne) : un fichier lisible et des différences claires dans git.
              await writeFile(file, MAP_FILES.has(key) ? formatGameMap(data as GameMap) : `${JSON.stringify(data, null, 2)}\n`);
              res.end("ok");
            } else {
              res.setHeader("Content-Type", "application/json");
              res.end(await readFile(file, "utf8").catch(() => "null"));
            }
          } catch (error) {
            res.statusCode = 400;
            res.end(String(error));
          }
        })();
      };
      server.middlewares.use("/__dev-file", handle((url) => url.replace(/^\//, "").split("?")[0]));
    },
  };
}

// Dossiers de public/ réservés aux pages de développement (bibliothèques complètes d'animations et de sons) : retirés
// de la version de production. Une fois les assets publiés sur le CDN (manifeste non vide, voir src/assets.ts), les
// modèles, sons et musiques en sont retirés aussi : un asset oublié par scripts/deploy-assets.ts se voit (404) au lieu
// d'être servi en douce par le serveur du jeu.
const PUBLISHED = Object.keys(JSON.parse(readFileSync(new URL("./src/assets-manifest.json", import.meta.url), "utf8")) as object).length > 0;
// Essai local de la version compilée (npm run preview:mobile) : les assets restent servis par Vite.
const LOCAL_PREVIEW = process.env.VITE_LOCAL_PREVIEW === "1";
const DEV_ONLY_PUBLIC = ["dev-models", "dev-sounds", ...(PUBLISHED && !LOCAL_PREVIEW ? ["models", "sounds", "music", "pictures"] : [])];
function excludeDevAssets(): Plugin {
  let outDir = "";
  return {
    name: "exclude-dev-assets",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      // Sans la clé (.env.local sur le poste, secret en CI), les sons protégés seraient muets dans le jeu publié.
      if (!parseSoundKey(config.env.VITE_SOUND_KEY)) {
        throw new Error("VITE_SOUND_KEY manquante : clé des sons protégés (packages/client/.env.local ou secret de la CI)");
      }
    },
    async closeBundle() {
      for (const folder of DEV_ONLY_PUBLIC) await rm(resolve(outDir, folder), { recursive: true, force: true });
    },
  };
}

// index.html and styles.css name pictures by their path in public/ (« /pictures/home/fight.webp »): the published game gets
// their address on the CDN. One that was not published stops the build.
function publishedPictures(): Plugin {
  let base: string | undefined;
  const publish = (text: string) =>
    text.replace(/\/(pictures\/[\w./-]+)/g, (_, file: string) => {
      const url = publishedUrl(file, base);
      if (!url) throw new Error(`${file} is not in the assets manifest: run npm run deploy-assets`);
      return url;
    });
  return {
    name: "published-pictures",
    enforce: "pre",
    apply: (_, { command, isPreview }) => command === "build" && !isPreview && PUBLISHED && !LOCAL_PREVIEW,
    configResolved(config) {
      base = config.env.VITE_ASSETS_URL;
    },
    transform: (code, id) => (id.split("?")[0].endsWith(".css") ? publish(code) : null),
    transformIndexHtml: { order: "pre", handler: publish },
  };
}

// The 8v8 map is half of the first script, and the home page no longer leads to it: the game imports it without its
// ground, relief and decor. The rest comes with "arene.json?full" (see src/matchMap.ts), a chunk of its own. The server
// and the scripts, which do not go through Vite, read the whole file.
function lightMatchMap(): Plugin {
  return {
    name: "light-match-map",
    enforce: "pre",
    load(id) {
      const [file, query] = id.split("?");
      if (!file.endsWith("/shared/src/maps/arene.json")) return null;
      this.addWatchFile(file);
      const map = JSON.parse(readFileSync(file, "utf8")) as GameMap;
      // Vite does not read a .json with a query as JSON: a small module instead (a parsed string starts faster).
      if (query?.split("&").includes("full")) return `export default JSON.parse(${JSON.stringify(JSON.stringify(map))});`;
      return JSON.stringify({ ...map, heights: "", zones: "", paint: { ...map.paint, data: "" }, play: { boxes: [], walk: [] }, objects: [] });
    },
  };
}

// Public address of the site, for the absolute URLs that link previews need (og:url, og:image). The VITE_SITE_URL
// environment variable of the build (CI) overrides it, e.g. when the domain changes; a .env file is not read here.
const SITE_URL = (process.env.VITE_SITE_URL ?? "https://twilightrift.io").replace(/\/$/, "");
function sitePreview(): Plugin {
  return { name: "site-preview", transformIndexHtml: (html) => html.replaceAll("%SITE_URL%", SITE_URL) };
}

// Mode « full bundle » de Vite pour travailler sur l'éditeur (npm run dev:editor, qui pose BUNDLED_DEV=1) : le code
// est servi en un paquet plutôt que module par module. La page de l'éditeur demande près de 300 scripts en une
// trentaine de vagues d'imports, soit 13 s de chargement à 250 ms de latence (machine distante), 1,3 s en paquet. Ce
// mode est expérimental et démarre plus lentement : le serveur de dev par défaut reste module par module.
const BUNDLED_DEV = process.env.BUNDLED_DEV === "1";
// Pages du site (les fichiers .html du dossier), dont le mode paquet a besoin.
const PAGES = readdirSync(new URL(".", import.meta.url)).filter((file) => file.endsWith(".html"));

export default defineConfig(({ command, isPreview }) => ({
  plugins: [react(), lightMatchMap(), devFilesEndpoint(), excludeDevAssets(), publishedPictures(), sitePreview(), ...sentrySourceMaps()],
  experimental: { bundledDev: BUNDLED_DEV && command === "serve" && !isPreview },
  // Navigateurs visés (2026-12-04) : iOS 15 et plus, au lieu de la cible par défaut de Vite (iOS 16.4) : une syntaxe
  // plus récente empêcherait le jeu de démarrer sur ces téléphones et tablettes (le code est réécrit pour eux).
  build: {
    target: ["es2020", "safari15", "ios15", "chrome90", "firefox90", "edge90"],
    // Source maps pour Sentry seulement (« hidden » : pas de lien dans les fichiers servis), supprimées après l'envoi.
    sourcemap: SENTRY_AUTH_TOKEN ? "hidden" : false,
    ...(BUNDLED_DEV && command === "serve" && !isPreview && { rollupOptions: { input: PAGES } }),
  },
  server: {
    port: 5173,
    // Tout passe par Vite (page et serveur de jeu) : une seule adresse à exposer, par exemple avec ngrok.
    proxy: {
      "/colyseus": {
        target: GAME_SERVER_URL,
        ws: true,
        rewrite: (path) => path.replace(/^\/colyseus/, ""),
      },
    },
    // Vite refuse par défaut les noms de domaine inconnus : on autorise ceux des tunnels ngrok.
    allowedHosts: [".ngrok-free.app", ".ngrok-free.dev", ".ngrok.app", ".ngrok.dev"],
  },
}));
