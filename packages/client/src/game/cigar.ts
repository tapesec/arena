import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { refreshWorld } from "./bones";
import { SpriteLayer } from "./spriteLayer";
import { mountItemGlow, seenFromAbove, stepLit, type WornLight } from "./wornLights";

// The cigar of Jabal, the Builder (the designer, 2026-12-31): its tip glows red, brighter as he draws on it, and a thread of
// smoke rises from it, then widens and wears away. The smoke stays where it was let out: it trails behind him as he runs.

// Item of the editor's catalog.
export const CIGAR = "TwilightRift/Cigare";

// Its lit end in the space of the item (m; from how assemble-digger-gear.mjs lays it in his mouth), and the way it points.
const TIP: [number, number, number] = [0.1816, 0.0171, 0.382];
const POINTS = new Vector3(0.601, 0.215, 0.953).normalize();
// The ember: how wide and how long (m).
const EMBER = { width: 0.092, length: 0.085 };
const RED = Color3.FromHexString("#ff2a0c");
const HOT = Color3.FromHexString("#ff5a1c");

// He draws on it this often (s, and up to this much more), for this long.
const DRAW = { every: 3.2, more: 2.6, time: 1.1 };

// The smoke: puffs per second, how long each lasts (s), how fast it rises (m/s), its width as it comes out and at the end (m).
const PUFFS = { rate: 7, life: 1.5, rise: 0.55, from: 0.07, to: 0.32, alpha: 0.4 };
const MOST = Math.ceil(PUFFS.rate * 1.8 * PUFFS.life) + 2;
const SMOKE = new Color3(0.93, 0.91, 0.93);
// Measured on him in the arena, where a character is this many times its model.
const MADE_FOR = 1.2;
const WIND = { x: 0.13, z: 0.05 };

Effect.ShadersStore.cigarEmberVertexShader = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vAt;
void main() {
  vAt = position * 2.0;
  gl_Position = viewProjection * world * vec4(position, 1.0);
}`;

// Coals: bright cracks between darker flakes of ash, which crawl slowly.
Effect.ShadersStore.cigarEmberFragmentShader = `
precision highp float;
varying vec3 vAt;
uniform float heat;
uniform float lit;
uniform float time;
void main() {
  float coals = sin(vAt.x * 7.0 + time * 0.5) * sin(vAt.y * 8.0 - time * 0.4) * sin(vAt.z * 6.0 + 1.3 + time * 0.3);
  float hot = clamp(0.55 + 0.6 * coals + 0.45 * heat, 0.0, 1.0);
  vec3 tone = mix(vec3(0.62, 0.05, 0.02), vec3(1.0, 0.2, 0.04), smoothstep(0.1, 0.55, hot));
  tone = mix(tone, vec3(1.0, 0.5, 0.14), smoothstep(0.75, 1.05, hot));
  gl_FragColor = vec4(mix(vec3(0.16, 0.15, 0.15), tone, lit), 1.0);
}`;

// A puff (vLook: its age 0 to 1, alpha, how deep the night is, seed): soft, torn by a slow noise as it wears away.
Effect.ShadersStore.cigarSmokeFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
void main() {
  float s = vLook.w * 40.0;
  vec2 p = vUV + 0.22 * vec2(sin(vUV.y * 3.1 + s), sin(vUV.x * 2.7 + s * 1.7));
  float round = 1.0 - smoothstep(0.15, 0.92, length(p));
  float torn = 0.5 + 0.5 * sin(p.x * 4.3 + s) * sin(p.y * 3.7 - s * 0.6);
  float a = round * mix(1.0, torn, 0.75 * vLook.x) * (1.0 - smoothstep(0.86, 1.0, length(vUV)));
  // Lit from above; bluish in the shade.
  vec3 tone = mix(color * vec3(0.7, 0.71, 0.8), color * 1.12, smoothstep(-0.6, 0.6, vUV.y));
  a *= vLook.y;
  // (Premultiplied: the lobby draws it on a transparent canvas.)
  gl_FragColor = vec4(min(tone * (1.0 - 0.35 * vLook.z), 1.0) * a, a);
}`;

interface Puff {
  at: Vector3;
  age: number;
  seed: number;
  // How thick it came out (1: usual).
  thick: number;
  // How deep the night was then (it stops counting for him as he dies: his smoke would flash).
  night: number;
}

