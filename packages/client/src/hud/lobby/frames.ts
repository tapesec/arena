// Cut frames of the lobby and home plates (mockup validated on 2026-12-27, maquettes/sources/cadres.js): the outline and
// the metal are computed for the size of each plate, the material (mother-of-pearl, obsidian) stays in the CSS.
// One shape per role: panel and bar (stepped notches), class (a point towards the character), camp (each points to its
// side), button (a cartouche with two points).
export type PlateKind = "panel" | "bar" | "class" | "dawn" | "dusk" | "button";

interface Shape {
  // Radius of the notches, their step, the ends (notched or pointed), depth of the points.
  r: number;
  s: number;
  left: "notch" | "point";
  right: "notch" | "point";
  e: number;
}

// Light on the metal, from its lit edge to the other one, in each camp.
const RIM = [
  ["#fffaf0", "#e8c88c", "#a27333", "#6b4415", "#dcb878"],
  ["#f6f3ff", "#aaa3d0", "#454159", "#1b1924", "#7a739f"],
];
const HOT = [
  ["#fff8dc", "#f6c052", "#a5680f", "#7a4a08", "#ffe19a"],
  ["#ffffff", "#d6d0ff", "#7a70c2", "#4a4287", "#d9d3ff"],
];
const STOPS = [0, 0.24, 0.58, 0.8, 1];

const n = (value: number) => +value.toFixed(2);

function shapeOf(kind: PlateKind, hot: boolean): Shape {
  if (kind === "button") return { r: 0, s: 0, left: "point", right: "point", e: 26 };
  if (kind === "dawn") return { r: 9, s: 3, left: "point", right: "notch", e: 20 };
  if (kind === "dusk") return { r: 9, s: 3, left: "notch", right: "point", e: 20 };
  if (kind === "class") return hot ? { r: 10, s: 3, left: "notch", right: "point", e: 14 } : { r: 10, s: 3, left: "notch", right: "notch", e: 0 };
  if (kind === "panel") return { r: 22, s: 7, left: "notch", right: "notch", e: 0 };
  return { r: 12, s: 4, left: "notch", right: "notch", e: 0 };
}

// Outline of a plate, i inside its edge.
function outline(shape: Shape, w: number, h: number, i: number): string {
  const { r, s, left, right, e } = shape;
  const m = h / 2;
  const k = i <= s ? r + s + i : s + Math.sqrt(Math.max(0, (r + i) ** 2 - (i - s) ** 2));
  const q = Math.max(i, s);
  const W = w - i;
  const H = h - i;
  const a = r + i;
  const tip = e ? (i * Math.hypot(e, m)) / m : i;
  const b = e + (i * (Math.hypot(e, m) - e)) / m;
  const bend = (e - 2) * 0.38;
  const path = [left === "point" ? `M${n(b)} ${n(i)}` : `M${n(k)} ${n(i)}`];
  if (right === "point") path.push(`L${n(w - b)} ${n(i)}Q${n(w - b + bend)} ${n(m * 0.62)} ${n(w - tip)} ${n(m)}Q${n(w - b + bend)} ${n(h - m * 0.62)} ${n(w - b)} ${n(H)}`);
  else
    path.push(
      `L${n(w - k)} ${n(i)}L${n(w - k)} ${n(q)}A${n(a)} ${n(a)} 0 0 0 ${n(w - q)} ${n(k)}L${n(W)} ${n(k)}L${n(W)} ${n(h - k)}L${n(w - q)} ${n(h - k)}A${n(a)} ${n(a)} 0 0 0 ${n(w - k)} ${n(h - q)}L${n(w - k)} ${n(H)}`,
    );
  if (left === "point") path.push(`L${n(b)} ${n(H)}Q${n(b - bend)} ${n(h - m * 0.62)} ${n(tip)} ${n(m)}Q${n(b - bend)} ${n(m * 0.62)} ${n(b)} ${n(i)}`);
  else
    path.push(
      `L${n(k)} ${n(H)}L${n(k)} ${n(h - q)}A${n(a)} ${n(a)} 0 0 0 ${n(q)} ${n(h - k)}L${n(i)} ${n(h - k)}L${n(i)} ${n(k)}L${n(q)} ${n(k)}A${n(a)} ${n(a)} 0 0 0 ${n(k)} ${n(q)}`,
    );
  return `${path.join("")}Z`;
}

