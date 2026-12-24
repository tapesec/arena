import { Effect } from "@babylonjs/core/Materials/effect";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { spellTint } from "./ladleGesture";
import { glowMaterialOf, stepLit, type FireTint, type WornFire } from "./wornFlames";

// The moon the Shadow Priest carries on its back, held by a leather strap (decided on 2026-12-24): its spells come out of
// it, not out of its hands. While one is cast, the moon takes the color of the spell, swells and brightens; as it leaves,
// the moon flashes. What it sends to the sky, and what falls back: see moonFx.ts. Flat tones like the rest
// (direction-artistique-sorts.md): a pale face, darker seas and craters, a colored edge.
export interface BackMoonDef {
  bone: string;
  // Its middle, in the model's own space at rest, and its radius (meters of the model).
  at: [number, number, number];
  radius: number;
  // How far the strap leans from level, across the back (radians).
  strap: number;
  // Its colors while no spell is cast.
  tint: FireTint;
}

const tint = (color: string, deep: string, light: [number, number, number]): FireTint => ({ color: Color3.FromHexString(color), tip: Color3.FromHexString(deep), light: new Color3(...light) });

// By full model (key of CUSTOM_MODELS).
export const BACK_MOONS: Record<string, BackMoonDef> = {
  Ombre_Pretre_Lune: { bone: "spine_03", at: [-0.2, 1.41, -0.64], radius: 0.44, strap: -0.5, tint: tint("#a8f0dc", "#4fae9d", [0.6, 1, 0.88]) },
};

