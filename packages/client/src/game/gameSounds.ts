import { COMMON_SOUND_CHOICES, choiceRecipes } from "../audio/AudioManager";
import { trackCueRecipes } from "./codeSounds";
import { CATALOG_SOUNDS } from "./commonSounds";
import { TUNING } from "./tuning";

// Sounds a match loads in advance, so that they play on time the first time (more: those of its format). Not those of
// the Kraken, which come later.
export function gameSounds(more: readonly string[] = []): Set<string> {
  return new Set([
    ...soundRecipes(TUNING),
    ...Object.values(COMMON_SOUND_CHOICES).flatMap(choiceRecipes),
    ...trackCueRecipes(),
    ...CATALOG_SOUNDS.meleeKill,
    ...CATALOG_SOUNDS.pickup,
    ...more,
  ]);
}

// Sons des pistes de compétence réglées (animationTuning.json), à charger avant la partie.
function soundRecipes(tuning: unknown): Set<string> {
  const recipes = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") {
      const item = value as { type?: unknown; recipe?: unknown };
      if (item.type === "sound" && typeof item.recipe === "string") recipes.add(item.recipe);
      Object.values(value).forEach(visit);
    }
  };
  visit(tuning);
  return recipes;
}
