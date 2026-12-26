// Packs the painted spectators of the 3v3 arena into one picture (see packages/client/src/spectators.ts), from sheets
// with one character per column and one attitude per row, on a transparent background.
// Writes spectators.webp and spectatorsGlow.webp (what glows by itself) in public/pictures/arena, and game/spectatorAtlas.json.
// Usage: node scripts/pack-spectators.mjs <folder of the sheets (png)>
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const folder = process.argv[2];
if (!folder) throw new Error("Usage: node scripts/pack-spectators.mjs <folder of the sheets>");
const OUT = fileURLToPath(new URL("../packages/client/src/game/", import.meta.url));
const PICTURES = fileURLToPath(new URL("../packages/client/public/pictures/arena/", import.meta.url));
mkdirSync(PICTURES, { recursive: true });
const WIDTH = 4096;
const HEIGHT = 2048;
const GAP = 4;
// Peoples, their groups of characters, and how tall each sits, from the feet to the top of the head (m). The sheets of
// a group: <name>.png has three rows (calm, seated and excited, standing), or only the first two when there is also a
// <name>-up.png (standing: arms up, then clapping); <name>-own.png, if any: calm and standing, in attitudes of its own;
// <name>-back.png, if any: seen from behind, down to the seat, calm and cheering.
const PEOPLES = {
  Nightrunner: { "night-a": [1.5, 1.55, 1.12], "night-b": [1.75, 1.3], "night-c": [1.6, 1.6, 1.15], "night-d": [1.7, 1.65], "night-e": [1.55, 1.6, 1.12], "night-f": [1.65, 1.5, 1.4], "night-g": [1.6, 1.55, 1.4] },
  Shade: { "ombre-a": [1.55, 1.55, 1.1], "ombre-b": [1.75, 1.5], "ombre-c": [1.6, 1.5, 1.25], "ombre-d": [1.6, 1.7], "ombre-e": [1.55, 1.6, 1.12], "ombre-f": [1.55, 1.35, 1.4], "ombre-g": [1.55, 1.6, 1.08] },
  Cloud: { nuee: [1.6, 1.7, 1.2], "nuee-b": [1.6, 1.5, 1.2], "nuee-c": [1.6, 1.5, 1.2] },
  Mended: { repare: [1.5, 1.5, 1.1], "repare-b": [1.5, 1.55, 1.12], "repare-c": [1.5, 1.4, 1.12] },
  Mirage: { mirage: [1.6, 1.7, 1.2], "mirage-b": [1.6, 1.6, 1.2], "mirage-c": [1.6, 1.55, 1.2] },
  Carat: { carat: [1.5, 1.6, 1.1], "carat-b": [1.65, 1.55, 1.15], "carat-c": [1.7, 1.5, 1.15] },
};
// Where to cut a sheet on which two figures touch (points of a line, in pixels).
const CUTS = {
  "ombre-f": [[270, 364], [280, 362], [286, 354], [294, 352], [298, 359], [310, 350]],
  "carat-c": [[706, 661], [713, 657], [719, 649], [727, 648], [731, 652], [732, 660]],
};
const SOLID = 60;
// More than this where two figures nearly touch: what joins them is only a soft edge.
const JOINED = 150;

// Connected blobs of the pixels of a mask, the largest first; owner: whose each pixel is.
function blobsOf(mask, W, H) {
  const owner = new Int32Array(W * H).fill(-1);
  const blobs = [];
  for (let start = 0; start < W * H; start++) {
    if (!mask[start] || owner[start] >= 0) continue;
    const blob = { id: blobs.length, count: 0, x0: W, x1: 0, y0: H, y1: 0 };
    const stack = [start];
    owner[start] = blob.id;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i / W) | 0;
      blob.count++;
      blob.x0 = Math.min(blob.x0, x); blob.x1 = Math.max(blob.x1, x); blob.y0 = Math.min(blob.y0, y); blob.y1 = Math.max(blob.y1, y);
      for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && mask[j] && owner[j] < 0) { owner[j] = blob.id; stack.push(j); }
    }
    blobs.push(blob);
  }
  return { owner, blobs: blobs.sort((a, b) => b.count - a.count) };
}