const sun = (x: number, y: number, r: number, color: string) =>
  `<circle cx="${x}" cy="${y}" r="${r * 0.42}" fill="${color}"/>` +
  Array.from({ length: 12 }, (_, i) => {
    const angle = (i * Math.PI) / 6;
    const at = (radius: number, a: number) => `${n(x + radius * Math.cos(a))} ${n(y + radius * Math.sin(a))}`;
    return `<path d="M${at(r * 0.52, angle - 0.17)}L${at(i % 2 ? r * 0.78 : r, angle)}L${at(r * 0.52, angle + 0.17)}Z" fill="${color}"/>`;
  }).join("");
const moon = (x: number, y: number, r: number, color: string) =>
  `<path d="M${n(x + r * 0.32)} ${n(y - r * 0.8)}A${n(r * 0.86)} ${n(r * 0.86)} 0 1 0 ${n(x + r * 0.32)} ${n(y + r * 0.8)}A${n(r * 0.68)} ${n(r * 0.68)} 0 1 1 ${n(x + r * 0.32)} ${n(y - r * 0.8)}Z" fill="${color}"/>`;

const gradient = (id: string, colors: string[], x1: number) =>
  `<linearGradient id="${id}" x1="${x1}" y1="0" x2="${1 - x1}" y2="1">${colors.map((color, i) => `<stop offset="${STOPS[i]}" stop-color="${color}"/>`).join("")}</linearGradient>`;

export interface Frame {
  // Outline of the material (CSS path()), and content of the <svg> drawn over it.
  clip: string;
  svg: string;
}