// item: the node it hangs from.
export function mountCigar(scene: Scene, item: TransformNode): WornLight {
  const tip = new TransformNode("cigar-tip", scene);
  tip.parent = item;
  tip.position.set(...TIP);
  tip.setDirection(POINTS);

  const ember = CreateSphere("cigar-ember", { diameter: 1, segments: 8 }, scene);
  ember.parent = tip;
  ember.isPickable = false;
  const material = new ShaderMaterial("cigar-ember", scene, "cigarEmber", { attributes: ["position"], uniforms: ["world", "viewProjection", "heat", "lit", "time"] });
  // (The model hangs under a mirrored root.)
  material.backFaceCulling = false;
  ember.material = material;

  const halo = mountItemGlow(scene, { at: TIP, radius: 0.055, size: 0.5, depth: 0.09, color: RED }, item);
  const layer = new SpriteLayer(scene, "cigar-smoke", "cigarSmoke", SMOKE, MOST, undefined, Constants.ALPHA_PREMULTIPLIED_PORTERDUFF);

  const puffs: Puff[] = [];
  const out = new Vector3();
  let time = Math.random() * 20;
  let lit = true;
  let told = false;
  let glow = 1;
  let night = 0;
  let buried = false;
  // (The lobby draws him smaller at the back.)
  let size = 1;
  const up = new Vector3();
  let owed = 0;
  let next = Math.random() * DRAW.every;
  let drawing = Infinity;
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    time += dt;
    drawing += dt;
    next -= dt;
    if (next <= 0) {
      drawing = 0;
      next = DRAW.time + DRAW.every + Math.random() * DRAW.more;
    }
    glow = stepLit(glow, lit, dt);
    const heat = drawing < DRAW.time ? Math.sin((Math.PI * drawing) / DRAW.time) : 0;
    material.setFloat("heat", heat);
    material.setFloat("lit", glow);
    material.setFloat("time", time);

    refreshWorld(tip);
    out.copyFrom(tip.getAbsolutePosition());
    size = Vector3.TransformNormalToRef(Vector3.UpReadOnly, item.getWorldMatrix(), up).length() / MADE_FOR;
    // (Seen face to face, the tip stands before his eye: smaller, almost no halo. Larger than life from the arena's camera.)
    const above = seenFromAbove(scene, out);
    halo.tint(HOT, (0.15 + 0.45 * heat) * above);
    halo.strength(0.12 + 0.88 * above);
    const wide = EMBER.width * (0.62 + 0.38 * above);
    ember.scaling.set(wide, wide, EMBER.length * (0.62 + 0.38 * above));
    // (Neither hidden, changed into a toad, nor under the ground in his Tunnel.)
    const smokes = glow > 0.5 && item.isEnabled() && !buried;
    // Thicker around the moment he lets the smoke out.
    const thick = 1 + 0.35 * Math.max(0, 1 - Math.abs(drawing - DRAW.time) / 0.8);
    owed = smokes ? owed + dt * PUFFS.rate * thick : 0;
    while (owed >= 1) {
      owed--;
      if (puffs.length < MOST) puffs.push({ at: out.clone(), age: 0, seed: Math.random(), thick, night });
    }

    layer.begin();
    for (let i = puffs.length - 1; i >= 0; i--) {
      const puff = puffs[i];
      puff.age += dt;
      const t = puff.age / PUFFS.life;
      if (t >= 1) {
        puffs.splice(i, 1);
        continue;
      }
      // A straight thread at first, which curls as it goes up; every puff follows the same slow wave.
      const curl = 0.32 * t * Math.sin(time * 1.7 - puff.age * 3.4);
      puff.at.x += (WIND.x * t * 2 + curl) * size * dt;
      puff.at.z += (WIND.z * t * 2 + curl * 0.6) * size * dt;
      puff.at.y += PUFFS.rise * (1 - 0.45 * t) * size * dt;
      const width = (PUFFS.from + (PUFFS.to - PUFFS.from) * Math.pow(t, 0.8)) * size;
      // (Thin as it comes out: it would hide the ember. Lighter seen face to face, in the lobby: it is close.)
      const alpha = PUFFS.alpha * (0.6 + 0.4 * above) * puff.thick * Math.min(1, puff.age / 0.4) * (1 - t);
      layer.facing(t, puff.at.x, puff.at.y, puff.at.z, width, width, (puff.seed - 0.5) * 2 * t, Math.min(0.85, alpha), puff.night, puff.seed);
    }
    layer.flush(time);
  });

  return {
    setBuried: (value) => {
      buried = value;
    },
    setNight: (value) => {
      night = Math.max(0, Math.min(1, value));
      halo.setNight(value);
    },
    setLit: (value) => {
      // The first call sets it at once: a character built dead shows none.
      if (!told) glow = value ? 1 : 0;
      told = true;
      lit = value;
      halo.setLit(value);
    },
    dispose: () => {
      observer.remove();
      halo.dispose();
      layer.dispose();
      ember.dispose();
      material.dispose();
      tip.dispose();
    },
  };
}
