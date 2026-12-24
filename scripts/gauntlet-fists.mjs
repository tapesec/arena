// Gives a character that never lets go of what it holds two solid fists, when Tripo missed the bones of its hands (the
// Cloud Guardian: its wrists halfway up the forearms, its fingers all over the gauntlets). On the decoded model, before
// align-tripo-skeleton.mjs (with level-hands): the wrists and the fingers' bones go where the hands really are, the
// fingers close around a haft, and each hand follows its hand bone in one piece.
// Usage: node scripts/gauntlet-fists.mjs <decoded>.glb <out>.glb <Name in HANDS>
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";

// Read on renders of the decoded model (facing +x), for its right hand (+z); the left one is its mirror.
const HANDS = {
  Nuee_Gardien: {
    wrist: [0.0825, 0.375, 0.3475],
    index: [0.13, 0.312, 0.358],
    pinky: [0.075, 0.312, 0.398],
    thumb: [[0.12, 0.355, 0.3075], [0.12, 0.29, 0.3025]],
    // The middle of the haft in the fist.
    haft: [0.095, 0.293, 0.349],
    // Nearer to the body than this (z): the hip. Between this and the next one, below the wrist: the thumb.
    hip: 0.28,
    thumbUnder: 0.326,
    // How much more the fingers close (degrees): at the knuckles, then at their middle (its distance from the knuckles);
    // and the thumb, from its base.
    close: [20, 40, 0.028],
    thumbClose: 20,
  },
};

const [input, output, name] = process.argv.slice(2);
const def = HANDS[name];
if (!def || !output) throw new Error(`Usage: gauntlet-fists.mjs <in> <out> <${Object.keys(HANDS).join("|")}>`);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const skin = doc.getRoot().listSkins()[0];
const joints = skin.listJoints();
const names = joints.map((j) => j.getName().toLowerCase());
const node = (n) => joints[names.indexOf(n)];
const worldOf = (n) => Matrix.FromArray(n.getWorldMatrix());
const V = (a, side) => new Vector3(a[0], a[1], a[2] * side);
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const primitives = doc.getRoot().listNodes().filter((n) => n.getSkin() === skin && n.getMesh()).flatMap((n) => n.getMesh().listPrimitives());
const inverse = skin.getInverseBindMatrices();
// (The mesh is expected in its bind pose, in the world's coordinates.)
joints.forEach((j, i) => {
  const off = Matrix.FromArray(inverse.getElement(i, [])).multiply(worldOf(j)).asArray();
  if (off.some((v, k) => Math.abs(v - (k % 5 === 0 ? 1 : 0)) > 1e-3)) throw new Error(`${j.getName()} is not in its bind pose`);
});

// Sets where a joint is in the world, its rotation kept.
const put = (joint, at) => {
  const parent = worldOf(joint.getParentNode());
  joint.setTranslation(Vector3.TransformCoordinates(at, Matrix.Invert(parent)).asArray());
};

