// Makes the haft of a finished weapon thinner or longer, its painted texture untouched (the hands of the characters are
// small: a haft wider than about 6 cm does not look held).
//
// Usage: node scripts/reshape-weapon.mjs <in>.glb <out>.glb [thin=A:B:F]... [longer=A:B:M]...
//   Heights are in meters from the grip (0), as the file stands: without options, the widths up the weapon are printed.
//   thin:   what is around the haft from A to B made F times as wide, easing to its own width over 6 cm at both ends.
//   longer: the part from A to B made M meters longer; the grip stays where it is.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";

const [input, output, ...options] = process.argv.slice(2);
const parse = (name) => options.filter((o) => o.startsWith(`${name}=`)).map((o) => o.slice(name.length + 1).split(":").map(Number));
const thin = parse("thin"), longer = parse("longer");
if (!output || thin.length + longer.length !== options.length || [...thin, ...longer].some((o) => o.length !== 3 || o.some(Number.isNaN) || o[0] >= o[1])) {
  throw new Error("Usage: reshape-weapon.mjs <in> <out> [thin=A:B:F]... [longer=A:B:M]...");
}
const EASE = 0.06;
// Around the haft: what is further from its middle (a sun hanging from a crook) is left alone.
const AROUND = 0.12;
const SLICE = 0.02;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const parts = doc.getRoot().listNodes().filter((n) => n.getMesh()).map((node) => ({ node, lift: node.getTranslation()[1] }));
const points = [];
for (const { node, lift } of parts) {
  for (const prim of node.getMesh().listPrimitives()) {
    const position = prim.getAttribute("POSITION");
    for (let i = 0; i < position.getCount(); i++) {
      const [x, y, z] = position.getElement(i, []);
      points.push([x, y + lift, z]);
    }
  }
}
const heights = points.map((p) => p[1]);
const bottom = heights.reduce((a, b) => Math.min(a, b)), top = heights.reduce((a, b) => Math.max(a, b));
const boxOf = (list) => [0, 2].map((k) => [list.reduce((m, p) => Math.min(m, p[k]), Infinity), list.reduce((m, p) => Math.max(m, p[k]), -Infinity)]);

// The middle of the haft at each height, followed from the grip both ways (it winds).
const middles = new Map();
const follow = (step) => {
  let last = middles.get(0) ?? [0, 0];
  for (let i = 0; bottom - SLICE < i * SLICE && i * SLICE < top + SLICE; i += step) {
    const near = points.filter((p) => Math.abs(p[1] - i * SLICE) < SLICE * 1.5 && Math.hypot(p[0] - last[0], p[2] - last[1]) < AROUND);
    if (near.length >= 6) {
      const [x, z] = boxOf(near);
      const middle = [(x[0] + x[1]) / 2, (z[0] + z[1]) / 2];
      last = i === 0 ? middle : last.map((v, k) => v * 0.6 + middle[k] * 0.4);
    }
    middles.set(i, last);
  }
};
follow(1);
follow(-1);
const middleAt = (y) => {
  const at = y / SLICE, i = Math.floor(at), f = at - i;
  const a = middles.get(i) ?? middles.get(i + 1) ?? [0, 0], b = middles.get(i + 1) ?? a;
  return a.map((v, k) => v + (b[k] - v) * f);
};
const smooth = (t) => ((t = Math.min(1, Math.max(0, t))), t * t * (3 - 2 * t));
const widthAt = (y) => thin.reduce((w, [a, b, f]) => w * (1 + (f - 1) * smooth((y - a) / EASE + 1) * smooth((b - y) / EASE + 1)), 1);
const raised = (y) => y + longer.reduce((s, [a, b, m]) => s + m * Math.min(1, Math.max(0, (y - a) / (b - a))), 0);
const heightOf = (y) => raised(y) - raised(0);

const moved = new Set();
const after = [];
for (const { node, lift } of parts) {
  const newLift = lift ? heightOf(lift) : 0;
  for (const prim of node.getMesh().listPrimitives()) {
    const position = prim.getAttribute("POSITION");
    if (moved.has(position)) continue;
    moved.add(position);
    for (let i = 0; i < position.getCount(); i++) {
      const [x, own, z] = position.getElement(i, []);
      const y = own + lift;
      const [mx, mz] = middleAt(y);
      const w = Math.hypot(x - mx, z - mz) < AROUND ? widthAt(y) : 1;
      // (A part that turns keeps its own shape.)
      const point = [mx + (x - mx) * w, lift ? own + newLift : heightOf(y), mz + (z - mz) * w];
      after.push(point);
      position.setElement(i, [point[0], point[1] - newLift, point[2]]);
    }
  }
  if (lift) node.setTranslation([0, newLift, 0]);
}
await io.write(output, doc);

const report = (list) => {
  const low = list.reduce((m, p) => Math.min(m, p[1]), Infinity), high = list.reduce((m, p) => Math.max(m, p[1]), -Infinity);
  const widths = Array.from({ length: 14 }, (_, k) => {
    const near = list.filter((p) => p[1] >= low + ((high - low) * k) / 14 && p[1] <= low + ((high - low) * (k + 1)) / 14);
    return near.length ? boxOf(near).map(([a, b]) => Math.round((b - a) * 100)).join("x") : "-";
  });
  return `${low.toFixed(2)} to ${high.toFixed(2)} m, widths (cm) upwards: ${widths.join(" ")}`;
};
console.log(`before ${report(points)}\nafter  ${report(after)}`);
