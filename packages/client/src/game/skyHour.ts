import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";

// Hours of a sky arena (the arena of the 3v3 format), decided on 2026-12-20: each half of the arena has its own, from
// the score. Level, both halves at sunset (the match opens so, an orange light); the camp ahead wins its half of the
// sky: the day on the side of Dawn when Dawn leads, the night on that of Dusk when Dusk leads (where the light of the
// spells and the braziers carries the fight, as in a stylised game whose effects glow against a dark set), the other
// half staying at sunset. One number per half: 0 full day, 0.5 sunset, 1 night.
export const HOUR_DAY = 0;
export const HOUR_SUNSET = 0.5;
export const HOUR_BLUE = 0.75;
export const HOUR_NIGHT = 1;

export interface SkyHours {
  dawn: number;
  dusk: number;
}

export const LEVEL_HOURS: SkyHours = { dawn: HOUR_SUNSET, dusk: HOUR_SUNSET };

// Hours a sky arena aims for, from the rounds won by Dawn (team 0) and Dusk (team 1).
export function skyArenaHours(match: { wins0?: number; wins1?: number }): SkyHours {
  const lead = (match.wins0 ?? 0) - (match.wins1 ?? 0);
  if (lead > 0) return { dawn: HOUR_DAY, dusk: HOUR_SUNSET };
  if (lead < 0) return { dawn: HOUR_SUNSET, dusk: HOUR_NIGHT };
  return LEVEL_HOURS;
}

// Grade of a half at its hour (see halfLight.ts): the scene is lit by the sunset, the color is multiplied by this.
// Day: whiter and brighter (the blue the orange sun lacks); night: dark and blue, as under the moon.
const GRADE_DAY: [number, number, number] = [1.2, 1.45, 1.7];
const GRADE_NIGHT: [number, number, number] = [0.34, 0.44, 0.82];
export function hourGrade(hour: number): [number, number, number] {
  const h = Math.min(1, Math.max(0, hour));
  const [from, t] = h < HOUR_SUNSET ? [GRADE_DAY, 1 - h / HOUR_SUNSET] : [GRADE_NIGHT, (h - HOUR_SUNSET) / (1 - HOUR_SUNSET)];
  return [1 + (from[0] - 1) * t, 1 + (from[1] - 1) * t, 1 + (from[2] - 1) * t];
}

// Darkness at an hour: 0 by day and at sunset's beginning, 1 at night. Lamps and the light of spells grow with it.
export function darkness(hour: number): number {
  const t = Math.min(1, Math.max(0, (hour - 0.3) / 0.6));
  return t * t * (3 - 2 * t);
}

// Light of a key hour: sky (hemispheric), star (directional, sun or moon), the horizon (fog and background), and the
// height of the star above the horizon (radians).
interface HourLight {
  hour: number;
  sky: { intensity: number; diffuse: Color3; ground: Color3 };
  star: { intensity: number; diffuse: Color3; height: number };
  horizon: Color3;
}

