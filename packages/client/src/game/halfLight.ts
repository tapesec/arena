import { AWNING_MATERIAL } from "./arenaAwnings";
import type { Material } from "@babylonjs/core/Materials/material";
import type { MaterialDefines } from "@babylonjs/core/Materials/materialDefines";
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
  // Darkness of each half (0 by day, 1 at night): the moonlit edge of the characters grows with it.
  night?: { dawn: number; dusk: number };
  // The stands of the arena (see STANDS): where they begin across the arena, a stadium stretched along the axis (m).
  stands?: { from: number; to: number; stretch: number };
  // In play: the awnings dissolve where they hide the sand (see NEAR_AWNINGS_CODE); the editor shows them all.
  nearCut?: boolean;
}

// The picture as a whole (decided on 2026-12-23), worked out in the materials rather than by a pass over the screen,
// which phones would pay for: every color of the ground, decors and characters goes through it, the effects of spells
// do not and stand out the more.
const LOOK = {
  // Contrast, about a dark pivot (CONTRAST_PIVOT): the middle tones, the sand first, rise from the darks, which hardly
  // move (0: as lit). A plain S curve darkened the sand, and dark characters were lost on it again.
  contrast: 0.28,
  // The color the darks lean to, by day and at night (added, scaled by how dark they are).
  dayShade: [0.0, 0.006, 0.022] as [number, number, number],
  nightShade: [0.012, 0.0, 0.03] as [number, number, number],
};

const CONTRAST_PIVOT = 0.18;

// The stands, their crowd and their cloths (and the rock under the platform) stay behind the fight: duller and darker than the sand (characters are
// spared, in their pens too).
const STANDS = { saturation: 0.62, light: 0.74 };

// The characters in the dark (decided on 2026-12-23: in their dark clothes, those of Dusk were lost on the sand but for
// their flames): the night darkens them less than the decor, and a pale edge (wide enough to be read from the high camera) draws their outline. The same for
// both camps, so that it does not read as the color of a team.
const CHARACTER_LIGHT = {
  // How much of the night's darkening they are spared (0: as the decor, 1: none).
  spared: 0.65,
  // The edge: its strength at full night, its color, and the share of that strength it has at sunset already, where the
  // shaded sides get lost too.
  edge: 0.75,
  edgeAtSunset: 0.8,
  color: [0.62, 0.74, 1] as [number, number, number],
};

const characterMaterials = new WeakSet<Material>();

// These meshes are a character's: lit as above in a sky arena, whatever the order they are graded and marked in.
export function lightAsCharacter(meshes: AbstractMesh[]) {
  for (const mesh of meshes) if (mesh.material) characterMaterials.add(mesh.material);
}

function edgeStrength(night: number): number {
  const { edge, edgeAtSunset } = CHARACTER_LIGHT;
  // Full strength of the sunset part from a darkness of 0.25 (sunset), then up to the night's.
  return edge * (edgeAtSunset * Math.min(1, night / 0.25) + (1 - edgeAtSunset) * Math.max(0, (night - 0.25) / 0.75));
}

export const NEUTRAL_GRADE: [number, number, number] = [1, 1, 1];

// GLSL: the look of the picture (LOOK, STANDS) on a color already graded, halfSide being the half it is in; stands: how
// much the stands' part applies (a character's: 0). Without a look (halfLook at 0), the color is kept.
const lookCode = (color: string, stands = "1.0") => `
if (halfLook.w > 0.0) {
  vec3 halfColor = clamp(${color}.rgb, 0.0, 1.0);
  if (halfStands.y > 0.0) {
    float halfAlong = dot(vPositionW.xz, halfAxis.xy);
    float halfAcross = dot(vPositionW.xz, vec2(-halfAxis.y, halfAxis.x));
    float halfFar = length(vec2(halfAcross, max(abs(halfAlong) - halfStands.z, 0.0)));
    float halfBack = smoothstep(halfStands.x, halfStands.y, halfFar) * ${stands};
    float halfGrey = dot(halfColor, vec3(0.299, 0.587, 0.114));
    halfColor = mix(halfColor, mix(vec3(halfGrey), halfColor, halfLook.y) * halfLook.z, halfBack);
  }
  // (Not the lights: the sand of the day is pale enough.)
  float halfRoom = 1.0 - smoothstep(0.55, 0.85, dot(halfColor, vec3(0.299, 0.587, 0.114)));
  halfColor += halfLook.x * halfRoom * 4.0 * halfColor * (1.0 - halfColor) * (halfColor - ${CONTRAST_PIVOT.toFixed(2)});
  float halfDark = 1.0 - dot(halfColor, vec3(0.299, 0.587, 0.114));
  ${color}.rgb = halfColor + mix(halfDawnShade, halfDuskShade, halfSide) * halfDark * halfDark;
}
`;

