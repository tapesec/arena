// Fichiers des sons d'ambiance de la carte (dans public/ambience/), sans le moteur audio : la liste sert aussi au script
// de publication, sous Node (voir productionAssets.ts).
export const AMBIENCE_URL = "ambience/";

// Roar of the crowd of the arena when a fighter falls.
export const CHEER_FILE = "foule_kill";
// Its applause, which follows the roar.
export const APPLAUSE_FILE = "foule_applaudit";

export const AMBIENCE_FILES: string[] = ["brasero", "foule", CHEER_FILE, APPLAUSE_FILE].map((name) => `${AMBIENCE_URL}${name}.mp3`);
