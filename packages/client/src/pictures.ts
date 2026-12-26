import { CLASSES } from "@arena/shared";
import { assetUrl } from "./assets";

// The pictures of the game, made for it: public/pictures/, out of git like the models and the sounds, and published with
// them on the CDN by npm run deploy-assets. index.html and styles.css name some of them by their path in public/
// (« /pictures/home-art.webp »): the build puts the published address there (see publishedPictures in vite.config.ts).

// Painted decor and audience of the 3v3 arena (scripts/pack-arena-light.mts, scripts/pack-spectators.mjs).
const ARENA = ["arenaAwnings", "arenaCarvings", "arenaDrapes", "arenaFloor", "arenaLight", "arenaSlab", "arenaStone", "spectators", "spectatorsGlow"] as const;
const SITE = ["home-art.webp", "home-art-portrait.webp", "home-art-blur.webp"];
const KRAKEN = "pictures/kraken-illu.webp";

const arenaPath = (name: string) => `pictures/arena/${name}.webp`;
// Full body, or head and shoulders (bust: phones).
const cardPath = (classId: string, camp: number, bust: boolean) => `pictures/cards/${classId}-${camp}${bust ? "-buste" : ""}.webp`;

export const arenaPicture = (name: (typeof ARENA)[number]) => assetUrl(arenaPath(name));
export const cardPicture = (classId: string, camp: number, bust: boolean) => assetUrl(cardPath(classId, camp, bust));
export const krakenPicture = () => assetUrl(KRAKEN);

// All of them (paths in public/), for scripts/deploy-assets.ts.
export function productionPictures(): string[] {
  const cards = Object.keys(CLASSES).flatMap((id) => [0, 1].flatMap((camp) => [cardPath(id, camp, false), cardPath(id, camp, true)]));
  return [...ARENA.map(arenaPath), ...SITE.map((file) => `pictures/${file}`), KRAKEN, ...cards].sort();
}
