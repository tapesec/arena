import { arenaPicture } from "../pictures";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { Material } from "@babylonjs/core/Materials/material";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { type Area, type Corner, Faces, type Shade } from "./arenaFaces";

// The carved stone of the 3v3 arena, painted by hand (2026-12-25): its pillars, the surrounds of its gates, its braziers,
// its great sun and moon. One picture for all, made by scripts/paint-arena-carvings.py, so one draw once merged with
// the decor. They take the place of the plain models of the kit, piece for piece and at the same sizes (see
// scripts/build-arena-kit.py), in the anchors of the map: the editor moves them as any decor.
const PICTURE_URL = arenaPicture("arenaCarvings");
const [WIDE, TALL] = [1536, 1024];

const CARVING_MATERIAL = "arena-carvings";
// (Embers light themselves up, the night does not darken them.)
const EMBER_MATERIAL = "arena-embers";
// (Each camp is painted in its own colors: the tint of the map, meant for the plain models, must not be added.)
export const isCarving = (material: Material) => material.name === CARVING_MATERIAL || material.name === EMBER_MATERIAL;

// Places in the picture, for Dawn; those of Dusk are half a picture further.
const SHAFT: Area = [4, 4, 184, 760];
const STATUE: Area = [200, 4, 560, 560];
const FRIEZE: Area = [200, 576, 560, 72];
const BAND: Area = [200, 658, 560, 32];
const PLINTH: Area = [200, 700, 560, 72];
const ARCH: Area = [4, 782, 560, 64];
const BOWL: Area = [4, 856, 560, 104];
const KEY: Area = [574, 782, 96, 144];
const PANEL: Area = [574, 930, 188, 90];
const METAL: Area = [8, 970, 48, 46];
const STONE: Area = [74, 970, 48, 46];
const SOOT: Area = [140, 970, 48, 46];
const COALS: Area = [680, 782, 84, 84];

// The great statues, far behind the stands that dim all (see STANDS in halfLight.ts), must shine.
const EMBER: Shade = [1.3, 1.2, 1.15];
const GLORY: Shade = [1.4, 1.35, 1.3];
const SHINE: Shade[] = [[2.3, 1.85, 1.25], [1.75, 1.75, 1.85]];

const PIECE = /^arena-kit\/(Pilier|Porte_Piste_[AB]|Porte_Exterieure_[AB]|Vasque|Applique|Statue)(?:_(Aube|Crepuscule|Soleil|Lune))?$/;
export const isCarved = (asset: string) => PIECE.test(asset);

// What stays of the model of the kit, by the name of its material: the wall of a gate, its grille and the dark behind it,
// the irons that hold a wall brazier.
export const keptByCarving = (asset: string, material: string) =>
  /\/Porte_/.test(asset) ? !/^(slab|slab_dark|gold|silver|engraved)$/.test(material) : /\/Applique_/.test(asset) && material === "iron";

export interface ArenaCarvings {
  // Hangs the painted piece that stands for this decor under its anchor. dusk: its half, for the pieces of the kit that are
  // the same in both (the gates of the outer wall).
  hang(asset: string, anchor: TransformNode, dusk: boolean): void;
  dispose(): void;
}

