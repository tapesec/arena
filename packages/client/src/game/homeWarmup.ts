// The film of the home screen comes first: what the home prepares for the match in the background waits for it.

// Longest wait for a film that does not come.
const FILM_MAX_MS = 6000;

let ready!: () => void;
const film = new Promise<void>((resolve) => (ready = resolve));

// The film plays without stopping from here (or there is none).
export const filmReady = () => ready();
export const afterFilm = () => Promise.race([film, new Promise<void>((resolve) => setTimeout(resolve, FILM_MAX_MS))]);
