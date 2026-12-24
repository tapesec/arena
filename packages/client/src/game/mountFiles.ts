// Files of what characters ride (see mount.ts), by full model (key of CUSTOM_MODELS), relative to the appearance
// editor's folder (custom/…). Kept apart from mount.ts (Babylon) so that the build scripts can copy them next to the
// game's characters (scripts/build-appearances.ts).
export const MOUNT_FILES: Record<string, string> = {
  Nuee_Pretre: "custom/Nuee_Pretre_Ane.glb",
};