const KEYS: HourLight[] = [
  // Day: the light of the game as it was in the sky arena (clear, a touch dimmed).
  {
    hour: HOUR_DAY,
    sky: { intensity: 0.9, diffuse: new Color3(0.8, 0.88, 1), ground: new Color3(0.38, 0.38, 0.3) },
    star: { intensity: 1.4, diffuse: new Color3(1, 0.94, 0.82), height: 0.95 },
    horizon: new Color3(0.72, 0.82, 0.92),
  },
  // Sunset: a low orange sun with long shadows, a sky that cools to violet; the shade already blue.
  {
    hour: HOUR_SUNSET,
    sky: { intensity: 0.55, diffuse: new Color3(0.62, 0.55, 0.78), ground: new Color3(0.3, 0.2, 0.2) },
    // Low, but high enough for the walls not to shade the whole sand (about 29 degrees).
    star: { intensity: 1.25, diffuse: new Color3(1, 0.6, 0.32), height: 0.5 },
    horizon: new Color3(0.78, 0.48, 0.36),
  },
  // Blue hour: the sun is gone, a last glow; deep blue.
  {
    hour: HOUR_BLUE,
    sky: { intensity: 0.5, diffuse: new Color3(0.45, 0.47, 0.8), ground: new Color3(0.16, 0.13, 0.24) },
    star: { intensity: 0.35, diffuse: new Color3(0.9, 0.55, 0.5), height: 0.4 },
    horizon: new Color3(0.28, 0.24, 0.42),
  },
  // Night: a clear moonlit night, dark enough for the fires and spells to light the scene, light enough to read the
  // fight on a phone.
  {
    hour: HOUR_NIGHT,
    sky: { intensity: 0.4, diffuse: new Color3(0.42, 0.48, 0.85), ground: new Color3(0.1, 0.1, 0.2) },
    star: { intensity: 0.5, diffuse: new Color3(0.62, 0.72, 1), height: 0.75 },
    horizon: new Color3(0.1, 0.11, 0.22),
  },
];

// Hour past which the star is the moon (rising on the side of Dusk) rather than the sun (setting on that of Dawn).
// The light is at its dimmest there, so the shadows changing side is not seen.
const MOON_FROM = 0.8;
// How far the star stands aside from the axis between the two starts (radians): none, the sky draws the sun and the
// moon on that axis and the shadows must point away from them.
const STAR_ASIDE = 0;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// The light at an hour, between its two key hours.
function lightAt(hour: number): HourLight {
  const h = Math.min(1, Math.max(0, hour));
  let i = 0;
  while (i < KEYS.length - 2 && h > KEYS[i + 1].hour) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = (h - a.hour) / (b.hour - a.hour);
  return {
    hour: h,
    sky: { intensity: lerp(a.sky.intensity, b.sky.intensity, t), diffuse: Color3.Lerp(a.sky.diffuse, b.sky.diffuse, t), ground: Color3.Lerp(a.sky.ground, b.sky.ground, t) },
    star: { intensity: lerp(a.star.intensity, b.star.intensity, t), diffuse: Color3.Lerp(a.star.diffuse, b.star.diffuse, t), height: lerp(a.star.height, b.star.height, t) },
    horizon: Color3.Lerp(a.horizon, b.horizon, t),
  };
}

// Applies the light of an hour to a sky arena. axis: from the first start (Dawn) towards the second (Dusk), unit, on
// the ground; the sun sets on the side of Dawn, the moon rises on that of Dusk.
export function applySkyArenaLight(scene: Scene, sky: HemisphericLight, star: DirectionalLight, hour: number, axis: { x: number; z: number }) {
  const light = lightAt(hour);
  sky.intensity = light.sky.intensity;
  sky.diffuse = light.sky.diffuse;
  sky.groundColor = light.sky.ground;
  star.intensity = light.star.intensity;
  star.diffuse = light.star.diffuse;
  // Where the star stands, seen from the arena: on the side of Dawn (the sun) or of Dusk (the moon), a little aside.
  const moon = light.hour >= MOON_FROM;
  const side = moon ? 1 : -1;
  const cos = Math.cos(STAR_ASIDE);
  const sin = Math.sin(STAR_ASIDE);
  const towardX = side * (axis.x * cos - axis.z * sin);
  const towardZ = side * (axis.x * sin + axis.z * cos);
  // Moon: from a low rise at MOON_FROM to its height at night.
  const height = moon ? lerp(0.25, light.star.height, (light.hour - MOON_FROM) / (1 - MOON_FROM)) : light.star.height;
  // The light travels from the star to the arena.
  star.direction.set(-towardX * Math.cos(height), -Math.sin(height), -towardZ * Math.cos(height));
  scene.clearColor = Color4.FromColor3(light.horizon);
  scene.fogColor = light.horizon;
}
