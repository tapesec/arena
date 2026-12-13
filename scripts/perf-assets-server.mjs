// Local stand-in for the assets CDN, to measure loading times as a phone on a mobile network would see them: serves
// a folder written by `npm run deploy-assets -- --local <folder>` with the headers of the bucket (Brotli for the files
// that have a ".br" twin, immutable cache), through one shared bandwidth limit and a delay per request.
//
// Usage: node scripts/perf-assets-server.mjs <folder> [--port 4174] [--mbps 10] [--latency 60] [--no-store]
//   --mbps 0: no limit. --no-store: nothing is cached by the browser (every run is a first visit).
// Safari only accepts Brotli over HTTPS: over plain http it gets the readable file, paced as if its Brotli twin were
// on the wire (same transfer time, and the totals count the Brotli size), so the measure matches the real CDN.
// Build the client with VITE_ASSETS_URL=http://<host>:<port>/ (and the manifest written by --local) to load from it.
// /__stats returns the totals since the last /__reset (requests, bytes on the wire, size of each file).
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? Number(args[at + 1]) : fallback;
};
const ROOT = path.resolve(args[0] ?? ".");
const PORT = option("port", 4174);
const MBPS = option("mbps", 10);
const LATENCY_MS = option("latency", 60);
const NO_STORE = args.includes("--no-store");

const TYPES = {
  ".glb": "model/gltf-binary",
  ".fbx": "application/octet-stream",
  ".webp": "image/webp",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".json": "application/json",
  ".bin": "application/octet-stream",
};

// One token bucket for every connection, like the single radio link of a phone: bytes allowed per tick.
const TICK_MS = 20;
const bytesPerTick = MBPS > 0 ? (MBPS * 1e6) / 8 / (1000 / TICK_MS) : Infinity;
const waiting = [];
let cursor = 0;
if (MBPS > 0) {
  setInterval(() => {
    let budget = bytesPerTick;
    // Round robin between the transfers in progress, in chunks, so that small files are not stuck behind big ones.
    while (budget > 0 && waiting.length) {
      cursor %= waiting.length;
      const job = waiting[cursor];
      // cost: bytes on the wire for one byte of the file (below 1 when the file stands for its Brotli twin).
      const size = Math.min(Math.ceil(budget / job.cost), 16384, job.data.length - job.sent);
      job.res.write(job.data.subarray(job.sent, job.sent + size));
      job.sent += size;
      budget -= size * job.cost;
      if (job.sent >= job.data.length) {
        job.res.end();
        waiting.splice(cursor, 1);
      } else cursor++;
    }
  }, TICK_MS);
}

let stats = { requests: 0, bytes: 0, files: {} };

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Timing-Allow-Origin", "*");
  if (url.pathname === "/__stats" || url.pathname === "/__reset") {
    const body = JSON.stringify(stats);
    if (url.pathname === "/__reset") stats = { requests: 0, bytes: 0, files: {} };
    res.setHeader("Content-Type", "application/json");
    res.end(body);
    return;
  }
  let file = "";
  try {
    file = path.join(ROOT, decodeURIComponent(url.pathname));
  } catch {
    // Malformed address: answered as a missing file.
  }
  if (!file.startsWith(ROOT + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.statusCode = 404;
    res.end("not found");
    return;
  }
  const twin = existsSync(`${file}.br`) ? statSync(`${file}.br`).size : 0;
  const compressed = twin > 0 && /\bbr\b/.test(String(req.headers["accept-encoding"] ?? ""));
  const data = readFileSync(compressed ? `${file}.br` : file);
  const wire = twin > 0 ? twin : data.length;
  res.setHeader("Content-Type", TYPES[path.extname(file)] ?? "application/octet-stream");
  res.setHeader("Cache-Control", NO_STORE ? "no-store" : "public, max-age=31536000, immutable");
  res.setHeader("Content-Length", data.length);
  if (compressed) res.setHeader("Content-Encoding", "br");
  stats.requests++;
  stats.bytes += wire;
  stats.files[url.pathname] = wire;
  setTimeout(() => {
    if (MBPS > 0) {
      waiting.push({ res, data, sent: 0, cost: wire / data.length });
      res.on("close", () => {
        const at = waiting.findIndex((job) => job.res === res);
        if (at >= 0) waiting.splice(at, 1);
      });
    } else res.end(data);
  }, LATENCY_MS);
}).listen(PORT, () => console.log(`assets: ${ROOT} on http://localhost:${PORT}/ (${MBPS || "unlimited"} Mbit/s, ${LATENCY_MS} ms per request)`));
