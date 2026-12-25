// Spectators of a sky arena: civilians of the two camps in the stands, seated by small groups of one people. The camera
// of a match never turns, so they are painted from its angle (scripts/pack-spectators.mjs) instead of modelled: two
// poses each, calm and cheering, brought to life by swaying and jumping. The whole crowd is one mesh of two triangles
// each and one draw call.
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Constants } from "@babylonjs/core/Engines/constants";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import type { MapObject } from "@arena/shared";
import atlasFile from "./game/spectatorAtlas.json";
import { storyPlaces } from "./game/arenaStories";
import { PEOPLES, seatCrowd, type Placed } from "./spectatorSeats";

const PICTURE_URL = new URL("./game/spectators.webp", import.meta.url).href;
const GLOW_URL = new URL("./game/spectatorsGlow.webp", import.meta.url).href;

interface Pose {
  u: number;
  v: number;
  du: number;
  dv: number;
  width: number;
  height: number;
  foot: number;
}
const ATLAS = atlasFile as Record<string, Pose[]>;

// Share of its height below the edge of the seat (the legs), and how far in front of it the picture stands (m).
const LEGS = 0.4;
const FORWARD = 0.12;
// Drawn larger than life and lighter than the stands around them (duller than the sand all the same, see STANDS in
// game/halfLight.ts), so that each people is recognized from the camera of a match.
const SIZE = 1.28;
const LIGHT = 1.45;
// The people of Dusk are dark on dark stone: lighter still.
const DUSK_LIGHT = 1.4;
// Share of a camp that reacts when a fighter falls: the camp that struck, and the other.
const WINNERS = 0.9;
const LOSERS = 0.12;
// Light of the skins and eyes of Dusk: by day, added at full night, and added while its stands cheer.
const GLOW = 0.4;
const GLOW_NIGHT = 0.6;
const GLOW_CHEER = 1;

interface Spectator extends Placed {
  poses: Pose[];
  // Its own rhythm: phase (0-1), size and shade.
  phase: number;
  size: number;
  shade: number;
  // Time before it cheers (s, negative: not asked to), and time it still cheers (s).
  react: number;
  cheering: number;
  // Time before it next cheers by itself (s).
  idle: number;
  // What its corners of the picture show: pose and side (-1: nothing written yet).
  drawn: number;
}

// Small deterministic generator: the same spectators at the same places on every load.
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

export class Spectators {
  private crowd: Spectator[];
  private mesh: Mesh;
  private material: PBRMaterial;
  private positions: Float32Array;
  private uvs: Float32Array;
  private time = 0;
  private excitement = 0;

