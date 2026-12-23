import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { assetUrl } from "../assets";
import { INSIGNIA_FILES } from "./controlFiles";

// A cape driven in code (the skeletons have no cape bones, and a skinned cape would stretch with the animations):
// a sheet hung from a bone, wrapped around the back as an arc, made of a chain of rows. Each frame the chain swings
// back with the speed of the character (and a little when it turns), flutters along its length, and settles back
// with a spring. Built in world space, rebuilt every frame (a few dozen vertices): no transform to fight with the
// mirrored models.
export interface CapeDef {
  // Bone it hangs from (the anchor turns with it: the tower's strike turns the cape too).
  bone: string;
  // Anchor height above the bone, and how far behind its axis (meters of the model, before its scale).
  lift: number;
  back: number;
  // Radius of the arc it makes around the back, and its half angle (radians).
  radius: number;
  spread: number;
  // Hanging length (meters of the model), and how much it widens towards the hem (radius added at the bottom).
  length: number;
  flare: number;
  // Lean out at rest (radians from the vertical: clears a wall that widens downwards).
  rest: number;
  // Color, sRGB hex (the cloth, or under the insignia).
  color: string;
  // The camp's insignia painted on it (index in INSIGNIA_FILES: a blue banner with its gold sun for the Dawn).
  insignia?: number;
  // The Dusk's capes (2026-12-23): a softer cloth that hangs from the shoulders whatever the lean of the body, ripples
  // from top to bottom, with its own cut at the hem and a plain silver crescent (the camp's grinning moon was a joke
  // on these quiet watchmen, and one stiff board for all three made them look alike).
  cut?: "torn" | "round" | "swallowtail";
}

// Length of the cloth along its width (u from 0 to 1), as a share of the cape's.
const CUTS: Record<NonNullable<CapeDef["cut"]>, (u: number) => number> = {
  // Burnt and torn: uneven strips.
  torn: (u) => [0.86, 1, 0.74, 0.93, 0.8, 1, 0.68, 0.9, 0.78, 1, 0.72, 0.96, 0.82][Math.round(u * 12)],
  round: (u) => 0.6 + 0.4 * Math.sin(Math.PI * u),
  swallowtail: (u) => 0.74 + 0.26 * Math.abs(2 * u - 1),
};

// By full model (key of CUSTOM_MODELS).
export const CAPES: Record<string, CapeDef> = {
  // Under the crown, down the back of the tower to the base ring (the wall widens: 0.31 to 0.41 m).
  // At rest it clears the wall, its proud bricks and the base ring (0.46 m), with room for the sway.
  Gardien_Aube_Pieces: { bone: "spine_01", lift: 0.86, back: 0.37, radius: 0.38, spread: 0.8, length: 0.8, flare: 0.14, rest: 0.24, color: "#2f5fb3", insignia: 0 },
  // The Dusk Guardian's brazier: purple, torn, the Dusk's crescent, from under the shoulders (1.22) down to mid-thigh; its
  // back plates stand 0.36 to 0.39 m behind the spine's axis.
  Gardien_Braise: { bone: "spine_05", lift: 0.1, back: 0.45, radius: 0.4, spread: 0.8, length: 0.95, flare: 0.16, rest: 0.38, color: "#4a2470", cut: "torn" },
  // The Dusk Arcanist's lighthouse: a swallowtail, cut for its slim tower, from under the balcony (1.27) down over the
  // tunic, whose back goes from 0.17 to 0.24 m.
  Arcaniste_Phare: { bone: "spine_05", lift: 0.12, back: 0.21, radius: 0.24, spread: 0.9, length: 0.98, flare: 0.1, rest: 0.14, color: "#5a2d8c", cut: "swallowtail" },
  // The Dusk Priest's ember jar: short and round, blue-gray, wide, from under the scarf (1.24) over the mantle and the basket, whose
  // backs stand 0.45 and 0.49 m behind.
  Pretre_Bocal: { bone: "spine_03", lift: 0.38, back: 0.47, radius: 0.5, spread: 0.72, length: 0.72, flare: 0.1, rest: 0.1, color: "#33506b", cut: "round" },
};

const ROWS = 9;
const COLUMNS = 9;
// Swing back per meter per second of speed (radians), and its most.
const SWING_PER_SPEED = 0.12;
const SWING_MAX = 1.05;
// Spring towards the target swing (per second), flutter (radians at full swing, waves per second, along the cape).
const SPRING = 6;
const FLUTTER = 0.22;
const FLUTTER_RATE = 7;
const FLUTTER_WAVE = 1.4;
// The soft cloth: thrown back less, waving more, each row following the one above (per second).
const SOFT_SWING = 0.72;
const SOFT_FLUTTER = 0.42;
const FOLLOW = 26;
// A slight breeze at rest.
const BREEZE = 0.035;

