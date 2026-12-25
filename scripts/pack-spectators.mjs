// Packs the painted spectators of the 3v3 arena into one picture (see packages/client/src/spectators.ts): each sheet has
// one character per column, calm in its top row and cheering in the bottom one, on a transparent background.
// Writes game/spectators.webp, game/spectatorsGlow.webp (what glows by itself) and game/spectatorAtlas.json.
// Usage: node scripts/pack-spectators.mjs <folder of the sheets (png)>
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const folder = process.argv[2];
if (!folder) throw new Error("Usage: node scripts/pack-spectators.mjs <folder of the sheets>");
const OUT = fileURLToPath(new URL("../packages/client/src/game/", import.meta.url));
const SIZE = 2048;
const GAP = 6;
// The sheets, their characters from left to right and how tall each sits, from the feet to the top of the head (m).
const SHEETS = {
  "night-a": [["NightrunnerWoman", 1.5], ["NightrunnerMan", 1.55], ["NightrunnerChild", 1.12]],
  "night-b": [["NightrunnerBruiser", 1.75], ["NightrunnerElder", 1.3]],
  "ombre-a": [["ShadeMan", 1.55], ["ShadeWoman", 1.55], ["ShadeChild", 1.1]],
  "ombre-b": [["ShadeSmith", 1.75], ["ShadeElder", 1.5]],
  nuee: [["CloudMan", 1.6], ["CloudWoman", 1.7], ["CloudChild", 1.2]],
  repare: [["MendedMan", 1.5], ["MendedWoman", 1.5], ["MendedChild", 1.1]],
  mirage: [["MirageWoman", 1.6], ["MirageMan", 1.7], ["MirageChild", 1.2]],
  carat: [["CaratMan", 1.5], ["CaratWoman", 1.6], ["CaratChild", 1.1]],
};
const SOLID = 60;
// More than this where two figures nearly touch: what joins them is only a soft edge.
const JOINED = 150;

// Separate figures of a sheet: connected blobs of solid pixels, the crumbs left out. Their boxes may overlap: owner tells
// whose each pixel is (soft edges go to the figure next to them).
function figures(data, W, H) {
  const owner = new Int32Array(W * H).fill(-1);
  const blobs = [];
  for (let start = 0; start < W * H; start++) {
    if (data[start * 4 + 3] <= JOINED || owner[start] >= 0) continue;
    const id = blobs.length;
    const blob = { id, count: 0, x0: W, x1: 0, y0: H, y1: 0 };
    const stack = [start];
    owner[start] = id;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i / W) | 0;
      blob.count++;
      blob.x0 = Math.min(blob.x0, x); blob.x1 = Math.max(blob.x1, x); blob.y0 = Math.min(blob.y0, y); blob.y1 = Math.max(blob.y1, y);
      for (const j of [x && i - 1, x < W - 1 && i + 1, i - W, i + W]) if (j !== false && j >= 0 && j < W * H && owner[j] < 0 && data[j * 4 + 3] > JOINED) { owner[j] = id; stack.push(j); }
    }
    blobs.push(blob);
  }
  for (let pass = 0; pass < 3; pass++) {
    const from = Int32Array.from(owner);
    for (let i = W; i < W * (H - 1); i++) if (from[i] < 0 && data[i * 4 + 3]) owner[i] = Math.max(from[i - 1], from[i + 1], from[i - W], from[i + W]);
  }
  const largest = Math.max(...blobs.map((b) => b.count));
  const kept = blobs.filter((b) => b.count > largest * 0.12);
  return { owner, found: kept.map((b) => { const x = Math.max(0, b.x0 - 3), y = Math.max(0, b.y0 - 3); return { id: b.id, x, y, w: Math.min(W, b.x1 + 4) - x, h: Math.min(H, b.y1 + 4) - y }; }) };
}

