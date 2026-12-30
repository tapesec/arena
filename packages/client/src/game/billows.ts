import { Constants } from "@babylonjs/core/Engines/constants";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";
import { seeded } from "./iceWallFx";

// Smoke, drawn once at loading (2026-12-30): each picture is a heap of soft balls melting into one another, stirred by a
// noise and lit from above, as a painter draws a cloud. Four of them side by side. Red: how lit; blue: how thick (it wears
// away from the thinnest); alpha: its shape, ragged and soft at the rim.

export const BILLOWS = 4;
const SIDE = 96;
const LOBES = 15;
// How widely two balls melt together (shares of the picture's half).
const MELT = 0.07;

// Smooth noise, 0 to 1, a few sizes of it.
const TABLE = 64;
let table: Float32Array | null = null;
function clouded(seed: number, x: number, y: number): number {
  if (!table) {
    const random = seeded("billows");
    table = Float32Array.from({ length: TABLE * TABLE }, () => random());
  }
  const values = table;
  const at = (ix: number, iy: number) => values[((iy + seed * 11) & (TABLE - 1)) * TABLE + ((ix + seed * 23) & (TABLE - 1))];
  let sum = 0;
  let share = 0.5;
  for (let size = 0; size < 3; size++) {
    // (No arrays here: it runs a hundred thousand times.)
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = at(ix, iy);
    const b = at(ix + 1, iy);
    const c = at(ix, iy + 1);
    const d = at(ix + 1, iy + 1);
    sum += share * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v);
    x = x * 2.03 + 5.1;
    y = y * 2.03 + 1.7;
    share /= 2;
  }
  return sum / 0.875;
}

export function drawBillows(side = SIDE): Uint8Array {
  const width = side * BILLOWS;
  const data = new Uint8Array(width * side * 4);
  const heights = new Float32Array(side * side);
  for (let tile = 0; tile < BILLOWS; tile++) {
    const random = seeded(`billow-${tile}`);
    const balls = [{ x: 0, y: -0.05, z: 0, r: 0.6 }];
    for (let i = 0; i < LOBES; i++) {
      const angle = (i * 2.399963 + random() * 0.8) % (Math.PI * 2);
      const out = 0.56 * Math.sqrt((i + 0.5) / LOBES);
      balls.push({ x: Math.cos(angle) * out, y: Math.sin(angle) * out, z: 0.34 * Math.sqrt(1 - out * out) * (0.5 + 0.7 * random()), r: 0.2 + 0.17 * random() });
    }
    for (let py = 0; py < side; py++) {
      for (let px = 0; px < side; px++) {
        const x0 = ((px + 0.5) / side) * 2 - 1;
        const y0 = ((py + 0.5) / side) * 2 - 1;
        const rim = 1 - Math.hypot(x0, y0);
        if (rim <= 0) {
          heights[py * side + px] = 0;
          continue;
        }
        // Stirred: no edge of a ball stays round.
        const x = x0 + 0.2 * (clouded(tile, x0 * 2.6 + 9, y0 * 2.6) - 0.5);
        const y = y0 + 0.2 * (clouded(tile + 7, x0 * 2.6, y0 * 2.6 + 9) - 0.5);
        let sum = 0;
        for (const ball of balls) {
          const deep = ball.r * ball.r - (x - ball.x) ** 2 - (y - ball.y) ** 2;
          // (Below 0 outside of it: the balls melt there too.)
          const height = deep > 0 ? ball.z + Math.sqrt(deep) : ball.z + deep * 3;
          sum += Math.exp(height / MELT);
        }
        heights[py * side + px] = Math.min(rim * 3.2, MELT * Math.log(sum) + 0.1 * (clouded(tile + 3, x0 * 2.6, y0 * 2.6) - 0.5));
      }
    }
    const get = (px: number, py: number) => Math.max(0, heights[Math.max(0, Math.min(side - 1, py)) * side + Math.max(0, Math.min(side - 1, px))]);
    const step = 8 / side;
    for (let py = 0; py < side; py++) {
      for (let px = 0; px < side; px++) {
        const height = get(px, py);
        // Its slope tells how it is lit: from above, a little from the right. Its foot is in the shade.
        const nx = (0.65 * (get(px - 2, py) - get(px + 2, py))) / step;
        const ny = (0.65 * (get(px, py - 2) - get(px, py + 2))) / step;
        const light = (0.35 * nx + 0.78 * ny + 0.52) / Math.sqrt(1 + nx * nx + ny * ny);
        const y = ((py + 0.5) / side) * 2 - 1;
        const at = (py * width + tile * side + px) * 4;
        data[at] = 255 * Math.max(0, Math.min(1, 0.34 + 0.36 * light + 0.3 * y));
        data[at + 1] = 255;
        data[at + 2] = 255 * Math.min(1, height / 0.85);
        const cover = Math.max(0, Math.min(1, (height - 0.02) / 0.55));
        data[at + 3] = 255 * cover * cover * (3 - 2 * cover);
      }
    }
  }
  return data;
}

export function billowTexture(scene: Scene): RawTexture {
  const texture = RawTexture.CreateRGBATexture(drawBillows(), SIDE * BILLOWS, SIDE, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return texture;
}

// For the fragment shaders of a SpriteLayer drawn with it: the picture `tile` at vUV (its edges kept off its neighbours').
export const BILLOW_GLSL = `
uniform sampler2D billows;
vec4 billow(float tile, vec2 at) {
  return texture2D(billows, vec2((tile + 0.5 + at.x * 0.49) / ${BILLOWS}.0, 0.5 + at.y * 0.49));
}`;
