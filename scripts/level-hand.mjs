// Turns one hand of a finished character the right way up: modelled palm forward, its fingers closed sideways in our
// clips (the ember jar's left hand). Its other hand, well made, is the example. For a model still at the start of the
// recipe, use align-tripo-skeleton.mjs with level-hands instead: this one works on the finished model.
// Usage: node scripts/level-hand.mjs <in>.glb <out>.glb <l|r: the hand to turn>
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";

const [input, output, s] = process.argv.slice(2);
if (!output || !["l", "r"].includes(s)) throw new Error("Usage: level-hand.mjs <in> <out> <l|r>");
const o = s === "l" ? "r" : "l";
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const skin = doc.getRoot().listSkins()[0];
const joints = skin.listJoints();
const names = joints.map((j) => j.getName().toLowerCase());
const worlds = joints.map((j) => Matrix.FromArray(j.getWorldMatrix()));
const at = (n) => worlds[names.indexOf(n)].getTranslation();
const HAND = new RegExp(`^(hand|thumb|index|middle|ring|pinky).*_${s}$`);
const THUMB = new RegExp(`^thumb.*_${s}$`), OTHER_THUMB = new RegExp(`^thumb.*_${o}$`);
// The model's right and left are mirrored in x.
const mirrored = (v) => new Vector3(-v.x, v.y, v.z);

const wrist = at(`hand_${s}`);
const axis = at(`middle_01_${s}`).subtract(wrist).normalize();
const flat = (v) => v.subtract(axis.scale(Vector3.Dot(v, axis))).normalize();
const between = (a, b) => Math.atan2(Vector3.Dot(Vector3.Cross(a, b), axis), Vector3.Dot(a, b));
const roll = between(flat(at(`index_01_${s}`).subtract(at(`pinky_01_${s}`))), flat(mirrored(at(`index_01_${o}`).subtract(at(`pinky_01_${o}`)))));
const rolled = (v, share, from = wrist) => v.subtract(from).applyRotationQuaternion(Quaternion.RotationAxis(axis, roll * share)).add(from);

const primitives = doc.getRoot().listNodes().filter((n) => n.getSkin() === skin && n.getMesh()).flatMap((n) => n.getMesh().listPrimitives());
// How much a point belongs to the bones of a kind.
const share = (primitive, v, kind) => primitive.getAttribute("WEIGHTS_0").getElement(v, []).reduce((sum, w, k) => sum + (kind.test(names[primitive.getAttribute("JOINTS_0").getElement(v, [])[k]]) ? w : 0), 0);
// Which way a thumb points: from its base to the middle of its points.
const thumbWay = (kind, base, place) => {
  const sum = Vector3.Zero();
  for (const p of primitives) for (let v = 0; v < p.getAttribute("POSITION").getCount(); v++) if (share(p, v, kind) > 0.8) sum.addInPlace(place(Vector3.FromArray(p.getAttribute("POSITION").getElement(v, []))).subtract(base));
  return sum.normalize();
};
const thumbBase = rolled(at(`thumb_01_${s}`), 1);
const have = thumbWay(THUMB, thumbBase, (p) => rolled(p, 1)), want = mirrored(thumbWay(OTHER_THUMB, at(`thumb_01_${o}`), (p) => p));
const open = Quaternion.FromUnitVectorsToRef(have, want, new Quaternion());
console.log({ hand: s, turned: Math.round((roll * 180) / Math.PI), thumb: Math.round((Math.acos(Vector3.Dot(have, want)) * 180) / Math.PI) });

for (const p of primitives) {
  const P = p.getAttribute("POSITION").getArray().slice(), N = p.getAttribute("NORMAL").getArray().slice();
  for (let v = 0; v < P.length / 3; v++) {
    const hand = share(p, v, HAND);
    if (!hand) continue;
    const thumb = Quaternion.Slerp(Quaternion.Identity(), open, share(p, v, THUMB));
    rolled(Vector3.FromArray(P, v * 3), hand).subtract(thumbBase).applyRotationQuaternion(thumb).add(thumbBase).toArray(P, v * 3);
    rolled(Vector3.FromArray(N, v * 3), hand, Vector3.Zero()).applyRotationQuaternion(thumb).normalize().toArray(N, v * 3);
  }
  p.getAttribute("POSITION").setArray(P);
  p.getAttribute("NORMAL").setArray(N);
}
// The fingers' bones go with it, their axes kept (already ours).
const inverse = skin.getInverseBindMatrices();
const array = inverse.getArray().slice();
const placed = (i) => {
  const place = worlds[i].getTranslation();
  if (!HAND.test(names[i])) return place;
  const turned = rolled(place, 1);
  return THUMB.test(names[i]) ? turned.subtract(thumbBase).applyRotationQuaternion(open).add(thumbBase) : turned;
};
const moved = new Map(joints.map((j, i) => [j, placed(i)]));
joints.forEach((j, i) => {
  if (!HAND.test(names[i])) return;
  const world = worlds[i].clone();
  world.setTranslation(moved.get(j));
  Matrix.Invert(world).copyToArray(array, i * 16);
  const parent = joints.indexOf(j.getParentNode());
  const above = worlds[parent].clone();
  above.setTranslation(moved.get(joints[parent]));
  j.setTranslation(Vector3.TransformCoordinates(moved.get(j), Matrix.Invert(above)).asArray());
});
inverse.setArray(array);
await io.write(output, doc);
