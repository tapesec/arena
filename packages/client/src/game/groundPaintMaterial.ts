import type { Engine } from "@babylonjs/core/Engines/engine";
import { ARENA_FLOOR_CODE, ARENA_LIGHT_CODE, createArenaFloor, FLOOR_SIZE } from "./arenaFloor";
import { ARENA_LIGHT_URL, GATE_SHADOW_SLIDE } from "./arenaLight";
import { bindHalfGrade, HALF_GRADE_UNIFORM_DECLARATIONS, HALF_GRADE_UNIFORMS, halfGradeCode, NEUTRAL_GRADE, type HalfGrade } from "./halfLight";
import type { MaterialDefines } from "@babylonjs/core/Materials/materialDefines";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import { GROUND_PAINT_LAYERS } from "@arena/shared";
import { assetUrl } from "../assets";

// Sol peint de la carte : jusqu'à 8 textures répétées, mêlées case par case selon les poids de la peinture (deux
// textures RGBA, voir GroundPaintGrid), sur un matériau standard (lumière et ombres du jeu). Peut aussi dessiner le
// cercle du pinceau de l'éditeur.

export interface GroundPaintTexture {
  // Fichier dans models/ground/.
  file: string;
  // Taille d'une répétition (m).
  tile: number;
  // Nom dans l'éditeur.
  label: string;
}

// Couches connues, par identifiant (celui de GroundPaint.layers).
export const GROUND_PAINT_TEXTURES: Record<string, GroundPaintTexture> = {
  grass: { file: "grass.webp", tile: 8, label: "Herbe" },
  "grass-dark": { file: "grass-dark.webp", tile: 8, label: "Herbe sombre" },
  dirt: { file: "dirt.webp", tile: 8, label: "Chemin" },
  earth: { file: "earth.webp", tile: 8, label: "Terre battue" },
  paving: { file: "paving.webp", tile: 4, label: "Pavés" },
  flagstone: { file: "flagstone.webp", tile: 6, label: "Dalle de pierre" },
  rock: { file: "rock.webp", tile: 6, label: "Rocaille" },
  water: { file: "water.webp", tile: 8, label: "Eau" },
  // En aplats, couleurs de la palette KayKit (scripts/generate-flat-ground.mjs) : le style des décors KayKit et LowPoly.
  "flat-grass": { file: "flat-grass.webp", tile: 12, label: "Herbe" },
  "flat-grass-dark": { file: "flat-grass-dark.webp", tile: 12, label: "Herbe sombre" },
  "flat-path": { file: "flat-path.webp", tile: 10, label: "Chemin" },
  "flat-earth": { file: "flat-earth.webp", tile: 10, label: "Terre battue" },
  "flat-paving": { file: "flat-paving.webp", tile: 5, label: "Pavés" },
  "flat-stone": { file: "flat-stone.webp", tile: 10, label: "Pierre" },
  "flat-sand": { file: "flat-sand.webp", tile: 6, label: "Sable (lit de rivière)" },
  "flat-water": { file: "flat-water.webp", tile: 8, label: "Eau" },
};

