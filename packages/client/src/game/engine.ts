import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Engine } from "@babylonjs/core/Engines/engine";

// Rendering engine of a game. WebGL by default. Trial (2026-12-14): with ?webgpu in the address, and a browser that
// gives a WebGPU adapter, Babylon's WebGPU engine, to measure on a phone whether it lowers the processor time of a
// frame (iPhone: about 35 ms a frame spent in Babylon). Nothing changes without the parameter; the engine and its
// shaders are a chunk of their own, loaded only then. To drop the trial: delete this file's WebGPU branch.
export type Renderer = "webgl" | "webgpu";

export function webGpuRequested(): boolean {
  return new URLSearchParams(location.search).has("webgpu");
}

// ?webgpu=fast: fast snapshot rendering on top (see fastSnapshot.ts).
export function fastSnapshotRequested(): boolean {
  return new URLSearchParams(location.search).get("webgpu") === "fast";
}

// Object reserves, in fast snapshot mode only: effects and characters that leave are hidden and reused instead of
// being disposed and created again, since each creation or disposal costs a new recording (see fastSnapshot.ts).
// Set once the WebGPU engine is there: a browser without WebGPU keeps the usual game, whatever the address says.
export let POOLING = false;

// Asked by the game when it changes something the recording of fast snapshot rendering holds (see fastSnapshot.ts).
export const snapshotRequests = { count: 0 };

export async function createEngine(canvas: HTMLCanvasElement): Promise<{ engine: AbstractEngine; renderer: Renderer }> {
  if (webGpuRequested() && (await hasWebGpuAdapter())) {
    // A canvas that gave a WebGPU context never gives a WebGL one: past this point there is no falling back, a failure
    // is shown as a connection error (trial only).
    const { WebGPUEngine } = await import("@babylonjs/core/Engines/webgpuEngine");
    const engine = new WebGPUEngine(canvas, { antialias: true });
    try {
      await engine.initAsync();
    } catch (error) {
      engine.dispose();
      throw error;
    }
    POOLING = fastSnapshotRequested();
    return { engine, renderer: "webgpu" };
  }
  // A second game in the same page can end here after a first one on WebGPU: the reserves belong to that engine only.
  POOLING = false;
  return { engine: new Engine(canvas, true), renderer: "webgl" };
}

async function hasWebGpuAdapter(): Promise<boolean> {
  type Adapter = { isFallbackAdapter?: boolean; info?: { isFallbackAdapter?: boolean } };
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu;
  if (!gpu) return false;
  try {
    const adapter = await gpu.requestAdapter();
    // Same rule as the telemetry field (renderScale.ts, detectWebGpu): a software adapter does not count.
    return adapter !== null && !adapter.isFallbackAdapter && !adapter.info?.isFallbackAdapter;
  } catch {
    return false;
  }
}