export function createArenaCarvings(scene: Scene): ArenaCarvings {
  const picture = new Texture(PICTURE_URL, scene, false, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  picture.wrapU = picture.wrapV = Texture.CLAMP_ADDRESSMODE;
  picture.anisotropicFilteringLevel = 4;
  const material = new PBRMaterial(CARVING_MATERIAL, scene);
  material.albedoTexture = picture;
  material.metallic = 0;
  material.roughness = 1;
  const embers = new PBRMaterial(EMBER_MATERIAL, scene);
  embers.albedoTexture = picture;
  embers.unlit = true;
  const models = new Map<string, Mesh[]>();
  return {
    hang(asset, anchor, dusk) {
      const [, , camp] = PIECE.exec(asset) ?? [];
      const half = (camp ? /Crepuscule|Lune/.test(camp) : dusk) ? 1 : 0;
      const key = `${asset}-${half}`;
      let parts = models.get(key);
      if (!parts) {
        const { faces, coals } = carve(asset, half);
        parts = [];
        for (const [part, look] of [[faces, material], [coals, embers]] as const) {
          if (part.empty) continue;
          const model = new Mesh(`${look.name}-${key}`, scene);
          part.toData().applyToMesh(model);
          model.material = look;
          model.receiveShadows = look === material;
          model.setEnabled(false);
          parts.push(model);
        }
        models.set(key, parts);
      }
      for (const model of parts) model.createInstance(model.name).parent = anchor;
    },
    dispose() {
      for (const model of [...models.values()].flat()) model.dispose();
      material.dispose();
      embers.dispose();
      picture.dispose();
    },
  };
}

function carve(asset: string, half: number): Carver {
  const [, piece] = PIECE.exec(asset) ?? [];
  // (The great pillars stand at the back too.)
  const carver = new Carver(half, piece === "Pilier" ? GLORY : undefined);
  if (piece === "Pilier") pillar(carver);
  else if (piece === "Vasque") brazier(carver);
  else if (piece === "Applique") sconce(carver);
  else if (piece === "Statue") statue(carver);
  else gate(carver, piece.endsWith("_B"), piece.startsWith("Porte_Exterieure"));
  return carver;
}

const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

// A step of a squared or round piece, from the bottom up: how far out it is, and how high.
type Step = [out: number, y: number];

class Carver {
  readonly faces = new Faces(WIDE, TALL);
  readonly coals = new Faces(WIDE, TALL);
  // Where the pieces that follow go.
  origin = Vector3.Zero();

  constructor(
    readonly camp: number,
    readonly shade?: Shade,
  ) {}

  corner(area: Area, u: number, v: number, at: Vector3, normal?: Vector3): Corner {
    return { at: at.add(this.origin), u: area[0] + this.camp * (WIDE / 2) + u * area[2], v: area[1] + v * area[3], normal };
  }

  // Four sides around a rectangle (half its width and depth), drawn in or out at each step. area: stretched over each side
  // from the first step to the last; wide: the part of it a side takes, across.
  squared([x, z]: [number, number], steps: Step[], area: Area, wide = 1) {
    const [low, high] = [steps[0][1], steps[steps.length - 1][1]];
    // Down the picture by the length walked, so that ledges have their share of it.
    const walked = [0];
    for (let i = 1; i < steps.length; i++) walked.push(walked[i - 1] + Math.hypot(steps[i][0] - steps[i - 1][0], steps[i][1] - steps[i - 1][1]));
    const length = walked[walked.length - 1] || high - low;
    for (let side = 0; side < 4; side++) {
      const [ox, oz] = [[0, 1], [1, 0], [0, -1], [-1, 0]][side];
      // Each side takes another part of a long strip.
      const start = ((side * 0.31) % 1) * (1 - wide);
      const point = (end: number, [out, y]: Step) => {
        const [a, b] = [x + out, z + out];
        return ox ? v3(ox * a, y, end * -ox * b) : v3(end * oz * a, y, oz * b);
      };
      for (let i = 0; i + 1 < steps.length; i++) {
        const [s0, s1] = [steps[i], steps[i + 1]];
        const rise = v3(ox * (s1[1] - s0[1]), s0[0] - s1[0], oz * (s1[1] - s0[1]));
        const quad = [[-1, s0, i], [1, s0, i], [1, s1, i + 1], [-1, s1, i + 1]] as [number, Step, number][];
        this.faces.face(quad.map(([end, step, k]) => this.corner(area, start + ((end + 1) / 2) * wide, 1 - walked[k] / length, point(end, step))), rise, this.shade);
      }
    }
  }

  // Its flat top.
  lid([x, z]: [number, number], y: number, area: Area) {
    const up = v3(0, 1, 0);
    this.faces.face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => this.corner(area, (a + 1) / 2, (b + 1) / 2, v3(a * x, y, b * z))), up, this.shade);
  }

  // Turned on a wheel: area goes once around, or the part of it that wide says.
  turned(steps: Step[], area: Area, sides: number, wide = 1, shade?: Shade) {
    const walked = [0];
    for (let i = 1; i < steps.length; i++) walked.push(walked[i - 1] + Math.hypot(steps[i][0] - steps[i - 1][0], steps[i][1] - steps[i - 1][1]));
    const length = walked[walked.length - 1];
    const slope = (i: number) => {
      const [a, b] = [steps[Math.max(i - 1, 0)], steps[Math.min(i + 1, steps.length - 1)]];
      const size = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [(b[1] - a[1]) / size, (a[0] - b[0]) / size];
    };
    for (let s = 0; s < sides; s++) {
      for (let i = 0; i + 1 < steps.length; i++) {
        const make = (ds: number, k: number) => {
          const angle = ((s + ds) / sides) * 2 * Math.PI;
          const [out, up] = slope(k);
          const [r, y] = steps[k];
          return this.corner(area, ((s + ds) / sides) * wide, 1 - walked[k] / length, v3(Math.sin(angle) * r, y, Math.cos(angle) * r), v3(Math.sin(angle) * out, up, Math.cos(angle) * out));
        };
        const [dy, dr] = [steps[i + 1][1] - steps[i][1], steps[i][0] - steps[i + 1][0]];
        const angle = ((s + 0.5) / sides) * 2 * Math.PI;
        this.faces.face([make(0, i), make(1, i), make(1, i + 1), make(0, i + 1)], v3(Math.sin(angle) * dy, dr, Math.cos(angle) * dy), shade);
      }
    }
  }

  // A heap of coals seen from above, uneven.
  embers(radius: number, y: number, heap: number) {
    const [sides, rings] = [12, 3];
    const at = (s: number, ring: number) => {
      const [angle, r] = [(s / sides) * 2 * Math.PI, ring / rings];
      const bump = ring && ring < rings ? 0.35 * Math.sin((s % sides) * 2.6 + ring * 1.9) : 0;
      return this.corner(COALS, 0.5 + Math.sin(angle) * r * 0.49, 0.5 + Math.cos(angle) * r * 0.49, v3(Math.sin(angle) * r * radius, y + heap * (1 - r * r + bump), Math.cos(angle) * r * radius));
    };
    for (let s = 0; s < sides; s++) for (let ring = 0; ring < rings; ring++) this.coals.face([at(s, ring), at(s + 1, ring), at(s + 1, ring + 1), at(s, ring + 1)], v3(0, 1, 0), EMBER);
  }
}

