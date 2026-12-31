import { facePicture } from "../pictures";

// "Wanted", over the prey of the Nightrunner's Contract (the designer, 2026-12-30): its own face on a worn sheet, nailed there
// by a knife; the line under it runs out with the time left. Its look and its movements are in styles.css (.wanted).

// (No gradient: its id would be shared by all the posters.) The knife, its point in the paper, its handle up to the right.
const KNIFE =
  '<svg viewBox="0 0 40 44" aria-hidden="true">' +
  '<ellipse cx="8" cy="40" rx="5" ry="1.8" fill="#1a0f06" opacity=".55"/><g stroke="#140c08" stroke-width="1.6" stroke-linejoin="round" transform="rotate(32 8 40)">' +
  '<path d="M8 41 L4.6 33 L4.6 17 L11.4 17 L11.4 33 Z" fill="#dfe5eb"/><path d="M8 41 L8 17 L11.4 17 L11.4 33 Z" fill="#77818d" stroke="none"/><path d="M1.6 13.6 h12.8 v3.6 h-12.8 z" fill="#8d8478"/><path d="M5.2 13.6 L4.8 2.6 h6.4 L10.8 13.6 z" fill="#5a3520"/><path d="M5 6.4 h6 M5 9.8 h6" stroke-width="1.1"/><circle cx="8" cy="1.6" r="2.6" fill="#39d69a"/></g></svg>';

export interface Wanted {
  classId: string;
  camp: number;
  // Of the time of the Contract (1 to 0).
  left: number;
}

export interface Poster {
  element: HTMLDivElement;
  line: HTMLElement;
  left: number;
}

export function createPoster({ classId, camp }: Wanted): Poster {
  const element = document.createElement("div");
  element.className = "wanted";
  element.setAttribute("aria-hidden", "true");
  const face = facePicture(classId, camp);
  element.innerHTML = `<div class="wanted-drop"><div class="wanted-sheet"><b>WANTED</b><i>${face ? `<img src="${face}" alt="" draggable="false">` : ""}</i><u></u></div><div class="wanted-knife">${KNIFE}</div></div>`;
  return { element, line: element.querySelector("u")!, left: -1 };
}
