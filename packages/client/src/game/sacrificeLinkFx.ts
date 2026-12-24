import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

// Sacrifice link (the Guardian's Sacrifice Link): a red dashed arc from the protected ally's head to the Guardian's,
// its dashes running towards the Guardian (who takes the damage), and at the top of the arc two drops of blood with a
// two-way arrow between them.

const RED = new Color3(1, 0.2, 0.15);
// Height of the ends of the arc above the feet (the top of the heads).
const HEAD_TOP = 2;
// Top of the arc above its ends: a share of the distance, within these bounds (meters).
const RISE = 0.3;
const RISE_MIN = 0.7;
const RISE_MAX = 3;
// Dashes: length of one dash and of one dash with its gap (meters), thickness, and speed along the arc (m/s).
const DASH_LENGTH = 0.22;
const DASH_STEP = 0.4;
const DASH_THICKNESS = 0.05;
const DASH_SPEED = 1.1;
// The sign at the top: width and height (meters), and how far above the arc its center floats.
const SIGN_WIDTH = 1.15;
const SIGN_HEIGHT = 0.5;
const SIGN_LIFT = 0.38;
// The link is drawn when it is cast, for this long (seconds): enough to see who protects whom, without an arc across
// the fight for the whole duration.
const SHOWN = 2;

interface Link {
  guardian: TransformNode;
  ally: TransformNode;
  dashes: AbstractMesh[];
  sign: Mesh;
  // Shown again this frame; a link not shown is removed at the next update.
  fresh: boolean;
  // Seconds since the link appeared.
  age: number;
}

export class SacrificeLinkFx {
  private links: Link[] = [];
  private dashSource: Mesh | null = null;
  private dashMaterial: StandardMaterial | null = null;
  private signMaterial: StandardMaterial | null = null;
  private time = 0;
  private a = new Vector3();
  private b = new Vector3();
  private point = new Vector3();
  private ahead = new Vector3();

  constructor(private scene: Scene) {}

  // To call every frame while the link lasts, before update: the link between this Guardian and this ally is drawn
  // for its first SHOWN seconds.
  show(guardian: TransformNode, ally: TransformNode) {
    if (guardian.isDisposed() || ally.isDisposed() || guardian === ally) return;
    let link = this.links.find((l) => l.guardian === guardian && l.ally === ally);
    if (!link) {
      link = { guardian, ally, dashes: [], sign: this.createSign(), fresh: true, age: 0 };
      this.links.push(link);
    }
    link.fresh = true;
  }

  update(dt: number) {
    this.time += dt;
    for (const link of [...this.links]) {
      if (!link.fresh || link.guardian.isDisposed() || link.ally.isDisposed()) {
        this.remove(link);
        continue;
      }
      link.fresh = false;
      link.age += dt;
      // Past its time the link stays known (so it does not start again) but is no longer drawn.
      const shown = link.age < SHOWN;
      link.sign.setEnabled(shown);
      if (shown) this.place(link);
      else for (const dash of link.dashes) dash.setEnabled(false);
    }
  }

  clear() {
    for (const link of [...this.links]) this.remove(link);
  }

  dispose() {
    this.clear();
    this.dashSource?.dispose();
    this.dashSource = null;
    this.dashMaterial?.dispose();
    this.dashMaterial = null;
    this.signMaterial?.dispose(false, true);
    this.signMaterial = null;
  }

  private remove(link: Link) {
    this.links = this.links.filter((l) => l !== link);
    for (const dash of link.dashes) dash.dispose();
    link.sign.dispose();
  }

