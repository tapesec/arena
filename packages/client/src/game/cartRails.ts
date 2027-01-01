import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import type { Scene } from "@babylonjs/core/scene";
import type { HeightAt } from "./fxBits";

// The rails of the Builder's minecart (the designer, 2027-01-01): they come out of the sand under its wheels and up to a
// metre ahead of them, piece after piece as it goes, and sink again once it has passed. A piece: two lengths of iron on a
// sleeper of wood.

// How high the wheels run (m).
export const RAIL_TOP = 0.13;
const PIECE = 0.5;
// Off its line by more than this (m), a new one is laid: as he still glides to where he casts it, as it slides along a wall.
const OFF = { waits: 0.06, rolls: 0.3 };
// From the middle of the cart: its back wheels; a metre ahead of its nose, where they are fully out; where they start to
// come out.
const REACH = { behind: 0.75, ahead: 1.9, begins: 2.6 };
const GAUGE = 0.42;
const STAYS = 0.9;
const SINK = 0.45;
const DEPTH = 0.3;

interface Piece {
  iron: InstancedMesh;
  wood: InstancedMesh;
  x: number;
  y: number;
  z: number;
  // How far out of the sand (0 to 1).
  out: number;
  // Seconds since the cart left it (below 0: still on it).
  left: number;
  // Each a little askew.
  turn: number;
  way: number;
}

// The line of one ride. It keeps its pieces until all have sunk.
export class CartRails {
  private pieces: Piece[] = [];
  private from: Vector3 | null = null;
  private laid = 0;
  private facing = 0;
  ended = false;

  constructor(private stock: RailStock, private heightAt: HeightAt) {}

  // Where the cart is, the way it goes, and how far out of the sand it is itself (0 to 1), whether it
  // rolls, and whether nothing stops it on the way there. Gives the spot of each piece that has just come out.
  ride(at: Vector3, facing: number, out: number, rolls: boolean, open: (to: Vector3) => boolean): Vector3[] {
    const aside = this.from ? (at.x - this.from.x) * Math.cos(this.facing) - (at.z - this.from.z) * Math.sin(this.facing) : 0;
    // (It turned before it left: a new line.)
    if (!this.from || Math.abs(aside) > (rolls ? OFF.rolls : OFF.waits) || Math.abs(Math.atan2(Math.sin(facing - this.facing), Math.cos(facing - this.facing))) > 0.05) {
      for (const piece of this.pieces) piece.left = Math.max(piece.left, STAYS);
      this.from = at.clone();
      this.facing = facing;
      this.laid = Math.round(-REACH.behind / PIECE);
    }
    const [fx, fz] = [Math.sin(facing), Math.cos(facing)];
    const gone = (at.x - this.from.x) * fx + (at.z - this.from.z) * fz;
    const fresh: Vector3[] = [];
    while ((this.laid + 0.5) * PIECE <= gone + REACH.begins) {
      const along = this.laid * PIECE;
      const [x, z] = [this.from.x + fx * along, this.from.z + fz * along];
      if (along > gone && !open(new Vector3(x, at.y, z))) break;
      this.laid++;
      const [iron, wood] = this.stock.take();
      const turn = Math.sin(this.laid * 12.9) * 0.07;
      const y = this.heightAt(x, z);
      this.pieces.push({ iron, wood, x, y, z, out: 0, left: -1, turn, way: facing });
      fresh.push(new Vector3(x, y, z));
    }
    for (const piece of this.pieces) {
      if (piece.left >= 0) continue;
      const ahead = (piece.x - at.x) * fx + (piece.z - at.z) * fz;
      piece.out = Math.max(piece.out, out * Math.min(1, Math.max(0, (REACH.begins - ahead) / (REACH.begins - REACH.ahead))));
      if (ahead < -REACH.behind - 0.3) piece.left = 0;
    }
    return fresh;
  }

  // The cart is gone or lies there: all of them go in turn.
  end() {
    this.ended = true;
    for (const piece of this.pieces) piece.left = Math.max(piece.left, 0);
  }

  // False once nothing is left of it.
  update(dt: number): boolean {
    this.pieces = this.pieces.filter((piece) => {
      if (piece.left >= 0) piece.left += dt;
      const sunk = Math.max(0, (piece.left - STAYS) / SINK);
      if (sunk >= 1) {
        this.stock.give(piece.iron, piece.wood);
        return false;
      }
      // It springs out, a little too high, then settles.
      const t = piece.out - 1;
      const up = 1 + 2.7 * t * t * t + 1.7 * t * t;
      const y = piece.y - DEPTH * (1 - up) - DEPTH * sunk * sunk;
      piece.iron.position.set(piece.x, y, piece.z);
      piece.iron.rotation.y = piece.way;
      piece.wood.position.set(piece.x, y, piece.z);
      piece.wood.rotation.y = piece.iron.rotation.y + piece.turn;
      return true;
    });
    return this.pieces.length > 0 || !this.ended;
  }

  dispose() {
    for (const { iron, wood } of this.pieces) this.stock.give(iron, wood);
    this.pieces = [];
  }
}

// The pieces themselves, drawn as instances and used again from one ride to the next.
export class RailStock {
  private bases: [Mesh, Mesh] | null = null;
  private readonly free: [InstancedMesh, InstancedMesh][] = [];

  constructor(private scene: Scene) {}

  take(): [InstancedMesh, InstancedMesh] {
    const kept = this.free.pop();
    if (kept) {
      for (const mesh of kept) mesh.setEnabled(true);
      return kept;
    }
    const [iron, wood] = (this.bases ??= this.build());
    const pair: [InstancedMesh, InstancedMesh] = [iron.createInstance("cart-rail"), wood.createInstance("cart-sleeper")];
    for (const mesh of pair) mesh.isPickable = false;
    return pair;
  }

  give(iron: InstancedMesh, wood: InstancedMesh) {
    iron.setEnabled(false);
    wood.setEnabled(false);
    this.free.push([iron, wood]);
  }

  private build(): [Mesh, Mesh] {
    const flat = (name: string, color: Color3, shine: number) => {
      const material = new StandardMaterial(name, this.scene);
      material.diffuseColor = color;
      material.emissiveColor = color.scale(0.22);
      material.specularColor = new Color3(shine, shine, shine);
      return material;
    };
    // (A hair longer than a piece: no gap between two.)
    const bar = (side: number, width: number, height: number, y: number) => {
      const box = CreateBox("rail", { width, height, depth: PIECE + 0.01 }, this.scene);
      box.position.set(side * GAUGE, y, 0);
      return box;
    };
    const bars = [-1, 1].flatMap((side) => [bar(side, 0.07, 0.05, RAIL_TOP - 0.025), bar(side, 0.12, 0.03, RAIL_TOP - 0.065)]);
    const iron = Mesh.MergeMeshes(bars, true)!;
    iron.name = "cart-rails";
    iron.material = flat("cart-rail-iron", new Color3(0.42, 0.45, 0.52), 0.5);
    const wood = CreateBox("cart-sleepers", { width: 1.24, height: 0.07, depth: 0.2 }, this.scene);
    wood.position.y = RAIL_TOP - 0.1;
    wood.bakeCurrentTransformIntoVertices();
    wood.material = flat("cart-rail-wood", new Color3(0.4, 0.23, 0.12), 0);
    for (const mesh of [iron, wood]) {
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.isVisible = false;
    }
    return [iron, wood];
  }

  dispose() {
    for (const mesh of this.bases ?? []) mesh.dispose(false, true);
    this.bases = null;
    this.free.length = 0;
  }
}
