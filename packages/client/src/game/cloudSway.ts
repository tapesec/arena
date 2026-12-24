import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { WornFire } from "./wornFlames";

// The clouds the people of the Clouds wear (hair, the old Priest's beard) are alive (2026-12-24): three bones of their
// own, one above the other (scripts/cloud-hair-bones.mjs), lag behind the moves like something light and swell slowly;
// inside, a soft light breathes, stronger at night, and a few glints twinkle on the puffs.
type Triple = readonly [number, number, number];
export interface CloudSwayDef {
  // Which way it goes from its foot: hair stands (1), a beard hangs (-1).
  up: 1 | -1;
  // How far its end leans at full run (radians), and how much it swells.
  lean: number;
  swell: number;
  // Its inner light by day and at night (share of its own colors).
  glow: { day: number; night: number };
  // The glints: the bone (1 to 3) and the place from it (meters, printed by the script), their color and size (meters).
  glints: readonly (readonly [number, ...Triple])[];
  color: string;
  size: number;
}

// By full model (key of CUSTOM_MODELS).
export const CLOUD_SWAYS: Record<string, CloudSwayDef> = {
  Nuee_Gardien: {
    up: 1,
    lean: 0.55,
    swell: 0.025,
    glow: { day: 0.1, night: 0.3 },
    glints: [[1, -0.39, 0.09, -0.17], [3, 0.34, 0.18, -0.08], [1, 0.03, 0.06, 0.42], [3, -0.11, 0.09, 0.09], [1, 0.29, 0.05, 0.04], [1, -0.3, 0.07, 0.21]],
    color: "#ffd98a",
    size: 0.11,
  },
  Nuee_Arcaniste: {
    up: 1,
    lean: 0.75,
    swell: 0.03,
    glow: { day: 0.12, night: 0.34 },
    glints: [[1, -0.28, 0.09, 0.09], [3, 0.02, 0.33, -0.05], [1, 0.31, 0.09, -0.04], [2, 0.05, 0.14, 0.19], [2, -0.22, 0.27, 0.01], [2, 0.15, 0.23, -0.07]],
    color: "#ffc4ee",
    size: 0.11,
  },
  // Its beard, over its knees: a short sway. The cloud behind its head is the mount's (see mount.ts).
  Nuee_Pretre: {
    up: -1,
    lean: 0.35,
    swell: 0.02,
    glow: { day: 0.08, night: 0.28 },
    glints: [[1, 0.17, -0.05, 0.06], [2, -0.1, -0.08, 0.12], [3, 0.08, -0.12, 0.12]],
    color: "#fff0c8",
    size: 0.08,
  },
};

const RUN = 5.5;
// Faster than a charge: a teleport, a new round.
const LEAP = 60;
// Each bone's own pace: stiffness (per second squared) and damping (per second); the end is the slowest, and overshoots.
const SPRINGS = [
  { stiffness: 90, damping: 11 },
  { stiffness: 55, damping: 6.5 },
  { stiffness: 38, damping: 4.2 },
];
// How much of the lean each bone adds.
const SHARES = [0.3, 0.35, 0.35];