// GLSL: grades a color at the point of the world vPositionW (uses the uniforms below).
export const halfGradeCode = (color: string) => `
float halfSide = smoothstep(-halfAxis.z, halfAxis.z, dot(vPositionW.xz, halfAxis.xy));
${color}.rgb *= mix(halfDawn, halfDusk, halfSide);
${lookCode(color)}`;
export const HALF_GRADE_UNIFORMS = [
  { name: "halfAxis", size: 3, type: "vec3" },
  { name: "halfDawn", size: 3, type: "vec3" },
  { name: "halfDusk", size: 3, type: "vec3" },
  // Contrast, saturation and light of the stands, and 1 where there is a look at all.
  { name: "halfLook", size: 4, type: "vec4" },
  { name: "halfStands", size: 3, type: "vec3" },
  { name: "halfDawnShade", size: 3, type: "vec3" },
  { name: "halfDuskShade", size: 3, type: "vec3" },
];
export const HALF_GRADE_UNIFORM_DECLARATIONS = HALF_GRADE_UNIFORMS.map(({ name, type }) => `uniform ${type} ${name};\n`).join("");

// Each half leans towards the shade of its hour (bound for every mesh drawn: nothing allocated).
function bindShade(uniformBuffer: UniformBuffer, name: string, night: number) {
  const { dayShade: day, nightShade: dark } = LOOK;
  uniformBuffer.updateFloat3(name, day[0] + (dark[0] - day[0]) * night, day[1] + (dark[1] - day[1]) * night, day[2] + (dark[2] - day[2]) * night);
}

export function bindHalfGrade(uniformBuffer: UniformBuffer, grade: HalfGrade) {
  uniformBuffer.updateFloat3("halfAxis", grade.axis.x, grade.axis.z, Math.max(0.01, grade.blend));
  uniformBuffer.updateFloat3("halfDawn", grade.dawn[0], grade.dawn[1], grade.dawn[2]);
  uniformBuffer.updateFloat3("halfDusk", grade.dusk[0], grade.dusk[1], grade.dusk[2]);
  // Only a sky arena has hours (night), hence a look: the ground of the other maps goes through here too.
  uniformBuffer.updateFloat4("halfLook", LOOK.contrast, STANDS.saturation, STANDS.light, grade.night ? 1 : 0);
  const { stands } = grade;
  uniformBuffer.updateFloat3("halfStands", stands?.from ?? 0, stands?.to ?? 0, stands?.stretch ?? 0);
  bindShade(uniformBuffer, "halfDawnShade", grade.night?.dawn ?? 0);
  bindShade(uniformBuffer, "halfDuskShade", grade.night?.dusk ?? 0);
}

// GLSL: the awnings and what holds them dissolve where they stand between the camera and the sand, so that they never
// hide a fight, and stay whole over the stands, whose spectators seen from behind are better hidden (2026-12-26). In a
// fine pattern (no transparency to sort). What is behind is told where the line of sight passes the top of the wall of
// the track (3 m, at 18 m from the middle): inside, it goes on to the sand. They stop on the
// coping of that wall: half a metre further, only the hair of a character beside it still showed. Only in play, and only
// in the shader of these materials: a discard costs phones the early depth test.
const NEAR_AWNINGS_CODE = `
#ifdef HALF_NEAR_CUT
if (halfStands.y > 0.0 && vPositionW.y > 6.55 && abs(vPositionW.x) > 7.0 && abs(vPositionW.z) > 6.0 && distance(abs(vPositionW.xz), vec2(6.56, 28.24)) > 3.2) {
  vec2 halfBehind = mix(vEyePosition.xz, vPositionW.xz, (vEyePosition.y - 3.0) / max(vEyePosition.y - vPositionW.y, 0.01));
  float halfOver = length(vec2(halfBehind.x, max(abs(halfBehind.y) - halfStands.z, 0.0)));
  vec2 halfCell = mod(floor(gl_FragCoord.xy), 4.0);
  vec2 halfPair = mod(halfCell, 2.0);
  float halfGrain = (mod(2.0 * halfPair.x + 3.0 * halfPair.y, 4.0) * 4.0 + mod(2.0 * floor(halfCell.x * 0.5) + 3.0 * floor(halfCell.y * 0.5), 4.0) + 0.5) / 16.0;
  // (Or in a starting pen, past each end of the sand, where the fighters wait.)
  bool halfPen = abs(halfBehind.x) < 5.0 && abs(abs(halfBehind.y) - 24.5) < 3.5;
  if (vEyePosition.y > vPositionW.y && (halfPen || smoothstep(17.9, 18.15, halfOver) < halfGrain)) discard;
}
#endif
`;

