import { Constants } from "@babylonjs/core/Engines/constants";
import { Layer } from "@babylonjs/core/Layers/layer";
import { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector2 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { BlurPostProcess } from "@babylonjs/core/PostProcesses/blurPostProcess";
import type { Scene } from "@babylonjs/core/scene";

// The spells glow, and they alone (2026-12-26, see arenaGlow.ts): their pieces are drawn a second time in a small
// picture of their own, blurred, then laid over the game (even where a character stands in front of the spell). Unlike
// a bloom over the whole picture, the sand they light never burns out, and the picture of the game itself goes through
// no filter. Nothing is drawn while no spell is under way.

// Height of that picture (pixels), whatever the screen: its cost stays the same on a dense one.
const HEIGHT = 270;
// Spread of the glow, in pixels of that picture, and its strength (1: as bright as the blurred spells; chosen by playing).
const SPREAD = 32;
const STRENGTH = 0.8;

// What spells are made of (and the star at the tip of the Dusk Blade's sabres), by the names of their materials; the flat shapes of SpellEffects share theirs ("fx") with the
// rings under the characters, so they go by the name of the mesh.
const MATERIALS = /^(bolt-(flame|halo|head|star|ribbon)|fireball|frost-nova|frost-bolt|fx-|melee-trail|blood|dawn|blade-moon-star)/;
const SHAPES = new Set(["projectile", "melee", "pulse", "slash", "beam", "bubblePop"]);
// The fire elementals, the frost of the Ice Wall, the Rift and the Guardian's shields stay for a long time: they would glow without
// end. So would the mark over dropped weapons, whose dark edges would be washed out.
const LASTING = /elementaire|iceWallFrost|guardShield|halo:garde|fx-drop|fx-riftGash/;

export function isSpellPiece(mesh: string, material: string): boolean {
  return material === "fx" ? SHAPES.has(mesh) : MATERIALS.test(material) && !LASTING.test(material);
}

export function startSpellGlow(scene: Scene): () => void {
  const engine = scene.getEngine();
  const size = () => ({ width: Math.max(1, Math.round((HEIGHT * engine.getRenderWidth()) / Math.max(1, engine.getRenderHeight()))), height: HEIGHT });
  const picture = new RenderTargetTexture("spell-glow", size(), scene, { generateMipMaps: false, generateDepthBuffer: true });
  picture.clearColor = new Color4(0, 0, 0, 0);
  picture.renderParticles = false;
  const pieces: AbstractMesh[] = [];
  // (Not its renderList: Babylon watches that one, and refreshes the lights of the whole scene at each change.)
  picture.getCustomRenderList = () => pieces;
  for (const direction of [new Vector2(1, 0), new Vector2(0, 1)]) {
    picture.addPostProcess(new BlurPostProcess("spell-glow-blur", direction, SPREAD, 1, null, Constants.TEXTURE_BILINEAR_SAMPLINGMODE, engine));
  }
  const layer = new Layer("spell-glow", null, scene, false, new Color4(STRENGTH, STRENGTH, STRENGTH, 1));
  layer.texture = picture;
  // Screen, not a sum: the nearer to white, the less it adds.
  layer.alphaBlendingMode = Constants.ALPHA_SCREENMODE;
  layer.isEnabled = false;

  const gather = scene.onAfterActiveMeshesEvaluationObservable.add(() => {
    const camera = scene.activeCamera;
    if (!camera) return;
    pieces.length = 0;
    const seen = scene.getActiveMeshes();
    for (let i = 0; i < seen.length; i++) {
      const mesh = seen.data[i];
      if (mesh.material && isSpellPiece(mesh.name, mesh.material.name)) pieces.push(mesh);
    }
    layer.isEnabled = pieces.length > 0;
    const targets = camera.customRenderTargets;
    const at = targets.indexOf(picture);
    if (pieces.length && at < 0) targets.push(picture);
    else if (!pieces.length && at >= 0) targets.splice(at, 1);
  });
  const resized = engine.onResizeObservable.add(() => picture.resize(size()));
  return () => {
    scene.onAfterActiveMeshesEvaluationObservable.remove(gather);
    engine.onResizeObservable.remove(resized);
    for (const camera of scene.cameras) {
      const at = camera.customRenderTargets.indexOf(picture);
      if (at >= 0) camera.customRenderTargets.splice(at, 1);
    }
    // (Takes the picture with it.)
    layer.dispose();
  };
}