const sprites = [];
for (const [sheet, characters] of Object.entries(SHEETS)) {
  const { data, info: { width: W, height: H } } = await sharp(path.join(folder, `${sheet}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { owner, found } = figures(data, W, H);
  if (found.length !== characters.length * 2) throw new Error(`${sheet}: ${found.length} figures instead of ${characters.length * 2}`);
  // Rows by the feet, then columns.
  found.sort((a, b) => a.y + a.h - b.y - b.h);
  const rows = [found.slice(0, characters.length), found.slice(characters.length)].map((row) => row.sort((a, b) => a.x + a.w / 2 - b.x - b.w / 2));
  for (const [column, [name, tall]] of characters.entries()) {
    const metre = rows[0][column].h / tall;
    for (const [pose, row] of rows.entries()) {
      const box = row[column];
      // Where it sits: the middle of its lower part, the same in both poses although the arms differ.
      let sum = 0, count = 0;
      for (let y = box.y + ((box.h * (pose ? 0.72 : 0.6)) | 0); y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) if (owner[y * W + x] === box.id && data[(y * W + x) * 4 + 3] > SOLID) { sum += x - box.x; count++; }
      const cut = Buffer.alloc(box.w * box.h * 4);
      for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) {
        const i = (y + box.y) * W + x + box.x;
        if (owner[i] === box.id) data.copy(cut, (y * box.w + x) * 4, i * 4, i * 4 + 4);
      }
      sprites.push({ name, cut, pose, box, metre, foot: sum / count / box.w, dusk: /^(Night|Shade)/.test(name) });
    }
  }
}

// Shelves, the tallest first, at the largest scale (pixels per metre) that fits.
function place(scale) {
  let x = GAP, y = GAP, shelf = 0;
  for (const s of [...sprites].sort((a, b) => b.box.h / b.metre - a.box.h / a.metre)) {
    s.w = Math.round((s.box.w / s.metre) * scale);
    s.h = Math.round((s.box.h / s.metre) * scale);
    if (x + s.w + GAP > SIZE) { x = GAP; y += shelf + GAP; shelf = 0; }
    s.x = x; s.y = y;
    x += s.w + GAP;
    shelf = Math.max(shelf, s.h);
  }
  return y + shelf + GAP <= SIZE;
}
let scale = 400;
while (!place(scale)) scale -= 2;

const layers = [], glows = [];
for (const s of sprites) {
  const picture = await sharp(s.cut, { raw: { width: s.box.w, height: s.box.h, channels: 4 } }).resize(s.w, s.h, { fit: "fill", kernel: "lanczos3" }).raw().toBuffer();
  layers.push({ input: await sharp(picture, { raw: { width: s.w, height: s.h, channels: 4 } }).png().toBuffer(), left: s.x, top: s.y });
  if (!s.dusk) continue;
  // The jade skin of the Nightrunners and the eyes of the Shades shine by themselves.
  const glow = Buffer.alloc(s.w * s.h * 3);
  const around = await sharp(picture, { raw: { width: s.w, height: s.h, channels: 4 } }).flatten({ background: "#fff" }).greyscale().blur(7).raw().toBuffer();
  for (let i = 0; i < s.w * s.h; i++) {
    const [r, g, b, a] = picture.subarray(i * 4, i * 4 + 4);
    const max = Math.max(r, g, b);
    let light = 0;
    if (s.name.startsWith("Night")) light = g === max && g - r > 28 ? Math.min(1, (g - 60) / 110) : 0;
    // (Eyes: bright in the middle of a dark face, unlike the hair.)
    else if (((i / s.w) | 0) < s.h * 0.45) light = Math.min(1, Math.max(0, (max / 255 - 0.6) * 4)) * Math.min(1, Math.max(0, (118 - around[i]) / 25));
    if (a < 128) light = 0;
    for (let k = 0; k < 3; k++) glow[i * 3 + k] = Math.max(0, light) * [r, g, b][k];
  }
  glows.push({ input: await sharp(glow, { raw: { width: s.w, height: s.h, channels: 3 } }).png().toBuffer(), left: s.x, top: s.y });
}
// The colors spread a little under the transparent surroundings, or the smaller sizes of the picture get a dark fringe.
const sheet = await sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: "#0000" } }).composite(layers).raw().toBuffer();
for (let pass = 0; pass < GAP / 2; pass++) {
  const from = Buffer.from(sheet);
  for (let y = 1; y < SIZE - 1; y++) for (let x = 1; x < SIZE - 1; x++) {
    const i = (y * SIZE + x) * 4;
    if (from[i + 3] > 24 || (pass && from[i] + from[i + 1] + from[i + 2])) continue;
    let n = 0; const c = [0, 0, 0];
    for (const j of [i - 4, i + 4, i - SIZE * 4, i + SIZE * 4]) if (from[j + 3] > 24 || (pass && from[j] + from[j + 1] + from[j + 2])) { n++; for (let k = 0; k < 3; k++) c[k] += from[j + k]; }
    if (n) for (let k = 0; k < 3; k++) sheet[i + k] = c[k] / n;
  }
}
const raw = { width: SIZE, height: SIZE, channels: 4 };
await sharp(sheet, { raw }).webp({ quality: 84, alphaQuality: 90, exact: true }).toFile(path.join(OUT, "spectators.webp"));
const dark = await sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: "#000" } }).composite(glows).png().toBuffer();
await sharp(dark).resize(SIZE / 4).webp({ quality: 80 }).toFile(path.join(OUT, "spectatorsGlow.webp"));

// Each pose: its place in the picture (shares of it, from the top left), its size (m) and where it sits across its width.
const round = (v) => Math.round(v * 1e5) / 1e5;
const atlas = {};
for (const s of sprites) (atlas[s.name] ??= [])[s.pose] = { u: round(s.x / SIZE), v: round(s.y / SIZE), du: round(s.w / SIZE), dv: round(s.h / SIZE), width: round(s.w / scale), height: round(s.h / scale), foot: round(s.foot) };
writeFileSync(path.join(OUT, "spectatorAtlas.json"), `${JSON.stringify(atlas, null, 1)}\n`);
console.log(`${sprites.length} figures, ${scale} pixels per metre`);
