import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import type { SpellLight } from "./spellLights";

// A halo: a soft round glow, added to what is behind it.
Effect.ShadersStore.softHaloVertexShader = `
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

Effect.ShadersStore.softHaloFragmentShader = `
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
Effect.ShadersStore.itemGlowVertexShader = Effect.ShadersStore.softHaloVertexShader;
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

// Something a character wears that shines or moves by itself (a glow, a moon, a mount, the cloud of its hair): what the
// game tells it, and what it gives back.
export interface WornLight {
  // Its parts that cast a shadow without being among the character's meshes.
  shadowCasters?: Mesh[];
  setNight?(night: number): void;
  // Lit (true) or put out (false: the character is dead); it fades either way.
  setLit(lit: boolean): void;
  // Its bearer is under the ground (the Builder's Tunnel).
  setBuried?(buried: boolean): void;
  // Its bearer casts a spell.
  setCasting?(casting: boolean): void;
  lights?(out: SpellLight[]): void;
  dispose(): void;
}

// Seconds to go out, and to light up again.
const GO_OUT = 0.7;
const LIGHT_UP = 0.4;

// How lit it is (0 to 1), one step towards lit or out.
export function stepLit(value: number, lit: boolean, dt: number): number {
  return lit ? Math.min(1, value + dt / LIGHT_UP) : Math.max(0, value - dt / GO_OUT);
}

// An item's glow (ITEM_GLOWS) by day and at full night (0 to 1).
const GLOW_DAY = 0.5;
const GLOW_NIGHT = 0.75;

// A steady glow on an item, without a flame (the moon of the Shadow Arcanist's staff): a soft halo that breathes
// slowly. No light on the ground (the characters get only a few, kept for the spells).
export interface ItemGlowDef {
  // Its middle and how far it sticks out from there, in the item's space.
  at: [number, number, number];
  depth: number;
  // Radius of what glows and width of the halo, in the item's units.
  radius: number;
  size: number;
  color: Color3;
}

// By item (id of the editor's catalog).
export const ITEM_GLOWS: Record<string, ItemGlowDef> = {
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

// Turns the head of an item around its haft; as a WornLight, it follows the casts and the death of its bearer.
export function mountTurningHead(scene: Scene, def: { speed: number; casting: number }, head: TransformNode): WornLight {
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
    setLit: (value) => {
      lit = value;
    },
    setCasting: (value) => {
      casting = value;
    },
    dispose: () => {
      observer.remove();
    },
  };
}

// The material of a halo (each its own: it may be disposed with the character it hangs under).
export function glowMaterialOf(scene: Scene, color: Color3, shader = "softHalo"): ShaderMaterial {
  const material = new ShaderMaterial("worn-glow", scene, shader, {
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

// The meshes' own copies of the materials that shine (shared with the same thing on other characters), to dim them.
function ownShine(meshes: AbstractMesh[]) {
  const copies = new Map<PBRMaterial, { copy: PBRMaterial; full: Color3 }>();
  for (const mesh of meshes) {
    const source = mesh.material;
    if (!(source instanceof PBRMaterial) || !source.emissiveTexture) continue;
    let own = copies.get(source);
    if (!own) copies.set(source, (own = { copy: source.clone(`${source.name}-glow`), full: source.emissiveColor.clone() }));
    mesh.material = own.copy;
  }
  return {
    // 1: as bright as made, 0: dark.
    dim: (glow: number) => {
      for (const { copy, full } of copies.values()) full.scaleToRef(glow, copy.emissiveColor);
    },
    // The copies' textures are light copies too, which share their image with the original's.
    dispose: () => {
      for (const { copy } of copies.values()) copy.dispose(false, true);
    },
  };
}

// How much the camera looks at a point from above, 0 (face to face: the lobby, the portraits) to 1 (the arena). By the sine
// of its height: 0.2 and below, 0.4 and above (all over the screen in the arena, where it is 0.4 in its top corners).
export function seenFromAbove(scene: Scene, at: Vector3): number {
  const from = scene.activeCamera?.globalPosition;
  if (!from) return 1;
  const height = (from.y - at.y) / (Vector3.Distance(from, at) || 1);
  return Math.min(1, Math.max(0, (height - 0.2) / 0.2));
}

// Makes an item glow (carrier: its attachment node, its meshes already under it). It goes dark, the bright parts of its
// texture included, when the character is dead and while the item is on its back (metadata.stowed, see stowItem).
export interface ItemGlow extends WornLight {
  setNight(night: number): void;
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
      refreshWorld(anchor);
      return out.copyFrom(anchor.getAbsolutePosition());
    },
    setNight: (value) => {
      night = Math.max(0, Math.min(1, value));
    },
    setLit: (value) => {
      // The first call sets it at once: a character built dead shows no light at all.
      if (!told) glow = value ? 1 : 0;
      told = true;
      lit = value;
    },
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
