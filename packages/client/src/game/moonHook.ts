import type { CharacterAssets } from "./characterAssets";

// The Nightrunner's grapple (2026-12-30): three black crescents, shot from his blunderbuss at the end of a thin chain (see
// GrappleFx). In public/models/ (made by scripts/build-marksman-gear.py, copied by scripts/assemble-marksman-gear.mjs).
export const HOOK_FILE = "summons/moon-hook.glb";

export type HookModel = NonNullable<Awaited<ReturnType<CharacterAssets["prop"]>>>;