// GLSL: light and shadow painted on the plain stone of the arena (2026-12-25), told by
// the place: on the wall of the track, the shadow under the coping, rain streaks and broad patches of
// warmer and colder stone; on the stands, the foot of each step in the dark, so that the rows read one behind the other.
const STONE_PAINT = `
#ifdef HALF_STONE
if (halfStands.y > 0.0) {
  vec2 halfSpot = vec2(vPositionW.x, sign(vPositionW.z) * max(abs(vPositionW.z) - halfStands.z, 0.0));
  float halfRay = length(halfSpot);
  // Around the arena (m), without a jump where it is seen.
  float halfRound = atan(abs(vPositionW.z), abs(vPositionW.x)) * 18.0 + (vPositionW.x > 0.0 ? 0.0 : 41.0) + (vPositionW.z > 0.0 ? 0.0 : 87.0);
  float halfPatch = sin(halfRound * 0.55 + 1.7 * sin(vPositionW.y * 0.9 + halfRound * 0.21)) * 0.5 + 0.5 * sin(halfRound * 0.23 + halfRay * 1.3);
  if (halfRay > 17.7 && halfRay < 18.07 && vPositionW.y < 3.02) {
    float halfStreak = smoothstep(0.3, 1.0, 0.55 * sin(halfRound * 2.1 + 2.0 * sin(halfRound * 0.7)) + 0.45 * sin(halfRound * 5.7 + 1.3));
    finalColor.rgb *= mix(vec3(1.08, 1.03, 0.94), vec3(0.84, 0.86, 0.98), smoothstep(-0.35, 0.35, halfPatch));
    finalColor.rgb *= 1.0 - 0.34 * halfStreak * smoothstep(0.7, 2.9, vPositionW.y);
    finalColor.rgb *= mix(vec3(1.0), vec3(0.58, 0.53, 0.68), smoothstep(2.62, 2.92, vPositionW.y));
  }
  // (Past the coping of the wall, which overhangs the first row, short of the outer wall, and not on the starting pens,
  // which take 15 degrees on each side of the axis.)
  if (halfRay > 18.75 && halfRay < 23.95 && abs(halfSpot.x) > 0.267 * halfRay && vPositionW.y > 1.6 && vPositionW.y < 4.8) {
    // (A hair further, so that the front of a step is wholly on it.)
    float halfStep = (halfRay - 18.59) / 1.35;
    float halfTread = fract(halfStep);
    // On a step: from its front edge to the foot of the next. On its front: from the foot up.
    float halfLevel = 2.4 + 0.75 * floor(halfStep);
    float halfFlat = 1.0 - smoothstep(0.02, 0.06, abs(vPositionW.y - halfLevel));
    float halfRiser = clamp(fract((vPositionW.y - 1.65) / 0.75), 0.0, 1.0);
    vec3 halfDeepStone = vec3(0.46, 0.41, 0.55);
    finalColor.rgb *= mix(mix(halfDeepStone, vec3(0.8, 0.77, 0.86), smoothstep(0.0, 0.8, halfRiser)), mix(vec3(1.0), halfDeepStone, smoothstep(0.4, 0.98, halfTread)), halfFlat);
    finalColor.rgb *= mix(vec3(1.06, 1.02, 0.95), vec3(0.86, 0.87, 0.97), smoothstep(-0.35, 0.35, halfPatch));
  }
}
#endif
`;

