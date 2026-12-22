import { ANIMATION_LIBRARIES, CHARACTERS, mixamoTemplate, usedAnimations } from "./game/characterAssets";
import { MUSIC } from "./game/commonSounds";
import { gameCharacterFiles, hasBothCamps } from "./game/gameAppearances";
import { GROUND_TEXTURES } from "./game/environment";
import { MIXAMO_ANIMATIONS } from "./game/mixamo";
import { MATCH_MAP, SKIRMISH_MAP, TRAINING_MAP } from "@arena/shared";
import { mapDecorLibraries, mapDecorPath, mapGroundTextures } from "./mapAssets";
import { AMBIENCE_FILES } from "./ambienceFiles";
import { CONTROL_ASSET_FILES } from "./game/controlFiles";
import { KRAKEN_FILE } from "./game/bossModel";

// Chargé sous Node par le script de déploiement, avec tout ce qu'il importe (Babylon compris) : aucun de ces modules ne
// doit lire import.meta.env à son chargement sans « ?. » (import.meta.env n'existe que sous Vite).
//
// Modèles et textures que le jeu charge (chemins dans public/), tirés des mêmes données que le jeu : lu par
// scripts/deploy-assets.ts, qui n'envoie en production que ces fichiers (les animations Mixamo non attribuées à une
// classe, les modèles des pages de développement… restent sur le poste).
export function productionModels(): string[] {
  const animations = usedAnimations();
  const paths = new Set<string>();
  // The maps (the arena and the tutorial's): their decor libraries (reduced to each map's own pieces, see
  // scripts/build-map-decor.ts) and the textures of their ground paint.
  for (const map of [MATCH_MAP, TRAINING_MAP, SKIRMISH_MAP]) {
    for (const { file } of mapDecorLibraries(map)) paths.add(mapDecorPath(map, file));
    for (const file of mapGroundTextures(map)) paths.add(`models/ground/${file}`);
  }
  for (const file of Object.values(GROUND_TEXTURES)) paths.add(`models/ground/${file}`);
  for (const library of ANIMATION_LIBRARIES) paths.add(`models/${library}`);
  for (const [name, file] of Object.entries(MIXAMO_ANIMATIONS)) if (animations.has(name)) paths.add(`models/${file}`);
  // Personnages des deux camps (corps et objets), construits d'après l'éditeur d'apparence, et le gabarit des animations
  // Mixamo.
  for (const file of gameCharacterFiles(true)) paths.add(`models/${file}`);
  paths.add(`models/${mixamoTemplate()}`);
  // Le Kraken, boss neutre (game/bossModel.ts).
  paths.add(KRAKEN_FILE);
  // Contrôle de zones : les stèles et les insignes des drapeaux (scripts/build-control-assets.mjs).
  for (const file of CONTROL_ASSET_FILES) paths.add(file);
  for (const [classId, def] of Object.entries(CHARACTERS)) {
    // Modèle de la classe : seulement si un camp n'a pas d'apparence (il le remplace).
    if (hasBothCamps(classId)) continue;
    for (const model of [def.model, ...def.weapons.map((weapon) => weapon.model)]) {
      // Un chemin absolu désigne un fichier hors de public/models (pages de développement) : jamais en production.
      if (model.startsWith("/")) throw new Error(`Modèle de ${classId} hors de public/models : ${model}`);
      paths.add(`models/${model}`);
    }
  }
  return [...paths].sort();
}

// Sons d'ambiance de la carte (fond des rives, rivière, fontaine, braseros, cris), servis depuis public/ambience.
export function productionAmbience(): string[] {
  return [...AMBIENCE_FILES];
}

// Musiques jouées par le jeu (public/music/<id>.m4a).
export function productionMusic(): string[] {
  // Musique des menus, et celles des rives des cartes.
  const music = [...Object.values(MUSIC), ...[MATCH_MAP, TRAINING_MAP, SKIRMISH_MAP].flatMap((map) => [map.music?.aube, map.music?.crepuscule])].filter((id): id is string => !!id);
  return [...new Set(music)].sort();
}