// k: thickness of the metal (more on a phone, where the stage is drawn at half its size). label: width of the text of a
// button, whose two diamonds stand on both sides.
export function plateFrame(options: { id: string; kind: PlateKind; hot: boolean; camp: number; w: number; h: number; k: number; label?: number }): Frame {
  const { id, kind, camp, w, h, k, label } = options;
  const button = kind === "button";
  const big = kind === "panel";
  const hot = options.hot || button;
  const shape = shapeOf(kind, options.hot);
  const colors = (hot ? HOT : RIM)[camp];
  const at = (i: number) => outline(shape, w, h, i);
  const ring = (from: number, to: number) => at(from) + at(to);
  const x1 = camp ? 1 : 0;
  const rim = (big ? 5 : hot ? 4.6 : 3.4) * k;
  const groove = 1.8 * k;
  const dark = camp ? "#050409" : "#4a2f10";
  const etched = camp ? "#2c2560" : "#5e3806";
  const bead = (x: number, y: number, r: number) =>
    `<circle cx="${n(x)}" cy="${n(y)}" r="${r * k}" fill="${dark}"/><circle cx="${n(x)}" cy="${n(y)}" r="${(r - 1.3) * k}" fill="url(#${id}r)"/>`;
  const out = [
    `<defs>${gradient(`${id}r`, colors, x1)}${gradient(`${id}i`, [...colors].reverse(), x1)}<clipPath id="${id}c"><path d="${at(rim)}"/></clipPath><filter id="${id}b" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="${5 * k}"/></filter></defs>`,
    // Shade of the metal on the material, the metal, its groove, its inner edge.
    `<g clip-path="url(#${id}c)"><path d="${at(rim)}" fill="none" stroke="${camp ? "#000" : button ? "#7a4a08" : "#7d5a2c"}" stroke-opacity="${camp ? 0.75 : 0.5}" stroke-width="${(big ? 16 : 10) * k}" filter="url(#${id}b)"/></g>`,
    `<path d="${ring(0, rim)}" fill="url(#${id}r)" fill-rule="evenodd"/>`,
    `<path d="${ring(rim, rim + groove)}" fill="${dark}" fill-opacity="${camp ? 1 : 0.72}" fill-rule="evenodd"/><path d="${ring(rim + groove, rim + groove + 1.3 * k)}" fill="url(#${id}i)" fill-rule="evenodd" opacity="${hot ? 1 : 0.8}"/>`,
  ];
  // Fine line: only where the eye should stop.
  if (big || button || (kind === "class" && hot)) {
    const inset = (big ? (k > 1 ? 10 : 14) : button ? 12 : 10) * k;
    out.push(`<path d="${at(inset)}" fill="none" stroke="${button ? etched : colors[camp ? 1 : 2]}" stroke-opacity="${button ? 0.5 : big ? 0.62 : 0.45}" stroke-width="${1.3 * k}"/>`);
  }
  if (big) {
    const q = shape.s + 4;
    for (const [x, y] of [[q, q], [w - q, q], [q, h - q], [w - q, h - q]]) out.push(bead(x, y, 6));
    // Emblem of the camp at the top, between two wings.
    const x = w / 2;
    const R = 19 * k;
    const wing = (side: number) =>
      `M${n(x + side * R * 0.8)} ${n(-3.2 * k)}Q${n(x + side * (R + 16 * k))} ${n(-7 * k)} ${n(x + side * (R + 52 * k))} ${n(rim / 2)}Q${n(x + side * (R + 16 * k))} ${n(9 * k)} ${n(x + side * R * 0.8)} ${n(8 * k)}Z`;
    const disc = (r: number, fill: string) => `<circle cx="${x}" cy="${2 * k}" r="${r}" fill="${fill}"/>`;
    out.push(`<path d="${wing(1)}${wing(-1)}" fill="url(#${id}r)" stroke="${dark}" stroke-width="${k}"/>${disc(R, dark)}${disc(R - 1.4 * k, `url(#${id}r)`)}${disc(R - 4.6 * k, camp ? "#14121d" : "#fff6e2")}`);
    out.push((camp ? moon : sun)(x, 2 * k, 11.5 * k, camp ? "#e9e4ff" : "#8a5410"));
  }
  if (button) {
    out.push(bead(1, h / 2, 6), bead(w - 1, h / 2, 6));
    const gap = (label ?? w) / 2 + 34 * k;
    const d = 5 * k;
    if (gap < w / 2 - 46 * k)
      for (const x of [w / 2 - gap, w / 2 + gap]) out.push(`<path d="M${n(x)} ${h / 2 - d}L${n(x + d)} ${h / 2}L${n(x)} ${h / 2 + d}L${n(x - d)} ${h / 2}Z" fill="${etched}" fill-opacity=".6"/>`);
  }
  if (kind === "class" && hot) out.push(bead(w - 1, h / 2, 5.5));
  if ((kind === "dawn" || kind === "dusk") && hot) out.push(bead(kind === "dawn" ? 1 : w - 1, h / 2, 5.5));
  return { clip: `path("${at(0)}")`, svg: out.join("") };
}

// Hexagon of an ability, with its points on the sides like the buttons.
export function hexagonFrame({ id, size, hot, camp, k }: { id: string; size: number; hot: boolean; camp: number; k: number }): string {
  const at = (i: number) => {
    const radius = size / 2 - i * 1.1547;
    return `M${[0, 60, 120, 180, 240, 300].map((d) => `${n(size / 2 + radius * Math.cos((d * Math.PI) / 180))} ${n(size / 2 + radius * Math.sin((d * Math.PI) / 180))}`).join("L")}Z`;
  };
  const rim = (hot ? 4.2 : 3) * k;
  return `<defs>${gradient(id, (hot ? HOT : RIM)[camp], camp ? 1 : 0)}</defs><path d="${at(0) + at(rim)}" fill="url(#${id})" fill-rule="evenodd"/><path d="${at(rim) + at(rim + 1.8 * k)}" fill="${camp ? "#050409" : "#4a2f10"}" fill-rule="evenodd"/>`;
}
