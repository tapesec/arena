import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import { seededRandom } from "./seededRandom";

// The ground cracked around what is driven into it (the Dawn Blade's planted umbrella, the Guardian's idol): a small
// dark pit, thin cracks that taper and fork, each with a lit lip. They follow the ground, open as it strikes, and fade
// once it is gone.

const DARK = [0.13, 0.06, 0.06] as const;
const LIP = [1, 0.86, 0.62] as const;
const ALPHA = { dark: 0.85, lip: 0.4 };
const LIFT = 0.035;
const OPEN = 0.12;
const FADE = 0.6;

export class GroundCracks {
  private mesh: Mesh;
  private age = 0;
  private leftFor = -1;

  get meshes(): Mesh[] {
    return [this.mesh];
  }

  // radius: how far the longest cracks run (m); arms: how many leave the middle; lit: the colour of
  // their lips.
  constructor(scene: Scene, x: number, z: number, radius: number, arms: number, heightAt: (x: number, z: number) => number, lit: readonly [number, number, number] = LIP) {
    const random = seededRandom(Math.round((x * 73 + z * 151) * 10));
    const ground = heightAt(x, z);
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const vertex = (px: number, pz: number, tone: readonly [number, number, number], alpha: number) => {
      positions.push(px, heightAt(x + px, z + pz) - ground, pz);
      colors.push(...tone, alpha);
      return positions.length / 3 - 1;
    };
    // A broken line that thins out, drawn as a strip; aside: shifted (its lip).
    const strip = (line: { x: number; z: number; wide: number }[], tone: readonly [number, number, number], alpha: number, aside: number) => {
      let before: [number, number] | null = null;
      line.forEach((at, i) => {
        const a = line[Math.max(0, i - 1)];
        const b = line[Math.min(line.length - 1, i + 1)];
        const far = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const [nx, nz] = [(b.z - a.z) / far, -(b.x - a.x) / far];
        const pair: [number, number] = [
          vertex(at.x + nx * at.wide + aside, at.z + nz * at.wide - aside, tone, alpha),
          vertex(at.x - nx * at.wide + aside, at.z - nz * at.wide - aside, tone, alpha),
        ];
        if (before) indices.push(before[0], before[1], pair[0], pair[0], before[1], pair[1]);
        before = pair;
      });
    };
    const lines: { x: number; z: number; wide: number }[][] = [];
    const run = (fx: number, fz: number, way: number, length: number, wide: number, forks: boolean) => {
      const line = [{ x: fx, z: fz, wide }];
      const steps = Math.max(3, Math.round(length / 0.16));
      let angle = way;
      let [px, pz] = [fx, fz];
      for (let i = 1; i <= steps; i++) {
        angle += (random() - 0.5) * 1.1 + (way - angle) * 0.4;
        px += (Math.sin(angle) * length) / steps;
        pz += (Math.cos(angle) * length) / steps;
        line.push({ x: px, z: pz, wide: wide * (1 - i / steps) });
        if (forks && i > 1 && i < steps - 1 && random() < 0.4) run(px, pz, angle + (random() < 0.5 ? -1 : 1) * (0.6 + random() * 0.5), length * (0.25 + random() * 0.2), wide * (1 - i / steps) * 0.8, false);
      }
      lines.push(line);
    };
    for (let i = 0; i < arms; i++) run(0, 0, ((i + random() * 0.6) / arms) * Math.PI * 2, radius * (0.55 + random() * 0.45), radius * 0.032, true);
    for (const line of lines) strip(line, lit, lit === LIP ? ALPHA.lip : 0.95, lit === LIP ? 0.018 : 0.03);
    for (const line of lines) strip(line, DARK, ALPHA.dark, 0);
    const middle = vertex(0, 0, DARK, ALPHA.dark);
    const rim = Array.from({ length: 9 }, (_, i) => {
      const angle = (i / 9) * Math.PI * 2;
      const far = radius * (0.1 + random() * 0.07);
      return vertex(Math.sin(angle) * far, Math.cos(angle) * far, DARK, ALPHA.dark);
    });
    rim.forEach((at, i) => indices.push(middle, at, rim[(i + 1) % rim.length]));

    this.mesh = new Mesh("ground-cracks", scene);
    const data = new VertexData();
    Object.assign(data, { positions, colors, indices, normals: positions.map((_, i) => (i % 3 === 1 ? 1 : 0)) });
    data.applyToMesh(this.mesh);
    this.mesh.position.set(x, ground + LIFT, z);
    this.mesh.isPickable = false;
    this.mesh.hasVertexAlpha = true;
    const material = new StandardMaterial("ground-cracks", scene);
    material.disableLighting = true;
    material.emissiveColor = Color3.White();
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.zOffset = -2;
    this.mesh.material = material;
    this.mesh.scaling.setAll(0.01);
  }

  // What was driven in is gone: they fade.
  leave() {
    if (this.leftFor < 0) this.leftFor = 0;
  }

  // False once there is nothing left to show.
  update(dt: number): boolean {
    this.age += dt;
    const open = Math.min(1, this.age / OPEN);
    this.mesh.scaling.set(open, 1, open);
    if (this.leftFor >= 0) this.leftFor += dt;
    this.mesh.visibility = Math.max(0, 1 - Math.max(0, this.leftFor) / FADE);
    return this.leftFor < FADE;
  }

  dispose() {
    this.mesh.dispose(false, true);
  }
}
