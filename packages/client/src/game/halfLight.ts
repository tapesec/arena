import type { Material } from "@babylonjs/core/Materials/material";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";

// The two halves of a sky arena in their own light (decided on 2026-12-20): the scene is lit once, by a low sun of
// sunset (its long shadows), then each half is graded towards its hour, the day on the side of Dawn when Dawn leads,
// the night on that of Dusk when Dusk leads, blended over a few meters across the middle. A grade is a color the lit
// color is multiplied by: white at sunset.
export interface HalfGrade {
  // From the first start (Dawn) towards the second (Dusk), unit, on the ground; the middle passes through the origin.
  axis: { x: number; z: number };
  // Half width of the blend across the middle (m).
  blend: number;
  dawn: [number, number, number];
  dusk: [number, number, number];
}

export const NEUTRAL_GRADE: [number, number, number] = [1, 1, 1];

// GLSL: grades a color at the point of the world vPositionW (uses the uniforms below).
export const halfGradeCode = (color: string) =>
  `${color}.rgb *= mix(halfDawn, halfDusk, smoothstep(-halfAxis.z, halfAxis.z, dot(vPositionW.xz, halfAxis.xy)));\n`;
export const HALF_GRADE_UNIFORMS = [
  { name: "halfAxis", size: 3, type: "vec3" },
  { name: "halfDawn", size: 3, type: "vec3" },
  { name: "halfDusk", size: 3, type: "vec3" },
];
export const HALF_GRADE_UNIFORM_DECLARATIONS = "uniform vec3 halfAxis;\nuniform vec3 halfDawn;\nuniform vec3 halfDusk;\n";

export function bindHalfGrade(uniformBuffer: UniformBuffer, grade: HalfGrade) {
  uniformBuffer.updateFloat3("halfAxis", grade.axis.x, grade.axis.z, Math.max(0.01, grade.blend));
  uniformBuffer.updateFloat3("halfDawn", grade.dawn[0], grade.dawn[1], grade.dawn[2]);
  uniformBuffer.updateFloat3("halfDusk", grade.dusk[0], grade.dusk[1], grade.dusk[2]);
}

class HalfLightPlugin extends MaterialPluginBase {
  constructor(
    material: Material,
    private grade: HalfGrade,
  ) {
    // After the toon test style (200), so its bands are taken before the grade.
    super(material, "HalfLight", 250, undefined, true, true);
    // Not carried by a clone (Babylon would look for the class by its name, and fail): the clone, a new material of the
    // scene, is graded again by enableHalfLight.
    this.doNotSerialize = true;
  }

  override getClassName() {
    return "HalfLightPlugin";
  }

  override isCompatible(shaderLanguage: number) {
    return shaderLanguage === 0;
  }

  override getUniforms() {
    return { ubo: HALF_GRADE_UNIFORMS, fragment: HALF_GRADE_UNIFORM_DECLARATIONS };
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer) {
    bindHalfGrade(uniformBuffer, this.grade);
  }

  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    // The final color is named finalColor in a PBR material, color in a standard one.
    return { CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: halfGradeCode(this._material instanceof PBRMaterial ? "finalColor" : "color") };
  }
}

// Standard materials graded too, by name: the rock under the platform (see skyArena.ts). The others are those of the
// effects of spells, which glow by themselves.
const GRADED_STANDARD = new Set(["sky-arena-rock"]);

// Grades the PBR materials of the scene (decors, characters: every glTF model), present and to come; the ground has
// the grade in its own material (see GroundPaintMaterial.setHalfGrade). Gives how to stop following them.
// The materials of the characters are not in the scene's list (loaded in a container, shared by their instances):
// they are found through the meshes that show them, looked at just before the next render (a mesh gets its material
// after being added), so that their shader is built with the grade from their first image.
export function enableHalfLight(scene: Scene, grade: HalfGrade): () => void {
  const graded = new WeakSet<Material>();
  const apply = (material: Material | null | undefined) => {
    if (!material) return;
    const children = (material as Material & { subMaterials?: (Material | null)[] }).subMaterials;
    if (children) {
      for (const child of children) apply(child);
      return;
    }
    const gradable = material instanceof PBRMaterial ? !material.unlit : GRADED_STANDARD.has(material.name);
    if (!gradable || graded.has(material)) return;
    graded.add(material);
    new HalfLightPlugin(material, grade);
  };
  for (const material of scene.materials) apply(material);
  for (const mesh of scene.meshes) apply(mesh.material);
  const added: AbstractMesh[] = [];
  const materials: Observer<Material> | null = scene.onNewMaterialAddedObservable.add(apply);
  const meshes: Observer<AbstractMesh> | null = scene.onNewMeshAddedObservable.add((mesh) => added.push(mesh));
  const render: Observer<Scene> | null = scene.onBeforeRenderObservable.add(() => {
    for (const mesh of added) apply(mesh.material);
    added.length = 0;
  });
  return () => {
    materials?.remove();
    meshes?.remove();
    render?.remove();
  };
}
