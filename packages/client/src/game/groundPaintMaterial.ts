import type { Engine } from "@babylonjs/core/Engines/engine";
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
if (groundBrush.z > 0.0) {
  // Trait d'au moins 1,5 pixel, quelle que soit la distance de la caméra.
  float gpDistance = distance(vPositionW.xz, groundBrush.xy);
  float gpRing = 1.0 - smoothstep(0.0, max(groundBrush.w, 1.5 * fwidth(gpDistance)), abs(gpDistance - groundBrush.z));
  baseColor.rgb = mix(baseColor.rgb, vec3(1.0), gpRing * 0.85);
}
`;

class GroundPaintPlugin extends MaterialPluginBase {
  // Moitié et côté de la carte (m) ; cercle du pinceau : centre (x, z), rayon (0 : caché), épaisseur du trait.
  half = 0;
  size = 1;
  brush = { x: 0, z: 0, radius: 0, width: 0.1 };
  mix: RawTexture[] = [];
  layers: Texture[] = [];
  // Taille d'une répétition de chaque couche (m).
  tiles: number[] = [];

  constructor(material: StandardMaterial) {
    super(material, "GroundPaint", 250, undefined, true, true);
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
      ],
      fragment: "uniform vec4 groundPaintInfo;\nuniform vec4 groundBrush;\nuniform vec4 groundTiles0;\nuniform vec4 groundTiles1;",
    };
  }

  override getSamplers(samplers: string[]) {
    samplers.push(...SAMPLERS);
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
    this.mix.forEach((texture, i) => uniformBuffer.setTexture(`groundMix${i}`, texture));
    this.layers.forEach((texture, i) => uniformBuffer.setTexture(`groundLayer${i}`, texture));
  }

  override getActiveTextures(activeTextures: BaseTexture[]) {
    activeTextures.push(...this.mix, ...this.layers);
  }

  override hasTexture(texture: BaseTexture): boolean {
    return (this.mix as BaseTexture[]).includes(texture) || (this.layers as BaseTexture[]).includes(texture);
  }

  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: SAMPLERS.map((name) => `uniform sampler2D ${name};`).join("\n"),
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: FRAGMENT_CODE,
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

  // Cercle du pinceau (rayon 0 : caché).
  setBrush(x: number, z: number, radius: number) {
    this.plugin.brush.x = x;
    this.plugin.brush.z = z;
    this.plugin.brush.radius = radius;
    this.plugin.brush.width = 0.06 + radius * 0.015;
  }

  dispose() {
    this.material.dispose(false, true);
  }
}
