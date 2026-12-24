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
// Hour of each half (see game/skyHour.ts): 0 day, 0.5 sunset, 0.75 blue hour, 1 night.
uniform float dawnHour;
uniform float duskHour;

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
  // The hour of the half looked at: that of Dawn on its side, of Dusk on the other, blended over the middle of the sky.
  float hour = mix(dawnHour, duskHour, smoothstep(-0.3, 0.3, dot(d.xz, nightDir)));
  float sunset = smoothstep(0.0, 0.5, hour) * (1.0 - smoothstep(0.55, 0.85, hour));
  float night = smoothstep(0.6, 0.95, hour);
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
  // The sun, on the side of Dawn, sinks to its horizon with the hour of Dawn; at sunset it is low, large and orange.
  float sunHeight = mix(0.5, 0.06, smoothstep(0.0, 0.5, dawnHour)) - 0.2 * smoothstep(0.5, 0.75, dawnHour);
  vec3 sunDir = normalize(vec3(-nightDir.x * 0.8, sunHeight, -nightDir.y * 0.8));
  float sun = dot(d, sunDir);
  // Sunset: orange at the horizon, pink above, violet at the zenith; warmer towards the sun.
  float towardSun = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(sunDir.x, 0.0, sunDir.z))), 0.0);
  vec3 evening = mix(vec3(1.0, 0.56, 0.3), vec3(0.88, 0.46, 0.55), smoothstep(0.0, 0.25, up));
  evening = mix(evening, vec3(0.3, 0.24, 0.5), smoothstep(0.2, 0.8, up));
  evening = mix(evening, vec3(1.0, 0.7, 0.36), pow(towardSun, 6.0) * (1.0 - smoothstep(0.0, 0.35, up)));
  evening = mix(evening, vec3(0.42, 0.28, 0.42), pow(down, 0.5));
  day = mix(day, evening, sunset);
  vec3 sunColor = mix(vec3(1.0, 0.93, 0.7), vec3(1.0, 0.55, 0.25), sunset);
  float discEdge = mix(0.9988, 0.9975, sunset);
  day += sunColor * (smoothstep(discEdge, discEdge + 0.0005, sun) + 0.45 * pow(max(sun, 0.0), 90.0) + (0.18 + 0.4 * sunset) * pow(max(sun, 0.0), 8.0));
  // Clouds: white by day, lit in pink and orange at sunset.
  day = mix(day, mix(vec3(1.0), vec3(1.0, 0.7, 0.58), sunset), cloud * 0.92);

  // Night: dark blue, still stars, some brighter than others, a crescent moon with its halo, clouds barely lit.
  vec3 dark = mix(vec3(0.1, 0.11, 0.26), vec3(0.015, 0.02, 0.08), pow(up, 0.5));
  dark = mix(dark, vec3(0.03, 0.035, 0.11), pow(down, 0.6));
  vec3 cell = floor(d * 140.0);
  float seed = hash3(cell);
  float star = step(0.994, seed) * (1.0 - smoothstep(0.0, 0.6, length(fract(d * 140.0) - 0.5)));
  star *= 0.35 + 0.65 * fract(seed * 137.0);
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
  // Underside of the platform redrawn along the edge of the relief: under the square of the map, or, with a
  // platform, a mass of rock hanging under its outline.
  setEdge(size: number, heightAt: (x: number, z: number) => number, platform?: PlatformShape | null): void;
  // Hour of each half of the sky (see game/skyHour.ts): the side of Dawn, that of Dusk.
  setHours(dawn: number, dusk: number): void;
  update(dt: number): void;
  dispose(): void;
}

// Outline of a platform (GameMap.skyPlatform) and the unit axis it is stretched along.
export interface PlatformShape {
  ux: number;
  uz: number;
  radius: number;
  stretch: number;
}

// Rock under a platform: rings from its edge down to its tip, each a depth under the edge (m), a share of the
// outline, and how much its points stray (share of their distance to the middle). Seen from afar, it is cut in large
// facets.
const ROCK_RINGS: [number, number, number][] = [
  [0, 1, 0],
  [1.1, 1.005, 0],
  [4.5, 0.97, 0.07],
  [10, 0.85, 0.13],
  [16.5, 0.66, 0.18],
  [23, 0.42, 0.24],
  [29, 0.17, 0.3],
];
const ROCK_SIDES = 44;
const ROCK_DAY = new Color3(0.56, 0.47, 0.38);
const ROCK_NIGHT = new Color3(0.3, 0.29, 0.4);

function strayed(i: number, k: number): number {
  const value = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return value - Math.floor(value) - 0.5;
}