// Noms des textures du shader (toujours 8 couches : le code ne dépend pas de l'instance, Babylon le demande dès la
// création du plugin).
const LAYER_SAMPLERS = Array.from({ length: GROUND_PAINT_LAYERS }, (_, i) => `groundLayer${i}`);
const SAMPLERS = ["groundMix0", "groundMix1", ...LAYER_SAMPLERS];
const FLOOR_SAMPLER = "groundFloorMap";
const LIGHT_SAMPLER = "groundLightMap";
const CHANNELS = ["x", "y", "z", "w"];
const FRAGMENT_CODE = `
vec2 gpUV = (vPositionW.xz + groundPaintInfo.x) / groundPaintInfo.y;
vec4 gpW0 = texture2D(groundMix0, gpUV);
vec4 gpW1 = texture2D(groundMix1, gpUV);
vec3 gpColor = vec3(0.0);
${LAYER_SAMPLERS.map((name, i) => `gpColor += texture2D(${name}, vPositionW.xz / groundTiles${i >> 2}.${CHANNELS[i & 3]}).rgb * gpW${i >> 2}.${CHANNELS[i & 3]};`).join("\n")}
baseColor.rgb = gpColor / max(dot(gpW0, vec4(1.0)) + dot(gpW1, vec4(1.0)), 0.001);
#ifdef ARENA_FLOOR${ARENA_FLOOR_CODE}#endif
// Platform of a sky arena: no ground beyond its outline, a stadium along groundClip.xy (radius z, stretch w).
if (groundClip.z > 0.0) {
  float gpAlong = dot(vPositionW.xz, groundClip.xy);
  float gpAcross = dot(vPositionW.xz, vec2(-groundClip.y, groundClip.x));
  if (length(vec2(gpAcross, max(abs(gpAlong) - groundClip.w, 0.0))) > groundClip.z) discard;
}
// Pit of a trapdoor: no ground over its opening, a rectangle around groundHole.xy (half sizes zw) along groundHoleAxis.xy.
if (groundHole.z > 0.0) {
  vec2 gpFromHole = vPositionW.xz - groundHole.xy;
  if (abs(dot(gpFromHole, groundHoleAxis.xy)) < groundHole.z && abs(dot(gpFromHole, vec2(-groundHoleAxis.y, groundHoleAxis.x))) < groundHole.w) discard;
}
// Zones de contrôle : teinte du camp qui tient chaque zone (fondue sur la largeur zoneCuts.z autour des limites).
float gpS = dot(vPositionW.xz - zoneAxis.xy, zoneAxis.zw);
float gpZ0 = 1.0 - smoothstep(zoneCuts.x - zoneCuts.z, zoneCuts.x + zoneCuts.z, gpS);
float gpZ2 = smoothstep(zoneCuts.y - zoneCuts.z, zoneCuts.y + zoneCuts.z, gpS);
baseColor.rgb *= zoneTint0.rgb * gpZ0 + zoneTint1.rgb * (1.0 - gpZ0 - gpZ2) + zoneTint2.rgb * gpZ2;
if (groundBrush.z > 0.0) {
  float gpRing = 1.0 - smoothstep(0.0, groundBrush.w, abs(distance(vPositionW.xz, groundBrush.xy) - groundBrush.z));
  baseColor.rgb = mix(baseColor.rgb, vec3(1.0), gpRing * 0.85);
}
`;

// Lampes dont le sol reçoit la lumière (les plus proches du point regardé, au-delà elles sont ignorées).
export const GROUND_LAMPS = 16;

// Trois zones de contrôle séparées par deux droites perpendiculaires à un axe (origine x, z et direction unitaire),
// aux distances « cuts » le long de l'axe, fondues sur « blend » m ; teinte (r, g, b) multipliée au sol de chaque zone.
export interface GroundZones {
  axis: [number, number, number, number];
  cuts: [number, number];
  blend: number;
  tints: [number, number, number][];
}

// Une lampe vue du sol : centre (x, z), rayon de son halo (m), force, couleur.
export interface GroundLamp {
  x: number;
  z: number;
  radius: number;
  intensity: number;
  color: Color3;
}

// Ombres portées sur le sol : la lumière du jeu (ciel + soleil) sature le sol en plein jour, et l'ombre du soleil n'y
// changerait rien (la somme reste au-dessus du maximum). Le sol est donc assombri à part, d'après l'ombre du soleil (la
// seule lumière qui en projette). SHADOW_FLOOR : couleur gardée si l'ombre était totale ; avec l'obscurité des ombres du
// jeu (0,35, voir Shadows), le sol garde environ 71 % de sa couleur dans l'ombre.
const SHADOW_FLOOR = 0.55;
// On the floor of the sky arena, paler and violet (2026-12-25): the live shadows, in game those of the fighters
// (those of the decors: ARENA_LIGHT_CODE).
const ARENA_SHADOW_FLOOR = "vec3(0.8, 0.79, 0.94)";
const SHADOW_CODE = `
#ifdef SHADOWS
float gpSun = clamp(aggShadow * numLights - (numLights - 1.0), 0.0, 1.0);
#ifdef ARENA_FLOOR
color.rgb *= mix(${ARENA_SHADOW_FLOOR}, vec3(1.0), gpSun);
#else
color.rgb *= mix(${SHADOW_FLOOR.toFixed(2)}, 1.0, gpSun);
#endif
#endif
#ifdef ARENA_FLOOR${ARENA_LIGHT_CODE}#endif
${halfGradeCode("color")}${"" /* Halos des lampes (lanternes, braseros) : de la lumière ajoutée au sol, en fondu jusqu'au rayon. */}
vec3 gpLight = vec3(0.0);
for (int gpI = 0; gpI < ${"GROUND_LAMPS"}; gpI++) {
  vec4 gpLamp = groundLamps[gpI];
  if (gpLamp.z <= 0.0) continue;
  float gpD = distance(vPositionW.xz, gpLamp.xy) / gpLamp.z;
  float gpGlow = max(0.0, 1.0 - gpD);
  gpLight += groundLampColors[gpI].rgb * gpGlow * gpGlow * gpLamp.w;
}
// Several spells at one place, or a strong flash: past a point the light only grows slowly, or the ground turned to a
// flat disc of color that hid the fighters (2026-12-23).
float gpPeak = max(gpLight.r, max(gpLight.g, gpLight.b));
float gpOver = max(0.0, gpPeak - 0.45);
color.rgb += gpLight * (gpPeak > 0.45 ? (0.45 + gpOver / (1.0 + gpOver / 0.3)) / gpPeak : 1.0);
`.replace("GROUND_LAMPS", String(GROUND_LAMPS));

