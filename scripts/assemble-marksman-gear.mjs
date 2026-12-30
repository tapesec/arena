// What the Mirage wears, put together from the objects of build-marksman-gear.py: her two back sails and the vials of her
// belt, each part a node of its own that moves in the game (see packages/client/src/game/marksmanGear.ts). Written in the
// frame of the bone they hang from, as it is on her body: their mounts in appearances.json are all zeros. Then copies the
// two bodies and every object to the editor's folder.
// Usage: node scripts/assemble-marksman-gear.mjs <folder with corps/ and objets/>; then npm run build-appearances.
import { existsSync, copyFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.js";

const source = process.argv[2];
if (!source) throw new Error("Usage: node scripts/assemble-marksman-gear.mjs <folder with corps/ and objets/>");
const TARGET = path.join(path.dirname(fileURLToPath(import.meta.url)), "../packages/client/public/dev-models/appearance");
const WEAPONS = path.join(TARGET, "weapons/TwilightRift");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const objects = (name) => path.join(source, "objets", `${name}.glb`);

const BODIES = { mirage: "Aube_Tireur", nightrunner: "Ombre_Tireur" };
// (With its fluorescent skin, for those who have one: see paint-fluo-skin.mjs.)
const finished = (folder, name) => ["fluo", "peint"].map((step) => path.join(folder, "corps", `${name}-${step}.glb`)).find((file) => existsSync(file)) ?? path.join(folder, "corps", `${name}-peint.glb`);
for (const [from, to] of Object.entries(BODIES)) copyFileSync(finished(source, from), path.join(TARGET, "custom", `${to}.glb`));
for (const name of ["Fronde_Verre", "Tromblon_Lune", "Arbalete_Lune", "Grappin_Lune", "Voile_Miroir"]) copyFileSync(objects(name), path.join(WEAPONS, `${name}.glb`));
// (The mirror stood on the ground is a unit of its own, see mirrorModel.ts.)
copyFileSync(objects("Voile_Miroir"), path.join(TARGET, "../../models/summons/mirror.glb"));
// (The grapple is only seen once shot, see moonHook.ts.)
copyFileSync(objects("Grappin_Lune"), path.join(TARGET, "../../models/summons/moon-hook.glb"));

const body = await io.read(path.join(source, "corps", "mirage-peint.glb"));
const bone = (name) => Matrix.FromArray(body.getRoot().listNodes().find((n) => n.getName() === name).getWorldMatrix());
const turn = (axis, degrees) => Quaternion.RotationAxis(new Vector3(...axis), (degrees * Math.PI) / 180);

// places: name, then where it stands on the body (meters, x to her left, z ahead), its turn, its size.
async function assemble(object, hung, out, places) {
  const doc = await io.read(objects(object));
  const root = doc.getRoot();
  const scene = root.listScenes()[0];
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

const [chest, hips] = ["spine_03", "pelvis"].map((name) => bone(name).getTranslation());
await assemble("Voile_Dos", "spine_03", "Voiles_Dos", [1, -1].map((side) => [side > 0 ? "sail_l" : "sail_r", [side * 0.1, chest.y + 0.08, chest.z - 0.2], turn([0, 0, 1], -62 * side).multiply(turn([0, 1, 0], 180))]));
await assemble("Fiole_Ambre", "pelvis", "Fioles_Ambre", [-62, -28, 8, 42].map((angle, i) => {
  const a = (angle * Math.PI) / 180;
  return [`vial_${i + 1}`, [0.2 * Math.sin(a), hips.y + 0.13, hips.z + 0.155 * Math.cos(a) + 0.01], turn([0, 1, 0], angle), 1.05];
}));
console.log("Two bodies and seven objects in", TARGET);
