// Private room: its host starts the match whenever they want, or a player asks to trade places, while one is on another
// tab, or in another program with ours still open behind. Ours then calls them back until they are here: its title says why, its icon turns red, blinking, and a sound can
// ring again. (The game loop does not run in a hidden tab: this is started by what comes from the server.)
const BLINK_MS = 1000;
const RING_EVERY = 7;
// The message stays readable in the title: only its sign changes.
const SIGNS = ["🔔", "🔴"];
export const CALLING_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="#e5202b"/><path d="M32 13v24" stroke="#fff" stroke-width="10" stroke-linecap="round"/><circle cx="32" cy="50" r="5.5" fill="#fff"/></svg>',
)}`;

type Page = Pick<Document, "hidden" | "title" | "addEventListener" | "removeEventListener" | "querySelector" | "hasFocus" | "defaultView">;
const away = (page: Page) => page.hidden || !page.hasFocus();

// ring: played again now and then. Returns what stops it (it also stops by itself once the player is back).
export function callBack(text: string, ring?: () => void, page: Page = document): () => void {
  if (!away(page)) return () => {};
  const usual = page.title;
  const icon = page.querySelector<HTMLLinkElement>('link[rel="icon"]');
  const usualIcon = icon?.getAttribute("href") ?? "";
  let beat = 0;
  const show = () => {
    page.title = `${SIGNS[beat % 2]} ${text}`;
    icon?.setAttribute("href", beat % 2 ? usualIcon : CALLING_ICON);
  };
  // At once: the browser slows down the timers of a tab hidden for long.
  show();
  const timer = setInterval(() => {
    beat++;
    show();
    if (beat % RING_EVERY === 0) ring?.();
  }, BLINK_MS);
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    page.removeEventListener("visibilitychange", back);
    page.defaultView?.removeEventListener("focus", back);
    page.title = usual;
    icon?.setAttribute("href", usualIcon);
  };
  const back = () => {
    if (!away(page)) stop();
  };
  page.addEventListener("visibilitychange", back);
  page.defaultView?.addEventListener("focus", back);
  return stop;
}
