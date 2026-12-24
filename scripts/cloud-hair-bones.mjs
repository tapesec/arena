// Gives the cloud of a Cloud character (its hair, the old Priest's beard) three bones of its own, moved in code
// (packages/client/src/game/cloudSway.ts), and an emissive map of that cloud alone, for its soft inner light.
//
// Usage: node scripts/cloud-hair-bones.mjs <in>.glb <out>.glb <gardien|arcaniste|pretre>
//   Run it last, on the painted model. A model that has its bones already is refused.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";

// heights: where the cloud starts to leave its parent, then where each of the three bones holds it alone (meters, the
// character standing at rest; going down for a beard). cloud: what belongs to it, from the place and the color (0 to 255).
const KINDS = {
  gardien: {
    parent: "Head",
    heights: [1.74, 1.88, 2.0, 2.14],
    // (Not its gauntlets, as high in the T-pose.)
    moves: ([x]) => Math.abs(x) < 0.46,
    cloud: ([x, y, z], [r, g, b]) => Math.abs(x) < 0.46 && r > 150 && r - b > 60 && g > 0.6 * r && (y > 1.58 || (Math.abs(x) < 0.24 && y > 1.05 && z > 0.12) || (z < -0.22 && y > 1.2)),
  },
  arcaniste: {
    parent: "Head",
    heights: [1.72, 1.9, 2.08, 2.25],
    moves: () => true,
    cloud: ([, y], [r, , b]) => y > 1.42 && r > 140 && b > 0.62 * r,
  },
  // (Its beard is as cream as its robe: told by its place, narrower towards its end, and not the gold of the stole.)
  pretre: {
    parent: "neck_01",
    heights: [1.06, 0.94, 0.8, 0.66],
    moves: ([x, y, z], [r, , b]) => z > -0.01 && b > 0.75 * r && Math.abs(x - 0.02) < (y > 0.85 ? 0.21 : 0.16),
    cloud: ([x, y, z], [r, , b]) => y > 0.6 && y < 1.3 && z > 0 && r > 170 && b > 0.75 * r && Math.abs(x - 0.02) < (y > 0.85 ? 0.21 : 0.16),
  },
};
const MAP = 512;

