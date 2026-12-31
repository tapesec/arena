import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { UMBRELLA, umbrellaShape, type UmbrellaPart } from "./umbrellaShape";

// The Dawn Blade's fighting umbrella (prototype, 2026-12-24): closed, a sword; open, a shield or a whirling disc. Made in
// code because it moves: see umbrellaShape.ts. Two draws each. All umbrellas share their
// picture and the vertices of each opening, worked out the first time it is shown.

// Oil paper: light comes through it.
const GLOW = 0.2;
// Stiffness and damping of the canopy: it snaps open, goes a little too far and settles.
const SPRING = { stiffness: 260, damping: 21 };

const PICTURE = 1024;

// Openings are shown in steps this fine (too small to see as it snaps open).
const STEPS = 48;
const MOST = 1.08;

type Drawn = { positions: Float32Array; normals: Float32Array };
const drawn = new Map<number, { frame: Drawn; paper: Drawn; colors: Float32Array }>();

// (The bare ones are kept apart: they have fewer vertices.)
function drawnAt(step: number, bare: boolean) {
  const key = bare ? -1 - step : step;
  let found = drawn.get(key);
  if (!found) {
    const shape = umbrellaShape(step / STEPS, bare);
    const withNormals = (part: UmbrellaPart): Drawn => {
      const positions = new Float32Array(part.positions);
      const normals = new Float32Array(positions.length);
      VertexData.ComputeNormals(positions, part.indices, normals);
      return { positions, normals };
    };
    found = { frame: withNormals(shape.frame), paper: withNormals(shape.paper), colors: linear(shape.paper.colors) };
    drawn.set(key, found);
  }
  return found;
}

// As the characters: matte, a little brighter than lit (see their brightness in appearances.json).
const BRIGHTNESS = 1.25;
function matte(material: PBRMaterial) {
  material.metallic = 0;
  material.roughness = 0.85;
  material.albedoColor = Color3.White().scale(BRIGHTNESS);
}

// Vertex colours are used as linear light.
const linear = (colors: number[]) => Float32Array.from(colors, (value, i) => (i % 4 === 3 ? value : value ** 2.2));

interface Shared {
  picture: DynamicTexture;
  frame: PBRMaterial;
  paper: PBRMaterial;
  users: number;
}
const shared = new WeakMap<Scene, Shared>();

function borrow(scene: Scene): Shared {
  let found = shared.get(scene);
  if (!found) {
    const picture = new DynamicTexture("umbrella-picture", PICTURE, scene, true);
    paint(picture);
    const frame = new PBRMaterial("umbrella-frame", scene);
    matte(frame);
    const paper = new PBRMaterial("umbrella-paper", scene);
    paper.albedoTexture = picture;
    matte(paper);
    paper.emissiveTexture = picture;
    paper.emissiveColor = new Color3(GLOW, GLOW, GLOW);
    paper.backFaceCulling = false;
    paper.twoSidedLighting = true;
    found = { picture, frame, paper, users: 0 };
    shared.set(scene, found);
  }
  found.users++;
  return found;
}

function giveBack(scene: Scene) {
  const found = shared.get(scene);
  if (!found || --found.users > 0) return;
  shared.delete(scene);
  found.picture.dispose();
  found.frame.dispose();
  found.paper.dispose();
}

