import { ANIMATION_LIBRARIES, MIXAMO_TEMPLATE, usedAnimations } from "./game/characterAssets";
import { MUSIC } from "./game/commonSounds";
import { gameCharacterFiles } from "./game/gameAppearances";
import { IDOL_FILES } from "./game/idolModel";
import { MIRROR_FILE } from "./game/mirrorModel";
import { HOOK_FILE } from "./game/moonHook";
import { MIXAMO_ANIMATIONS } from "./game/mixamo";
import { BALLISTA_FILE, MINECART_FILE } from "./game/siegeFx";
import { CREATURE_FILES } from "./game/toadModel";
import { TRAP_FILES } from "./game/trapFx";
import { DYNAMITE_FILE, PILLAR_FILE } from "./game/worksFx";
import { saluteClips } from "./hud/lobby/salutes";
import { SKIRMISH_MAP } from "@arena/shared";
import { mapDecorLibraries, mapDecorPath, mapGroundTextures } from "./mapAssets";
import { AMBIENCE_FILES } from "./ambienceFiles";
import { allVoiceFiles, HOME_VOICES } from "./game/announcerLines";

// Chargé sous Node par le script de déploiement, avec tout ce qu'il importe (Babylon compris) : aucun de ces modules ne
// doit lire import.meta.env à son chargement sans « ?. » (import.meta.env n'existe que sous Vite).
//
// Modèles et textures que le jeu charge (chemins dans public/), tirés des mêmes données que le jeu : lu par
// scripts/deploy-assets.ts, qui n'envoie en production que ces fichiers (les animations Mixamo non attribuées à une
// classe, les modèles des pages de développement… restent sur le poste).
export function productionModels(): string[] {
  const animations = new Set([...usedAnimations(), ...saluteClips()]);
  const paths = new Set<string>();
  // The arena: its decor libraries (reduced to its own pieces, see scripts/build-map-decor.ts) and the textures of its
  // ground paint.
  for (const { file } of mapDecorLibraries(SKIRMISH_MAP)) paths.add(mapDecorPath(file));
  for (const file of mapGroundTextures(SKIRMISH_MAP)) paths.add(`models/ground/${file}`);
  for (const library of ANIMATION_LIBRARIES) paths.add(`models/${library}`);
  for (const [name, file] of Object.entries(MIXAMO_ANIMATIONS)) if (animations.has(name)) paths.add(`models/${file}`);
  // Personnages des deux camps (corps et objets), construits d'après l'éditeur d'apparence, et le gabarit des animations
  // Mixamo.
  for (const file of gameCharacterFiles()) paths.add(`models/${file}`);
  paths.add(`models/${MIXAMO_TEMPLATE}`);
  for (const file of [...IDOL_FILES, ...CREATURE_FILES, MIRROR_FILE, HOOK_FILE, PILLAR_FILE, DYNAMITE_FILE, BALLISTA_FILE, MINECART_FILE, ...TRAP_FILES]) paths.add(`models/${file}`);
  return [...paths].sort();
}

// Sons d'ambiance de la carte (foule, braseros), servis depuis public/ambience.
export function productionAmbience(): string[] {
  return [...AMBIENCE_FILES];
}

// Lines of the announcers of the arena, in both voices, and the opening of the home, served from public/voices.
export function productionVoices(): string[] {
  return [...allVoiceFiles(), ...Object.values(HOME_VOICES)];
}

// Musiques jouées par le jeu (public/music/<id>.m4a).
export function productionMusic(): string[] {
  return Object.values(MUSIC).sort();
}
