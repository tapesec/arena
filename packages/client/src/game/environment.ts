import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Scene } from "@babylonjs/core/scene";
import { SkyMaterial } from "@babylonjs/materials/sky/skyMaterial";
import { applyLighting, GAME_LIGHTING } from "./gameLighting";

// Textures du sol (dans public/models/ground/).
export const GROUND_TEXTURES = { grass: "grass.webp", dirt: "dirt.webp", paving: "paving.webp" };

// Couleur de l'horizon : fond du ciel et brume au loin.
const HORIZON = new Color3(0.72, 0.82, 0.9);

export function createLights(scene: Scene): DirectionalLight {
  const sky = new HemisphericLight("hemi", Vector3.Up(), scene);
  const sun = new DirectionalLight("sun", Vector3.Down(), scene);
  applyLighting(sky, sun, GAME_LIGHTING);
  return sun;
}

// Ciel dégradé avec le soleil, et brume légère qui fond l'horizon.
export function createSky(scene: Scene) {
  scene.clearColor = Color4.FromColor3(HORIZON);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = HORIZON;
  scene.fogStart = 90;
  scene.fogEnd = 260;

  const material = new SkyMaterial("skyMaterial", scene);
  material.backFaceCulling = false;
  material.fogEnabled = false;
  material.luminance = 1;
  material.turbidity = 6;
  material.rayleigh = 1.6;
  material.useSunPosition = true;
  material.sunPosition = GAME_LIGHTING.sun.direction.scale(-100);
  const box = CreateBox("sky", { size: 1000 }, scene);
  box.material = material;
  box.infiniteDistance = true;
  box.isPickable = false;
  // Le ciel couvre tout l'écran : inutile d'effacer la couleur avant chaque image (la profondeur l'est toujours).
  scene.autoClear = false;
}


