// Builds the windmill rotor of the Dawn Guardian (pilot): four sails (wooden beam + flat canvas), a gold hub and a
// chunky gold sun on top. Flat-shaded, one mesh, one material, colors in vertex colors: a single draw call.
// The rotor lies flat (spins around +Y); its origin is the hub's bottom, to sit on the axle stub of the tower.
// Usage: node build-windmill-rotor.mjs <out.glb>
import { Document, NodeIO } from "@gltf-transform/core";

const out = process.argv[2];
if (!out) throw new Error("Usage: node scripts/build-windmill-rotor.mjs <out.glb>");
const WOOD = [0.42, 0.26, 0.15], WOOD_DARK = [0.33, 0.2, 0.11], CANVAS = [0.93, 0.88, 0.76], GOLD = [0.93, 0.7, 0.2];
const srgbToLinear = (c) => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));

const pos = [], nor = [], col = [];
// One flat triangle: its own normal and color.
function tri(a, b, c, color) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(...n) || 1;
  n = n.map((x) => x / l);
  const lin = srgbToLinear(color);
  for (const p of [a, b, c]) pos.push(...p), nor.push(...n), col.push(...lin, 1);
}
const quad = (a, b, c, d, color) => (tri(a, b, c, color), tri(a, c, d, color));
// Box along the given local axes, rotated by angle around Y.
function box(cx, cy, cz, sx, sy, sz, angle, color) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const p = (x, y, z) => {
    const lx = cx + x * sx / 2, lz = cz + z * sz / 2;
    return [lx * cos - lz * sin, cy + y * sy / 2, lx * sin + lz * cos];
  };
  quad(p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), color); // top
  quad(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), color); // bottom
  quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), color);
  quad(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), color);
  quad(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), color);
  quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), color);
}
function cylinder(y0, y1, r, n, color) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
    const A = [Math.cos(a) * r, 0, Math.sin(a) * r], B = [Math.cos(b) * r, 0, Math.sin(b) * r];
    quad([A[0], y0, A[2]], [A[0], y1, A[2]], [B[0], y1, B[2]], [B[0], y0, B[2]], color);
    tri([0, y1, 0], [B[0], y1, B[2]], [A[0], y1, A[2]], color);
    tri([0, y0, 0], [A[0], y0, A[2]], [B[0], y0, B[2]], color);
  }
}

// Hub and axle.
cylinder(0, 0.1, 0.12, 10, GOLD);
cylinder(0.1, 0.23, 0.03, 6, GOLD);
// Four sails: a beam from the hub to the tip, the canvas on one side of it, slightly lower than the beam's top.
const LENGTH = 1.0, BEAM = 0.06, CANVAS_W = 0.24, CANVAS_FROM = 0.28;
for (let i = 0; i < 4; i++) {
  const angle = (i * Math.PI) / 2;
  box(LENGTH / 2 + 0.06, 0.05, 0, LENGTH, BEAM, BEAM, angle, WOOD);
  const canvasLen = LENGTH - CANVAS_FROM;
  box(CANVAS_FROM + canvasLen / 2 + 0.06, 0.04, BEAM / 2 + CANVAS_W / 2, canvasLen, 0.015, CANVAS_W, angle, CANVAS);
  // Outer edge batten, a darker wood, so each sail reads as a frame.
  box(LENGTH + 0.03, 0.05, BEAM / 2 + CANVAS_W / 2, 0.04, 0.04, CANVAS_W + BEAM, angle, WOOD_DARK);
}
// Chunky sun on top, lying FLAT so the high camera sees its full disc: built in the XY plane around SUN_Y, then laid
// down into the XZ plane just above the hub.
const SUN_Y = 0, SUN_R = 0.13, RAY = 0.1, DEPTH = 0.03, SUN_HEIGHT = 0.26;
// A rotation (not a mirror, which would turn the faces inside out): y up becomes z towards -z.
const flat = (p) => [p[0], SUN_HEIGHT + p[2], -(p[1] - SUN_Y)];
const sunTri = (a, b, c, color) => tri(flat(a), flat(b), flat(c), color);
const sunQuad = (a, b, c, d, color) => (sunTri(a, b, c, color), sunTri(a, c, d, color));
for (let i = 0; i < 12; i++) {
  const a = (i / 12) * Math.PI * 2, b = ((i + 1) / 12) * Math.PI * 2;
  const A = [Math.cos(a) * SUN_R, SUN_Y + Math.sin(a) * SUN_R], B = [Math.cos(b) * SUN_R, SUN_Y + Math.sin(b) * SUN_R];
  sunTri([0, SUN_Y, DEPTH], [A[0], A[1], DEPTH], [B[0], B[1], DEPTH], GOLD);
  sunTri([0, SUN_Y, -DEPTH], [B[0], B[1], -DEPTH], [A[0], A[1], -DEPTH], GOLD);
  sunQuad([A[0], A[1], -DEPTH], [B[0], B[1], -DEPTH], [B[0], B[1], DEPTH], [A[0], A[1], DEPTH], GOLD);
}
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2, w = 0.32;
  const tip = [Math.cos(a) * (SUN_R + RAY), SUN_Y + Math.sin(a) * (SUN_R + RAY), 0];
  const l = [Math.cos(a - w) * SUN_R * 0.9, SUN_Y + Math.sin(a - w) * SUN_R * 0.9];
  const r = [Math.cos(a + w) * SUN_R * 0.9, SUN_Y + Math.sin(a + w) * SUN_R * 0.9];
  sunTri([l[0], l[1], DEPTH * 0.7], [r[0], r[1], DEPTH * 0.7], tip, GOLD);
  sunTri([r[0], r[1], -DEPTH * 0.7], [l[0], l[1], -DEPTH * 0.7], tip, GOLD);
  sunTri([l[0], l[1], -DEPTH * 0.7], [l[0], l[1], DEPTH * 0.7], tip, GOLD);
  sunTri([r[0], r[1], DEPTH * 0.7], [r[0], r[1], -DEPTH * 0.7], tip, GOLD);
}

const doc = new Document();
const buffer = doc.createBuffer();
const acc = (type, arr) => doc.createAccessor().setType(type).setArray(new Float32Array(arr)).setBuffer(buffer);
const material = doc.createMaterial("WindmillRotor").setRoughnessFactor(1).setMetallicFactor(0);
const prim = doc
  .createPrimitive()
  .setAttribute("POSITION", acc("VEC3", pos))
  .setAttribute("NORMAL", acc("VEC3", nor))
  .setAttribute("COLOR_0", acc("VEC4", col))
  .setMaterial(material);
const mesh = doc.createMesh("WindmillRotor").addPrimitive(prim);
const node = doc.createNode("WindmillRotor").setMesh(mesh);
doc.getRoot().setDefaultScene(doc.createScene("Scene").addChild(node));
await new NodeIO().write(out, doc);
console.log(`${out}: ${pos.length / 9} triangles`);