// The rock under a platform, and a few boulders adrift around it.
function rockUnder(shape: PlatformShape, heightAt: (x: number, z: number) => number): VertexData {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  // Brown on the side of the day, slate on that of the night (the axis points to the night), uneven from a point to
  // the next.
  const push = (x: number, y: number, z: number, seed: number) => {
    positions.push(x, y, z);
    const night = Math.min(1, Math.max(0, (x * shape.ux + z * shape.uz) / 6 + 0.5));
    const tone = 1 + strayed(seed, 7) * 0.22;
    colors.push((ROCK_DAY.r + (ROCK_NIGHT.r - ROCK_DAY.r) * night) * tone, (ROCK_DAY.g + (ROCK_NIGHT.g - ROCK_DAY.g) * night) * tone, (ROCK_DAY.b + (ROCK_NIGHT.b - ROCK_DAY.b) * night) * tone, 1);
  };
  const outline: [number, number][] = [];
  for (let i = 0; i < ROCK_SIDES; i++) {
    const angle = ((i + 0.5) / ROCK_SIDES) * Math.PI * 2;
    const across = Math.sin(angle) * shape.radius;
    const along = Math.cos(angle) * shape.radius + Math.sign(Math.cos(angle)) * shape.stretch;
    outline.push([across * -shape.uz + along * shape.ux, across * shape.ux + along * shape.uz]);
  }
  const tops = outline.map(([x, z]) => heightAt(x, z));
  const low = Math.min(...tops);
  ROCK_RINGS.forEach(([depth, share, stray], k) => {
    outline.forEach(([x, z], i) => {
      const scale = share * (1 + strayed(i, k) * 2 * stray);
      const y = k === 0 ? tops[i] : low - depth + (k > 1 ? strayed(i + 50, k) * 3 : 0);
      push(x * scale, y, z * scale, i * 9 + k);
    });
  });
  for (let k = 0; k < ROCK_RINGS.length - 1; k++) {
    for (let i = 0; i < ROCK_SIDES; i++) {
      const a = k * ROCK_SIDES + i;
      const b = k * ROCK_SIDES + ((i + 1) % ROCK_SIDES);
      // The diagonal changes side from a facet to the next: no regular weave.
      // Wound so that the facets face outwards (the light of the scene falls on their outer side).
      if ((i + k) % 2) indices.push(a, a + ROCK_SIDES, b, b, a + ROCK_SIDES, b + ROCK_SIDES);
      else indices.push(a, b + ROCK_SIDES, b, a, a + ROCK_SIDES, b + ROCK_SIDES);
    }
  }
  const last = (ROCK_RINGS.length - 1) * ROCK_SIDES;
  const tip = positions.length / 3;
  push(0, low - ROCK_RINGS[ROCK_RINGS.length - 1][0] - 4, 0, 999);
  for (let i = 0; i < ROCK_SIDES; i++) indices.push(tip, last + ((i + 1) % ROCK_SIDES), last + i);
  // Boulders adrift: uneven octahedra around the platform, under its edge.
  for (let n = 0; n < 9; n++) {
    const [ox, oz] = outline[Math.floor(((n + 0.3) / 9) * ROCK_SIDES)];
    const away = 1.06 + (strayed(n, 21) + 0.5) * 0.14;
    const size = 0.9 + (strayed(n, 22) + 0.5) * 1.8;
    const cx = ox * away;
    const cy = low - 5 - (strayed(n, 23) + 0.5) * 13;
    const cz = oz * away;
    const first = positions.length / 3;
    const corners = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    corners.forEach(([x, y, z], c) => push(cx + x * size * (1 + strayed(n * 6 + c, 24) * 0.7), cy + y * size * (1 + strayed(n * 6 + c, 25) * 0.7), cz + z * size * (1 + strayed(n * 6 + c, 26) * 0.7), n * 6 + c + 300));
    for (const [a, b, c] of [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]]) indices.push(first + a, first + c, first + b);
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.colors = colors;
  return data;
}

// Under the edge of the map: a wall this high, then rock that narrows down to a flat bottom.
const WALL = 1.5;
const ROCK_DEPTH = 0.3;
const ROCK_NARROW = 0.5;

export function createSkyArena(scene: Scene): SkyArenaScenery {
  const material = new ShaderMaterial("sky-arena", scene, "skyArena", { attributes: ["position"], uniforms: ["worldViewProjection", "nightDir", "time", "dawnHour", "duskHour"] });
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  const axis = new Vector2(0, -1);
  let time = 0;
  material.setVector2("nightDir", axis);
  material.setFloat("time", 0);
  material.setFloat("dawnHour", 0.5);
  material.setFloat("duskHour", 0.5);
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
    setEdge(size, heightAt, platform) {
      under?.dispose();
      if (platform) {
        under = new Mesh("sky-arena-under", scene);
        rockUnder(platform, heightAt).applyToMesh(under);
        under.convertToFlatShadedMesh();
        // Its colors are those of its points.
        rock.diffuseColor = Color3.White();
        // Its facets look down, away from the light of the scene: the glow of the sea of clouds below lifts them, the
        // light only sets a facet apart from the next.
        rock.emissiveColor = new Color3(0.52, 0.52, 0.52);
        rock.backFaceCulling = false;
        under.material = rock;
        under.isPickable = false;
        return;
      }
      rock.diffuseColor = new Color3(0.46, 0.43, 0.47);
      rock.emissiveColor = Color3.Black();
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
    setHours(dawn, dusk) {
      material.setFloat("dawnHour", dawn);
      material.setFloat("duskHour", dusk);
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
