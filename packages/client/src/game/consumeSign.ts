import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { chestOf, effectOf, type Bits, type CraftActor } from "./fxBits";
import { SkullStock, type SkullProp } from "./skullProp";
import { GLOW, SPARK, WISP } from "./soulSprites";
import { pulse, thread, type Curve } from "./soulThread";
import { WarmUp, type SpriteLayer } from "./spriteLayer";

// Over the head of whoever Consumption wastes (the designer, 2027-01-01): a little skull that sucks its life up two green
// threads and grows fat on it as its greatest life goes down (10 s), chews until it has it back, then spits it all out.

// How long its life goes down (s): see consumption in abilities.ts.
const OVER = 10;
// How far above the ground (m), then this many pixels higher (clear of the arrow of the target); its size; how far aside it
// goes (m) when another sign is over the same head, or the Contract's poster, which is wider and over the picture.
const ANCHOR = 3.1;
const CLEAR = 30;
const SIZE = 1.05;
const ASIDE = 1.1;
const ASIDE_POSTER = 1.55;
const OTHERS = new Set(["disarmed", "entranced", "blinded", "nearSight", "stun", "mez"]);
const COMES = 0.3;
const GOES = 0.6;
// The threads: they reach it in this long (s), then what goes up them takes this long, twice as often.
const REACHES = 0.35;
const CLIMBS = 1;
const THREAD = { pieces: 14, width: 0.17 };

// How wide the skull opens its mouth (0 to 1), at this second: a long gulp, two bites; then it chews, full.
export function jawAt(seconds: number): number {
  if (seconds >= OVER) return 0.3 * Math.abs(Math.sin(seconds * 4));
  const c = seconds % 1;
  if (c < 0.58) return Math.min(1, c / 0.14, (0.58 - c) / 0.07);
  return 0.35 * Math.abs(Math.sin(((c - 0.58) / 0.42) * Math.PI * 2));
}

interface Wasting {
  // Seconds since it was cast on it, and since it ended (below 0: not yet).
  age: number;
  left: number;
  seen: boolean;
  aside: number;
  actor: CraftActor;
  prop: SkullProp;
}

export class ConsumeSign {
  private readonly list = new Map<string, Wasting>();
  private readonly stock: SkullStock;
  private time = 0;
  // One drawn out of sight, so that it is ready at its first use (null: nobody has asked yet).
  private warming: WarmUp | null = null;
  private sample: SkullProp | null = null;

  // bits: the sparks and wisps of its owner.
  constructor(private scene: Scene, private bits: Bits) {
    this.stock = new SkullStock(scene);
  }

  // Someone here may cast it.
  ready() {
    this.warming ??= new WarmUp(this.scene);
  }

  // Each frame, for each that has it on.
  show(actor: CraftActor, effect: { remaining: number; duration: number }) {
    const age = effect.duration - effect.remaining;
    let one = this.list.get(actor.sessionId);
    // (Cast again: a new one.)
    if (!one || one.left >= 0) {
      if (one) this.stock.give(one.prop);
      this.list.set(actor.sessionId, (one = { age, left: -1, seen: true, aside: 0, actor, prop: this.stock.take() }));
    }
    one.actor = actor;
    one.seen = true;
    // (Told by the server a few times a second: it runs on its own between.)
    if (Math.abs(one.age - age) > 0.35) one.age = age;
  }

  // souls: the layer its threads are drawn in, begun for this frame.
  update(dt: number, souls: SpriteLayer) {
    this.time += dt;
    this.warm();
    for (const [id, one] of this.list) {
      const { actor } = one;
      // (Once it ends, it stays as it was.)
      if (one.left < 0) one.age += dt;
      if (one.left >= 0) one.left += dt;
      // (Only out of sight, the effect still on: no end to tell.)
      const hidden = one.left < 0 && !one.seen && actor.isAlive && !!effectOf(actor, "withered");
      if (one.left < 0 && !one.seen && !hidden) {
        one.left = 0;
        // Given back: only to one still alive, and in sight.
        if (actor.isAlive && !actor.unseen && !actor.root.isDisposed()) this.spit(actor, souls);
      }
      one.seen = false;
      if (hidden || one.left > GOES || actor.root.isDisposed() || actor.unseen) {
        this.stock.give(one.prop);
        this.list.delete(id);
        continue;
      }
      this.draw(one, dt, souls);
    }
  }

  private warm() {
    if (this.warming?.on) {
      if (!this.sample) {
        this.sample = this.stock.take();
        this.sample.root.position.y = -60;
        for (const mesh of this.sample.root.getChildMeshes()) mesh.alwaysSelectAsActiveMesh = true;
      }
    } else if (this.sample) {
      for (const mesh of this.sample.root.getChildMeshes()) mesh.alwaysSelectAsActiveMesh = false;
      this.stock.give(this.sample);
      this.sample = null;
    }
  }

