import { campOfTeam } from "@arena/shared";
import data from "./gameAppearances.json";
import type { GameAppearance } from "./appearance";
import type { CustomCharacter } from "./characterAssets";

// Personnages du jeu par classe et par camp, construits d'après l'éditeur d'apparence (npm run build-appearances).
const GAME_APPEARANCES = data as unknown as Record<string, (GameAppearance | null)[]>;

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

// Files of the game's characters (bodies and items), relative to public/models/. classes: only those of these classes.
export function gameCharacterFiles(classes?: readonly string[]): string[] {
  return [...new Set(gameCharacterFilesByClass().flatMap(({ file, classId }) => (!classes || classes.includes(classId) ? [file] : [])))];
}

// The same files, each with the class that uses it (a file shared by two classes appears once per class).
export function gameCharacterFilesByClass(): { file: string; classId: string }[] {
  return Object.entries(GAME_APPEARANCES).flatMap(([classId, variants]) => {
    const files = variants.flatMap((character) => (character ? [character.body, ...character.items.map((item) => item.file), ...(character.extras ?? [])] : []));
    return [...new Set(files)].map((file) => ({ file, classId }));
  });
}
