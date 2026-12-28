import { CLASSES, getClass, SKIRMISH_CLASSES, skirmishClasses, starterAbilities } from "@arena/shared";
import { assetUrl } from "./assets";

// The pictures of the game, made for it: public/pictures/, out of git like the models and the sounds, and published with
// them on the CDN by npm run deploy-assets. index.html and styles.css name some of them by their path in public/
// (« /pictures/home/fight.webp »): the build puts the published address there (see publishedPictures in vite.config.ts).

// Painted decor and audience of the 3v3 arena (scripts/pack-arena-light.mts, scripts/pack-spectators.mjs).
const ARENA = ["arenaAwnings", "arenaCarvings", "arenaDrapes", "arenaFloor", "arenaLight", "arenaSlab", "arenaStone", "spectators", "spectatorsGlow"] as const;
const SITE = ["home-art-blur.webp", "home/fight.webp"];
// Home: a fight filmed in the 3v3 arena (scripts/film-fight.mts, scripts/edit-home-film.sh); its poster is its first image.
const HOME_FILM = "pictures/home/fight.mp4";
export const homeFilm = () => assetUrl(HOME_FILM);
export const homePoster = () => assetUrl("pictures/home/fight.webp");
const KRAKEN = "pictures/kraken-illu.webp";

const arenaPath = (name: string) => `pictures/arena/${name}.webp`;
// Full body, or head and shoulders (bust: phones).
const cardPath = (classId: string, camp: number, bust: boolean) => `pictures/cards/${classId}-${camp}${bust ? "-buste" : ""}.webp`;

// 3v3 interface (scripts/pack-interface.mjs): head of a character for the round portraits, whole character, painted icon of
// an ability ("attack": the auto attack; "spellAttack": that of the casters, who throw bolts).
const facePath = (classId: string, camp: number) => `pictures/faces/${classId}-${camp}.webp`;
const fighterPath = (classId: string, camp: number) => `pictures/fighters/${classId}-${camp}.webp`;
const abilityPath = (id: string) => `pictures/abilities/${id}.webp`;
const PAINTED_CLASSES = new Set<string>(SKIRMISH_CLASSES);
const PAINTED_ABILITIES = new Set(["attack", "spellAttack", ...[0, 1].flatMap((camp) => skirmishClasses(camp).flatMap((id) => starterAbilities(id, camp)))]);

// Lobby: the painted backdrop of each camp, and the material of its plates.
const LOBBY = ["dawn", "dusk", "nacre", "obsidian"] as const;
const lobbyPath = (name: string) => `pictures/lobby/${name}.webp`;
export const lobbyPicture = (name: (typeof LOBBY)[number]) => assetUrl(lobbyPath(name));

export const facePicture = (classId: string, camp: number) => (PAINTED_CLASSES.has(classId) ? assetUrl(facePath(classId, camp)) : undefined);
export const fighterPicture = (classId: string, camp: number) => assetUrl(fighterPath(classId, camp));
export const abilityPicture = (id: string) => (PAINTED_ABILITIES.has(id) ? assetUrl(abilityPath(id)) : undefined);

// The picture of a class's auto attack: crossed swords, or a hand channelling a spell for those who throw bolts.
export const attackPictureId = (classId: string) => (getClass(classId)?.autoAttack.range ? "spellAttack" : "attack");

export const arenaPicture = (name: (typeof ARENA)[number]) => assetUrl(arenaPath(name));
export const cardPicture = (classId: string, camp: number, bust: boolean) => assetUrl(cardPath(classId, camp, bust));
export const krakenPicture = () => assetUrl(KRAKEN);

// Faces and icons of the fight, from the lobby on: the portrait of an enemy is otherwise first asked for when they fall.
const kept = new Map<string, HTMLImageElement>();
const preload = (files: string[]) => {
  for (const file of files) if (!kept.has(file)) kept.set(file, Object.assign(new Image(), { src: assetUrl(file) }));
};
export function preloadFightPictures() {
  preload([...SKIRMISH_CLASSES.flatMap((id) => [facePath(id, 0), facePath(id, 1)]), ...[...PAINTED_ABILITIES].map(abilityPath)]);
}
export function preloadLobbyPictures() {
  preload([...LOBBY.map(lobbyPath), ...SKIRMISH_CLASSES.flatMap((id) => [fighterPath(id, 0), fighterPath(id, 1)])]);
}

// All of them (paths in public/), for scripts/deploy-assets.ts.
export function productionPictures(): string[] {
  const cards = Object.keys(CLASSES).flatMap((id) => [0, 1].flatMap((camp) => [cardPath(id, camp, false), cardPath(id, camp, true)]));
  const people = SKIRMISH_CLASSES.flatMap((id) => [0, 1].flatMap((camp) => [facePath(id, camp), fighterPath(id, camp)]));
  return [...people, ...LOBBY.map(lobbyPath), ...[...PAINTED_ABILITIES].map(abilityPath), ...ARENA.map(arenaPath), ...SITE.map((file) => `pictures/${file}`), HOME_FILM, KRAKEN, ...cards].sort();
}