// A shaft with its medallion standing out on each side.
function shaft(carver: Carver, half: [number, number], low: number, high: number) {
  carver.squared(half, [[0, low], [0, high]], SHAFT);
  // (Where the medallion is painted: see shaft() in the script.)
  const [cv, ru, rv] = [129 / 760, 67 / 184, 67 / 760];
  const [proud, sides] = [0.045, 14];
  for (let side = 0; side < 4; side++) {
    const [wide, deep] = side % 2 ? [half[1], half[0]] : half;
    const [sin, cos] = [Math.sin((side * Math.PI) / 2), Math.cos((side * Math.PI) / 2)];
    const at = (s: number, grow: number, out: number) => {
      const angle = (s / sides) * 2 * Math.PI;
      const [u, v] = [0.5 + Math.sin(angle) * ru * grow, cv - Math.cos(angle) * rv * grow];
      const x = (2 * u - 1) * wide;
      const z = deep + out;
      return carver.corner(SHAFT, u, v, v3(x * cos + z * sin, high - v * (high - low), z * cos - x * sin));
    };
    const front = v3(sin, 0, cos);
    carver.faces.face(Array.from({ length: sides }, (_, s) => at(s, 0.94, proud)), front, carver.shade);
    for (let s = 0; s < sides; s++) carver.faces.face([at(s, 1.04, 0), at(s + 1, 1.04, 0), at(s + 1, 0.94, proud), at(s, 0.94, proud)], front, carver.shade);
  }
}

