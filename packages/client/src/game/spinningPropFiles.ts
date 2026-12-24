// Files of the parts that turn on top of full models (see spinningProps.ts), by full model (key of CUSTOM_MODELS),
// relative to the appearance editor's folder (custom/…). Kept apart from spinningProps.ts (Babylon) so that the build
// scripts can copy them next to the game's characters (scripts/build-appearances.ts).
export const SPINNING_PROP_FILES: Record<string, string> = {
  Gardien_Aube: "custom/Gardien_Aube_Rotor.glb",
  Gardien_Aube_Pieces: "custom/Gardien_Aube_Sails.glb",
};

// The same for what a character rides (see mount.ts).
export const MOUNT_FILES: Record<string, string> = {
  Nuee_Pretre: "custom/Nuee_Pretre_Ane.glb",
};
