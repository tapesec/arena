import { Effect } from "@babylonjs/core/Materials/effect";
import type { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { getAbility } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import type { FxMark, FxMarks } from "./fxMarks";
import { buildCrystals, iceCrystalMaterial, seeded } from "./iceWallFx";
import type { SpellLight } from "./spellLights";

// The Arcanist's Frost Nova (instant since 2026-12-20), drawn in the spells' style (direction-artistique-sorts.md),
// with the crystals of the Ice Wall (iceWallFx.ts):
// - the strike: when the hands come down (the ability's release), a white-blue flash at the Arcanist and frost
//   bursting out of the ground at its feet;
// - the wave: a ring of frost runs out to the edge of the zone (15 m) in a third of a second, a thinner one behind it,
//   and the ground freezes behind the front (a frosted disc with cracks of light running outwards);
// - the spikes: ice crystals scattered over the zone burst out of the ground as the front passes them, outwards, then
//   sink back after a moment; a blue light on the ground and the characters, strong at the strike;
// - the frost on the ground fades out over a second and a half.

Effect.ShadersStore.frostNovaFloorFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform vec3 edge;
uniform float time;
uniform float alpha;
uniform float progress;
void main() {
  vec2 p = vUV * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  // Frozen behind the front (progress 0 to 1 of the radius), a bright band on the front itself.
  float behind = 1.0 - smoothstep(progress - 0.03, progress, r);
  float front = (1.0 - smoothstep(0.0, 0.05, abs(r - progress))) * step(r, 1.0);
  // Cracks of light running outwards, branching a little.
  float rays = abs(sin(a * 9.0 + sin(r * 7.0) * 0.6)) * abs(sin(a * 14.0 - r * 3.0 + 1.3));
  float cracks = 1.0 - smoothstep(0.0, 0.08, rays);
  float frost = (0.18 + 0.12 * sin(r * 40.0 + a * 3.0)) * (1.0 - r * 0.6);
  float rim = smoothstep(0.9, 1.0, r) * (1.0 - smoothstep(1.0, 1.02, r));
  vec3 rgb = edge * frost + mix(color, vec3(1.0), 0.5) * cracks * 0.7 * (1.0 - r * 0.5) + color * rim * 0.5;
  rgb = rgb * behind + mix(color, vec3(1.0), 0.6) * front * 1.4;
  gl_FragColor = vec4(rgb * alpha * step(r, 1.02), 1.0);
}`;

const ICE = new Color3(0.45, 0.82, 1);
const ICE_EDGE = new Color3(0.15, 0.4, 1);
const LIGHT_COLOR = new Color3(0.45, 0.78, 1);
// Timing (s): the front runs out to the edge over WAVE; the spikes stand SPIKES then sink over SINK; the frost on the
// ground fades over FADE.
const WAVE = 0.35;
const SPIKES = 0.9;
const SINK = 0.5;
const FADE = 1.6;
const SPIKE_COUNT = 70;

interface Nova {
  center: Vector3;
  radius: number;
  age: number;
  floor: FxMark;
  rings: FxMark[];
  spikes: Mesh;
}

export const FROST_NOVA_SPELLS = new Set(["frostNova"]);

export class FrostNovaFx {
  private novas: Nova[] = [];
  private pending: { at: number; caster: TransformNode; radius: number; standing?: () => boolean }[] = [];
  private time = 0;
  private seq = 0;

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
    private heightAt: (x: number, z: number) => number,
  ) {}

  // The ability was used: the nova goes off at its release (the hands coming down), around the caster.
  // standing: false when the caster has been killed or stunned before the release (the server drops the nova then).
  onAbility(abilityId: string, caster: TransformNode | undefined, standing?: () => boolean) {
    if (!FROST_NOVA_SPELLS.has(abilityId) || !caster) return;
    const ability = getAbility(abilityId);
    this.pending.push({ at: this.time + (ability?.release ?? 0), caster, radius: ability?.radius ?? 15, standing });
  }

  private burst(caster: TransformNode, radius: number) {
    if (caster.isDisposed()) return;
    const at = caster.getAbsolutePosition();
    const center = new Vector3(at.x, this.heightAt(at.x, at.z) + 0.04, at.z);
    const floor = this.marks.take("frostNovaFloor", ICE, ICE_EDGE);
    floor.mesh.position.copyFrom(center);
    floor.mesh.scaling.set(radius * 2, 1, radius * 2);
    const rings = [this.marks.take("fxRing", ICE, ICE_EDGE), this.marks.take("fxRing", ICE, ICE_EDGE)];
    for (const ring of rings) {
      ring.mesh.position.copyFrom(center);
      ring.mesh.position.y += 0.02;
    }
    const random = seeded(`nova-${++this.seq}`);
    const spikes = buildCrystals(this.scene, "frost-nova", random, (crystal) => {
      for (let i = 0; i < SPIKE_COUNT; i++) {
        // Spread over the zone, fewer near the caster (not in its feet), each leaning outwards.
        const r = radius * (0.2 + 0.78 * Math.sqrt(random()));
        const a = random() * Math.PI * 2;
        const x = Math.sin(a) * r;
        const z = Math.cos(a) * r;
        const height = 0.9 + random() * 1.0;
        const lean = 0.2 + random() * 0.25;
        crystal(z, x, 0.24 + random() * 0.18, height, Math.sin(a) * lean, Math.cos(a) * lean, r / radius);
      }
    });
    spikes.material = iceCrystalMaterial(this.scene, "frost-nova");
    spikes.position.copyFrom(center);
    this.novas.push({ center, radius, age: 0, floor, rings, spikes });
    this.bolts.burst("glace", center.add(new Vector3(0, 0.6, 0)), Vector3.Up(), 1.3);
  }

  update(dt: number) {
    this.time += dt;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const due = this.pending[i];
      if (due.at > this.time) continue;
      this.pending.splice(i, 1);
      if (due.standing?.() !== false) this.burst(due.caster, due.radius);
    }
    for (let i = this.novas.length - 1; i >= 0; i--) {
      const nova = this.novas[i];
      nova.age += dt;
      const t = nova.age;
      const front = Math.min(1, t / WAVE);
      nova.floor.material.setFloat("progress", 1 - (1 - front) * (1 - front));
      nova.floor.material.setFloat("alpha", Math.max(0, 1 - Math.max(0, t - WAVE) / FADE));
      nova.floor.material.setFloat("time", this.time);
      // The fxRing grows from a quarter of its square to nearly all of it as life goes 0 to 1: the front's ring
      // reaches the edge at the end of the wave, the second one follows a little behind.
      nova.rings.forEach((ring, k) => {
        const life = Math.min(1, Math.max(0, (t - k * 0.08) / (WAVE * 1.2)));
        ring.material.setFloat("life", life);
        ring.material.setFloat("alpha", k === 0 ? 1.4 : 0.8);
        const size = (nova.radius * 2) / 0.95;
        ring.mesh.scaling.set(size, 1, size);
      });
      const material = nova.spikes.material as ShaderMaterial;
      // rise 0 to 2 over the wave (the shader brings them out in the order of their distance).
      material.setFloat("rise", Math.min(2, (t / WAVE) * 1.1));
      material.setFloat("sink", Math.min(1, Math.max(0, (t - SPIKES) / SINK)));
      material.setFloat("time", this.time);
      material.setFloat("glow", 1 + 0.4 * Math.max(0, 1 - t / 0.5));
      if (t > Math.max(SPIKES + SINK, WAVE + FADE)) this.remove(i);
    }
  }

  lights(out: SpellLight[]) {
    for (const nova of this.novas) {
      const flash = Math.max(0, 1 - nova.age / 0.5);
      const glow = Math.max(0, 1 - nova.age / (WAVE + FADE));
      out.push({ x: nova.center.x, y: nova.center.y + 1.5, z: nova.center.z, radius: nova.radius * (0.5 + 0.5 * Math.min(1, nova.age / WAVE)), intensity: 1.6 * flash + 0.4 * glow, color: LIGHT_COLOR });
    }
  }

  private remove(index: number) {
    const [nova] = this.novas.splice(index, 1);
    this.marks.give(nova.floor);
    for (const ring of nova.rings) this.marks.give(ring);
    nova.spikes.material?.dispose();
    nova.spikes.dispose();
  }

  clear() {
    this.pending = [];
    while (this.novas.length) this.remove(this.novas.length - 1);
  }

  dispose() {
    this.clear();
  }
}
