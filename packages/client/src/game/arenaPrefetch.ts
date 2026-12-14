import { MATCH_MAP } from "@arena/shared";
import { assetUrl } from "../assets";
import { mapDecorLibraries, mapDecorPath } from "../mapAssets";
import { readItem, writeItem } from "../storage";
import { ANIMATION_LIBRARIES, usedAnimations } from "./characterAssets";
import { gameCharacterFiles } from "./gameAppearances";
import { afterLoadingScreen } from "./loadGate";
import { MIXAMO_ANIMATIONS } from "./mixamo";

// The tutorial and the arena have their own decor files (see scripts/build-map-decor.ts): the tutorial starts faster,
// but the first match would then download the arena's decor (about 30 MB). Once the tutorial is playing, those files
// are downloaded into the browser cache, so the match finds them there.
//
// Download only: nothing is parsed or sent to the GPU, and each body is streamed and dropped chunk by chunk (no large
// buffer, no garbage collection pause), so the tutorial's frame rate is untouched. It starts a little after the
// tutorial's first step, once its music and ambience loops have had time to arrive, then goes one file at a time at
// low priority. Skipped when the device saves data or is on a very slow connection, outside the published game
// (development loads the editor's decor), and when this version of the arena decor was already fetched.
//
// The home screen does the same for a visitor who is not sent to the tutorial (prefetchFromHome): while the nickname
// is typed, the arena decor and the characters go into the cache, so the lobby and the loading screen of the first
// match find most of their files there.
//
// The download outlives the tutorial: leaving it for a match is exactly when the files are needed. A match only stops
// it from starting new files (stopArenaPrefetch, as soon as the match is asked for). The file in progress finishes;
// if the match asks for it before then, Chrome and Firefox wait for that download, Safari may fetch it a second time.

const START_DELAY_MS = 10_000;
// Arena decor files already in the cache (their hashed URLs, joined): a replayed tutorial does not read them again.
const DONE_KEY = "arena.arenaDecorPrefetched";

type NetworkInformation = { saveData?: boolean; effectiveType?: string };

let started = false;
let stopped = false;

function shouldSkip(): boolean {
  if (!import.meta.env.PROD || import.meta.env.VITE_LOCAL_PREVIEW === "1") return true;
  const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection;
  return !!connection?.saveData || connection?.effectiveType === "slow-2g" || connection?.effectiveType === "2g";
}

// Reads a response to the end without keeping it: the HTTP cache stores the whole file.
async function drain(response: Response): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) {
    await response.blob();
    return;
  }
  while (!(await reader.read()).done) {
    // Each chunk is dropped as soon as it is read.
  }
}

// Home screen: the files of the characters come first (the lobby shows them), then the arena decor.
const HOME_DELAY_MS = 1500;
export function prefetchFromHome() {
  const animations = usedAnimations();
  const models = [
    ...ANIMATION_LIBRARIES,
    ...Object.entries(MIXAMO_ANIMATIONS).flatMap(([name, file]) => (animations.has(name) ? [file] : [])),
    ...gameCharacterFiles(),
  ];
  prefetchArenaDecor(HOME_DELAY_MS, models.map((file) => assetUrl(`models/${file}`)));
}

// Starts the download (once per page), a little after the tutorial's first step. first: files to fetch before the decor.
export function prefetchArenaDecor(delayMs = START_DELAY_MS, first: string[] = []) {
  if (started || shouldSkip()) return;
  started = true;
  const urls = [...first, ...mapDecorLibraries(MATCH_MAP).map(({ file }) => assetUrl(mapDecorPath(MATCH_MAP, file)))];
  const version = urls.join(" ");
  if (readItem(DONE_KEY) === version) return;
  setTimeout(() => {
    void (async () => {
      for (const url of urls) {
        // A tutorial that started meanwhile loads first (see loadGate.ts); a match stops the prefetch.
        await afterLoadingScreen();
        if (stopped) return;
        try {
          const response = await fetch(url, { priority: "low" } as RequestInit);
          if (!response.ok) return;
          await drain(response);
        } catch {
          // Network failure: the match downloads the files itself.
          return;
        }
      }
      writeItem(DONE_KEY, version);
    })();
  }, delayMs);
}

// A match is loading its own decor: no new file is started (the one in progress finishes and goes into the cache).
export function stopArenaPrefetch() {
  stopped = true;
}
