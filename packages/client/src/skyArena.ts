import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Effect } from "@babylonjs/core/Materials/effect";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector2 } from "@babylonjs/core/Maths/math.vector";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";

// Setting of a sky arena (GameMap.skyArena, the small arena of the 3v3 format): the map is a platform that floats in
// a sky split in two, blue with a sun and a few clouds on the side of the first start (Dawn), dark with a moon and
// stars on the side of the second (Dusk). Nothing surrounds the map: this sky is all there is to see around and below.

Effect.ShadersStore.skyArenaVertexShader = `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

Effect.ShadersStore.skyArenaFragmentShader = `
precision highp float;
varying vec3 vDir;
uniform vec2 nightDir;
uniform float time;

float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(17.0, 9.0);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  // 0 on the side of the day, 1 on the side of the night, blended over the middle of the sky.
  float night = smoothstep(-0.3, 0.3, dot(d.xz, nightDir));
  float up = max(d.y, 0.0);
  float down = max(-d.y, 0.0);

  // Clouds: a layer above (a few) and one below (a sea of clouds under the platform), drifting slowly.
  vec2 uv = d.xz / (abs(d.y) + 0.22);
  float above = smoothstep(0.56, 0.82, fbm(uv * 1.3 + vec2(time * 0.012, 0.0))) * smoothstep(0.02, 0.25, up);
  float below = smoothstep(0.38, 0.7, fbm(uv * 1.7 + vec2(-time * 0.008, 3.0))) * smoothstep(0.03, 0.3, down);
  float cloud = max(above, below);

  // Day: blue deepening towards the zenith and below, white clouds, a sun with its glow.
  vec3 day = mix(vec3(0.78, 0.89, 0.98), vec3(0.22, 0.48, 0.9), pow(up, 0.55));
  day = mix(day, vec3(0.42, 0.63, 0.93), pow(down, 0.6));
  vec3 sunDir = normalize(vec3(-nightDir.x * 0.8, 0.5, -nightDir.y * 0.8));
  float sun = dot(d, sunDir);
  day += vec3(1.0, 0.93, 0.7) * (smoothstep(0.9988, 0.9993, sun) + 0.45 * pow(max(sun, 0.0), 90.0) + 0.18 * pow(max(sun, 0.0), 8.0));
  day = mix(day, vec3(1.0), cloud * 0.92);

  // Night: dark blue, stars that twinkle, a crescent moon with its halo, clouds barely lit.
  vec3 dark = mix(vec3(0.1, 0.11, 0.26), vec3(0.015, 0.02, 0.08), pow(up, 0.5));
  dark = mix(dark, vec3(0.03, 0.035, 0.11), pow(down, 0.6));
  vec3 cell = floor(d * 140.0);
  float seed = hash3(cell);
  float star = step(0.994, seed) * (1.0 - smoothstep(0.0, 0.6, length(fract(d * 140.0) - 0.5)));
  star *= 0.6 + 0.4 * sin(time * (1.5 + seed * 40.0) + seed * 100.0);
  dark += vec3(0.9, 0.93, 1.0) * star * (1.0 - cloud);
  vec3 moonDir = normalize(vec3(nightDir.x * 0.8, 0.5, nightDir.y * 0.8));
  float moon = dot(d, moonDir);
  // Crescent: the disc, minus a disc slightly aside.
  vec3 biteDir = normalize(moonDir + vec3(-nightDir.y, 0.35, nightDir.x) * 0.022);
  float disc = smoothstep(0.9982, 0.9986, moon) * (1.0 - smoothstep(0.9984, 0.9988, dot(d, biteDir)));
  dark += vec3(0.95, 0.95, 0.85) * disc + vec3(0.5, 0.55, 0.8) * (0.3 * pow(max(moon, 0.0), 120.0) + 0.1 * pow(max(moon, 0.0), 12.0));
  dark = mix(dark, vec3(0.16, 0.17, 0.3), cloud * 0.75);

  gl_FragColor = vec4(mix(day, dark, night), 1.0);
}`;

export interface SkyArenaScenery {
  // Side of the night: from the first start towards the second.
  setAxis(first: { x: number; z: number } | undefined, second: { x: number; z: number } | undefined): void;
  // Underside of the platform redrawn along the edge of the relief.
  setEdge(size: number, heightAt: (x: number, z: number) => number): void;
  update(dt: number): void;
  dispose(): void;
}

// Under the edge of the map: a wall this high, then rock that narrows down to a flat bottom.
const WALL = 1.5;
const ROCK_DEPTH = 0.3;
const ROCK_NARROW = 0.5;

export function createSkyArena(scene: Scene): SkyArenaScenery {
  const material = new ShaderMaterial("sky-arena", scene, "skyArena", { attributes: ["position"], uniforms: ["worldViewProjection", "nightDir", "time"] });
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  const axis = new Vector2(0, -1);
  let time = 0;
  material.setVector2("nightDir", axis);
  material.setFloat("time", 0);
  const dome = CreateSphere("sky-arena", { diameter: 1000, segments: 24 }, scene);
  dome.material = material;
  dome.infiniteDistance = true;
  dome.isPickable = false;
  dome.applyFog = false;

  const rock = new StandardMaterial("sky-arena-rock", scene);
  rock.diffuseColor = new Color3(0.46, 0.43, 0.47);
  rock.specularColor = Color3.Black();
  let under: Mesh | null = null;

  return {
    setAxis(first, second) {
      if (!first || !second) return;
      const x = second.x - first.x;
      const z = second.z - first.z;
      const length = Math.hypot(x, z);
      if (length < 1e-3) return;
      axis.set(x / length, z / length);
      material.setVector2("nightDir", axis);
    },
    setEdge(size, heightAt) {
      under?.dispose();
      const half = size / 2;
      // Points of the edge, one per meter, around the square.
      const edge: [number, number][] = [];
      for (let i = 0; i < size; i++) edge.push([-half + i, -half]);
      for (let i = 0; i < size; i++) edge.push([half, -half + i]);
      for (let i = 0; i < size; i++) edge.push([half - i, half]);
      for (let i = 0; i < size; i++) edge.push([-half, half - i]);
      const tops = edge.map(([x, z]) => heightAt(x, z));
      const low = Math.min(...tops);
      const bottom = low - WALL - size * ROCK_DEPTH;
      const positions: number[] = [];
      const indices: number[] = [];
      // Three rings: the edge of the ground, the foot of the wall, the narrowed bottom.
      edge.forEach(([x, z], i) => {
        positions.push(x, tops[i], z, x, low - WALL, z, x * ROCK_NARROW, bottom, z * ROCK_NARROW);
      });
      const count = edge.length;
      for (let i = 0; i < count; i++) {
        const a = i * 3;
        const b = ((i + 1) % count) * 3;
        for (const ring of [0, 1]) indices.push(a + ring, b + ring, a + ring + 1, b + ring, b + ring + 1, a + ring + 1);
      }
      // Flat bottom, as a fan around its center.
      const center = positions.length / 3;
      positions.push(0, bottom, 0);
      for (let i = 0; i < count; i++) indices.push(center, i * 3 + 2, ((i + 1) % count) * 3 + 2);
      const normals: number[] = [];
      VertexData.ComputeNormals(positions, indices, normals);
      const data = new VertexData();
      data.positions = positions;
      data.indices = indices;
      data.normals = normals;
      under = new Mesh("sky-arena-under", scene);
      data.applyToMesh(under);
      under.convertToFlatShadedMesh();
      rock.backFaceCulling = false;
      under.material = rock;
      under.isPickable = false;
    },
    update(dt) {
      time += dt;
      material.setFloat("time", time);
    },
    dispose() {
      dome.dispose();
      material.dispose();
      under?.dispose();
      rock.dispose();
    },
  };
}
