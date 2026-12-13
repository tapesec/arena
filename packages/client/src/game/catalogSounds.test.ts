import assert from "node:assert/strict";
import { test } from "node:test";
import soundCatalog from "../audio/soundCatalog.json";
import { trackCueRecipes } from "./codeSounds";
import { CATALOG_SOUNDS, FINAL_STINGERS, KRAKEN_SOUNDS } from "./commonSounds";

// Catalog sounds the code plays by name. A whole track that chains many variants (a pack's long take) would play for
// a minute, past the end of the match (Shield bash, 2026-12-13): only short single sounds, or a piece of a cut track.
const MAX_SECONDS = 8;
const byName = new Map(soundCatalog.map((sound) => [sound.name, sound as { name: string; duration: number; split?: boolean }]));

test("catalog sounds played by name are short single sounds", () => {
  const names = new Set([...trackCueRecipes(), ...Object.values(CATALOG_SOUNDS).flat(), ...Object.values(KRAKEN_SOUNDS), ...Object.values(FINAL_STINGERS)]);
  for (const name of names) {
    const sound = byName.get(name);
    assert.ok(sound, `${name} is not in the sound catalog`);
    assert.ok(!sound.split, `${name} is a cut track: play one of its pieces (${name}_part1…)`);
    assert.ok(sound.duration <= MAX_SECONDS, `${name} lasts ${sound.duration} s (over ${MAX_SECONDS} s)`);
  }
});