// Half the width and depth of the shaft, its foot and its head; how far the base and the cap reach past it.
function column(carver: Carver, half: [number, number], base: [low: number, high: number], cap: [low: number, high: number], reach: number) {
  const [foot, head] = [base[1] - base[0], cap[1] - cap[0]];
  const metal = 0.075;
  const wide = Math.min(1, half[0] * 1.1);
  carver.squared(half, [[reach, base[0]], [reach, base[0] + foot * 0.48], [reach - 0.04, base[0] + foot * 0.54]], PLINTH, wide);
  carver.squared(half, [[reach - 0.04, base[0] + foot * 0.54], [reach * 0.5, base[0] + foot * 0.58], [reach * 0.5, base[1] - metal - 0.05], [0.04, base[1] - metal]], PLINTH, wide);
  carver.squared(half, [[0.04, base[1] - metal], [0.055, base[1] - metal / 2], [0.04, base[1]], [0, base[1]]], BAND, wide);
  shaft(carver, half, base[1], cap[0]);
  carver.squared(half, [[0, cap[0]], [0.04, cap[0]], [0.055, cap[0] + metal / 2], [0.04, cap[0] + metal]], BAND, wide);
  carver.squared(half, [[0.04, cap[0] + metal], [reach * 0.55, cap[0] + head * 0.36], [reach, cap[0] + head * 0.42]], STONE);
  carver.squared(half, [[reach, cap[0] + head * 0.42], [reach, cap[1] - 0.03], [reach - 0.03, cap[1]]], FRIEZE, wide);
  carver.lid([half[0] + reach - 0.03, half[1] + reach - 0.03], cap[1], STONE);
}

function pillar(carver: Carver) {
  column(carver, [0.45, 0.45], [0, 0.53], [3.8, 4.45], 0.25);
}