// The picture on the paper, seen from the front: vermilion heart, saffron band, teal rim; a rising sun in clouds. Its
// light and shade are painted on, the same all round: the umbrella spins, a side in the light would spin with it.
function paint(texture: DynamicTexture) {
  const pen = texture.getContext() as unknown as CanvasRenderingContext2D;
  const c = PICTURE / 2;
  // Same strokes every time.
  let seed = 7;
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const disc = (x: number, y: number, radius: number, fill: string | CanvasGradient) => {
    pen.fillStyle = fill;
    pen.beginPath();
    pen.arc(x, y, radius, 0, Math.PI * 2);
    pen.fill();
  };
  // A band, from one shade at its inner edge to another at its outer one.
  const band = (from: number, to: number, ...shades: string[]) => {
    const gradient = pen.createRadialGradient(c, c, from * c, c, c, to * c);
    shades.forEach((shade, i) => gradient.addColorStop(i / (shades.length - 1), shade));
    disc(c, c, to * c, gradient);
  };
  pen.fillStyle = "#0a3540";
  pen.fillRect(0, 0, PICTURE, PICTURE);
  band(0.9, 1, "#0a3540", "#17606a", "#2b8286");
  band(0.63, 0.9, "#c96a12", "#f0a01f", "#ffc44a", "#e08c18");
  band(0.5, 0.632, "#ffe6ae", "#ffe6ae");
  band(0, 0.615, "#6d1420", "#a3201d", "#d23a24", "#e04a2a", "#b82a20");
  // The sun, across the red and the saffron, with a dark glow that sets it off.
  const [sx, sy, sr] = [c + 0.33 * c, c - 0.36 * c, 0.25 * c];
  const halo = pen.createRadialGradient(sx, sy, sr * 0.9, sx, sy, sr * 1.5);
  halo.addColorStop(0, "rgba(150, 34, 20, 0.75)");
  halo.addColorStop(1, "rgba(190, 60, 20, 0)");
  disc(sx, sy, sr * 1.5, halo);
  const sun = pen.createRadialGradient(sx, sy, 0, sx, sy, sr);
  sun.addColorStop(0, "#fff8dc");
  sun.addColorStop(0.65, "#ffe79f");
  sun.addColorStop(1, "#ffd274");
  disc(sx, sy, sr, sun);
  pen.strokeStyle = "#fff6d2";
  pen.lineWidth = 7;
  pen.stroke();
  // Banks of clouds: a few big ones, that still read from afar.
  const cloud = (x: number, y: number, size: number) => {
    const puffs = [[-1.25, 0.1, 0.5], [-0.55, -0.25, 0.68], [0.25, -0.38, 0.78], [1, -0.08, 0.58], [0.2, 0.15, 0.7]];
    for (const [dx, dy, r] of puffs) disc(x + (dx + 0.08) * size, y + (dy + 0.2) * size, r * size, "#7c2a2c");
    for (const [dx, dy, r] of puffs) {
      const [px, py] = [x + dx * size, y + dy * size];
      const body = pen.createRadialGradient(px, py - r * size * 0.3, 0, px, py, r * size);
      body.addColorStop(0, "#fffaf0");
      body.addColorStop(0.6, "#fdebcd");
      body.addColorStop(1, "#dfa878");
      disc(px, py, r * size, body);
    }
    pen.strokeStyle = "#b8682c";
    pen.lineWidth = size * 0.1;
    pen.lineCap = "round";
    for (const [dx, dy, r] of puffs.slice(0, 4)) {
      pen.beginPath();
      for (let a = 0; a <= 4.6; a += 0.2) {
        const spiral = r * size * 0.72 * (1 - a / 6.4);
        pen.lineTo(x + dx * size + Math.cos(a - 2.6) * spiral, y + dy * size + Math.sin(a - 2.6) * spiral);
      }
      pen.stroke();
    }
  };
  cloud(c + 0.52 * c, c - 0.1 * c, 0.105 * c);
  cloud(c - 0.3 * c, c + 0.5 * c, 0.15 * c);
  cloud(c + 0.12 * c, c + 0.62 * c, 0.11 * c);
  // Gold cracks, like mended porcelain: a dark line under a bright one.
  for (const [color, width, shift] of [["#7a2418", 9, 3], ["#ffdc7d", 5, 0]] as const) {
    pen.strokeStyle = color;
    pen.lineWidth = width;
    for (const crack of [[[-0.86, -0.2], [-0.62, -0.26], [-0.5, -0.12], [-0.3, -0.2]], [[-0.3, -0.82], [-0.24, -0.6], [-0.36, -0.46], [-0.2, -0.3]], [[0.8, 0.34], [0.6, 0.3], [0.5, 0.42], [0.3, 0.32]]]) {
      pen.beginPath();
      for (const [x, y] of crack) pen.lineTo(c + x * c + shift, c + y * c + shift);
      pen.stroke();
    }
  }
  // Brush strokes, from the middle outwards.
  for (let i = 0; i < 700; i++) {
    const turn = chance() * Math.PI * 2;
    const from = (0.1 + chance() * 0.8) * c;
    const to = Math.min(c, from + (0.06 + chance() * 0.16) * c);
    pen.strokeStyle = chance() < 0.5 ? "rgba(255, 236, 190, 0.1)" : "rgba(80, 14, 30, 0.1)";
    pen.lineWidth = 3 + chance() * 9;
    pen.beginPath();
    pen.moveTo(c + Math.cos(turn) * from, c + Math.sin(turn) * from);
    pen.lineTo(c + Math.cos(turn + 0.02) * to, c + Math.sin(turn + 0.02) * to);
    pen.stroke();
  }
  // Between two ribs the paper sags: a few flat steps, from the light along the rib to the shade in the middle.
  const { ribs } = UMBRELLA;
  const wedge = (middle: number, half: number, fill: string) => {
    pen.fillStyle = fill;
    pen.beginPath();
    pen.moveTo(c, c);
    pen.arc(c, c, c * 1.05, middle - half, middle + half);
    pen.fill();
  };
  const gore = Math.PI / ribs;
  for (let i = 0; i < ribs; i++) {
    const rib = i * 2 * gore;
    for (const share of [0.8, 0.6, 0.4, 0.2]) wedge(rib + gore, gore * share, "rgba(74, 10, 34, 0.09)");
    wedge(rib, gore * 0.2, "rgba(255, 240, 200, 0.16)");
    wedge(rib, gore * 0.09, "rgba(74, 10, 34, 0.35)");
  }
  texture.update();
}