// Separate figures of a sheet. Their boxes may overlap: owner tells whose each pixel is.
function figures(data, W, H, expected, cut = []) {
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = data[i * 4 + 3] > JOINED ? 1 : 0;
  for (let k = 1; k < cut.length; k++) {
    const [ax, ay] = cut[k - 1], [bx, by] = cut[k];
    for (let t = 0; t <= 1; t += 0.01) {
      const i = Math.round(ay + (by - ay) * t) * W + Math.round(ax + (bx - ax) * t);
      mask[i] = mask[i + 1] = mask[i + W] = 0;
    }
  }
  const { owner, blobs } = blobsOf(mask, W, H);
  if (blobs.length < expected || blobs[expected - 1].count < blobs[0].count * 0.12) throw new Error(`fewer than ${expected} figures: two of them touch, or one is missing`);
  // The soft edge of the figures.
  for (let pass = 0; pass < 3; pass++) {
    const from = Int32Array.from(owner);
    for (let i = W; i < W * (H - 1); i++) if (from[i] < 0 && data[i * 4 + 3]) owner[i] = Math.max(from[i - 1], from[i + 1], from[i - W], from[i + W]);
  }
  // The largest are the figures; what floats next to one (a thrown hat, petals, drops) belongs to it.
  const kept = blobs.slice(0, expected);
  const whose = new Map(kept.map((b) => [b.id, b.id]));
  for (const crumb of blobs.slice(expected)) {
    if (crumb.count < 30) continue;
    const away = (b) => Math.hypot(Math.max(0, b.x0 - crumb.x1, crumb.x0 - b.x1), Math.max(0, b.y0 - crumb.y1, crumb.y0 - b.y1));
    const near = kept.map((b) => ({ b, d: away(b.own ?? b) })).sort((a, b) => a.d - b.d)[0];
    if (near.d > 45) continue;
    whose.set(crumb.id, near.b.id);
    near.b.own ??= { ...near.b };
    for (const [k, f] of [["x0", Math.min], ["y0", Math.min], ["x1", Math.max], ["y1", Math.max]]) near.b[k] = f(near.b[k], crumb[k]);
  }
  for (let i = 0; i < owner.length; i++) if (owner[i] >= 0) owner[i] = whose.get(owner[i]) ?? -1;
  return { owner, found: kept.map((b) => { const x = Math.max(0, b.x0 - 3), y = Math.max(0, b.y0 - 3); return { id: b.id, area: b.count, body: b.own ?? b, x, y, w: Math.min(W, b.x1 + 4) - x, h: Math.min(H, b.y1 + 4) - y }; }) };
}

