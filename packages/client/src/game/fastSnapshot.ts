import type { Effect } from "@babylonjs/core/Materials/effect";
import type { Material } from "@babylonjs/core/Materials/material";
import type { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import { TmpColors, type Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { SnapshotRenderingHelper } from "@babylonjs/core/Misc/snapshotRenderingHelper";
import "@babylonjs/core/Rendering/outlineRenderer";
import type { Scene } from "@babylonjs/core/scene";
import { snapshotRequests } from "./engine";

// Trial of WebGPU "fast snapshot rendering" (address ?webgpu=fast, see engine.ts; 2026-12-14). In this mode Babylon
// records the draw commands of one frame and replays them: it no longer sorts the visible objects nor prepares each
// draw, which is most of its processor time (measured on a Mac in Chrome: 2 ms a frame instead of 8 to 10).
// The price: what is drawn is frozen, and a recording is a full frame drawn the usual way. So this class keeps the
// recordings rare:
// - every object is recorded, in the camera's field or not (the camera moves, the recording does not follow);
// - an object that was shown once stays in the recordings when it is hidden, drawn with a zero matrix (nothing on
//   screen): hiding and showing again only sends a matrix;
// - each frame, the matrix of every shown object that can move is sent (Babylon's helper does it for skinned meshes);
// - a new recording is made only when an object is created or disposed, or changes its number of instances.
// Hence the object reserves of the game in this mode (see POOLING in engine.ts): effects and characters are hidden
// and reused instead of being disposed and created again.
// What a material sends only while it draws does not reach a replay: the lights are sent here each frame, the colors
// of a standard material too when they change, another material's colors, an outline or an overlay that changes
// asks for a new recording (an object's own
// visibility travels with its matrix), and the shaded area stays still between two recordings (see shadows.ts).
// Known gaps: other settings of a material changed while playing (texture offsets, a shader's own values); while the match loads, a few frames are refused by WebGPU (a buffer
// destroyed under a recording).
//
// Measured 2026-12-14 (Mac, Chrome, 28 s of a fight, Babylon's time per frame): WebGL 4.7 ms, WebGPU 4.3 ms, this
// mode with the reserves 3.2 ms, 3 % of the frames being recordings (25 to 40 % without the reserves, and then
// slower than plain WebGPU). What still asks for a recording: crystals, enemy rings, guard links, nova rings,
// control beams, and each reserve filling up. Never measured on a phone.

interface Entry {
  // In the current recording.
  recorded: boolean;
  hidden: boolean;
  thin: number;
  material: unknown;
  look: number;
  // Colors of its material when they were last recorded or sent, and whether it was blended.
  colors: number;
  blended: boolean | null;
  // Has child meshes: hidden by itself (not disabled), it cannot be kept with a zero matrix (see canForce).
  parent: boolean | null;
}

type LeftOverBuffer = UniformBuffer & { setDataBuffer(data: unknown): boolean };
interface DrawWrapperLike {
  effect?: Effect;
  drawContext?: { buffers: Record<string, unknown> };
}

const ENABLED = () => true;
const STAND_IN_CONTEXT = { buffers: {}, setBuffer() {} };

export class FastSnapshot {
  private helper: SnapshotRenderingHelper;
  private entries = new WeakMap<AbstractMesh, Entry>();
  private fixedParticles = new WeakMap<object, number>();
  private particleCount = 0;
  private dirty = true;
  // This frame replays the recording.
  private replaying = false;
  private requests = snapshotRequests.count;
  // Colors of each material, computed once a frame (a material is shared by many meshes).
  private materialColors = new WeakMap<Material, number>();
  private materialFrames = new WeakMap<Material, number>();
  private zero = Matrix.Zero();
  private zeroMatrix = () => this.zero;
  private movers: AbstractMesh[] = [];
  private outlined: AbstractMesh[] = [];
  private shown: AbstractMesh[] = [];
  private zeroed: AbstractMesh[] = [];
  private hidden: AbstractMesh[] = [];
  private fresh: Entry[] = [];
  private instanceSources = new Set<AbstractMesh>();
  // Overrides of the current recording frame, undone after the render.
  private forced: AbstractMesh[] = [];
  private madeVisible: AbstractMesh[] = [];
  private madeOpaque: (AbstractMesh | number)[] = [];
  private observers: (() => void)[] = [];
  // Counters read by the measurements (window.arenaSnapshot).
  frames = 0;
  recordings = 0;
  reasons: Record<string, number> = {};

  constructor(private scene: Scene) {
    this.helper = new SnapshotRenderingHelper(scene);
    // Before the helper's own observer (insertFirst): see the draw context below.
    const first = scene.onBeforeRenderObservable.add(() => this.keepDrawContext(), undefined, true);
    const last = scene.onBeforeRenderObservable.add(() => this.beforeRender());
    const after = scene.onAfterRenderObservable.add(() => this.afterRender());
    // The outlines need the camera's matrix of this frame, computed after onBeforeRender: sent with last frame's,
    // they trailed one frame behind their characters whenever the camera moved.
    const camera = scene.onBeforeCameraRenderObservable.add(() => {
      if (this.replaying) this.sendOutlines();
    });
    const removed = scene.onMeshRemovedObservable.add((mesh) => {
      if (this.entries.get(mesh)?.recorded) this.markDirty(`disposed ${kind(mesh)}`);
    });
    const particlesRemoved = scene.onParticleSystemRemovedObservable.add(() => this.markDirty("particles disposed"));
    this.observers.push(
      () => scene.onBeforeRenderObservable.remove(first),
      () => scene.onBeforeRenderObservable.remove(last),
      () => scene.onAfterRenderObservable.remove(after),
      () => scene.onBeforeCameraRenderObservable.remove(camera),
      () => scene.onMeshRemovedObservable.remove(removed),
      () => scene.onParticleSystemRemovedObservable.remove(particlesRemoved),
    );
    (window as unknown as { arenaSnapshot?: FastSnapshot }).arenaSnapshot = this;
  }

  private markDirty(reason: string) {
    this.dirty = true;
    this.reasons[reason] = (this.reasons[reason] ?? 0) + 1;
  }

  // Sending a mesh's matrix binds its buffer to the engine's "current draw context", the one of the last object
  // drawn. Once that object is disposed, the context has no buffers and Babylon throws, in its helper as in ours.
  // Nothing reads that binding during a replay: a stand-in takes its place.
  private keepDrawContext() {
    const engine = this.scene.getEngine() as unknown as { _currentDrawContext?: { buffers?: unknown } };
    if (engine._currentDrawContext && !engine._currentDrawContext.buffers) engine._currentDrawContext = STAND_IN_CONTEXT;
  }

  private beforeRender() {
    this.frames++;
    const scene = this.scene;
    const engine = scene.getEngine();
    if (snapshotRequests.count !== this.requests) {
      this.requests = snapshotRequests.count;
      this.markDirty("asked");
    }
    // Turned off behind our back (the helper does it on a resize).
    if (!engine.snapshotRendering && !this.dirty) this.markDirty("off");
    this.outlined.length = 0;
    this.movers.length = this.shown.length = this.zeroed.length = this.hidden.length = this.fresh.length = 0;
    this.instanceSources.clear();
    for (const mesh of scene.meshes) {
      if (!mesh.subMeshes?.length) continue;
      // What Babylon draws, hence records: a fully transparent or flattened mesh is skipped like a hidden one.
      const visible = mesh.isVisible && mesh.isEnabled() && mesh.visibility > 0 && !mesh.scaling.hasAZeroComponent;
      let entry = this.entries.get(mesh);
      if (!entry) {
        // Never shown yet (a model kept as a template, an effect not used so far): not recorded.
        if (!visible) continue;
        entry = { recorded: false, hidden: false, thin: 0, material: mesh.material, look: NaN, colors: NaN, blended: null, parent: null };
        this.entries.set(mesh, entry);
        mesh.alwaysSelectAsActiveMesh = true;
        this.helper.fixMeshes([mesh]);
      }
      const thin = (mesh as Mesh).thinInstanceCount ?? 0;
      if (thin !== entry.thin) {
        entry.thin = thin;
        if (entry.recorded) this.markDirty("instances");
      }
      if (entry.recorded && (mesh.renderOutline || mesh.renderOverlay)) this.outlined.push(mesh);
      // The recording holds the material's own bindings: another material is another recording.
      if (mesh.material !== entry.material) {
        entry.material = mesh.material;
        if (entry.recorded) this.markDirty(`material ${kind(mesh)}`);
      }
      if (visible && entry.recorded) {
        // Drawn with an outline or an overlay or not: other draws. Their colors: sent while drawing only.
        const look = lookOf(mesh);
        if (look !== entry.look) {
          // First comparison (NaN): the look it was just recorded with.
          if (entry.look === entry.look) this.markDirty(`look ${kind(mesh)}`);
          entry.look = look;
        }
        const material = mesh.material;
        if (material) {
          if (this.materialFrames.get(material) !== this.frames) {
            this.materialFrames.set(material, this.frames);
            this.materialColors.set(material, colorsOf(material));
          }
          const colors = this.materialColors.get(material)!;
          if (colors !== entry.colors) {
            // Blended or not: another program, hence another recording. Colors alone are sent (see sendColors).
            const blended = material.alpha < 1;
            const first = entry.blended === null;
            if ((blended !== entry.blended || !sendColors(mesh, material, scene)) && !first) this.markDirty(`colors ${material.name.slice(0, 20)}`);
            entry.colors = colors;
            entry.blended = blended;
          }
        }
      }
      if (visible) {
        if (!entry.recorded) {
          // Not drawn (so not recorded) while its material compiles: asked again next frame.
          if (mesh.isReady(true)) this.fresh.push(entry);
          this.markDirty(`new ${kind(mesh)}`);
        } else if (entry.hidden) this.shown.push(mesh);
        else if (mesh.isAnInstance) {
          if (!mesh.isWorldMatrixFrozen) this.instanceSources.add((mesh as unknown as { sourceMesh: AbstractMesh }).sourceMesh);
        } else if (!mesh.skeleton && !mesh.isWorldMatrixFrozen) this.movers.push(mesh);
        entry.hidden = false;
      } else if (this.canForce(mesh, entry)) {
        // The helper sends the real matrix of every skinned mesh each frame: the zero one goes again after it.
        if (entry.recorded && (!entry.hidden || mesh.skeleton)) this.zeroed.push(mesh);
        entry.hidden = true;
        this.hidden.push(mesh);
      } else if (entry.recorded) {
        entry.recorded = false;
        this.markDirty(`hidden ${kind(mesh)}`);
      }
    }
    for (const system of scene.particleSystems) {
      const blend = this.fixedParticles.get(system);
      if (blend !== undefined) {
        // A reused system (see particles.ts) that changed its blending is drawn by another program.
        if (blend !== system.blendMode) {
          this.fixedParticles.set(system, system.blendMode);
          this.markDirty("particles blending");
        }
        continue;
      }
      this.fixedParticles.set(system, system.blendMode);
      this.helper.fixParticleSystem(system);
      // Recorded whether it emits or not (a fixed system draws its whole capacity, empty slots collapsed): a burst
      // that starts or ends is no reason to record again.
      system.isStarted = ENABLED;
      this.markDirty("particles created");
    }
    if (scene.particleSystems.length !== this.particleCount) {
      this.particleCount = scene.particleSystems.length;
      this.dirty = true;
    }
    if (this.dirty) this.record();
    else this.send();
  }

  // This frame is drawn the usual way and recorded. The hidden objects are drawn too, with a zero matrix.
  private record() {
    this.replaying = false;
    for (const mesh of this.hidden) {
      const entry = this.entries.get(mesh);
      // Babylon skips a flattened mesh whatever we force: recorded when it is shown.
      if (mesh.scaling.hasAZeroComponent) {
        if (entry) entry.recorded = false;
        continue;
      }
      if (mesh.visibility <= 0) {
        this.madeOpaque.push(mesh, mesh.visibility);
        mesh.visibility = 1;
      }
      const overrides = mesh as unknown as { isEnabled: unknown; getWorldMatrix: unknown };
      overrides.isEnabled = ENABLED;
      overrides.getWorldMatrix = this.zeroMatrix;
      if (!mesh.isVisible) {
        mesh.isVisible = true;
        this.madeVisible.push(mesh);
      }
      this.forced.push(mesh);
      if (entry) entry.recorded = true;
    }
    for (const entry of this.fresh) entry.recorded = true;
    // What this recording holds of each object's look and colors: later changes are compared with it.
    for (const mesh of this.scene.meshes) {
      const entry = this.entries.get(mesh);
      if (!entry?.recorded) continue;
      entry.look = lookOf(mesh);
      const material = mesh.material;
      if (!material) continue;
      entry.colors = colorsOf(material);
      entry.blended = material.alpha < 1;
    }
    const engine = this.scene.getEngine() as unknown as { snapshotRendering: boolean; snapshotRenderingReset(): void };
    if (engine.snapshotRendering) engine.snapshotRenderingReset();
    else engine.snapshotRendering = true;
    this.dirty = false;
    this.recordings++;
  }

  // A light sends its settings (position, color, strength) when the first material of the frame draws with it: never
  // during a replay. Done here instead, as Babylon does it (Light._bindLight): the lamps that follow the characters
  // and the time of day change them all the time.
  private sendLights() {
    for (const light of this.scene.lights) {
      const internals = light as unknown as { _uniformBuffer?: UniformBuffer; _lastUseSpecular?: boolean };
      const buffer = internals._uniformBuffer;
      if (!buffer?.useUbo) continue;
      const strength = light.getScaledIntensity();
      light.transferToEffect(null as unknown as Effect, "0");
      light.diffuse.scaleToRef(strength, TmpColors.Color3[0]);
      buffer.updateColor4("vLightDiffuse", TmpColors.Color3[0], light.range, "0");
      if (internals._lastUseSpecular) {
        light.specular.scaleToRef(strength, TmpColors.Color3[1]);
        buffer.updateColor4("vLightSpecular", TmpColors.Color3[1], light.radius, "0");
      }
      buffer.update();
    }
  }

  // The outline and the overlay of a mesh are draws of their own, whose matrices, width and color are written while
  // drawing (OutlineRenderer.render), into a buffer of each draw: sent here, or the black outline of a character
  // stays where the last recording drew it (seen 2026-12-14: dark silhouettes lagging behind the characters).
  private sendOutlines() {
    if (this.outlined.length === 0) return;
    const scene = this.scene;
    const passes = (scene.getOutlineRenderer() as unknown as { _passIdForDrawWrapper: number[] })._passIdForDrawWrapper;
    const viewProjection = scene.getTransformMatrix();
    for (const mesh of this.outlined) {
      const shown = mesh.isVisible && mesh.isEnabled() && mesh.visibility > 0;
      const world = shown ? mesh.getWorldMatrix() : this.zero;
      for (const subMesh of mesh.subMeshes) {
        for (let i = 0; i < passes.length; i++) {
          const wrapper = subMesh._getDrawWrapper(passes[i]) as unknown as DrawWrapperLike | undefined;
          const effect = wrapper?.effect;
          const data = wrapper?.drawContext?.buffers["LeftOver"];
          const buffer = (effect?._pipelineContext as unknown as { uniformBuffer?: LeftOverBuffer } | null)?.uniformBuffer;
          if (!effect || !data || !buffer?.setDataBuffer(data)) continue;
          // Odd passes draw the overlay, even ones the outline (OutlineRenderer._passIdForDrawWrapper).
          const overlay = i % 2 === 1;
          effect.setFloat("offset", overlay ? 0 : mesh.outlineWidth);
          effect.setColor4("color", overlay ? mesh.overlayColor : mesh.outlineColor, overlay ? mesh.overlayAlpha : (subMesh.getMaterial()?.alpha ?? 1));
          effect.setMatrix("viewProjection", viewProjection);
          effect.setMatrix("world", world);
          buffer.update();
        }
      }
    }
  }

  private send() {
    this.replaying = true;
    this.sendLights();
    for (const mesh of this.zeroed) mesh.transferToEffect(this.zero);
    if (this.shown.length > 0) this.helper.updateMesh(this.shown, false);
    if (this.movers.length > 0) this.helper.updateMesh(this.movers, false);
    for (const source of this.instanceSources) this.helper.updateMesh(source);
  }

  private afterRender() {
    for (const mesh of this.forced) {
      const overrides = mesh as unknown as { isEnabled?: unknown; getWorldMatrix?: unknown };
      delete overrides.isEnabled;
      delete overrides.getWorldMatrix;
    }
    for (const mesh of this.madeVisible) mesh.isVisible = false;
    for (let i = 0; i < this.madeOpaque.length; i += 2) (this.madeOpaque[i] as AbstractMesh).visibility = this.madeOpaque[i + 1] as number;
    this.forced.length = this.madeVisible.length = this.madeOpaque.length = 0;
  }

  // A hidden object stays recorded with a zero matrix, unless that cannot hide it or would hide others: a copy
  // (its matrix is in its source's instance buffer, and the number of copies is part of the recording), or a mesh
  // hidden by itself (isVisible, visibility) that has child meshes (they stay visible, and follow its matrix).
  private canForce(mesh: AbstractMesh, entry: Entry): boolean {
    if (mesh.isAnInstance || (mesh as Mesh).hasInstances) return false;
    // Disabled: its children are too, and are kept the same way.
    if (!mesh.isEnabled()) return true;
    entry.parent ??= mesh.getChildMeshes(true).length > 0;
    return !entry.parent;
  }

  dispose() {
    for (const remove of this.observers) remove();
    this.afterRender();
    this.helper.dispose();
    this.scene.getEngine().snapshotRendering = false;
  }
}

// Width, color and strength are left out: they are sent each frame (see sendOutlines). Drawn or not is another list
// of draws.
function lookOf(mesh: AbstractMesh): number {
  const look = (mesh.renderOutline ? 1 : 0) + (mesh.renderOverlay ? 2 : 0);
  return look;
}

// Writes the colors of a standard material where the recording reads them, as the material does itself while drawing
// (StandardMaterial.bindForSubMesh): under WebGPU that is a buffer of each draw, not of the material. False when it
// could not be done (another kind of material, a draw not prepared yet).
function sendColors(mesh: AbstractMesh, material: Material, scene: Scene): boolean {
  if (material.getClassName() !== "StandardMaterial") return false;
  const standard = material as StandardMaterial;
  const pass = scene.activeCamera?.renderPassId ?? scene.getEngine().currentRenderPassId;
  for (const subMesh of mesh.subMeshes) {
    const wrapper = subMesh._getDrawWrapper(pass) as unknown as { effect?: Effect; drawContext?: { buffers: Record<string, unknown> } } | undefined;
    const effect = wrapper?.effect;
    const data = wrapper?.drawContext?.buffers["LeftOver"];
    const buffer = (effect?._pipelineContext as unknown as { uniformBuffer?: UniformBuffer & { setDataBuffer(data: unknown): boolean } } | null)?.uniformBuffer;
    if (!effect || !data || !buffer?.setDataBuffer(data)) return false;
    effect.setColor4("vSpecularColor", standard.specularColor, standard.specularPower);
    effect.setColor3("vEmissiveColor", standard.emissiveColor);
    effect.setColor4("vDiffuseColor", standard.diffuseColor, standard.alpha);
    scene.ambientColor.multiplyToRef(standard.ambientColor, TmpColors.Color3[2]);
    effect.setColor3("vAmbientColor", TmpColors.Color3[2]);
    buffer.update();
  }
  return true;
}

// The settings the game changes on its materials while playing.
function colorsOf(material: Material): number {
  const m = material as unknown as Record<string, Color3 | undefined>;
  let colors = Math.round(material.alpha * 255);
  for (const name of ["diffuseColor", "emissiveColor", "albedoColor", "ambientColor", "specularColor"]) {
    const color = m[name];
    if (color) colors = mix(colors, hashColor(color));
  }
  return colors;
}

function hashColor(color: Color3): number {
  return (Math.round(color.r * 255) << 16) ^ (Math.round(color.g * 255) << 8) ^ Math.round(color.b * 255);
}

function mix(hash: number, value: number): number {
  return (Math.imul(hash, 31) + (value | 0)) | 0;
}

// Name of a mesh without its numbers, for the counters.
function kind(mesh: AbstractMesh): string {
  return mesh.name.replace(/[-_.:#]?[0-9a-f]{6,}.*$/i, "").replace(/[-_ ]?\d+.*$/, "").slice(0, 24) || "?";
}
