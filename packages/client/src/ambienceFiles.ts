// Fichiers des sons d'ambiance de la carte (dans public/ambience/), sans le moteur audio : la liste sert aussi au script
// de publication, sous Node (voir productionAssets.ts).
export const AMBIENCE_URL = "ambience/";
export const LOOP_FILES = ["fond_aube", "fond_crepuscule", "riviere", "fontaine", "brasero", "foule"] as const;
export const CALL_FILES = {
  chouette: ["chouette_1", "chouette_2", "chouette_3"],
  corbeau: ["corbeau_1", "corbeau_2", "corbeau_3"],
  cloche: ["cloche_1", "cloche_2"],
};

// Roar of the crowd of a sky arena when a fighter falls.
export const CHEER_FILE = "foule_kill";
// Its applause, which follows the roar.
export const APPLAUSE_FILE = "foule_applaudit";

export const AMBIENCE_FILES: string[] = [...LOOP_FILES, CHEER_FILE, APPLAUSE_FILE, ...Object.values(CALL_FILES).flat()].map((name) => `${AMBIENCE_URL}${name}.mp3`);
