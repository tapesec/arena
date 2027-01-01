import type { Material } from "@babylonjs/core/Materials/material";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";

// The first time a spell shows, its shaders are compiled: a few hundredths of a second each on a phone, several at once in
// the first blows of a match, which froze (2027-01-01). So every spell is rehearsed behind the waiting screens: what it
// draws with is made, drawn once or twice out of sight, then put away in the reserves the spells take from.
export interface Rehearsal {
  meshes: AbstractMesh[];
  // Puts them away.
  done(): void;
}

// A material whose meshes are made for one spell each: shown on a small square.
export function rehearseMaterial(scene: Scene, material: Material): Rehearsal {
  const mesh = CreatePlane("rehearsal", { size: 0.01 }, scene);
  mesh.position.y = -60;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.material = material;
  return {
    meshes: [mesh],
    done: () => {
      mesh.dispose();
      material.dispose();
    },
  };
}

// Pictures it has to be drawn in, and the longest it may all take (ms): the whole room waits for the slowest to load.
const PICTURES = 2;
const PATIENCE = 8000;
// In a hidden tab nothing is drawn and the timers run once a second: no wait there.
const hidden = () => typeof document !== "undefined" && document.hidden;

// Plays them one at a time, leaving the page alone in between (pause), and ends once the scene has drawn them. stopped: the
// game is gone.
export async function rehearse(scene: Scene, rehearsals: Iterable<() => Rehearsal>, stopped: () => boolean, pause = () => new Promise<void>((resolve) => setTimeout(resolve, 16))): Promise<void> {
  const shown: Rehearsal[] = [];
  const began = performance.now();
  const late = Date.now() + PATIENCE;
  const end = () => {
    for (const { done } of shown.splice(0)) done();
  };
  for (const start of rehearsals) {
    if (!hidden()) await pause();
    if (stopped()) return;
    if (Date.now() > late) break;
    try {
      const rehearsal = start();
      shown.push(rehearsal);
      for (const mesh of rehearsal.meshes) {
        mesh.setEnabled(true);
        mesh.isVisible = true;
        // (Asks for its shader at once, rather than all of them in the next picture.)
        mesh.isReady(true);
      }
    } catch (error) {
      // (It will be made ready when it is first cast.)
      console.warn("Rehearsal of a spell", error);
    }
  }
  const waits = () => !stopped() && !hidden() && Date.now() < late;
  while (waits() && !shown.every(({ meshes }) => meshes.every((mesh) => mesh.isDisposed() || mesh.isReady(true)))) await pause();
  const first = scene.getFrameId();
  while (waits() && scene.getFrameId() < first + PICTURES) await pause();
  if (stopped()) return;
  end();
  // (Read by scripts/perf-fight.mts.)
  performance.measure("rehearsal", { start: began });
}

// Another mesh of the same shape and material. (Mesh.clone copies every property one by one: up to a hundredth of a second
// on a phone, and an impact takes six of them.)
export function twin(base: Mesh, name: string): Mesh {
  const mesh = new Mesh(name, base.getScene());
  base.geometry!.applyToMesh(mesh);
  mesh.material = base.material;
  mesh.isPickable = base.isPickable;
  mesh.alwaysSelectAsActiveMesh = base.alwaysSelectAsActiveMesh;
  return mesh;
}
