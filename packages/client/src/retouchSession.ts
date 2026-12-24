import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { GizmoManager } from "@babylonjs/core/Gizmos/gizmoManager";
import { PositionGizmo } from "@babylonjs/core/Gizmos/positionGizmo";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateLineSystem } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { UtilityLayerRenderer } from "@babylonjs/core/Rendering/utilityLayerRenderer";
import type { Scene } from "@babylonjs/core/scene";
import { clipTiming, editedClip, type ClipEdit } from "./game/animationEdits";
import type { CharacterInstance } from "./game/characterAssets";

// « Retouche » tab of animation-lab.html (decided on 2026-12-22): one clip of the character played by hand (play,
// pause, any moment), its skeleton shown as points and lines, a bone picked with a double click, and the clip rebuilt
// with its touch-ups as they are made (see animationEdits.ts).

// Size of the points of the bones (m), and how near the pointer a double click picks one (pixels).
const POINT = 0.045;
const PICK_RADIUS = 28;
// Bones not shown: the inverse kinematics helpers of the Unreal skeleton.
const HIDDEN_BONES = /^ik_/;
// The bones of the fingers: hidden unless asked (they crowd the hands).
export const FINGER_BONES = /^(thumb|index|middle|ring|pinky)_/;

// What the panel gives the 3D handle: the turn of a bone now (degrees, its point of change or between two), and where
// the turn set with the handle goes (a point of change at the current moment).
export interface TurnHooks {
  current(bone: string): [number, number, number];
  write(bone: string, degrees: [number, number, number]): void;
  // Several bones at once (one rebuild of the clip).
  writeMany(turns: [string, [number, number, number]][]): void;
  // The move of a bone now (EditKey.p, parent's space), and a point of change moving it (its turn kept).
  offset(bone: string): [number, number, number];
  writeOffset(bone: string, p: [number, number, number]): void;
}

const DEG = Math.PI / 180;

// The angles (degrees) of a turn nearest to the previous ones: of its two Euler solutions, each angle moved by whole
// laps. The touch-ups blend angles between points, so a ring dragged past half a lap must not jump to the other side.
function continuousAngles(turn: Quaternion, previous: readonly number[]): [number, number, number] {
  const e = turn.toEulerAngles();
  const a = [e.x / DEG, e.y / DEG, e.z / DEG];
  const b = [180 - a[0], a[1] + 180, a[2] + 180];
  const near = (angles: number[]) => angles.map((v, i) => v + 360 * Math.round((previous[i] - v) / 360));
  const cost = (angles: number[]) => angles.reduce((sum, v, i) => sum + (v - previous[i]) ** 2, 0);
  const [na, nb] = [near(a), near(b)];
  const best = cost(na) <= cost(nb) ? na : nb;
  return best.map((v) => Math.round(v * 10) / 10) as [number, number, number];
}

// Inverse kinematics (decided on 2026-12-22): the end of a limb, moved with arrows, and the two bones above it bent to
// reach it, the middle joint on the side it bent at the start; the end keeps its orientation in the world.
const IK_CHAINS: Record<string, [string, string]> = {
  hand_r: ["upperarm_r", "lowerarm_r"],
  hand_l: ["upperarm_l", "lowerarm_l"],
  foot_r: ["thigh_r", "calf_r"],
  foot_l: ["thigh_l", "calf_l"],
};
export const IK_ENDS = Object.keys(IK_CHAINS);

// Look-at controller (« Regard »): a target in front of the face, the neck and the head turned to face it, the neck
// taking this share of the turn.
export const LOOK_BONES = ["neck_01", "neck_02", "Head"];
const LOOK_NECK_SHARE = 0.4;
// How far in front of the face the target starts (m).
const LOOK_DISTANCE = 0.6;
// Body controller (« Corps »): the bone moved with arrows (the whole body above the root follows).
export const BODY_BONE = "pelvis";
// Pole of an IK chain: how far its marker sits from the middle joint, as a share of the limb's length.
const POLE_REACH = 0.5;

// Closing the fingers (« Fermer les doigts »): the fist of the library's clips (Sword_Idle, Punch_Jab), measured
// against the rest pose: each joint of the four fingers turned about its own X axis by about 77°; the thumb less.
// From 0 (the rest pose, fingers straight) to 1 (the fist), whatever the clip does with them.
const FIST: { bone: RegExp; axis: (side: "l" | "r") => Vector3; degrees: number }[] = [
  { bone: /^(index|middle|ring|pinky)_0[123]_[lr]$/, axis: () => new Vector3(1, 0, 0), degrees: 77 },
  { bone: /^thumb_01_[lr]$/, axis: (side) => new Vector3(0.55, side === "r" ? 0.8 : -0.8, side === "r" ? -0.23 : 0.23), degrees: 12 },
  { bone: /^thumb_02_[lr]$/, axis: () => new Vector3(1, 0, 0), degrees: 20 },
  { bone: /^thumb_03_[lr]$/, axis: () => new Vector3(1, 0, 0), degrees: 60 },
];
// The bone the closing of a hand is read on (the panel's slider).
const CURL_PROBE = "index_02_";

