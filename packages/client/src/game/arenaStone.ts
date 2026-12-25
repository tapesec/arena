import { Constants } from "@babylonjs/core/Engines/constants";
import type { Material } from "@babylonjs/core/Materials/material";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";

// The stone of the 3v3 arena painted by hand (2026-12-25), in the place of the pictures of its kit: the dressed blocks of
// the walls and stands, the smooth slabs of the stairs (scripts/paint-arena-stone.py). The models keep their layout and the
// shade of each material (see COLORS in scripts/build-arena-kit.py).
const BLOCKS_URL = new URL("./arenaStone.webp", import.meta.url).href;
const SLAB_URL = new URL("./arenaSlab.webp", import.meta.url).href;

// The picture of the blocks holds two turns of the kit's side by side, which follow each other in any order: a piece of
// the arena takes one or the other (told by its number, so that neighbours differ; see MergeItem.shift).
const ofBlocks = (material: Material) => /^stone/.test(material.name);
export const stoneTurn = (id: string, material: Material) => (ofBlocks(material) ? Number(id.replace(/\D/g, "") || 0) % 2 : 0);

export interface ArenaStone {
  // Repaints those of these materials that are of stone.
  repaint(materials: Material[]): void;
  dispose(): void;
}

export function createArenaStone(scene: Scene): ArenaStone {
  const load = (url: string) => {
    const texture = new Texture(url, scene, false, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
    texture.anisotropicFilteringLevel = 4;
    return texture;
  };
  const blocks = load(BLOCKS_URL);
  // (Scaled around its middle: moved back so that a turn starts where it did.)
  blocks.uScale = 0.5;
  blocks.uOffset = -0.25;
  const slab = load(SLAB_URL);
  return {
    repaint(materials) {
      for (const material of materials) {
        if (!(material instanceof PBRMaterial)) continue;
        const picture = ofBlocks(material) ? blocks : /^slab/.test(material.name) ? slab : null;
        if (!picture || material.albedoTexture === picture) continue;
        const old = material.albedoTexture;
        material.albedoTexture = picture;
        // (Shared by several materials of the kit: gone with the last.)
        if (old && !materials.some((other) => other.hasTexture(old))) old.dispose();
      }
    },
    dispose() {
      blocks.dispose();
      slab.dispose();
    },
  };
}