class GroundPaintPlugin extends MaterialPluginBase {
  // Moitié et côté de la carte (m) ; cercle du pinceau : centre (x, z), rayon (0 : caché), épaisseur du trait.
  half = 0;
  size = 1;
  brush = { x: 0, z: 0, radius: 0, width: 0.1 };
  mix: RawTexture[] = [];
  layers: Texture[] = [];
  // Taille d'une répétition de chaque couche (m).
  tiles: number[] = [];
  // Lampes : (x, z, rayon, force) et couleurs, GROUND_LAMPS de chaque (rayon 0 : éteinte).
  lamps = new Float32Array(GROUND_LAMPS * 4);
  lampColors = new Float32Array(GROUND_LAMPS * 4);
  // Zones de contrôle (voir GroundZones) ; par défaut, aucune teinte.
  zones: GroundZones = { axis: [0, 0, 1, 0], cuts: [-1e6, 1e6], blend: 1, tints: [[1, 1, 1], [1, 1, 1], [1, 1, 1]] };

  // Outline beyond which the ground is not drawn (a stadium: unit axis x and z, radius, stretch); radius 0: none.
  clip: [number, number, number, number] = [0, 1, 0, 0];
  // Opening of a pit: center x and z, half length and half width (0: none), then the direction of its length.
  hole: [number, number, number, number, number, number] = [0, 0, 0, 0, 1, 0];
  // Light of the two halves of a sky arena (see halfLight.ts), before the halos of the lamps; neutral elsewhere.
  grade: HalfGrade = { axis: { x: 1, z: 0 }, blend: 1, dawn: NEUTRAL_GRADE, dusk: NEUTRAL_GRADE };

  // Floor of the sky arena (see arenaFloor.ts; null: none, and nothing of it in the shader): its drawing, the distance
  // of the walls from the middle line, the stretch of the stadium and the side of the emblem's square (m); light: that of
  // the fixed decor (see arenaLight.ts), null in the editor, where the decors move and cast live shadows.
  floor: { texture: BaseTexture; light: BaseTexture | null; walls: number; stretch: number; size: number } | null = null;

  // How far the shadow of the gates has slid as they rise (m), see ARENA_LIGHT_CODE.
  gateSlide = 0;

  constructor(material: StandardMaterial) {
    super(material, "GroundPaint", 250, { ARENA_FLOOR: false }, true, true);
  }

  override prepareDefines(defines: MaterialDefines) {
    defines.ARENA_FLOOR = !!this.floor;
  }

  override getClassName() {
    return "GroundPaintPlugin";
  }

  override isCompatible(shaderLanguage: number) {
    // GLSL seulement (WebGL).
    return shaderLanguage === 0;
  }

  override getUniforms() {
    return {
      ubo: [
        { name: "groundPaintInfo", size: 4, type: "vec4" },
        { name: "groundBrush", size: 4, type: "vec4" },
        { name: "groundTiles0", size: 4, type: "vec4" },
        { name: "groundTiles1", size: 4, type: "vec4" },
        { name: "groundLamps", size: 4, type: "vec4", arraySize: GROUND_LAMPS },
        { name: "groundLampColors", size: 4, type: "vec4", arraySize: GROUND_LAMPS },
        { name: "zoneAxis", size: 4, type: "vec4" },
        { name: "groundClip", size: 4, type: "vec4" },
        { name: "groundFloor", size: 4, type: "vec4" },
        { name: "groundHole", size: 4, type: "vec4" },
        { name: "groundHoleAxis", size: 4, type: "vec4" },
        { name: "zoneCuts", size: 4, type: "vec4" },
        { name: "zoneTint0", size: 4, type: "vec4" },
        { name: "zoneTint1", size: 4, type: "vec4" },
        { name: "zoneTint2", size: 4, type: "vec4" },
        ...HALF_GRADE_UNIFORMS,
      ],
      fragment: `uniform vec4 groundPaintInfo;\nuniform vec4 groundBrush;\nuniform vec4 groundTiles0;\nuniform vec4 groundTiles1;\nuniform vec4 groundLamps[${GROUND_LAMPS}];\nuniform vec4 groundLampColors[${GROUND_LAMPS}];\nuniform vec4 zoneAxis;\nuniform vec4 groundClip;\nuniform vec4 groundFloor;\nuniform vec4 groundHole;\nuniform vec4 groundHoleAxis;\nuniform vec4 zoneCuts;\nuniform vec4 zoneTint0;\nuniform vec4 zoneTint1;\nuniform vec4 zoneTint2;\n${HALF_GRADE_UNIFORM_DECLARATIONS}`,
    };
  }

