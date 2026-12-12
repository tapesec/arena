// A tab opened before a deploy keeps the old index.html, whose lazily loaded chunks are deleted by the next deploy
// (deploy/install.sh keeps only the current release). The first dynamic import then fails ("Importing a module script
// failed", Sentry ARENA-4) and part of the game never loads. Reloading fetches the current version.
//
// At most one automatic reload per minute: if the chunk is missing for another reason, the page does not loop.

const KEY = "arena.staleChunkReload";
const MIN_INTERVAL_MS = 60_000;

export function reloadOnStaleChunks() {
  window.addEventListener("vite:preloadError", (event) => {
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(KEY)) || 0;
    } catch {
      // Storage blocked (private mode, partitioned iframe): no way to detect a loop, so no automatic reload.
      return;
    }
    if (Date.now() - last < MIN_INTERVAL_MS) return;
    try {
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      return;
    }
    // The error is expected and handled here: it is not reported.
    event.preventDefault();
    location.reload();
  });
}
