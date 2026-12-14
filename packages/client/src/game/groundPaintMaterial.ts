import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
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
const CHANNELS = ["x", "y", "z", "w"];
const FRAGMENT_CODE = `
vec2 gpUV = (vPositionW.xz + groundPaintInfo.x) / groundPaintInfo.y;
vec4 gpW0 = texture2D(groundMix0, gpUV);
vec4 gpW1 = texture2D(groundMix1, gpUV);
vec3 gpColor = vec3(0.0);
${LAYER_SAMPLERS.map((name, i) => `gpColor += texture2D(${name}, vPositionW.xz / groundTiles${i >> 2}.${CHANNELS[i & 3]}).rgb * gpW${i >> 2}.${CHANNELS[i & 3]};`).join("\n")}
baseColor.rgb = gpColor / max(dot(gpW0, vec4(1.0)) + dot(gpW1, vec4(1.0)), 0.001);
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

// Same code in WGSL, for the WebGPU engine (trial behind ?webgpu, see game/engine.ts): uniforms live in "uniforms",
// varyings in "fragmentInputs", a texture "x" is read through its sampler "xSampler", and a swizzle cannot be assigned.
const FRAGMENT_CODE_WGSL = `
var gpXZ: vec2f = fragmentInputs.vPositionW.xz;
var gpUV: vec2f = (gpXZ + uniforms.groundPaintInfo.x) / uniforms.groundPaintInfo.y;
var gpW0: vec4f = textureSample(groundMix0, groundMix0Sampler, gpUV);
var gpW1: vec4f = textureSample(groundMix1, groundMix1Sampler, gpUV);
var gpColor: vec3f = vec3f(0.0);
${LAYER_SAMPLERS.map((name, i) => `gpColor += textureSample(${name}, ${name}Sampler, gpXZ / uniforms.groundTiles${i >> 2}.${CHANNELS[i & 3]}).rgb * gpW${i >> 2}.${CHANNELS[i & 3]};`).join("\n")}
gpColor = gpColor / max(dot(gpW0, vec4f(1.0)) + dot(gpW1, vec4f(1.0)), 0.001);
var gpS: f32 = dot(gpXZ - uniforms.zoneAxis.xy, uniforms.zoneAxis.zw);
var gpZ0: f32 = 1.0 - smoothstep(uniforms.zoneCuts.x - uniforms.zoneCuts.z, uniforms.zoneCuts.x + uniforms.zoneCuts.z, gpS);
var gpZ2: f32 = smoothstep(uniforms.zoneCuts.y - uniforms.zoneCuts.z, uniforms.zoneCuts.y + uniforms.zoneCuts.z, gpS);
gpColor *= uniforms.zoneTint0.rgb * gpZ0 + uniforms.zoneTint1.rgb * (1.0 - gpZ0 - gpZ2) + uniforms.zoneTint2.rgb * gpZ2;
if (uniforms.groundBrush.z > 0.0) {
  var gpRing: f32 = 1.0 - smoothstep(0.0, uniforms.groundBrush.w, abs(distance(gpXZ, uniforms.groundBrush.xy) - uniforms.groundBrush.z));
  gpColor = mix(gpColor, vec3f(1.0), gpRing * 0.85);
}
baseColor = vec4f(gpColor, baseColor.a);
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
const SHADOW_CODE = `
#ifdef SHADOWS
float gpSun = clamp(aggShadow * numLights - (numLights - 1.0), 0.0, 1.0);
color.rgb *= mix(${SHADOW_FLOOR.toFixed(2)}, 1.0, gpSun);
#endif
${"" /* Halos des lampes (lanternes, braseros) : de la lumière ajoutée au sol, en fondu jusqu'au rayon. */}
for (int gpI = 0; gpI < ${"GROUND_LAMPS"}; gpI++) {
  vec4 gpLamp = groundLamps[gpI];
  if (gpLamp.z <= 0.0) continue;
  float gpD = distance(vPositionW.xz, gpLamp.xy) / gpLamp.z;
  float gpGlow = max(0.0, 1.0 - gpD);
  color.rgb += groundLampColors[gpI].rgb * gpGlow * gpGlow * gpLamp.w;
}
`.replace("GROUND_LAMPS", String(GROUND_LAMPS));

