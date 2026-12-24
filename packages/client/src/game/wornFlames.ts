import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { ShadowDepthWrapper } from "@babylonjs/core/Materials/shadowDepthWrapper";
// The embers' shader includes (not loaded by anything else for sure before it compiles).
import "@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration";
import "@babylonjs/core/Shaders/ShadersInclude/instancesVertex";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3, Vector4 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";
import { TALL, dropShape } from "../flames";
import type { SpellLight } from "./spellLights";

// Flames a character carries (decided on 2026-12-22 for the Dusk Guardian's brazier skin): the fire in the basket of
// its head and in the cage of its hammer. Same look as the braziers of the arena and the flame in a caster's hand
// (flames.ts, direction-artistique-sorts.md, after Candellum): a drop of fire in flat tones, a pale heart, a soft halo,
// a light on the ground and the characters at night. Fire stays upright whatever the bone does, and it trails behind
// what carries it: each flame measures how fast its foot moves and its tip is dragged the other way, with a spring, so
// it streams back while the character runs, whips around a hammer blow and sways back into place when it stops.

Effect.ShadersStore.wornFlameVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
uniform float time;
uniform vec4 drag;
varying float vHeight;
varying float vFacing;
varying float vFlicker;
void main() {
  float y = uv.y;
  // drag.w: the flame's own phase, so that the flames of one fire do not move as one.
  float t = time + drag.w;
  float around = uv.x * 6.2831853;
  vec3 p = position;
  float wave = sin(y * 10.0 - t * 8.0) * 0.16 + sin(y * 17.0 - t * 12.0 + 1.3) * 0.08;
  float tongues = sin(around * 3.0 + y * 8.0 - t * 6.0) * 0.2 + sin(around * 5.0 - y * 6.0 + t * 3.8) * 0.1;
  p.xz *= 1.0 + (wave + tongues) * (0.25 + y);
  float bend = y * y;
  p.x += (sin(t * 2.6 + y * 3.0) * 0.14 + sin(t * 4.4 + y * 6.0 + 1.7) * 0.06) * bend;
  p.z += (sin(t * 2.1 + y * 3.4 + 2.1) * 0.14 + sin(t * 3.9 + y * 5.0) * 0.06) * bend;
  p.y *= 1.0 + sin(t * 5.3) * 0.06 + sin(t * 8.9 + 0.7) * 0.04;
  // worldPos: the name the shadow map's depth pass expects (see ShadowDepthWrapper), which draws the same shape.
  vec4 worldPos = world * vec4(p, 1.0);
  // Dragged behind the movement (meters, in the world): nothing at the foot, all of it at the tip, and the rising
  // waves ripple along the streak.
  float trail = y * (0.55 + 0.45 * y);
  worldPos.xyz += drag.xyz * trail * (1.0 + wave * 0.6);
  vec3 outwards = normalize(mat3(world) * normal);
  vHeight = y;
  vFacing = abs(dot(outwards, normalize(cameraPosition - worldPos.xyz)));
  vFlicker = wave + tongues * 0.5;
  gl_Position = viewProjection * worldPos;
}`;

Effect.ShadersStore.wornFlameFragmentShader = `
precision highp float;
varying float vHeight;
varying float vFacing;
varying float vFlicker;
uniform vec3 color;
uniform vec3 tip;
void main() {
  // As the braziers: hot where it faces the camera and near its foot, in clean steps; its tip goes red.
  float heat = vFacing * 0.95 - vHeight * 0.55 + vFlicker * 0.5 + 0.14;
  float middle = smoothstep(0.34, 0.4, heat);
  float heart = smoothstep(0.62, 0.68, heat);
  vec3 edge = mix(color * 0.9, tip, smoothstep(0.55, 0.62, vHeight - vFlicker * 0.3));
  vec3 tone = mix(edge, mix(color, vec3(1.0), 0.4), middle);
  tone = mix(tone, mix(color, vec3(1.0), 0.85), heart);
  gl_FragColor = vec4(tone, 1.0);
}`;

// The halo around a fire: a soft round glow, added to what is behind it.
Effect.ShadersStore.wornFlameHaloVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec2 vUV;
void main() {
  vUV = uv;
  gl_Position = viewProjection * world * vec4(position, 1.0);
}`;

Effect.ShadersStore.wornFlameHaloFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float strength;
void main() {
  float d = length(vUV - 0.5) * 2.0;
  float glow = pow(max(0.0, 1.0 - d), 2.2) * strength;
  gl_FragColor = vec4(color * glow, glow);
}`;

// The glow of an item (ITEM_GLOWS): weak over the thing itself, which keeps its colors instead of burning to white,
// strongest at its edge, then fading outwards. inner: the thing's radius, out of the halo's.
Effect.ShadersStore.itemGlowVertexShader = Effect.ShadersStore.wornFlameHaloVertexShader;
Effect.ShadersStore.itemGlowFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float strength;
uniform float inner;
void main() {
  float d = length(vUV - 0.5) * 2.0;
  float around = pow(clamp((1.0 - d) / (1.0 - inner), 0.0, 1.0), 2.4);
  float over = mix(0.3, 1.0, smoothstep(0.4 * inner, inner, d));
  gl_FragColor = vec4(color, around * over * strength);
}`;

// An ember: a small hot dot facing the camera, pale in its heart, then the fire's color and its tip's towards its edge, added to
// what is behind it. Drawn as instances of one plane (one draw for all of a scene's embers).
Effect.ShadersStore.wornEmberVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
#include<instancesDeclaration>
uniform mat4 viewProjection;
varying vec2 vUV;
void main() {
#include<instancesVertex>
  vUV = uv;
  gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
}`;

Effect.ShadersStore.wornEmberFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform vec3 tip;
void main() {
  float d = length(vUV - 0.5) * 2.0;
  if (d > 1.0) discard;
  float core = 1.0 - smoothstep(0.0, 0.45, d);
  float glow = pow(1.0 - d, 1.6);
  vec3 tone = mix(tip, color, smoothstep(0.2, 0.75, 1.0 - d));
  tone = mix(tone, mix(color, vec3(1.0), 0.72), core);
  gl_FragColor = vec4(tone * glow * 1.4, glow);
}`;

