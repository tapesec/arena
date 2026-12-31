import { Effect } from "@babylonjs/core/Materials/effect";

// The shapes of light of the Necromancer (SpriteLayer), of whatever color: her net's, and the tip of her wand.

export const FLAME = 0;
export const WISP = 1;
export const SPARK = 2;
export const GLOW = 3;
export const CHAIN = 4;
export const SHAFT = 5;
// look: shape, alpha, heat (0 its color, 1 white), seed.
Effect.ShadersStore.soulSpriteFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
uniform float time;
void main() {
  vec2 p = vUV;
  float shape = vLook.x;
  float heat = vLook.z;
  float seed = vLook.w;
  vec3 pale = mix(color, vec3(1.0), 0.72);
  vec3 tone = color;
  float alpha = 0.0;
  if (shape < 0.5) {
    // A flame: a round foot, a tip that licks from side to side.
    float up = p.y * 0.5 + 0.5;
    p.x += up * up * 0.45 * sin(time * 11.0 + seed + p.y * 3.0);
    float wide = 0.62 * sqrt(max(0.0, 1.0 - up)) * smoothstep(0.0, 0.3, up);
    float d = abs(p.x) - wide;
    alpha = 1.0 - smoothstep(-0.12, 0.06, d);
    tone = mix(color, mix(pale, vec3(1.0), 0.6), 1.0 - smoothstep(-0.34, -0.12, d + 0.25 * up));
  } else if (shape < 1.5) {
    // A wisp of smoke, in two tones.
    float r = length(p) + 0.14 * sin(atan(p.y, p.x) * 3.0 + seed + time * 1.5);
    alpha = 0.6 * (1.0 - smoothstep(0.35, 0.92, r));
    tone = mix(color * 0.45, color, 1.0 - smoothstep(0.2, 0.8, length(p - vec2(-0.2, 0.25))));
  } else if (shape < 2.5) {
    float d = abs(p.x) * 1.0 + abs(p.y) + 1.6 * abs(p.x * p.y);
    alpha = 1.0 - smoothstep(0.5, 0.95, d);
    tone = mix(color, vec3(1.0), 1.0 - smoothstep(0.1, 0.6, d));
  } else if (shape < 3.5) {
    float r = length(p);
    alpha = pow(max(0.0, 1.0 - r), 1.6);
  } else if (shape < 4.5) {
    // A chain, drawn out along x: links that run towards the net.
    float link = fract(p.x * 2.0 - time * 3.0 + seed);
    float ring = abs(length(vec2((link - 0.5) * 2.0, p.y * 1.25)) - 0.62);
    float core = 1.0 - smoothstep(0.14, 0.3, ring);
    float thread = 1.0 - smoothstep(0.05, 0.22, abs(p.y));
    alpha = max(core, max(thread * 0.8, 0.35 * (1.0 - smoothstep(0.0, 1.0, abs(p.y)))));
    tone = mix(color, pale, max(core, thread));
  } else {
    // A shaft of light out of the ground.
    float up = p.y * 0.5 + 0.5;
    alpha = (1.0 - smoothstep(0.1, 0.95, abs(p.x) * (0.8 + 0.5 * up))) * pow(1.0 - up, 1.3) * 0.85;
    tone = mix(color, pale, 1.0 - smoothstep(0.0, 0.4, abs(p.x)));
  }
  tone = mix(tone, vec3(1.0), heat * 0.6);
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(tone, alpha * vLook.y);
}`;
