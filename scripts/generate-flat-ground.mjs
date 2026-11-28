// Textures de sol « en aplats » pour la peinture du sol de l'éditeur de carte, dans le style des décors KayKit et
// LowPoly (couleurs tirées de la palette KayKit Medieval Hexagon) : une couleur unie avec de très légères variations à
// grande échelle, des pavés en cellules irrégulières. Toutes se répètent sans couture.
// Sortie : packages/client/public/models/ground/flat-*.webp (non versionné : se régénère avec ce script).
// Usage : node scripts/generate-flat-ground.mjs
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "packages/client/public/models/ground");
const SIZE = 512;

// Couleur de base, et amplitude des variations de luminosité (part de la couleur).
const FLAT = {
  "flat-grass": { color: "#7cab48", variation: 0.06 },
  "flat-grass-dark": { color: "#5e9038", variation: 0.06 },
  "flat-path": { color: "#daae7d", variation: 0.05 },
  "flat-earth": { color: "#a07a5a", variation: 0.06 },
  "flat-sand": { color: "#cdb99a", variation: 0.05, ripples: true },
  "flat-water": { color: "#62a0d0", variation: 0.05, ripples: true },
};
// Pavés : pierres de couleurs voisines, joints plus sombres.
const PAVING = { name: "flat-paving", stone: "#a69f9a", mortar: "#736762", cells: 7 };
// Dalles du camp du Crépuscule (couche « Pierre », tuile de 10 m) : grandes dalles d'ardoise (environ 1,4 m), teintes plus
// inégales, joints sombres envahis de mousse. (Avant le 2026-11-28 : un aplat gris, #8f9a9f puis #666d70.)
const FLAGSTONE = { name: "flat-stone", stone: "#6a7073", mortar: "#3f4a3a", cells: 7, shadeRange: 0.3, jointWidth: 0.05 };

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// Bruit doux qui se répète sur la tuile : somme d'ondes de fréquences entières (de -1 à 1 environ).
function smoothNoise(seed) {
  const waves = [];
  let s = seed;
  const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // Beaucoup d'ondes dans toutes les directions (fréquences entières, positives ou négatives) : des taches, pas des bandes.
  while (waves.length < 24) {
    const fx = Math.floor(random() * 9) - 4;
    const fy = Math.floor(random() * 9) - 4;
    if (!fx && !fy) continue;
    waves.push({ fx, fy, phase: random() * Math.PI * 2, weight: 1 / Math.hypot(fx, fy) });
  }
  const total = waves.reduce((sum, w) => sum + w.weight, 0);
  return (u, v) => waves.reduce((sum, w) => sum + w.weight * Math.sin(2 * Math.PI * (w.fx * u + w.fy * v) + w.phase), 0) / total;
}

async function write(name, pixels) {
  await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 3 } })
    .webp({ quality: 92 })
    .toFile(path.join(OUT, `${name}.webp`));
  console.log(`${name}.webp`);
}

async function flat(name, { color, variation, ripples }, seed) {
  const base = rgb(color);
  const noise = smoothNoise(seed);
  const pixels = Buffer.alloc(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      let shade = 1 + variation * noise(u, v);
      // Sable et eau : de fines ondulations, à peine visibles.
      if (ripples) shade += variation * 0.4 * Math.sin(2 * Math.PI * (6 * v + 0.5 * Math.sin(2 * Math.PI * u)));
      const i = (y * SIZE + x) * 3;
      for (let c = 0; c < 3; c++) pixels[i + c] = Math.max(0, Math.min(255, Math.round(base[c] * shade)));
    }
  }
  await write(name, pixels);
}

// Pavés : cellules de Voronoï sur la tuile (distances prises en tenant compte de la répétition).
async function paving({ name, stone, mortar, cells, shadeRange = 0.16, jointWidth = 0.06 }) {
  let s = 7;
  const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const points = [];
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) points.push({ x: (gx + 0.2 + random() * 0.6) / cells, y: (gy + 0.2 + random() * 0.6) / cells, shade: 1 - shadeRange / 2 + random() * shadeRange });
  }
  const base = rgb(stone);
  const joint = rgb(mortar);
  const pixels = Buffer.alloc(SIZE * SIZE * 3);
  const wrap = (d) => d - Math.round(d);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      let first = Infinity;
      let second = Infinity;
      let nearest = points[0];
      for (const p of points) {
        const d = Math.hypot(wrap(u - p.x), wrap(v - p.y));
        if (d < first) {
          second = first;
          first = d;
          nearest = p;
        } else if (d < second) second = d;
      }
      // Joint : près de la frontière entre deux pierres.
      const edge = (second - first) * cells;
      const i = (y * SIZE + x) * 3;
      const t = Math.min(1, Math.max(0, (edge - jointWidth) / 0.05));
      for (let c = 0; c < 3; c++) pixels[i + c] = Math.round(joint[c] * (1 - t) + base[c] * nearest.shade * t);
    }
  }
  await write(name, pixels);
}

await mkdir(OUT, { recursive: true });
let seed = 11;
for (const [name, def] of Object.entries(FLAT)) await flat(name, def, (seed += 7919));
await paving(PAVING);
await paving(FLAGSTONE);
