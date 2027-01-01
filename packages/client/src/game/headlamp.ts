import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { mountItemGlow, seenFromAbove, stepLit, type WornLight } from "./wornLights";

// The lamp on the helmet of Jabal, the Builder (the designer, 2026-12-31): its glass shines, a beam leaves it, and it lights
// the ground and the fighters before him, much more where it is dark.

// By model: the middle of its glass in the space of the bone of the head (m; found on the model).
export const HEADLAMPS: Record<string, [number, number, number]> = {
  Aube_Batisseur: [0.043, 0.169, 0.216],
};

const COLOR = Color3.FromHexString("#ffe3a3");
// The beam: its length (m), how wide it ends, how far below level it points (radians), its strength by day and at night.
const BEAM = { length: 3.4, width: 2.1, down: 0.5, day: 0.06, night: 0.75 };
// The light it throws: how far ahead of him, its reach (m), its height above his feet, its strength by day and at night.
const POOL = { ahead: 2.7, radius: 5.5, height: 1.1, day: 0.4, night: 1.45 };
// Dusk is already dark enough for a lamp: it is near its full strength long before the deep of the night.
const darkness = (night: number) => Math.pow(night, 0.55);
// How fast it follows him as he turns (a second).
const TURNS = 12;

Effect.ShadersStore.headlampBeamVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 eye;
varying float vAlong;
varying float vFacing;
void main() {
  // (The cone is one unit high, its tip at the lamp.)
  vAlong = 0.5 - position.y;
  vec4 at = world * vec4(position, 1.0);
  vFacing = abs(dot(normalize((world * vec4(normal, 0.0)).xyz), normalize(eye - at.xyz)));
  gl_Position = viewProjection * at;
}`;
Effect.ShadersStore.headlampBeamFragmentShader = `
precision highp float;
varying float vAlong;
varying float vFacing;
uniform vec3 color;
uniform float strength;
void main() {
  float a = pow(max(0.0, 1.0 - vAlong), 1.6) * smoothstep(0.0, 0.75, vFacing) * strength;
  gl_FragColor = vec4(color * a, a);
}`;

// head: the bone it is on; body: turned as the character, its feet at the origin.
export function mountHeadlamp(scene: Scene, at: [number, number, number], head: TransformNode, body: TransformNode): WornLight {
  const holder = new TransformNode("headlamp", scene);
  holder.parent = head;
  // (No dimmer over the glass itself, unlike a carved sun or moon: it must look lit.)
  const glass = mountItemGlow(scene, { at, radius: 0.004, size: 0.5, depth: 0.07, color: COLOR }, holder);

  const beam = CreateCylinder("headlamp-beam", { height: 1, diameterTop: 0.03, diameterBottom: 1, tessellation: 20, cap: 0 }, scene);
  const material = new ShaderMaterial("headlamp-beam", scene, "headlampBeam", {
    attributes: ["position", "normal"],
    uniforms: ["world", "viewProjection", "eye", "color", "strength"],
    needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_ADD;
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.setColor3("color", COLOR);
  // (As it is drawn: the camera may still move after the scene's observers.)
  material.onBindObservable.add(() => material.getEffect().setVector3("eye", scene.activeCamera?.globalPosition ?? Vector3.ZeroReadOnly));
  beam.material = material;
  beam.isPickable = false;
  beam.rotationQuaternion = new Quaternion();

  glass.tint(COLOR, 0.35);

  let lit = true;
  let told = false;
  let glow = 1;
  // How dark it is around him, as the lamp counts it (0 to 1).
  let dark = 0;
  let buried = false;
  let known = false;
  const lamp = new Vector3();
  const ahead = new Vector3();
  const now = new Vector3();
  const way = new Vector3();
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    glow = stepLit(glow, lit && !buried, dt);
    // Where he faces: his head sways too much as he runs.
    Vector3.TransformNormalToRef(Vector3.LeftHandedForwardReadOnly, refreshWorld(body), now);
    const size = now.length();
    now.y = 0;
    now.normalize();
    if (known) Vector3.LerpToRef(ahead, now, 1 - Math.exp(-TURNS * dt), ahead);
    else ahead.copyFrom(now);
    if (ahead.lengthSquared() < 1e-4) ahead.copyFrom(now);
    ahead.normalize();
    known = true;

    glass.position(lamp);
    const above = seenFromAbove(scene, lamp);
    // (No beam seen face to face, in the lobby: it would dazzle.)
    const strength = (BEAM.day + (BEAM.night - BEAM.day) * dark) * glow * above;
    beam.setEnabled(strength > 0.005 && holder.isEnabled());
    if (!beam.isEnabled()) return;
    material.setFloat("strength", strength);
    way.copyFrom(ahead).scaleInPlace(Math.cos(BEAM.down));
    way.y = -Math.sin(BEAM.down);
    // (Its tip is its top: it points down its own y.)
    Quaternion.FromUnitVectorsToRef(Vector3.DownReadOnly, way, beam.rotationQuaternion!);
    beam.scaling.set(BEAM.width * size, BEAM.length * size, BEAM.width * size);
    beam.position.copyFrom(way).scaleInPlace((BEAM.length * size) / 2).addInPlace(lamp);
  });
  return {
    setNight: (value) => {
      // (The dead are told day, all at once: it goes out as it was.)
      if (!lit) return;
      dark = darkness(Math.max(0, Math.min(1, value)));
      glass.setNight(value);
    },
    setBuried: (value) => {
      buried = value;
    },
    setLit: (value) => {
      // The first call sets it at once: a character built dead shows none.
      if (!told) glow = value ? 1 : 0;
      told = true;
      lit = value;
      glass.setLit(value);
    },
    lights: (out) => {
      if (glow <= 0 || !known || !holder.isEnabled()) return;
      const feet = body.getAbsolutePosition();
      const intensity = (POOL.day + (POOL.night - POOL.day) * dark) * glow;
      out.push({ x: feet.x + ahead.x * POOL.ahead, y: feet.y + POOL.height, z: feet.z + ahead.z * POOL.ahead, radius: POOL.radius, intensity, color: COLOR, worn: true });
    },
    dispose: () => {
      observer.remove();
      glass.dispose();
      beam.dispose();
      material.dispose();
      holder.dispose();
    },
  };
}