for (const [s, side] of [["r", 1], ["l", -1]]) {
  const wrist = V(def.wrist, side), index = V(def.index, side), pinky = V(def.pinky, side), haft = V(def.haft, side);
  const thumb = def.thumb.map((p) => V(p, side));
  const knuckles = index.add(pinky).scale(0.5);
  const along = knuckles.subtract(wrist).normalize();
  const across = index.subtract(pinky);
  across.subtractInPlace(along.scale(Vector3.Dot(across, along))).normalize();
  // Out of the palm.
  const palm = Vector3.Cross(along, across);
  if (Vector3.Dot(palm, haft.subtract(knuckles)) < 0) palm.scaleInPlace(-1);

  put(node(`hand_${s}`), wrist);
  const FINGERS = ["index", "middle", "ring", "pinky"];
  FINGERS.forEach((finger, i) => {
    const base = Vector3.Lerp(index, pinky, i / 3);
    const palmBone = node(`${finger}_metacarpal_${s}`);
    if (palmBone) put(palmBone, Vector3.Lerp(wrist, base, 0.3));
    [0, 1, 2].forEach((k) => put(node(`${finger}_0${k + 1}_${s}`), base.add(along.scale(0.022 * k))));
  });
  [0, 1, 2].forEach((k) => put(node(`thumb_0${k + 1}_${s}`), Vector3.Lerp(thumb[0], thumb[1], k / 3)));

  const HAND = /^(hand|thumb|index|middle|ring|pinky)/;
  const [hand, forearm] = [names.indexOf(`hand_${s}`), names.indexOf(`lowerarm_${s}`)];
  // Turned about a line through a point, from along towards the palm.
  const about = Vector3.Cross(along, palm).normalize();
  const turned = (v, at, degrees) => {
    const q = Quaternion.RotationAxis(about, (degrees * Math.PI) / 180);
    return at ? v.subtract(at).applyRotationQuaternion(q).add(at) : v.applyRotationQuaternion(q);
  };
  const [first, second, middle] = def.close;
  for (const primitive of primitives) {
    const pos = primitive.getAttribute("POSITION"), nor = primitive.getAttribute("NORMAL");
    const jointsAcc = primitive.getAttribute("JOINTS_0"), weightsAcc = primitive.getAttribute("WEIGHTS_0");
    const P = pos.getArray().slice(), N = nor.getArray().slice(), J = jointsAcc.getArray().slice(), W = new Float32Array(pos.getCount() * 4);
    let held = 0;
    for (let v = 0; v < pos.getCount(); v++) {
      const weight = weightsAcc.getElement(v, []);
      const joint = [...J.slice(v * 4, v * 4 + 4)];
      let p = Vector3.FromArray(P, v * 3), n = Vector3.FromArray(N, v * 3);
      const down = Vector3.Dot(p.subtract(wrist), along);
      let arm = 0;
      const rest = [];
      weight.forEach((w, k) => {
        const bone = names[joint[k]];
        if (joint[k] === forearm || (HAND.test(bone) && bone.endsWith(`_${s}`))) arm += w;
        else if (w > 0) rest.push([joint[k], w]);
      });
      const share = smooth(-0.018, 0.012, down);
      let list = [[joint[0], weight[0]], [joint[1], weight[1]], [joint[2], weight[2]], [joint[3], weight[3]]];
      if (p.z * side > def.hip && down > 0.012) {
        list = [[hand, 1]];
        held++;
      } else if (arm > 0) list = p.z * side > def.hip ? [[hand, arm * share], [forearm, arm * (1 - share)], ...rest] : [[forearm, arm], ...rest];
      list = list.filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = list.reduce((t, [, w]) => t + w, 0);
      for (let k = 0; k < 4; k++) {
        J[v * 4 + k] = list[k]?.[0] ?? 0;
        W[v * 4 + k] = list[k] ? list[k][1] / sum : 0;
      }
      if (p.z * side > def.hip && down > 0) {
        const far = Vector3.Dot(p.subtract(knuckles), along), deep = Vector3.Dot(p.subtract(knuckles), palm);
        if (p.z * side < def.thumbUnder) {
          const t = smooth(0, 0.03, Vector3.Dot(p.subtract(thumb[0]), thumb[1].subtract(thumb[0]).normalize()));
          p = turned(p, thumb[0], -def.thumbClose * t);
          n = turned(n, null, -def.thumbClose * t);
        } else {
          // How far along the finger, already bent: down, then in.
          const run = far + Math.max(0, deep);
          const bent = second * smooth(middle - 0.012, middle + 0.012, run) * smooth(-0.002, 0.01, far), knuckle = first * smooth(-0.004, 0.012, far);
          const at = knuckles.add(along.scale(middle * 0.8)).add(palm.scale(middle * 0.3));
          p = turned(turned(p, at, bent), knuckles, knuckle);
          n = turned(turned(n, null, bent), null, knuckle);
        }
        P.set(p.asArray(), v * 3);
        N.set(n.normalize().asArray(), v * 3);
      }
    }
    console.log({ side: s, handPoints: held });
    pos.setArray(P);
    nor.setArray(N);
    jointsAcc.setArray(J);
    weightsAcc.setNormalized(false).setArray(W);
  }
  // Where the haft passes, from the wrist: out of the knuckles, off the palm, towards the thumb (shares of the model's height).
  const h = haft.subtract(wrist);
  console.log({ side: s, haft: [along, palm, across].map((a) => +Vector3.Dot(h, a).toFixed(4)) });
}
const matrices = joints.map((j) => [...Matrix.Invert(worldOf(j)).asArray()]);
skin.setInverseBindMatrices(doc.createAccessor().setType("MAT4").setArray(new Float32Array(matrices.flat())).setBuffer(doc.getRoot().listBuffers()[0]));
await io.write(output, doc);
