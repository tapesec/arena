import { Constants } from "@babylonjs/core/Engines/constants";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { SPINNING_PROP_FILES } from "./spinningPropFiles";

// Parts that turn all the time on top of a full Tripo model (Dawn characters, decided on 2026-12-22: each carries
// something that turns and throws a moving shadow on the ground). By day the part casts its real shadow (it is one of
// the character's meshes, see Shadows); at night that shadow is gone, so a dark print of the part is laid on the
// ground under it, turning with it, as dark as the night is deep (see setNight). It was golden at first; the user
// wants a shadow, black, not a light (2026-12-22).
export interface SpinningPropDef {
  // File of the part, next to the model (custom/ in the appearance editor). Its origin is where it sits on the bone;
  // it turns around its own up axis.
  file: string;
  bone: string;
  // Height above the bone at rest (meters of the model, before its scale).
  lift: number;
  scale: number;
  // Radians per second.
  speed: number;
  // Reach of the part from its axis (meters of the part's file): the size of its print on the ground.
  reach: number;
  // Draws the print (center in the middle, reach at the edge), white on transparent: its alpha is the shadow (PRINT).
  print: (ctx: CanvasRenderingContext2D, size: number) => void;
}

// Shadow print at night: color, and opacity at full night.
const PRINT = { color: "#000000", strength: 0.6 };
const PRINT_SIZE = 256;
// Above the ground, under the other ground marks.
const PRINT_LIFT = 0.03;
const RIGHT = Vector3.RightReadOnly;

// The windmill sails of the Dawn Guardian (scripts/build-windmill-rotor.mjs): four beams with their canvas, a hub.
// The canvas is drawn on both sides of the beam (the print has no handedness: the mirrored model keeps it right).
function windmillPrint(ctx: CanvasRenderingContext2D, size: number) {
  const unit = size / 2 / 1.1;
  ctx.translate(size / 2, size / 2);
  ctx.fillStyle = "#fff";
  ctx.shadowColor = "#fff";
  ctx.shadowBlur = size * 0.04;
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    ctx.fillRect(0.06 * unit, -0.04 * unit, 1.0 * unit, 0.08 * unit);
    ctx.globalAlpha = 0.7;
    ctx.fillRect(0.34 * unit, -0.17 * unit, 0.72 * unit, 0.34 * unit);
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 0.18 * unit, 0, Math.PI * 2);
  ctx.fill();
}