// A sheet cut into its figures: rows of columns.
async function sheet(name, columns, count) {
  const { data, info: { width: W, height: H } } = await sharp(path.join(folder, `${name}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let cut;
  try { cut = figures(data, W, H, columns * count, CUTS[name]); } catch (error) { throw new Error(`${name}: ${error.message}`); }
  const { owner, found } = cut;
  found.sort((a, b) => a.body.y1 - b.body.y1);
  return Array.from({ length: count }, (_, r) => found.slice(r * columns, (r + 1) * columns).sort((a, b) => a.body.x0 + a.body.x1 - b.body.x0 - b.body.x1).map((box) => {
    const pixels = Buffer.alloc(box.w * box.h * 4);
    // Where it stands: the middle of its lower part.
    let sum = 0, solid = 0;
    const low = box.body.y1 - (box.body.y1 - box.body.y0) * 0.3;
    for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) {
      const i = (y + box.y) * W + x + box.x;
      if (owner[i] !== box.id) continue;
      data.copy(pixels, (y * box.w + x) * 4, i * 4, i * 4 + 4);
      if (y + box.y > low && data[i * 4 + 3] > SOLID) { sum += x; solid++; }
    }
    return { ...box, cut: pixels, foot: sum / solid / box.w, tall: box.body.y1 - box.body.y0 };
  }));
}

// The rows of a sheet are not painted at the same size (those standing, smaller, to fit): a body shows about the same
// area seated and standing, more with the sails of a Mirage open.
const SAILS = 1.14;
// Those standing are made a little taller than that, to be seen rising.
const TALLER = 1.1;
// Share of the height of a seated figure above its seat, all that is painted from behind.
const ABOVE_SEAT = 0.62;
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
// How much larger a row looks than the calm one, all its characters together (square root of the painted area).
const growth = (row, calm) => median(row.map((figure, i) => Math.sqrt(figure.area / calm[i].area)));

const sprites = [];
for (const [people, groups] of Object.entries(PEOPLES)) {
  let number = 0;
  const open = people === "Mirage" ? SAILS : 1;
  for (const [name, talls] of Object.entries(groups)) {
    const n = talls.length;
    const has = (kind) => existsSync(path.join(folder, `${name}-${kind}.png`));
    const own = has("own") ? await sheet(`${name}-own`, n, 2) : null;
    const up = has("up") ? await sheet(`${name}-up`, n, 2) : null;
    if (up && !own) throw new Error(`${name}: a sheet of three rows, or an -own sheet with the -up one`);
    const rows = await sheet(name, n, up ? 2 : 3);
    const back = has("back") ? await sheet(`${name}-back`, n, 2) : null;
    for (const [i, tall] of talls.entries()) {
      // A figure of a row, with its pixels per metre: those of the calm one of its column, corrected.
      const drawn = (row, calm, standing) => ({ ...row[i], metre: ((calm[i].tall / tall) * (row === calm ? 1 : growth(row, calm))) / (row === calm || row === up?.[1] ? 1 : open) / (standing ? TALLER : 1), up: standing });
      let poses = [drawn(rows[0], rows[0], 0), drawn(rows[1], rows[0], 0), rows[2] && drawn(rows[2], rows[0], 1)];
      if (own) {
        // Its other cheer: seated with the arms up, standing with the arms up or clapping, in turn.
        const others = up ? [poses[1], drawn(up[0], own[0], 1), drawn(up[1], own[0], 1)] : [poses[1], poses[2]];
        poses = [drawn(own[0], own[0], 0), others[number % others.length], drawn(own[1], own[0], 1)];
      }
      if (back) {
        const metre = back[0][i].tall / (tall * ABOVE_SEAT);
        poses.push({ ...back[0][i], metre, up: 0 }, { ...back[1][i], metre, up: 0 });
      }
      number++;
      for (const [pose, figure] of poses.entries()) sprites.push({ name: `${people}${String(number).padStart(2, "0")}`, pose, box: { w: figure.w, h: figure.h }, cut: figure.cut, metre: figure.metre, foot: figure.foot, up: figure.up, dusk: people === "Nightrunner" || people === "Shade" });
    }
  }
}

// Shelves, the tallest first, at the largest scale (pixels per metre) that fits.
function place(scale) {
  let x = GAP, y = GAP, shelf = 0;
  for (const s of [...sprites].sort((a, b) => b.box.h / b.metre - a.box.h / a.metre)) {
    s.w = Math.round((s.box.w / s.metre) * scale);
    s.h = Math.round((s.box.h / s.metre) * scale);
    if (x + s.w + GAP > WIDTH) { x = GAP; y += shelf + GAP; shelf = 0; }
    s.x = x; s.y = y;
    x += s.w + GAP;
    shelf = Math.max(shelf, s.h);
  }
  return y + shelf + GAP <= HEIGHT;
}
let scale = 300;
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
    if (s.name.startsWith("Night")) light = g === max && g - r > 28 ? Math.min(1, (g - 95) / 80) : 0;
    // (Eyes: bright in the middle of a dark face, unlike the hair.)
    else if (s.pose < 3 && ((i / s.w) | 0) < s.h * 0.45) light = Math.min(1, Math.max(0, (max / 255 - 0.6) * 4)) * Math.min(1, Math.max(0, (118 - around[i]) / 25));
    if (a < 128) light = 0;
    for (let k = 0; k < 3; k++) glow[i * 3 + k] = Math.max(0, light) * [r, g, b][k];
  }
  glows.push({ input: await sharp(glow, { raw: { width: s.w, height: s.h, channels: 3 } }).png().toBuffer(), left: s.x, top: s.y });
}
// The colors spread a little under the transparent surroundings, or the smaller sizes of the picture get a dark fringe.
const page = await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 4, background: "#0000" } }).composite(layers).raw().toBuffer();
for (let pass = 0; pass < GAP / 2; pass++) {
  const from = Buffer.from(page);
  for (let y = 1; y < HEIGHT - 1; y++) for (let x = 1; x < WIDTH - 1; x++) {
    const i = (y * WIDTH + x) * 4;
    if (from[i + 3] > 24 || (pass && from[i] + from[i + 1] + from[i + 2])) continue;
    let n = 0; const c = [0, 0, 0];
    for (const j of [i - 4, i + 4, i - WIDTH * 4, i + WIDTH * 4]) if (from[j + 3] > 24 || (pass && from[j] + from[j + 1] + from[j + 2])) { n++; for (let k = 0; k < 3; k++) c[k] += from[j + k]; }
    if (n) for (let k = 0; k < 3; k++) page[i + k] = c[k] / n;
  }
}
const raw = { width: WIDTH, height: HEIGHT, channels: 4 };
await sharp(page, { raw }).webp({ quality: 74, alphaQuality: 90, exact: true }).toFile(path.join(PICTURES, "spectators.webp"));
const dark = await sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: "#000" } }).composite(glows).png().toBuffer();
await sharp(dark).resize(WIDTH / 4).webp({ quality: 80 }).toFile(path.join(PICTURES, "spectatorsGlow.webp"));

// Each pose: its place in the picture (shares of it, from the top left), its size (m) and where it sits across its width.
const round = (v) => Math.round(v * 1e5) / 1e5;
const atlas = {};
for (const s of sprites) (atlas[s.name] ??= [])[s.pose] = { u: round(s.x / WIDTH), v: round(s.y / HEIGHT), du: round(s.w / WIDTH), dv: round(s.h / HEIGHT), width: round(s.w / scale), height: round(s.h / scale), foot: round(s.foot), up: s.up };
writeFileSync(path.join(OUT, "spectatorAtlas.json"), `${JSON.stringify(atlas).replaceAll('],', '],\n')}\n`);
console.log(`${sprites.length} figures, ${scale} pixels per metre`);