// One bone of a drag: its rotation in the clip without its touch-up, and the angles last written.
interface DragBone {
  bone: TransformNode;
  clip: Quaternion;
  last: [number, number, number];
}

// The rotation taking one direction to another (shortest way), as a matrix applied after a world matrix.
function turnBetween(from: Vector3, to: Vector3): Matrix {
  const q = new Quaternion();
  Quaternion.FromUnitVectorsToRef(from.normalizeToNew(), to.normalizeToNew(), q);
  const m = new Matrix();
  q.toRotationMatrix(m);
  return m;
}

function rotationOf(m: Matrix): Quaternion {
  const q = new Quaternion();
  m.decompose(undefined, q);
  return q;
}

export class RetouchSession {
  clip: string | null = null;
  // Seconds from the start of the clip.
  time = 0;
  playing = true;
  speed = 1;
  showOriginal = false;
  boneMode = true;
  showFingers = false;
  // Inverse kinematics on a selected hand or foot: arrows move it, the limb follows.
  ik = false;
  // Look-at on a selected neck or head bone: arrows move a target, the head faces it.
  look = false;
  // Body controller on the selected pelvis: arrows move it.
  body = false;
  selected: string | null = null;
  readonly bones: TransformNode[];
  hooks: TurnHooks | null = null;

  private active: AnimationGroup | null = null;
  private disposed = false;
  private points = new Map<string, Mesh>();
  private lines: LinesMesh | null = null;
  private pointMaterial: StandardMaterial;
  private selectedMaterial: StandardMaterial;
  // Three rings around the selected bone: dragging one turns the bone about that axis of its own frame.
  private gizmos: GizmoManager;
  private handle: TransformNode;
  private attachedTo: string | null = null;
  // While a ring is dragged: the bone, and its rotation in the clip without its touch-up, both at the drag start.
  // last: the angles last written (degrees), to keep the next ones continuous with them.
  private drag: { bone: TransformNode; clip: Quaternion; last: [number, number, number] } | null = null;
  // When the last drag ended (ms): the double click that may follow is not a pick.
  private dragEndedAt = 0;
  private handleMode: "rotate" | "move" | "look" | "body" = "rotate";
  // The pole of the IK chain shown (a marker with its own arrows, at the side the middle joint bends to).
  private pole: Mesh;
  private poleGizmo: PositionGizmo;
  private poleDragged = false;
  // Look-at drag: the bones, their world matrices and the head's position at the start, the start direction.
  private lookDrag: {
    neck: DragBone | null;
    head: DragBone;
    neckWorld: Matrix | null;
    neckParentWorld: Matrix | null;
    headWorld: Matrix;
    headParentWorld: Matrix;
    headPosition: Vector3;
    from: Vector3;
  } | null = null;
  // The face's direction in the head's frame (found once, from the feet: they point forward).
  private faceLocal: Vector3 | null = null;
  // Body drag: the bone's position at the start, its move then, and the inverse of its parent's world matrix.
  private bodyDrag: { start: Vector3; offset: [number, number, number]; parentInverse: Matrix } | null = null;
  // While the arrows are dragged: the chain at the drag start (bones, world matrices, joint positions).
  private ikDrag: {
    upper: DragBone;
    lower: DragBone;
    end: DragBone;
    parentWorld: Matrix;
    upperWorld: Matrix;
    lowerWorld: Matrix;
    endWorld: Matrix;
    root: Vector3;
    joint: Vector3;
    tip: Vector3;
  } | null = null;

