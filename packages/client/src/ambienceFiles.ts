// Fichiers des sons d'ambiance de la carte (dans public/ambience/), sans le moteur audio : la liste sert aussi au script
// de publication, sous Node (voir productionAssets.ts).
export const AMBIENCE_URL = "ambience/";
export const LOOP_FILES = ["fond_aube", "fond_crepuscule", "riviere", "fontaine", "brasero"] as const;
export const CALL_FILES = {
  chouette: ["chouette_1", "chouette_2", "chouette_3"],
  corbeau: ["corbeau_1", "corbeau_2", "corbeau_3"],
  cloche: ["cloche_1", "cloche_2"],
};

export const AMBIENCE_FILES: string[] = [...LOOP_FILES, ...Object.values(CALL_FILES).flat()].map((name) => `${AMBIENCE_URL}${name}.mp3`);