  private place(link: Link) {
    const a = this.a.copyFrom(link.ally.getAbsolutePosition());
    const b = this.b.copyFrom(link.guardian.getAbsolutePosition());
    a.y += HEAD_TOP;
    b.y += HEAD_TOP;
    const span = Vector3.Distance(a, b);
    const rise = Math.min(RISE_MAX, Math.max(RISE_MIN, span * RISE));
    // The arc is long enough as its chord plus a share of its rise (a parabola: good enough to space the dashes).
    const length = span + (rise * rise * 8) / (3 * Math.max(0.5, span));
    const count = Math.max(2, Math.ceil(length / DASH_STEP));
    while (link.dashes.length < count) link.dashes.push(this.createDash());
    // The dashes run from the ally to the Guardian.
    const phase = ((this.time * DASH_SPEED) / DASH_STEP) % 1;
    link.dashes.forEach((dash, i) => {
      const shown = i < count;
      dash.setEnabled(shown);
      if (!shown) return;
      const u = (i + phase) / count;
      this.at(a, b, rise, u, dash.position);
      this.at(a, b, rise, Math.min(1, u + 0.01), this.ahead);
      // At the very end of the arc the point ahead is the dash itself: keep the previous direction.
      if (Vector3.DistanceSquared(dash.position, this.ahead) > 1e-8) dash.lookAt(this.ahead);
    });
    this.at(a, b, rise, 0.5, this.point);
    link.sign.position.copyFrom(this.point).y += SIGN_LIFT;
  }

  // Point of the arc at u (0: the ally, 1: the Guardian): the straight line, raised as a parabola.
  private at(a: Vector3, b: Vector3, rise: number, u: number, out: Vector3) {
    Vector3.LerpToRef(a, b, u, out);
    out.y += 4 * rise * u * (1 - u);
  }

  private createDash(): AbstractMesh {
    if (!this.dashSource) {
      this.dashMaterial = new StandardMaterial("sacrificeDash", this.scene);
      this.dashMaterial.disableLighting = true;
      this.dashMaterial.emissiveColor = RED;
      this.dashSource = CreateBox("sacrificeDash", { width: DASH_THICKNESS, height: DASH_THICKNESS, depth: DASH_LENGTH }, this.scene);
      this.dashSource.material = this.dashMaterial;
      this.dashSource.isPickable = false;
      // Only its instances are drawn.
      this.dashSource.isVisible = false;
    }
    const dash = this.dashSource.createInstance("sacrificeDash");
    dash.isPickable = false;
    return dash;
  }

  // The two drops and their arrow, always facing the camera.
  private createSign(): Mesh {
    if (!this.signMaterial) {
      const texture = new DynamicTexture("sacrificeSign", { width: 256, height: 128 }, this.scene, true);
      drawSign(texture.getContext() as CanvasRenderingContext2D);
      texture.hasAlpha = true;
      texture.update();
      this.signMaterial = new StandardMaterial("sacrificeSign", this.scene);
      this.signMaterial.diffuseTexture = texture;
      this.signMaterial.emissiveTexture = texture;
      this.signMaterial.useAlphaFromDiffuseTexture = true;
      this.signMaterial.disableLighting = true;
      this.signMaterial.backFaceCulling = false;
    }
    const sign = CreatePlane("sacrificeSign", { width: SIGN_WIDTH, height: SIGN_HEIGHT }, this.scene);
    sign.material = this.signMaterial;
    sign.billboardMode = Mesh.BILLBOARDMODE_ALL;
    sign.isPickable = false;
    return sign;
  }
}

// Two drops of blood and a two-way arrow between them, on a 256 x 128 canvas.
function drawSign(ctx: CanvasRenderingContext2D) {
  const dark = "#2a0503";
  ctx.clearRect(0, 0, 256, 128);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const x of [52, 204]) {
    ctx.save();
    ctx.translate(x, 60);
    ctx.scale(3.6, 3.6);
    const drop = new Path2D("M0,-11C6,-3 8,2 8,6A8,8 0 1 1 -8,6C-8,2 -6,-3 0,-11Z");
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = dark;
    ctx.stroke(drop);
    ctx.fillStyle = "#ff3326";
    ctx.fill(drop);
    ctx.fillStyle = "rgba(255, 208, 200, 0.8)";
    ctx.beginPath();
    ctx.ellipse(-3, 6, 1.8, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const arrow = new Path2D("M96,66H160M114,48L96,66L114,84M142,48L160,66L142,84");
  ctx.strokeStyle = dark;
  ctx.lineWidth = 16;
  ctx.stroke(arrow);
  ctx.strokeStyle = "#fff4ef";
  ctx.lineWidth = 8;
  ctx.stroke(arrow);
}
