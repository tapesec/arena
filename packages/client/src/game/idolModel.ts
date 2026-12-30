import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { getAbility, idolOf, terrainHeight } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import type { CharacterAssets, PlacedProp } from "./characterAssets";
import { GroundCracks } from "./groundCracks";
import type { SpellLight } from "./spellLights";

// The Guardian's idol: an effigy that mocks the other camp (chosen on 2026-12-30, ~/devProject/tripo-out/idoles/): the
// Dawn plants a scarecrow of the Dusk's Guardian, the Dusk a dumb golden sheep, for the cloud people. Models made with Tripo
// Studio, moved in code: it shoots out of the ground, rocks from side to side as if it laughed, jolts at each blow and
// bursts at the end; its face turns to whoever watches, so that everyone sees it; rings closing in on it show, as it is
// planted, how far its spell reaches.

// By camp, in public/models/ (published with the assets: see productionAssets.ts).
export const IDOL_FILES = ["summons/idol-dawn.glb", "summons/idol-dusk.glb"];
const RADIUS = idolOf(getAbility("idol"))?.radius ?? 6;
const PALETTES = ["pretre", "arcaniste"];
const GLOWS = [new Color3(1, 0.72, 0.25), new Color3(0.68, 0.34, 1)];
// Height (m), stone and stake included: about a Guardian's.
const HEIGHT = 2.75;
// Leaning back (radians, by camp), its face up to the camera: the sheep's is deep under its wool.
const LEANS = [-0.24, -0.5];
// The rings show the moment it catches: whoever comes later is not held.
const CALL = 1.2;
const APPEAR = 0.32;
const JOLT = 0.28;
// How far the ground cracks around it (m).
const CRACKS = 1.5;
const CRACK_ARMS = 7;

// Loaded ahead of the first idol of a camp (its Guardian is there).
export function preloadIdol(assets: CharacterAssets, camp: number) {
  void assets.prop(IDOL_FILES[camp] ?? IDOL_FILES[0]);
}

Effect.ShadersStore.idolCallFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float time;
uniform float alpha;
void main() {
  float r = length(vUV * 2.0 - 1.0);
  if (r > 1.0) discard;
  float rim = smoothstep(0.965, 0.975, r) * (1.0 - smoothstep(0.99, 1.0, r));
  // Rings closing in on the idol.
  float t = fract(r * 2.0 + time * 0.9);
  float ring = step(0.9, t) * smoothstep(0.12, 0.3, r);
  float a = max(rim * 0.75, ring * 0.4) * alpha;
  gl_FragColor = vec4(mix(color, vec3(1.0), 0.25), a);
}`;

export class IdolModel {
  private body: TransformNode;
  private model: PlacedProp | null = null;
  private call: Mesh;
  private cracks: GroundCracks | null = null;
  private time = 0;
  private hits = -1;
  private joltAt = -Infinity;
  private joltSide = 1;
  private alive = true;
  private disposed = false;

  constructor(
    private scene: Scene,
    private root: TransformNode,
    private bolts: BoltFx,
    assets: CharacterAssets,
    private camp: number,
  ) {
    this.body = new TransformNode("idol-body", scene);
    this.body.parent = root;
    void assets.prop(IDOL_FILES[camp] ?? IDOL_FILES[0]).then((prop) => {
      // (Gone, or already broken, while it loaded.)
      if (!prop || this.disposed || !this.alive) return;
      this.model = prop.place(this.body, HEIGHT);
    });
    this.body.scaling.setAll(0.01);
    this.call = CreateGround("idol-call", { width: RADIUS * 2, height: RADIUS * 2 }, scene);
    const material = new ShaderMaterial("idol-call", scene, { vertex: "fxMark", fragment: "idolCall" }, { attributes: ["position", "uv"], uniforms: ["worldViewProjection", "color", "time", "alpha"], needAlphaBlending: true });
    material.alphaMode = Constants.ALPHA_COMBINE;
    material.disableDepthWrite = true;
    material.backFaceCulling = false;
    material.zOffset = -2;
    material.setColor3("color", GLOWS[camp] ?? GLOWS[0]);
    material.setFloat("alpha", 0);
    this.call.material = material;
    this.call.isPickable = false;
    this.call.parent = root;
    this.call.position.y = 0.05;
  }

  // hits: how many blows it still takes.
  update(dt: number, alive: boolean, hits: number) {
    if (this.disposed) return;
    if (this.alive && !alive) this.burst();
    this.alive = alive;
    if (!alive) this.cracks?.leave();
    if (this.cracks?.update(dt) === false) {
      this.cracks.dispose();
      this.cracks = null;
    }
    if (!alive) return;
    if (this.time === 0) {
      const { x, z } = this.root.getAbsolutePosition();
      this.cracks = new GroundCracks(this.scene, x, z, CRACKS, CRACK_ARMS, terrainHeight);
    }
    if (this.time === 0) this.bolts.burst(PALETTES[this.camp] ?? PALETTES[0], this.at(0.3), Vector3.Up(), 0.9);
    this.time += dt;
    if (this.hits >= 0 && hits < this.hits) {
      this.joltAt = this.time;
      this.joltSide = -this.joltSide;
    }
    this.hits = hits;
    // Out of the ground past its height, then settled.
    const s = Math.min(1, this.time / APPEAR) - 1;
    const grow = 1 + 2.7 * s * s * s + 1.7 * s * s;
    // Laughing: it rocks on its base, squashed at each side.
    const rock = Math.sin(this.time * 7);
    const squash = 1 + Math.abs(rock) * 0.06 - 0.03;
    const jolt = Math.max(0, 1 - (this.time - this.joltAt) / JOLT);
    this.body.scaling.set((2 - squash) * (1 + jolt * 0.12), Math.max(0.01, grow * squash * (1 - jolt * 0.14)), (2 - squash) * (1 + jolt * 0.12));
    const camera = this.scene.activeCamera?.globalPosition;
    const from = this.root.getAbsolutePosition();
    const yaw = camera ? Math.atan2(camera.x - from.x, camera.z - from.z) - this.root.rotation.y : 0;
    this.body.rotation.set((LEANS[this.camp] ?? LEANS[0]) + Math.sin(this.time * 3.5) * 0.04, yaw, rock * 0.1 + this.joltSide * jolt * 0.3);
    this.body.position.y = Math.abs(rock) * 0.05;
    const call = this.call.material as ShaderMaterial;
    call.setFloat("time", this.time);
    call.setFloat("alpha", Math.max(0, Math.min(1, this.time / 0.25, (CALL - this.time) / 0.4)));
    this.call.setEnabled(this.time < CALL);
  }

  private at(height: number): Vector3 {
    return this.root.getAbsolutePosition().add(new Vector3(0, height, 0));
  }

  lights(out: SpellLight[]) {
    if (!this.alive || this.disposed) return;
    const p = this.root.getAbsolutePosition();
    out.push({ x: p.x, y: p.y + 1.2, z: p.z, radius: 3.5, intensity: 0.45 + 0.6 * Math.max(0, 1 - this.time / 0.5), color: GLOWS[this.camp] ?? GLOWS[0] });
  }

  private burst() {
    const palette = PALETTES[this.camp] ?? PALETTES[0];
    this.bolts.burst(palette, this.at(1.4), Vector3.Up(), 1.2);
    this.bolts.burst(palette, this.at(0.5), Vector3.Up(), 0.8);
    this.model?.dispose();
    this.model = null;
    this.call.setEnabled(false);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.model?.dispose();
    this.call.dispose(false, true);
    this.cracks?.dispose();
    this.body.dispose();
  }
}
