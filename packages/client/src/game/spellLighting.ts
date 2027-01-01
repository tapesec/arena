import { Light } from "@babylonjs/core/Lights/light";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { SpellLight } from "./spellLights";

// The light of the spells on the characters (decided on 2026-12-20): a few real lights, given to the strongest spells
// near what the camera looks at, light the characters only (the ground has its pools of light, see MapStage). A
// violet bolt that grazes a Guardian tints his armour. Few of them: each one costs every character's materials.
const LIGHTS = 3;
// Strength on a character for a spell light of strength 1, by day and at night (as the lamps on one's character).
const ON_CHARACTER_DAY = 0.8;
const ON_CHARACTER_NIGHT = 2.4;
// A light reaches this far beyond the radius of its pool on the ground.
const REACH = 1.6;
// Lights the characters' materials must take: sky, sun, the lamps on one's own character (see MapStage), these.
const MATERIAL_LIGHTS = 2 + 4 + LIGHTS;
// Farther than this from what the camera looks at, a spell does not take one of the lights (m).
const FOCUS_RANGE = 30;

export class SpellLighting {
  private lights: PointLight[] = [];
  private meshesKey = "";

  constructor(private scene: Scene) {}

  // The lights given to the spells this frame (intensity 0: unused); the sand's dust takes them too.
  get active(): readonly PointLight[] {
    return this.lights;
  }

  // Each frame: the spells under way, what the camera looks at, the meshes of the characters to light, and the
  // darkness at a point (0 day, 1 night; the halves of a sky arena differ).
  update(spells: SpellLight[], focus: Vector3, characters: AbstractMesh[], nightAt: (x: number, z: number) => number) {
    // Without a character, no light: an empty list of lit meshes would mean "all of them" for Babylon.
    if (!characters.length) {
      for (const light of this.lights) light.intensity = 0;
      return;
    }
    if (!this.lights.length) {
      for (let i = 0; i < LIGHTS; i++) {
        const light = new PointLight(`spell-light-${i}`, Vector3.Zero(), this.scene);
        light.intensity = 0;
        light.specular = Color3.Black();
        // Linear fall to its reach, as the pools on the ground.
        light.falloffType = Light.FALLOFF_STANDARD;
        light.includedOnlyMeshes = [...characters];
        this.lights.push(light);
      }
    }
    const key = characters.map((mesh) => mesh.uniqueId).join(",");
    if (key !== this.meshesKey) {
      this.meshesKey = key;
      for (const light of this.lights) light.includedOnlyMeshes = [...characters];
      for (const mesh of characters) {
        const material = mesh.material as unknown as { maxSimultaneousLights?: number } | null;
        if (material && (material.maxSimultaneousLights ?? 4) < MATERIAL_LIGHTS) material.maxSimultaneousLights = MATERIAL_LIGHTS;
      }
    }
    // The strongest spells, weighed by how near they are to what the camera looks at.
    const ranked = spells
      .map((spell) => ({ spell, d: Math.hypot(spell.x - focus.x, spell.z - focus.z) }))
      .filter(({ d }) => d < FOCUS_RANGE)
      .map(({ spell, d }) => ({ spell, weight: spell.intensity / (1 + d / 10) }))
      .sort((a, b) => Number(!!a.spell.worn) - Number(!!b.spell.worn) || b.weight - a.weight);
    this.lights.forEach((light, i) => {
      const chosen = ranked[i]?.spell;
      if (!chosen) {
        light.intensity = 0;
        return;
      }
      light.position.set(chosen.x, chosen.y, chosen.z);
      light.diffuse = chosen.color;
      light.range = chosen.radius * REACH;
      light.intensity = chosen.intensity * (ON_CHARACTER_DAY + (ON_CHARACTER_NIGHT - ON_CHARACTER_DAY) * nightAt(chosen.x, chosen.z));
    });
  }

  dispose() {
    for (const light of this.lights) light.dispose();
    this.lights = [];
  }
}
