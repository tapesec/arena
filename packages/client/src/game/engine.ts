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

export async function createEngine(canvas: HTMLCanvasElement): Promise<{ engine: AbstractEngine; renderer: Renderer }> {
  if (webGpuRequested() && (await hasWebGpuAdapter())) {
    // A canvas that gave a WebGPU context never gives a WebGL one: past this point there is no falling back, a failure
    // is shown as a connection error (trial only).
    const { WebGPUEngine } = await import("@babylonjs/core/Engines/webgpuEngine");
    const engine = new WebGPUEngine(canvas, { antialias: true });
    await engine.initAsync();
    return { engine, renderer: "webgpu" };
  }
  return { engine: new Engine(canvas, true), renderer: "webgl" };
}

async function hasWebGpuAdapter(): Promise<boolean> {
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}
