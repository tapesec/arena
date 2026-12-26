import { arenaPicture } from "../pictures";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";

// The floor of the sky arena: one painting for the whole of it, made by scripts/paint-arena-floor.py (2026-12-25; before,
// the painted layers of the map, a wavy sand, with an emblem drawn over it): worn paving along the walls and before the
// gates, the emblem of the two camps in the middle, the sand of each. It takes the place of the layers, whatever the map
// paints there: the shader reads one texture instead of eight.
const FLOOR_URL = arenaPicture("arenaFloor");

export function createArenaFloor(scene: Scene): Texture {
  // (Not turned over, as the light below: its first row is the far end of the half of Dusk.)
  const texture = new Texture(FLOOR_URL, scene, false, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 4;
  return texture;
}

// GLSL: the color of the ground before the light. groundFloor.x is 0 until the picture is there (plain sand meanwhile).
export const ARENA_FLOOR_CODE = `
baseColor.rgb = mix(vec3(0.76, 0.68, 0.58), texture2D(groundFloorMap, vPositionW.xz / vec2(40.0, 56.0) + 0.5).rgb, groundFloor.x);
`;

// GLSL, on the lit color of the ground: the shadow and the hidden sky of the fixed decor (see arenaLight.ts), drawn
// over the area HALF_X by HALF_Z of scripts/bake-arena-light.py; groundFloor.y is 0 until the picture is there,
// groundHoleAxis.z how far the shadow of the gates has slid away from Dawn (m). The live shadows, those of the fighters, are
// already in the color.
export const ARENA_LIGHT_CODE = `
{
  vec2 gfLight = mix(vec2(1.0), texture2D(groundLightMap, vPositionW.xz / vec2(40.0, 56.0) + 0.5).rg, groundFloor.y);
  float gfGate = mix(1.0, texture2D(groundLightMap, vec2(vPositionW.x, vPositionW.z + groundHoleAxis.z) / vec2(40.0, 56.0) + 0.5).b, groundFloor.y);
  color.rgb *= mix(vec3(0.52, 0.52, 0.72), vec3(1.0), min(gfLight.r, mix(0.3, 1.0, gfGate))) * mix(vec3(0.42, 0.38, 0.52), vec3(1.0), gfLight.g);
}
`;
