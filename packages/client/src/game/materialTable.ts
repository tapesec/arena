import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { GetEnvironmentBRDFTexture } from "@babylonjs/core/Misc/brdfTextureTools";
import type { Scene } from "@babylonjs/core/scene";

// The table all the materials of a scene share, which Babylon decodes on the graphics card. It was seen to come out
// empty, once (2026-12-27): every character is then plain white. So it is checked, and filled again.

const TRIES = 3;
// Longest wait for a table being decoded (20 ms each).
const WAITS = 250;

// Whether the table is good in the end. The materials keep the one they hold: only its content is replaced.
// (Asked twice at once, it answers both with the same check.)
const checks = new WeakMap<Scene, Promise<boolean>>();
export function checkMaterialTable(scene: Scene): Promise<boolean> {
  let check = checks.get(scene);
  if (!check) {
    check = makeGood(scene).finally(() => checks.delete(scene));
    checks.set(scene, check);
  }
  return check;
}

async function makeGood(scene: Scene): Promise<boolean> {
  const table = GetEnvironmentBRDFTexture(scene);
  for (let tries = 0; tries < TRIES && !scene.isDisposed; tries++) {
    if (await filled(scene, table)) return true;
    if (scene.isDisposed) break;
    console.warn("Table of the materials empty: made again");
    scene.environmentBRDFTexture = null!;
    const fresh = GetEnvironmentBRDFTexture(scene);
    // (A material made meanwhile takes the one that stays.)
    scene.environmentBRDFTexture = table;
    const good = await filled(scene, fresh);
    if (!scene.isDisposed && good) {
      table.releaseInternalTexture();
      table._texture = fresh._texture;
      table.isRGBD = fresh.isRGBD;
      fresh._texture = null;
    }
    fresh.dispose();
  }
  return false;
}

async function filled(scene: Scene, table: BaseTexture): Promise<boolean> {
  for (let i = 0; i < WAITS && !scene.isDisposed; i++) {
    // (Its picture back after a lost context, Babylon only starts to decode it as it next draws: looked at again then.)
    if (table.isReady() && (await drawn(scene), !scene.isDisposed && table.isReady())) {
      const pixels = (await table.readPixels()) as unknown as ArrayLike<number> | null;
      return !!pixels && hasContent(pixels);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return false;
}

// The next image of the scene; a scene that does not draw yet is not waited for long.
function drawn(scene: Scene): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      image.remove();
      resolve();
    };
    const timer = setTimeout(done, 100);
    const image = scene.onAfterRenderObservable.add(done);
  });
}

// Four values a pixel; the second one is above 0 nearly everywhere in a good table.
export function hasContent(pixels: ArrayLike<number>): boolean {
  for (let i = 1; i < pixels.length; i += 4) if (pixels[i] > 0) return true;
  return false;
}
