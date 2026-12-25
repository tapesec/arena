import { Constants } from "@babylonjs/core/Engines/constants";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";

// The floor of the sky arena (decided on 2026-12-23: the bare sand, the same everywhere, looked unfinished): an old
// paved emblem showing through the sand around the middle, the sun's rays on the half of Dawn, the phases of the moon
// on that of Dusk; loose slabs around it; trodden patches, and sand drifted up against the walls. Flat shapes in quiet
// tones: the marks of the spells must still be read on top of it. Drawn once on a canvas, one texture:
// - red: the stone, each slab its own shade;
// - green: the figures inlaid in it;
// - blue: a noise that repeats, which buries parts of the emblem, treads patches and shapes the drifts.
// The rest is worked out in the ground's shader (ARENA_FLOOR_CODE).

const PIXELS = 1024;
// Side of the square the emblem is drawn in (m).
export const FLOOR_SIZE = 20;
const NOISE = 256;

export function createArenaFloor(scene: Scene): DynamicTexture {
  const texture = new DynamicTexture("arena-floor", PIXELS, scene, true, Texture.TRILINEAR_SAMPLINGMODE, Constants.TEXTUREFORMAT_RGBA);
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 4;
  const pen = texture.getContext() as CanvasRenderingContext2D;
  pen.fillStyle = "#000";
  pen.fillRect(0, 0, PIXELS, PIXELS);
  // In meters from the middle: x across the arena, y towards Dawn (the texture is turned over when sent).
  pen.save();
  pen.translate(PIXELS / 2, PIXELS / 2);
  pen.scale(PIXELS / FLOOR_SIZE, PIXELS / FLOOR_SIZE);
  drawEmblem(pen, random(11));
  pen.restore();
  // The noise, blue alone, stretched and added by the canvas: worked out pixel by pixel it held the loading up.
  const noise = repeatingNoise(random(5));
  const small = document.createElement("canvas");
  small.width = small.height = NOISE;
  const smallPen = small.getContext("2d")!;
  const image = smallPen.createImageData(NOISE, NOISE);
  for (let i = 0; i < noise.length; i++) {
    image.data[i * 4 + 2] = noise[i];
    image.data[i * 4 + 3] = 255;
  }
  smallPen.putImageData(image, 0, 0);
  pen.globalCompositeOperation = "lighter";
  pen.drawImage(small, 0, 0, PIXELS, PIXELS);
  pen.globalCompositeOperation = "source-over";
  texture.update();
  return texture;
}

function drawEmblem(pen: CanvasRenderingContext2D, rand: () => number) {
  const stone = () => `rgb(${Math.round(175 + rand() * 80)}, 0, 0)`;
  // A piece of ring between two radii and two angles.
  const arc = (inner: number, outer: number, from: number, to: number) => {
    pen.beginPath();
    pen.arc(0, 0, outer, from, to);
    pen.arc(0, 0, inner, to, from, true);
    pen.closePath();
    pen.fill();
  };
  // The outer ring, large slabs with sand in their joints, a few gone; a thin one inside.
  const slabs = 26;
  for (let i = 0; i < slabs; i++) {
    if (rand() < 0.14) continue;
    pen.fillStyle = stone();
    const from = (i / slabs) * Math.PI * 2;
    arc(5.15, 6.45, from + 0.012, from + (Math.PI * 2) / slabs - 0.012);
  }
  for (let i = 0; i < 14; i++) {
    pen.fillStyle = stone();
    const from = (i / 14) * Math.PI * 2;
    arc(4.72, 4.98, from + 0.012, from + (Math.PI * 2) / 14 - 0.012);
  }
  // The figures, inlaid in the stone: green over red. Dawn (y > 0): the rays of a rising sun, long and short.
  pen.fillStyle = "rgb(200, 255, 0)";
  for (let i = 0; i < 11; i++) {
    const angle = ((i + 0.5) / 11) * Math.PI;
    const long = i % 2 === 0;
    const half = long ? 0.105 : 0.07;
    pen.beginPath();
    pen.moveTo(Math.cos(angle - half) * 2.95, Math.sin(angle - half) * 2.95);
    pen.lineTo(Math.cos(angle) * (long ? 4.5 : 3.9), Math.sin(angle) * (long ? 4.5 : 3.9));
    pen.lineTo(Math.cos(angle + half) * 2.95, Math.sin(angle + half) * 2.95);
    pen.closePath();
    pen.fill();
  }
  // Dusk (y < 0): the phases of the moon, full in the middle, thinner towards the sides.
  for (const [i, phase] of [0.25, 0.6, 1, 0.6, 0.25].entries()) {
    const angle = -((i + 0.75) / 5.5) * Math.PI;
    const size = 0.42 + 0.26 * phase;
    moon(pen, Math.cos(angle) * 3.72, Math.sin(angle) * 3.72, size, phase, i < 2 ? 1 : -1);
  }
  // Loose slabs around, fewer and smaller away from the ring.
  for (let i = 0; i < 26; i++) {
    const angle = rand() * Math.PI * 2;
    const away = rand();
    const radius = 7 + away * 2.1;
    const size = (1 - away * 0.5) * (0.45 + rand() * 0.45);
    pen.save();
    pen.translate(Math.cos(angle) * radius, Math.sin(angle) * radius);
    pen.rotate(angle + (rand() - 0.5) * 0.7);
    pen.fillStyle = stone();
    pen.fillRect(-size / 2, -size * 0.7, size, size * 1.4);
    pen.restore();
  }
}