// The surround of half a gate (see "Porte_Piste" in the script of the kit): stones set like a fan around the opening,
// half a keystone at the middle, and, on the side of the sand, a pillar. outer: the gate of the outer wall, seen from outside.
function gate(carver: Carver, mirrored: boolean, outer: boolean) {
  const [middle, opening, spring, rise] = [1.25, 1.6, 1.5, 1];
  const [toMiddle, front] = [mirrored ? 1 : -1, outer ? -1 : 1];
  const wall = outer ? -0.6 : 0;
  // x: towards the middle of the gate; out: from the face of the wall.
  const at = (x: number, y: number, out: number) => v3(toMiddle * x, y, wall + front * out);
  // Along the opening, from the ground to the keystone: the point, and which way is away from the opening.
  const along = (t: number): [number, number, number, number] => {
    if (t < 4) return [middle - opening, (t / 4) * spring, -1, 0];
    const angle = Math.PI - ((t - 4) / 6) * (Math.PI / 2);
    return [middle + opening * Math.cos(angle), spring + rise * Math.sin(angle), Math.cos(angle), Math.sin(angle)];
  };
  for (let stone = 0; stone < 10; stone++) {
    // One in two stands out more.
    const [band, proud] = stone % 2 ? [0.35, 0.13] : [0.41, 0.17];
    const cuts = stone < 4 ? 1 : 2;
    const joint = 0.018;
    const spot = (k: number, reach: number, out: number) => {
      const t = stone + joint + (k / cuts) * (1 - 2 * joint);
      const [x, y, dx, dy] = along(t);
      return carver.corner(ARCH, t / 10, 1 - reach, at(x + dx * reach * band, y + dy * reach * band, out));
    };
    const towards = v3(0, 0, front);
    const bevel = 0.09;
    for (let k = 0; k < cuts; k++) {
      const [, , dx, dy] = along(stone + (k + 0.5) / cuts);
      const away = v3(toMiddle * dx, dy, 0);
      carver.faces.face([spot(k, bevel, proud), spot(k + 1, bevel, proud), spot(k + 1, 1 - bevel, proud), spot(k, 1 - bevel, proud)], towards);
      carver.faces.face([spot(k, 1 - bevel, proud), spot(k + 1, 1 - bevel, proud), spot(k + 1, 1, proud - 0.035), spot(k, 1, proud - 0.035)], towards.add(away));
      carver.faces.face([spot(k, bevel, proud), spot(k + 1, bevel, proud), spot(k + 1, 0, proud - 0.035), spot(k, 0, proud - 0.035)], towards.subtract(away));
      carver.faces.face([spot(k, 1, proud - 0.035), spot(k + 1, 1, proud - 0.035), spot(k + 1, 0.97, 0), spot(k, 0.97, 0)], away);
      carver.faces.face([spot(k, 0, proud - 0.035), spot(k + 1, 0, proud - 0.035), spot(k + 1, 0.03, 0), spot(k, 0.03, 0)], away.negate());
    }
    // Its two ends, seen where it stands out more than the next.
    for (const [k, sense] of [[0, -1], [cuts, 1]]) {
      const [x, y] = along(stone + (k ? 1 : 0));
      const [mx, my] = along(stone + 0.5);
      carver.faces.face([spot(k, 0, 0), spot(k, 0, proud - 0.035), spot(k, bevel, proud), spot(k, 1 - bevel, proud), spot(k, 1, proud - 0.035), spot(k, 1, 0)], v3(toMiddle * (x - mx), y - my, 0).scale(Math.abs(sense)));
    }
  }
  // The keystone: wider at its top, standing well out, a ledge of metal on its head.
  const [low, high] = [spring + rise - 0.14, spring + rise + 0.58];
  const key = (side: number, y: number, out: number) => {
    const half = 0.24 + 0.12 * ((y - low) / (high - low));
    return carver.corner(KEY, side, 1 - (y - low) / (high - low), at(middle - side * half, y, out));
  };
  // (That of the outer gate hides the one of the kit, in the same iron as its grille, which stays.)
  const proud = outer ? 0.35 : 0.27;
  carver.faces.face([key(0, low, proud - 0.05), key(1, low, proud - 0.05), key(1, high, proud), key(0, high, proud)], v3(0, 0, front));
  carver.faces.face([key(1, low, 0), key(1, high, 0), key(1, high, proud), key(1, low, proud - 0.05)], v3(-toMiddle, 0, 0));
  carver.faces.face([key(0, low, 0), key(1, low, 0), key(1, low, proud - 0.05), key(0, low, proud - 0.05)], v3(0, -1, 0));
  const cap = (x: number, y: number, out: number, u: number, v: number) => carver.corner(BAND, u * 0.12, v, at(x, y, out));
  const [far, top] = [middle - 0.4, high + 0.09];
  carver.faces.face([cap(middle, high, proud + 0.04, 0, 1), cap(far, high, proud + 0.04, 1, 1), cap(far, top, proud + 0.04, 1, 0), cap(middle, top, proud + 0.04, 0, 0)], v3(0, 0, front));
  carver.faces.face([cap(far, high, 0, 0, 1), cap(far, high, proud + 0.04, 1, 1), cap(far, top, proud + 0.04, 1, 0), cap(far, top, 0, 0, 0)], v3(-toMiddle, 0, 0));
  carver.faces.face([cap(middle, top, 0, 0, 0), cap(far, top, 0, 1, 0), cap(far, top, proud + 0.04, 1, 1), cap(middle, top, proud + 0.04, 0, 1)], v3(0, 1, 0));
  carver.faces.face([cap(middle, high, 0, 0, 0), cap(far, high, 0, 1, 0), cap(far, high, proud + 0.04, 1, 1), cap(middle, high, proud + 0.04, 0, 1)], v3(0, -1, 0));
  if (outer) return;
  carver.origin = at(middle - opening - 0.34 - 0.3, 0, 0.3);
  column(carver, [0.36, 0.3], [0, 0.38], [3.6, 3.96], 0.115);
}

