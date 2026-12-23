// Paints the glass of the ember jar (Dusk Priest, Pretre_Bocal): Tripo only saw its front, the back and the sides of the
// glass came out beige and gray, opaque like skin. The glass is found by its place on the model (its colors are those
// of the hands too) and painted as the front is: amber, brighter towards the bottom where the embers lie, with sparks
// floating in it; the floor of the mouth becomes a bed of embers. What glows goes into an emissive map, so the belly
// shines at night. The scraps of sleeve the cut of the arms leaves on the glass are painted over as well.
// Usage: node scripts/paint-ember-jar.mjs <in>.glb <out>.glb
//   (the output of split-soft-limbs.py then align-tripo-skeleton.mjs with a height of 1.7: places below are in meters)
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: node scripts/paint-ember-jar.mjs <in>.glb <out>.glb");

// Heights: the belly's glass, from the basket's rope to the mantle; the neck, from the scarf to the lip; the lip.
const BELLY = [0.76, 1.12];
const NECK = [1.38, 1.6];
// The mouth: no farther from the axis than this, above this height; its floor lies under the third one, its wall above.
const MOUTH = { radius: 0.215, from: 1.4, floor: 1.605 };
const BODY = "spine_03";
// How strongly the glass and the embers shine by themselves (0 to 1, of their color).
const GLASS_GLOW = 0.55;
const EMBER_GLOW = 0.95;
const SPARKS = 170;

const clamp = (v) => Math.min(1, Math.max(0, v));
const step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
// The same sparks at every run.
let seed = 7;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const noise = (x, y, z) => Math.sin(x * 31 + 1.3 * Math.sin(z * 23)) * Math.sin(z * 29 + 1.7 * Math.sin(x * 19 + y * 11));

