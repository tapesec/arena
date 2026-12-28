import data from "./gameAppearances.json";
import type { GameAppearance } from "./appearance";
import type { CustomCharacter } from "./characterAssets";

// Personnages du jeu par classe et par camp, construits d'après l'éditeur d'apparence (npm run build-appearances).
const GAME_APPEARANCES = data as unknown as Record<string, (GameAppearance | null)[]>;

// Personnage d'un joueur : l'apparence de son camp (0 : l'Aube, 1 : le Crépuscule, celui de son équipe) ; undefined sans apparence pour ce camp (le modèle de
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
