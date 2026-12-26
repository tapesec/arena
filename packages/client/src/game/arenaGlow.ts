import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";

// Light around what shines in the arena of the 3v3 (chosen on 2026-12-26 over a bloom, which burnt out the sand in the
// sun): a soft halo around each flame and heap of crystals, and the spells glow (see spellGlow.ts). On computers only:
// phones and tablets keep the picture without it, for their frame rate.

// Strength of the glow of the spells: ?spells=0 to 3 in the address tries another.
const SPELL_GLOW = 1.2;

export function askedSpellGlow(search: string): number {
  const asked = new URLSearchParams(search).get("spells");
  const strength = asked ? Number(asked.replace(",", ".")) : NaN;
  return strength >= 0 && strength <= 3 ? strength : SPELL_GLOW;
}

// Middle of the light, its color "#rrggbb", the width of the halo (m) and its strength (0-1).
export interface HaloSpot {
  x: number;
  y: number;
  z: number;
  color: string;
  size: number;
  power: number;
}

// Each halo is a quad turned to the camera by the shader, brought nearer along the line of sight so that the bowl of
// the brazier does not cut it.
Effect.ShadersStore.arenaHaloVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec4 color;
uniform mat4 view;
uniform mat4 projection;
varying vec2 vAt;
varying vec4 vTone;
void main() {
  vec4 at = view * vec4(position, 1.0);
  at.xyz *= 1.0 - min(1.2 / length(at.xyz), 0.5);
  at.xy += uv;
  vAt = sign(uv);
  vTone = color;
  gl_Position = projection * at;
}`;

// Flat in the middle, where it adds to the flame itself: brighter, but its painted tones still show.
Effect.ShadersStore.arenaHaloFragmentShader = `
precision highp float;
varying vec2 vAt;
varying vec4 vTone;
void main() {
  float away = max(1.0 - length(vAt), 0.0);
  float strength = min(away * away, 0.5) * vTone.a;
  gl_FragColor = vec4(vTone.rgb * strength, strength);
}`;

// All the halos in one mesh: a single draw.
export function createHalos(scene: Scene, spots: HaloSpot[]): Mesh {
  const data = new VertexData();
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (const { x, y, z, color, size, power } of spots) {
    const first = positions.length / 3;
    const { r, g, b } = Color3.FromHexString(color);
    for (const [across, up] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      positions.push(x, y, z);
      uvs.push((across * size) / 2, (up * size) / 2);
      colors.push(r, g, b, power);
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  data.positions = positions;
  data.uvs = uvs;
  data.colors = colors;
  data.indices = indices;
  const mesh = new Mesh("arena-halos", scene);
  data.applyToMesh(mesh);
  const material = new ShaderMaterial("arena-halos", scene, "arenaHalo", { attributes: ["position", "uv", "color"], uniforms: ["view", "projection"], needAlphaBlending: true });
  // Screen, not a sum: the nearer to white, the less it adds.
  material.alphaMode = Constants.ALPHA_SCREENMODE;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.onDisposeObservable.addOnce(() => material.dispose());
  return mesh;
}

// Lights the arena; returns what takes it away.
export function lightArena(scene: Scene, spots: HaloSpot[]): () => void {
  const halos = createHalos(scene, spots);
  const strength = askedSpellGlow(window.location.search);
  let gone = false;
  let stop: (() => void) | null = null;
  // Loaded apart: phones do without it.
  if (strength > 0) {
    void import("./spellGlow").then(({ startSpellGlow }) => {
      if (!gone && !scene.isDisposed) stop = startSpellGlow(scene, strength);
    });
  }
  return () => {
    gone = true;
    stop?.();
    halos.dispose();
  };
}