  constructor(scene: Scene, objects: Iterable<MapObject>) {
    const rand = random(7);
    this.crowd = seatCrowd(objects, PEOPLES, rand, storyPlaces()).map((placed) => ({
      ...placed,
      poses: ATLAS[placed.character],
      phase: rand(),
      size: SIZE * (0.94 + rand() * 0.12),
      shade: (0.88 + rand() * 0.12) * (placed.seat.camp === 1 ? DUSK_LIGHT : 1),
      react: -1,
      cheering: 0,
      idle: 4 + rand() * 40,
      drawn: -1,
    }));
    const picture = new Texture(PICTURE_URL, scene, false, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
    picture.wrapU = picture.wrapV = Texture.CLAMP_ADDRESSMODE;
    picture.hasAlpha = true;
    const glow = new Texture(GLOW_URL, scene, false, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
    glow.wrapU = glow.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.material = new PBRMaterial("arena-spectators", scene);
    this.material.albedoTexture = picture;
    this.material.useAlphaFromAlbedoTexture = true;
    this.material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    this.material.alphaCutOff = 0.5;
    this.material.emissiveTexture = glow;
    this.material.albedoColor.set(LIGHT, LIGHT, LIGHT);
    this.material.metallic = 0;
    this.material.roughness = 1;
    this.material.backFaceCulling = false;

    const count = this.crowd.length;
    this.positions = new Float32Array(count * 12);
    this.uvs = new Float32Array(count * 8);
    const data = new VertexData();
    data.positions = this.positions;
    data.uvs = this.uvs;
    data.indices = this.crowd.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
    // Lit as what faces the sky, all alike: their own light and shade are painted.
    data.normals = this.crowd.flatMap(() => [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
    data.colors = this.crowd.flatMap(({ shade }) => [0, 1, 2, 3].flatMap(() => [shade, shade, shade, 1]));
    this.mesh = new Mesh("arena-spectators", scene);
    data.applyToMesh(this.mesh, true);
    this.mesh.material = this.material;
    this.mesh.hasVertexAlpha = false;
    this.mesh.isPickable = false;
    // Its corners move at every frame: no bounds to keep up to date, the stands are nearly always in view.
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    this.update(0);
  }

  // A fighter fell: the camp that struck (0 Dawn, 1 Dusk) leaps to its feet, hardly anyone in the other. Without a camp,
  // both do.
  cheer(camp?: number) {
    for (const spectator of this.crowd) {
      const share = camp === undefined || spectator.seat.camp === camp ? WINNERS : LOSERS;
      if (Math.random() < share) spectator.react = Math.random() * 0.6;
    }
  }

  // night: darkness of the half of Dusk (0-1).
  update(dt: number, night = 0) {
    this.time += dt;
    const camera = this.mesh.getScene().activeCamera;
    if (!camera) return;
    // Axes of the view: each picture stands square to it. (The picture is seen as painted in a match; from elsewhere, in
    // the opening of the gates or the editor, it turns to the camera.)
    const m = camera.getWorldMatrix().m;
    const flat = Math.hypot(m[8], m[10]);
    let loud = 0;
    let dusk = 0;
    let turned = false;
    for (let i = 0; i < this.crowd.length; i++) {
      const spectator = this.crowd[i];
      const { seat, poses, phase, size } = spectator;
      if (spectator.react >= 0) {
        spectator.react -= dt;
        if (spectator.react < 0) spectator.cheering = 2.2 + Math.random() * 2.4;
      } else if (spectator.cheering > 0) spectator.cheering -= dt;
      else {
        spectator.idle -= dt;
        if (spectator.idle < 0) {
          spectator.idle = 20 + Math.random() * 50;
          spectator.cheering = 0.8 + Math.random();
        }
      }
      const cheers = spectator.cheering > 0;
      if (seat.camp === 1) {
        dusk++;
        if (cheers) loud++;
      }
      const lookX = Math.sin(seat.facing);
      const lookZ = Math.cos(seat.facing);
      // Seen from behind (the near stands of a match), there is nothing painted to show: left out.
      const shown = flat < 0.2 || lookX * m[8] + lookZ * m[10] < 0;
      const p = i * 12;
      if (!shown) {
        this.positions.fill(0, p, p + 12);
        continue;
      }
      const pose = poses[cheers ? 1 : 0];
      const beat = this.time * (cheers ? 7.5 + phase * 2.5 : 1.1 + phase * 0.6) + phase * 40;
      const jump = cheers ? Math.abs(Math.sin(beat)) * 0.2 : 0;
      const stretch = cheers ? 1 + 0.05 * Math.sin(beat * 2) : 1 + 0.012 * Math.sin(beat);
      const lean = (cheers ? 0.07 : 0.025) * Math.sin(beat * 0.5);
      // Turned to the sand: the people of Dawn are painted looking right, those of Dusk looking left.
      const side = lookX * m[0] + lookZ * m[2];
      const flip = Math.abs(side) > 0.15 && side > 0 === (seat.camp === 1);
      const foot = flip ? 1 - pose.foot : pose.foot;
      const left = -foot * pose.width * size;
      const right = (1 - foot) * pose.width * size;
      const bottom = -LEGS * poses[0].height * size + jump;
      const top = bottom + pose.height * size * stretch;
      const x = seat.x + lookX * FORWARD;
      const z = seat.z + lookZ * FORWARD;
      // Bottom left, bottom right, top right, top left.
      for (let k = 0; k < 4; k++) {
        const across = (k === 0 || k === 3 ? left : right) + (k > 1 ? lean : 0);
        const up = k > 1 ? top : bottom;
        this.positions[p + k * 3] = x + across * m[0] + up * m[4];
        this.positions[p + k * 3 + 1] = seat.seatY + across * m[1] + up * m[5];
        this.positions[p + k * 3 + 2] = z + across * m[2] + up * m[6];
      }
      const drawn = (cheers ? 2 : 0) + (flip ? 1 : 0);
      if (drawn === spectator.drawn) continue;
      spectator.drawn = drawn;
      turned = true;
      for (let k = 0; k < 4; k++) {
        this.uvs[i * 8 + k * 2] = pose.u + ((k === 0 || k === 3) === flip ? pose.du : 0);
        this.uvs[i * 8 + k * 2 + 1] = pose.v + (k > 1 ? 0 : pose.dv);
      }
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.positions);
    if (turned) this.mesh.updateVerticesData(VertexBuffer.UVKind, this.uvs);
    this.excitement += ((dusk ? loud / dusk : 0) - this.excitement) * (1 - Math.exp(-4 * dt));
    const light = GLOW + GLOW_NIGHT * night + GLOW_CHEER * this.excitement + 0.08 * Math.sin(this.time * 1.3);
    this.material.emissiveColor.set(light, light, light);
  }

  dispose() {
    this.mesh.dispose();
    this.material.dispose(false, true);
  }
}
