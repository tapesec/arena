import { campOfTeam } from "@arena/shared";
import data from "./gameAppearances.json";
import { isCustom, isMonster, type GameAppearance } from "./appearance";
import type { CustomCharacter } from "./characterAssets";

// Personnages du jeu par classe et par camp, construits d'après l'éditeur d'apparence (npm run build-appearances).
export const GAME_APPEARANCES = data as unknown as Record<string, (GameAppearance | null)[]>;

// Camp (jeu de personnages, 0 ou 1) d'une équipe : tiré au sort à chaque partie par le serveur (campSwap), le même
// pour tous les joueurs. Les deux équipes ont toujours des camps différents.
export function campOf(team: number, campSwap: boolean): number {
  return campOfTeam(team, campSwap);
}

// Personnage d'un joueur : l'apparence de son camp (voir campOf) ; undefined sans apparence pour ce camp (le modèle de
// la classe sert alors).
export function gameCharacter(classId: string, camp: number): CustomCharacter | undefined {
  const character = GAME_APPEARANCES[classId]?.[camp];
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

// Fichiers des personnages du jeu (corps et objets), relatifs à public/models/.
export function gameCharacterFiles(): string[] {
  return [...new Set(gameCharacterFilesByClass().map(({ file }) => file))];
}

// The same files, each with the class that uses it (a file shared by two classes appears once per class).
export function gameCharacterFilesByClass(): { file: string; classId: string }[] {
  const files: { file: string; classId: string }[] = [];
  for (const [classId, variants] of Object.entries(GAME_APPEARANCES)) {
    const seen = new Set<string>();
    for (const character of variants) {
      if (!character) continue;
      for (const file of [character.body, ...character.items.map((item) => item.file)]) {
        if (!seen.has(file)) files.push({ file, classId });
        seen.add(file);
      }
    }
  }
  return files;
}
