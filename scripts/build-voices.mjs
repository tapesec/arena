// Converts the recorded lines of the two announcers of the arena (assets-source/voices/<voice>/<line>.mp3 or .wav, out of
// git) to light files for the web: packages/client/public/voices/<voice>/<line>.m4a. The level, the bass and the echo
// are already in the recordings (the same for both voices, see handoff.md): only the format changes here. A line much
// weaker or louder than the others is reported: it would be lost under the crowd.
// The names of the lines are in packages/client/src/game/announcerLines.ts; its test checks that none is missing.
//
// Usage: node scripts/build-voices.mjs (needs afconvert, part of macOS, and ffmpeg)
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(ROOT, "assets-source/voices");
const OUT = path.join(ROOT, "packages/client/public/voices");
// Speech in mono: 64 kbit/s is enough (about 25 kB a line; a match loads some 130 of them in the background).
const BITRATE = 64000;

const LEVEL_SLACK = 3; // dB
const levels = [];

const work = mkdtempSync(path.join(tmpdir(), "arena-voices-"));
let count = 0;
let made = 0;
let bytes = 0;
try {
  for (const voice of readdirSync(SOURCE).filter((name) => !name.startsWith("."))) {
    mkdirSync(path.join(OUT, voice), { recursive: true });
    for (const file of readdirSync(path.join(SOURCE, voice)).filter((name) => /\.(mp3|wav)$/.test(name))) {
      const wav = path.join(work, "line.wav");
      const out = path.join(OUT, voice, file.replace(/\.\w+$/, ".m4a"));
      execFileSync("ffmpeg", ["-v", "error", "-y", "-i", path.join(SOURCE, voice, file), "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", wav]);
      // (A line already made is left alone: made again, it would count as a new file to publish. Delete it to have it made.)
      if (!existsSync(out) || statSync(out).mtimeMs < statSync(path.join(SOURCE, voice, file)).mtimeMs) {
        // (Aside first: a conversion cut short leaves nothing behind.)
        const done = path.join(work, "line.m4a");
        execFileSync("afconvert", ["-f", "m4af", "-d", "aac", "-b", String(BITRATE), "-c", "1", wav, done]);
        copyFileSync(done, out);
        made++;
      }
      const measured = spawnSync("ffmpeg", ["-hide_banner", "-i", wav, "-af", "ebur128", "-f", "null", "-"], { encoding: "utf8" }).stderr;
      levels.push({ line: `${voice}/${file}`, level: Number(measured.match(/I:\s+(-?[\d.]+) LUFS\s+Threshold/)?.[1]) });
      count++;
      bytes += statSync(out).size;
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
levels.sort((a, b) => a.level - b.level);
const usual = levels[levels.length >> 1].level;
for (const { line, level } of levels) if (!(Math.abs(level - usual) <= LEVEL_SLACK)) console.warn(`${line}: ${level} LUFS, the others are around ${usual}`);
console.log(`${count} lines, ${made} made now, ${(bytes / 1e6).toFixed(1)} MB`);
