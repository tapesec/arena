import { completeMatchMap, type GameMap } from "@arena/shared";

// The whole 8v8 map, downloaded only by those who need it (an 8v8 match, the tutorial's big map, the editor pages): it
// weighs as much as the rest of the first script. Until then MATCH_MAP only has its size, starts and rules.
let loading: Promise<void> | null = null;

export function loadMatchMap(): Promise<void> {
  loading ??= import("../../shared/src/maps/arene.json?full")
    .then((module) => completeMatchMap(module.default as GameMap))
    .catch((error: unknown) => {
      // The next call tries again.
      loading = null;
      throw error;
    });
  return loading;
}