// A moon lit on one side (lit: 1 towards +x, -1 the other), phase 1 full.
function moon(pen: CanvasRenderingContext2D, x: number, y: number, size: number, phase: number, lit: number) {
  pen.save();
  pen.translate(x, y);
  pen.scale(lit, 1);
  pen.beginPath();
  if (phase >= 1) pen.arc(0, 0, size, 0, Math.PI * 2);
  else {
    pen.arc(0, 0, size, -Math.PI / 2, Math.PI / 2);
    // Its edge of shadow: half an ellipse, bulging into the lit side for a crescent, out of it past the half moon.
    const bulge = size * Math.abs(1 - 2 * phase);
    pen.ellipse(0, 0, bulge, size, 0, Math.PI / 2, -Math.PI / 2, phase < 0.5);
  }
  pen.closePath();
  pen.fill();
  pen.restore();
}

// Three octaves of value noise that repeat over the square (0 to 255).
function repeatingNoise(rand: () => number): Float32Array {
  const out = new Float32Array(NOISE * NOISE);
  let total = 0;
  for (const [cells, weight] of [[5, 1], [11, 0.5], [23, 0.25]] as const) {
    const grid = Float32Array.from({ length: cells * cells }, rand);
    total += weight;
    for (let y = 0; y < NOISE; y++) {
      for (let x = 0; x < NOISE; x++) out[y * NOISE + x] += weight * between(grid, cells, (x * cells) / NOISE, (y * cells) / NOISE);
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] / total) * 255;
  return out;
}

// The value at a point of a square grid that repeats, eased between its four neighbours.
function between(grid: Float32Array, side: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const u = ease(x - x0);
  const v = ease(y - y0);
  const at = (i: number, j: number) => grid[(j % side) * side + (i % side)];
  const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * u;
  const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * u;
  return top + (bottom - top) * v;
}

// The same drawing for everyone, at every start.
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// GLSL, on baseColor before the light: groundFloor holds the distance of the walls from the middle line, the stretch of the stadium and the side of the emblem's square; halfAxis runs from Dawn to Dusk.
export const ARENA_FLOOR_CODE = `
{
  float gfAlong = dot(vPositionW.xz, halfAxis.xy);
  float gfAcross = dot(vPositionW.xz, vec2(-halfAxis.y, halfAxis.x));
  float gfWide = texture2D(groundFloorMap, vPositionW.xz / 31.0).b;
  float gfFine = texture2D(groundFloorMap, vPositionW.xz / 9.7 + 0.37).b;
  vec2 gfUV = vec2(gfAcross, gfAlong) / groundFloor.z + 0.5;
  vec4 gfDrawn = texture2D(groundFloorMap, gfUV);
  // Trodden sand, in broad patches.
  baseColor.rgb *= mix(1.0, 0.87, smoothstep(0.50, 0.56, gfWide * 0.75 + gfFine * 0.25));
  // Sand drifted against the walls: paler, with a soft uneven edge.
  float gfFar = length(vec2(gfAcross, max(abs(gfAlong) - groundFloor.y, 0.0)));
  baseColor.rgb *= 1.0 + 0.14 * smoothstep(-0.2, 0.2, gfFar - groundFloor.x + 1.5 + (gfFine - 0.5) * 4.0);
  // The emblem, buried here and there.
  vec2 gfIn = step(abs(gfUV - 0.5), vec2(0.49));
  float gfShown = gfIn.x * gfIn.y * smoothstep(0.36, 0.46, gfFine * 0.7 + gfWide * 0.3);
  float gfDusk = smoothstep(-0.6, 0.6, gfAlong);
  vec3 gfStone = mix(vec3(0.80, 0.70, 0.55), vec3(0.72, 0.68, 0.82), gfDusk) * (0.55 + 0.45 * gfDrawn.r);
  vec3 gfFigure = mix(vec3(1.0, 0.80, 0.38), vec3(1.25, 1.2, 1.5), gfDusk);
  baseColor.rgb = mix(baseColor.rgb, gfStone, smoothstep(0.35, 0.6, gfDrawn.r) * gfShown * 0.7);
  baseColor.rgb = mix(baseColor.rgb, gfFigure, smoothstep(0.4, 0.6, gfDrawn.g) * gfShown * 0.6);
}
`;

// GLSL, on the lit color of the ground: the shadow and the hidden sky of the fixed decor (see arenaLight.ts), drawn
// over the area HALF_X by HALF_Z of scripts/bake-arena-light.py; groundFloor.w is 0 until the picture is there,
// groundHoleAxis.z how far the shadow of the gates has slid away from Dawn (m). The live shadows, those of the fighters, are
// already in the color.
export const ARENA_LIGHT_CODE = `
{
  vec2 gfLight = mix(vec2(1.0), texture2D(groundLightMap, vPositionW.xz / vec2(40.0, 56.0) + 0.5).rg, groundFloor.w);
  float gfGate = mix(1.0, texture2D(groundLightMap, vec2(vPositionW.x, vPositionW.z + groundHoleAxis.z) / vec2(40.0, 56.0) + 0.5).b, groundFloor.w);
  color.rgb *= mix(vec3(0.52, 0.52, 0.72), vec3(1.0), min(gfLight.r, mix(0.3, 1.0, gfGate))) * mix(vec3(0.42, 0.38, 0.52), vec3(1.0), gfLight.g);
}
`;
