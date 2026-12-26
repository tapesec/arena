import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import type { Scene } from "@babylonjs/core/scene";

// Brightness from which a point spills its light, strength and spread of the spill. The sand in the sun is brighter than
// the crystals: under about 0.4, it is the ground that burns out.
const BLOOM = {
  soft: { threshold: 0.5, weight: 0.6, kernel: 64 },
  strong: { threshold: 0.45, weight: 1.5, kernel: 96 },
};

// Bloom over the whole picture, on trial (see arenaGlow.ts).
export function startBloom(scene: Scene, strength: keyof typeof BLOOM): () => void {
  const { threshold, weight, kernel } = BLOOM[strength];
  const pipeline = new DefaultRenderingPipeline("arena-bloom", false, scene, scene.activeCamera ? [scene.activeCamera] : []);
  // Drawn off screen, the picture loses the antialiasing of the canvas.
  pipeline.samples = 4;
  pipeline.bloomThreshold = threshold;
  pipeline.bloomWeight = weight;
  pipeline.bloomKernel = kernel;
  pipeline.bloomScale = 0.5;
  pipeline.bloomEnabled = true;
  return () => pipeline.dispose();
}
