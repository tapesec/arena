// Spectators of a sky arena: civilians of the two camps in the stands, seated by small groups of one people. The camera
// of a match never turns, so they are painted from its angle (scripts/pack-spectators.mjs) instead of modelled: three
// attitudes each, all their own (calm, and two ways to cheer, most of them on their feet), brought to life by rising,
// jumping, swaying and clapping; those of the near stand, seen from behind, have two more. The whole crowd is one mesh of two triangles each and one draw call.
import { arenaPicture } from "./pictures";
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
import { PEOPLES, seatCrowd, watcherPlaces, type Placed } from "./spectatorSeats";

const PICTURE_URL = arenaPicture("spectators");
const GLOW_URL = arenaPicture("spectatorsGlow");

interface Pose {
  u: number;
  v: number;
  du: number;
  dv: number;
  width: number;
  height: number;
  foot: number;
  // 1: standing.
  up: number;
}
const ATLAS = atlasFile as Record<string, Pose[]>;

// Share of its height below the edge of the seat (the legs), and how far in front of it the picture stands (m).
const LEGS = 0.4;
const FORWARD = 0.12;
// Standing: in front of its seat, on the row below. Time to rise or sit down (s), and height at which the rise starts.
const FORWARD_UP = 0.35;
const RISE = 0.22;
const CROUCHED = 0.75;
// How much nearer to the camera than its place each picture is drawn (m), at the same spot of the screen: at the ends of
// the stands the picture crosses the row sat on, whose stone would hide half of the legs.
const NEARER = 0.9;
// Places in the list of poses of those seen from behind: calm, cheering. They sit a little back from the edge (m): only
// what shows above the seat is painted.
const BACK = 3;
const BACK_CHEER = 4;
const FORWARD_BACK = -0.3;
// Share of the cheers in the last of its poses, an attitude nobody else has; for many, the second is only both arms up.
const OWN_CHEER = 0.85;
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

// Ways to move while cheering.
enum Move {
  Jump,
  Sway,
  Beat,
}