  constructor(
    private scene: Scene,
    private instance: CharacterInstance,
    private canvas: HTMLCanvasElement,
    private onPick: (bone: string) => void,
  ) {
    const seen = new Set<TransformNode>();
    // (Not the joints of what it rides, moved in code.)
    for (const mesh of instance.meshes) {
      for (const bone of mesh.skeleton?.bones ?? []) {
        const node = bone.getTransformNode();
        if (node && instance.bones.get(node.name) === node && !seen.has(node) && !HIDDEN_BONES.test(node.name)) seen.add(node);
      }
    }
    this.bones = [...seen];
    this.pointMaterial = this.material("retouch-point", new Color3(0.35, 0.85, 1));
    this.selectedMaterial = this.material("retouch-selected", new Color3(1, 0.8, 0.2));
    for (const bone of this.bones) {
      const point = CreateSphere(`retouch-${bone.name}`, { diameter: POINT, segments: 6 }, scene);
      point.material = this.pointMaterial;
      point.isPickable = false;
      point.renderingGroupId = 1;
      this.points.set(bone.name, point);
    }
    canvas.addEventListener("dblclick", this.pick);
    this.handle = new TransformNode("retouch-handle", scene);
    this.handle.rotationQuaternion = new Quaternion();
    // Layers of this scene (the default ones follow the last scene made in the page); GizmoManager frees them.
    const layer = new UtilityLayerRenderer(scene);
    const depthLayer = new UtilityLayerRenderer(scene);
    depthLayer.utilityLayerScene.autoClearDepthAndStencil = false;
    this.gizmos = new GizmoManager(scene, 1, layer, depthLayer);
    this.gizmos.usePointerToAttachGizmos = false;
    this.gizmos.rotationGizmoEnabled = true;
    const rings = this.gizmos.gizmos.rotationGizmo!;
    rings.updateGizmoRotationToMatchAttachedMesh = true;
    rings.scaleRatio = 0.7;
    rings.onDragStartObservable.add(this.dragStart);
    rings.onDragObservable.add(this.dragMove);
    rings.onDragEndObservable.add(this.dragEnd);
    this.gizmos.positionGizmoEnabled = true;
    const arrows = this.gizmos.gizmos.positionGizmo!;
    arrows.updateGizmoRotationToMatchAttachedMesh = false;
    arrows.scaleRatio = 0.7;
    arrows.onDragStartObservable.add(this.arrowsStart);
    arrows.onDragObservable.add(this.arrowsMove);
    arrows.onDragEndObservable.add(this.arrowsEnd);
    this.gizmos.positionGizmoEnabled = false;
    this.gizmos.attachToNode(null);
    // The pole: a marker of its own, with arrows on the same layer.
    this.pole = CreateSphere("retouch-pole", { diameter: POINT * 1.6, segments: 8 }, scene);
    this.pole.material = this.material("retouch-pole", new Color3(1, 0.35, 0.85));
    this.pole.isPickable = false;
    this.pole.renderingGroupId = 1;
    this.pole.setEnabled(false);
    this.poleGizmo = new PositionGizmo(layer);
    this.poleGizmo.updateGizmoRotationToMatchAttachedMesh = false;
    this.poleGizmo.scaleRatio = 0.5;
    this.poleGizmo.onDragStartObservable.add(this.poleStart);
    this.poleGizmo.onDragObservable.add(this.poleMove);
    this.poleGizmo.onDragEndObservable.add(this.poleEnd);
    // Nothing else plays while the tab is open, until a clip is picked.
    this.stopAll();
  }

  // Whether another clip of the character than this one has been started.
  private intruder(group: AnimationGroup | null): boolean {
    // (A clip with no track on this model never starts: not taken for an intruder each frame.)
    if (group && group.targetedAnimations.length && !group.isStarted) return true;
    for (const other of this.instance.animations.values()) if (other !== group && other.isStarted) return true;
    for (const other of this.instance.editSources?.values() ?? []) if (other !== group && other.isStarted) return true;
    return false;
  }

  private stopAll() {
    for (const group of this.instance.animations.values()) group.stop();
    for (const group of this.instance.editSources?.values() ?? []) group.stop();
  }

  private material(name: string, color: Color3): StandardMaterial {
    const material = new StandardMaterial(name, this.scene);
    material.disableLighting = true;
    material.emissiveColor = color;
    return material;
  }

  get length(): number {
    const group = this.clip ? this.instance.animations.get(this.clip) : null;
    return group ? clipTiming(group).length : 0;
  }

  get fps(): number {
    const group = this.clip ? this.instance.animations.get(this.clip) : null;
    return group ? clipTiming(group).fps : 30;
  }

  open(clip: string) {
    if (this.clip === clip) return;
    this.clip = clip;
    this.time = 0;
    this.show(null);
  }

  // The clip rebuilt with its touch-ups (none: the clip as it was). The clip as it was is kept in editSources.
  setEdit(clip: string, written: ClipEdit | undefined) {
    const edit = this.instance.editFor ? this.instance.editFor(clip, written) : written;
    const sources = this.instance.editSources;
    const current = this.instance.animations.get(clip);
    if (this.disposed || !sources || !current) return;
    const source = sources.get(clip) ?? current;
    const empty = !edit || !Object.values(edit.bones).some((keys) => keys.length);
    const rest = this.instance.restRotations ?? new Map<string, Quaternion>();
    const next = empty ? source : editedClip(this.scene, source, edit, this.instance.bones, rest);
    if (current !== source && current !== next) {
      current.stop();
      current.dispose();
    }
    if (this.active === current) this.active = null;
    this.instance.animations.set(clip, next);
    if (empty) sources.delete(clip);
    else sources.set(clip, source);
  }

