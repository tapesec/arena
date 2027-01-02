import { getClass, SHOP_ITEMS, SKIRMISH_CLASSES, skirmishCatalogue, skirmishClasses } from "@arena/shared";
import { assetUrl } from "./assets";

// The pictures of the game, made for it: public/pictures/, out of git like the models and the sounds, and published with
// them on the CDN by npm run deploy-assets. index.html and styles.css name some of them by their path in public/
// (« /pictures/home/fight.webp »): the build puts the published address there (see publishedPictures in vite.config.ts).

// Painted decor and audience of the 3v3 arena (scripts/pack-arena-light.mts, scripts/pack-spectators.mjs).
const ARENA = ["arenaAwnings", "arenaCarvings", "arenaDrapes", "arenaFloor", "arenaLight", "arenaSlab", "arenaStone", "spectators", "spectatorsGlow"] as const;
const SITE = ["home/fight.webp"];
// Banners of the private rooms announced on Discord: named by the server (ANNOUNCEMENT_PICTURES, announcements.ts).
const ANNOUNCEMENTS = ["arcanist", "blade", "guardian", "priest"].map((name) => `pictures/announcements/${name}.webp`);
// Home: the arena drawn on paper, fights filmed in it (scripts/film-fight.mts), then the end card. Only the fights go on
// in a loop, between these two times (the end leaves room for the browser, which gives the time every quarter of a second,
// before the card at 40.77 s). The poster, a fight, stands for the film where it does not play.
// In AV1, a quarter lighter for the same picture, wherever the device reads it (an older iPhone does not).
const HOME_FILM = { av1: "pictures/home/film-av1.mp4", h264: "pictures/home/film.mp4" };
export const HOME_FIGHTS_AT = 20.9;
export const HOME_FIGHTS_END = 40.45;
export const homeFilm = () => assetUrl(document.createElement("video").canPlayType('video/mp4; codecs="av01.0.05M.08"') === "probably" ? HOME_FILM.av1 : HOME_FILM.h264);
export const homePoster = () => assetUrl("pictures/home/fight.webp");

const arenaPath = (name: string) => `pictures/arena/${name}.webp`;

// 3v3 interface (scripts/pack-interface.mjs): head of a character for the round portraits, whole character, painted icon of
// an ability ("attack": the auto attack; "spellAttack": that of the casters, who throw bolts).
const facePath = (classId: string, camp: number) => `pictures/faces/${classId}-${camp}.webp`;
const fighterPath = (classId: string, camp: number) => `pictures/fighters/${classId}-${camp}.webp`;
const abilityPath = (id: string) => `pictures/abilities/${id}.webp`;
const PAINTED_CLASSES = new Set<string>(SKIRMISH_CLASSES);
const PAINTED_ABILITIES = new Set(["attack", "spellAttack", "slingAttack", "crossbowAttack", ...[0, 1].flatMap((camp) => skirmishClasses(camp).flatMap((id) => skirmishCatalogue(id, camp)))]);

// Shop between the rounds (tripo-out/boutique/sources/atlas.py): its objects, and the sheet of each camp's merchant.
const shopPath = (name: string) => `pictures/shop/${name}.webp`;
const SHOP_PICTURES = [...SHOP_ITEMS.map((item) => item.id), "merchant-0", "merchant-1"];
export const itemPicture = (id: string) => assetUrl(shopPath(id));
export const merchantPicture = (camp: number) => assetUrl(shopPath(`merchant-${camp}`));

// Lobby: the painted backdrop of each camp, and the material of its plates.
const LOBBY = ["dawn", "dusk", "nacre", "obsidian"] as const;
const lobbyPath = (name: string) => `pictures/lobby/${name}.webp`;
export const lobbyPicture = (name: (typeof LOBBY)[number]) => assetUrl(lobbyPath(name));

export const facePicture = (classId: string, camp: number) => (PAINTED_CLASSES.has(classId) ? assetUrl(facePath(classId, camp)) : undefined);
export const fighterPicture = (classId: string, camp: number) => assetUrl(fighterPath(classId, camp));
export const abilityPicture = (id: string) => (PAINTED_ABILITIES.has(id) ? assetUrl(abilityPath(id)) : undefined);

// The picture of a class's auto attack: crossed swords, or a hand channelling a spell for those who throw bolts; the
// sling and the crossbow of the Marksmen.
export const attackPictureId = (classId: string, camp: number) => (classId === "tireur" ? (camp === 1 ? "crossbowAttack" : "slingAttack") : getClass(classId)?.autoAttack.range ? "spellAttack" : "attack");

export const arenaPicture = (name: (typeof ARENA)[number]) => assetUrl(arenaPath(name));

// Faces and icons of the fight, from the lobby on: the portrait of an enemy is otherwise first asked for when they fall.
const kept = new Map<string, HTMLImageElement>();
const preload = (files: string[]) => {
  for (const file of files) if (!kept.has(file)) kept.set(file, Object.assign(new Image(), { src: assetUrl(file) }));
};
// (Some classes are of one camp only.)
const ofEachCamp = (file: (classId: string, camp: number) => string) => [0, 1].flatMap((camp) => skirmishClasses(camp).map((id) => file(id, camp)));
export function preloadFightPictures() {
  preload([...ofEachCamp(facePath), ...[...PAINTED_ABILITIES].map(abilityPath), ...SHOP_PICTURES.map(shopPath)]);
}
export function preloadLobbyPictures() {
  preload([...LOBBY.map(lobbyPath), ...ofEachCamp(fighterPath)]);
}

// All of them (paths in public/), for scripts/deploy-assets.ts.
export function productionPictures(): string[] {
  const people = [...ofEachCamp(facePath), ...ofEachCamp(fighterPath)];
  return [...people, ...LOBBY.map(lobbyPath), ...[...PAINTED_ABILITIES].map(abilityPath), ...ARENA.map(arenaPath), ...SHOP_PICTURES.map(shopPath), ...SITE.map((file) => `pictures/${file}`), ...ANNOUNCEMENTS, ...Object.values(HOME_FILM)].sort();
}
