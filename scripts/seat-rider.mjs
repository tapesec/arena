// Makes a rider that sits out of a rigged Tripo model already modelled sitting (the Dawn Priest on its donkey), before
// align-tripo-skeleton.mjs. The clips of the game are those of someone standing: the legs must not follow them. All
// the weights of the legs go to the pelvis (which the game holds still, see "rides" in modelMotion.ts), and the hips are turned
// aside under a chest that looks ahead: side-saddle.
// Usage: node scripts/seat-rider.mjs <decoded>.glb <seated>.glb [turn=45] [from=0.6] [to=0.38]
//   turn: degrees the hips turn to the rider's left. from, to: heights (shares of the whole) between which the body
//   twists, from the chest that stays to the hips that turn.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";

const [input, output, ...options] = process.argv.slice(2);
const option = (name, fallback) => {
  const value = Number(options.find((o) => o.startsWith(`${name}=`))?.slice(name.length + 1) ?? fallback);
  if (!Number.isFinite(value)) throw new Error(`Bad ${name}`);
  return value;
};
const turn = (option("turn", 45) * Math.PI) / 180, from = option("from", 0.6), to = option("to", 0.38);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const skin = doc.getRoot().listSkins()[0];
const joints = skin.listJoints();
const names = joints.map((j) => j.getName().toLowerCase());
const at = (name) => joints[names.indexOf(name)].getWorldMatrix().slice(12, 15);
const pelvis = names.indexOf("pelvis");
if (pelvis < 0) throw new Error("No pelvis");
const LEG = /^(thigh|calf|foot|ball)/;
const ARM = /^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/;
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// Its axis: under the chest.
const axis = at("spine_03");
let low = Infinity, high = -Infinity;
const primitives = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
for (const p of primitives) {
  low = Math.min(low, p.getAttribute("POSITION").getMin([])[1]);
  high = Math.max(high, p.getAttribute("POSITION").getMax([])[1]);
}
for (const primitive of primitives) {
  const pos = primitive.getAttribute("POSITION"), nor = primitive.getAttribute("NORMAL");
  const jointsAcc = primitive.getAttribute("JOINTS_0"), weightsAcc = primitive.getAttribute("WEIGHTS_0");
  const P = pos.getArray().slice(), N = nor.getArray().slice();
  const J = jointsAcc.getArray().slice(), W = new Float32Array(pos.getCount() * 4);
  const weight = [0, 0, 0, 0];
  for (let v = 0; v < pos.getCount(); v++) {
    weightsAcc.getElement(v, weight);
    let arm = 0;
    for (let k = 0; k < 4; k++) {
      const name = names[J[v * 4 + k]];
      if (LEG.test(name)) J[v * 4 + k] = pelvis;
      else if (ARM.test(name)) arm += weight[k];
      W[v * 4 + k] = weight[k];
    }
    const share = (P[v * 3 + 1] - low) / (high - low);
    const angle = turn * (1 - smooth(to, from, share)) * (1 - Math.min(1, arm));
    if (!angle) continue;
    const c = Math.cos(angle), s = Math.sin(angle);
    const x = P[v * 3] - axis[0], z = P[v * 3 + 2] - axis[2];
    P[v * 3] = axis[0] + x * c + z * s;
    P[v * 3 + 2] = axis[2] - x * s + z * c;
    const nx = N[v * 3], nz = N[v * 3 + 2];
    N[v * 3] = nx * c + nz * s;
    N[v * 3 + 2] = -nx * s + nz * c;
  }
  pos.setArray(P);
  nor.setArray(N);
  jointsAcc.setArray(J);
  weightsAcc.setNormalized(false).setArray(W);
}
await io.write(output, doc);
console.log("seated", output);