// Plain cloth, darker towards the hem, with a silver crescent and a thin border.
function crescentCloth(scene: Scene, color: string): DynamicTexture {
  const [w, h] = [256, 384];
  const texture = new DynamicTexture("cape-cloth", { width: w, height: h }, scene, true);
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "rgba(255, 255, 255, 0.1)");
  shade.addColorStop(0.5, "rgba(0, 0, 0, 0)");
  shade.addColorStop(1, "rgba(8, 4, 24, 0.55)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#cfd3ea";
  ctx.beginPath();
  ctx.arc(w / 2, h * 0.36, 52, 0.62, Math.PI * 2 - 0.62);
  ctx.arc(w / 2 + 26, h * 0.36, 34, Math.PI * 2 - 1.08, 1.08, true);
  ctx.fill();
  ctx.fillRect(0, 0, 7, h);
  ctx.fillRect(w - 7, 0, 7, h);
  texture.update();
  return texture;
}

export interface SwingingCape {
  meshes: Mesh[];
  dispose(): void;
}

// Hangs the cape (the character at rest, world matrices up to date). forward: where the character faces at rest
// (world, on the ground plane).
export function mountCape(scene: Scene, def: CapeDef, bone: TransformNode, root: TransformNode, parent: TransformNode, forward: Vector3): SwingingCape {
  const rootScale = new Vector3();
  root.getWorldMatrix().decompose(rootScale);
  const unit = Math.abs(rootScale.y);
  // The back and the up of the character, in the bone's frame (they then turn with the bone).
  const inverse = bone.getWorldMatrix().clone().invert();
  const backWorld = forward.scale(-1);
  backWorld.y = 0;
  backWorld.normalize();
  const localBack = Vector3.TransformNormal(backWorld, inverse).normalize();
  const localUp = Vector3.TransformNormal(Vector3.Up(), inverse).normalize();

  const soft = !!def.cut;
  const columns = soft ? 13 : COLUMNS;
  const lengths = Array.from({ length: columns }, (_, c) => (def.cut ? CUTS[def.cut](c / (columns - 1)) : 1));
  const mesh = new Mesh("cape", scene);
  const positions = new Float32Array(ROWS * columns * 3);
  const indices: number[] = [];
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < columns - 1; c++) {
      const a = r * columns + c, b = a + 1, d = a + columns, e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }
  const normals = new Float32Array(positions.length);
  // The banner over the whole cape, its top under the crown (Babylon flips the image: v = 1 at its top).
  const uvs = new Float32Array(ROWS * columns * 2);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < columns; c++) {
      uvs[(r * columns + c) * 2] = c / (columns - 1);
      uvs[(r * columns + c) * 2 + 1] = 1 - (r / (ROWS - 1)) * lengths[c];
    }
  }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.uvs = uvs;
  data.applyToMesh(mesh, true);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  const material = new PBRMaterial("cape", scene);
  if (def.insignia !== undefined && INSIGNIA_FILES[def.insignia]) {
    material.albedoTexture = new Texture(assetUrl(INSIGNIA_FILES[def.insignia]), scene);
    material.albedoColor = Color3.White();
  } else material.albedoColor = Color3.FromHexString(def.color).toLinearSpace();
  if (def.cut) {
    material.albedoTexture = crescentCloth(scene, def.color);
    material.albedoColor = Color3.White();
  }
  material.metallic = 0;
  material.roughness = 0.95;
  material.backFaceCulling = false;
  material.twoSidedLighting = true;
  mesh.material = material;

  const back = new Vector3(), up = new Vector3(), side = new Vector3(), anchor = new Vector3();
  const lastPosition = parent.getAbsolutePosition().clone();
  const lastBack = backWorld.clone();
  let swing = 0;
  const swings = new Float32Array(ROWS);
  const downs = new Float32Array(ROWS), outs = new Float32Array(ROWS);
  let time = 0;
  const world = new Matrix();

  const update = () => {
    const dt = Math.min(scene.getEngine().getDeltaTime() / 1000, 0.1);
    time += dt;
    const enabled = parent.isEnabled();
    mesh.setEnabled(enabled);
    if (!enabled) return;
    bone.computeWorldMatrix(true);
    world.copyFrom(bone.getWorldMatrix());
    Vector3.TransformNormalToRef(localBack, world, back);
    Vector3.TransformNormalToRef(localUp, world, up);
    back.normalize();
    up.normalize();
    // Upright cloth on a leaning body; it lies down with it (dead).
    if (soft && up.y > 0.5) {
      Vector3.LerpToRef(up, Vector3.UpReadOnly, Math.min(1, (up.y - 0.5) / 0.25), up);
      up.normalize();
      back.subtractInPlace(up.scale(Vector3.Dot(back, up))).normalize();
    }
    Vector3.CrossToRef(up, back, side);
    side.normalize();
    // Speed along the forward direction (running forwards throws it back most), plus turning.
    const position = parent.getAbsolutePosition();
    const velocity = position.subtract(lastPosition).scaleInPlace(dt > 0 ? 1 / dt : 0);
    velocity.y = 0;
    lastPosition.copyFrom(position);
    const forwardSpeed = Math.max(0, -Vector3.Dot(velocity, back));
    const sideSpeed = Math.abs(Vector3.Dot(velocity, side));
    const turning = dt > 0 ? Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(back, lastBack)))) / dt : 0;
    lastBack.copyFrom(back);
    const target = Math.min(soft ? SOFT_SWING : SWING_MAX, (forwardSpeed + 0.5 * sideSpeed) * SWING_PER_SPEED + 0.08 * turning);
    swing += (target - swing) * Math.min(1, SPRING * dt);

    anchor.copyFrom(bone.getAbsolutePosition()).addInPlace(up.scale(def.lift * unit));
    const segment = (def.length * unit) / (ROWS - 1);
    const flutter = (soft ? SOFT_FLUTTER * (swing / SOFT_SWING) : FLUTTER * (swing / SWING_MAX)) + BREEZE;
    swings[0] = swing;
    for (let r = 1; r < ROWS; r++) swings[r] = soft ? swings[r] + (swings[r - 1] - swings[r]) * (1 - Math.exp(-FOLLOW * dt)) : swing;
    // Down the chain: each row hangs from the one above, at an angle from the vertical that grows with the swing
    // (the hem flies higher than the top) and waves.
    let down = 0, out = 0;
    for (let r = 0; r < ROWS; r++) {
      const along = r / (ROWS - 1);
      if (r > 0) {
        // The soft cloth flies from its top and falls back towards its hem: a belly, not a board.
        const angle = def.rest + swings[r] * (soft ? 1.05 - 0.6 * along : 0.55 + 0.45 * along) + flutter * along * Math.sin(time * FLUTTER_RATE - along * FLUTTER_WAVE * Math.PI * 2);
        down += Math.cos(angle) * segment;
        out += Math.sin(angle) * segment;
      }
      downs[r] = down;
      outs[r] = out;
    }
    for (let r = 0; r < ROWS; r++) {
      const along = r / (ROWS - 1);
      const radius = (def.radius + def.flare * along) * unit;
      for (let c = 0; c < columns; c++) {
        // A shorter strip ends higher along the same fall.
        const row = r * lengths[c], low = Math.floor(row), high = Math.min(ROWS - 1, low + 1), part = row - low;
        const down = downs[low] + (downs[high] - downs[low]) * part;
        const out = outs[low] + (outs[high] - outs[low]) * part;
        const phi = (c / (columns - 1) - 0.5) * 2 * def.spread;
        // A little ripple across, with the flutter.
        const ripple = flutter * 0.04 * unit * along * Math.sin(time * FLUTTER_RATE * 1.3 + c * 1.1);
        const across = Math.sin(phi) * radius;
        const behind = (def.back - def.radius) * unit + Math.cos(phi) * radius + out + ripple;
        const i = (r * columns + c) * 3;
        positions[i] = anchor.x + side.x * across + back.x * behind - up.x * down;
        positions[i + 1] = anchor.y + side.y * across + back.y * behind - up.y * down;
        positions[i + 2] = anchor.z + side.z * across + back.z * behind - up.z * down;
      }
    }
    mesh.updateVerticesData(VertexBuffer.PositionKind, positions, false, false);
    VertexData.ComputeNormals(positions, indices, normals);
    mesh.updateVerticesData(VertexBuffer.NormalKind, normals, false, false);
    mesh.refreshBoundingInfo();
  };
  update();
  const observer = scene.onBeforeRenderObservable.add(update);

  return {
    meshes: [mesh],
    dispose: () => {
      observer.remove();
      mesh.dispose(false, true);
    },
  };
}