  // Every frame, from the stage: the clip at its time, and the skeleton over it.
  update(dt: number) {
    if (this.disposed) return;
    const clip = this.clip;
    const edited = clip ? this.instance.animations.get(clip) : undefined;
    const group = clip ? (this.showOriginal ? (this.instance.editSources?.get(clip) ?? edited) : edited) : undefined;
    if (group) {
      const { fps, length } = clipTiming(group);
      if (this.playing && length > 0) this.time = (this.time + dt * this.speed) % length;
      this.show(group);
      group.goToFrame(group.from + Math.min(this.time, length) * fps);
    } else this.show(null);
    this.drawSkeleton();
    this.placeHandle();
  }

  // Only this clip plays (held at the time set by update).
  private show(group: AnimationGroup | null) {
    // Shown again if the page played something else on the character meanwhile (the pose of the chosen ability).
    if (group === this.active && !this.intruder(group)) return;
    this.stopAll();
    this.active = group;
    if (!group) return;
    group.enableBlending = false;
    group.start(true, 1, group.from, group.to);
    group.pause();
  }

  private drawSkeleton() {
    const shown = this.boneMode;
    for (const bone of this.bones) bone.computeWorldMatrix(true);
    const lines: Vector3[][] = [];
    for (const bone of this.bones) {
      const point = this.points.get(bone.name)!;
      const visible = shown && this.visible(bone.name);
      point.setEnabled(visible);
      if (!visible) continue;
      point.position.copyFrom(bone.getAbsolutePosition());
      const selected = bone.name === this.selected;
      point.material = selected ? this.selectedMaterial : this.pointMaterial;
      point.scaling.setAll(selected ? 1.8 : 1);
      const parent = bone.parent as TransformNode | null;
      if (parent && this.points.has(parent.name) && this.visible(parent.name)) lines.push([parent.getAbsolutePosition().clone(), point.position.clone()]);
    }
    if (!shown || !lines.length) {
      this.lines?.setEnabled(false);
      return;
    }
    // The line system is remade when the number of lines changes (the fingers shown or not), else updated in place.
    if (this.lines && this.lines.getTotalVertices() === lines.length * 2) CreateLineSystem("retouch-lines", { lines, instance: this.lines }, this.scene);
    else {
      this.lines?.dispose();
      this.lines = CreateLineSystem("retouch-lines", { lines, updatable: true }, this.scene);
      this.lines.color = new Color3(0.35, 0.85, 1);
      this.lines.renderingGroupId = 1;
      this.lines.isPickable = false;
    }
    this.lines.setEnabled(true);
  }