const [input, output, name] = process.argv.slice(2);
const kind = KINDS[name];
if (!kind || !output) throw new Error("Usage: cloud-hair-bones.mjs <in> <out> <gardien|arcaniste|pretre>");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ sharp });
const doc = await io.read(input);
const root = doc.getRoot();
const buffer = root.listBuffers()[0];
const body = root.listNodes().find((n) => n.getMesh() && n.getSkin());
const skin = body.getSkin();
const joints = skin.listJoints();
if (joints.some((j) => j.getName().startsWith("cloud_"))) throw new Error("This model has its cloud bones already");
const parent = joints.findIndex((j) => j.getName() === kind.parent);
const inverse = skin.getInverseBindMatrices();
const toParent = inverse.getElement(parent, []);
const prim = body.getMesh().listPrimitives()[0];
const [position, uv, weights, indices] = ["POSITION", "TEXCOORD_0", "WEIGHTS_0", "JOINTS_0"].map((s) => prim.getAttribute(s));
const material = prim.getMaterial();
const { data, info } = await sharp(Buffer.from(material.getBaseColorTexture().getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const texel = (u, v) => {
  const [x, y] = [u, v].map((t, k) => Math.min([info.width, info.height][k] - 1, Math.max(0, Math.floor((t - Math.floor(t)) * [info.width, info.height][k]))));
  return [0, 1, 2].map((c) => data[(y * info.width + x) * 3 + c]);
};

// The bones, one on top of the other, upright whatever their parent: each at the height where it starts to take over.
const [start, ...full] = kind.heights;
const foot = [start, ...full.slice(0, 2)];
const middles = foot.map((h) => {
  const near = [];
  for (let i = 0; i < position.getCount(); i++) {
    const p = position.getElement(i, []);
    if (Math.abs(p[1] - h) < 0.05 && kind.cloud(p, texel(...uv.getElement(i, [])))) near.push(p);
  }
  return [0, 2].map((k) => near.reduce((s, p) => s + p[k], 0) / Math.max(1, near.length));
});
const places = foot.map((h, i) => [middles[i][0], h, middles[i][1]]);
const matrices = Array.from({ length: joints.length }, (_, i) => inverse.getElement(i, []));
let above = joints[parent];
places.forEach((place, i) => {
  const node = doc.createNode(`cloud_${i + 1}`);
  if (i === 0) {
    // In the parent's own frame: its bind matrix undone (rotation and place; no scale in our skeletons).
    const m = toParent;
    node.setMatrix([m[0], m[1], m[2], 0, m[4], m[5], m[6], 0, m[8], m[9], m[10], 0, ...[0, 1, 2].map((k) => m[k] * place[0] + m[4 + k] * place[1] + m[8 + k] * place[2] + m[12 + k]), 1]);
  } else node.setTranslation(place.map((v, k) => v - places[i - 1][k]));
  above.addChild(node);
  skin.addJoint(node);
  matrices.push([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...place.map((v) => -v), 1]);
  above = node;
});
skin.setInverseBindMatrices(doc.createAccessor().setType("MAT4").setArray(new Float32Array(matrices.flat())).setBuffer(buffer));

// Weights: from the parent to the first bone, then from each bone to the next.
const count = position.getCount();
const newJoints = new Uint8Array(count * 4), newWeights = new Float32Array(count * 4);
let taken = 0;
for (let i = 0; i < count; i++) {
  const p = position.getElement(i, []);
  let list = indices.getElement(i, []).map((j, k) => [j, weights.getElement(i, [])[k]]);
  // 0: all its own bones; 1, 2, 3: all this cloud bone.
  let t = 0;
  for (let k = 0; k < 3; k++) t += Math.min(1, Math.max(0, (p[1] - kind.heights[k]) / (kind.heights[k + 1] - kind.heights[k])));
  if (t > 0 && kind.moves(p, texel(...uv.getElement(i, [])))) {
    taken++;
    const low = Math.floor(t), f = t - low;
    const share = Math.min(1, t);
    list = list.map(([j, w]) => [j, w * (1 - share)]);
    if (low === 0) list.push([joints.length, f]);
    else {
      list.push([joints.length + low - 1, 1 - f]);
      if (low < 3) list.push([joints.length + low, f]);
    }
  }
  list = list.filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = list.reduce((s, [, w]) => s + w, 0);
  list.forEach(([j, w], k) => {
    newJoints[i * 4 + k] = j;
    newWeights[i * 4 + k] = w / sum;
  });
}
prim.setAttribute("JOINTS_0", doc.createAccessor().setType("VEC4").setArray(newJoints).setBuffer(buffer));
prim.setAttribute("WEIGHTS_0", doc.createAccessor().setType("VEC4").setArray(newWeights).setBuffer(buffer));

// The emissive map: the cloud's own colors, black elsewhere, each triangle drawn on the texture.
const glow = Buffer.alloc(MAP * MAP * 3);
const index = prim.getIndices().getArray();
let lit = 0;
for (let t = 0; t < index.length; t += 3) {
  const corners = [0, 1, 2].map((k) => ({ p: position.getElement(index[t + k], []), u: uv.getElement(index[t + k], []).map((v) => v * MAP) }));
  const [a, b, c] = corners.map((v) => v.u);
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  if (Math.abs(area) < 1e-9) continue;
  const box = [0, 1].map((k) => [Math.floor(Math.min(a[k], b[k], c[k]) - 1), Math.ceil(Math.max(a[k], b[k], c[k]) + 1)]);
  for (let y = Math.max(0, box[1][0]); y < Math.min(MAP, box[1][1]); y++) {
    for (let x = Math.max(0, box[0][0]); x < Math.min(MAP, box[0][1]); x++) {
      const [px, py] = [x + 0.5, y + 0.5];
      const w1 = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / area;
      const w2 = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / area;
      // (A little over its edges: no dark seams.)
      const over = -1.2 / Math.sqrt(Math.abs(area));
      if (w1 < over || w2 < over || w1 + w2 > 1 - over) continue;
      const place = [0, 1, 2].map((k) => corners[0].p[k] + (corners[1].p[k] - corners[0].p[k]) * w1 + (corners[2].p[k] - corners[0].p[k]) * w2);
      const color = texel(px / MAP, py / MAP);
      if (!kind.cloud(place, color)) continue;
      color.forEach((v, k) => (glow[(y * MAP + x) * 3 + k] = v));
      lit++;
    }
  }
}
const png = await sharp(glow, { raw: { width: MAP, height: MAP, channels: 3 } }).blur(0.8).png().toBuffer();
material.setEmissiveTexture(doc.createTexture("cloud-glow").setImage(new Uint8Array(png)).setMimeType("image/png")).setEmissiveFactor([1, 1, 1]);
material.getEmissiveTextureInfo().setTexCoord(material.getBaseColorTextureInfo().getTexCoord());
await io.write(output, doc);

// Where its glints can shine: a few of its outermost points, spread out, from the bone that holds them.
const candidates = [];
for (let i = 0; i < count; i++) {
  const bone = newJoints[i * 4] - joints.length;
  if (bone < 0) continue;
  const p = position.getElement(i, []), n = prim.getAttribute("NORMAL").getElement(i, []);
  if (n[2] > -0.2) candidates.push([bone, p.map((v, k) => v + n[k] * 0.02)]);
}
const glints = candidates.length ? [candidates[0]] : [];
while (glints.length < Math.min(6, candidates.length)) {
  const far = (c) => Math.min(...glints.map((g) => Math.hypot(...g[1].map((v, k) => v - c[1][k]))));
  glints.push(candidates.reduce((best, c) => (far(c) > far(best) ? c : best)));
}
console.log(`${taken} of ${count} points move, ${((100 * lit) / MAP / MAP).toFixed(0)}% of the texture drawn as cloud`);
console.log("glints:", JSON.stringify(glints.map(([bone, p]) => [bone + 1, ...p.map((v, k) => +(v - places[bone][k]).toFixed(2))])));
