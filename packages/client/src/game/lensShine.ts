import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { stepLit, type WornLight } from "./wornLights";

// The glasses of Zahra, the Mirage, are made of glass (the designer, 2026-12-31: painted on her, they looked dull). On each lens,
// the sky at the top of its rim and two slanted gleams that slide as her head or the camera turns; now and then, a small
// star on the one that faces the camera, seen from the camera of the game too.

export interface LensDef {
  // Middle of each lens in the space of the bone of the head (m; found on the model), facing its +z, and their radius.
  at: [number, number, number][];
  radius: number;
}

// By model.
export const LENSES: Record<string, LensDef> = {
  Aube_Tireur: { at: [[-0.0485, 0.0075, 0.136], [0.046, 0.009, 0.136]], radius: 0.027 },
};

// Drawn this much nearer to the camera (m), at the same place on the screen: out of the shell of the dark outline (see bladeMoon.ts).
const NEARER = 0.06;
// The star: its width (m), how long it lasts, and how often it comes (s, and up to as much again).
const STAR = { size: 0.36, time: 0.42, every: 2.6, more: 2.4 };
// How much a lens must face the camera to have one (cosine).
const FACING = 0.2;

Effect.ShadersStore.lensShineVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
varying vec2 vAt;
varying vec3 vLook;
void main() {
  vAt = uv * 2.0 - 1.0;
  vec4 at = world * vec4(position, 1.0);
  vec3 toCamera = normalize(cameraPosition - at.xyz);
  // The camera, seen from the lens.
  vLook = vec3(dot(normalize(world[0].xyz), toCamera), dot(normalize(world[1].xyz), toCamera), dot(normalize(world[2].xyz), toCamera));
  gl_Position = viewProjection * vec4(at.xyz + toCamera * ${NEARER}, 1.0);
}`;

Effect.ShadersStore.lensShineFragmentShader = `
precision highp float;
varying vec2 vAt;
varying vec3 vLook;
uniform float strength;
float band(float at, float middle, float width) {
  return 1.0 - smoothstep(width * 0.75, width, abs(at - middle));
}
void main() {
  float away = length(vAt);
  if (away > 1.0 || vLook.z < 0.0) discard;
  float inside = 1.0 - smoothstep(0.86, 1.0, away);
  // Two gleams, a wide one and a thin one, that slide twice as fast as the look: there is always one on the lens.
  float along = dot(vAt, vec2(0.8, 0.6)) + (vLook.x - vLook.y) * 1.8;
  float turn = mod(along + 0.35, 2.0) - 1.0;
  float gleam = band(turn, 0.0, 0.26) * 0.85 + band(turn, 0.46, 0.09) * 0.7;
  // The sky, a crescent inside the rim, and what it throws back at the bottom.
  float hollow = length(vAt - vec2(0.0, -0.28));
  float sky = smoothstep(0.86, 1.12, hollow) * 0.7;
  float floorLight = smoothstep(0.95, 1.2, length(vAt - vec2(0.0, 0.3))) * 0.35;
  float shine = max(gleam * (0.75 + 0.25 * vAt.y), max(sky, floorLight));
  vec3 tone = mix(vec3(1.0, 0.86, 0.55), vec3(1.0, 0.99, 0.95), clamp(shine * 1.3, 0.0, 1.0));
  gl_FragColor = vec4(tone, shine * inside * strength);
}`;

Effect.ShadersStore.lensStarVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
varying vec2 vUV;
void main() {
  vUV = uv * 2.0 - 1.0;
  vec4 at = world * vec4(position, 1.0);
  gl_Position = viewProjection * vec4(at.xyz + normalize(cameraPosition - at.xyz) * 0.12, 1.0);
}`;