  override getSamplers(samplers: string[]) {
    samplers.push(...SAMPLERS, FLOOR_SAMPLER, LIGHT_SAMPLER);
  }

  override isReadyForSubMesh(): boolean {
    return [...this.mix, ...this.layers].every((texture) => texture.isReady());
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer, _scene: Scene, _engine: Engine) {
    uniformBuffer.updateFloat4("groundPaintInfo", this.half, this.size, 0, 0);
    uniformBuffer.updateFloat4("groundBrush", this.brush.x, this.brush.z, this.brush.radius, this.brush.width);
    const tile = (i: number) => this.tiles[i] ?? 8;
    uniformBuffer.updateFloat4("groundTiles0", tile(0), tile(1), tile(2), tile(3));
    uniformBuffer.updateFloat4("groundTiles1", tile(4), tile(5), tile(6), tile(7));
    uniformBuffer.updateFloatArray("groundLamps", this.lamps);
    uniformBuffer.updateFloatArray("groundLampColors", this.lampColors);
    const z = this.zones;
    uniformBuffer.updateFloat4("zoneAxis", z.axis[0], z.axis[1], z.axis[2], z.axis[3]);
    uniformBuffer.updateFloat4("zoneCuts", z.cuts[0], z.cuts[1], z.blend, 0);
    uniformBuffer.updateFloat4("groundClip", this.clip[0], this.clip[1], this.clip[2], this.clip[3]);
    uniformBuffer.updateFloat4("groundHole", this.hole[0], this.hole[1], this.hole[2], this.hole[3]);
    uniformBuffer.updateFloat4("groundHoleAxis", this.hole[4], this.hole[5], this.gateSlide, 0);
    z.tints.forEach((t, i) => uniformBuffer.updateFloat4(`zoneTint${i}`, t[0], t[1], t[2], 1));
    bindHalfGrade(uniformBuffer, this.grade);
    const floor = this.floor;
    uniformBuffer.updateFloat4("groundFloor", floor?.walls ?? 0, floor?.stretch ?? 0, floor?.size ?? 1, floor?.light?.isReady() ? 1 : 0);
    if (floor) {
      uniformBuffer.setTexture(FLOOR_SAMPLER, floor.texture);
      uniformBuffer.setTexture(LIGHT_SAMPLER, floor.light?.isReady() ? floor.light : floor.texture);
    }
    this.mix.forEach((texture, i) => uniformBuffer.setTexture(`groundMix${i}`, texture));
    this.layers.forEach((texture, i) => uniformBuffer.setTexture(`groundLayer${i}`, texture));
  }

  override getActiveTextures(activeTextures: BaseTexture[]) {
    activeTextures.push(...this.mix, ...this.layers);
    if (this.floor) activeTextures.push(this.floor.texture);
    if (this.floor?.light) activeTextures.push(this.floor.light);
  }

  override hasTexture(texture: BaseTexture): boolean {
    return this.floor?.texture === texture || this.floor?.light === texture || (this.mix as BaseTexture[]).includes(texture) || (this.layers as BaseTexture[]).includes(texture);
  }

  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `${SAMPLERS.map((name) => `uniform sampler2D ${name};`).join("\n")}\n#ifdef ARENA_FLOOR\nuniform sampler2D ${FLOOR_SAMPLER};\nuniform sampler2D ${LIGHT_SAMPLER};\n#endif`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: FRAGMENT_CODE,
      CUSTOM_FRAGMENT_BEFORE_FOG: SHADOW_CODE,
    };
  }

  override dispose(forceDisposeTextures?: boolean) {
    if (forceDisposeTextures) for (const texture of [...this.mix, ...this.layers]) texture.dispose();
    if (forceDisposeTextures) {
      this.floor?.texture.dispose();
      this.floor?.light?.dispose();
    }
  }
}

// Matériau du sol peint : « layers » (identifiants des couches) et poids (mix) de GroundPaintGrid, pour une carte carrée
// de « size » m centrée sur l'origine.
export class GroundPaintMaterial {
  readonly material: StandardMaterial;
  private plugin: GroundPaintPlugin;

