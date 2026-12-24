import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { spellTint } from "./ladleGesture";
import type { MountHorn } from "./mount";
import type { ItemGlow, WornFire } from "./wornFlames";

// Where the hermit's spells come from (decided on 2026-12-24 for the Cloud Priest on its donkey), not its hands: the sun
// hanging from its crook takes the color of the spell and throws the heals; Smite gathers in the donkey's horn, its eyes
// lit, and leaves from there. What flies: see hermitFx.ts.

// The part of the crook that takes the color (see scripts/split-part.mjs).
export const STAR_PART = "pendant";
const HORN_SPELL = "smite";
// The spells drawn whole from there: the glows tuned on the caster's hands for them are left out (see abilityEffects.ts).
export const STAR_HORN_SPELLS = new Set(["heal", "renew", "instantHeal", "groupHeal", HORN_SPELL]);

export interface StarHorn extends WornFire {
  // Each frame: the spell being cast ("" for none) and how far it is (0 to 1); held: a spell is kept ready.
  update(ability: string, share: number, held: string): void;
  // A spell leaves.
  release(ability: string): void;
  // Where they are now: the middle of the sun, the tip of the horn.
  star(out: Vector3): Vector3;
  horn(out: Vector3): Vector3;
}

// Seconds the flash lasts as a spell leaves, and the color stays; the horn's, over its three bolts.
const FLASH = 0.45;
const COLOR_STAYS = 0.7;
const HORN_STAYS = 0.9;
const POWER_EASE = 10;
const TINT_EASE = 10;
// A spell kept ready (the next one quickened).
const HELD = 0.35;
// How much of the painted gold the color covers at the height of a cast.
const COVER = 0.85;
const LIGHT = { radius: 3.4, intensity: 1.4 };

// star: the sun's mesh, glow: its halo, at: the node at its middle.
export function mountStarHorn(scene: Scene, star: AbstractMesh, glow: ItemGlow, horn: MountHorn): StarHorn {
  const shared = star.material as PBRMaterial;
  const material = shared.clone(`${shared.name}-star`);
  star.material = material;
  const albedo = shared.albedoColor.clone();
  const emissive = shared.emissiveColor.clone();
  const own = spellTint(HORN_SPELL);
  const color = own.color.clone();
  const light = own.light.clone();
  const linear = new Color3();
  const at = new Vector3();
  let goal = own;
  let starGoal = 0, hornGoal = 0;
  let starPower = 0, hornPower = 0;
  let flash = 0, stays = 0, hornStays = 0;
  let lit = true;
  let disposed = false;
  const observer = scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    flash = Math.max(0, flash - dt / FLASH);
    stays = Math.max(0, stays - dt);
    hornStays = Math.max(0, hornStays - dt);
    const ease = 1 - Math.exp(-POWER_EASE * dt);
    starPower += ((lit ? Math.max(starGoal, stays > 0 ? 0.7 : 0) : 0) - starPower) * ease;
    hornPower += ((lit ? Math.max(hornGoal, hornStays > 0 ? 1 : 0) : 0) - hornPower) * ease;
    // Back to gold once it has faded.
    if (starGoal <= 0 && stays <= 0 && starPower < 0.05) goal = own;
    const k = 1 - Math.exp(-TINT_EASE * dt);
    Color3.LerpToRef(color, goal.color, k, color);
    Color3.LerpToRef(light, goal.light, k, light);
    const power = Math.min(1, starPower);
    color.toLinearSpaceToRef(linear);
    // Its painted gold gives way to the color, which shines by itself.
    albedo.scaleToRef(1 - COVER * power, material.albedoColor);
    emissive.scaleToRef(1 - power, material.emissiveColor);
    linear.scaleAndAddToRef(COVER * power * (1 + 0.5 * flash), material.emissiveColor);
    glow.tint(color, power + 0.8 * flash * flash * power);
    horn.power(hornPower);
  });
  return {
    shadowCasters: [],
    update: (ability, share, held) => {
      const wanted = ability ? 0.35 + 0.65 * Math.max(0, Math.min(1, share)) : 0;
      if (ability === HORN_SPELL) {
        hornGoal = wanted;
        starGoal = 0;
        return;
      }
      hornGoal = held === HORN_SPELL ? HELD : 0;
      starGoal = wanted;
      if (ability) goal = spellTint(ability);
    },
    release: (ability) => {
      if (ability === HORN_SPELL) {
        hornStays = HORN_STAYS;
        return;
      }
      goal = spellTint(ability);
      flash = 1;
      stays = COLOR_STAYS;
    },
    star: (out) => glow.position(out),
    horn: (out) => horn.tip(out),
    setNight: () => {},
    setLit: (value) => {
      lit = value;
      if (!value) flash = stays = hornStays = 0;
    },
    lights: (out) => {
      if (star.isDisposed()) return;
      if (hornPower > 0.05 && hornPower >= starPower) {
        horn.tip(at);
        out.push({ x: at.x, y: at.y, z: at.z, radius: LIGHT.radius, intensity: LIGHT.intensity * hornPower, color: own.light });
      } else if (starPower > 0.05) {
        glow.position(at);
        out.push({ x: at.x, y: at.y, z: at.z, radius: LIGHT.radius, intensity: LIGHT.intensity * starPower, color: light });
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      observer.remove();
      // (With its textures: light copies too.)
      material.dispose(false, true);
    },
  };
}

// The sun's mesh among those of the crook.
export const starPart = (carrier: TransformNode): AbstractMesh | undefined => carrier.getChildMeshes(false).find((mesh) => mesh.name === STAR_PART || mesh.parent?.name === STAR_PART);
