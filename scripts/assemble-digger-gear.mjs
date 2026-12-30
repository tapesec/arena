// What the Builder wears, put together from the objects of build-digger-gear.py (and the back sail of the Mirage): his two
// sails and the cigar in his mouth, written in the frame of the bone they hang from: their mounts in appearances.json are
// all zeros. Then copies the bodies and the objects of the Builder and of the Necromancer to the editor's folder, and what
// stands on its own (pillar, dynamite) to public/models/summons/.
// Usage: node scripts/assemble-digger-gear.mjs <builder's folder> <necromancer's folder> <marksman's folder> (each with corps/ and objets/); then npm run build-appearances.
import { existsSync, copyFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";

const [builder, ringer, marksman] = process.argv.slice(2);
if (!marksman) throw new Error("Usage: node scripts/assemble-digger-gear.mjs <builder's folder> <necromancer's folder> <marksman's folder>");
const TARGET = path.join(path.dirname(fileURLToPath(import.meta.url)), "../packages/client/public/dev-models/appearance");
const WEAPONS = path.join(TARGET, "weapons/TwilightRift");
const SUMMONS = path.join(TARGET, "../../models/summons");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

const BODIES = [[builder, "jabal", "Aube_Batisseur"], [ringer, "sonneuse", "Ombre_Necromancien"], [ringer, "golem", "Ombre_Golem"], [ringer, "retiaire", "Ombre_Retiaire"], [ringer, "mirmillon", "Ombre_Mirmillon"]];
// (With its fluorescent skin, for those who have one: see paint-fluo-skin.mjs.)
const finished = (folder, name) => ["fluo", "peint"].map((step) => path.join(folder, "corps", `${name}-${step}.glb`)).find((file) => existsSync(file)) ?? path.join(folder, "corps", `${name}-peint.glb`);
for (const [folder, from, to] of BODIES) copyFileSync(finished(folder, from), path.join(TARGET, "custom", `${to}.glb`));
for (const [folder, name] of [[builder, "Pioche"], [ringer, "Grimoire"], [ringer, "Baguette_Os"], [ringer, "Trident"], [ringer, "Scutum"]]) copyFileSync(path.join(folder, "objets", `${name}.glb`), path.join(WEAPONS, `${name}.glb`));
copyFileSync(path.join(builder, "objets", "Pilier.glb"), path.join(SUMMONS, "pillar.glb"));
copyFileSync(path.join(builder, "objets", "Dynamite.glb"), path.join(SUMMONS, "dynamite.glb"));

const body = await io.read(path.join(builder, "corps", "jabal-peint.glb"));
const bone = (name) => Matrix.FromArray(body.getRoot().listNodes().find((n) => n.getName() === name).getWorldMatrix());
const turn = (axis, degrees) => Quaternion.RotationAxis(new Vector3(...axis), (degrees * Math.PI) / 180);

// places: name, then where it stands on the body (meters, x to his left, z ahead), its turn, its size.
async function assemble(file, hung, out, places) {
  const doc = await io.read(file);
  const scene = doc.getRoot().listScenes()[0];
  const [model] = scene.listChildren();
  const mesh = model.getMesh();
  const back = Matrix.Invert(bone(hung));
  for (const [name, at, rotation, size = 1] of places) {
    const matrix = Matrix.Compose(new Vector3(size, size, size), rotation, new Vector3(...at)).multiply(back);
    const [position, quaternion, scale] = [new Vector3(), new Quaternion(), new Vector3()];
    matrix.decompose(scale, quaternion, position);
    scene.addChild(doc.createNode(name).setMesh(mesh).setTranslation(position.asArray()).setRotation(quaternion.asArray()).setScale(scale.asArray()));
  }
  model.dispose();
  await io.write(path.join(WEAPONS, `${out}.glb`), doc);
}

const [chest, head] = ["spine_03", "Head"].map((name) => bone(name).getTranslation());
// Wider apart and larger than hers: his shoulders would hide them.
await assemble(path.join(marksman, "objets", "Voile_Dos.glb"), "spine_03", "Voiles_Mineur", [1, -1].map((side) => [side > 0 ? "sail_l" : "sail_r", [side * 0.17, chest.y + 0.24, chest.z - 0.32], turn([0, 0, 1], -62 * side).multiply(turn([0, 1, 0], 180)), 1.3]));
// Out of the left corner of his mouth, a little up.
await assemble(path.join(builder, "objets", "Cigare.glb"), "Head", "Cigare", [["cigar", [0.05, head.y - 0.035, head.z + 0.165], turn([0, 1, 0], 122).multiply(turn([0, 0, 1], -10)), 1.15]]);
console.log("Five bodies and their gear in", TARGET);