function brazier(carver: Carver) {
  carver.turned([[0.4, 0], [0.4, 0.06], [0.35, 0.09], [0.24, 0.14], [0.17, 0.22], [0.15, 0.3]], PLINTH, 16);
  carver.turned([[0.15, 0.3], [0.21, 0.32], [0.235, 0.37], [0.21, 0.42], [0.16, 0.44]], BAND, 16, 0.5, GLORY);
  carver.turned([[0.16, 0.44], [0.32, 0.49], [0.48, 0.57], [0.59, 0.68], [0.635, 0.79]], BOWL, 20);
  carver.turned([[0.635, 0.78], [0.69, 0.79], [0.71, 0.855], [0.69, 0.92], [0.62, 0.925]], BAND, 20, 1, GLORY);
  carver.turned([[0.62, 0.925], [0.57, 0.88], [0.54, 0.78]], SOOT, 20);
  carver.embers(0.56, 0.81, 0.09);
}

// (Its arm and its plate are of iron: those of the kit.)
function sconce(carver: Carver) {
  carver.turned([[0, -0.03], [0.075, -0.01], [0.105, 0.045]], METAL, 12);
  carver.turned([[0.105, 0.045], [0.18, 0.08], [0.225, 0.14], [0.25, 0.225]], BOWL, 14);
  carver.turned([[0.25, 0.22], [0.28, 0.225], [0.29, 0.262], [0.28, 0.3], [0.24, 0.302]], BAND, 14, 0.5);
  carver.turned([[0.24, 0.302], [0.215, 0.28], [0.2, 0.23]], SOOT, 14);
  carver.embers(0.215, 0.25, 0.04);
}

// Half the side of what its picture covers (m), as in the script.
const REACH = 2.6;

function statue(carver: Carver) {
  const box = (x: number, y: number, wide: number, deep: number, tall: number, area: Area, part = 1, bevel = 0.03) => {
    carver.origin = v3(x, y, 0);
    const half: [number, number] = [wide / 2, deep / 2];
    carver.squared(half, [[0, 0], [0, tall - bevel], [-bevel, tall]], area, part);
    carver.lid([half[0] - bevel, half[1] - bevel], tall, area === BAND ? METAL : STONE);
  };
  box(0, 0, 3.4, 0.9, 0.3, PLINTH);
  box(0, 0.3, 2.9, 0.8, 0.25, PLINTH, 0.8);
  box(0, 0.55, 1.8, 0.62, 1.2, PANEL);
  for (const side of [-1, 1]) {
    box(side * 1.08, 0.55, 0.52, 0.82, 0.12, BAND, 0.3);
    box(side * 1.08, 0.67, 0.42, 0.72, 0.98, STONE);
    box(side * 1.08, 1.63, 0.52, 0.82, 0.12, BAND, 0.3);
  }
  box(0, 1.75, 2.95, 0.9, 0.1, BAND);
  box(0, 1.85, 2.75, 0.84, 0.24, FRIEZE);
  const top = 2.09;
  box(0, top, 1.2, 0.34, 0.32, BAND, 0.4, 0.08);
  carver.origin = Vector3.Zero();
  if (carver.camp === 0) sun(carver, top + 1.2);
  else moon(carver, top + 1.63);
}

// A point of a statue, by where it is on its picture; the same picture on its two faces.
const onStatue = (carver: Carver, cy: number, x: number, y: number, z: number) => carver.corner(STATUE, 0.5 + x / (2 * REACH), 0.5 - y / (2 * REACH), v3(x, cy + y, z));