Effect.ShadersStore.lensStarFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform float strength;
void main() {
  vec2 p = abs(vUV);
  float away = max(1.0 - length(p), 0.0);
  float rays = away * away * (0.02 / (p.x + 0.02) + 0.02 / (p.y + 0.02));
  gl_FragColor = vec4((vec3(1.0, 0.97, 0.88) * (rays + pow(away, 8.0) * 0.8) + vec3(1.0, 0.68, 0.25) * pow(away, 3.0) * 0.25) * strength, 1.0);
}`;

function glass(material: ShaderMaterial, alphaMode: number): ShaderMaterial {
  material.alphaMode = alphaMode;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  return material;
}

export function mountLensShine(scene: Scene, def: LensDef, head: TransformNode): WornLight {
  const uniforms = ["world", "viewProjection", "cameraPosition", "strength"];
  const material = glass(new ShaderMaterial("lens-shine", scene, "lensShine", { attributes: ["position", "uv"], uniforms, needAlphaBlending: true }), Constants.ALPHA_COMBINE);
  const lenses = def.at.map((at) => {
    const lens = CreatePlane("lens-shine", { size: 2 * def.radius }, scene);
    lens.parent = head;
    lens.position.set(...at);
    lens.material = material;
    lens.isPickable = false;
    return lens;
  });
  const starMaterial = glass(new ShaderMaterial("lens-star", scene, "lensStar", { attributes: ["position", "uv"], uniforms, needAlphaBlending: true }), Constants.ALPHA_ADD);
  const star = CreatePlane("lens-star", { size: STAR.size }, scene);
  star.material = starMaterial;
  star.isPickable = false;
  star.billboardMode = Mesh.BILLBOARDMODE_ALL;
  star.setEnabled(false);

  // (As each is drawn: the camera may still move after the scene's observers.)
  for (const one of [material, starMaterial]) one.onBindObservable.add(() => one.getEffect().setVector3("cameraPosition", scene.activeCamera?.globalPosition ?? Vector3.ZeroReadOnly));

  let lit = true;
  let told = false;
  let glow = 1;
  let next = Math.random() * STAR.every;
  let age = Infinity;
  let on = lenses[0];
  const out = new Vector3();
  const toCamera = new Vector3();
  // How much a lens faces the camera.
  const facing = (lens: Mesh, camera: Vector3) => {
    refreshWorld(lens);
    camera.subtractToRef(lens.getAbsolutePosition(), toCamera).normalize();
    Vector3.TransformNormalToRef(Vector3.LeftHandedForwardReadOnly, lens.getWorldMatrix(), out);
    return Vector3.Dot(out.normalize(), toCamera);
  };
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    glow = stepLit(glow, lit, dt);
    material.setFloat("strength", glow);
    for (const lens of lenses) lens.isVisible = glow > 0;
    age += dt;
    next -= dt;
    const camera = scene.activeCamera?.globalPosition;
    const seen = !!camera && glow > 0 && head.isEnabled();
    if (seen && next <= 0) {
      const [best] = lenses.map((lens) => ({ lens, faces: facing(lens, camera) })).sort((a, b) => b.faces - a.faces);
      if (best.faces > FACING) {
        on = best.lens;
        age = 0;
        next = STAR.every + Math.random() * STAR.more;
      } else next = 0.2 + Math.random() * 0.4; // (Turned away: looked at again a little later.)
    }
    const shows = seen && age < STAR.time && facing(on, camera) > 0;
    star.setEnabled(shows);
    if (!shows) return;
    const swell = Math.sin((Math.PI * age) / STAR.time);
    star.position.copyFrom(on.getAbsolutePosition());
    star.scaling.setAll(0.5 + 0.5 * swell);
    starMaterial.setFloat("strength", swell * glow);
  });
  return {
    setLit: (value) => {
      // The first call sets it at once: a character built dead shows none.
      if (!told) glow = value ? 1 : 0;
      told = true;
      lit = value;
    },
    dispose: () => {
      observer.remove();
      for (const lens of lenses) lens.dispose();
      star.dispose();
      material.dispose();
      starMaterial.dispose();
    },
  };
}