// The board's sails (scripts/build-windmill-sails.py): a spar, five bars on one side of it from 0.34 to 1.06, a
// canvas between them. side: which side of the spar the bars are on, in the print's frame (the mirrored model).
const SAIL_SIDE = -1;
// The print's edge: the reach of its entry (spar tips at 1.14, and room for the blur).
const SAILS_PRINT_EDGE = 1.2;
function windmillSailsPrint(ctx: CanvasRenderingContext2D, size: number) {
  const unit = size / 2 / SAILS_PRINT_EDGE;
  ctx.translate(size / 2, size / 2);
  ctx.fillStyle = "#fff";
  ctx.shadowColor = "#fff";
  ctx.shadowBlur = size * 0.03;
  const inner = 0.34, outer = 1.06, reach = 0.36, bars = 5;
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    ctx.scale(1, SAIL_SIDE);
    ctx.globalAlpha = 1;
    ctx.fillRect(0.06 * unit, -0.035 * unit, 1.08 * unit, 0.07 * unit);
    for (let b = 0; b < bars; b++) ctx.fillRect((inner + ((outer - inner) * b) / (bars - 1) - 0.017) * unit, 0, 0.034 * unit, reach * unit);
    // The canvas, lighter, its outer edge cut in between the bars.
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.moveTo(inner * unit, 0);
    ctx.lineTo(outer * unit, 0);
    ctx.lineTo(outer * unit, (reach - 0.02) * unit);
    for (let b = bars - 2; b >= 0; b--) {
      const x0 = inner + ((outer - inner) * b) / (bars - 1);
      const x1 = inner + ((outer - inner) * (b + 1)) / (bars - 1);
      ctx.quadraticCurveTo(((x0 + x1) / 2) * unit, (reach - 0.12) * unit, x0 * unit, (reach - 0.02) * unit);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(0, 0, 0.2 * unit, 0, Math.PI * 2);
  ctx.fill();
}

// By full model (key of CUSTOM_MODELS).
export const SPINNING_PROPS: Record<string, SpinningPropDef> = {
  Gardien_Aube: { file: SPINNING_PROP_FILES.Gardien_Aube, bone: "Head", lift: 0.39, scale: 0.75, speed: 1.4, reach: 1.09, print: windmillPrint },
  // On the tower's own bone (its pieces are rigid on spine_01): the sails stay square on the crown.
  Gardien_Aube_Pieces: { file: SPINNING_PROP_FILES.Gardien_Aube_Pieces, bone: "spine_01", lift: 1.21, scale: 0.95, speed: 1.4, reach: SAILS_PRINT_EDGE, print: windmillSailsPrint },
};

export interface SpinningProp {
  meshes: AbstractMesh[];
  // 0 by day, 1 at full night: the shadow print under the part, laid at the height of the ground there (ground; by
  // default that of the character, wrong while it is in the air).
  setNight(night: number, ground?: number): void;
  dispose(): void;
}

// Hangs the part on its bone (the character at rest, world matrices up to date), upright and turned as the character,
// and makes it turn. parent: the node of the character (on the ground, but for leaps and knockbacks).
export function mountSpinningProp(
  scene: Scene,
  def: SpinningPropDef,
  asset: AssetContainer,
  bone: TransformNode,
  root: TransformNode,
  parent: TransformNode,
): SpinningProp {
  const rootScale = new Vector3();
  const rootRotation = new Quaternion();
  root.getWorldMatrix().decompose(rootScale, rootRotation);
  const unit = Math.abs(rootScale.y);
  const point = bone.getAbsolutePosition().add(new Vector3(0, def.lift * unit, 0));
  const world = Matrix.Compose(rootScale.scale(def.scale), rootRotation, point);
  const local = world.multiply(bone.getWorldMatrix().clone().invert());
  const attach = new TransformNode("spinning-prop", scene);
  attach.parent = bone;
  attach.rotationQuaternion = new Quaternion();
  local.decompose(attach.scaling, attach.rotationQuaternion, attach.position);
  attach.scaling.set(Math.abs(attach.scaling.x), Math.abs(attach.scaling.y), Math.abs(attach.scaling.z));
  const spin = new TransformNode("spinning-prop-spin", scene);
  spin.parent = attach;

  const instance = asset.instantiateModelsToScene((name) => name, false, { doNotInstantiate: true });
  for (const node of instance.rootNodes) {
    if (node.name === "__root__") {
      for (const child of node.getChildren()) (child as TransformNode).parent = spin;
      node.dispose();
    } else (node as TransformNode).parent = spin;
  }
  const meshes = spin.getChildMeshes(false);

  // The print: a flat square under the part, drawn once (shared by nobody: one per character, few at once).
  const radius = def.reach * def.scale * unit;
  const print = CreateGround("spinning-prop-print", { width: radius * 2, height: radius * 2 }, scene);
  print.isPickable = false;
  const texture = new DynamicTexture("spinning-prop-print", { width: PRINT_SIZE, height: PRINT_SIZE }, scene, true);
  texture.hasAlpha = true;
  const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, PRINT_SIZE, PRINT_SIZE);
  def.print(ctx, PRINT_SIZE);
  texture.update();
  const material = new StandardMaterial("spinning-prop-print", scene);
  material.diffuseTexture = texture;
  material.useAlphaFromDiffuseTexture = true;
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.emissiveColor = Color3.FromHexString(PRINT.color);
  material.disableLighting = true;
  material.disableDepthWrite = true;
  material.alphaMode = Constants.ALPHA_COMBINE;
  material.zOffset = -1;
  print.material = material;
  print.setEnabled(false);

  let night = 0;
  let ground: number | undefined;
  const axis = new Vector3();
  const observer = scene.onBeforeRenderObservable.add(() => {
    spin.rotation.y += def.speed * (scene.getEngine().getDeltaTime() / 1000);
    const shown = night > 0.02 && parent.isEnabled() && attach.isEnabled();
    print.setEnabled(shown);
    if (!shown) return;
    // Under the part, on the ground, turned as it is seen turning (its world axis, whatever the mirroring of the model).
    spin.computeWorldMatrix(true);
    const at = spin.getAbsolutePosition();
    print.position.set(at.x, (ground ?? parent.getAbsolutePosition().y) + PRINT_LIFT, at.z);
    Vector3.TransformNormalToRef(RIGHT, spin.getWorldMatrix(), axis);
    print.rotation.y = Math.atan2(-axis.z, axis.x);
    print.visibility = night * PRINT.strength;
  });

  return {
    meshes,
    setNight: (value, groundY) => {
      night = Math.max(0, Math.min(1, value));
      ground = groundY;
    },
    dispose: () => {
      observer.remove();
      // Its material and texture with it.
      print.dispose(false, true);
      attach.dispose(false, false);
    },
  };
}