// GLSL: the same for a PBR material, which may be a character's (halfSpared and halfEdge at 0 otherwise).
const MODEL_CODE = `
float halfSide = smoothstep(-halfAxis.z, halfAxis.z, dot(vPositionW.xz, halfAxis.xy));
vec3 halfLit = mix(halfDawn, halfDusk, halfSide);
finalColor.rgb *= mix(halfLit, max(halfLit, vec3(1.0)), halfSpared);
// The foot of the walls of the arena, less lit than their top (the sand has its own dark along them, see arenaLight.ts).
if (halfStands.y > 0.0 && halfSpared < 0.001) {
  float halfOut = length(vec2(dot(vPositionW.xz, vec2(-halfAxis.y, halfAxis.x)), max(abs(dot(vPositionW.xz, halfAxis.xy)) - halfStands.z, 0.0)));
  finalColor.rgb *= mix(vec3(1.0), mix(vec3(0.6, 0.56, 0.7), vec3(1.0), smoothstep(-0.2, 2.2, vPositionW.y)), smoothstep(halfStands.x - 1.9, halfStands.x - 0.5, halfOut));
}
${lookCode("finalColor", "(1.0 - step(0.001, halfSpared))")}
#ifdef NORMAL
if (halfEdge.x + halfEdge.y > 0.0) {
float halfRim = 1.0 - clamp(dot(normalize(normalW), normalize(viewDirectionW)), 0.0, 1.0);
finalColor.rgb += halfEdgeColor * (halfRim * halfRim * (0.65 + 0.35 * normalize(normalW).y) * mix(halfEdge.x, halfEdge.y, halfSide));
}
#endif
`;
const MODEL_UNIFORMS = [
  { name: "halfSpared", size: 1, type: "float" },
  { name: "halfEdge", size: 2, type: "vec2" },
  { name: "halfEdgeColor", size: 3, type: "vec3" },
];

// The awnings with their gallows and spikes (see arenaAwnings.ts), and the arcades that hold them, by the names of their materials.
const NEAR_CUT = new RegExp(`^(${AWNING_MATERIAL}|stone.*)$`);

class HalfLightPlugin extends MaterialPluginBase {
  constructor(
    material: Material,
    private grade: HalfGrade,
  ) {
    // After the toon test style (200), so its bands are taken before the grade.
    super(material, "HalfLight", 250, { HALF_LIGHT: false, HALF_NEAR_CUT: false, HALF_STONE: false }, true, true);
    // Not carried by a clone (Babylon would look for the class by its name, and fail): the clone, a new material of the
    // scene, is graded again by enableHalfLight.
    this.doNotSerialize = true;
  }

  override prepareDefines(defines: MaterialDefines) {
    defines.HALF_LIGHT = true;
    defines.HALF_NEAR_CUT = !!this.grade.nearCut && NEAR_CUT.test(this.part);
    defines.HALF_STONE = this.part.startsWith("stone");
  }

  // Its name in the kit of the arena, also for the transparent copy of a wall that fades (see MapStage.fadeMaterial).
  private get part() {
    return this._material.name.replace(/-fade$/, "");
  }

  override getClassName() {
    return "HalfLightPlugin";
  }

  override isCompatible(shaderLanguage: number) {
    return shaderLanguage === 0;
  }

  override getUniforms() {
    const declarations = MODEL_UNIFORMS.map(({ name, type }) => `uniform ${type} ${name};\n`).join("");
    return { ubo: [...HALF_GRADE_UNIFORMS, ...MODEL_UNIFORMS], fragment: HALF_GRADE_UNIFORM_DECLARATIONS + declarations };
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer) {
    bindHalfGrade(uniformBuffer, this.grade);
    const character = characterMaterials.has(this._material);
    const { night } = this.grade;
    uniformBuffer.updateFloat("halfSpared", character ? CHARACTER_LIGHT.spared : 0);
    uniformBuffer.updateFloat2("halfEdge", character && night ? edgeStrength(night.dawn) : 0, character && night ? edgeStrength(night.dusk) : 0);
    uniformBuffer.updateFloat3("halfEdgeColor", ...CHARACTER_LIGHT.color);
  }

  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    const model = this._material instanceof PBRMaterial;
    if (shaderType !== "fragment") return null;
    // The final color is named finalColor in a PBR material, color in a standard one.
    // Under its own define: Babylon also adds this code to the shaders of the material that were still being prepared when
    // the grade came, and those do not declare its uniforms (seen on 2026-12-27: « halfAxis: undeclared identifier »).
    return { CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `#ifdef HALF_LIGHT\n${model ? NEAR_AWNINGS_CODE + STONE_PAINT + MODEL_CODE : halfGradeCode("color")}\n#endif\n` };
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
