import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { SnapshotRenderingHelper } from "@babylonjs/core/Misc/snapshotRenderingHelper";
import type { Scene } from "@babylonjs/core/scene";

// Trial of WebGPU "fast snapshot rendering" (address ?webgpu=fast, see engine.ts; 2026-12-14). In this mode Babylon
// records the draw commands of one frame and replays them: it no longer sorts the visible objects nor prepares each
// draw, which is most of its processor time (measured on a Mac in Chrome: 21 ms a frame down to about 4).
// The price: what is drawn is frozen. So, each frame, this class
// - sends the position of every object that can move (Babylon's helper does it for skinned meshes only);
// - compares the set of drawable objects with the recorded one, and records again when it changed (an object shown,
//   hidden, created or removed). A recording is a full frame, drawn the usual way.
// Every object is recorded, in the camera's field or not (the camera moves, the recording does not follow).
// Known gaps of this first version: a material whose colors or opacity change is not refreshed between recordings,
// and the frame that follows the disposal of a recorded object is refused by WebGPU (its buffers are destroyed).
//
// Measured 2026-12-14 (Mac, Chrome, in a fight, Babylon's time per frame): WebGL 8 to 18 ms, WebGPU 8 to 10 ms, this
// mode 11 to 15 ms because 25 to 40 % of the frames are recordings (effects shown, hidden, created, disposed all the
// time); 2 ms when nothing appears or disappears. Not worth it until the effects stop changing the set of objects
// (pooled and hidden through their visibility instead of being created and disposed).
const STAND_IN_CONTEXT = { buffers: {}, setBuffer() {} };

export class FastSnapshot {
  private helper: SnapshotRenderingHelper;
  private recorded = -1;
  private known = new WeakSet<AbstractMesh>();
  private fixedParticles = new WeakSet<object>();
  private movers: AbstractMesh[] = [];
  private particleCount = 0;
  private observer;
  // Counters read by the measurements (window.arenaSnapshot with ?stats).
  frames = 0;
  recordings = 0;

  constructor(private scene: Scene) {
    this.helper = new SnapshotRenderingHelper(scene);
    // Before the helper's own observer (insertFirst): see the draw context below.
    this.observer = scene.onBeforeRenderObservable.add(() => this.beforeRender(), undefined, true);
    this.helper.enableSnapshotRendering();
    (window as unknown as { arenaSnapshot?: FastSnapshot }).arenaSnapshot = this;
  }

  private beforeRender() {
    this.frames++;
    const scene = this.scene;
    // Sending a mesh's matrix binds its buffer to the engine's "current draw context", the one of the last object
    // drawn. Once that object is disposed (an effect that ended), the context has no buffers and Babylon throws, in
    // its helper as in ours. Nothing reads that binding during a replay: a stand-in takes its place.
    const engine = scene.getEngine() as unknown as { _currentDrawContext?: { buffers?: unknown } };
    if (engine._currentDrawContext && !engine._currentDrawContext.buffers) engine._currentDrawContext = STAND_IN_CONTEXT;
    // Signature of what is drawn: which meshes, with how many instances, and which particle systems.
    let signature = 0;
    this.movers.length = 0;
    for (const mesh of scene.meshes) {
      if (!this.known.has(mesh)) {
        this.known.add(mesh);
        mesh.alwaysSelectAsActiveMesh = true;
        this.helper.fixMeshes([mesh]);
      }
      if (!mesh.isVisible || mesh.visibility <= 0 || !mesh.isEnabled() || !mesh.subMeshes?.length) continue;
      signature = (Math.imul(signature, 31) + mesh.uniqueId + ((mesh as Mesh).thinInstanceCount ?? 0) * 7919) | 0;
      // Skinned meshes are sent by Babylon's helper; a frozen matrix does not move.
      if (!mesh.skeleton && !mesh.isWorldMatrixFrozen) this.movers.push(mesh);
    }
    for (const system of scene.particleSystems) {
      if (!this.fixedParticles.has(system)) {
        this.fixedParticles.add(system);
        this.helper.fixParticleSystem(system);
        // Recorded whether it emits or not (a fixed system draws its whole capacity, empty slots collapsed): a burst
        // that starts or ends is no reason to record again. In combat that was two recordings out of three.
        system.isStarted = () => true;
        this.particleCount++;
      }
    }
    signature = (Math.imul(signature, 31) + this.particleCount) | 0;
    if (signature !== this.recorded) {
      // First frame included: the helper's own enabling waits for the scene to be ready.
      if (this.recorded !== -1) {
        this.helper.disableSnapshotRendering();
        this.helper.enableSnapshotRendering();
      }
      this.recorded = signature;
      this.recordings++;
      return;
    }
    this.helper.updateMesh(this.movers);
  }

  dispose() {
    this.scene.onBeforeRenderObservable.remove(this.observer);
    this.helper.dispose();
    this.scene.getEngine().snapshotRendering = false;
  }
}
