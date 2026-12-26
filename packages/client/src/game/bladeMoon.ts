import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { stepLit, type WornLight } from "./wornLights";

// The moon runs along the red blades of the Dusk Blade (2026-12-26): magic weapons, made of steel. A silver gleam slides
// from the guard to the tip, where it ends in a small star; behind it the magic wakes, red currents that climb the blade
// and die down. Now and then, one blade after the other, and at each blow. A second skin over the blade, added to it,
// and drawn only while something shows.

export interface BladeMoonDef {
  // Along the blade (+y of the item): its foot, above the guard, and its tip (the item's units).
  foot: number;
  tip: [number, number, number];
  // Middle of the blade across (x) at a height: straight up to `from`, then curved; and half its width.
  straight: number;
  from: number;
  curve: number;
  half: number;
}

// By item (id of the editor's catalog).
export const BLADE_MOONS: Record<string, BladeMoonDef> = {
  "TwilightRift/Sabre_Ombre": { foot: 0.2, tip: [-0.17, 1.25, 0], straight: 0.003, from: 0.5, curve: -0.3, half: 0.034 },
};

// Seconds from the guard to the tip, at rest and in a blow; how long the magic takes to die down; between two gleams.
const RUN = 0.6;
const RUN_BLOW = 0.28;
const WAKE = 1.3;
const EVERY = 3.6;
// The left blade gleams this much after the right one (s).
const LEFT_LATER = 0.45;
// A blow: the blade turns faster than this (radians per second), not twice within REST (s).
const BLOW = 11;
const REST = 0.8;
// Strength in the sun, and at full night.
const DAY = 0.55;
const NIGHT = 1;
// The star at the tip: its width (m) and how long it lasts (s).
const STAR = { size: 0.6, time: 0.28 };

// Drawn this much nearer to the camera (m), at the same place on the screen: the dark outline of the characters fills
// the depth buffer with a shell around the blade (1.4 cm, more when hovered), which hid the gleam.
const NEARER = 0.06;

Effect.ShadersStore.bladeMoonVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
varying vec3 vAt;
varying float vFacing;
void main() {
  vec4 at = world * vec4(position, 1.0);
  vAt = position;
  vec3 toCamera = normalize(cameraPosition - at.xyz);
  vFacing = abs(dot(normalize(mat3(world) * normal), toCamera));
  gl_Position = viewProjection * vec4(at.xyz + toCamera * ${NEARER}, 1.0);
}`;

// age: seconds since the gleam left the guard; shape: foot, length, half width; bend: middle, start and amount of the curve.
Effect.ShadersStore.bladeMoonFragmentShader = `
precision highp float;
varying vec3 vAt;
varying float vFacing;
uniform float age;
uniform float run;
uniform float strength;
uniform vec3 shape;
uniform vec3 bend;
void main() {
  float along = (vAt.y - shape.x) / shape.y;
  if (along < 0.0) discard;
  float above = max(vAt.y - bend.y, 0.0);
  // -1 on the back of the blade, 1 on its cutting edge.
  float across = (vAt.x - bend.x - bend.z * above * above) / shape.z;
  // The gleam leans, as a reflection does on a curved blade.
  float gap = along - (age / run * 1.2 - 0.1) + across * 0.03;
  float edge = smoothstep(-0.6, 0.9, across);
  float gleam = exp(-gap * gap * 260.0) * (0.55 + 0.45 * edge) + exp(-gap * gap * 40.0) * 0.35 * edge;
  gleam *= 0.7 + 0.3 * vFacing;
  // Behind it, the magic: currents that climb, hottest just after it passed.
  float since = age - (along + 0.1) / 1.2 * run;
  float wake = since > 0.0 ? exp(-since * 2.6) * (1.0 - smoothstep(${(WAKE * 0.6).toFixed(2)}, ${WAKE.toFixed(2)}, since)) : 0.0;
  float current = sin(along * 26.0 - age * 11.0 + across * 1.8) * 0.5 + sin(along * 43.0 - age * 17.0 - across * 2.6) * 0.5;
  wake *= 0.45 + 0.55 * smoothstep(-0.1, 0.7, current);
  vec3 tone = vec3(0.86, 0.92, 1.0) * gleam + vec3(1.0, 0.5, 0.42) * wake * 1.25;
  gl_FragColor = vec4(tone * strength, 1.0);
}`;

Effect.ShadersStore.bladeStarVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec2 vUV;
void main() {
  vUV = uv * 2.0 - 1.0;
  gl_Position = viewProjection * world * vec4(position, 1.0);
}`;