  // A double click picks the bone whose point is nearest the pointer on the screen.
  private pick = (event: MouseEvent) => {
    // A double click on a ring is not a pick.
    if (!this.boneMode || this.dragging || this.gizmos.isHovered || this.poleGizmo.isHovered || performance.now() - this.dragEndedAt < 500) return;
    const engine = this.scene.getEngine();
    const camera = this.scene.activeCamera;
    if (!camera) return;
    const width = engine.getRenderWidth();
    const height = engine.getRenderHeight();
    const rect = this.canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) * width) / rect.width;
    const y = ((event.clientY - rect.top) * height) / rect.height;
    const viewport = camera.viewport.toGlobal(width, height);
    const transform = this.scene.getTransformMatrix();
    let best: string | null = null;
    let bestDistance = ((PICK_RADIUS * width) / rect.width) ** 2;
    for (const bone of this.bones) {
      if (!this.visible(bone.name)) continue;
      const screen = Vector3.Project(bone.getAbsolutePosition(), Matrix.IdentityReadOnly, transform, viewport);
      if (screen.z < 0 || screen.z > 1) continue;
      const distance = (screen.x - x) ** 2 + (screen.y - y) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = bone.name;
      }
    }
    if (best) {
      this.selected = best;
      this.onPick(best);
    }
  };

  visible(bone: string): boolean {
    return this.showFingers || !FINGER_BONES.test(bone) || bone === this.selected;
  }

  // The handle on the selected bone (followed each frame, except while dragged).
  private placeHandle() {
    // Not on the original clip: the touch-up turned would not be the one shown.
    const bone = this.boneMode && this.selected && !this.showOriginal ? this.bones.find((b) => b.name === this.selected) : undefined;
    const mode = bone ? this.modeOf(bone.name) : "rotate";
    const name = bone ? `${bone.name}:${mode}` : null;
    if (name !== this.attachedTo) {
      this.attachedTo = name;
      this.handleMode = mode;
      this.gizmos.rotationGizmoEnabled = mode === "rotate";
      this.gizmos.positionGizmoEnabled = mode !== "rotate";
      this.gizmos.attachToNode(bone ? this.handle : null);
      const pole = !!bone && mode === "move";
      this.pole.setEnabled(pole);
      this.poleGizmo.attachedMesh = pole ? this.pole : null;
    }
    if (bone && mode === "move" && !this.poleDragged) this.placePole(bone);
    if (!bone || this.dragging) return;
    const rotation = new Quaternion();
    bone.getWorldMatrix().decompose(undefined, rotation, this.handle.position);
    // The arrows follow the world's axes; the rings the bone's.
    if (mode === "rotate") this.handle.rotationQuaternion!.copyFrom(rotation);
    else this.handle.rotationQuaternion!.copyFrom(Quaternion.Identity());
    if (mode === "look") this.handle.position.copyFrom(this.lookTarget());
  }

  // What the handle of a bone does: rings (FK), or arrows for a controller set on for it.
  private modeOf(bone: string): "rotate" | "move" | "look" | "body" {
    const chain = IK_CHAINS[bone];
    if (this.ik && chain && this.node(chain[0]) && this.node(chain[1])) return "move";
    if (this.look && LOOK_BONES.includes(bone) && this.node("Head")) return "look";
    if (this.body && bone === BODY_BONE) return "body";
    return "rotate";
  }

  private get dragging(): boolean {
    return !!(this.drag || this.ikDrag || this.lookDrag || this.bodyDrag || this.poleDragged);
  }

  // The side the middle joint bends to, across the line from the root to dir; a limb held straight bends downwards
  // (else sideways).
  private static bendSide(root: Vector3, towards: Vector3, dir: Vector3, length: number): Vector3 {
    const across = (v: Vector3) => v.subtract(dir.scale(Vector3.Dot(v, dir)));
    let side = across(towards.subtract(root));
    if (side.lengthSquared() < 1e-4 * length * length) side = across(Vector3.Down());
    if (side.lengthSquared() < 1e-6) side = across(Vector3.Right());
    return side.normalize();
  }

  // The pole marker: beside the middle joint, on the side it bends to.
  private placePole(end: TransformNode) {
    const [upperName, lowerName] = IK_CHAINS[end.name];
    const upper = this.node(upperName)!;
    const lower = this.node(lowerName)!;
    const root = upper.getAbsolutePosition();
    const joint = lower.getAbsolutePosition();
    const tip = end.getAbsolutePosition();
    const upperLength = Vector3.Distance(root, joint);
    const length = upperLength + Vector3.Distance(joint, tip);
    const line = tip.subtract(root);
    if (line.lengthSquared() < 1e-10) return;
    // (The same test of a straight limb as the solver's.)
    const side = RetouchSession.bendSide(root, joint, line.normalize(), upperLength);
    this.pole.position.copyFrom(joint.add(side.scale(length * POLE_REACH)));
  }

  private node(name: string): TransformNode | undefined {
    return this.bones.find((b) => b.name === name);
  }

  // Stopped on a frame (the point of change goes there), the pose of that very frame shown.
  private holdFrame() {
    this.playing = false;
    const fps = this.fps;
    this.time = Math.round(this.time * fps) / fps;
    const group = this.clip ? this.instance.animations.get(this.clip) : undefined;
    if (group) {
      this.show(group);
      group.goToFrame(group.from + this.time * fps);
    }
  }

  // A bone at the drag start: shown rotation = clip rotation × turn (animationEdits.ts), so the clip rotation alone,
  // for the whole drag. A bone the clip does not move gets its track from its rest rotation.
  private dragBone(bone: TransformNode): DragBone {
    const start = this.hooks!.current(bone.name);
    const turn = Quaternion.FromEulerAngles(start[0] * DEG, start[1] * DEG, start[2] * DEG);
    const group = this.clip ? this.instance.animations.get(this.clip) : undefined;
    const source = (this.clip && this.instance.editSources?.get(this.clip)) || group;
    const tracked = source?.targetedAnimations.some((t) => t.target === bone && t.animation.targetProperty === "rotationQuaternion");
    const rest = this.instance.restRotations?.get(bone.name);
    const shown = bone.rotationQuaternion ?? Quaternion.FromEulerVector(bone.rotation);
    const clip = !tracked && rest ? rest.clone() : shown.multiply(Quaternion.Inverse(turn));
    return { bone, clip, last: [...start] };
  }

  // The touch-up of a bone giving it this local rotation.
  private turnFor(drag: DragBone, local: Quaternion): [string, [number, number, number]] {
    const angles = continuousAngles(Quaternion.Inverse(drag.clip).multiply(local), drag.last);
    drag.last = angles;
    return [drag.bone.name, angles];
  }

  // World matrices of a node and its ancestors, from the top (a parent's cached matrix may hold an older pose).
  private refresh(node: TransformNode) {
    const chain: TransformNode[] = [];
    for (let n: TransformNode | null = node; n; n = n.parent as TransformNode | null) chain.unshift(n);
    for (const n of chain) n.computeWorldMatrix(true);
  }

  // The arrows of the handle: what they move depends on the controller.
  private arrowsStart = () => {
    if (this.handleMode === "move") this.ikStart();
    else if (this.handleMode === "look") this.lookStart();
    else if (this.handleMode === "body") this.bodyStart();
  };

  private arrowsMove = () => {
    if (this.ikDrag) this.ikMove();
    else if (this.lookDrag) this.lookMove();
    else if (this.bodyDrag) this.bodyMove();
  };

  private arrowsEnd = () => {
    this.ikDrag = null;
    this.lookDrag = null;
    this.bodyDrag = null;
    this.dragEndedAt = performance.now();
  };

  // The chain of the selected hand or foot at the frame the points go to (null: no chain to move).
  private ikSnapshot(): NonNullable<RetouchSession["ikDrag"]> | null {
    const end = this.node(this.selected ?? "");
    const chain = end && IK_CHAINS[end.name];
    if (!end || !chain || !this.hooks || this.showOriginal || !this.clip) return null;
    const upper = this.node(chain[0]);
    const lower = this.node(chain[1]);
    const parent = upper?.parent as TransformNode | null;
    if (!upper || !lower || !parent) return null;
    this.holdFrame();
    this.refresh(end);
    return {
      upper: this.dragBone(upper),
      lower: this.dragBone(lower),
      end: this.dragBone(end),
      parentWorld: parent.getWorldMatrix().clone(),
      upperWorld: upper.getWorldMatrix().clone(),
      lowerWorld: lower.getWorldMatrix().clone(),
      endWorld: end.getWorldMatrix().clone(),
      root: upper.getAbsolutePosition().clone(),
      joint: lower.getAbsolutePosition().clone(),
      tip: end.getAbsolutePosition().clone(),
    };
  }

  private ikStart() {
    this.ikDrag = this.ikSnapshot();
    if (!this.ikDrag) return;
    this.handle.position.copyFrom(this.ikDrag.tip);
    this.handle.computeWorldMatrix(true);
  }

  private ikMove() {
    if (this.ikDrag) this.solveIk(this.ikDrag, this.handle.position, this.ikDrag.joint);
  }

  // The pole dragged: the chain solved again for the same end, the middle joint bending towards the pole.
  private poleStart = () => {
    const ik = this.ikSnapshot();
    if (!ik) return;
    this.poleDragged = true;
    this.ikDrag = ik;
  };

  private poleMove = () => {
    if (this.poleDragged && this.ikDrag) this.solveIk(this.ikDrag, this.ikDrag.tip, this.pole.position);
  };

  private poleEnd = () => {
    this.poleDragged = false;
    this.ikDrag = null;
    this.dragEndedAt = performance.now();
  };

  // Two bones reaching the target: the middle joint placed in the plane through the root, the target and bendTowards
  // (on its side), then each bone turned (in the world) from its start direction to its new one; the end keeps its
  // world orientation.
  private solveIk(ik: NonNullable<RetouchSession["ikDrag"]>, target: Vector3, bendTowards: Vector3) {
    if (!this.hooks) return;
    const { root, joint, tip } = ik;
    const a = Vector3.Distance(root, joint);
    const b = Vector3.Distance(joint, tip);
    if (a < 1e-6 || b < 1e-6) return;
    const toTarget = target.subtract(root);
    if (toTarget.lengthSquared() < 1e-10) return;
    const d = Math.min(Math.max(toTarget.length(), Math.abs(a - b) + 1e-4, 1e-4), (a + b) * 0.999);
    const dir = toTarget.normalizeToNew();
    const side = RetouchSession.bendSide(root, bendTowards, dir, a);
    const cos = Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d)));
    const newJoint = root.add(dir.scale(a * cos)).add(side.scale(a * Math.sqrt(1 - cos * cos)));
    const newTip = root.add(dir.scale(d));

    const upperTurn = turnBetween(joint.subtract(root), newJoint.subtract(root));
    const upperWorld = ik.upperWorld.multiply(upperTurn);
    const lowerTurned = Vector3.TransformNormal(tip.subtract(joint), upperTurn);
    const lowerWorld = ik.lowerWorld.multiply(upperTurn).multiply(turnBetween(lowerTurned, newTip.subtract(newJoint)));
    // (Rotation parts only: translations do not change the local rotations.)
    this.hooks.writeMany([
      this.turnFor(ik.upper, rotationOf(upperWorld.multiply(Matrix.Invert(ik.parentWorld)))),
      this.turnFor(ik.lower, rotationOf(lowerWorld.multiply(Matrix.Invert(upperWorld)))),
      this.turnFor(ik.end, rotationOf(ik.endWorld.multiply(Matrix.Invert(lowerWorld)))),
    ]);
  }

  // Where the face points, in the world (from the head's frame; found from the feet the first time).
  private faceDirection(head: TransformNode): Vector3 {
    const world = head.getWorldMatrix();
    if (!this.faceLocal) {
      const feet = ["l", "r"].map((side) => {
        const ball = this.node(`ball_${side}`);
        const foot = this.node(`foot_${side}`);
        return ball && foot ? ball.getAbsolutePosition().subtract(foot.getAbsolutePosition()) : Vector3.Zero();
      });
      const forward = feet[0].add(feet[1]);
      forward.y = 0;
      if (forward.lengthSquared() < 1e-8) forward.set(0, 0, 1);
      this.faceLocal = Vector3.TransformNormal(forward.normalize(), Matrix.Invert(world)).normalize();
    }
    return Vector3.TransformNormal(this.faceLocal, world).normalize();
  }

  // The look target when not dragged: in front of the face.
  private lookTarget(): Vector3 {
    const head = this.node("Head")!;
    return head.getAbsolutePosition().add(this.faceDirection(head).scale(LOOK_DISTANCE));
  }

  private lookStart() {
    const head = this.node("Head");
    const headParent = head?.parent as TransformNode | null;
    if (!head || !headParent || !this.hooks || this.showOriginal || !this.clip) return;
    const neck = this.node("neck_01");
    const neckParent = neck?.parent as TransformNode | null;
    this.holdFrame();
    this.refresh(head);
    const headPosition = head.getAbsolutePosition().clone();
    this.handle.position.copyFrom(this.lookTarget());
    this.handle.computeWorldMatrix(true);
    const useNeck = !!neck && !!neckParent && neck !== head;
    this.lookDrag = {
      neck: useNeck ? this.dragBone(neck!) : null,
      head: this.dragBone(head),
      neckWorld: useNeck ? neck!.getWorldMatrix().clone() : null,
      neckParentWorld: useNeck ? neckParent!.getWorldMatrix().clone() : null,
      headWorld: head.getWorldMatrix().clone(),
      headParentWorld: headParent.getWorldMatrix().clone(),
      headPosition,
      from: this.handle.position.subtract(headPosition),
    };
  }

  // The head turned (in the world) from the start direction to the target's, the neck taking its share of the turn.
  private lookMove() {
    const look = this.lookDrag;
    if (!look || !this.hooks) return;
    const to = this.handle.position.subtract(look.headPosition);
    if (to.lengthSquared() < 1e-8 || look.from.lengthSquared() < 1e-8) return;
    const whole = new Quaternion();
    Quaternion.FromUnitVectorsToRef(look.from.normalizeToNew(), to.normalize(), whole);
    const toMatrix = (q: Quaternion) => {
      const m = new Matrix();
      q.toRotationMatrix(m);
      return m;
    };
    const turns: [string, [number, number, number]][] = [];
    let headParentWorld = look.headParentWorld;
    if (look.neck && look.neckWorld && look.neckParentWorld) {
      const share = toMatrix(Quaternion.Slerp(Quaternion.Identity(), whole, LOOK_NECK_SHARE));
      turns.push(this.turnFor(look.neck, rotationOf(look.neckWorld.multiply(share).multiply(Matrix.Invert(look.neckParentWorld)))));
      // The bones between the neck and the head turn with the neck.
      headParentWorld = look.headParentWorld.multiply(share);
    }
    const headWorld = look.headWorld.multiply(toMatrix(whole));
    turns.push(this.turnFor(look.head, rotationOf(headWorld.multiply(Matrix.Invert(headParentWorld)))));
    this.hooks.writeMany(turns);
  }

  private bodyStart() {
    const bone = this.node(BODY_BONE);
    const parent = bone?.parent as TransformNode | null;
    if (!bone || !parent || !this.hooks || this.showOriginal || !this.clip) return;
    this.holdFrame();
    this.refresh(bone);
    this.handle.position.copyFrom(bone.getAbsolutePosition());
    this.handle.computeWorldMatrix(true);
    this.bodyDrag = { start: this.handle.position.clone(), offset: this.hooks.offset(bone.name), parentInverse: Matrix.Invert(parent.getWorldMatrix()) };
  }

  // The bone moved as far as the arrows (in its parent's space: the units of its position track).
  private bodyMove() {
    const body = this.bodyDrag;
    if (!body || !this.hooks) return;
    const local = Vector3.TransformNormal(this.handle.position.subtract(body.start), body.parentInverse).asArray();
    const p = [0, 1, 2].map((i) => Math.round((body.offset[i] + local[i]) * 1e4) / 1e4) as [number, number, number];
    this.hooks.writeOffset(BODY_BONE, p);
  }

  // How closed the fingers of a hand are now (0 to 1), read on the index.
  fingerCurl(side: "l" | "r"): number {
    const bone = this.node(`${CURL_PROBE}${side}`);
    const rest = bone && this.instance.restRotations?.get(bone.name);
    if (!bone || !rest) return 0;
    const shown = bone.rotationQuaternion ?? Quaternion.FromEulerVector(bone.rotation);
    const q = Quaternion.Inverse(rest).multiply(shown);
    // The turn about X (the curl), signed.
    const angle = 2 * Math.atan2(q.w < 0 ? -q.x : q.x, Math.abs(q.w));
    return Math.min(1, Math.max(0, angle / (FIST[0].degrees * DEG)));
  }

  // Closes the fingers of a hand at the current moment (0: straight, 1: the fist), whatever the clip does with them:
  // a point of change on each finger bone, in one rebuild.
  curlFingers(side: "l" | "r", amount: number) {
    if (!this.hooks || this.showOriginal || !this.clip) return;
    this.holdFrame();
    const turns: [string, [number, number, number]][] = [];
    for (const bone of this.bones) {
      if (!bone.name.endsWith(`_${side}`)) continue;
      const fist = FIST.find((f) => f.bone.test(bone.name));
      const rest = this.instance.restRotations?.get(bone.name);
      if (!fist || !rest) continue;
      const target = rest.multiply(Quaternion.RotationAxis(fist.axis(side).normalize(), amount * fist.degrees * DEG));
      turns.push(this.turnFor(this.dragBone(bone), target));
    }
    if (turns.length) this.hooks.writeMany(turns);
  }

  private dragStart = () => {
    const bone = this.bones.find((b) => b.name === this.selected);
    if (!bone || !this.hooks || this.showOriginal || !this.clip) return;
    // The pose (and the handle) taken at the frame the point goes to.
    this.holdFrame();
    this.refresh(bone);
    const rotation = new Quaternion();
    bone.getWorldMatrix().decompose(undefined, rotation, this.handle.position);
    this.handle.rotationQuaternion!.copyFrom(rotation);
    this.handle.computeWorldMatrix(true);
    this.drag = this.dragBone(bone);
  };

  // The bone takes the orientation of the handle: its new local rotation, then the turn that gives it over the clip.
  private dragMove = () => {
    const drag = this.drag;
    if (!drag || !this.hooks) return;
    const { bone } = drag;
    const scale = new Vector3();
    const position = new Vector3();
    bone.computeWorldMatrix(true).decompose(scale, undefined, position);
    const target = Matrix.Compose(scale, this.handle.rotationQuaternion!, position);
    const parent = bone.parent as TransformNode | null;
    const local = parent ? target.multiply(Matrix.Invert(parent.computeWorldMatrix(true))) : target;
    const rotation = new Quaternion();
    local.decompose(undefined, rotation);
    this.hooks.writeMany([this.turnFor(drag, rotation)]);
  };

  // (The drag behaviour of the rings detaches the camera and attaches it again by itself.)
  private dragEnd = () => {
    this.drag = null;
    this.dragEndedAt = performance.now();
  };

  dispose() {
    this.disposed = true;
    this.drag = null;
    this.ikDrag = null;
    this.lookDrag = null;
    this.bodyDrag = null;
    this.poleDragged = false;
    this.poleGizmo.dispose();
    this.gizmos.dispose();
    this.pole.material?.dispose();
    this.pole.dispose();
    this.handle.dispose();
    this.canvas.removeEventListener("dblclick", this.pick);
    this.active?.stop();
    for (const point of this.points.values()) point.dispose();
    this.lines?.dispose();
    this.pointMaterial.dispose();
    this.selectedMaterial.dispose();
  }
}