// A beam: a cone open at both ends, y from 0 (the eye) to 1 (its end); bright along its axis, fading towards its edges
// (where it is seen edge-on) and along its length.
Effect.ShadersStore.eyeBeamVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
uniform float beamLength;
varying float vAlong;
varying float vFacing;
varying vec3 vAt;
void main() {
  vec4 at = world * vec4(position, 1.0);
  vAt = at.xyz;
  vAlong = position.y / beamLength;
  vFacing = abs(dot(normalize(mat3(world) * normal), normalize(cameraPosition - at.xyz)));
  gl_Position = viewProjection * at;
}`;

Effect.ShadersStore.eyeBeamFragmentShader = `
precision highp float;
varying float vAlong;
varying float vFacing;
uniform vec3 color;
uniform float strength;
uniform vec3 cameraPosition;
// Its bearer: an upright post (x, z, foot, top) of this radius, over which the beam does not show: drawn in front of it,
// it washed its colors out (0: not masked).
uniform vec4 bearer;
uniform float bearerRadius;
varying vec3 vAt;
void main() {
  float fade = pow(1.0 - clamp(vAlong, 0.0, 1.0), 1.2);
  float soft = smoothstep(0.05, 0.75, vFacing);
  vec3 tone = mix(color, vec3(1.0, 0.92, 0.7), (1.0 - vAlong) * 0.6);
  float a = fade * soft * strength;
  if (bearerRadius > 0.0) {
    // Where the line of sight passes nearest to the post: how far from it, and how high.
    vec3 sight = vAt - cameraPosition;
    vec2 to = bearer.xy - cameraPosition.xz;
    float level = dot(sight.xz, sight.xz);
    float reach = dot(to, sight.xz) / max(level, 1e-4);
    float aside = length(to - sight.xz * reach);
    float high = cameraPosition.y + sight.y * reach;
    float over = (1.0 - smoothstep(bearerRadius, bearerRadius * 1.8, aside)) * smoothstep(bearer.z - 0.15, bearer.z + 0.1, high)
      * (1.0 - smoothstep(bearer.w - 0.1, bearer.w + 0.05, high));
    a *= 1.0 - 0.92 * over;
  }
  gl_FragColor = vec4(tone * a, a);
}`;

export interface WornFlame {
  // Foot of the flame, in the frame of what carries it: the model's own space at rest for a body (as in its file),
  // the item's space for an item.
  at: [number, number, number];
  // Width, in the same units; the flame is TALL (1.7) times as tall.
  size: number;
}

export interface WornFireDef {
  // Bone the fire rides on (bodies only; an item's fire rides on the item).
  bone?: string;
  flames: WornFlame[];
  // Halo around the fire (size in the carrier's units, 0: none) and its light (m, strength at full night).
  halo: number;
  light: { radius: number; intensity: number };
  // Its colors (default: an ordinary fire).
  tint?: FireTint;
  // Its colors change with the spells (see WornFire.setTint): materials of its own.
  changes?: boolean;
  // Its flames cast a shadow on the ground (default: yes).
  shadow?: boolean;
  // Embers rising out of it: how many a second, their size (carrier's units) and how fast they rise (m/s).
  embers?: { rate: number; size: number; rise: number };
}

export interface FireTint {
  color: Color3;
  tip: Color3;
  // Of its light on the ground and the characters.
  light: Color3;
}

const FIRE: FireTint = { color: Color3.FromHexString("#ff8a2a"), tip: Color3.FromHexString("#e2401c"), light: new Color3(1, 0.52, 0.18) };
const COLOR = FIRE.color;
// The Dusk healer's (2026-12-23): a will-o'-the-wisp, the green of the healing numbers. In the colors of an ordinary
// fire, seen from above, the jar was mistaken for the brazier (its tank) and read as a damage dealer.
const WISP: FireTint = { color: Color3.FromHexString("#4fe08c"), tip: Color3.FromHexString("#12806c"), light: new Color3(0.3, 1, 0.55) };
// While its bearer casts (see WornFire.setCasting): the flames grow by this share, and how fast they do (per second).
const CAST_GROWTH = 0.6;
const CAST_EASE = 7;
// How fast a fire takes another color, and fills or empties (per second).
const TINT_EASE = 7;
const LEVEL_EASE = 14;
// Trailing: meters the tip lags per meter per second of its foot, at most this many flame heights, and how fast it
// catches up (a spring: stiffness and damping per second).
const LAG = 0.11;
const MAX_LAG = 1.1;
const STIFFNESS = 90;
const DAMPING = 13;
// The halo by day and at full night (0 to 1).
const HALO_DAY = 0.25;
const HALO_NIGHT = 0.7;
// An item's glow (ITEM_GLOWS), the same.
const GLOW_DAY = 0.5;
const GLOW_NIGHT = 0.75;

// By full model (key of CUSTOM_MODELS): the brazier on the Dusk Guardian's head (Gardien_Braise, measured on its
// basket at 1.7: centred at z 0.02, 0.96 across; its back uprights alone go higher, which once passed for its middle).
export const BODY_FIRES: Record<string, WornFireDef[]> = {
  Gardien_Braise: [
    {
    bone: "Head",
    flames: [
      { at: [0, 1.66, 0.01], size: 0.46 },
      { at: [0.24, 1.68, 0.11], size: 0.3 },
      { at: [-0.24, 1.68, 0.09], size: 0.3 },
      { at: [0.14, 1.7, -0.21], size: 0.26 },
      { at: [-0.15, 1.7, -0.2], size: 0.27 },
      { at: [0.02, 1.69, 0.27], size: 0.24 },
    ],
    halo: 1.6,
    light: { radius: 3.2, intensity: 0.6 },
    embers: { rate: 8, size: 0.08, rise: 1.3 },
    },
  ],
  // The ember jar of the Dusk Priest (2026-12-23): a small flame out of the mouth (lip at 1.69, floor at 1.6 or so,
  // 0.2 in radius), on the bed of embers painted in it. A healer's soft fire (WISP): no eye beams, a low, wide light.
  Pretre_Bocal: [
    {
      bone: "spine_03",
      flames: [
        { at: [0, 1.56, -0.02], size: 0.24 },
        { at: [0.1, 1.56, 0.04], size: 0.14 },
        { at: [-0.09, 1.56, -0.08], size: 0.15 },
      ],
      halo: 1.2,
      light: { radius: 2.8, intensity: 0.45 },
      embers: { rate: 6, size: 0.065, rise: 0.9 },
      tint: WISP,
      changes: true,
    },
  ],
};

// Beams of light out of a character's eyes, straight ahead like headlights (decided on 2026-12-22 for the brazier's
// eyes, in the slit of its helmet under the basket): a cone from each eye, pale at the eye, of the fire's color, fading
// along its length and on its edges, added to what is behind it; a small glow at the eye. Rigid on the bone.
export interface EyeBeamsDef {
  bone: string;
  // The eyes and the direction they look, in the model's own space at rest.
  eyes: [number, number, number][];
  forward: [number, number, number];
  // Meters: length of a beam, its width at the eye and at its end, the glow at the eye.
  length: number;
  near: number;
  far: number;
  glow: number;
  // Of the fire's color by default.
  color?: Color3;
}

const LAMP_COLOR = Color3.FromHexString("#ffc45e");

export const EYE_BEAMS: Record<string, EyeBeamsDef> = {
  Gardien_Braise: { bone: "Head", eyes: [[0.125, 1.325, 0.22], [-0.125, 1.325, 0.22]], forward: [0, -0.08, 1], length: 2.6, near: 0.06, far: 0.7, glow: 0.22 },
  // Thinner and shorter than the brazier's: they must not compete with the turning light above them.
  Arcaniste_Phare: { bone: "Head", eyes: [[0.05, 1.39, 0.16], [-0.05, 1.39, 0.16]], forward: [0, -0.12, 1], length: 1.5, near: 0.04, far: 0.32, glow: 0.14, color: LAMP_COLOR },
};

// How bright the beams are by day and at full night.
const BEAM_DAY = 0.7;
const BEAM_NIGHT = 1.3;

// Beams out of the eyes pointing towards the camera are drawn over their own bearer and washed it out (2026-12-23): they
// fade to this share.
const BEAM_FACING = 0.12;
const facingShare = (scene: Scene, from: Vector3, x: number, z: number) => {
  const camera = scene.activeCamera?.globalPosition;
  if (!camera) return 1;
  const [dx, dz] = [camera.x - from.x, camera.z - from.z];
  const towards = (x * dx + z * dz) / (Math.hypot(dx, dz) * Math.hypot(x, z) || 1);
  const t = Math.max(0, Math.min(1, (towards + 0.25) / 0.6));
  return 1 - (1 - BEAM_FACING) * t * t * (3 - 2 * t);
};

// The turning light of a lighthouse (decided on 2026-12-22 for the Dusk Arcanist): beams out of the lantern, sweeping
// round at a steady pace whatever way the character turns, tilted down so that it ends in a pool of light on the
// ground (seen from above, the pool shows more than the beam). Level: it does not follow the bone's lean.
export interface LampBeamDef {
  bone: string;
  // The middle of the lantern, in the model's own space at rest.
  at: [number, number, number];
  // Meters: how far from the character the beam meets the ground, its width at the lantern and on the ground, the
  // lantern's radius (the beam starts at its panes) and the glow around it.
  reach: number;
  near: number;
  far: number;
  lantern: number;
  glow: number;
  // How many beams, evenly spread around (2: opposite each other).
  beams: number;
  // Seconds for a full turn.
  turn: number;
  // Half the width of the body under it, over which the beams do not show (meters).
  body: number;
  // The angle between two beams gathered ahead, while a spell is cast (radians).
  gathered: number;
  // The pool on the ground: its radius (m) and strength (the ground shows it more where it is dark); it only
  // takes the places the spells leave (see SpellLight.ambient).
  pool: { radius: number; intensity: number };
}

export const LAMP_BEAMS: Record<string, LampBeamDef> = {
  Arcaniste_Phare: { bone: "Head", at: [0, 1.7, 0], reach: 3.6, near: 0.2, far: 1.3, lantern: 0.14, glow: 1.7, beams: 2, turn: 5, body: 0.3, gathered: 0.3, pool: { radius: 1.7, intensity: 0.55 } },
};

// A steady glow on an item, without a flame (the lens of the Dusk Arcanist's staff): a soft halo that breathes
// slowly. No light on the ground: it would take a place from the lamp's pools (SpellLight.ambient).
export interface ItemGlowDef {
  // Its middle and how far it sticks out from there, in the item's space.
  at: [number, number, number];
  depth: number;
  // Radius of what glows and width of the halo, in the item's units.
  radius: number;
  size: number;
  color: Color3;
}

// By item (id of the editor's catalog), like ITEM_FIRES below.
export const ITEM_GLOWS: Record<string, ItemGlowDef> = {
  "TwilightRift/Baton_Croissant": { at: [0, 0.66, -0.045], depth: 0.12, radius: 0.09, size: 0.9, color: Color3.FromHexString("#a98aff") },
  // The moon in the open ring of the Shadow Arcanists' staff.
  "TwilightRift/Baton_Eclipse": { at: [0, 1.13, 0], depth: 0.12, radius: 0.09, size: 0.85, color: Color3.FromHexString("#a98aff") },
  // The sun hanging from the Cloud Priest's crook.
  "TwilightRift/Crosse_Soleil": { at: [0.12, 0.87, 0.21], depth: 0.12, radius: 0.1, size: 0.7, color: Color3.FromHexString("#ffb84a") },
  // The sun in the middle of the Cloud Arcanist's planetarium.
  "TwilightRift/Baton_Planetaire": { at: [0, 0.86, 0], depth: 0.17, radius: 0.15, size: 0.95, color: Color3.FromHexString("#ffb84a") },
};

// Items with a head that turns (the part named "turning" in their file, see scripts/prepare-tripo-weapon.mjs): how fast,
// and while a spell is cast (radians per second).
export const TURNING_HEADS: Record<string, { speed: number; casting: number }> = {
  "TwilightRift/Baton_Planetaire": { speed: 0.9, casting: 5 },
};

// Turns the head of an item around its haft; the flame-like interface lets it follow the casts and the death of its bearer.
export function mountTurningHead(scene: Scene, def: { speed: number; casting: number }, head: TransformNode): WornFire {
  const home = head.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(head.rotation);
  const turn = new Quaternion();
  head.rotationQuaternion = home.clone();
  let angle = Math.random() * Math.PI * 2;
  let speed = def.speed;
  let casting = false;
  let lit = true;
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    speed += ((lit ? (casting ? def.casting : def.speed) : 0) - speed) * (1 - Math.exp(-3 * dt));
    angle = (angle + speed * dt) % (Math.PI * 2);
    Quaternion.RotationAxisToRef(Vector3.UpReadOnly, angle, turn);
    home.multiplyToRef(turn, head.rotationQuaternion!);
  });
  return {
    shadowCasters: [],
    setNight: () => {},
    setLit: (value) => {
      lit = value;
    },
    setCasting: (value) => {
      casting = value;
    },
    lights: () => {},
    dispose: () => {
      observer.remove();
    },
  };
}

// By item (id of the editor's catalog): the hammer's cage of embers (cage from 0.56 to 0.78 up the haft, 0.16 wide).
export const ITEM_FIRES: Record<string, WornFireDef> = {
  "TwilightRift/Marteau_Petit_brasero": {
    flames: [
      { at: [0, 0.69, 0], size: 0.17 },
      { at: [0.07, 0.7, 0.04], size: 0.1 },
      { at: [-0.06, 0.7, -0.05], size: 0.11 },
    ],
    halo: 0.6,
    light: { radius: 2.2, intensity: 0.4 },
    embers: { rate: 4, size: 0.06, rise: 1 },
  },
  // The Dusk Priest's ladle, full of what glows in its own jar (the bowl opens towards +Z: its rim at z 0 to 0.09, 0.15 in radius around y 0.52).
  "TwilightRift/Louche_Braises": {
    flames: [
      { at: [0, 0.52, 0.01], size: 0.13 },
      { at: [0.06, 0.48, 0.01], size: 0.08 },
    ],
    halo: 0.55,
    light: { radius: 1.8, intensity: 0.25 },
    embers: { rate: 3, size: 0.05, rise: 0.8 },
    tint: WISP,
    changes: true,
  },
};

export interface WornFire {
  // Its flames, to cast a shadow (empty when it casts none).
  shadowCasters: Mesh[];
  setNight(night: number): void;
  // Lit (true) or put out (false: the character is dead); it fades either way.
  setLit(lit: boolean): void;
  // Its bearer casts a spell: the fire swells, the lighthouse gathers its beams ahead.
  setCasting?(casting: boolean): void;
  // Takes these colors (null: its own again), what is painted on its bearer with it (def.changes only).
  setTint?(tint: FireTint | null): void;
  // How full of fire it is (0 to 1), and a burst of embers.
  setLevel?(level: number): void;
  splash?(embers: number): void;
  lights(out: SpellLight[]): void;
  dispose(): void;
}

// Seconds to go out, and to light up again.
const GO_OUT = 0.7;
const LIGHT_UP = 0.4;

// How lit a fire is (0 to 1), one step towards lit or out.
export function stepLit(value: number, lit: boolean, dt: number): number {
  return lit ? Math.min(1, value + dt / LIGHT_UP) : Math.max(0, value - dt / GO_OUT);
}

interface Ember {
  mesh: InstancedMesh;
  position: Vector3;
  velocity: Vector3;
  // Seconds left, out of length.
  life: number;
  length: number;
  size: number;
  phase: number;
}

interface Flame {
  anchor: TransformNode;
  mesh: Mesh;
  // Its scale when fully lit.
  base: number;
  height: number;
  last: Vector3;
  drag: Vector3;
  speed: Vector3;
  seed: number;
  started: boolean;
}

// Materials shared by every fire of a scene: one draw per flame, no sorting (opaque).
interface FireMaterials {
  flame: ShaderMaterial;
  halo: ShaderMaterial;
  ember: Mesh;
  observer: Observer<Scene>;
  users: number;
  time: number;
}
const materials = new WeakMap<Scene, Map<FireTint, FireMaterials>>();

function sharedMaterials(scene: Scene, tint: FireTint) {
  let ofScene = materials.get(scene);
  if (!ofScene) materials.set(scene, (ofScene = new Map()));
  const known = ofScene.get(tint);
  if (known) {
    known.users++;
    return known;
  }
  const flame = new ShaderMaterial("worn-flame", scene, "wornFlame", {
    attributes: ["position", "normal", "uv"],
    uniforms: ["world", "viewProjection", "cameraPosition", "color", "tip", "time", "drag"],
  });
  flame.backFaceCulling = false;
  // The shadow map draws the flames with their own vertex shader (swaying and trailing).
  flame.shadowDepthWrapper = new ShadowDepthWrapper(flame, scene);
  flame.setColor3("color", tint.color);
  flame.setColor3("tip", tint.tip);
  // Each flame its own drag and phase (see Flame), set as it is drawn.
  flame.onBindObservable.add((mesh) => {
    const data = mesh.metadata?.wornFlame as Flame | undefined;
    if (data) flame.getEffect()?.setFloat4("drag", data.drag.x, data.drag.y, data.drag.z, data.seed);
  });
  const halo = new ShaderMaterial("worn-flame-halo", scene, "wornFlameHalo", {
    attributes: ["position", "uv"],
    uniforms: ["world", "viewProjection", "color", "strength"],
    needAlphaBlending: true,
  });
  halo.backFaceCulling = false;
  halo.alphaMode = Constants.ALPHA_ADD;
  halo.disableDepthWrite = true;
  halo.setColor3("color", tint.color);
  halo.onBindObservable.add((mesh) => halo.getEffect()?.setFloat("strength", (mesh.metadata?.haloStrength as number | undefined) ?? HALO_DAY));
  // The plane every ember is an instance of: hidden itself (its instances are drawn).
  const emberMaterial = new ShaderMaterial("worn-ember", scene, "wornEmber", {
    attributes: ["position", "uv"],
    uniforms: ["world", "viewProjection", "color", "tip"],
    needAlphaBlending: true,
  });
  emberMaterial.backFaceCulling = false;
  emberMaterial.alphaMode = Constants.ALPHA_ADD;
  emberMaterial.disableDepthWrite = true;
  emberMaterial.setColor3("color", tint.color);
  emberMaterial.setColor3("tip", tint.tip);
  const ember = CreatePlane("worn-ember", { size: 1 }, scene);
  ember.material = emberMaterial;
  ember.isPickable = false;
  ember.isVisible = false;
  // Instances are sorted as their (hidden) source, which stays at the origin: drawn after the other transparent
  // things instead (added light, they need no order among themselves).
  ember.alphaIndex = 1000;
  const entry = { flame, halo, ember, users: 1, time: 0, observer: null as unknown as Observer<Scene> };
  entry.observer = scene.onBeforeRenderObservable.add(() => {
    entry.time += scene.getEngine().getDeltaTime() / 1000;
    flame.setFloat("time", entry.time);
  })!;
  ofScene.set(tint, entry);
  return entry;
}

function releaseMaterials(scene: Scene, tint: FireTint) {
  const known = materials.get(scene)?.get(tint);
  if (!known || --known.users > 0) return;
  known.observer.remove();
  known.flame.dispose();
  known.halo.dispose();
  known.ember.dispose(false, true);
  materials.get(scene)!.delete(tint);
}

let shape: ReturnType<typeof dropShape> | null = null;

// Lights the fire on what carries it. carrier: the item's attachment node (its frame is the item's space), or the
// bone of a body, then root: the model's root, the character at rest with its world matrices up to date (a body's
// points are in the model's space). painted: the meshes with embers in their texture (its emissive map), which go dark
// and light up with the fire.
export function mountWornFire(scene: Scene, def: WornFireDef, carrier: TransformNode, root?: TransformNode, painted: AbstractMesh[] = []): WornFire {
  const own = def.tint ?? FIRE;
  const tint: FireTint = def.changes ? { color: own.color.clone(), tip: own.tip.clone(), light: own.light.clone() } : own;
  let goal = own;
  // How far the paint on its bearer is from its own colors (0 to 1).
  let changed = 0;
  let level = 1;
  let full = 1;
  const shared = sharedMaterials(scene, tint);
  shape ??= dropShape();
  const scale = new Vector3();
  const flames: Flame[] = [];
  const toCarrier = root ? root.getWorldMatrix().multiply(carrier.getWorldMatrix().clone().invert()) : null;
  const center = new Vector3();
  for (const { at, size } of def.flames) {
    const anchor = new TransformNode("worn-flame-at", scene);
    anchor.parent = carrier;
    const point = new Vector3(...at);
    if (toCarrier) Vector3.TransformCoordinatesToRef(point, toCarrier, anchor.position);
    else anchor.position.copyFrom(point);
    center.addInPlace(point);
    anchor.computeWorldMatrix(true);
    anchor.getWorldMatrix().decompose(scale);
    const unit = Math.abs(scale.y);
    const mesh = new Mesh("worn-flame", scene);
    shape.applyToMesh(mesh);
    mesh.material = shared.flame;
    mesh.isPickable = false;
    // The shader moves its vertices well out of the still shape.
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.rotationQuaternion = Quaternion.Identity();
    mesh.scaling.setAll(size * unit);
    const flame: Flame = { anchor, mesh, base: size * unit, height: size * unit * TALL, last: new Vector3(), drag: new Vector3(), speed: new Vector3(), seed: Math.random() * 40, started: false };
    mesh.metadata = { wornFlame: flame };
    flames.push(flame);
  }
  center.scaleInPlace(1 / Math.max(1, def.flames.length));
  // Meters per unit of the carrier, for the embers.
  const emberUnit = flames.length ? flames[0].height / TALL / def.flames[0].size : 1;
  // The halo, at mid-height of the biggest flame, facing the camera.
  const haloAnchor = new TransformNode("worn-flame-halo-at", scene);
  haloAnchor.parent = carrier;
  const biggest = def.flames.reduce((a, b) => (b.size > a.size ? b : a), def.flames[0]);
  const haloPoint = center.add(new Vector3(0, biggest.size * TALL * 0.35, 0));
  if (toCarrier) Vector3.TransformCoordinatesToRef(haloPoint, toCarrier, haloAnchor.position);
  else haloAnchor.position.copyFrom(haloPoint);
  haloAnchor.computeWorldMatrix(true);
  haloAnchor.getWorldMatrix().decompose(scale);
  const halo = def.halo > 0 ? CreatePlane("worn-flame-halo", { size: 1 }, scene) : null;
  if (halo) {
    halo.material = shared.halo;
    halo.isPickable = false;
    halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
    halo.scaling.setAll(def.halo * Math.abs(scale.y));
    halo.metadata = { haloStrength: HALO_DAY };
  }

  // Embers: a few instances, reused once they have gone out.
  const embers: Ember[] = [];
  let emberDue = 0;

  const shine = ownShine(painted, def.changes ? tint : undefined);
  let night = 0;
  let shown = false;
  let disposed = false;
  let lit = true;
  let glow = 1;
  let told = false;
  let casting = false;
  let swell = 0;
  const at = new Vector3();
  const speed = new Vector3();
  const pull = new Vector3();
  const observer = scene.onBeforeRenderObservable.add(() => {
    // The real time of the frame measures the speed; the spring steps at most 0.05 s.
    const frame = scene.getEngine().getDeltaTime() / 1000;
    const dt = Math.min(0.05, frame);
    // Gone with what carries it (a pacified character's weapons, a hidden character), or put out (dead): it shrinks
    // down into its foot.
    glow = stepLit(glow, lit, frame);
    swell += ((casting && lit ? 1 : 0) - swell) * (1 - Math.exp(-CAST_EASE * frame));
    level += (full - level) * (1 - Math.exp(-LEVEL_EASE * frame));
    if (def.changes && (goal !== own || changed > 0)) {
      const k = 1 - Math.exp(-TINT_EASE * frame);
      for (const part of ["color", "tip", "light"] as const) Color3.LerpToRef(tint[part], goal[part], k, tint[part]);
      changed += ((goal === own ? 0 : 1) - changed) * k;
      if (goal === own && changed < 0.01) {
        changed = 0;
        for (const part of ["color", "tip", "light"] as const) tint[part].copyFrom(own[part]);
      }
      shared.flame.setColor3("color", tint.color).setColor3("tip", tint.tip);
      shared.halo.setColor3("color", tint.color);
      (shared.ember.material as ShaderMaterial).setColor3("color", tint.color).setColor3("tip", tint.tip);
      shine.change(changed);
    }
    shine.dim(glow * (0.25 + 0.75 * level) * (1 + CAST_GROWTH * swell));
    shown = carrier.isEnabled() && glow > 0;
    for (const flame of flames) {
      flame.mesh.setEnabled(shown);
      flame.mesh.scaling.setAll(flame.base * (0.15 + 0.85 * glow * level) * (1 + CAST_GROWTH * swell));
      if (!shown) {
        flame.started = false;
        continue;
      }
      flame.anchor.computeWorldMatrix(true);
      at.copyFrom(flame.anchor.getAbsolutePosition());
      flame.mesh.position.copyFrom(at);
      // Started, or come back from a jump (a teleport, a server snap: more than a meter in one frame), at rest.
      if (!flame.started || dt <= 0 || Vector3.DistanceSquared(at, flame.last) > 1) {
        flame.started = true;
        flame.last.copyFrom(at);
        flame.drag.setAll(0);
        flame.speed.setAll(0);
        continue;
      }
      // Where the tip wants to be: behind the foot's movement, at most MAX_LAG flame heights.
      at.subtractToRef(flame.last, speed).scaleInPlace(1 / frame);
      flame.last.copyFrom(at);
      speed.scaleToRef(-LAG, pull);
      const most = MAX_LAG * flame.height;
      const reach = pull.length();
      if (reach > most) pull.scaleInPlace(most / reach);
      // A spring towards it: the tip overshoots a little and sways back.
      pull.subtractInPlace(flame.drag).scaleInPlace(STIFFNESS * dt);
      flame.speed.scaleInPlace(Math.exp(-DAMPING * dt)).addInPlace(pull);
      flame.drag.addInPlace(flame.speed.scale(dt));
    }
    if (def.embers) {
      emberDue = shown && lit ? emberDue + def.embers.rate * glow * (1 + 2 * swell) * frame : 0;
      while (emberDue >= 1 && flames.length) {
        emberDue -= 1;
        const from = flames[Math.floor(Math.random() * flames.length)];
        let ember = embers.find((e) => e.life <= 0);
        if (!ember) {
          const mesh = shared.ember.createInstance("worn-ember");
          mesh.isPickable = false;
          mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
          ember = { mesh, position: new Vector3(), velocity: new Vector3(), life: 0, length: 1, size: 0, phase: 0 };
          embers.push(ember);
        }
        // Out of the flame's body, a little above its foot, with the flame's own lean.
        const width = from.height / TALL;
        ember.position.copyFrom(from.mesh.position);
        ember.position.x += (Math.random() - 0.5) * width * 0.7 + from.drag.x * 0.3;
        ember.position.y += from.height * (0.25 + Math.random() * 0.35) + from.drag.y * 0.3;
        ember.position.z += (Math.random() - 0.5) * width * 0.7 + from.drag.z * 0.3;
        const rise = def.embers.rise * (0.7 + Math.random() * 0.6);
        ember.velocity.set((Math.random() - 0.5) * 0.5, rise, (Math.random() - 0.5) * 0.5);
        ember.length = 0.8 + Math.random() * 0.7;
        ember.life = ember.length;
        ember.size = def.embers.size * emberUnit * (0.6 + Math.random() * 0.8);
        ember.phase = Math.random() * 10;
        ember.mesh.setEnabled(true);
      }
      for (const ember of embers) {
        if (ember.life <= 0) continue;
        ember.life -= frame;
        if (ember.life <= 0 || !shown) {
          ember.life = 0;
          ember.mesh.setEnabled(false);
          continue;
        }
        // It rises, slowing a little, and drifts in small eddies; it shrinks as it cools.
        ember.velocity.y *= Math.exp(-0.6 * dt);
        const t = ember.length - ember.life + ember.phase;
        ember.position.x += (ember.velocity.x + Math.sin(t * 7) * 0.35) * dt;
        ember.position.y += ember.velocity.y * dt;
        ember.position.z += (ember.velocity.z + Math.cos(t * 6) * 0.35) * dt;
        ember.mesh.position.copyFrom(ember.position);
        const u = ember.life / ember.length;
        ember.mesh.scaling.setAll(ember.size * Math.sqrt(u) * (0.8 + 0.2 * Math.sin(t * 25)));
      }
    }
    if (halo) {
      halo.setEnabled(shown);
      if (shown) {
        halo.position.copyFrom(haloAnchor.getAbsolutePosition());
        halo.metadata.haloStrength = (HALO_DAY + (HALO_NIGHT - HALO_DAY) * night) * glow * level * (0.92 + 0.08 * Math.sin(performance.now() / 70));
      }
    }
  });

  return {
    shadowCasters: def.shadow === false ? [] : flames.map((flame) => flame.mesh),
    setNight: (value) => {
      night = Math.max(0, Math.min(1, value));
    },
    setLit: (value) => {
      // The first call sets it at once: a character built dead shows no fire at all.
      if (!told) glow = value ? 1 : 0;
      told = true;
      lit = value;
    },
    setCasting: (value) => {
      casting = value;
    },
    setTint: (value) => {
      if (def.changes) goal = value ?? own;
    },
    setLevel: (value) => {
      full = value;
    },
    splash: (count) => {
      if (shown && lit) emberDue += count;
    },
    lights: (out) => {
      if (!shown || def.light.intensity <= 0) return;
      const p = haloAnchor.getAbsolutePosition();
      const flicker = 0.85 + 0.1 * Math.sin(performance.now() / 83) + 0.05 * Math.sin(performance.now() / 37);
      out.push({ x: p.x, y: p.y, z: p.z, radius: def.light.radius, intensity: def.light.intensity * flicker * glow * level * (1 + CAST_GROWTH * swell), color: tint.light });
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      observer.remove();
      for (const flame of flames) {
        flame.mesh.dispose();
        flame.anchor.dispose();
      }
      halo?.dispose();
      haloAnchor.dispose();
      for (const ember of embers) ember.mesh.dispose();
      shine.dispose();
      releaseMaterials(scene, tint);
    },
  };
}

// A glow's own copy of the halo (it may hang under the character, which may be disposed with its materials: the shared
// halo must not go with it).
export function glowMaterialOf(scene: Scene, color: Color3, shader = "wornFlameHalo"): ShaderMaterial {
  const material = new ShaderMaterial("eye-beam-glow", scene, shader, {
    attributes: ["position", "uv"],
    uniforms: ["world", "viewProjection", "color", "strength", "inner"],
    needAlphaBlending: true,
  });
  material.backFaceCulling = false;
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.setColor3("color", color);
  material.setFloat("strength", 0.9);
  return material;
}

// The light of a beam (see its shader; length in meters) and of the glow at its start.
function beamMaterials(scene: Scene, color: Color3, length: number): { beam: ShaderMaterial; glow: ShaderMaterial } {
  const material = new ShaderMaterial("eye-beam", scene, "eyeBeam", {
    attributes: ["position", "normal"],
    uniforms: ["world", "viewProjection", "cameraPosition", "color", "strength", "beamLength", "bearer", "bearerRadius"],
    needAlphaBlending: true,
  });
  material.backFaceCulling = false;
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.setColor3("color", color);
  material.setFloat("strength", BEAM_DAY);
  material.setFloat("beamLength", length);
  material.setFloat("bearerRadius", 0);
  return { beam: material, glow: glowMaterialOf(scene, color) };
}

export interface EyeBeams {
  setNight(night: number): void;
  setLit(lit: boolean): void;
  dispose(): void;
}

// Lights the lantern (the character at rest, world matrices up to date; root: the model's root).
export function mountLampBeam(scene: Scene, def: LampBeamDef, bone: TransformNode, root: TransformNode): WornFire {
  const anchor = new TransformNode("lamp-beam-at", scene);
  anchor.parent = bone;
  Vector3.TransformCoordinatesToRef(new Vector3(...def.at), root.getWorldMatrix().multiply(bone.getWorldMatrix().clone().invert()), anchor.position);
  anchor.computeWorldMatrix(true);
  // From the lantern down to the ground, def.reach away.
  const drop = Math.max(0.1, anchor.getAbsolutePosition().y - root.getAbsolutePosition().y);
  const length = Math.hypot(def.reach, drop);
  const { beam: material, glow: glowMaterial } = beamMaterials(scene, LAMP_COLOR, length);
  const beams = Array.from({ length: def.beams }, () => {
    const beam = CreateCylinder("lamp-beam", { height: 1, diameterTop: 1, diameterBottom: def.near / def.far, tessellation: 24, cap: Mesh.NO_CAP }, scene);
    beam.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0).multiply(Matrix.Scaling(def.far, length, def.far)));
    beam.material = material;
    beam.isPickable = false;
    beam.rotationQuaternion = new Quaternion();
    return beam;
  });
  const halo = CreatePlane("lamp-beam-glow", { size: def.glow }, scene);
  halo.material = glowMaterial;
  halo.isPickable = false;
  halo.billboardMode = Mesh.BILLBOARDMODE_ALL;

  // Each lighthouse at its own point of the turn.
  let angle = Math.random() * Math.PI * 2;
  let night = 0;
  let lit = true;
  let glow = 1;
  let told = false;
  let shown = false;
  let disposed = false;
  const way = new Vector3();
  // While a spell is cast, the beams leave their round and gather ahead of the character.
  let casting = false;
  let gather = 0;
  let ahead = 0;
  const facing = new Vector3();
  const roundOf = (i: number) => angle + (i / def.beams) * Math.PI * 2;
  // How far each beam has to turn from its round to be gathered: the shortest way when it starts, then followed without
  // a jump (past half a turn, the shortest way would throw the beam to the other side).
  const turns = beams.map(() => 0);
  const followTurns = () => {
    for (let i = 0; i < turns.length; i++) {
      const from = gather < 0.01 ? 0 : turns[i];
      const turn = ahead + (i / Math.max(1, def.beams - 1) - 0.5) * def.gathered - roundOf(i) - from;
      turns[i] = from + Math.atan2(Math.sin(turn), Math.cos(turn));
    }
  };
  const angleOf = (i: number) => roundOf(i) + turns[i] * gather;
  const bearer = new Vector4();
  material.setFloat("bearerRadius", def.body);
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = scene.getEngine().getDeltaTime() / 1000;
    angle = (angle + (dt / def.turn) * Math.PI * 2) % (Math.PI * 2);
    glow = stepLit(glow, lit, dt);
    gather += ((casting && lit ? 1 : 0) - gather) * (1 - Math.exp(-CAST_EASE * dt));
    Vector3.TransformNormalToRef(Vector3.LeftHandedForwardReadOnly, root.getWorldMatrix(), facing);
    ahead = Math.atan2(facing.z, facing.x);
    followTurns();
    shown = bone.isEnabled() && glow > 0;
    for (const beam of beams) beam.setEnabled(shown);
    halo.setEnabled(shown);
    if (!shown) return;
    anchor.computeWorldMatrix(true);
    const from = anchor.getAbsolutePosition();
    beams.forEach((beam, i) => {
      const x = Math.cos(angleOf(i));
      const z = Math.sin(angleOf(i));
      way.set((x * def.reach) / length, -drop / length, (z * def.reach) / length);
      Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, way, beam.rotationQuaternion!);
      beam.position.set(from.x + x * def.lantern, from.y, from.z + z * def.lantern);
    });
    material.setFloat("strength", (BEAM_DAY + (BEAM_NIGHT - BEAM_DAY) * night) * glow * (1 + 0.5 * gather));
    material.setVector4("bearer", bearer.set(from.x, from.z, from.y - drop, from.y - 0.2));
    halo.position.copyFrom(from);
    glowMaterial.setFloat("strength", (HALO_DAY + (HALO_NIGHT - HALO_DAY) * night) * glow * (1 + 0.8 * gather));
  });
  return {
    shadowCasters: [],
    setNight: (value) => {
      night = Math.max(0, Math.min(1, value));
    },
    setLit: (value) => {
      // The first call sets it at once: a character built dead shows no light at all.
      if (!told) glow = value ? 1 : 0;
      told = true;
      lit = value;
    },
    setCasting: (value) => {
      casting = value;
    },
    lights: (out) => {
      if (!shown) return;
      const from = anchor.getAbsolutePosition();
      for (let i = 0; i < def.beams; i++) {
        out.push({
          x: from.x + Math.cos(angleOf(i)) * def.reach,
          y: from.y - drop + 0.3,
          z: from.z + Math.sin(angleOf(i)) * def.reach,
          radius: def.pool.radius,
          intensity: def.pool.intensity * glow,
          color: LAMP_COLOR,
          ambient: true,
        });
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      observer.remove();
      for (const beam of beams) beam.dispose();
      halo.dispose();
      anchor.dispose();
      material.dispose();
      glowMaterial.dispose();
    },
  };
}

// The liquid of the jar and what glows in the ladle, painted green (see scripts/tint-ember-jar.mjs), in the colors of a
// spell: what is green in the texture (nothing else is on these models) takes them, its light and dark kept.
const LIQUID_CODE = (color: string) => `{
  float wet = smoothstep(0.006, 0.03, ${color}.g - ${color}.r) * smoothstep(-0.02, 0.01, ${color}.g - ${color}.b) * liquidAmount;
  float wetLight = dot(${color}.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 wetTone = wetLight < 0.3 ? mix(liquidDark * 0.25, liquidColor * 0.75, wetLight / 0.3) : mix(liquidColor * 0.75, mix(liquidColor, vec3(1.0), 0.6), min(1.0, (wetLight - 0.3) / 0.6));
  ${color}.rgb = mix(${color}.rgb, wetTone, wet);
}`;
const LIQUID_UNIFORMS = [
  { name: "liquidColor", size: 3, type: "vec3" },
  { name: "liquidDark", size: 3, type: "vec3" },
  { name: "liquidAmount", size: 1, type: "float" },
];
class LiquidPlugin extends MaterialPluginBase {
  amount = 0;
  private readonly linear = new Color3();
  constructor(
    material: PBRMaterial,
    private tint: FireTint,
  ) {
    super(material, "Liquid", 190, undefined, true, true);
    this.doNotSerialize = true;
  }
  override getClassName() {
    return "LiquidPlugin";
  }
  override isCompatible(shaderLanguage: number) {
    return shaderLanguage === 0;
  }
  override getUniforms() {
    return { ubo: LIQUID_UNIFORMS, fragment: LIQUID_UNIFORMS.map(({ name, type }) => `uniform ${type} ${name};\n`).join("") };
  }
  override bindForSubMesh(uniformBuffer: UniformBuffer) {
    this.tint.color.toLinearSpaceToRef(this.linear);
    uniformBuffer.updateColor3("liquidColor", this.linear);
    this.tint.tip.toLinearSpaceToRef(this.linear);
    uniformBuffer.updateColor3("liquidDark", this.linear);
    uniformBuffer.updateFloat("liquidAmount", this.amount);
  }
  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return { CUSTOM_FRAGMENT_UPDATE_ALBEDO: LIQUID_CODE("surfaceAlbedo"), CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: LIQUID_CODE("finalEmissive") };
  }
}

// The meshes' own copies of the materials that shine (shared with the same thing on other characters), to dim them.
// liquid: the colors the green paint takes as the fire changes (see change).
function ownShine(meshes: AbstractMesh[], liquid?: FireTint) {
  const paints: LiquidPlugin[] = [];
  const copies = new Map<PBRMaterial, { copy: PBRMaterial; full: Color3 }>();
  for (const mesh of meshes) {
    const source = mesh.material;
    if (!(source instanceof PBRMaterial) || !source.emissiveTexture) continue;
    let own = copies.get(source);
    if (!own) {
      copies.set(source, (own = { copy: source.clone(`${source.name}-glow`), full: source.emissiveColor.clone() }));
      if (liquid) paints.push(new LiquidPlugin(own.copy, liquid));
    }
    mesh.material = own.copy;
  }
  return {
    // 1: as bright as made, 0: dark.
    dim: (glow: number) => {
      for (const { copy, full } of copies.values()) full.scaleToRef(glow, copy.emissiveColor);
    },
    // 0: as painted, 1: in the colors of liquid.
    change: (amount: number) => {
      for (const paint of paints) paint.amount = amount;
    },
    // The copies' textures are light copies too, which share their image with the original's.
    dispose: () => {
      for (const { copy } of copies.values()) copy.dispose(false, true);
    },
  };
}

// Makes an item glow (carrier: its attachment node, its meshes already under it). It goes dark, the bright parts of its
// texture included, when the character is dead and while the item is on its back (metadata.stowed, see stowItem).
export interface ItemGlow extends WornFire {
  // Another color for a while, and brighter and wider with power (0: as made).
  tint(color: Color3, power: number): void;
  // How much of it shows (1: as made).
  strength(share: number): void;
  // The middle of what glows, now.
  position(out: Vector3): Vector3;
}
export function mountItemGlow(scene: Scene, def: ItemGlowDef, carrier: TransformNode): ItemGlow {
  const anchor = new TransformNode("item-glow-at", scene);
  anchor.parent = carrier;
  anchor.position.set(...def.at);
  const material = glowMaterialOf(scene, def.color, "itemGlow");
  material.setFloat("inner", (2 * def.radius) / def.size);
  const halo = CreatePlane("item-glow", { size: 1 }, scene);
  halo.material = material;
  halo.isPickable = false;
  halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
  const shine = ownShine(carrier.getChildMeshes(false));
  let night = 0;
  let lit = true;
  let glow = 1;
  let told = false;
  let shown = false;
  let disposed = false;
  let power = 0;
  let share = 1;
  const mixed = new Color3();
  const scale = new Vector3();
  const toCamera = new Vector3();
  const observer = scene.onBeforeRenderObservable.add(() => {
    // Dark at once on the back (the item gets there in one frame, for gestures often shorter than the fade).
    glow = carrier.metadata?.stowed ? 0 : stepLit(glow, lit, scene.getEngine().getDeltaTime() / 1000);
    shine.dim(glow);
    shown = carrier.isEnabled() && glow > 0;
    halo.setEnabled(shown);
    if (!shown) return;
    anchor.computeWorldMatrix(true).decompose(scale);
    const unit = Math.abs(scale.y);
    halo.scaling.setAll(def.size * unit * (1 + 0.6 * power));
    halo.position.copyFrom(anchor.getAbsolutePosition());
    // In front of what glows, whatever side it is seen from: the halo lights it up too, not only what is around it.
    const camera = scene.activeCamera;
    if (camera) {
      camera.globalPosition.subtractToRef(halo.position, toCamera).normalize();
      halo.position.addInPlace(toCamera.scaleInPlace(def.depth * unit));
    }
    const breath = 0.9 + 0.1 * Math.sin(performance.now() / 600);
    material.setFloat("strength", Math.min(1, (GLOW_DAY + (GLOW_NIGHT - GLOW_DAY) * night) * (1 + power)) * glow * breath * share);
  });
  return {
    tint: (color, amount) => {
      power = amount;
      Color3.LerpToRef(def.color, color, Math.min(1, amount * 2), mixed);
      material.setColor3("color", mixed);
    },
    strength: (value) => {
      share = value;
    },
    position: (out) => {
      refreshUp(anchor);
      return out.copyFrom(anchor.getAbsolutePosition());
    },
    shadowCasters: [],
    setNight: (value) => {
      night = Math.max(0, Math.min(1, value));
    },
    setLit: (value) => {
      // The first call sets it at once: a character built dead shows no light at all.
      if (!told) glow = value ? 1 : 0;
      told = true;
      lit = value;
    },
    lights: () => {},
    dispose: () => {
      if (disposed) return;
      disposed = true;
      observer.remove();
      halo.dispose();
      anchor.dispose();
      material.dispose();
      shine.dispose();
    },
  };
}

// Lights the beams on the bone (the character at rest, world matrices up to date; root: the model's root).
export function mountEyeBeams(scene: Scene, def: EyeBeamsDef, bone: TransformNode, root: TransformNode): EyeBeams {
  const { beam: material, glow: glowMaterial } = beamMaterials(scene, def.color ?? COLOR, def.length);
  const toBone = root.getWorldMatrix().multiply(bone.getWorldMatrix().clone().invert());
  const scale = new Vector3();
  bone.getWorldMatrix().decompose(scale);
  const unit = Math.abs(scale.y) || 1;
  const forward = Vector3.TransformNormal(Vector3.TransformNormal(new Vector3(...def.forward), root.getWorldMatrix()).normalize(), Matrix.Invert(bone.getWorldMatrix())).normalize();
  const nodes: TransformNode[] = [];
  const glows: Mesh[] = [];
  for (const eye of def.eyes) {
    const node = new TransformNode("eye-beam-at", scene);
    node.parent = bone;
    Vector3.TransformCoordinatesToRef(new Vector3(...eye), toBone, node.position);
    node.rotationQuaternion = new Quaternion();
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), forward, node.rotationQuaternion);
    // A cone of height 1 from its tip (the eye) up, its width at the end 1; scaled to the beam in meters.
    const beam = CreateCylinder("eye-beam", { height: 1, diameterTop: 1, diameterBottom: def.near / def.far, tessellation: 18, cap: Mesh.NO_CAP }, scene);
    // Sized in its vertices (meters), so that its normals stay right; only the bone's scale is undone.
    beam.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0).multiply(Matrix.Scaling(def.far, def.length, def.far)));
    beam.parent = node;
    beam.scaling.setAll(1 / unit);
    beam.material = material;
    beam.isPickable = false;
    nodes.push(node);
    // The glow at the eye.
    const glow = CreatePlane("eye-beam-glow", { size: 1 }, scene);
    glow.material = glowMaterial;
    glow.isPickable = false;
    glow.billboardMode = Mesh.BILLBOARDMODE_ALL;
    glow.parent = node;
    glow.scaling.setAll(def.glow / unit);
    glows.push(glow);
  }
  let disposed = false;
  let night = 0;
  let lit = true;
  let glow = 1;
  let told = false;
  const look = new Vector3();
  const show = () => {
    const from = nodes[0].getAbsolutePosition();
    Vector3.TransformNormalToRef(forward, bone.getWorldMatrix(), look);
    material.setFloat("strength", (BEAM_DAY + (BEAM_NIGHT - BEAM_DAY) * night) * glow * facingShare(scene, from, look.x, look.z));
    glowMaterial.setFloat("strength", 0.9 * glow);
    for (const node of nodes) node.setEnabled(glow > 0);
  };
  // The fade when they go out or light up again, and as they turn towards the camera.
  const observer = scene.onBeforeRenderObservable.add(() => {
    glow = stepLit(glow, lit, scene.getEngine().getDeltaTime() / 1000);
    show();
  });
  return {
    setNight: (value) => {
      night = Math.max(0, Math.min(1, value));
      show();
    },
    setLit: (value) => {
      // The first call sets it at once: a character built dead shows no fire at all.
      if (!told) glow = value ? 1 : 0;
      told = true;
      lit = value;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      observer.remove();
      for (const node of nodes) node.dispose(false, false);
      material.dispose();
      glowMaterial.dispose();
    },
  };
}

// World matrices up to date from the top of the chain.
export function refreshUp(node: TransformNode) {
  const parent = node.parent as TransformNode | null;
  if (parent) refreshUp(parent);
  node.computeWorldMatrix(true);
}
