import manifest from "./assets-manifest.json" with { type: "json" };

// Adresse des assets (modèles, sons, musique), désignés par leur chemin dans public/ (« models/characters/lame.glb »).
// En développement, Vite les sert depuis public/. En production, scripts/deploy-assets.ts les envoie dans le bucket
// servi par Cloudflare sous un nom à empreinte (« lame.3f9a…glb », mis en cache pour toujours) et note la
// correspondance dans assets-manifest.json ; un asset absent du manifeste est demandé au serveur du jeu.
// (import.meta.env n'existe que sous Vite : ce module est aussi chargé par le script de déploiement, sous Node.)
const ASSETS_BASE: string = (import.meta.env?.VITE_ASSETS_URL ?? "https://assets.winorwipe.com/").replace(/\/?$/, "/");
const FILES: Readonly<Record<string, string>> = manifest;

export function assetUrl(path: string): string {
  // Version compilée essayée en local (npm run preview:mobile) : assets servis par Vite, le CDN n'acceptant que le site.
  const local = import.meta.env?.DEV || import.meta.env?.VITE_LOCAL_PREVIEW === "1";
  const published = local ? undefined : FILES[path];
  return published ? ASSETS_BASE + encodePath(published) : `/${encodePath(path)}`;
}

// The published address of an asset, from the CDN's; undefined when it was not published (for the build, vite.config.ts).
export function publishedUrl(path: string, base = ASSETS_BASE): string | undefined {
  const published = FILES[path];
  return published && base.replace(/\/?$/, "/") + encodePath(published);
}

// Chaque segment est encodé (noms de sons avec espaces ou caractères spéciaux), pas les « / ».
function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}
