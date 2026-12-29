import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import type { BoltFx } from "./boltFx";
import { SOLID_MARKS, type FxMark, type FxMarks } from "./fxMarks";
import { buildCrystals, seeded, type IceWallShown } from "./iceWallFx";
import type { SpellLight } from "./spellLights";

// The Guardian's Rift (2026-12-29): the ground split straight ahead of it. A jagged black gash with flat edges, its depth
// burning in the camp's color, runs away from the weapon; slabs of the broken ground stand up along both lips, one after
// the other, low enough to see over (the rift does not cut the sight). At its end the lips close and the slabs go down.

const GLOWS = [new Color3(1, 0.62, 0.16), new Color3(0.66, 0.32, 1)];
const PALETTES = ["flamme", "arcaniste"];
// Timing (s): the crack runs from end to end over RUN, a slab takes RISE to come out; all closes over the last CLOSE.
const RUN = 0.28;
const RISE = 0.5;
const CLOSE = 0.6;
// The mark is this wide (m), for lips and hairline cracks beyond what blocks the way.
const WIDTH = 2.6;
const SPACING = 0.62;

Effect.ShadersStore.riftGashFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float time;
uniform float progress;
uniform float light;
uniform float reach;
float saw(float x) { return abs(fract(x) - 0.5) * 2.0; }
void main() {
  // Meters along the gash (reach: its length) and across it.
  float along = vUV.x * reach;
  float side = (vUV.y - 0.5) * ${WIDTH.toFixed(2)};
  if (along > progress * reach) discard;
  float bend = (saw(along * 0.31) - 0.5) * 0.3 + (saw(along * 0.83 + 0.3) - 0.5) * 0.12;
  float ends = min(1.0, min(along / 0.8, (reach - along) / 1.4));
  // light: how far it has closed again.
  float open = max(0.0, ends) * (1.0 - light);
  float lip = (0.5 + 0.16 * saw(along * 1.37 + (side > 0.0 ? 0.4 : 0.0))) * open;
  float d = abs(side - bend);
  // Hairline cracks leaving the lips.
  float branch = abs(fract(along * 0.55 + abs(side) * 0.45) - 0.5);
  float hair = step(branch, 0.035 * (1.0 - d / 1.2)) * step(d, 1.05 * open);
  if (d > lip + 0.09 && hair < 0.5) discard;
  float depth = d / max(lip, 0.001);
  // Flat bands, from the lip down to the fire at the bottom.
  vec3 tone = vec3(0.035, 0.015, 0.02);
  float pulse = 0.5 + 0.5 * sin(time * 3.0 + along * 1.7);
  // A dark glow round the fire, itself a thin broken vein.
  float vein = max(0.0, 0.2 * saw(along * 0.47 + 0.2) - 0.05) * (0.8 + 0.2 * pulse);
  if (depth < vein + 0.2) tone = mix(tone, color, 0.16);
  if (depth < vein) tone = color;
  // Broken edge of the ground, pale.
  if (d > lip) tone = hair > 0.5 && d > lip + 0.09 ? vec3(0.1, 0.07, 0.07) : vec3(0.7, 0.5, 0.38);
  gl_FragColor = vec4(tone, 1.0);
}`;
SOLID_MARKS.add("riftGash");

// The slabs: the pointed prisms of the Ice Wall and its vertex shader (they come out in the order of their uv.x), in stone.
Effect.ShadersStore.riftStoneFragmentShader = `
precision highp float;
varying float vFacing;
varying float vHeight;
varying float vAlong;
varying float vPop;
uniform vec3 color;
uniform float day;
void main() {
  vec3 tone = vec3(0.27, 0.13, 0.12);
  if (vFacing > 0.4) tone = vec3(0.44, 0.23, 0.18);
  if (vFacing > 0.75) tone = vec3(0.62, 0.36, 0.27);
  tone *= day;
  // Lit from the gash at its foot.
  if (vHeight < 0.2) tone = mix(tone, color, 0.35);
  tone = mix(tone, color, vPop * 0.6);
  gl_FragColor = vec4(tone, 1.0);
}`;

interface Rift {
  slabs: Mesh;
  gash: FxMark;
  from: Vector3;
  to: Vector3;
  length: number;
  camp: number;
  age: number;
  duration: number;
  // Age at which the server took it away (-1 while it is open).
  leftAt: number;
  ended: boolean;
}

export class RiftFx {
  private rifts = new Map<string, Rift>();
  // Closed here, still listed by the server for a moment: not opened again.
  private closed = new Set<string>();
  private base: ShaderMaterial;
  private time = 0;

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
  ) {
    this.base = new ShaderMaterial("rift-stone", scene, { vertex: "iceWall", fragment: "riftStone" }, {
      attributes: ["position", "normal", "uv"],
      uniforms: ["world", "viewProjection", "cameraPosition", "rise", "sink", "color", "day"],
    });
    this.base.backFaceCulling = true;
  }

  sync(walls: Map<string, IceWallShown> | undefined, heightAt: (x: number, z: number) => number) {
    if (walls) {
      for (const [id, shown] of walls) if (shown.kind === "rift" && !this.rifts.has(id) && !this.closed.has(id)) this.open(id, shown, heightAt);
    }
    for (const [id, rift] of this.rifts) if (!walls?.has(id) && rift.leftAt < 0) rift.leftAt = rift.age;
    for (const id of this.closed) if (!walls?.has(id)) this.closed.delete(id);
  }

  private open(id: string, shown: IceWallShown, heightAt: (x: number, z: number) => number) {
    const length = Math.hypot(shown.x2 - shown.x1, shown.z2 - shown.z1) || 1;
    const angle = Math.atan2(shown.x2 - shown.x1, shown.z2 - shown.z1);
    const y = heightAt((shown.x1 + shown.x2) / 2, (shown.z1 + shown.z2) / 2);
    const camp = shown.team === 1 ? 1 : 0;
    const random = seeded(id);
    const slabs = buildCrystals(this.scene, `rift-${id}`, random, (slab) => {
      for (const side of [-1, 1]) {
        for (let along = SPACING * (0.4 + random() * 0.5); along < Math.max(0.6, length - 0.3); along += SPACING * (0.7 + random() * 0.8)) {
          const ends = Math.min(1, Math.min(along, length - along) / 1.5);
          const height = (0.4 + random() * 0.55) * (0.5 + 0.5 * ends);
          // Pushed up and outwards, away from the gash.
          slab(along, side * (shown.half + 0.1 + random() * 0.14), 0.22 + random() * 0.17, height, side * (0.35 + random() * 0.45), (random() - 0.5) * 0.5, along / length);
        }
      }
    });
    const stone = this.base.clone(`rift-stone-${id}`) as ShaderMaterial;
    stone.setColor3("color", GLOWS[camp]);
    stone.setFloat("day", 1);
    stone.setFloat("rise", 0);
    stone.setFloat("sink", 0);
    slabs.material = stone;
    slabs.position.set(shown.x1, y, shown.z1);
    slabs.rotation.y = angle;
    const gash = this.marks.take("riftGash", GLOWS[camp]);
    gash.mesh.position.set((shown.x1 + shown.x2) / 2, y + 0.04, (shown.z1 + shown.z2) / 2);
    // (Its uv.x runs along the line, from the Guardian.)
    gash.mesh.rotation.y = angle - Math.PI / 2;
    gash.mesh.scaling.set(length, 1, WIDTH);
    gash.material.setFloat("reach", length);
    const from = new Vector3(shown.x1, y, shown.z1);
    const to = new Vector3(shown.x2, y, shown.z2);
    this.rifts.set(id, { slabs, gash, from, to, length, camp, age: 0, duration: shown.duration, leftAt: -1, ended: false });
    this.bolts.burst(PALETTES[camp], from.add(new Vector3(0, 0.25, 0)), Vector3.Up(), 0.8);
  }

  // night: 0 by day to 1 at night, where the rift stands (its stones take no light of the scene).
  update(dt: number, night: number) {
    this.time += dt;
    for (const [id, rift] of this.rifts) {
      rift.age += dt;
      const close = Math.min(1, Math.max(0, (rift.age - this.closesAt(rift)) / CLOSE));
      const stone = rift.slabs.material as ShaderMaterial;
      stone.setFloat("rise", Math.min(2, rift.age / (RUN + RISE)));
      stone.setFloat("sink", close);
      stone.setFloat("day", 1 - 0.45 * night);
      rift.gash.material.setFloat("progress", Math.min(1, rift.age / RUN));
      rift.gash.material.setFloat("light", close);
      if (!rift.ended && rift.age >= RUN) {
        rift.ended = true;
        this.bolts.burst(PALETTES[rift.camp], rift.to.add(new Vector3(0, 0.25, 0)), rift.to.subtract(rift.from).normalize(), 0.6);
      }
      if (close >= 1) {
        if (rift.leftAt < 0) this.closed.add(id);
        this.remove(id);
      }
    }
  }

  private closesAt(rift: Rift): number {
    const due = rift.duration - CLOSE;
    return rift.leftAt >= 0 ? Math.min(due, rift.leftAt) : due;
  }

  lights(out: SpellLight[]) {
    for (const rift of this.rifts.values()) {
      const fade = 1 - Math.min(1, Math.max(0, (rift.age - this.closesAt(rift)) / CLOSE));
      const flash = Math.max(0, 1 - rift.age / 0.5);
      out.push({ x: (rift.from.x + rift.to.x) / 2, y: rift.from.y + 0.4, z: (rift.from.z + rift.to.z) / 2, radius: rift.length * 0.5 + 1.5, intensity: (0.3 + 0.7 * flash) * fade, color: GLOWS[rift.camp] });
    }
  }

  private remove(id: string) {
    const rift = this.rifts.get(id);
    if (!rift) return;
    this.rifts.delete(id);
    this.marks.give(rift.gash);
    rift.slabs.material?.dispose();
    rift.slabs.dispose();
  }

  clear() {
    for (const id of [...this.rifts.keys()]) this.remove(id);
    this.closed.clear();
  }

  dispose() {
    this.clear();
    this.base.dispose();
  }
}
