// A tab opened before a deploy keeps the old index.html. The server only serves the current release's files
// (staticClient.ts), so after the next deploy the old lazily loaded chunks are gone: the first dynamic import fails
// ("Importing a module script failed", Sentry ARENA-4) and part of the game never loads.
//
// On a failed chunk, the page asks the server for its current index.html. If its entry script differs from the one
// this page runs, a newer version was deployed: the page reloads (at most once a minute, so a broken deploy cannot
// loop) and the errors of the old version are not reported. Otherwise (flaky network, blocked file) nothing changes:
// the error goes on as before and is reported.

const KEY = "arena.staleChunkReload";
const MIN_INTERVAL_MS = 60_000;
const RECHECK_MS = 30_000;

// Pending or finished check: true when a newer version is deployed (this tab is stale).
let staleCheck: Promise<boolean> | null = null;

// Resolves to true when this tab is known to run an outdated version (errors from it are not worth reporting).
export function isStaleVersion(): Promise<boolean> {
  return staleCheck ?? Promise.resolve(false);
}

function entryScript(html: string): string | null {
  return /<script[^>]*type="module"[^>]*src="([^"]+)"/.exec(html)?.[1] ?? null;
}

async function newerVersionDeployed(): Promise<boolean> {
  const current = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute("src");
  if (!current) return false;
  try {
    const response = await fetch("/", { cache: "no-store" });
    if (!response.ok) return false;
    const latest = entryScript(await response.text());
    return latest !== null && latest !== current;
  } catch {
    return false;
  }
}

// Reloads unless the page already reloaded less than a minute ago; returns whether it does.
function reloadOnce(): boolean {
  try {
    if (Date.now() - (Number(sessionStorage.getItem(KEY)) || 0) < MIN_INTERVAL_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // Storage blocked (private mode, partitioned iframe): no way to prevent a loop, so no automatic reload.
    return false;
  }
  location.reload();
  return true;
}

export function reloadOnStaleChunks() {
  window.addEventListener("vite:preloadError", () => {
    // Several imports can fail together: one check for all of them.
    if (staleCheck) return;
    staleCheck = newerVersionDeployed();
    void staleCheck.then((stale) => {
      if (stale && reloadOnce()) return;
      // Not stale, or no reload possible (errors are then reported again): a later failure checks again, but not
      // before RECHECK_MS, so a chunk failing in a loop does not ask for the page each time.
      setTimeout(() => (staleCheck = null), RECHECK_MS);
      if (stale) staleCheck = Promise.resolve(false);
    });
  });
}
