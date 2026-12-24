// Gives a ponytail bones of its own, one after the other along it, moved in code (packages/client/src/game/hairSway.ts).
//
// Usage: node scripts/ponytail-bones.mjs <in>.glb <out>.glb <name>
//   Run it last, on the painted model. A model that has its bones already is refused.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";

// path: from the tie to the tip, seen from the front (x, y in meters, the character at rest): one bone from each point to
// the next. own: how much a point held by the head belongs to the ponytail (0 to 1), from its place and its color (0 to 255).
// lock: its end, below the head, told from the scarf and the back by its bright color.
const ramp = (a, b, v) => Math.min(1, Math.max(0, (v - a) / (b - a)));
const KINDS = {
  // Swept to its right, clear of the ear, its end curled across the back.
  ombre: {
    path: [[-0.02, 1.87], [-0.16, 1.92], [-0.31, 1.78], [-0.35, 1.6], [-0.27, 1.43], [-0.1, 1.39], [0.12, 1.48]],
    own: (p, color) => Math.max(ramp(-0.12, -0.16, p[0]), ramp(1.85, 1.89, p[1]), KINDS.ombre.lock(p, color)),
    lock: ([x, y, z], [r, g]) => (z < 0.02 && r > 205 && g < 70 && (y < 1.6 || x < -0.08) ? ramp(1.76, 1.6, y) : 0),
  },
};

const [input, output, name] = process.argv.slice(2);
const kind = KINDS[name];
if (!kind || !output) throw new Error(`Usage: ponytail-bones.mjs <in> <out> <${Object.keys(KINDS).join("|")}>`);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot();
const buffer = root.listBuffers()[0];
const body = root.listNodes().find((n) => n.getMesh() && n.getSkin());
const skin = body.getSkin();
const joints = skin.listJoints();
if (joints.some((j) => j.getName().startsWith("hair_"))) throw new Error("This model has its hair bones already");
const head = joints.findIndex((j) => j.getName() === "Head");
const inverse = skin.getInverseBindMatrices();
const prim = body.getMesh().listPrimitives()[0];
const [position, weights, indices] = ["POSITION", "WEIGHTS_0", "JOINTS_0"].map((s) => prim.getAttribute(s));
const count = position.getCount();
const uv = prim.getAttribute("TEXCOORD_0");
const { data, info } = await sharp(Buffer.from(prim.getMaterial().getBaseColorTexture().getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const colorOf = (i) => {
  const [x, y] = uv.getElement(i, []).map((t, k) => Math.min([info.width, info.height][k] - 1, Math.max(0, Math.floor((t - Math.floor(t)) * [info.width, info.height][k]))));
  return [0, 1, 2].map((c) => data[(y * info.width + x) * 3 + c]);
};

// Where a point is along the path: 0 at the tie, 1 at the end of the first bone...
const { path } = kind;
const along = ([x, y]) => {
  let best = [Infinity, 0];
  for (let i = 0; i + 1 < path.length; i++) {
    const [a, b] = [path[i], path[i + 1]];
    const d = [b[0] - a[0], b[1] - a[1]];
    const t = ramp(0, d[0] ** 2 + d[1] ** 2, (x - a[0]) * d[0] + (y - a[1]) * d[1]);
    const away = Math.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t);
    if (away < best[0]) best = [away, i + t];
  }
  return best[1];
};

const old = Array.from({ length: count }, (_, i) => {
  const w = weights.getElement(i, []);
  return indices.getElement(i, []).map((j, k) => [j, w[k]]).filter(([, v]) => v > 0);
});
// (The arms, at the same height in the rest pose, are told by who holds them.)
const share = old.map((list, i) => (list.reduce((a, b) => (b[1] > a[1] ? b : a))[0] === head ? kind.own(position.getElement(i, []), colorOf(i)) : 0));
const points = path.map(([x, y], k) => {
  const near = [];
  for (let i = 0; i < count; i++) if (share[i] > 0.5 && Math.abs(along(position.getElement(i, [])) - k) < 0.4) near.push(position.getElement(i, [])[2]);
  return [x, y, near.reduce((s, z) => s + z, 0) / Math.max(1, near.length)];
});

const matrices = Array.from({ length: joints.length }, (_, i) => inverse.getElement(i, []));
let above = joints[head];
points.forEach((point, i) => {
  const end = i === points.length - 1;
  const node = doc.createNode(end ? "hair_end" : `hair_${i + 1}`);
  if (i === 0) {
    // In the head's own frame: its bind matrix undone (rotation and place; no scale in our skeletons).
    const m = inverse.getElement(head, []);
    node.setMatrix([m[0], m[1], m[2], 0, m[4], m[5], m[6], 0, m[8], m[9], m[10], 0, ...[0, 1, 2].map((k) => m[k] * point[0] + m[4 + k] * point[1] + m[8 + k] * point[2] + m[12 + k]), 1]);
  } else node.setTranslation(point.map((v, k) => v - points[i - 1][k]));
  above.addChild(node);
  above = node;
  if (end) return;
  skin.addJoint(node);
  matrices.push([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...point.map((v) => -v), 1]);
});
skin.setInverseBindMatrices(doc.createAccessor().setType("MAT4").setArray(new Float32Array(matrices.flat())).setBuffer(buffer));

// Each bone holds the middle of its part alone; in between, two of them share.
const bones = points.length - 1;
const newJoints = new Uint8Array(count * 4), newWeights = new Float32Array(count * 4);
let taken = 0;
for (let i = 0; i < count; i++) {
  let list = old[i];
  if (share[i] > 0) {
    taken++;
    const t = along(position.getElement(i, [])) - 0.5;
    const low = Math.floor(t), f = t - low;
    const holds = new Map(list.map(([j, w]) => [j, w * (1 - share[i])]));
    const give = (bone, w) => {
      const j = bone < 0 ? head : joints.length + Math.min(bones - 1, bone);
      holds.set(j, (holds.get(j) ?? 0) + w * share[i]);
    };
    give(low, 1 - f);
    give(low + 1, f);
    list = [...holds].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
  }
  const sum = list.reduce((s, [, w]) => s + w, 0);
  list.forEach(([j, w], k) => {
    newJoints[i * 4 + k] = j;
    newWeights[i * 4 + k] = w / sum;
  });
}
prim.setAttribute("JOINTS_0", doc.createAccessor().setType("VEC4").setArray(newJoints).setBuffer(buffer));
prim.setAttribute("WEIGHTS_0", doc.createAccessor().setType("VEC4").setArray(newWeights).setBuffer(buffer));
// (The arrays replaced above.)
for (const old of [weights, indices, inverse]) old.dispose();
await io.write(output, doc);
console.log(`${taken} of ${count} points in the ponytail, bones at ${points.map((p) => p.map((v) => v.toFixed(2)).join(" ")).join(", ")}`);