export class Umbrella {
  // Holds everything: the hand is at its origin, the blade towards its +y.
  readonly root: TransformNode;
  private readonly frame: Mesh;
  private readonly paper: Mesh;
  private open = 0;
  private speed = 0;
  private wanted = 0;
  private shown = NaN;
  private disposed = false;

  // bare: see umbrellaShape.
  constructor(private readonly scene: Scene, name = "umbrella", private readonly bare = false) {
    this.root = new TransformNode(name, scene);
    const { frame, paper } = borrow(scene);
    const shape = umbrellaShape(0, bare);
    this.frame = this.mesh(`${name}-frame`, shape.frame, scene, { colors: linear(shape.frame.colors) });
    this.frame.material = frame;
    this.paper = this.mesh(`${name}-paper`, shape.paper, scene, { uvs: shape.paper.uvs, colors: linear(shape.paper.colors) });
    this.paper.material = paper;
    this.show(0);
  }

  private mesh(name: string, part: UmbrellaPart, scene: Scene, more: { colors: Float32Array; uvs?: number[] }): Mesh {
    const mesh = new Mesh(name, scene);
    const data = new VertexData();
    Object.assign(data, { positions: part.positions, indices: part.indices, normals: new Array(part.positions.length).fill(0), ...more });
    data.applyToMesh(mesh, true);
    mesh.parent = this.root;
    mesh.isPickable = false;
    return mesh;
  }

  get meshes(): Mesh[] {
    return [this.frame, this.paper];
  }

  // Opens or closes, at its own pace.
  setOpen(open: boolean) {
    this.wanted = open ? 1 : 0;
  }

  // Held at an opening, without moving there.
  hold(open: number) {
    this.wanted = this.open = open;
    this.speed = 0;
    this.show(open);
  }

  update(dt: number) {
    // (In small steps: a slow image must not make the spring blow up.)
    for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
      const step = Math.min(left, 1 / 120);
      this.speed += ((this.wanted - this.open) * SPRING.stiffness - this.speed * SPRING.damping) * step;
      this.open += this.speed * step;
    }
    // Closing, the ribs stop against the pole.
    if (this.open < 0) this.open = this.speed = 0;
    if (Math.abs(this.open - this.wanted) < 1e-3 && Math.abs(this.speed) < 1e-2) {
      this.open = this.wanted;
      this.speed = 0;
    }
    this.show(this.open);
  }

  private show(open: number) {
    const step = Math.round(Math.min(open, MOST) * STEPS);
    if (step === this.shown) return;
    this.shown = step;
    const { frame, paper, colors } = drawnAt(step, this.bare);
    for (const [mesh, part] of [[this.frame, frame], [this.paper, paper]] as const) {
      mesh.updateVerticesData(VertexBuffer.PositionKind, part.positions, true);
      mesh.updateVerticesData(VertexBuffer.NormalKind, part.normals);
    }
    this.paper.updateVerticesData(VertexBuffer.ColorKind, colors);
  }

  // To be called by whoever made it: disposing of the parent node would leave the shared picture and materials behind.
  dispose() {
    // (Its parent may have taken the nodes with it.)
    if (this.disposed) return;
    this.disposed = true;
    this.root.dispose();
    giveBack(this.scene);
  }
}
