import type { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { getAbility, hasLineOfSight, minecartOf, terrainHeight, wallBlocks, wallHolds } from "@arena/shared";
import type { BoltFx } from "./boltFx";
import type { CharacterAssets, PlacedProp } from "./characterAssets";
import { CartRails, RAIL_TOP, RailStock } from "./cartRails";
import { Bits, Later, Puffs, GroundHits, chestOf, frontOf, type CraftActor, type Cues, type HeightAt } from "./fxBits";
import type { FxMarks } from "./fxMarks";
import { GroundCracks } from "./groundCracks";
import type { IceWallShown } from "./iceWallFx";
import { PICK_LANDS } from "./pickSwing";
import type { QuarrelFx } from "./powderFx";
import { SPARK } from "./soulSprites";
import type { SpellLight } from "./spellLights";
import { SpriteLayer } from "./spriteLayer";

// The heavy gear of Jabal, the Builder (2027-01-01), all of wood, iron and stone: nothing magic.
//
// - Ballista: it drops onto the sand in one piece, turns to its prey, kicks back at each shot; its bolts stay planted;
// - Heavy Blow: his pickaxe comes down and the stone splits under it;
// - Minecart: he stands in it, rails come out of the sand ahead of it, its wheels throw sparks; it crashes, nose down, and lies there a moment;
// - Cigar Puff: the smoke of his own cigar, out of his mouth, as wide and as far as it blinds;
// - Tremor: the ground cracks from his pickaxe, and again from the foot of each of his pillars.

// In public/models/ (made by scripts/build-siege-gear.py).
export const BALLISTA_FILE = "summons/ballista.glb";
export const MINECART_FILE = "summons/minecart.glb";
export const SIEGE_SPELLS = new Set(["ballista", "ballistaBolt", "heavyBlow", "minecart", "minecartCrash", "cigarPuff", "tremor"]);

const AMBER = new Color3(1, 0.62, 0.2);
const LIT = [1, 0.62, 0.2] as const;
const SMOKE = new Color3(0.72, 0.68, 0.66);
const PALETTE = "ambre";
const BALLISTA = { height: 1.55, drop: 0.28, recoil: 0.3, turn: 9, release: 0.2, nose: { y: 1.05, z: 0.95 } };
// How tall the cart is, and how high he stands in it (m).
const CART_HEIGHT = 1.05;
export const CART_FLOOR = 0.38 + RAIL_TOP;
const CART = { wheels: [[0.42, 0.5], [-0.42, 0.5], [0.42, -0.5], [-0.42, -0.5]], lies: 1.3, sinks: 0.5, sparks: 70 };
const CRASH_RADIUS = minecartOf(getAbility("minecart"))?.impact.radius ?? 3;
const PUFF = getAbility("cigarPuff");
const TREMOR_RADIUS = getAbility("tremor")?.radius ?? 5;
const RELAY = getAbility("tremor")?.effects.reduce((r, e) => (e.type === "pillarRelay" ? e.radius : r), 4) ?? 4;

// The ballista: it stands where he set it up, and turns to what it shoots at (the root of the unit).
export class BallistaModel {
  private readonly body: TransformNode;
  private model: PlacedProp | null = null;
  private cracks: GroundCracks | null = null;
  private time = 0;
  private shotAt = -Infinity;
  private alive = true;
  private disposed = false;
  private readonly nose = new Vector3();

  constructor(private scene: Scene, private root: TransformNode, private bolts: BoltFx, assets: CharacterAssets) {
    this.body = new TransformNode("ballista-body", scene);
    this.body.parent = root;
    void assets.prop(BALLISTA_FILE).then((prop) => {
      if (!prop || this.disposed || !this.alive) return;
      this.model = prop.place(this.body, BALLISTA.height);
    });
  }

  shoot() {
    this.shotAt = this.time + BALLISTA.release;
  }

  // Where its bolt leaves from.
  mouth(): Vector3 {
    const at = this.root.getAbsolutePosition();
    const facing = this.root.rotation.y;
    return this.nose.set(at.x + Math.sin(facing) * BALLISTA.nose.z, at.y + BALLISTA.nose.y, at.z + Math.cos(facing) * BALLISTA.nose.z);
  }

  update(dt: number, alive: boolean) {
    if (this.disposed) return;
    if (this.alive && !alive) this.fallApart();
    this.alive = alive;
    if (!alive) this.cracks?.leave();
    if (this.cracks?.update(dt) === false) {
      this.cracks.dispose();
      this.cracks = null;
    }
    if (!alive) return;
    const landed = this.time >= BALLISTA.drop;
    this.time += dt;
    if (!landed && this.time >= BALLISTA.drop) {
      const at = this.root.getAbsolutePosition();
      this.cracks = new GroundCracks(this.scene, at.x, at.z, 1.3, 6, terrainHeight);
      this.bolts.burst(PALETTE, at.add(new Vector3(0, 0.2, 0)), Vector3.Up(), 0.8);
    }
    // It falls from his arms, squashes a little as it lands, and settles.
    const fall = Math.min(1, this.time / BALLISTA.drop);
    const since = this.time - BALLISTA.drop;
    const squash = since > 0 ? 0.16 * Math.exp(-since * 9) * Math.cos(since * 22) : 0;
    const shot = this.time - this.shotAt;
    const kick = shot >= 0 && shot < BALLISTA.recoil ? Math.exp(-shot * 11) * (1 - shot / BALLISTA.recoil) : 0;
    this.body.position.set(0, 1.4 * (1 - fall * fall), -0.34 * kick);
    this.body.rotation.x = -0.13 * kick;
    this.body.scaling.set(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6);
  }

  private fallApart() {
    const at = this.root.getAbsolutePosition().add(new Vector3(0, 0.7, 0));
    this.bolts.burst(PALETTE, at, Vector3.Up(), 1.6);
    this.bolts.tonguesAt(PALETTE, at, Vector3.Up());
    this.model?.dispose();
    this.model = null;
  }

  dispose() {
    this.disposed = true;
    this.model?.dispose();
    this.cracks?.dispose();
    this.body.dispose();
  }
}

interface Cart {
  actor: CraftActor;
  root: TransformNode;
  model: PlacedProp | null;
  age: number;
  rolls: boolean;
  // Seconds since it stopped (below 0: still on its way).
  gone: number;
  crashed: boolean;
  noise: { stop(): void } | null;
  rails: CartRails;
  sparks: number;
}

export class SiegeFx {
  sounds: Cues = null;
  private readonly sprites: SpriteLayer;
  private readonly smoke: Puffs;
  private readonly bits = new Bits(150);
  private readonly later = new Later();
  private readonly hits: GroundHits;
  private readonly carts = new Map<string, Cart>();
  private readonly rails: RailStock;
  // The lines laid, those of the carts that are gone included.
  private lines: CartRails[] = [];
  private walls: Map<string, IceWallShown> | undefined;
  private puffs: { at: Vector3; age: number }[] = [];
  private time = 0;
  private disposed = false;

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    marks: FxMarks,
    private quarrels: QuarrelFx,
    private dust: (at: Vector3, towards: Vector3, puffs: number, scale: number) => void,
    billows: RawTexture,
    private heightAt: HeightAt,
  ) {
    this.sprites = new SpriteLayer(scene, "fx-siege", "soulSprite", AMBER, 180);
    this.smoke = new Puffs(scene, "cigar-cloud", SMOKE, billows, 120);
    this.hits = new GroundHits(scene, marks, heightAt);
    this.rails = new RailStock(scene);
  }

  // The game's own loader, for the minecart.
  assets: CharacterAssets | null = null;

  sync(walls: Map<string, IceWallShown> | undefined) {
    this.walls = walls;
  }

  onAbility(abilityId: string, caster: CraftActor | undefined, target: CraftActor | undefined) {
    if (!caster || !SIEGE_SPELLS.has(abilityId)) return;
    switch (abilityId) {
      case "ballistaBolt": {
        if (!target) return;
        caster.recoil();
        const nose = () => (caster.root.isDisposed() ? null : (caster.ballistaNose()?.clone() ?? null));
        this.quarrels.shoot(nose, target.root, caster.sessionId, BALLISTA.release, 0, getAbility("ballistaBolt")?.bolt?.speed, true);
        this.later.in(BALLISTA.release, () => {
          const from = nose();
          if (!from || target.root.isDisposed()) return;
          const to = frontOf(target, from);
          this.sounds?.({ sound: "balisteTire", volume: 0.9 }, from);
          this.bolts.streak(PALETTE, from, to, Vector3.Distance(from, to) / (getAbility("ballistaBolt")?.bolt?.speed ?? 40), { width: 0.34, tail: 0.5, fade: 0.14, follow: () => (target.root.isDisposed() ? null : frontOf(target, from)) });
          this.bits.burst(SPARK, from, 6, 3.5, 0.35, 0.16, { heat: 0.7 });
          this.dust(from, from.subtract(to).normalize(), 2, 0.6);
        });
        break;
      }
      case "heavyBlow":
        this.later.in(PICK_LANDS - 0.05, () => this.heavyBlow(caster, target && target !== caster ? target : null));
        break;
      case "tremor":
        this.later.in(PICK_LANDS - 0.05, () => this.tremor(caster));
        break;
      case "minecartCrash":
        this.crash(caster);
        break;
      case "cigarPuff":
        this.blow(caster);
        break;
    }
  }

  // A point this far in front of him, on the ground.
  private ahead(actor: CraftActor, far: number): Vector3 {
    const at = actor.root.getAbsolutePosition();
    const facing = actor.root.rotation.y;
    const [x, z] = [at.x + Math.sin(facing) * far, at.z + Math.cos(facing) * far];
    return new Vector3(x, this.heightAt(x, z), z);
  }

  private heavyBlow(caster: CraftActor, target: CraftActor | null) {
    if (caster.root.isDisposed() || !caster.isAlive) return;
    const at = target && !target.root.isDisposed() ? frontOf(target, chestOf(caster)) : this.ahead(caster, 1.3).addInPlaceFromFloats(0, 1.1, 0);
    const way = at.subtract(chestOf(caster));
    way.y = 0;
    way.normalize();
    this.bolts.burst(PALETTE, at, way, 1.7);
    this.bits.burst(SPARK, at, 22, 8, 0.55, 0.3, { heat: 0.6 });
    this.dust(at, way, 7, 1.5);
    this.sounds?.({ sound: "coupPuissant", volume: 1.1 }, at);
    const foot = this.ahead(caster, 1.3);
    this.hits.crack(foot, 1.5, 7, 0.9, LIT);
  }

  private tremor(caster: CraftActor) {
    if (caster.root.isDisposed() || !caster.isAlive) return;
    const at = this.ahead(caster, 0.9);
    this.shake(at, caster.root.getAbsolutePosition(), TREMOR_RADIUS, 11);
    this.sounds?.({ sound: "secousse", volume: 1.1 }, at);
    // (Each of his team's pillars that stands passes it on.)
    for (const wall of this.walls?.values() ?? []) {
      if (wall.kind !== "pillar" || (wall as { team?: number }).team !== caster.state.team) continue;
      const foot = new Vector3((wall.x1 + wall.x2) / 2, 0, (wall.z1 + wall.z2) / 2);
      foot.y = this.heightAt(foot.x, foot.z);
      this.later.in(0.12, () => {
        this.shake(foot, foot, RELAY, 8);
        this.sounds?.({ sound: "secousse", volume: 0.7, rate: 1.25 }, foot);
      });
    }
  }

  // The ground cracks from there; what it strikes is as wide as the ring.
  private shake(at: Vector3, middle: Vector3, radius: number, arms: number) {
    this.hits.crack(at, radius * 0.85, arms, 1.4, LIT);
    this.hits.ring(middle, radius, 0.5, AMBER);
    this.bolts.burst(PALETTE, at.add(new Vector3(0, 0.3, 0)), Vector3.Up(), 1.4);
    this.bits.burst(SPARK, at, 16, 7, 0.6, 0.26, { heat: 0.5 });
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2 + Math.random() * 0.5;
      const far = radius * (0.45 + 0.5 * Math.random());
      const spot = new Vector3(middle.x + Math.sin(angle) * far, 0, middle.z + Math.cos(angle) * far);
      spot.y = this.heightAt(spot.x, spot.z) + 0.1;
      this.later.in((far / radius) * 0.22, () => this.dust(spot, Vector3.Up(), 2, 1.1));
    }
  }

  private crash(rider: CraftActor) {
    const cart = this.carts.get(rider.sessionId);
    if (cart) cart.crashed = true;
    const at = this.ahead(rider, 0.9);
    const from = at.add(new Vector3(0, 0.6, 0));
    this.hits.ring(rider.root.getAbsolutePosition(), CRASH_RADIUS, 0.45, AMBER);
    this.hits.crack(at, 2.2, 8, 1.2, LIT);
    this.bolts.burst(PALETTE, from, Vector3.Up(), 2.2);
    this.bits.burst(SPARK, from, 34, 10, 0.7, 0.32, { heat: 0.6 });
    this.dust(from, Vector3.Up(), 12, 1.9);
    this.sounds?.({ sound: "wagonnetCrash", volume: 1.25 }, at);
  }

  // Out of his mouth, in a cone as wide and as long as what it blinds.
  private blow(caster: CraftActor) {
    const head = caster.character?.bones.get("head");
    const facing = caster.root.rotation.y;
    const mouth = head && !head.isDisposed() ? head.getAbsolutePosition().clone() : chestOf(caster).addInPlaceFromFloats(0, 0.4, 0);
    mouth.addInPlaceFromFloats(Math.sin(facing) * 0.35, 0.05, Math.cos(facing) * 0.35);
    const [reach, half] = [PUFF?.radius ?? 6, (((PUFF?.cone ?? 80) / 2) * Math.PI) / 180];
    const low = this.heightAt(mouth.x, mouth.z) + 0.7 - mouth.y;
    for (let i = 0; i < 46; i++) {
      // (The wide end first: the smoke rolls out, its tail still at his lips.)
      const out = Math.sqrt((i + 0.5) / 46);
      const angle = facing + (((i * 0.618) % 1) * 2 - 1) * half * 0.92;
      const far = reach * out * 0.93;
      const way = new Vector3(Math.sin(angle) * far, low * out + 0.5 * Math.random(), Math.cos(angle) * far).scaleInPlace(3.6);
      this.later.in((1 - out) * 0.22, () => this.smoke.add(mouth, way, 1.5 + 0.6 * Math.random(), 0.3, 0.9 + 1.3 * out, 0.82, 3.6));
    }
    this.bits.burst(SPARK, mouth, 9, 3, 0.5, 0.14, { heat: 0.4, gravity: 3 });
    this.puffs.push({ at: mouth, age: 0 });
    this.sounds?.({ sound: "cigareSouffle", volume: 1.1 }, mouth);
  }

  update(dt: number, actors: Iterable<CraftActor>) {
    this.time += dt;
    this.later.update(dt);
    this.hits.update(dt);
    this.sprites.begin();
    for (const actor of actors) {
      const rides = actor.isAlive && (actor.state.forced === "cart" || actor.state.castAbility === "minecart");
      const cart = this.carts.get(actor.sessionId);
      if (rides && (!cart || cart.gone >= 0)) {
        if (cart) this.drop(actor.sessionId, cart);
        this.bringCart(actor);
      }
    }
    for (const [id, cart] of this.carts) this.rollCart(id, cart, dt);
    this.lines = this.lines.filter((line) => line.update(dt));
    for (const puff of this.puffs) puff.age += dt;
    this.puffs = this.puffs.filter((puff) => puff.age < 0.5);
    this.bits.draw(dt, this.sprites);
    this.sprites.flush(this.time);
    this.smoke.update(dt);
  }

  private bringCart(actor: CraftActor) {
    const root = new TransformNode("minecart", this.scene);
    const cart: Cart = { actor, root, model: null, age: 0, rolls: false, gone: -1, crashed: false, noise: null, sparks: 0, rails: new CartRails(this.rails, this.heightAt) };
    this.lines.push(cart.rails);
    this.carts.set(actor.sessionId, cart);
    void this.assets?.prop(MINECART_FILE).then((prop) => {
      if (prop && !this.disposed && !root.isDisposed()) cart.model = prop.place(root, CART_HEIGHT);
    });
  }

  private rollCart(id: string, cart: Cart, dt: number) {
    const { actor, root } = cart;
    cart.age += dt;
    const rolling = !actor.root.isDisposed() && actor.isAlive && actor.state.forced === "cart";
    const waits = !actor.root.isDisposed() && actor.isAlive && actor.state.castAbility === "minecart";
    if (rolling && !cart.rolls) {
      cart.rolls = true;
      cart.noise = this.sounds?.({ track: "jeu:wagonnetRoule", volume: 0.9 }, actor.root.position) ?? null;
    }
    if (cart.gone < 0 && !rolling && !waits) {
      cart.gone = 0;
      cart.rails.end();
      cart.noise?.stop();
      cart.noise = null;
    }
    if (cart.gone >= 0) {
      cart.gone += dt;
      const stays = cart.crashed ? CART.lies : 0.1;
      // Its nose down and its back wheels in the air, rocking; then the sand takes it.
      if (cart.crashed) {
        root.rotation.x = 0.42 * (1 - Math.exp(-cart.gone * 14) * Math.cos(cart.gone * 20));
        root.rotation.z = 0.16 * (1 - Math.exp(-cart.gone * 9) * Math.cos(cart.gone * 13));
      }
      const sunk = Math.max(0, (cart.gone - stays) / CART.sinks);
      root.position.y = this.heightAt(root.position.x, root.position.z) - sunk * sunk * (CART_HEIGHT + 0.4) + (cart.crashed ? 0.22 : 0);
      if (sunk >= 1) this.drop(id, cart);
      return;
    }
    // It comes out of the sand under his feet, then goes where he goes.
    const at = actor.root.getAbsolutePosition();
    const up = Math.min(1, cart.age / 0.25);
    const shake = rolling ? 1 : 0;
    root.position.set(at.x, actor.groundY + RAIL_TOP - (1 - up) * (1 - up) * CART_HEIGHT + shake * 0.035 * Math.abs(Math.sin(cart.age * 31)), at.z);
    root.rotation.set(shake * 0.035 * Math.sin(cart.age * 27), actor.root.rotation.y, shake * 0.03 * Math.sin(cart.age * 21));
    const facing = actor.root.rotation.y;
    for (const spot of cart.rails.ride(at, facing, up, rolling, (to) => this.opens(actor, at, to))) if (rolling && Math.random() < 0.5) this.dust(spot, new Vector3(0, 1, 0), 1, 0.7);
    if (!rolling) return;
    const [fx, fz] = [Math.sin(facing), Math.cos(facing)];
    cart.sparks += dt * CART.sparks;
    while (cart.sparks >= 1) {
      cart.sparks--;
      const [side, along] = CART.wheels[Math.floor(Math.random() * CART.wheels.length)];
      const wheel = new Vector3(at.x + fz * side + fx * along, actor.groundY + RAIL_TOP, at.z - fx * side + fz * along);
      const back = 3 + 5 * Math.random();
      this.bits.add(SPARK, wheel, new Vector3(-fx * back + fz * side * 4 * Math.random(), 1.5 + 3 * Math.random(), -fz * back - fx * side * 4 * Math.random()), 0.3 + 0.25 * Math.random(), 0.2, { heat: 0.7 });
      if (Math.random() < 0.16) this.dust(wheel, new Vector3(-fx, 0.3, -fz), 1, 0.9);
    }
  }

  // Nothing stops his cart between these two: neither the decor nor what was raised.
  private opens(actor: CraftActor, from: Vector3, to: Vector3): boolean {
    if (!hasLineOfSight(from, to)) return false;
    for (const wall of this.walls?.values() ?? []) if (wallHolds(wall, actor.state.team) && wallBlocks(from, to, wall, 0)) return false;
    return true;
  }

  private drop(id: string, cart: Cart) {
    cart.noise?.stop();
    cart.rails.end();
    cart.model?.dispose();
    cart.root.dispose();
    if (this.carts.get(id) === cart) this.carts.delete(id);
  }

  lights(out: SpellLight[]) {
    this.hits.lights(out);
    for (const { root, rolls, gone } of this.carts.values()) if (rolls && gone < 0) out.push({ x: root.position.x, y: root.position.y + 0.3, z: root.position.z, radius: 3.2, intensity: 0.45 + 0.2 * Math.sin(this.time * 40), color: AMBER });
    for (const { at, age } of this.puffs) out.push({ x: at.x, y: at.y, z: at.z, radius: 2.5, intensity: 0.7 * (1 - age / 0.5), color: AMBER });
  }

  clear() {
    this.later.clear();
    this.hits.clear();
    this.bits.clear();
    this.smoke.clear();
    this.sprites.clear();
    this.puffs = [];
    for (const [id, cart] of this.carts) this.drop(id, cart);
    for (const line of this.lines) line.dispose();
    this.lines = [];
  }

  dispose() {
    this.disposed = true;
    this.clear();
    this.rails.dispose();
    this.smoke.dispose();
    this.sprites.dispose();
  }
}