  constructor(scene: Scene, size: number, side: number, layers: string[], mix: [Uint8Array, Uint8Array]) {
    const known = layers.map((id) => {
      const texture = GROUND_PAINT_TEXTURES[id];
      if (!texture) throw new Error(`couche de sol inconnue : ${id}`);
      return texture;
    });
    this.material = new StandardMaterial("ground-paint", scene);
    this.material.specularColor = Color3.Black();
    this.plugin = new GroundPaintPlugin(this.material);
    this.plugin.tiles = known.map((t) => t.tile);
    this.plugin.half = size / 2;
    this.plugin.size = size;
    this.plugin.mix = mix.map((data, i) => {
      const texture = RawTexture.CreateRGBATexture(data, side, side, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
      texture.name = `ground-paint-mix-${i}`;
      texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
      return texture;
    });
    this.plugin.layers = known.map((t) => new Texture(assetUrl(`models/ground/${t.file}`), scene));
  }

  // Light of the two halves of a sky arena (see halfLight.ts): the object is kept and read at each frame.
  setHalfGrade(grade: HalfGrade) {
    this.plugin.grade = grade;
  }

  // Poids modifiés : les textures de mélange sont renvoyées à la carte graphique.
  updateMix(mix: [Uint8Array, Uint8Array]) {
    this.plugin.mix.forEach((texture, i) => texture.update(mix[i]));
  }

  // Cercle du pinceau (rayon 0 : caché) et épaisseur de son trait (m).
  setBrush(x: number, z: number, radius: number, width: number) {
    this.plugin.brush.x = x;
    this.plugin.brush.z = z;
    this.plugin.brush.radius = radius;
    this.plugin.brush.width = width;
  }

  // Zones de contrôle et teinte de chacune (camp qui la tient).
  setZones(zones: GroundZones) {
    this.plugin.zones = zones;
  }

  // Platform of a sky arena: the ground stops at this stadium (see the plugin's clip); null: the whole ground.
  setClip(clip: { ux: number; uz: number; radius: number; stretch: number } | null) {
    this.plugin.clip = clip ? [clip.ux, clip.uz, clip.radius, clip.stretch] : [0, 1, 0, 0];
  }

  // Gates of the sky arena raised by this much (m): their shadow follows them.
  setGatesRise(rise: number) {
    this.plugin.gateSlide = rise * GATE_SHADOW_SLIDE;
  }

  // Floor of the sky arena (see arenaFloor.ts), walls `walls` m from the middle line of a stadium stretched by `stretch`;
  // null: none. baked: under the light worked out for its fixed decor (see arenaLight.ts).
  setFloor(shape: { walls: number; stretch: number; baked: boolean } | null) {
    const known = this.plugin.floor;
    if (!shape) {
      this.plugin.floor = null;
      known?.texture.dispose();
      known?.light?.dispose();
      if (known) this.plugin.markAllDefinesAsDirty();
      return;
    }
    const { walls, stretch, baked } = shape;
    const scene = this.material.getScene();
    // (Not turned over: its first row is the far end of the half of Dusk, as in the shader.)
    const light = known?.light ?? (baked ? new Texture(ARENA_LIGHT_URL, scene, true, false) : null);
    if (light) light.wrapU = light.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.plugin.floor = { texture: known?.texture ?? createArenaFloor(scene), light, walls, stretch, size: FLOOR_SIZE };
    if (!known) this.plugin.markAllDefinesAsDirty();
  }

  // Pit of a trapdoor: no ground over this rectangle (its length along (ux, uz)); null: none.
  setHole(hole: { x: number; z: number; length: number; width: number; ux: number; uz: number } | null) {
    this.plugin.hole = hole ? [hole.x, hole.z, hole.length / 2, hole.width / 2, hole.ux, hole.uz] : [0, 0, 0, 0, 1, 0];
  }

  // Lampes qui éclairent le sol (au plus GROUND_LAMPS : les premières de la liste).
  setLamps(lamps: GroundLamp[]) {
    this.plugin.lamps.fill(0);
    this.plugin.lampColors.fill(0);
    lamps.slice(0, GROUND_LAMPS).forEach((lamp, i) => {
      this.plugin.lamps.set([lamp.x, lamp.z, lamp.radius, lamp.intensity], i * 4);
      this.plugin.lampColors.set([lamp.color.r, lamp.color.g, lamp.color.b, 1], i * 4);
    });
  }

  dispose() {
    this.material.dispose(false, true);
  }
}
