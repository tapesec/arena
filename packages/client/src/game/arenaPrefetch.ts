import { MATCH_MAP } from "@arena/shared";
import { assetUrl } from "../assets";
import { mapDecorLibraries, mapDecorPath } from "../mapAssets";

// The tutorial and the arena have their own decor files (see scripts/build-map-decor.ts): the tutorial starts faster,
// but the first match would then download the arena's decor (about 30 MB). Once the tutorial is well under way, those
// files are downloaded into the browser cache, so the match finds them there.
//
// Download only: nothing is parsed or sent to the GPU, so the tutorial's frame rate is untouched. One file at a time
// and at low priority, so anything the tutorial still asks for goes first. Skipped when the device saves data or is
// on a very slow connection, and outside the published game (development loads the editor's decor).

type NetworkInformation = { saveData?: boolean; effectiveType?: string };

function shouldSkip(): boolean {
  if (!import.meta.env.PROD || import.meta.env.VITE_LOCAL_PREVIEW === "1") return true;
  const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection;
  return !!connection?.saveData || connection?.effectiveType === "slow-2g" || connection?.effectiveType === "2g";
}

// Starts the download; returns a function that cancels it (leaving the tutorial early).
export function prefetchArenaDecor(): () => void {
  if (shouldSkip()) return () => {};
  const controller = new AbortController();
  void (async () => {
    for (const { file } of mapDecorLibraries(MATCH_MAP)) {
      if (controller.signal.aborted) return;
      try {
        const response = await fetch(assetUrl(mapDecorPath(MATCH_MAP, file)), { signal: controller.signal, priority: "low" } as RequestInit);
        // Reading the body stores the whole file in the cache; the bytes are dropped right after.
        await response.arrayBuffer();
      } catch {
        // Cancelled, or a network failure: the match downloads the file itself.
        if (controller.signal.aborted) return;
      }
    }
  })();
  return () => controller.abort();
}
