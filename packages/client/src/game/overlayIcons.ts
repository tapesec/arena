import { setOverlayIcons } from "./overlays2d";

// Hands the icons of the game (src/icons/*.svg) to the 2D overlays, which can show one instead of a text
// ("icon:<name>", see overlays2d.ts). A module of its own: the file listing only exists in the bundled pages.
const ICON_FILES = import.meta.glob<string>("../icons/*.svg", { query: "?raw", import: "default", eager: true });
const ICONS = new Map(Object.entries(ICON_FILES).map(([file, svg]) => [file.slice("../icons/".length, -".svg".length), svg]));
setOverlayIcons((name) => ICONS.get(name) ?? null);