const SHADOW_CODE_WGSL = `
#ifdef SHADOWS
var gpSun: f32 = clamp(aggShadow * numLights - (numLights - 1.0), 0.0, 1.0);
color = vec4f(color.rgb * mix(${SHADOW_FLOOR.toFixed(2)}, 1.0, gpSun), color.a);
#endif
for (var gpI: i32 = 0; gpI < ${GROUND_LAMPS}; gpI++) {
  var gpLamp: vec4f = uniforms.groundLamps[gpI];
  if (gpLamp.z > 0.0) {
    var gpGlow: f32 = max(0.0, 1.0 - distance(fragmentInputs.vPositionW.xz, gpLamp.xy) / gpLamp.z);
    color = vec4f(color.rgb + uniforms.groundLampColors[gpI].rgb * gpGlow * gpGlow * gpLamp.w, color.a);
  }
}
`;
const WGSL = 1;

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

  constructor(material: StandardMaterial) {
    super(material, "GroundPaint", 250, undefined, true, true);
  }

  override getClassName() {
    return "GroundPaintPlugin";
  }

  override isCompatible() {
    // GLSL (WebGL) and WGSL (WebGPU): see getCustomCode.
    return true;
  }

  override getUniforms(shaderLanguage = 0) {
    return {
      ubo: [
        { name: "groundPaintInfo", size: 4, type: "vec4" },
        { name: "groundBrush", size: 4, type: "vec4" },
        { name: "groundTiles0", size: 4, type: "vec4" },
        { name: "groundTiles1", size: 4, type: "vec4" },
        { name: "groundLamps", size: 4, type: "vec4", arraySize: GROUND_LAMPS },
        { name: "groundLampColors", size: 4, type: "vec4", arraySize: GROUND_LAMPS },
        { name: "zoneAxis", size: 4, type: "vec4" },
        { name: "zoneCuts", size: 4, type: "vec4" },
        { name: "zoneTint0", size: 4, type: "vec4" },
        { name: "zoneTint1", size: 4, type: "vec4" },
        { name: "zoneTint2", size: 4, type: "vec4" },
      ],
      // WGSL: the declarations come from the list above.
      fragment: shaderLanguage === WGSL ? "" : `uniform vec4 groundPaintInfo;\nuniform vec4 groundBrush;\nuniform vec4 groundTiles0;\nuniform vec4 groundTiles1;\nuniform vec4 groundLamps[${GROUND_LAMPS}];\nuniform vec4 groundLampColors[${GROUND_LAMPS}];\nuniform vec4 zoneAxis;\nuniform vec4 zoneCuts;\nuniform vec4 zoneTint0;\nuniform vec4 zoneTint1;\nuniform vec4 zoneTint2;`,
    };
  }

  override getSamplers(samplers: string[]) {
    samplers.push(...SAMPLERS);
  }

  override isReadyForSubMesh(): boolean {
    return [...this.mix, ...this.layers].every((texture) => texture.isReady());
  }

  override bindForSubMesh(uniformBuffer: UniformBuffer, _scene: Scene, _engine: AbstractEngine) {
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
    z.tints.forEach((t, i) => uniformBuffer.updateFloat4(`zoneTint${i}`, t[0], t[1], t[2], 1));
    this.mix.forEach((texture, i) => uniformBuffer.setTexture(`groundMix${i}`, texture));
    this.layers.forEach((texture, i) => uniformBuffer.setTexture(`groundLayer${i}`, texture));
  }

  override getActiveTextures(activeTextures: BaseTexture[]) {
    activeTextures.push(...this.mix, ...this.layers);
  }

  override hasTexture(texture: BaseTexture): boolean {
    return (this.mix as BaseTexture[]).includes(texture) || (this.layers as BaseTexture[]).includes(texture);
  }

  override getCustomCode(shaderType: string, shaderLanguage = 0): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    if (shaderLanguage === WGSL) {
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: SAMPLERS.map((name) => `var ${name}Sampler: sampler;\nvar ${name}: texture_2d<f32>;`).join("\n"),
        CUSTOM_FRAGMENT_UPDATE_DIFFUSE: FRAGMENT_CODE_WGSL,
        CUSTOM_FRAGMENT_BEFORE_FOG: SHADOW_CODE_WGSL,
      };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: SAMPLERS.map((name) => `uniform sampler2D ${name};`).join("\n"),
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: FRAGMENT_CODE,
      CUSTOM_FRAGMENT_BEFORE_FOG: SHADOW_CODE,
    };
  }

  override dispose(forceDisposeTextures?: boolean) {
    if (forceDisposeTextures) for (const texture of [...this.mix, ...this.layers]) texture.dispose();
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
