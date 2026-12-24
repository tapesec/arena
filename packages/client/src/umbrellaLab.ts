// Development page (umbrella-lab.html): the Dawn Blade's umbrella, to judge its look and how it opens.
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Scene } from "@babylonjs/core/scene";
import { Umbrella } from "./game/umbrella";

const engine = new Engine(document.querySelector<HTMLCanvasElement>("#scene")!, true, { preserveDrawingBuffer: true });
const scene = new Scene(engine);
scene.clearColor = Color4.FromHexString("#b9a48eff");
const camera = new ArcRotateCamera("camera", -Math.PI / 2, 1.25, 3.1, new Vector3(0, 0.35, 0), scene);
camera.minZ = 0.05;
camera.wheelDeltaPercentage = 0.02;
camera.attachControl();
const sky = new HemisphericLight("sky", new Vector3(0, 1, 0), scene);
sky.intensity = 0.75;
sky.groundColor = new Color3(0.45, 0.38, 0.4);
const sun = new DirectionalLight("sun", new Vector3(0.5, -0.8, 0.6), scene);
sun.intensity = 0.8;

// The pair: one seen from the front, the other upright.
const front = new Umbrella(scene, "front");
front.root.position.set(-0.75, 0.35, 0);
front.root.rotation.set(-1.25, 0.35, 0);
const upright = new Umbrella(scene, "upright");
upright.root.position.set(0.75, 0, 0);
const pair = [front, upright];

const spin = document.querySelector<HTMLInputElement>("#spin")!;
const slider = document.querySelector<HTMLInputElement>("#open")!;
let open = false;
const toggle = () => {
  open = !open;
  slider.value = open ? "1" : "0";
  for (const umbrella of pair) umbrella.setOpen(open);
};
document.querySelector("#toggle")!.addEventListener("click", (event) => {
  toggle();
  // (Space would click it again.)
  (event.currentTarget as HTMLElement).blur();
});
window.addEventListener("keydown", (event) => {
  if (event.code !== "Space") return;
  event.preventDefault();
  toggle();
});
slider.addEventListener("input", () => {
  for (const umbrella of pair) umbrella.hold(Number(slider.value));
  open = Number(slider.value) > 0.5;
});
window.addEventListener("resize", () => engine.resize());
engine.runRenderLoop(() => {
  const dt = engine.getDeltaTime() / 1000;
  for (const umbrella of pair) {
    umbrella.update(dt);
    if (spin.checked) umbrella.root.rotate(Vector3.Up(), dt * 9);
  }
  scene.render();
});
Object.assign(window, { pair, camera });
