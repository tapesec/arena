// Gives a four-legged Tripo mount (the Dawn Priest's donkey) the skeleton the game moves in code (mount.ts). Tripo's own
// quadruped rig took a hind leg for the tail: only its head, ears and tail are kept, the four legs are cut here by
// where they are. The joints have no rotation of their own: the code turns them about the model's axes.
// The input looks along +x, one unit long (as Tripo makes it); the output looks along +z, at the asked size.
// Usage: node scripts/rig-mount.mjs <decoded>.glb <out>.glb <scale> [share of the triangles kept=0.66]
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune, simplify, weld } from "@gltf-transform/functions";
import { MeshoptSimplifier } from "meshoptimizer";

const [input, output, size, share = "0.66"] = process.argv.slice(2);
const scale = Number(size), ratio = Number(share);
if (!output || !(scale > 0) || !(ratio > 0 && ratio <= 1)) throw new Error("Usage: rig-mount.mjs <in> <out> <scale> [share]");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
// Lightened: a rider and its mount are two characters' worth of triangles.
await MeshoptSimplifier.ready;
if (ratio < 1) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.004 }));
const skin = doc.getRoot().listSkins()[0];
const old = skin.listJoints().map((j) => j.getName());
const placed = (name) => skin.listJoints()[old.indexOf(name)].getWorldMatrix().slice(12, 15);

// Name, parent, place in the input (left is -z).
const BONES = [
  ["body", null, [-0.02, 0.4, 0]],
  ["neck", "body", [0.13, 0.42, 0]],
  ["head", "neck", [0.25, 0.62, 0]],
  ["ear_l", "head", placed("bone_6")],
  ["ear_l_tip", "ear_l", placed("bone_7")],
  ["ear_r", "head", placed("bone_8")],
  ["ear_r_tip", "ear_r", placed("bone_9")],
  ["tail_1", "body", placed("bone_17")],
  ["tail_2", "tail_1", placed("bone_18")],
  ["tail_3", "tail_2", placed("bone_19")],
  ["tail_4", "tail_3", placed("bone_20")],
];
for (const [side, z] of [["l", -0.08], ["r", 0.08]]) {
  BONES.push([`front_${side}_1`, "body", [0.14, 0.31, z]], [`front_${side}_2`, `front_${side}_1`, [0.128, 0.15, z]], [`front_${side}_3`, `front_${side}_2`, [0.135, 0.06, z]]);
  BONES.push([`hind_${side}_1`, "body", [-0.19, 0.32, z]], [`hind_${side}_2`, `hind_${side}_1`, [-0.205, 0.16, z]], [`hind_${side}_3`, `hind_${side}_2`, [-0.225, 0.06, z]]);
}
const index = new Map(BONES.map(([name], i) => [name, i]));
// Tripo's bones that are kept, by the new ones.
const KEPT = { bone_6: "ear_l", bone_7: "ear_l_tip", bone_8: "ear_r", bone_9: "ear_r_tip", bone_17: "tail_1", bone_18: "tail_2", bone_19: "tail_3", bone_20: "tail_4", "tripo::Head_2": "head", "tripo::Head_1": "neck", "tripo::Head_0": "neck" };
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const turned = ([x, y, z]) => [-z * scale, y * scale, x * scale];

for (const primitive of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) {
  const pos = primitive.getAttribute("POSITION"), nor = primitive.getAttribute("NORMAL");
  const jointsAcc = primitive.getAttribute("JOINTS_0"), weightsAcc = primitive.getAttribute("WEIGHTS_0");
  const count = pos.getCount();
  const P = new Float32Array(count * 3), N = new Float32Array(count * 3), J = new Uint8Array(count * 4), W = new Float32Array(count * 4);
  const joint = [], weight = [], point = [], normal = [];
  for (let v = 0; v < count; v++) {
    pos.getElement(v, point);
    nor.getElement(v, normal);
    jointsAcc.getElement(v, joint);
    weightsAcc.getElement(v, weight);
    const [x, y, z] = point;
    const sum = new Map();
    const add = (name, w) => w > 0 && sum.set(name, (sum.get(name) ?? 0) + w);
    let rest = 0;
    joint.forEach((j, k) => {
      const kept = KEPT[old[j]];
      if (!kept) return void (rest += weight[k]);
      // The chest stays with the body, the neck bends above it.
      const share = kept === "neck" ? smooth(0.38, 0.52, y) : 1;
      add(kept, weight[k] * share);
      rest += weight[k] * (1 - share);
    });
    // Down the legs: from the body to the thigh, the shin, the hoof.
    const front = smooth(0.03, 0.08, x), hind = 1 - smooth(-0.14, -0.1, x);
    const leg = rest * Math.max(front, hind) * (1 - smooth(0.2, 0.31, y)) * smooth(0.008, 0.035, Math.abs(z));
    const limb = `${front > hind ? "front" : "hind"}_${z < 0 ? "l" : "r"}`;
    const shin = 1 - smooth(0.12, 0.18, y), hoof = 1 - smooth(0.045, 0.075, y);
    add("body", rest - leg);
    add(`${limb}_1`, leg * (1 - shin));
    add(`${limb}_2`, leg * shin * (1 - hoof));
    add(`${limb}_3`, leg * shin * hoof);
    const top = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = top.reduce((a, [, w]) => a + w, 0);
    top.forEach(([name, w], k) => {
      J[v * 4 + k] = index.get(name);
      W[v * 4 + k] = w / total;
    });
    P.set(turned(point), v * 3);
    N.set(turned(normal).map((n) => n / scale), v * 3);
  }
  pos.setArray(P);
  nor.setArray(N);
  jointsAcc.setNormalized(false).setArray(J);
  weightsAcc.setNormalized(false).setArray(W);
}

const scene = doc.getRoot().listScenes()[0];
const meshes = doc.getRoot().listNodes().filter((n) => n.getMesh());
const buffer = doc.getRoot().listBuffers()[0];
const rig = doc.createSkin("mount");
const nodes = new Map();
const inverse = new Float32Array(BONES.length * 16);
BONES.forEach(([name, parent, place], i) => {
  const p = turned(place), q = parent ? turned(BONES[index.get(parent)][2]) : [0, 0, 0];
  const node = doc.createNode(name).setTranslation(p.map((v, a) => v - q[a]));
  if (parent) nodes.get(parent).addChild(node);
  else scene.addChild(node);
  nodes.set(name, node);
  rig.addJoint(node);
  inverse.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1], i * 16);
});
rig.setInverseBindMatrices(doc.createAccessor().setType("MAT4").setArray(inverse).setBuffer(buffer)).setSkeleton(nodes.get("body"));
for (const node of meshes) {
  node.getParentNode()?.removeChild(node);
  node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]).setSkin(rig).setName("mount-mesh");
  scene.addChild(node);
}
for (const child of scene.listChildren()) if (!meshes.includes(child) && child !== nodes.get("body")) child.dispose();
for (const j of skin.listJoints()) j.dispose();
skin.dispose();
await doc.transform(prune());
// Tripo's terms: what marks the model as made by AI is kept.
Object.assign(doc.getRoot().getAsset(), { copyright: "AI-generated with Tripo AI (tripo3d.ai)", extras: { aiGenerated: "Tripo AI" } });
await io.write(output, doc);
console.log("mount", output, BONES.length, "bones");