interface Spectator extends Placed {
  poses: Pose[];
  // Its own rhythm: phase (0-1), size and shade.
  phase: number;
  size: number;
  shade: number;
  // Time before it cheers (s, negative: not asked to), and time it still cheers (s).
  react: number;
  cheering: number;
  // Pose shown from the front, how far it has risen from its seat (0-1), and its way of moving in this cheer.
  pose: number;
  raised: number;
  move: Move;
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
  // Seats of those who watch the match, in the order they are given (index in the crowd).
  private places: number[];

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
      pose: 0,
      raised: 0,
      move: Move.Jump,
      idle: 2 + rand() * 40,
      drawn: -1,
    }));
    this.places = watcherPlaces(this.crowd.map(({ seat }) => seat));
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

  // The crowd shows (its picture has come).
  get painted(): boolean {
    return !!this.material.albedoTexture?.isReady();
  }

  // Top of the head of the one in this place, as drawn now (it jumps, it stands up), or null without such a place.
  headOf(place: number): { x: number; y: number; z: number } | null {
    const index = this.places[place];
    return index === undefined ? null : this.topOf(index);
  }

  private topOf(index: number) {
    const at = (k: number) => (this.positions[index * 12 + 6 + k] + this.positions[index * 12 + 9 + k]) / 2;
    return { x: at(0), y: at(1), z: at(2) };
  }

  // Whoever sits nearest to this point gets up and throws: the top of their head, as drawn (null: nobody is seen there).
  throwFrom(x: number, z: number): { x: number; y: number; z: number } | null {
    let nearest = -1;
    let gap = 3;
    this.crowd.forEach(({ seat }, index) => {
      const away = Math.hypot(seat.x - x, seat.z - z) + seat.row * 0.5;
      if (away < gap) [nearest, gap] = [index, away];
    });
    if (nearest < 0) return null;
    this.start(this.crowd[nearest], 1.6);
    return this.topOf(nearest);
  }

  private start(spectator: Spectator, time: number) {
    spectator.cheering = time;
    spectator.pose = Math.random() < OWN_CHEER ? 2 : 1;
    spectator.move = Math.floor(Math.random() * 3);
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
        if (spectator.react < 0) this.start(spectator, 2.4 + Math.random() * 3);
      } else if (spectator.cheering > 0) {
        spectator.cheering -= dt;
        if (spectator.cheering <= 0) spectator.pose = 0;
      } else {
        spectator.idle -= dt;
        if (spectator.idle < 0) {
          // Between two feats, a few get up by themselves.
          spectator.idle = 20 + Math.random() * 45;
          this.start(spectator, 1.5 + Math.random() * 3);
        }
      }
      const cheers = spectator.cheering > 0;
      if (seat.camp === 1) {
        dusk++;
        if (cheers) loud++;
      }
      const lookX = Math.sin(seat.facing);
      const lookZ = Math.cos(seat.facing);
      // Seen from behind (the near stand of a match), those without such a picture are left out.
      const behind = flat >= 0.2 && lookX * m[8] + lookZ * m[10] >= 0;
      const p = i * 12;
      if (behind && !poses[BACK]) {
        this.positions.fill(0, p, p + 12);
        continue;
      }
      const shown = behind ? (cheers ? BACK_CHEER : BACK) : spectator.pose;
      const pose = poses[shown];
      spectator.raised = behind ? 0 : Math.min(1, Math.max(0, spectator.raised + (pose.up ? dt : -dt) / RISE));
      const raised = spectator.raised * spectator.raised * (3 - 2 * spectator.raised);
      const beat = this.time * (cheers ? 6.5 + phase * 3 : 1.1 + phase * 0.6) + phase * 40;
      let jump = 0;
      let stretch = 1 + 0.012 * Math.sin(beat);
      let lean = 0.025 * Math.sin(beat * 0.5);
      if (cheers) {
        // Those who stay seated hardly leave their seat.
        if (spectator.move === Move.Jump) jump = Math.abs(Math.sin(beat)) * (pose.up ? 0.22 * raised : 0.07);
        stretch = 1 + (spectator.move === Move.Beat ? 0.045 : 0.025) * Math.sin(beat * 2);
        lean = (spectator.move === Move.Sway ? 0.2 : 0.06) * Math.sin(beat * 0.5);
      }
      if (pose.up) stretch *= CROUCHED + (1 - CROUCHED) * raised;
      // Turned to the sand: the people of Dawn are painted looking right, those of Dusk looking left.
      const side = lookX * m[0] + lookZ * m[2];
      const flip = Math.abs(side) > 0.15 && side > 0 === (seat.camp === 1);
      const foot = flip ? 1 - pose.foot : pose.foot;
      const left = -foot * pose.width * size;
      const right = (1 - foot) * pose.width * size;
      const seated = behind ? 0 : -LEGS * poses[0].height * size;
      const bottom = seated + (seat.floorY - seat.seatY - seated) * raised + jump;
      const top = bottom + pose.height * size * stretch;
      const forward = behind ? FORWARD_BACK : FORWARD + (FORWARD_UP - FORWARD) * raised;
      const x = seat.x + lookX * forward;
      const z = seat.z + lookZ * forward;
      const nearer = NEARER / Math.max(NEARER * 2, Math.hypot(m[12] - x, m[13] - seat.seatY, m[14] - z));
      // Bottom left, bottom right, top right, top left.
      for (let k = 0; k < 4; k++) {
        const across = (k === 0 || k === 3 ? left : right) + (k > 1 ? lean : 0);
        const up = k > 1 ? top : bottom;
        const px = x + across * m[0] + up * m[4];
        const py = seat.seatY + across * m[1] + up * m[5];
        const pz = z + across * m[2] + up * m[6];
        this.positions[p + k * 3] = px + (m[12] - px) * nearer;
        this.positions[p + k * 3 + 1] = py + (m[13] - py) * nearer;
        this.positions[p + k * 3 + 2] = pz + (m[14] - pz) * nearer;
      }
      const drawn = shown * 2 + (flip ? 1 : 0);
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
