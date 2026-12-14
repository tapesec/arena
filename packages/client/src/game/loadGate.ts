// Downloads that can wait for the loading screen to be gone (map music, the Kraken, the characters of later tutorial
// steps): while the game loads what its first image needs, they would only share the connection of a phone with it
// (measured 2026-12-13: 11 MB of music downloaded next to the 60 MB of the arena). The game holds the gate while its
// loading screen is up; with no game loading (home screen), nothing waits.

// Longest wait: a loading screen that never ends (lost connection) must not silence the music for good.
const MAX_WAIT_MS = 90_000;

let gate: Promise<void> | null = null;

// Called by the game when its loading starts; the function returned opens the gate (loading done, or game closed).
export function holdBackgroundDownloads(): () => void {
  let open!: () => void;
  const mine = new Promise<void>((resolve) => (open = resolve));
  gate = mine;
  const timer = setTimeout(open, MAX_WAIT_MS);
  void mine.then(() => {
    clearTimeout(timer);
    if (gate === mine) gate = null;
  });
  return open;
}

// Resolves once no game is loading (at once on the home screen).
export function afterLoadingScreen(): Promise<void> {
  return gate ?? Promise.resolve();
}