Effect.ShadersStore.backMoonVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
varying vec3 vOn;
varying float vFacing;
void main() {
  vec4 at = world * vec4(position, 1.0);
  vOn = normalize(position);
  vFacing = abs(dot(normalize(mat3(world) * normal), normalize(cameraPosition - at.xyz)));
  gl_Position = viewProjection * at;
}`;

// Its seas and craters: round patches at set places (direction, size as the cosine of its half angle).
Effect.ShadersStore.backMoonFragmentShader = `
precision highp float;
varying vec3 vOn;
varying float vFacing;
uniform vec3 color;
uniform vec3 deep;
uniform float power;
float patchAt(vec3 way, float size) {
  return smoothstep(size - 0.006, size + 0.006, dot(vOn, normalize(way)));
}
float rimAt(vec3 way, float size) {
  float d = dot(vOn, normalize(way));
  return smoothstep(size - 0.022, size - 0.012, d) * (1.0 - smoothstep(size - 0.004, size + 0.004, d));
}
void main() {
  float seas = 0.0;
  seas = max(seas, patchAt(vec3(0.5, 0.6, 0.6), 0.9));
  seas = max(seas, patchAt(vec3(0.15, 0.8, 0.5), 0.94));
  seas = max(seas, patchAt(vec3(-0.7, 0.3, 0.6), 0.93));
  seas = max(seas, patchAt(vec3(-0.6, 0.7, -0.3), 0.9));
  seas = max(seas, patchAt(vec3(-0.25, 0.75, -0.6), 0.94));
  seas = max(seas, patchAt(vec3(0.7, 0.5, -0.5), 0.92));
  seas = max(seas, patchAt(vec3(0.3, -0.3, -0.9), 0.9));
  seas = max(seas, patchAt(vec3(-0.5, -0.5, 0.7), 0.92));
  float pits = 0.0, rims = 0.0;
  vec3 at; float size;
  at = vec3(0.0, 0.95, -0.1); size = 0.975; pits = max(pits, patchAt(at, size)); rims = max(rims, rimAt(at, size));
  at = vec3(-0.2, 0.55, 0.8); size = 0.98; pits = max(pits, patchAt(at, size)); rims = max(rims, rimAt(at, size));
  at = vec3(0.85, 0.35, 0.2); size = 0.982; pits = max(pits, patchAt(at, size)); rims = max(rims, rimAt(at, size));
  at = vec3(0.3, 0.6, -0.75); size = 0.978; pits = max(pits, patchAt(at, size)); rims = max(rims, rimAt(at, size));
  at = vec3(-0.9, 0.4, 0.05); size = 0.98; pits = max(pits, patchAt(at, size)); rims = max(rims, rimAt(at, size));
  at = vec3(-0.45, 0.2, -0.85); size = 0.98; pits = max(pits, patchAt(at, size)); rims = max(rims, rimAt(at, size));
  // The spell brightens the whole of it, the seas last.
  float lit = clamp(power, 0.0, 1.0);
  vec3 pale = mix(color, vec3(1.0), 0.38 + 0.3 * lit);
  vec3 sea = mix(mix(deep, color, 0.55), color, lit * 0.6);
  vec3 tone = mix(pale, sea, seas);
  tone = mix(tone, mix(deep, color, 0.3 + 0.4 * lit), pits);
  tone = mix(tone, mix(color, vec3(1.0), 0.75), rims);
  // Flat steps towards its edge.
  if (vFacing < 0.5) tone = mix(tone, color, 0.45);
  if (vFacing < 0.27) tone = mix(deep, color, 0.35 + 0.4 * lit);
  gl_FragColor = vec4(tone * (0.94 + 0.12 * lit), 1.0);
}`;

export interface BackMoon extends WornFire {
  // The parts lit and outlined with the character (the strap), and the moon itself.
  readonly strap: AbstractMesh;
  readonly ball: AbstractMesh;
  // Each frame: the spell being cast ("" for none) and how far it is (0 to 1); held: a spell is kept ready.
  update(ability: string, share: number, held: string): void;
  // A spell leaves it.
  release(ability: string): void;
  // Where it is now, and its top, where the spells leave from.
  position(out: Vector3): Vector3;
  top(out: Vector3): Vector3;
}

// How much it swells at the height of a cast, and as the spell leaves; seconds the flash lasts, and its color stays.
const SWELL = 0.1;
const BURST = 0.16;
const FLASH = 0.45;
const COLOR_STAYS = 0.7;
// How fast it takes a color, and brightens (per second).
const TINT_EASE = 9;
const POWER_EASE = 12;
// A spell kept ready (the next one quickened) leaves it this bright.
const HELD = 0.4;
// It turns slowly in its strap; faster as it fills (radians per second).
const TURN = 0.12;
const TURN_FULL = 1.6;
// Its halo: width in radii, strength by day and at night, and more as it fills.
const HALO = 3.4;
const HALO_DAY = 0.4;
const HALO_NIGHT = 0.8;
// Its light on the ground and the characters.
const LIGHT = { radius: 3.2, intensity: 0.5, more: 1.1 };
const STRAP_COLOR = Color3.FromHexString("#5b3a26").toLinearSpace();

// The character at rest, its world matrices up to date; root: the model's root.
export function mountBackMoon(scene: Scene, def: BackMoonDef, bone: TransformNode, root: TransformNode): BackMoon {
  const own = def.tint;
  const now: FireTint = { color: own.color.clone(), tip: own.tip.clone(), light: own.light.clone() };
  const anchor = new TransformNode("back-moon", scene);
  // Upright and turned as the character at rest, then rigid on the bone.
  anchor.parent = root;
  anchor.position.set(...def.at);
  anchor.computeWorldMatrix(true);
  anchor.setParent(bone);

  const material = new ShaderMaterial("back-moon", scene, "backMoon", { attributes: ["position", "normal"], uniforms: ["world", "viewProjection", "cameraPosition", "color", "deep", "power"] });
  const ball = CreateSphere("back-moon", { diameter: def.radius * 2, segments: 20 }, scene);
  ball.material = material;
  ball.parent = anchor;
  ball.rotationQuaternion = Quaternion.Identity();
  const strapMaterial = new PBRMaterial("back-moon-strap", scene);
  strapMaterial.albedoColor = STRAP_COLOR;
  strapMaterial.metallic = 0;
  strapMaterial.roughness = 0.9;
  strapMaterial.backFaceCulling = false;
  // A band around it, a little proud of the moon.
  const strap = CreateCylinder("back-moon-strap", { height: def.radius * 0.3, diameter: def.radius * 2.07, tessellation: 40, cap: Mesh.NO_CAP }, scene);
  strap.material = strapMaterial;
  strap.parent = anchor;
  strap.rotation.z = def.strap;
  for (const mesh of [ball, strap]) mesh.isPickable = false;
  // It turns around the strap's own axis.
  const axis = new Vector3(-Math.sin(def.strap), Math.cos(def.strap), 0);

  const glow = glowMaterialOf(scene, now.color, "itemGlow");
  glow.setFloat("inner", 2 / HALO);
  const halo = CreatePlane("back-moon-halo", { size: 1 }, scene);
  halo.material = glow;
  halo.isPickable = false;
  halo.billboardMode = Mesh.BILLBOARDMODE_ALL;

  let goal = own;
  let wanted = 0;
  let power = 0;
  let flash = 0;
  let stays = 0;
  let angle = 0;
  let night = 0;
  let lit = true;
  let alight = 1;
  let told = false;
  let shown = false;
  let disposed = false;
  const middle = new Vector3();
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    alight = stepLit(alight, lit, dt);
    flash = Math.max(0, flash - dt / FLASH);
    stays = Math.max(0, stays - dt);
    const toward = wanted > 0 || stays > 0 ? goal : own;
    const k = 1 - Math.exp(-TINT_EASE * dt);
    for (const part of ["color", "tip", "light"] as const) Color3.LerpToRef(now[part], toward[part], k, now[part]);
    power += (wanted - power) * (1 - Math.exp(-POWER_EASE * dt));
    const full = Math.min(1.4, power + flash * flash);
    angle += (TURN + (TURN_FULL - TURN) * Math.min(1, full)) * dt;
    Quaternion.RotationAxisToRef(axis, angle, ball.rotationQuaternion!);
    // Dead: it goes dark.
    material.setColor3("color", now.color.scale(0.3 + 0.7 * alight));
    material.setColor3("deep", now.tip.scale(0.3 + 0.7 * alight));
    material.setFloat("power", full * alight);
    ball.scaling.setAll(1 + (SWELL * power * (0.94 + 0.06 * Math.sin(performance.now() / 60)) + BURST * flash * flash) * alight);
    // The strap gives with it: it would sink into the moon.
    strap.scaling.copyFrom(ball.scaling);
    shown = anchor.isEnabled() && root.isEnabled();
    halo.setEnabled(shown && alight > 0.01);
    if (!shown) return;
    anchor.computeWorldMatrix(true);
    middle.copyFrom(anchor.getAbsolutePosition());
    halo.position.copyFrom(middle);
    halo.scaling.setAll(HALO * def.radius * sizeOf() * (1 + 0.35 * full));
    glow.setColor3("color", now.color);
    glow.setFloat("strength", Math.min(1, (HALO_DAY + (HALO_NIGHT - HALO_DAY) * night) * (1 + 0.9 * full)) * alight);
  });
  // Meters of the world in one of the model.
  const scale = new Vector3();
  const sizeOf = () => {
    anchor.getWorldMatrix().decompose(scale);
    return Math.abs(scale.y);
  };
  const place = (out: Vector3) => {
    for (const node of [bone, anchor]) refresh(node);
    return out.copyFrom(anchor.getAbsolutePosition());
  };

  return {
    strap,
    ball,
    shadowCasters: [ball],
    update: (ability, share, held) => {
      if (ability) {
        goal = spellTint(ability);
        // Colored at once, then filling.
        wanted = 0.25 + 0.75 * Math.max(0, Math.min(1, share));
        stays = 0;
      } else if (held) {
        goal = spellTint(held);
        wanted = HELD;
      } else wanted = 0;
    },
    release: (ability) => {
      goal = spellTint(ability);
      flash = 1;
      stays = COLOR_STAYS;
    },
    position: place,
    top: (out) => {
      place(out);
      out.y += def.radius * sizeOf();
      return out;
    },
    setNight: (value) => {
      night = Math.max(0, Math.min(1, value));
    },
    setLit: (value) => {
      if (!told) alight = value ? 1 : 0;
      told = true;
      lit = value;
    },
    lights: (out) => {
      if (!shown || alight <= 0.01) return;
      const full = Math.min(1.4, power + flash * flash);
      out.push({ x: middle.x, y: middle.y, z: middle.z, radius: LIGHT.radius, intensity: (LIGHT.intensity + LIGHT.more * full) * alight, color: now.light });
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      observer.remove();
      halo.dispose();
      glow.dispose();
      ball.dispose();
      strap.dispose();
      anchor.dispose();
      material.dispose();
      strapMaterial.dispose();
    },
  };
}

// World matrices up to date from the top of the chain (see refreshChain in shotGesture.ts).
function refresh(node: TransformNode) {
  const parent = node.parent as TransformNode | null;
  if (parent) refresh(parent);
  node.computeWorldMatrix(true);
}
