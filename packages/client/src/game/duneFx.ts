import type { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { getAbility } from "@arena/shared";
import type { BeadFx } from "./beadFx";
import { campPalette, type BoltFx } from "./boltFx";
import { Bits, GroundHits, Later, Puffs, chestOf, effectOf, type CraftActor, type Cues, type HeightAt } from "./fxBits";
import type { FxMarks } from "./fxMarks";
import { SPARK } from "./soulSprites";
import type { SpellLight } from "./spellLights";
import { SpriteLayer } from "./spriteLayer";

// More for Zahra, the Mirage (2027-01-01): the sand, the heat and the glass of her desert.
//
// - Mirage: she goes up in sand and light; her own side sees her through, a few grains of gold around her;
// - Stunning Bead: one big bead, that lights up as it turns above her, flashes before it leaves, and bursts in stars;
// - Veil Leap: her veils draw two long ribbons where she was;
// - Ricochet: the same bead all along, from body to body;
// - Sand Tornado: a funnel of flat sands that sways as it goes, debris in its wind, its reach swept on the ground.

export const DUNE_SPELLS = new Set(["vanish", "stunBead", "veilLeap", "ricochet", "ricochetBounce", "sandTornado"]);
const GOLD = new Color3(1, 0.78, 0.34);
const SAND = new Color3(0.86, 0.56, 0.33);
const GLASS = "tireur";
const AMBER = "ambre";
const LEAP_TIME = getAbility("veilLeap")?.effects.reduce((t, e) => (e.type === "backLeap" ? e.airTime : t), 0.5) ?? 0.5;
const TORNADO = { height: 5.4, grows: 0.45, leaves: 0.6, track: "jeu:tornade" };
const ENEMY = Color3.FromHexString("#ff5a52");

export interface TornadoShown {
  x: number;
  z: number;
  radius: number;
  duration: number;
  team: number;
}

// The funnel: narrow at its foot, wide open at its top, swaying like a snake.
Effect.ShadersStore.sandFunnelVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
uniform float wide;
uniform float open;
varying vec2 vUV;
varying float vUp;
void main() {
  float up = position.y + 0.5;
  float r = mix(0.28, 1.0, pow(up, 1.35)) * wide * open;
  vec3 p = vec3(position.x * 2.0 * r, up * ${TORNADO.height.toFixed(1)} * open, position.z * 2.0 * r);
  p.x += sin(up * 4.2 - time * 3.1) * 0.34 * up;
  p.z += cos(up * 3.6 - time * 2.6) * 0.34 * up;
  vUV = uv;
  vUp = up;
  gl_Position = viewProjection * world * vec4(p, 1.0);
}`;
Effect.ShadersStore.sandFunnelFragmentShader = `
precision highp float;
varying vec2 vUV;
varying float vUp;
uniform float time;
uniform float alpha;
uniform float side;
void main() {
  float turn = vUV.x * 6.2831853;
  // Ribbons of sand that wind up around it, each at its own pace.
  float a = sin(turn * 2.0 + vUp * 9.0 + time * 9.0 + side);
  float b = sin(turn * 3.0 + vUp * 17.0 + time * 13.0 + 1.7 * side);
  float c = sin(turn * 1.0 + vUp * 31.0 + time * 7.0);
  float band = 0.5 * a + 0.32 * b + 0.18 * c;
  float torn = smoothstep(-0.55, -0.3, band) * smoothstep(1.0, 0.72, vUp + 0.16 * b) * smoothstep(0.0, 0.05, vUp);
  vec3 tone = vec3(0.42, 0.22, 0.11);
  tone = mix(tone, vec3(0.66, 0.38, 0.18), step(-0.18, band));
  tone = mix(tone, vec3(0.84, 0.55, 0.28), step(0.2, band));
  tone = mix(tone, vec3(1.0, 0.82, 0.52), step(0.62, band));
  float solid = mix(0.68, 0.92, step(-0.18, band));
  gl_FragColor = vec4(tone, torn * solid * alpha);
}`;
// What it sweeps on the ground: a clear line where it ends (hurts: who it is against), arms of sand turning inside.
Effect.ShadersStore.sandSweepVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec2 vUV;
void main() {
  vUV = uv * 2.0 - 1.0;
  gl_Position = viewProjection * world * vec4(position, 1.0);
}`;
Effect.ShadersStore.sandSweepFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 rim;
uniform float time;
uniform float alpha;
void main() {
  float r = length(vUV);
  if (r > 1.0) discard;
  float turn = atan(vUV.y, vUV.x);
  float arm = sin(turn * 4.0 + r * 9.0 + time * 8.0) + 0.5 * sin(turn * 7.0 - r * 6.0 + time * 11.0);
  float sand = smoothstep(0.15, 0.4, arm) * smoothstep(1.0, 0.8, r) * 0.5;
  float line = smoothstep(0.93, 0.95, r) * (1.0 - smoothstep(0.98, 1.0, r));
  vec3 tone = mix(vec3(0.95, 0.76, 0.45), rim, line);
  gl_FragColor = vec4(tone, max(sand, line * 0.85) * alpha);
}`;

interface Tornado {
  root: TransformNode;
  meshes: Mesh[];
  materials: ShaderMaterial[];
  // Where the server has it now.
  to: { x: number; z: number };
  radius: number;
  age: number;
  gone: number;
  noise: { stop(): void } | null;
  dust: number;
  // Raised once out of sight, under the ground: its shaders are compiled before its first use.
  hidden?: boolean;
}

// The bead in her sling (without one, her hand).
const cupOf = (actor: CraftActor) => actor.character?.sling?.cup(new Vector3()) ?? actor.handPosition(new Vector3());

export class DuneFx {
  sounds: Cues = null;
  private readonly sprites: SpriteLayer;
  private readonly sand: Puffs;
  private readonly bits = new Bits(140);
  private readonly later = new Later();
  private readonly hits: GroundHits;
  private readonly tornadoes = new Map<string, Tornado>();
  private readonly hidden = new Map<string, CraftActor>();
  private readonly seen = new Set<string>();
  private flashes: { at: Vector3; age: number }[] = [];
  private time = 0;

  constructor(private scene: Scene, private bolts: BoltFx, private beads: BeadFx, marks: FxMarks, billows: RawTexture, private heightAt: HeightAt) {
    this.sprites = new SpriteLayer(scene, "fx-dune", "soulSprite", GOLD, 220);
    this.sand = new Puffs(scene, "dune-sand", SAND, billows, 130);
    this.hits = new GroundHits(scene, marks, heightAt);
    this.tornadoes.set("warm", Object.assign(this.raise({ x: 0, z: 0, radius: 0.1, duration: 0, team: 0 }, 0), { hidden: true, gone: 0 }));
  }

  // The tornadoes of the match, as the server moves them.
  sync(shown: Map<string, TornadoShown> | undefined, team: number) {
    shown?.forEach((tornado, id) => {
      const known = this.tornadoes.get(id);
      if (known) {
        known.to.x = tornado.x;
        known.to.z = tornado.z;
      } else this.tornadoes.set(id, this.raise(tornado, team));
    });
    for (const [id, tornado] of this.tornadoes) {
      if (tornado.gone >= 0 || shown?.has(id)) continue;
      tornado.gone = 0;
      tornado.noise?.stop();
      tornado.noise = null;
    }
  }

  private raise({ x, z, radius, team }: TornadoShown, ours: number): Tornado {
    const root = new TransformNode("sand-tornado", this.scene);
    root.position.set(x, this.heightAt(x, z), z);
    const materials: ShaderMaterial[] = [];
    const material = (name: string, uniforms: string[], lift = 0) => {
      const made = new ShaderMaterial(`fx-${name}`, this.scene, name, { attributes: ["position", "uv"], uniforms: ["world", "viewProjection", "time", "alpha", ...uniforms], needAlphaBlending: true });
      made.backFaceCulling = false;
      made.disableDepthWrite = true;
      made.zOffset = lift;
      materials.push(made);
      return made;
    };
    const meshes: Mesh[] = [];
    for (const [i, wide] of [0.78, 0.5].entries()) {
      const mesh = CreateCylinder("fx-sand-funnel", { height: 1, diameter: 1, tessellation: 26, subdivisions: 16, cap: 0 }, this.scene);
      const own = material("sandFunnel", ["wide", "open", "side"]);
      own.setFloat("wide", radius * wide);
      own.setFloat("side", i * 2.1);
      mesh.material = own;
      meshes.push(mesh);
    }
    const ground = CreateGround("fx-sand-sweep", { width: radius * 2, height: radius * 2 }, this.scene);
    ground.position.y = 0.06;
    const sweep = material("sandSweep", ["rim"], -2);
    sweep.setColor3("rim", team === ours ? GOLD : ENEMY);
    ground.material = sweep;
    meshes.push(ground);
    for (const mesh of meshes) {
      mesh.parent = root;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
    }
    const noise = this.sounds?.({ track: TORNADO.track, volume: 0.8 }, root.position) ?? null;
    this.sand.roll(root.position.add(new Vector3(0, 0.3, 0)), 10, radius * 0.7, 0.9, 1.4);
    return { root, meshes, materials, to: { x, z }, radius, age: 0, gone: -1, noise, dust: 0 };
  }

  onAbility(abilityId: string, caster: CraftActor | undefined, target: CraftActor | undefined) {
    if (!caster || !DUNE_SPELLS.has(abilityId)) return;
    const hand = () => (caster.root.isDisposed() || !caster.isAlive ? null : caster.handPosition(new Vector3()));
    switch (abilityId) {
      case "vanish":
        this.scatter(caster);
        break;
      case "stunBead":
        if (!target) return;
        this.beads.looses(caster.sessionId, 0.1);
        this.beads.single(() => (hand() ? cupOf(caster) : null), target.root, caster.sessionId, { release: 0.1, scale: 1.7, size: 1.9 });
        break;
      case "ricochet":
        if (!target) return;
        this.beads.single(hand, target.root, caster.sessionId, { release: getAbility("ricochet")?.bolt?.release ?? 0.4, scale: 1.1, size: 1.35, whirls: true });
        break;
      case "ricochetBounce": {
        // (From one body to the next: no hand throws it.)
        if (!target) return;
        const from = chestOf(caster);
        this.beads.single(() => from, target.root, caster.sessionId, { release: 0, scale: 1, size: 1.25 });
        this.sounds?.({ sound: "bille", rate: 1.2, volume: 0.9 }, from);
        break;
      }
      case "veilLeap": {
        const palette = campPalette(GLASS, caster.camp);
        const from = chestOf(caster);
        const ground = caster.root.getAbsolutePosition().clone();
        this.sand.roll(ground.add(new Vector3(0, 0.25, 0)), 9, 1, 0.7, 1);
        for (const [side, high, name] of [[0.3, 0.3, palette], [-0.3, -0.15, AMBER]] as const) {
          const ends = () => (caster.root.isDisposed() ? null : chestOf(caster).addInPlaceFromFloats(0, high, 0));
          this.bolts.streak(name, from.add(new Vector3(side, high, 0)), from, LEAP_TIME, { width: 0.5, tail: 1, hold: 0.05, fade: 0.35, follow: ends, wave: { width: 0.22, step: 2.2, speed: 11 } });
        }
        this.later.in(LEAP_TIME, () => {
          if (!caster.root.isDisposed() && !caster.unseen) this.sand.roll(caster.root.getAbsolutePosition().add(new Vector3(0, 0.2, 0)), 7, 0.8, 0.6, 0.8);
        });
        break;
      }
    }
  }

  // She is no longer there, or there again: sand and light, where she stood.
  private scatter(actor: CraftActor) {
    const at = actor.root.getAbsolutePosition().clone();
    for (let i = 0; i < 16; i++) {
      const angle = i * 2.4;
      const y = (i / 16) * 1.9;
      const way = new Vector3(Math.sin(angle) * 1.6, 1.2, Math.cos(angle) * 1.6);
      this.sand.add(at.add(new Vector3(Math.sin(angle) * 0.25, y, Math.cos(angle) * 0.25)), way, 0.8 + 0.4 * Math.random(), 0.45, 1.2, 0.75, 2.4);
    }
    this.bits.burst(SPARK, at.add(new Vector3(0, 1, 0)), 22, 4.5, 0.9, 0.26, { heat: 0.5, gravity: 2 });
    this.flashes.push({ at: at.add(new Vector3(0, 1, 0)), age: 0 });
  }

  update(dt: number, actors: Iterable<CraftActor>) {
    this.time += dt;
    this.later.update(dt);
    this.hits.update(dt);
    this.sprites.begin();
    this.seen.clear();
    for (const actor of actors) {
      const { castAbility, castElapsed, castDuration, castSeq = 0 } = actor.state;
      if (castAbility === "stunBead" && castDuration > 0 && actor.isAlive && !actor.unseen && actor.character?.sling) {
        const flashes = this.beads.charge(actor.sessionId, castSeq, actor.root, (out) => actor.character?.sling?.cup(out) ?? null, castElapsed, castDuration);
        if (flashes) this.sounds?.({ sound: "bille", rate: 1.5, volume: 1.1 }, cupOf(actor));
      }
      if (!actor.isAlive || !effectOf(actor, "vanished")) continue;
      this.seen.add(actor.sessionId);
      this.hidden.set(actor.sessionId, actor);
      if (actor.unseen) continue;
      const at = actor.root.getAbsolutePosition();
      for (let i = 0; i < 9; i++) {
        const t = (this.time * 0.6 + i / 9) % 1;
        const angle = i * 2.4 + this.time * 2.2;
        this.sprites.facing(SPARK, at.x + Math.sin(angle) * 0.62, at.y + 0.1 + 1.9 * t, at.z + Math.cos(angle) * 0.62, 0.2, 0.2, angle, Math.sin(Math.PI * t), 0.5, i);
      }
    }
    for (const [id, actor] of this.hidden) {
      if (this.seen.has(id)) continue;
      this.hidden.delete(id);
      if (!actor.root.isDisposed() && actor.isAlive) this.scatter(actor);
    }
    for (const [id, tornado] of this.tornadoes) this.spin(id, tornado, dt);
    for (const flash of this.flashes) flash.age += dt;
    this.flashes = this.flashes.filter((flash) => flash.age < 0.4);
    this.bits.draw(dt, this.sprites);
    this.sprites.flush(this.time);
    this.sand.update(dt);
  }

  private spin(id: string, tornado: Tornado, dt: number) {
    tornado.age += dt;
    if (tornado.gone >= 0) tornado.gone += dt;
    if (tornado.gone >= TORNADO.leaves) return this.still(id, tornado);
    const { root, radius } = tornado;
    const k = 1 - Math.exp(-12 * dt);
    root.position.x += (tornado.to.x - root.position.x) * k;
    root.position.z += (tornado.to.z - root.position.z) * k;
    root.position.y = tornado.hidden ? -60 : this.heightAt(root.position.x, root.position.z);
    const grown = Math.min(1, tornado.age / TORNADO.grows);
    const left = tornado.gone < 0 ? 1 : 1 - tornado.gone / TORNADO.leaves;
    for (const material of tornado.materials) {
      material.setFloat("time", tornado.age);
      material.setFloat("alpha", left * grown);
      material.setFloat("open", 0.25 + 0.75 * (1 - (1 - grown) * (1 - grown)) * (0.5 + 0.5 * left));
    }
    if (tornado.hidden) return;
    // What it has torn off the ground, flying round and round.
    for (let i = 0; i < 16; i++) {
      const up = (i * 0.618 + tornado.age * 0.22) % 1;
      const angle = i * 2.4 - tornado.age * (7 - 3 * up);
      const far = radius * (0.35 + 0.65 * up) * (0.85 + 0.15 * Math.sin(i * 5));
      const size = 0.16 + 0.12 * ((i * 0.377) % 1);
      this.sprites.facing(SPARK, root.position.x + Math.sin(angle) * far, root.position.y + 0.2 + up * 4.2, root.position.z + Math.cos(angle) * far, size, size, angle * 2, left * grown * Math.sin(Math.PI * up), 0.1, i);
    }
    if (tornado.gone >= 0) return;
    tornado.dust += dt * 22;
    while (tornado.dust >= 1) {
      tornado.dust--;
      const angle = Math.random() * Math.PI * 2;
      const far = radius * (0.35 + 0.6 * Math.random());
      const at = root.position.add(new Vector3(Math.sin(angle) * far, 0.25, Math.cos(angle) * far));
      this.sand.add(at, new Vector3(-Math.cos(angle) * 4.5, 0.7, Math.sin(angle) * 4.5), 0.75, 0.5, 1.2, 0.5, 1.6);
    }
  }

  private still(id: string, tornado: Tornado) {
    tornado.noise?.stop();
    for (const mesh of tornado.meshes) mesh.dispose();
    for (const material of tornado.materials) material.dispose();
    tornado.root.dispose();
    this.tornadoes.delete(id);
  }

  lights(out: SpellLight[]) {
    this.hits.lights(out);
    for (const { root, radius, gone, hidden } of this.tornadoes.values()) if (!hidden) out.push({ x: root.position.x, y: root.position.y + 1.4, z: root.position.z, radius: radius + 2, intensity: 0.25 * (gone < 0 ? 1 : 1 - gone / TORNADO.leaves), color: GOLD });
    for (const { at, age } of this.flashes) out.push({ x: at.x, y: at.y, z: at.z, radius: 4.5, intensity: 1.1 * (1 - age / 0.4), color: GOLD });
  }

  clear() {
    this.later.clear();
    this.hits.clear();
    this.bits.clear();
    this.sand.clear();
    this.sprites.clear();
    this.hidden.clear();
    this.flashes = [];
    for (const [id, tornado] of this.tornadoes) this.still(id, tornado);
  }

  dispose() {
    this.clear();
    this.sand.dispose();
    this.sprites.dispose();
  }
}
