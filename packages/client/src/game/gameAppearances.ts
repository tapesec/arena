import { campOfTeam } from "@arena/shared";
import data from "./gameAppearances.json";
import skinData from "./gameSkins.json";
import { isCustom, isMonster, type GameAppearance, type GameSkin } from "./appearance";
import type { CustomCharacter } from "./characterAssets";
import { readItem, writeItem } from "../storage";

// Personnages du jeu par classe et par camp, construits d'après l'éditeur d'apparence (npm run build-appearances).
export const GAME_APPEARANCES = data as unknown as Record<string, (GameAppearance | null)[]>;

// Other looks of a class in one camp (gameSkins.json, built from the skins of appearances.json).
export const GAME_SKINS = skinData as unknown as Record<string, GameSkin[]>;

// The skins chosen on this device, by "class:camp" (only on this screen: every character of that class and camp is
// shown with it, the player's and the others'; the server knows nothing of it).
const SKIN_KEY = "arena.skins";

function chosenSkins(): Record<string, string> {
  try {
    const value = JSON.parse(readItem(SKIN_KEY) ?? "{}") as unknown;
    return value && typeof value === "object" ? (value as Record<string, string>) : {};
  } catch {
    return {};
  }
}

// The skins of a class in a camp.
export function skinsOf(classId: string, camp: number): GameSkin[] {
  return (GAME_SKINS[classId] ?? []).filter((skin) => skin.camp === camp);
}

// The skin chosen for a class in a camp, if any (and still built).
export function chosenSkin(classId: string, camp: number): GameSkin | undefined {
  const id = chosenSkins()[`${classId}:${camp}`];
  return id ? skinsOf(classId, camp).find((skin) => skin.id === id) : undefined;
}

// Bumped at every choice: the characters already shown take their new look (see PlayerVisual).
let skinChanges = 0;
export function skinVersion(): number {
  return skinChanges;
}

// Chooses a skin (undefined: the class's usual look).
export function chooseSkin(classId: string, camp: number, id: string | undefined): void {
  skinChanges++;
  const skins = chosenSkins();
  if (id) skins[`${classId}:${camp}`] = id;
  else delete skins[`${classId}:${camp}`];
  writeItem(SKIN_KEY, JSON.stringify(skins));
}

// Camp (jeu de personnages, 0 ou 1) d'une équipe : tiré au sort à chaque partie par le serveur (campSwap), le même
// pour tous les joueurs. Les deux équipes ont toujours des camps différents.
export function campOf(team: number, campSwap: boolean): number {
  return campOfTeam(team, campSwap);
}

// Personnage d'un joueur : l'apparence de son camp (voir campOf) ; undefined sans apparence pour ce camp (le modèle de
// la classe sert alors).
export function gameCharacter(classId: string, camp: number): CustomCharacter | undefined {
  const character = chosenSkin(classId, camp)?.character ?? GAME_APPEARANCES[classId]?.[camp];
  return character ? { ...character, recolors: [] } : undefined;
}

// Les deux camps de la classe ont leur apparence : son ancien modèle (et ses armes) ne sert plus en jeu.
export function hasBothCamps(classId: string): boolean {
  const variants = GAME_APPEARANCES[classId];
  return variants?.length === 2 && variants.every((character) => character);
}

// Corps d'une race parmi les personnages du jeu (même squelette que nos bibliothèques d'animations), s'il y en a un :
// gabarit du reciblage des animations Mixamo (voir CharacterAssets.loadMixamo).
export function raceBody(): string | undefined {
  for (const variants of Object.values(GAME_APPEARANCES)) {
    for (const character of variants) if (character && !isMonster(character.appearance.model) && !isCustom(character.appearance.model)) return character.body;
  }
  return undefined;
}

// Fichiers des personnages du jeu (corps et objets), relatifs à public/models/. allSkins: every skin's (deployment),
// otherwise only the chosen ones (prefetch).
export function gameCharacterFiles(allSkins = false): string[] {
  return [...new Set(gameCharacterFilesByClass(allSkins).map(({ file }) => file))];
}

// The same files, each with the class that uses it (a file shared by two classes appears once per class).
export function gameCharacterFilesByClass(allSkins = false): { file: string; classId: string }[] {
  const files: { file: string; classId: string }[] = [];
  for (const classId of new Set([...Object.keys(GAME_APPEARANCES), ...Object.keys(GAME_SKINS)])) {
    const variants = GAME_APPEARANCES[classId] ?? [];
    const seen = new Set<string>();
    const skins = (GAME_SKINS[classId] ?? []).filter((skin) => allSkins || chosenSkin(classId, skin.camp)?.id === skin.id);
    for (const character of [...variants, ...skins.map((skin) => skin.character)]) {
      if (!character) continue;
      for (const file of [character.body, ...character.items.map((item) => item.file), ...(character.extras ?? [])]) {
        if (!seen.has(file)) files.push({ file, classId });
        seen.add(file);
      }
    }
  }
  return files;
}