Effect.ShadersStore.cloudGlintVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec2 uv2;
uniform mat4 world;
uniform mat4 view;
uniform mat4 projection;
uniform float time;
uniform float size;
varying vec2 vUV;
varying float vShine;
void main() {
  // uv2.x: its own moment. One shines at a time or two, for a third of its cycle.
  float turn = fract(time * 0.23 + uv2.x);
  vShine = turn < 0.34 ? sin(turn / 0.34 * 3.14159) : 0.0;
  vUV = uv * 2.0 - 1.0;
  vec4 at = view * world * vec4(position, 1.0);
  at.xy += vUV * size * (0.35 + 0.65 * vShine) * step(0.001, vShine);
  // In front of the puff it stands on.
  at.xyz *= 0.985;
  gl_Position = projection * at;
}`;
Effect.ShadersStore.cloudGlintFragmentShader = `
precision highp float;
uniform vec3 color;
uniform float strength;
varying vec2 vUV;
varying float vShine;
void main() {
  vec2 p = abs(vUV);
  // A star with four thin points around a soft heart.
  float star = max(0.0, 1.0 - (p.x + p.y + 14.0 * p.x * p.y));
  float heart = max(0.0, 1.0 - length(vUV) * 1.6);
  float a = (star * star + heart * heart * 0.5) * vShine * strength;
  gl_FragColor = vec4(mix(color, vec3(1.0), star * star) * a, 1.0);
}`;

// Moves the cloud of a character and lights it. parent: what the game moves (its speed is read from it).
export function mountCloudSway(scene: Scene, def: CloudSwayDef, nodes: ReadonlyMap<string, TransformNode>, body: readonly AbstractMesh[], parent: TransformNode): WornFire | null {
  const bones = [1, 2, 3].map((i) => nodes.get(`cloud_${i}`)).filter((bone): bone is TransformNode => !!bone);
  if (bones.length !== 3) return null;
  const chain = bones.map((bone) => {
    const rest = bone.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(bone.rotation);
    bone.rotationQuaternion = rest.clone();
    // Its own direction at rest, in its parent's frame.
    const along = Vector3.UpReadOnly.scale(def.up).applyRotationQuaternion(rest).normalize();
    return { bone, rest, along, lean: new Vector3(), speed: new Vector3() };
  });

  const glints = glintMesh(scene, def, bones);
  const own = [...new Set(body.map((mesh) => mesh.material))].filter((m) => !!m && "emissiveIntensity" in m && !!(m as { emissiveTexture?: unknown }).emissiveTexture) as unknown as { emissiveColor: Color3 }[];

  const last = new Vector3();
  const velocity = new Vector3();
  const [wanted, towards, turn, inverse] = [new Vector3(), new Vector3(), new Quaternion(), parent.getWorldMatrix().clone()];
  const phase = Math.random() * 20;
  let known = false;
  let time = phase;
  let night = 0;
  let lit = true;
  let casting = false;
  let told = false;
  // How much of its light shows: out when dead, stronger during a spell.
  let share = 1;
  const observer = scene.onBeforeRenderObservable.add(() => {
    // (Springs in short steps, but the speed over the real frame.)
    const frame = scene.getEngine().getDeltaTime() / 1000;
    const dt = Math.min(0.05, frame);
    if (!(dt > 0) || !parent.isEnabled() || bones[0].isDisposed()) {
      known = false;
      return;
    }
    time += dt;
    const at = parent.getAbsolutePosition();
    if (known) {
      at.subtractToRef(last, wanted).scaleInPlace(1 / frame);
      if (wanted.length() > LEAP) wanted.setAll(0);
      Vector3.LerpToRef(velocity, wanted, 1 - Math.exp(-14 * dt), velocity);
    }
    last.copyFrom(at);
    known = true;

    chain.forEach(({ bone, rest, along, lean, speed }, i) => {
      const spring = SPRINGS[i];
      // Behind the move, plus the air: slow, never twice the same.
      const air = (0.05 + 0.03 * i) * (lit ? 1 : 0.3);
      wanted.set(
        (-velocity.x / RUN) * def.lean + Math.sin(time * 1.1 + i * 0.9) * air,
        0,
        (-velocity.z / RUN) * def.lean + Math.sin(time * 0.83 + i * 1.3 + 2) * air,
      );
      const longest = def.lean * 1.4;
      if (wanted.length() > longest) wanted.normalize().scaleInPlace(longest);
      speed.addInPlaceFromFloats(
        ((wanted.x - lean.x) * spring.stiffness - speed.x * spring.damping) * dt,
        0,
        ((wanted.z - lean.z) * spring.stiffness - speed.z * spring.damping) * dt,
      );
      lean.addInPlaceFromFloats(speed.x * dt, 0, speed.z * dt);
      // The bone's direction in the world, leaned, back in its parent's frame.
      const holder = bone.parent as TransformNode;
      const world = holder.getWorldMatrix();
      Vector3.TransformNormalToRef(along, world, towards);
      towards.normalize();
      towards.x += lean.x * SHARES[i];
      towards.z += lean.z * SHARES[i];
      world.invertToRef(inverse);
      Vector3.TransformNormalToRef(towards, inverse, towards);
      towards.normalize();
      Quaternion.FromUnitVectorsToRef(along, towards, turn);
      turn.multiplyToRef(rest, bone.rotationQuaternion!);
      const breath = 1 + def.swell * Math.sin(time * (1.25 + 0.2 * i) + i * 1.7);
      bone.scaling.set(breath, 1 + (breath - 1) * 0.5, breath);
    });

    share += ((lit ? (casting ? 1.8 : 1) : 0) - share) * (1 - Math.exp(-4 * dt));
    const base = def.glow.day + (def.glow.night - def.glow.day) * night;
    const light = base * share * (1 + 0.22 * Math.sin(time * 1.6));
    for (const material of own) material.emissiveColor.set(light, light, light);
    if (glints) {
      const material = glints.material as ShaderMaterial;
      material.setFloat("time", time);
      material.setFloat("strength", share * (0.75 + 0.25 * night));
    }
  });

  return {
    shadowCasters: [],
    setNight: (value) => {
      night = value;
    },
    setLit: (value) => {
      // Made already dead: out at once.
      if (!told) share = value ? 1 : 0;
      told = true;
      lit = value;
    },
    setCasting: (value) => {
      casting = value;
    },
    lights: () => {},
    dispose: () => {
      observer.remove();
      glints?.dispose(false, true);
    },
  };
}

// The glints in one mesh, each stuck to its bone (skinned like the body would cost more than it shows: they all follow
// the middle bone).
function glintMesh(scene: Scene, def: CloudSwayDef, bones: TransformNode[]): Mesh | null {
  if (!def.glints.length) return null;
  const holder = bones[1];
  // Places from the middle bone: the bones stand upright one above the other at rest.
  const from = [bones[1].position.scale(-1), Vector3.Zero(), bones[2].position];
  const positions: number[] = [], uvs: number[] = [], moments: number[] = [], indices: number[] = [];
  def.glints.forEach(([bone, x, y, z], i) => {
    const p = from[bone - 1];
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      positions.push(p.x + x, p.y + y, p.z + z);
      uvs.push(u, v);
      moments.push((i * 0.381) % 1, 0);
    }
    indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const mesh = new Mesh("cloud-glints", scene);
  const data = new VertexData();
  Object.assign(data, { positions, uvs, uvs2: moments, indices });
  data.applyToMesh(mesh);
  mesh.parent = holder;
  mesh.isPickable = false;
  const material = new ShaderMaterial("cloud-glints", scene, { vertex: "cloudGlint", fragment: "cloudGlint" }, {
    attributes: ["position", "uv", "uv2"],
    uniforms: ["world", "view", "projection", "time", "size", "color", "strength"],
    needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  material.setFloat("size", def.size);
  material.setFloat("strength", 1);
  material.setFloat("time", 0);
  material.setColor3("color", Color3.FromHexString(def.color));
  mesh.material = material;
  // Its quads face the camera in the shader: its own box is flat.
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}
