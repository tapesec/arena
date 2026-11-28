// Lumière des deux rives (voir « Le lore de la nouvelle arène » dans gdd.md) : l'Aube au soleil du matin, le Crépuscule
// sous la lune. La rive se lit dans la peinture du sol : la terre qu'on atteint depuis la zone de l'Aube sans traverser
// l'eau peinte est l'Aube, le reste le Crépuscule. La lumière passe de l'une à l'autre selon la rive du point regardé.
// Le calcul des rives est sans 3D : testé par bankLighting.test.ts.
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import { GROUND_PAINT_RESOLUTION } from "@arena/shared";
import type { GroundPaintGrid } from "./groundPaint";
import { GAME_LIGHTING } from "./game/gameLighting";

export const BANK = { water: 0, aube: 1, crepuscule: 2 } as const;

// Rive de chaque case de la peinture (BANK) : remplissage depuis le point de départ de l'Aube, l'eau peinte (couche
// « flat-water » à plus de moitié) arrêtant le remplissage.
export function computeBanks(grid: GroundPaintGrid, start: { x: number; z: number }): Uint8Array {
  const side = grid.side;
  const water = grid.layers.indexOf("flat-water");
  const banks = new Uint8Array(side * side).fill(BANK.crepuscule);
  if (water >= 0) for (let c = 0; c < banks.length; c++) if (grid.mix[water >> 2][c * 4 + (water & 3)] > 127) banks[c] = BANK.water;
  const first = grid.cellAt(start.x, start.z);
  if (first < 0 || banks[first] === BANK.water) return banks;
  const stack = [first];
  banks[first] = BANK.aube;
  while (stack.length) {
    const c = stack.pop()!;
    const x = c % side;
    const z = (c / side) | 0;
    if (x > 0 && banks[c - 1] === BANK.crepuscule) (banks[c - 1] = BANK.aube), stack.push(c - 1);
    if (x < side - 1 && banks[c + 1] === BANK.crepuscule) (banks[c + 1] = BANK.aube), stack.push(c + 1);
    if (z > 0 && banks[c - side] === BANK.crepuscule) (banks[c - side] = BANK.aube), stack.push(c - side);
    if (z < side - 1 && banks[c + side] === BANK.crepuscule) (banks[c + side] = BANK.aube), stack.push(c + side);
  }
  return banks;
}

// Rive au point (x, z) d'une carte de « size » m.
export function bankAt(banks: Uint8Array, size: number, x: number, z: number): number {
  const side = size * GROUND_PAINT_RESOLUTION;
  const ix = Math.floor((x + size / 2) * GROUND_PAINT_RESOLUTION);
  const iz = Math.floor((z + size / 2) * GROUND_PAINT_RESOLUTION);
  if (ix < 0 || iz < 0 || ix >= side || iz >= side) return BANK.aube;
  return banks[iz * side + ix];
}

// Éclairage d'une rive : ciel (hémisphérique), astre (directionnel, même direction pour garder les ombres), fond et brume.
interface BankLight {
  sky: { intensity: number; diffuse: Color3; ground: Color3 };
  star: { intensity: number; diffuse: Color3 };
  horizon: Color3;
  // Ciel dégradé (SkyMaterial) : luminosité, hauteur de l'astre (1 : haut ; négatif : sous l'horizon).
  skyLuminance: number;
  starHeight: number;
}
// L'Aube : l'éclairage du jeu tel quel (GAME_LIGHTING, horizon de environment.ts). Le Crépuscule : clair de lune froid.
const AUBE: BankLight = {
  sky: { intensity: GAME_LIGHTING.sky.intensity, diffuse: GAME_LIGHTING.sky.diffuse, ground: GAME_LIGHTING.sky.groundColor },
  star: { intensity: GAME_LIGHTING.sun.intensity, diffuse: GAME_LIGHTING.sun.diffuse },
  horizon: new Color3(0.72, 0.82, 0.9),
  skyLuminance: 1,
  starHeight: 1,
};
const CREPUSCULE: BankLight = {
  sky: { intensity: 0.42, diffuse: new Color3(0.45, 0.5, 0.85), ground: new Color3(0.1, 0.1, 0.2) },
  star: { intensity: 0.55, diffuse: new Color3(0.6, 0.7, 1) },
  horizon: new Color3(0.16, 0.18, 0.3),
  skyLuminance: 0.18,
  starHeight: -0.08,
};

const mix = (a: Color3, b: Color3, t: number) => Color3.Lerp(a, b, t);

// Applique l'éclairage pour « night » (0 : l'Aube, 1 : le Crépuscule).
export function applyBankLight(scene: Scene, sky: HemisphericLight, star: DirectionalLight, night: number) {
  const t = Math.min(1, Math.max(0, night));
  sky.intensity = AUBE.sky.intensity + (CREPUSCULE.sky.intensity - AUBE.sky.intensity) * t;
  sky.diffuse = mix(AUBE.sky.diffuse, CREPUSCULE.sky.diffuse, t);
  sky.groundColor = mix(AUBE.sky.ground, CREPUSCULE.sky.ground, t);
  star.intensity = AUBE.star.intensity + (CREPUSCULE.star.intensity - AUBE.star.intensity) * t;
  star.diffuse = mix(AUBE.star.diffuse, CREPUSCULE.star.diffuse, t);
  const horizon = mix(AUBE.horizon, CREPUSCULE.horizon, t);
  scene.clearColor = Color4.FromColor3(horizon);
  scene.fogColor = horizon;
  const skyBox = scene.getMeshByName("sky");
  const material = skyBox?.material as unknown as { luminance?: number; sunPosition?: { set(x: number, y: number, z: number): void } } | null;
  if (material && material.luminance !== undefined) {
    material.luminance = AUBE.skyLuminance + (CREPUSCULE.skyLuminance - AUBE.skyLuminance) * t;
    const d = star.direction;
    const height = AUBE.starHeight + (CREPUSCULE.starHeight - AUBE.starHeight) * t;
    material.sunPosition?.set(-d.x * 100, height * Math.abs(d.y) * 100, -d.z * 100);
  }
}
