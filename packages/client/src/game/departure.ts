// Private room: its host starts the match whenever they want, or a player asks to trade places, while one is on another
// tab. The title of ours then calls them back, blinking until they are here. (The game loop does not run in a hidden
// tab: this is started by what comes from the server.)
const BLINK_MS = 1000;

type Page = Pick<Document, "hidden" | "title" | "addEventListener" | "removeEventListener">;

// Returns what stops it (it also stops by itself once the tab is shown).
export function callBack(text: string, page: Page = document): () => void {
  if (!page.hidden) return () => {};
  const usual = page.title;
  // At once: the browser slows down the timers of a tab hidden for long.
  page.title = text;
  const timer = setInterval(() => (page.title = page.title === text ? usual : text), BLINK_MS);
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    page.removeEventListener("visibilitychange", shown);
    page.title = usual;
  };
  const shown = () => {
    if (!page.hidden) stop();
  };
  page.addEventListener("visibilitychange", shown);
  return stop;
}