function sun(carver: Carver, cy: number) {
  // Out from the middle: how thick it is.
  const profile: Step[] = [[0, 0.44], [0.3, 0.42], [0.5, 0.35], [0.56, 0.24], [1.04, 0.22], [1.06, 0.29], [1.2, 0.29], [1.24, 0.24], [1.35, 0.2], [1.38, 0]];
  const sides = 32;
  for (const face of [1, -1]) {
    const at = (s: number, [r, z]: Step) => onStatue(carver, cy, Math.sin((s / sides) * 2 * Math.PI) * r, Math.cos((s / sides) * 2 * Math.PI) * r, z * face);
    for (let i = 0; i + 1 < profile.length; i++) {
      for (let s = 0; s < sides; s++) {
        const angle = ((s + 0.5) / sides) * 2 * Math.PI;
        const [dr, dz] = [profile[i + 1][0] - profile[i][0], profile[i][1] - profile[i + 1][1]];
        carver.faces.face([at(s, profile[i]), at(s + 1, profile[i]), at(s + 1, profile[i + 1]), at(s, profile[i + 1])], v3(Math.sin(angle) * dz, Math.cos(angle) * dz, dr * face), SHINE[carver.camp]);
      }
    }
    // Rays with a ridge down their middle, long and short in turn, the long ones bent as flames; none into the pedestal.
    for (let k = 0; k < 16; k++) {
      const angle = (k / 16) * 2 * Math.PI;
      if (Math.abs(angle - Math.PI) < (50 * Math.PI) / 180) continue;
      const [length, half, bend] = k % 2 ? [0.68, 0.21, 0] : [1.18, 0.27, 0.07];
      const ray = (along: number, aside: number, z: number) => {
        const r = 1.29 + along;
        return onStatue(carver, cy, Math.sin(angle) * r + Math.cos(angle) * aside, Math.cos(angle) * r - Math.sin(angle) * aside, z * face);
      };
      const spine = [ray(0, 0, 0.2), ray(length * 0.5, bend, 0.15), ray(length, -bend, 0)];
      for (const side of [-1, 1]) {
        const edge = [ray(0, side * half, 0.02), ray(length * 0.5, side * half * 0.6 + bend, 0.01)];
        const out = v3(side * Math.cos(angle) * 0.3, -side * Math.sin(angle) * 0.3, face);
        carver.faces.face([spine[0], edge[0], edge[1], spine[1]], out, SHINE[carver.camp]);
        carver.faces.face([spine[1], edge[1], spine[2]], out, SHINE[carver.camp]);
      }
    }
  }
}

// A disc less a smaller one set aside, tilted so that its horns point up (as in the kit), with two ridges along it.
function moon(carver: Carver, cy: number) {
  const [big, small, aside, tilt] = [1.75, 1.42, 0.72, (50 * Math.PI) / 180];
  const cross = (big * big - small * small + aside * aside) / (2 * aside);
  const horn = Math.sqrt(big * big - cross * cross);
  const [outFrom, inFrom] = [Math.atan2(horn, cross), Math.atan2(horn, cross - aside)];
  // From the outer edge to the inner one: how thick it is, thinner towards the horns.
  const profile: Step[] = [[0, 0], [0.05, 0.17], [0.16, 0.3], [0.24, 0.21], [0.5, 0.26], [0.76, 0.21], [0.84, 0.3], [0.95, 0.17], [1, 0]];
  const steps = 36;
  for (const face of [1, -1]) {
    const at = (i: number, [across, thick]: Step) => {
      const t = i / steps;
      const [oa, ia] = [outFrom + (2 * Math.PI - 2 * outFrom) * t, inFrom + (2 * Math.PI - 2 * inFrom) * t];
      const x = Math.cos(oa) * big * (1 - across) + (aside + Math.cos(ia) * small) * across;
      const y = Math.sin(oa) * big * (1 - across) + Math.sin(ia) * small * across;
      const taper = Math.min(1, 3.2 * Math.min(t, 1 - t) + 0.12);
      // (The kit looks at it from the other side: x turned round.)
      return onStatue(carver, cy, -(x * Math.cos(tilt) - y * Math.sin(tilt)), x * Math.sin(tilt) + y * Math.cos(tilt), thick * taper * face);
    };
    for (let i = 0; i < steps; i++) {
      for (let k = 0; k + 1 < profile.length; k++) carver.faces.face([at(i, profile[k]), at(i + 1, profile[k]), at(i + 1, profile[k + 1]), at(i, profile[k + 1])], v3(0, 0, face), SHINE[carver.camp]);
    }
  }
}
