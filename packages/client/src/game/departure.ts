// Private room: its host starts the match whenever they want, while the others may be on another tab. The title of ours
// then calls them back, blinking until they are here. (No sound of the game loop runs in a hidden tab: this is started by
// the message of the server.)
const BLINK_MS = 1000;

type Page = Pick<Document, "hidden" | "title" | "addEventListener" | "removeEventListener">;

// Returns what stops it (it also stops by itself once the tab is shown).
export function callBack(text: string, page: Page = document): () => void {
  if (!page.hidden) return () => {};
  const usual = page.title;
  // At once: the browser slows down the timers of a tab hidden for long.
  page.title = text;
  const timer = setInterval(() => (page.title = page.title === text ? usual : text), BLINK_MS);
  const stop = () => {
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
