import { SKIRMISH_CLASSES, SKIRMISH_MAP } from "@arena/shared";
import { assetUrl } from "../assets";
import { mapDecorLibraries, mapDecorPath } from "../mapAssets";
import { readItem, writeItem } from "../storage";
import { ANIMATION_LIBRARIES, MIXAMO_TEMPLATE, classClips } from "./characterAssets";
import { savesData } from "./homeWarmup";
import { gameCharacterFiles } from "./gameAppearances";
import { afterLoadingScreen } from "./loadGate";
import { MIXAMO_ANIMATIONS } from "./mixamo";

// While the nickname is typed on the home screen (prefetchFromHome), or once the tutorial is playing, the files of the
// first 3v3 match (its characters, the arena's decor, see scripts/build-map-decor.ts) are downloaded into the browser
// cache, so the lobby and the loading screen find most of them there.
//
// Download only: nothing is parsed or sent to the GPU, and each body is streamed and dropped chunk by chunk (no large
// buffer, no garbage collection pause), so the tutorial's frame rate is untouched. It starts a little after the
// tutorial's first step, once its music and ambience loops have had time to arrive, then goes two files at a time at
// low priority. Skipped when the device saves data or is on a very slow connection, outside the published game
// (development loads the editor's decor), and when this version of the arena decor was already fetched.
//
// The download outlives the tutorial: leaving it for a match is exactly when the files are needed. A match only stops
// it from starting new files (stopArenaPrefetch, as soon as the match is asked for). The file in progress finishes;
// if the match asks for it before then, Chrome and Firefox wait for that download, Safari may fetch it a second time.

const START_DELAY_MS = 10_000;
// Arena decor files already in the cache (their hashed URLs, joined): a replayed tutorial does not read them again.
const DONE_KEY = "arena.arenaDecorPrefetched";

let started = false;
let stopped = false;

function shouldSkip(): boolean {
  if (!import.meta.env.PROD || import.meta.env.VITE_LOCAL_PREVIEW === "1") return true;
  return savesData();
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

// Files downloaded at the same time.
const LANES = 2;

// Home screen: the files of the characters come first (the lobby shows them), then the arena decor.
const HOME_DELAY_MS = 1500;
export function prefetchFromHome(): Promise<void> {
  const animations = new Set(SKIRMISH_CLASSES.flatMap((id) => [...classClips(id)]));
  const models = [
    ...ANIMATION_LIBRARIES,
    MIXAMO_TEMPLATE,
    ...Object.entries(MIXAMO_ANIMATIONS).flatMap(([name, file]) => (animations.has(name) ? [file] : [])),
    ...gameCharacterFiles(SKIRMISH_CLASSES),
  ];
  return prefetchArenaDecor(HOME_DELAY_MS, models.map((file) => assetUrl(`models/${file}`)));
}

// Starts the download (once per page), a little after the tutorial's first step. first: files to fetch before the decor.
export async function prefetchArenaDecor(delayMs = START_DELAY_MS, first: string[] = []): Promise<void> {
  if (started || shouldSkip()) return;
  started = true;
  const urls = [...first, ...mapDecorLibraries(SKIRMISH_MAP).map(({ file }) => assetUrl(mapDecorPath(SKIRMISH_MAP, file)))];
  const version = urls.join(" ");
  if (readItem(DONE_KEY) === version) return;
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  let failed = false;
  const lane = async () => {
    for (let url = urls.shift(); url && !failed; url = urls.shift()) {
      // A tutorial that started meanwhile loads first (see loadGate.ts); a match stops the prefetch.
      await afterLoadingScreen();
      if (stopped) return;
      try {
        const response = await fetch(url, { priority: "low" } as RequestInit);
        if (!response.ok) throw new Error(String(response.status));
        await drain(response);
      } catch {
        // Network failure: the match downloads the files itself.
        failed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: LANES }, lane));
  if (!failed && !stopped) writeItem(DONE_KEY, version);
}

// A match is loading its own decor: no new file is started (the one in progress finishes and goes into the cache).
export function stopArenaPrefetch() {
  stopped = true;
}
