// Studio provisoire : les personnages du jeu, éclairés en clair-obscur, sur fond transparent.
import { Engine } from "@babylonjs/core/Engines/engine";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { CLASS_ANIMATIONS, CharacterAssets } from "./game/characterAssets";
import { gameCharacter } from "./game/gameAppearances";

const canvas = document.getElementById("scene") as HTMLCanvasElement;
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true, alpha: true, premultipliedAlpha: true });
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const hex = (h: string) => Color3.FromHexString(h);
let scene: Scene | null = null;
let api: any = null;

async function load(classId: string, camp: number) {
  scene?.dispose();
  scene = new Scene(engine);
  const s = scene;
  s.clearColor = new Color4(0, 0, 0, 0);
  const camera = new FreeCamera("camera", new Vector3(0, 1, 8), s);
  camera.minZ = 0.05;
  const light = (name: string) => new DirectionalLight(name, Vector3.Down(), s);
  const fill = new HemisphericLight("sky", Vector3.Up(), s);
  const key = light("key"), rim = light("rim"), rim2 = light("rim2");
  const parent = new TransformNode("p", s);
  const instance = (await new CharacterAssets(s).create(classId, parent, undefined, gameCharacter(classId, camp)!))!;
  const shadows = new ShadowGenerator(2048, key);
  shadows.usePercentageCloserFiltering = true;
  shadows.bias = 0.004;
  shadows.normalBias = 0.02;
  for (const m of instance.meshes) { shadows.addShadowCaster(m); m.receiveShadows = true; }
  let group = instance.animations.get(CLASS_ANIMATIONS[classId].idle)!;
  let frame = group.from;
  s.onBeforeAnimationsObservable.add(() => group.goToFrame(frame));
  group.start(true, 1); group.pause();
  instance.setArmed(true); instance.setLit(true); instance.setNight(camp);
  const draw = () => { engine.beginFrame(); s.render(); engine.endFrame(); };
  api = {
    group: [group.from, group.to, group.targetedAnimations[0]?.animation.framePerSecond],
    clips: [...instance.animations.keys()],
    async shot(o: any) {
      const next = instance.animations.get(o.clip ?? CLASS_ANIMATIONS[classId].idle)!;
      if (next !== group) { group.stop(); group = next; group.start(true, 1); group.pause(); }
      for (const m of s.meshes) if (o.line === 0) m.renderOutline = false; else if (m.renderOutline) m.outlineColor = hex(o.outline ?? "#000000");
      instance.setStowed(!!o.stowed);
      engine.setSize(o.w, o.h);
      const set = (l: DirectionalLight, d: number[], i: number, c: string) => { l.direction = new Vector3(...(d as [number, number, number])).normalize(); l.intensity = i; l.diffuse = hex(c); l.specular = hex(c); l.position = l.direction.scale(-8).add(new Vector3(0, 1, 0)); };
      set(key, o.key[0], o.key[1], o.key[2]); set(rim, o.rim[0], o.rim[1], o.rim[2]); set(rim2, o.rim2[0], o.rim2[1], o.rim2[2]);
      fill.intensity = o.fill[0]; fill.diffuse = hex(o.fill[1]); fill.groundColor = hex(o.fill[2]);
      s.imageProcessingConfiguration.contrast = o.contrast ?? 1; s.imageProcessingConfiguration.exposure = o.exposure ?? 1;
      parent.rotation.y = ((o.turn ?? 0) * Math.PI) / 180;
      frame = group.from + (group.to - group.from) * (o.at ?? 0);
      const t = new Vector3(...(o.target as [number, number, number]));
      const a = ((o.above ?? 4) * Math.PI) / 180;
      camera.position = t.add(new Vector3(0, Math.sin(a), Math.cos(a)).scale(o.dist)); camera.setTarget(t); camera.fov = o.fov;
      for (const until = performance.now() + (o.settle ?? 500); performance.now() < until; ) { draw(); await wait(5); }
      return canvas.toDataURL("image/png");
    },
  };
  draw(); await s.whenReadyAsync(); draw();
  return api.group;
}
Object.assign(window, { clips: () => api.clips,  load, shot: (o: any) => api.shot(o) });