Effect.ShadersStore.bladeStarFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform float strength;
void main() {
  vec2 p = abs(vUV);
  float away = max(1.0 - length(p), 0.0);
  float rays = away * away * (0.02 / (p.x + 0.02) + 0.02 / (p.y + 0.02));
  float heart = pow(away, 6.0);
  gl_FragColor = vec4((vec3(0.86, 0.92, 1.0) * (rays + heart) + vec3(1.0, 0.25, 0.4) * pow(away, 3.0) * 0.35) * strength, 1.0);
}`;

function added(material: ShaderMaterial): ShaderMaterial {
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  return material;
}

// Makes a blade gleam (carrier: its attachment node, +y along the blade, its meshes already under it; body: turned as
// the character).
export function mountBladeMoon(scene: Scene, def: BladeMoonDef, carrier: TransformNode, body: TransformNode, left: boolean): WornLight {
  const uniforms = ["world", "viewProjection", "cameraPosition", "age", "run", "strength", "shape", "bend"];
  const material = added(new ShaderMaterial("blade-moon", scene, "bladeMoon", { attributes: ["position", "normal"], uniforms, needAlphaBlending: true }));
  const tip = Vector3.FromArray(def.tip);
  material.setVector3("shape", new Vector3(def.foot, tip.y - def.foot, def.half));
  material.setVector3("bend", new Vector3(def.straight, def.from, def.curve));
  const blades: AbstractMesh[] = carrier.getChildMeshes(false);
  const skins = blades.flatMap((blade) => {
    if (!(blade instanceof Mesh) || !blade.geometry) return [];
    const skin = new Mesh("blade-moon", scene);
    blade.geometry.applyToMesh(skin);
    skin.parent = blade;
    skin.material = material;
    skin.isPickable = false;
    skin.isVisible = false;
    return [skin];
  });
  const starMaterial = added(new ShaderMaterial("blade-moon-star", scene, "bladeStar", { attributes: ["position", "uv"], uniforms: ["world", "viewProjection", "strength"], needAlphaBlending: true }));
  // (Not under the carrier: the trail of the blows measures the weapon by the meshes it finds there.)
  const star = CreatePlane("blade-moon-star", { size: 1 }, scene);
  star.material = starMaterial;
  star.isPickable = false;
  star.billboardMode = Mesh.BILLBOARDMODE_ALL;
  star.setEnabled(false);

  let night = 0;
  let lit = true;
  let glow = 1;
  let age = Infinity;
  let run = RUN;
  const later = left ? LEFT_LATER : 0;
  let next = 1 + later;
  let sinceBlow = Infinity;
  const hand = carrier.parent;
  const toBody = new Matrix();
  const pointing = new Vector3();
  const before = new Vector3();
  // (After a blow, which both blades may have given together, the left one waits again.)
  const gleam = (duration: number, wait: number) => {
    age = 0;
    run = duration;
    next = wait;
  };
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    glow = stepLit(glow, lit, dt);
    age += dt;
    next -= dt;
    sinceBlow += dt;
    const held = skins.length > 0 && carrier.isEnabled() && glow > 0;
    // (Hidden or knocked out of the hand, its turns are not blows, nor is its coming back.)
    if (!held || carrier.parent !== hand) before.setAll(0);
    else if (dt > 0) {
      // Seen from the body: the character turning around is no blow.
      const world = carrier.computeWorldMatrix(true);
      body.computeWorldMatrix(true).invertToRef(toBody);
      Vector3.TransformNormalToRef(Vector3.UpReadOnly, world, pointing);
      Vector3.TransformNormalToRef(pointing, toBody, pointing);
      pointing.normalize();
      const turned = before.lengthSquared() ? Math.acos(Math.min(1, Math.max(-1, Vector3.Dot(pointing, before)))) : 0;
      before.copyFrom(pointing);
      // (A longer image than dt can tell would pass for a blow.)
      if (dt < 0.1 && turned / dt > BLOW && sinceBlow > REST) {
        sinceBlow = 0;
        gleam(RUN_BLOW, EVERY + later);
      }
    }
    if (held && next <= 0) gleam(RUN, EVERY);
    const shown = held && age < run + WAKE;
    // (As see-through as its blade, when the character fades.)
    const strength = shown ? glow * (DAY + (NIGHT - DAY) * night) * blades[0].visibility : 0;
    for (const skin of skins) skin.isVisible = strength > 0 && blades[0].isVisible;
    const twinkle = (age - run * 0.92) / STAR.time;
    const twinkling = strength > 0 && blades[0].isVisible && twinkle > 0 && twinkle < 1;
    star.setEnabled(twinkling);
    if (!shown) return;
    material.setFloat("age", age);
    material.setFloat("run", run);
    material.setFloat("strength", strength);
    if (!twinkling) return;
    Vector3.TransformCoordinatesToRef(tip, carrier.getWorldMatrix(), star.position);
    const swell = Math.sin(twinkle * Math.PI);
    star.scaling.setAll(STAR.size * (0.4 + 0.6 * swell));
    starMaterial.setFloat("strength", strength * swell);
  });
  return {
    setNight: (value) => {
      night = value;
    },
    setLit: (value) => {
      lit = value;
    },
    dispose: () => {
      observer.remove();
      for (const skin of skins) skin.dispose();
      star.dispose();
      material.dispose();
      starMaterial.dispose();
    },
  };
}
