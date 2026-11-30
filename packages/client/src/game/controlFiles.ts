// Fichiers du contrôle de zones (scripts/build-control-assets.mjs), à part de l'affichage : le script de publication
// les lit sous Node, sans Babylon.
export const STELE_FILES = ["models/control/stele-neutre.glb", "models/control/stele-aube.glb", "models/control/stele-crepuscule.glb"];
export const INSIGNIA_FILES = ["models/control/insigne-aube.webp", "models/control/insigne-crepuscule.webp"];
export const CONTROL_ASSET_FILES = [...STELE_FILES, ...INSIGNIA_FILES];
