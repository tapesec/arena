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
// it from starting new files (stopArenaPrefetch, as soon as the match is asked for); the lobby of the 3v3 takes it up
// again once its characters are there (prefetchFromLobby), until the loading screen. The file in progress finishes;
// if the match asks for it before then, Chrome and Firefox wait for that download, Safari may fetch it a second time.

const START_DELAY_MS = 10_000;
// Arena decor files already in the cache (their hashed URLs, joined): a replayed tutorial does not read them again.
const DONE_KEY = "arena.arenaDecorPrefetched";

let started = false;
// Grows at each stop: a download under way sees that it is no longer the current one.
let run = 0;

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
  return prefetchFirstMatch(HOME_DELAY_MS, false);
}

// Lobby of the 3v3: what the home screen had no time to fetch (what it did comes from the cache). The match holds the
// background downloads back until its loading is over (see loadGate.ts): not this one, which comes before.
export function prefetchFromLobby(): Promise<void> {
  return prefetchFirstMatch(0, true);
}

function prefetchFirstMatch(delayMs: number, atOnce: boolean): Promise<void> {
  const animations = new Set(SKIRMISH_CLASSES.flatMap((id) => [...classClips(id)]));
  const models = [
    ...ANIMATION_LIBRARIES,
    MIXAMO_TEMPLATE,
    ...Object.entries(MIXAMO_ANIMATIONS).flatMap(([name, file]) => (animations.has(name) ? [file] : [])),
    ...gameCharacterFiles(SKIRMISH_CLASSES),
  ];
  return prefetchArenaDecor(delayMs, models.map((file) => assetUrl(`models/${file}`)), atOnce);
}

// Starts the download (one at a time), a little after the tutorial's first step. first: files to fetch before
// the decor. atOnce: even while a match loads.
export async function prefetchArenaDecor(delayMs = START_DELAY_MS, first: string[] = [], atOnce = false): Promise<void> {
  if (started || shouldSkip()) return;
  started = true;
  const mine = run;
  const urls = [...first, ...mapDecorLibraries(SKIRMISH_MAP).map(({ file }) => assetUrl(mapDecorPath(SKIRMISH_MAP, file)))];
  const version = urls.join(" ");
  if (readItem(DONE_KEY) === version) return;
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  let failed = false;
  const lane = async () => {
    for (let url = urls.shift(); url && !failed; url = urls.shift()) {
      // A tutorial that started meanwhile loads first (see loadGate.ts); a match stops the prefetch.
      if (!atOnce) await afterLoadingScreen();
      if (run !== mine) return;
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
  if (!failed && run === mine) writeItem(DONE_KEY, version);
}

// A match is loading its own decor: no new file is started (the one in progress finishes and goes into the cache).
export function stopArenaPrefetch() {
  run++;
  started = false;
}