  // Turned to the camera, and a little up to it.
  private draw(one: Wasting, dt: number, souls: SpriteLayer) {
    const camera = this.scene.activeCamera;
    if (!camera) return;
    const { right, up, back } = souls;
    const { root } = one.prop;
    let aside = 0;
    for (const { kind } of one.actor.state.effects) aside = Math.max(aside, kind === "contract" ? ASIDE_POSTER : OTHERS.has(kind) ? ASIDE : 0);
    one.aside += (aside - one.aside) * (1 - Math.exp(-12 * dt));
    root.position.copyFrom(one.actor.root.getAbsolutePosition()).addInPlace(right.scale(-one.aside));
    root.position.y += ANCHOR;
    const eye = camera.globalPosition;
    const engine = this.scene.getEngine();
    const pixel = (2 * Vector3.Distance(eye, root.position) * Math.tan(camera.fov / 2)) / Math.max(1, engine.getRenderHeight(true) * engine.getHardwareScalingLevel());
    root.position.addInPlace(up.scale(CLEAR * pixel));
    const ended = one.left >= 0;
    const jaw = ended ? 1 : jawAt(one.age);
    // Springs up, a little too big, then settles.
    const t = Math.min(1, one.age / COMES) - 1;
    root.scaling.setAll(SIZE * Math.max(0.05, 1 + 2.7 * t * t * t + 1.7 * t * t));
    one.prop.pose({ gone: Math.min(1, one.age / OVER), leaves: Math.max(0, one.left) / GOES, jaw, age: one.age, time: this.time, ended });
    const [dx, dy, dz] = [eye.x - root.position.x, eye.y - root.position.y, eye.z - root.position.z];
    root.rotation.y = Math.atan2(dx, dz);
    root.rotation.x = -0.7 * Math.atan2(dy, Math.hypot(dx, dz));
    if (!ended && one.age < OVER) this.threads(one, root.position.add(up.scale(0.14)).addInPlace(back.scale(0.5)), jaw, souls);
  }

  // Two threads, from either side of its chest up into the mouth, and its life that climbs them.
  private threads({ actor, age }: Wasting, mouth: Vector3, jaw: number, souls: SpriteLayer) {
    const { right, back } = souls;
    const chest = chestOf(actor).addInPlace(back.scale(0.7));
    const whole = Vector3.Distance(chest, mouth) + 0.5;
    const alpha = Math.min(1, (OVER - age) / 0.3);
    for (const side of [-1, 1]) {
      const line: Curve = (t, out) => {
        Vector3.LerpToRef(chest, mouth, t, out);
        // (Out round its shoulders, then in between the teeth.)
        const far = side * (0.45 * (1 - t) + 0.62 * Math.sin(Math.PI * t) + 0.06 * Math.sin(Math.PI * t) * Math.sin(this.time * 4 + t * 7 + side));
        return out.addInPlaceFromFloats(right.x * far, right.y * far, right.z * far);
      };
      thread(souls, line, THREAD.pieces, THREAD.width, alpha, age / REACHES);
      if (age < REACHES) continue;
      // (Each gets there as the mouth is open.)
      for (const late of [0, 0.5]) pulse(souls, line, ((((age - (side < 0 ? 0.2 : 0.42) + late) % CLIMBS) + CLIMBS) % CLIMBS) / CLIMBS, whole, 0.72, 0.46, alpha);
      line(0, spot);
      souls.facing(GLOW, spot.x, spot.y, spot.z, 0.9, 0.9, 0, 0.6 * alpha, 0, 0);
    }
    souls.facing(GLOW, mouth.x, mouth.y, mouth.z, 0.8 * jaw, 0.8 * jaw, 0, 0.5 * jaw * alpha, 0, 0);
  }

  // All of it back, down onto its owner.
  private spit(actor: CraftActor, souls: SpriteLayer) {
    const from = actor.root.getAbsolutePosition().add(new Vector3(0, ANCHOR + 0.65, 0)).addInPlace(souls.back.scale(0.4));
    this.bits.burst(WISP, from, 12, 2.6, 0.8, 0.6, { gravity: 9 });
    this.bits.burst(SPARK, from, 14, 3.4, 0.8, 0.28, { gravity: 10 });
  }

  clear() {
    for (const one of this.list.values()) this.stock.give(one.prop);
    this.list.clear();
  }

  dispose() {
    this.clear();
    this.stock.dispose();
  }
}

const spot = new Vector3();