const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(input);
const root = doc.getRoot();
const node = root.listNodes().find((n) => n.getMesh() && n.getSkin());
const primitives = node.getMesh().listPrimitives();
const material = primitives[0].getMaterial();
if (primitives.length !== 1 || root.listMaterials().length !== 1) throw new Error("One mesh with one material expected");
const texture = material.getBaseColorTexture();
const { data, info } = await sharp(Buffer.from(texture.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const original = Buffer.from(data);
const { width, height } = info;
const glow = Buffer.alloc(width * height * 3);
const [mesh] = primitives;
const P = mesh.getAttribute("POSITION"), UV = mesh.getAttribute("TEXCOORD_0"), J = mesh.getAttribute("JOINTS_0"), W = mesh.getAttribute("WEIGHTS_0");
const names = node.getSkin().listJoints().map((j) => j.getName());
const body = names.indexOf(BODY);
const onBody = (v) => J.getElement(v, []).reduce((s, j, k) => s + (j === body ? W.getElement(v, [])[k] : 0), 0) > 0.9;
const indices = mesh.getIndices().getArray();
const at = (v) => P.getElement(v, []);

// The jar's axis: the middle of the lip.
const lip = Array.from({ length: P.getCount() }, (_, v) => at(v)).filter((p) => p[1] > 1.6);
const axis = [0, 2].map((k) => (Math.min(...lip.map((p) => p[k])) + Math.max(...lip.map((p) => p[k]))) / 2);

const bodyFaces = [];
for (let i = 0; i < indices.length; i += 3) {
  const face = [indices[i], indices[i + 1], indices[i + 2]];
  if (face.every(onBody)) bodyFaces.push(face);
}
// Sparks on the surface of the glass, more of them low, where the embers are.
const spots = bodyFaces.map((f) => f.map(at)).filter((f) => f.every((p) => p[1] > BELLY[0] && p[1] < BELLY[1]));
const sparks = [];
while (sparks.length < SPARKS) {
  const face = spots[Math.floor(random() * spots.length)];
  const p = mix(mix(face[0], face[1], random()), face[2], random());
  if (random() < step(BELLY[0], BELLY[0] + 0.24, p[1])) continue;
  sparks.push({ p, r: 0.009 + 0.018 * random() * random() });
}

// Color and glow of the glass at a place.
function amber(p) {
  const h = clamp((p[1] - BELLY[0]) / (BELLY[1] - BELLY[0]));
  let c = h < 0.45 ? mix([255, 178, 52], [230, 118, 38], h / 0.45) : mix([230, 118, 38], [146, 72, 40], (h - 0.45) / 0.55);
  c = c.map((v) => v * (1 + 0.07 * noise(p[0], p[1] * 2, p[2])));
  let shine = GLASS_GLOW * (1 - 0.55 * h);
  for (const spark of sparks) {
    const d = Math.hypot(...p.map((v, k) => v - spark.p[k])) / spark.r;
    if (d > 2.2) continue;
    const heart = 1 - step(0.7, 1.15, d);
    const around = (1 - step(0.8, 2.2, d)) * 0.35;
    c = mix(c, [255, 214, 104], Math.max(heart, around));
    shine = Math.max(shine, EMBER_GLOW * heart);
  }
  return { c, shine };
}
function neck(p) {
  const h = clamp((p[1] - NECK[0]) / (NECK[1] - NECK[0]));
  return { c: mix([196, 98, 44], [128, 72, 50], h), shine: 0.3 * (1 - 0.6 * h) };
}
// The bed of embers: chunky coals, dark red to orange, with bright cracks between them.
const coals = Array.from({ length: 42 }, () => {
  const [far, turn] = [Math.sqrt(random()) * MOUTH.radius, random() * 2 * Math.PI];
  return { x: axis[0] + far * Math.cos(turn), z: axis[1] + far * Math.sin(turn), heat: random() };
});
function embers(p) {
  // The wall, lit from below.
  const up = clamp((p[1] - MOUTH.floor) / 0.08);
  if (up > 0) return { c: mix([236, 124, 44], [120, 66, 48], up), shine: 0.6 * (1 - up) };
  const [near, next] = coals.map((c) => ({ d: Math.hypot(p[0] - c.x, p[2] - c.z), heat: c.heat })).sort((m, n) => m.d - n.d);
  const crack = 1 - step(0.002, 0.012, next.d - near.d);
  const coal = mix([128, 40, 24], [240, 116, 36], near.heat);
  return { c: mix(coal, [255, 206, 92], crack), shine: EMBER_GLOW * Math.max(crack, 0.35 + 0.4 * near.heat) };
}

// The places painted whatever their color was: the floor of the mouth and the scraps of sleeve. Some thin faces run
// across the texture of other parts: the zones a texel serves (bits), and only one that serves a single one is painted.
const IN_MOUTH = 1, SCRAP = 2, ELSEWHERE = 4;
function zoneOf(p) {
  if (p[1] > MOUTH.from && Math.hypot(p[0] - axis[0], p[2] - axis[1]) < MOUTH.radius) return IN_MOUTH;
  return Math.abs(p[0]) > 0.36 && Math.abs(p[0]) < 0.461 && p[1] > BELLY[0] && p[1] < 1 ? SCRAP : ELSEWHERE;
}
const zones = new Uint8Array(width * height);
const painted = new Uint8Array(width * height);
function paint(x, y, p) {
  const q = y * width + x, i = q * 4;
  if (painted[q]) return;
  const [r, g, b] = [original[i], original[i + 1], original[i + 2]];
  const max = Math.max(r, g, b), min = Math.min(r, g, b), saturation = max ? (max - min) / max : 0;
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const radius = Math.hypot(p[0] - axis[0], p[2] - axis[1]);
  let look = null, share = 0;
  if (zones[q] === IN_MOUTH) {
    look = embers(p);
    share = 1 - step(MOUTH.radius * 0.93, MOUTH.radius, radius);
  } else if (p[1] > NECK[0] && p[1] < NECK[1] && luma > 95 && (r > b || p[1] < NECK[1] - 0.04)) {
    // The eyes and the dark face stay; the pale glass around them is tinted.
    look = neck(p);
    share = (1 - step(0.4, 0.55, saturation)) * (1 - step(NECK[1] - 0.05, NECK[1], p[1]));
  } else if (p[1] > BELLY[0] && p[1] < BELLY[1]) {
    // The pale glass, and the dark blue cloth of the sleeves' scraps, on the sides; not the brown basket and mantle's
    // edge, nor its purples, nor the front, already amber.
    const pale = luma > (p[1] < 0.88 ? 138 : 100) && saturation < 0.62;
    const cloth = luma < 85 && b >= r - 2 && g >= r - 3 && saturation < 0.32 && zones[q] === SCRAP;
    if (pale || cloth) {
      look = amber(p);
      share = pale ? 1 - step(0.45, 0.62, saturation) : 1;
    }
  }
  if (r > 170 && r - b > 90 && p[1] > BELLY[0]) {
    // Already painted as embers by Tripo: the belly's front, the eyes.
    const shine = (p[1] > NECK[0] ? 1 : GLASS_GLOW + (EMBER_GLOW - GLASS_GLOW) * step(190, 235, g)) * (1 - share);
    [r, g, b].forEach((v, k) => (glow[q * 3 + k] = v * shine));
  }
  if (!look) return;
  painted[q] = 1;
  look.c.forEach((v, k) => {
    const color = Math.min(255, Math.max(0, v));
    data[i + k] = original[i + k] * (1 - share) + color * share;
    glow[q * 3 + k] = Math.min(255, glow[q * 3 + k] + color * look.shine * share);
  });
}

// Every texel inside the faces: the body's are painted at their place on the model.
const faceOf = (i) => [indices[i], indices[i + 1], indices[i + 2]];
const inBody = new Set(bodyFaces.map((f) => f.join()));
const covered = new Uint8Array(width * height);
const lids = [];
let glass = null;
for (const painting of [false, true]) {
  for (let i = 0; i < indices.length; i += 3) {
    const face = faceOf(i), p = face.map(at), uv = face.map((v) => UV.getElement(v, []));
    const mine = inBody.has(face.join());
    if (uv.every((t) => Math.hypot(t[0] - uv[0][0], t[1] - uv[0][1]) < 1e-5)) {
      // A lid, one texel for all of it: the upright one lies on the glass, the other is cloth under the mantle.
      if (painting && mine && p.every((q) => q[1] > BELLY[0] && Math.abs(q[0]) < 0.53) && p.filter((q) => Math.abs(q[0]) < 0.463).length > 1) lids.push(face);
      continue;
    }
    const [a, b, c] = uv.map((t) => [(t[0] - Math.floor(t[0])) * width - 0.5, (t[1] - Math.floor(t[1])) * height - 0.5]);
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-6) continue;
    for (let y = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))); y <= Math.min(height - 1, Math.max(a[1], b[1], c[1])); y++) {
      for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))); x <= Math.min(width - 1, Math.max(a[0], b[0], c[0])); x++) {
        const v = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / area;
        const w = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area;
        const u = 1 - v - w;
        if (Math.min(u, v, w) < -1e-6) continue;
        const q = y * width + x;
        covered[q] = 1;
        const place = [0, 1, 2].map((k) => p[0][k] * u + p[1][k] * v + p[2][k] * w);
        if (!painting) {
          zones[q] |= mine ? zoneOf(place) : ELSEWHERE;
          continue;
        }
        if (!mine) continue;
        paint(x, y, place);
        if (!glass && Math.abs(place[1] - 0.93) < 0.02 && place[2] < 0 && Math.min(u, v, w) > 0.2 && painted[q]) glass = [(x + 0.5) / width, (y + 0.5) / height];
      }
    }
  }
}
// Around the painted parts, the texels no face covers take their neighbours' color: no pale line along the seams.
const texels = painted.reduce((sum, v) => sum + v, 0);
let front = [...painted.keys()].filter((q) => painted[q]);
for (let ring = 0; ring < 4; ring++) {
  const next = [];
  for (const q of front) {
    const x = q % width, y = (q - x) / width;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = (y + dy) * width + x + dx;
      if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height || covered[n] || painted[n]) continue;
      painted[n] = 1;
      data.copy(data, n * 4, q * 4, q * 4 + 4);
      glow.copy(glow, n * 3, q * 3, q * 3 + 3);
      next.push(n);
    }
  }
  front = next;
}
// The lids that close the body where the arms were cut take one texel of the painted glass.
if (!glass) throw new Error("No painted glass found: is this the jar, 1.7 m high?");
for (const face of lids) for (const v of face) UV.setElement(v, glass);
texture.setImage(new Uint8Array(await sharp(data, { raw: { width, height, channels: 4 } }).webp({ quality: 90 }).toBuffer())).setMimeType("image/webp");
const emissive = doc.createTexture("embers").setMimeType("image/webp").setImage(new Uint8Array(await sharp(glow, { raw: { width, height, channels: 3 } }).webp({ quality: 85 }).toBuffer()));
material.setEmissiveTexture(emissive).setEmissiveFactor([1, 1, 1]);
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(output, doc);
console.log({ texels, lids: lids.length, axis: axis.map((v) => +v.toFixed(3)), written: output });
