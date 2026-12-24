import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { CreateTube } from "@babylonjs/core/Meshes/Builders/tubeBuilder";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { BODY_CENTER } from "./codeVisuals";

// Grappling hook of the Guardian's Chain: an iron hook thrown at the target at the end of a chain, which stays
// planted in it while the target is hauled back. The chain is drawn link by link between the caster and the hook, so
// it shortens as the target comes closer (the target itself is moved by the server, or by the tuning page).

const IRON = new Color3(0.56, 0.57, 0.62);
// Distance between two links of the chain (meters): each link overlaps the next, turned a quarter.
const LINK_SPACING = 0.17;
const LINK_DIAMETER = 0.15;
const LINK_THICKNESS = 0.04;
const SHANK_LENGTH = 0.45;
const PRONGS = 3;
// Hand height the chain leaves from, and where the hook bites, relative to the body's center.
const HAND_FORWARD = 0.45;

interface Grapple {
  root: TransformNode;
  hook: TransformNode;
  links: AbstractMesh[];
  caster: TransformNode;
  target: TransformNode;
  age: number;
  flight: number;
  hold: number;
  arrived: boolean;
  onArrive: () => void;
}

export class GrappleFx {
  private grapples: Grapple[] = [];
  private material: StandardMaterial | null = null;
  // The one link every chain draws copies of (instances: a long chain is a hundred links).
  private linkSource: Mesh | null = null;

  constructor(private scene: Scene) {}

  // Throws a hook from the caster to the target: flight seconds in the air, then hold seconds planted in the target
  // (the haul). onArrive: the hook bites.
  launch(caster: TransformNode, target: TransformNode, flight: number, hold: number, onArrive: () => void) {
    const root = new TransformNode("grapple", this.scene);
    const hook = this.createHook();
    const grapple: Grapple = { root, hook, links: [], caster, target, age: 0, flight, hold, arrived: false, onArrive };
    this.grapples.push(grapple);
    this.place(grapple);
  }

  update(dt: number) {
    for (const grapple of [...this.grapples]) {
      grapple.age += dt;
      const gone = grapple.caster.isDisposed() || grapple.target.isDisposed();
      if (!gone && !grapple.arrived && grapple.age >= grapple.flight) {
        grapple.arrived = true;
        grapple.onArrive();
      }
      if (gone || grapple.age >= grapple.flight + grapple.hold) {
        this.remove(grapple);
        continue;
      }
      this.place(grapple);
    }
  }

  // Interrupted (tuning page restarted): no arrival.
  clear() {
    for (const grapple of [...this.grapples]) this.remove(grapple);
  }

  dispose() {
    this.clear();
    this.linkSource?.dispose();
    this.linkSource = null;
    this.material?.dispose();
    this.material = null;
  }

  private remove(grapple: Grapple) {
    this.grapples = this.grapples.filter((other) => other !== grapple);
    grapple.root.dispose();
    grapple.hook.dispose();
  }

  // The chain leaves the caster at hand height, towards the target; the hook flies along it, then stays in the target.
  private place(grapple: Grapple) {
    const from = grapple.caster.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
    const body = grapple.target.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
    const aim = body.subtract(from);
    const gap = aim.length();
    if (gap < 1e-3) return;
    aim.scaleInPlace(1 / gap);
    from.addInPlace(aim.scale(Math.min(HAND_FORWARD, gap / 2)));
    const progress = grapple.flight > 0 ? Math.min(1, grapple.age / grapple.flight) : 1;
    // In flight the hook rises a little above the straight line, like a thrown weight.
    const tip = Vector3.Lerp(from, body, progress);
    tip.y += Math.sin(progress * Math.PI) * Math.min(1.2, gap * 0.08);
    grapple.hook.position.copyFrom(tip);
    grapple.hook.lookAt(tip.add(tip.subtract(from)));
    // Chain: from the hand to the back of the hook's shank.
    const length = Math.max(0, Vector3.Distance(from, tip) - SHANK_LENGTH / 2);
    grapple.root.position.copyFrom(from);
    grapple.root.lookAt(tip);
    const count = Math.ceil(length / LINK_SPACING);
    while (grapple.links.length < count) grapple.links.push(this.createLink(grapple.root, grapple.links.length));
    grapple.links.forEach((link, i) => link.setEnabled(i < count));
  }

  private iron(): StandardMaterial {
    if (!this.material) {
      this.material = new StandardMaterial("grappleIron", this.scene);
      this.material.diffuseColor = IRON;
      // Readable in the shade too.
      this.material.emissiveColor = IRON.scale(0.45);
      this.material.specularColor = new Color3(0.5, 0.5, 0.55);
    }
    return this.material;
  }

  // One link, stretched along the chain (local z) and turned a quarter from the previous one.
  private createLink(root: TransformNode, index: number): AbstractMesh {
    if (!this.linkSource) {
      this.linkSource = CreateTorus("grappleLink", { diameter: LINK_DIAMETER, thickness: LINK_THICKNESS, tessellation: 10 }, this.scene);
      this.linkSource.material = this.iron();
      this.linkSource.isPickable = false;
      // Only its instances are drawn.
      this.linkSource.isVisible = false;
    }
    const link = this.linkSource.createInstance("grappleLink");
    link.isPickable = false;
    link.parent = root;
    link.scaling.z = 1.5;
    link.position.z = (index + 0.5) * LINK_SPACING;
    link.rotation.z = index % 2 ? Math.PI / 2 : 0;
    return link;
  }

  // The hook points along its local z: a shank, a ring where the chain holds, and prongs curling back from the tip.
  private createHook(): TransformNode {
    const hook = new TransformNode("grappleHook", this.scene);
    const shank = CreateCylinder("grappleShank", { height: SHANK_LENGTH, diameter: 0.07, tessellation: 8 }, this.scene);
    shank.rotation.x = Math.PI / 2;
    shank.parent = hook;
    const ring = CreateTorus("grappleRing", { diameter: 0.16, thickness: 0.04, tessellation: 12 }, this.scene);
    ring.rotation.z = Math.PI / 2;
    ring.position.z = -SHANK_LENGTH / 2;
    ring.parent = hook;
    const parts: Mesh[] = [shank, ring];
    for (let p = 0; p < PRONGS; p++) {
      // A quarter-to-half circle from the tip of the shank, outwards then back towards the thrower, ending in a point.
      const path: Vector3[] = [];
      const steps = 8;
      const radius = 0.17;
      for (let i = 0; i <= steps; i++) {
        const angle = (i / steps) * Math.PI * 0.85;
        path.push(new Vector3(radius - radius * Math.cos(angle), 0, SHANK_LENGTH / 2 - radius * Math.sin(angle) + 0.02));
      }
      const prong = CreateTube("grappleProng", { path, tessellation: 6, radiusFunction: (i) => 0.035 * (1 - (i / steps) * 0.8), cap: Mesh.CAP_ALL }, this.scene);
      const spoke = new TransformNode("grappleSpoke", this.scene);
      spoke.rotation.z = (p / PRONGS) * Math.PI * 2;
      spoke.parent = hook;
      prong.parent = spoke;
      parts.push(prong);
    }
    for (const part of parts) {
      part.material = this.iron();
      part.isPickable = false;
    }
    return hook;
  }
}
