import { Octree } from "@babylonjs/core/Culling/Octrees/octree";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { ISmartArrayLike } from "@babylonjs/core/Misc/smartArray";

// Tri des objets à afficher (portage mobile, 2026-11-30) : à chaque image, Babylon teste chaque objet de la scène contre
// le champ de la caméra. Environ 1 650 objets pour 80 à 200 à l'écran : 11 à 14 ms par image sur iPhone.
// Le décor figé (matrices gelées, voir freeze dans mapStage) est rangé dans un octree : seuls les blocs dans le champ
// sont parcourus. Les autres objets (personnages, effets, particules) restent testés un par un, comme avant.
// Un objet est figé si sa matrice est gelée, sans squelette et sans affichage forcé (alwaysSelectAsActiveMesh). Le
// classement est refait quand un objet du décor disparaît ou est dégelé, et quand un objet apparu depuis peu a été gelé
// (le décor est gelé juste après sa création). Un objet qui apparaît (sort, projectile) rejoint les objets mobiles.

const MAX_PER_BLOCK = 32;
const MAX_DEPTH = 3;
// Tous les combien d'images on regarde si des objets mobiles ont été gelés depuis.
const PROMOTE_INTERVAL = 30;

function isStatic(mesh: AbstractMesh): boolean {
  return mesh.isWorldMatrixFrozen && !mesh.skeleton && !mesh.alwaysSelectAsActiveMesh && !mesh.hasInstances;
}

export function installStaticCulling(scene: Scene): () => void {
  let octree: Octree<AbstractMesh> | null = null;
  let staticMeshes: AbstractMesh[] = [];
  let dirty = true;
  let dynamic: AbstractMesh[] = [];
  let frame = 0;
  const selection: ISmartArrayLike<AbstractMesh> = { data: [], length: 0 };

  const rebuild = () => {
    dirty = false;
    staticMeshes = [];
    dynamic = [];
    for (const mesh of scene.meshes) (isStatic(mesh) ? staticMeshes : dynamic).push(mesh);
    if (staticMeshes.length === 0) {
      octree = null;
      return;
    }
    octree ??= new Octree<AbstractMesh>(Octree.CreationFuncForMeshes, MAX_PER_BLOCK, MAX_DEPTH);
    const min = staticMeshes[0].getBoundingInfo().boundingBox.minimumWorld.clone();
    const max = staticMeshes[0].getBoundingInfo().boundingBox.maximumWorld.clone();
    for (const mesh of staticMeshes) {
      const box = mesh.getBoundingInfo().boundingBox;
      min.minimizeInPlace(box.minimumWorld);
      max.maximizeInPlace(box.maximumWorld);
    }
    octree.update(min, max, staticMeshes);
    octree.dynamicContent = dynamic;
  };

  // Babylon annonce un ajout plus tard (SetImmediate), un retrait tout de suite : un objet ajouté puis retiré aussitôt
  // (le chargeur FBX construit dans la scène puis range dans un AssetContainer) arrive ici après son retrait. Sans ce
  // contrôle, il restait parmi les objets mobiles et s'affichait hors de la scène (épée FBX géante, 2026-12-14). Un
  // classement refait entre l'ajout et son annonce a déjà rangé l'objet : pas de doublon (un retrait n'en ôterait qu'un).
  const added = scene.onNewMeshAddedObservable.add((mesh) => {
    if (!dirty && scene.meshes.includes(mesh) && !dynamic.includes(mesh)) dynamic.push(mesh);
  });
  const removed = scene.onMeshRemovedObservable.add((mesh) => {
    if (dirty) return;
    const index = dynamic.indexOf(mesh);
    if (index >= 0) dynamic.splice(index, 1);
    else dirty = true;
  });

  scene.getActiveMeshCandidates = () => {
    if (!dirty) {
      // Un objet du décor dégelé (déplacé) redevient mobile.
      for (const mesh of staticMeshes) {
        if (!mesh.isWorldMatrixFrozen || mesh.alwaysSelectAsActiveMesh) {
          dirty = true;
          break;
        }
      }
    }
    if (!dirty && ++frame % PROMOTE_INTERVAL === 0) dirty = dynamic.some(isStatic);
    if (dirty) rebuild();
    if (!octree) {
      selection.data = scene.meshes;
      selection.length = scene.meshes.length;
      return selection;
    }
    // Sans doublons : un objet à cheval sur deux blocs ne revient qu'une fois (Babylon l'afficherait deux fois).
    return octree.select(scene.frustumPlanes, false);
  };

  return () => {
    added.remove();
    removed.remove();
    scene.setDefaultCandidateProviders();
  };
}
