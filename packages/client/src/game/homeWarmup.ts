// The film of the home screen comes first: what the home prepares for the match in the background waits for it.

type NetworkInformation = { saveData?: boolean; effectiveType?: string };
// The device saves data, or is on a very slow connection: nothing is fetched before it is needed.
export function savesData(): boolean {
  const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection;
  return !!connection?.saveData || connection?.effectiveType === "slow-2g" || connection?.effectiveType === "2g";
}

// The film of the home is in its opening, made on the first bars of the menu's music: they are only played with it.
let opening = false;
export const setHomeOpening = (value: boolean) => void (opening = value);
export const homeOpening = () => opening;

// Longest wait for a film that does not come.
const FILM_MAX_MS = 6000;

let ready!: () => void;
const film = new Promise<void>((resolve) => (ready = resolve));

// The film plays without stopping from here (or there is none).
export const filmReady = () => ready();
export const afterFilm = () => Promise.race([film, new Promise<void>((resolve) => setTimeout(resolve, FILM_MAX_MS))]);
