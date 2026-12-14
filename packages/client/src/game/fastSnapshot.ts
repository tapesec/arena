import { Matrix } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { SnapshotRenderingHelper } from "@babylonjs/core/Misc/snapshotRenderingHelper";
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
// Known gaps: a material whose colors or opacity change is not refreshed between recordings (an object's own
// visibility is: it travels with its matrix); while the match loads, a few frames are refused by WebGPU (a buffer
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
  // Has child meshes: hidden by itself (not disabled), it cannot be kept with a zero matrix (see canForce).
  parent: boolean | null;
}

const ENABLED = () => true;
const STAND_IN_CONTEXT = { buffers: {}, setBuffer() {} };

export class FastSnapshot {
  private helper: SnapshotRenderingHelper;
  private entries = new WeakMap<AbstractMesh, Entry>();
  private fixedParticles = new WeakMap<object, number>();
  private particleCount = 0;
  private dirty = true;
  private requests = snapshotRequests.count;
  private zero = Matrix.Zero();
  private zeroMatrix = () => this.zero;
  private movers: AbstractMesh[] = [];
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
    const removed = scene.onMeshRemovedObservable.add((mesh) => {
      if (this.entries.get(mesh)?.recorded) this.markDirty(`disposed ${kind(mesh)}`);
    });
    const particlesRemoved = scene.onParticleSystemRemovedObservable.add(() => this.markDirty("particles disposed"));
    this.observers.push(
      () => scene.onBeforeRenderObservable.remove(first),
      () => scene.onBeforeRenderObservable.remove(last),
      () => scene.onAfterRenderObservable.remove(after),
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
        entry = { recorded: false, hidden: false, thin: 0, material: mesh.material, parent: null };
        this.entries.set(mesh, entry);
        mesh.alwaysSelectAsActiveMesh = true;
        this.helper.fixMeshes([mesh]);
      }
      const thin = (mesh as Mesh).thinInstanceCount ?? 0;
      if (thin !== entry.thin) {
        entry.thin = thin;
        if (entry.recorded) this.markDirty("instances");
      }
      // The recording holds the material's own bindings: another material is another recording.
      if (mesh.material !== entry.material) {
        entry.material = mesh.material;
        if (entry.recorded) this.markDirty(`material ${kind(mesh)}`);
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
    const engine = this.scene.getEngine() as unknown as { snapshotRendering: boolean; snapshotRenderingReset(): void };
    if (engine.snapshotRendering) engine.snapshotRenderingReset();
    else engine.snapshotRendering = true;
    this.dirty = false;
    this.recordings++;
  }

  private send() {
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

// Name of a mesh without its numbers, for the counters.
function kind(mesh: AbstractMesh): string {
  return mesh.name.replace(/[-_.:#]?[0-9a-f]{6,}.*$/i, "").replace(/[-_ ]?\d+.*$/, "").slice(0, 24) || "?";
}
