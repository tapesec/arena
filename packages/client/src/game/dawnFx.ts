import { Effect } from "@babylonjs/core/Materials/effect";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { GLINTS_MAX, flightBack, getAbility, parasolOf, strikesOf, type CombatEvent, type UmbrellaThrown } from "@arena/shared";
import { campPalette, type BoltFx } from "./boltFx";
import type { CharacterInstance } from "./characterAssets";
import { BODY_CENTER } from "./codeVisuals";
import { FIREBALL_SPELLS } from "./fireballFx";
import { outcomeDelay, shootsBolts } from "./spellFx";
import { HEALING } from "./moonFx";
import type { SpellLight } from "./spellLights";
import { SpriteLayer } from "./spriteLayer";
import { UmbrellasAway, type ShelterShown } from "./umbrellasAway";
import type { Rehearsal } from "./rehearsal";

// The light of the Dawn Blade (2026-12-25), in the style of the spells (direction-artistique-sorts.md): flat tones and
// glow, no particle system. Her porcelain is mended with gold: what she wins is a glint of it.
//
// - Glints: one golden splinter each, turning around her (their number reads at a glance); a new one flashes;
// - Parasol: two wheels of light, ribbed like her umbrellas, stand before her and at her back, facing the camera, and the two sheltered sides
//   are drawn on the ground, bright at their rim (between them, her open flanks); each blow or spell stopped lights a star on its wheel;
//   what it stops goes back to its author: a bolt turns round, a blow comes back as a streak of sun;
// - Thrust: a straight streak of light along the blow (its reach);
// - Sunstroke: her splinters fly into the target, then a sun bursts there, bigger the more of them; whole, its rays
//   shoot far (the target is blinded);
// - Soar: paper petals trail from her umbrella, a ring opens where she lands, as wide as what it slows;
// - Thrown and Planted Parasol: see umbrellasAway.ts; a star on whoever the first strikes;
// - Backlight: a sun flares before her umbrella, its rays shoot to the eyes of the target, where a great star bursts;
// - Daybreak: her splinters come back into her, a setting sun, a plain round ball (the one with flames is the
//   Sunstroke's), rises out of her to above her head and bursts into streaks that turn from orange to green as they fall
//   around her; then she is healed, in the green of every heal of the game: a curtain of dawn ripples up behind her, green crosses rise around her, and rings close in on
//   her feet, one for each splinter.
//
// All but the streaks is one mesh (see SpriteLayer): one draw call.

export const SUN = new Color3(1, 0.7, 0.2);
export const SUN_PALETTE = "soleil";
// The abilities it draws whole (SpellEffects.play leaves them out).
export const DAWN_SPELLS = new Set(["parasol", "soar", "thrownParasol", "backlight", "plantedParasol", "daybreak"]);

// What it needs of a character (PlayerVisual).
export interface DawnActor {
  sessionId: string;
  root: TransformNode;
  isAlive: boolean;
  camp: number;
  character: CharacterInstance | null;
  state: { forced?: string; classId: string; team: number; effects: Iterable<{ kind: string; value: number }> };
}

// Shapes of the sprites (the shader's `look.x`).
const SPLINTER = 0;
const WHEEL = 1;
const SECTOR = 2;
const STAR = 3;
const SUNBURST = 4;
const RING = 5;
const PETAL_SHAPE = 6;
const CROSS = 7;
const CURTAIN = 8;
const HEAL_RING = 9;
const BALL = 10;
const SPARK = 11;

// look: shape, alpha, heat (0 to 1: how bright it flares; the age of a burst), seed.
Effect.ShadersStore.dawnSpriteFragmentShader = `
precision highp float;
varying vec2 vUV;
varying vec4 vLook;
uniform vec3 color;
uniform float time;
// (The green of the heals: "soin" in spellFx.ts.)
const vec3 HEAL = vec3(0.25, 0.95, 0.45);
void main() {
  vec2 p = vUV;
  float shape = vLook.x;
  float heat = vLook.z;
  float seed = vLook.w;
  vec3 deep = color * vec3(0.85, 0.5, 0.3);
  vec3 pale = mix(color, vec3(1.0, 0.97, 0.86), 0.8);
  vec3 tone = color;
  float alpha = 0.0;
  float r = length(p);
  if (shape < 0.5) {
    // A splinter of porcelain: a long lozenge in two facets, gold at its rim, a halo around.
    float d = abs(p.x) / 0.3 + abs(p.y) / 0.78;
    alpha = d < 1.0 ? 1.0 : 0.0;
    tone = d > 0.72 ? color : (p.x * (p.y > 0.12 ? 1.0 : -1.0) > 0.0 ? pale : mix(pale, color, 0.45));
    if (alpha < 0.5) {
      float glow = max(0.0, 1.0 - r);
      tone = color;
      alpha = glow * glow * (0.5 + 0.5 * heat);
    }
  } else if (shape < 1.5) {
    // The wheel of light: sixteen ribs, a bright scalloped rim, see-through paper that a flare fills.
    float a = atan(p.y, p.x) + seed;
    float rib = abs(fract(a * 16.0 / 6.28318) - 0.5) * 2.0;
    float rim = 0.93 - 0.05 * (1.0 - rib);
    alpha = r > rim ? 0.0 : (r > rim - 0.06 ? 1.0 : 0.0);
    tone = r > rim - 0.03 ? pale : color;
    if (r <= rim - 0.06) {
      float line = smoothstep(0.86, 0.97, rib) * step(0.1, r);
      float band = step(0.62, r) * 0.16;
      alpha = max(line * 0.6, 0.1 + band + 0.4 * heat * r);
      tone = line > 0.5 ? pale : color;
    }
  } else if (shape < 2.5) {
    // The sheltered side on the ground: seed is its half angle; bright at its rim, transparent inside.
    float a = abs(atan(p.x, p.y));
    float side = (seed - a) * r;
    if (side > 0.0 && r < 0.97) {
      bool edge = r > 0.92 || (side < 0.025 && r > 0.18);
      alpha = edge ? 0.95 : (0.05 + 0.35 * heat) * smoothstep(0.2, 0.92, r) + 0.12 * step(0.8, r);
      tone = edge ? pale : color;
    }
  } else if (shape < 3.5) {
    // A star: four sharp branches, thin as it dies.
    float s = pow(abs(p.x), 0.5) + pow(abs(p.y), 0.5);
    float size = 1.0 - 0.6 * heat;
    alpha = s < size ? 1.0 : 0.0;
    tone = s < size * 0.75 ? vec3(1.0, 0.98, 0.9) : color;
    if (alpha < 0.5) {
      float glow = max(0.0, 1.0 - r);
      alpha = glow * glow * 0.6 * (1.0 - heat);
    }
  } else if (shape < 4.5) {
    // The sun that bursts: a disc, and pointed flames that shoot out as it ages (heat), curling one way.
    float a = atan(p.y, p.x) + seed;
    float grow = 1.0 - (1.0 - heat) * (1.0 - heat);
    float turned = a + r * 0.9;
    float ray = 1.0 - abs(fract(turned * 9.0 / 6.28318) - 0.5) * 2.0;
    float disc = 0.36 * (0.6 + 0.4 * grow) * (1.0 - smoothstep(0.6, 1.0, heat));
    float reach = disc + 0.06 + (0.92 - disc) * grow;
    float hollow = smoothstep(0.35, 1.0, heat) * reach;
    float along = clamp((r - disc) / max(0.01, reach - disc), 0.0, 1.0);
    if (r < disc) { alpha = 1.0; tone = r < disc * 0.8 ? vec3(1.0, 0.96, 0.82) : color; }
    else if (r < reach && r > hollow && ray > 0.16 + 0.84 * along) { alpha = 1.0; tone = ray > 0.45 + 0.55 * along ? pale : color; }
    else { float glow = max(0.0, 1.0 - r); alpha = glow * glow * 0.55 * (1.0 - heat); tone = deep; }
  } else if (shape < 5.5) {
    // The ring of a landing, widening with its age (heat); petals cut in its band.
    float radius = 0.3 + 0.62 * sqrt(heat);
    float a = atan(p.y, p.x) + seed;
    float wave = 0.03 * abs(sin(a * 8.0));
    float d = r - radius;
    float width = 0.12 * (1.0 - 0.6 * heat);
    if (d < wave && d > -width) { alpha = d > wave - 0.035 ? 1.0 : 0.45 * (1.0 + d / width); tone = d > wave - 0.035 ? pale : color; }
  } else if (shape > 10.5) {
    // A streak of the sun that burst: pointed at its tail, from orange to green with its age (heat).
    float w = 0.75 * smoothstep(-1.0, 0.75, p.y) * sqrt(max(0.0, 1.0 - max(0.0, p.y - 0.75) * 4.0));
    vec3 hue = mix(vec3(1.0, 0.45, 0.1), HEAL, smoothstep(0.15, 0.6, heat));
    alpha = abs(p.x) < w ? 1.0 : 0.0;
    tone = abs(p.x) < w * 0.45 ? mix(hue, vec3(1.0), 0.6) : hue;
  } else if (shape > 9.5) {
    // The setting sun: a ball without rays, gold at its top, red at its foot, in flat bands; a wide glow.
    if (r < 0.6) {
      float up = p.y / 0.6 + 0.06 * sin(p.x * 9.0 + time * 3.0);
      alpha = 1.0;
      tone = up > 0.4 ? vec3(1.0, 0.58, 0.16) : up > -0.05 ? vec3(1.0, 0.42, 0.09) : up > -0.5 ? vec3(0.95, 0.28, 0.08) : vec3(0.8, 0.16, 0.12);
      if (r > 0.55) tone = mix(tone, vec3(1.0, 0.8, 0.45), 0.7);
    } else {
      float glow = max(0.0, 1.0 - (r - 0.6) / 0.4);
      alpha = glow * glow * 0.55;
      tone = vec3(1.0, 0.45, 0.12);
    }
  } else if (shape > 8.5) {
    // A ring of healing on the ground, closing in (heat: how far it still is).
    float radius = 0.12 + 0.8 * heat;
    float d = abs(r - radius);
    if (d < 0.06) { alpha = d < 0.025 ? 1.0 : 0.45; tone = d < 0.025 ? mix(HEAL, vec3(1.0), 0.6) : HEAL; }
  } else if (shape > 7.5) {
    // A curtain of dawn: folds that ripple, gold at its foot, green above, fading into the sky.
    float up = p.y * 0.5 + 0.5;
    float fold = p.x + 0.09 * sin(up * 5.0 - time * 5.0 + seed) + 0.05 * sin(up * 11.0 + time * 3.0);
    float side = 1.0 - smoothstep(0.55, 0.82, abs(fold));
    float pleat = abs(fract(fold * 3.5 + seed) - 0.5) * 2.0;
    float top = 0.62 + 0.3 * pleat;
    tone = mix(color, HEAL, smoothstep(0.05, 0.4, up));
    tone = pleat > 0.72 ? mix(tone, vec3(1.0), 0.55) : tone;
    alpha = side * (1.0 - smoothstep(top - 0.45, top, up)) * smoothstep(0.0, 0.06, up) * (pleat > 0.72 ? 0.85 : 0.3 + 0.25 * pleat);
  } else if (shape > 6.5) {
    // A cross of healing: pale heart, green rim, a halo.
    vec2 q = abs(p);
    float d = min(max(q.x / 0.24, q.y / 0.7), max(q.x / 0.7, q.y / 0.24));
    alpha = d < 1.0 ? 1.0 : 0.0;
    vec2 k = q + 0.09;
    float heart = min(max(k.x / 0.24, k.y / 0.7), max(k.x / 0.7, k.y / 0.24));
    tone = heart < 1.0 ? mix(HEAL, vec3(1.0), 0.8) : HEAL;
    if (alpha < 0.5) { float glow = max(0.0, 1.0 - r); alpha = glow * glow * 0.6; tone = HEAL; }
  } else {
    // A paper petal: a drop, half in the light.
    float w = 0.62 * sqrt(max(0.0, 1.0 - p.y * p.y)) * (0.55 + 0.45 * p.y);
    alpha = abs(p.x) < w ? 1.0 : 0.0;
    tone = p.x > 0.0 ? pale : (seed > 3.0 ? vec3(0.9, 0.3, 0.16) : color);
  }
  alpha *= vLook.y;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(tone, alpha);
}`;

const SPRITES_MAX = 120;
// Her splinters: size, how far around her and how high (m), turns a second; a new one flares this long (s).
const SPLINTER_SIZE = 0.8;
const ORBIT = { radius: 0.85, height: 1.35, turn: 0.28 };
const SPLINTER_FLARE = 0.5;
// The wheels: how far from her (they leave her in sight between them) and how high, its diameter (m), its spin (radians a second); it opens in this time (s).
const WHEEL_AT = { front: 1.3, height: 1.05, size: 2.3, spin: 0.9 };
const WHEEL_OPEN = 0.12;
const WHEEL_FLARE = 0.3;
// The sheltered side on the ground: how far it is drawn (m, radius), and its half angle.
const SECTOR_RADIUS = 2.3;
const SECTOR_HALF = ((parasolOf(getAbility("parasol"))?.angle ?? 150) * Math.PI) / 360;
const STAR_LIFE = 0.28;
const STAR_SIZE = 1.7;
// The streak of a Thrust, and of each splinter thrown by a Sunstroke; the sun waits for them.
const THRUST_STREAK = { run: 0.1, width: 0.42 };
const THRUST_AT = 0.2;
const THROW = { run: 0.13, every: 0.04, width: 0.26 };
// The sun that bursts: its life (s), its diameter for one Glint, and for each more (m).
const SUN_LIFE = 0.5;
const SUN_SIZE = { one: 2.2, more: 0.9 };
const SUN_FRONT = 0.9;
// Glints gone this long ago (s) still count for the Sunstroke that spent them (the state may come before the event).
const SPENT_FOR = 0.6;
// Soar: a petal every so often in the air (s), their fall (m/s) and life (s); the ring where she lands.
const PETAL_EVERY = 0.035;
const PETAL = { life: 1, fall: 1.3, size: 0.26 } as const;
const LANDING_LIFE = 0.55;
const landing = getAbility("soar")?.effects.find((e) => e.type === "landingSnare");
const LANDING_SIZE = ((landing?.type === "landingSnare" ? landing.radius : 4) * 2) / 0.92;

// Backlight: the sun before her, the rays (their width, how far apart at the eyes, m), the star in the eyes.
const FLASH = { sun: 1.9, front: 0.8, rays: 3, width: 0.34, apart: 0.35, run: 0.07, eyes: 1.6, star: 3, life: 0.42 };
// Daybreak, first the sun: how long it rises (s), from and to what height (m), its size for one Glint and for each more
// (m); then its streaks: how many, for one Glint and for each more, how far they fly and fall (m), for how long (s), their
// width and length (m); the heal starts healAfter seconds after the burst, while they turn green.
const DUSK = { rise: 0.45, from: 0.9, to: 3.1, one: 1.5, more: 0.25, sparks: 12, moreSparks: 4, fly: 1.7, fall: 2.6, life: 0.6, width: 0.26, length: 1.05, healAfter: 0.22 };
const SUNSET = new Color3(1, 0.45, 0.12);
// Then the heal: the curtain behind her, its width for one Glint and for each more, its height (m), its life (s); the crosses for each Glint, how far around
// her, how high they rise (m) and for how long (s); a ring for each Glint, one after the other (s), its size (m).
const DAWN = { one: 3, more: 0.6, height: 4, behind: 0.5, life: 1.2, crosses: 5, around: 1.1, rise: 2.1, crossLife: 0.85, cross: 0.72, ring: 3.8, ringEvery: 0.2, ringLife: 0.45, star: 0.9 };

const GLINT_LIGHT = { radius: 2, intensity: 0.1 };
const WHEEL_LIGHT = { radius: 3, intensity: 0.22 };
const SUN_LIGHT = { radius: 4.5, intensity: 0.45 };

interface Follow {
  actor: DawnActor;
  glints: number;
  gained: number[];
  // How many she had, and when she lost them.
  had: number;
  hadAt: number;
  // Her umbrellas: how much they are open (0 to 1), and the last stop of each.
  open: number;
  // (The front one, then the one at her back.)
  stopped: [number, number];
  soaring: boolean;
  petalAt: number;
}

interface Burst {
  shape: number;
  x: number;
  y: number;
  z: number;
  size: number;
  life: number;
  age: number;
  seed: number;
  light: number;
}

// She heals herself with her Glints.
interface Dawn {
  actor: DawnActor;
  count: number;
  age: number;
  seed: number;
}

interface Petal {
  x: number;
  y: number;
  z: number;
  age: number;
  seed: number;
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

export class DawnFx {
  private follows = new Map<string, Follow>();
  private bursts: Burst[] = [];
  private petals: Petal[] = [];
  private dawns: Dawn[] = [];
  private delayed: { at: number; run: () => unknown }[] = [];
  private sprites: SpriteLayer;
  private time = 0;
  private seen = new Set<string>();
  private away: UmbrellasAway;

  constructor(
    scene: Scene,
    private bolts: BoltFx,
    private heightAt: (x: number, z: number) => number,
  ) {
    this.sprites = new SpriteLayer(scene, "dawn", "dawnSprite", SUN, SPRITES_MAX);
    const { sprites } = this;
    this.away = new UmbrellasAway(scene, heightAt, {
      // (Its rim is at 0.93 of the sprite.)
      wheel: (x, z, size, alpha, heat, turn) => sprites.flat(WHEEL, x, heightAt(x, z) + 0.05, z, size / 0.93, 0, alpha, heat, turn),
      star: (at) => this.burst(STAR, at.x, at.y, at.z, STAR_SIZE, STAR_LIFE, 0.5),
    });
  }

  // --- What happens in the fight ---

  onAbility(abilityId: string, caster: DawnActor | undefined, target: DawnActor | undefined) {
    if (abilityId === "backlight" && caster && target) return this.backlight(caster, target);
    if (abilityId === "daybreak" && caster) return this.daybreak(caster);
    if (abilityId !== "thrust" || !caster || !target) return;
    this.delayed.push({
      at: this.time + THRUST_AT,
      run: () => {
        if (caster.root.isDisposed() || target.root.isDisposed()) return;
        this.bolts.streak(SUN_PALETTE, this.chest(caster), this.chest(target), THRUST_STREAK.run, { width: THRUST_STREAK.width, tail: 0.9, fade: 0.14 });
      },
    });
  }

  onThrown(message: UmbrellaThrown, caster: DawnActor | undefined) {
    if (caster && !caster.root.isDisposed()) this.away.throwOne(message, caster);
  }

  rehearse(): Rehearsal {
    return this.away.rehearse();
  }

  // The umbrellas standing, in the state of the match.
  sync(shelters: ReadonlyMap<string, ShelterShown> | undefined) {
    this.away.sync(shelters);
  }

  // A projectile lost on a planted umbrella: where it bursts.
  sheltered(source: DawnActor, target: DawnActor): Vector3 {
    return this.away.stop(source.state.team, source.root.getAbsolutePosition(), target.root.getAbsolutePosition());
  }

  onCombat(event: CombatEvent, source: DawnActor | undefined, target: DawnActor | undefined) {
    if (!target) return;
    if (event.kind === "parried") {
      // (A projectile that is only shown is still on its way.)
      const wait = outcomeDelay(event.abilityId);
      this.delayed.push({ at: this.time + wait, run: () => !target.root.isDisposed() && this.stop(target, source) });
      if (event.amount && source) this.sendBack(event.abilityId, target, source);
    } else if (event.kind === "damage" && event.abilityId === "sunstroke" && source) this.sunstroke(source, target);
    else if ((event.kind === "damage" || event.kind === "absorbed") && event.abilityId === "thrownParasol") {
      const p = this.chest(target);
      this.burst(STAR, p.x, p.y + 0.2, p.z, STAR_SIZE, STAR_LIFE, 0.5);
    }
  }

  // What she stopped goes back to its author: a bolt turns round, in her camp's colors (the Fireball: see FireballFx); a
  // blow, or a spell without a projectile, comes back as a streak of sun. (The strikes of a Smite: see HolyFx.)
  private sendBack(abilityId: string, blade: DawnActor, author: DawnActor) {
    if (FIREBALL_SPELLS.has(abilityId) || strikesOf(getAbility(abilityId))) return;
    const flight = flightBack(abilityId, shootsBolts(author.state.classId), Vector3.Distance(blade.root.getAbsolutePosition(), author.root.getAbsolutePosition()));
    this.delayed.push({
      at: this.time,
      run: () => {
        // (Dead before it turned round: the server sends nothing back.)
        if (blade.root.isDisposed() || !blade.isAlive || author.root.isDisposed()) return;
        const from = this.chest(blade);
        const to = this.chest(author);
        from.addInPlace(to.subtract(from).normalize().scaleInPlace(WHEEL_AT.front));
        if (flight !== null) this.bolts.shoot(campPalette(backPalette(abilityId, author), blade.camp), () => from, author.root, true);
        else this.bolts.streak(SUN_PALETTE, from, to, THRUST_STREAK.run, { width: THRUST_STREAK.width, tail: 0.9, fade: 0.14 });
      },
    });
  }

  // A blow or a spell stopped: the wheel flares, and a star lights on it, on the side it came from.
  private stop(blade: DawnActor, source: DawnActor | undefined) {
    const follow = this.followOf(blade);
    const p = blade.root.getAbsolutePosition();
    const from = source && !source.root.isDisposed() ? source.root.getAbsolutePosition() : undefined;
    let dx = from ? from.x - p.x : Math.sin(blade.root.rotation.y);
    let dz = from ? from.z - p.z : Math.cos(blade.root.rotation.y);
    const far = Math.hypot(dx, dz) || 1;
    dx /= far;
    dz /= far;
    const ahead = dx * Math.sin(blade.root.rotation.y) + dz * Math.cos(blade.root.rotation.y) >= 0;
    follow.stopped[ahead ? 0 : 1] = this.time;
    this.burst(STAR, p.x + dx * 1.1, p.y + BODY_CENTER + 0.2, p.z + dz * 1.1, STAR_SIZE, STAR_LIFE, 0.5);
  }

  // A sun flares before her, and its rays go for the eyes.
  private backlight(caster: DawnActor, target: DawnActor) {
    const from = this.chest(caster);
    const eyes = target.root.getAbsolutePosition().add(new Vector3(0, FLASH.eyes, 0));
    const way = eyes.subtract(from);
    from.addInPlace(way.scale(Math.min(1, FLASH.front / Math.max(way.length(), 1e-3))));
    this.burst(SUNBURST, from.x, from.y, from.z, FLASH.sun, FLASH.life, 0.7);
    const side = new Vector3(way.z, 0, -way.x).normalize();
    for (let i = 0; i < FLASH.rays; i++) {
      const to = eyes.add(side.scale((i - (FLASH.rays - 1) / 2) * FLASH.apart));
      this.bolts.streak(SUN_PALETTE, from, to, FLASH.run, { width: FLASH.width, tail: 1, hold: 0.05, fade: 0.18, light: false });
    }
    this.delayed.push({
      at: this.time + FLASH.run,
      run: () => {
        if (target.root.isDisposed()) return;
        const p = target.root.getAbsolutePosition();
        const { back } = this.sprites;
        this.burst(STAR, p.x + back.x * SUN_FRONT, p.y + FLASH.eyes + back.y * SUN_FRONT, p.z + back.z * SUN_FRONT, FLASH.star, FLASH.life, 1);
      },
    });
  }

  // Her splinters come back into her, then the day breaks.
  private daybreak(caster: DawnActor) {
    const count = this.spentBy(caster);
    const at = caster.root.getAbsolutePosition();
    for (let i = 0; i < count; i++) {
      const angle = (this.time * ORBIT.turn + i / GLINTS_MAX) * Math.PI * 2;
      const from = at.add(new Vector3(Math.cos(angle) * ORBIT.radius * 1.4, ORBIT.height, Math.sin(angle) * ORBIT.radius * 1.4));
      this.bolts.streak(SUN_PALETTE, from, this.chest(caster), THROW.run, { width: THROW.width, tail: 0.8, fade: 0.12, light: false });
    }
    this.delayed.push({
      at: this.time + THROW.run,
      run: () => {
        if (caster.root.isDisposed()) return;
        this.dawns.push({ actor: caster, count, age: 0, seed: Math.random() * 6.28 });
      },
    });
    this.delayed.push({
      at: this.time + THROW.run + DUSK.rise + DUSK.healAfter,
      run: () => {
        // (The star of the Priest's heals.)
        if (!caster.root.isDisposed() && caster.isAlive) this.bolts.burst(HEALING, this.chest(caster), Vector3.Up(), DAWN.star, false);
      },
    });
  }

  // How many Glints she has just spent.
  private spentBy(blade: DawnActor): number {
    const follow = this.followOf(blade);
    return Math.max(1, Math.min(GLINTS_MAX, follow.glints || (this.time - follow.hadAt < SPENT_FOR ? follow.had : 1)));
  }

  private sunstroke(source: DawnActor, target: DawnActor) {
    const count = this.spentBy(source);
    for (let i = 0; i < count; i++) {
      this.delayed.push({
        at: this.time + i * THROW.every,
        run: () => {
          if (source.root.isDisposed() || target.root.isDisposed()) return;
          const from = source.root.getAbsolutePosition().add(new Vector3(0, ORBIT.height + 0.5, 0));
          const angle = (i / count) * Math.PI * 2;
          from.addInPlaceFromFloats(Math.cos(angle) * ORBIT.radius, 0, Math.sin(angle) * ORBIT.radius);
          this.bolts.streak(SUN_PALETTE, from, this.chest(target), THROW.run, { width: THROW.width, tail: 0.8, fade: 0.12, light: false });
        },
      });
    }
    this.delayed.push({
      at: this.time + THROW.run + (count - 1) * THROW.every,
      run: () => {
        if (target.root.isDisposed()) return;
        const p = this.chest(target);
        const { back } = this.sprites;
        this.burst(SUNBURST, p.x + back.x * SUN_FRONT, p.y + back.y * SUN_FRONT, p.z + back.z * SUN_FRONT, SUN_SIZE.one + SUN_SIZE.more * (count - 1), SUN_LIFE * (count >= GLINTS_MAX ? 1.25 : 1), count / GLINTS_MAX);
      },
    });
  }

  private burst(shape: number, x: number, y: number, z: number, size: number, life: number, light: number) {
    if (this.bursts.length < SPRITES_MAX / 4) this.bursts.push({ shape, x, y, z, size, life, age: 0, seed: Math.random() * 6.28, light });
  }

  // --- Each frame ---

  update(dt: number, actors: Iterable<DawnActor>) {
    this.time += dt;
    this.sprites.begin();
    for (let i = this.delayed.length - 1; i >= 0; i--) {
      if (this.delayed[i].at > this.time) continue;
      const [due] = this.delayed.splice(i, 1);
      due.run();
    }
    this.seen.clear();
    for (const actor of actors) {
      if (actor.state.classId !== "lame") continue;
      this.seen.add(actor.sessionId);
      let glints = 0;
      let sheltered = false;
      if (actor.isAlive) {
        for (const effect of actor.state.effects) {
          if (effect.kind === "glint") glints = Math.min(GLINTS_MAX, Math.max(1, effect.value));
          else if (effect.kind === "parasol") sheltered = true;
        }
      }
      // (Only the Dawn Blade has umbrellas.)
      const soaring = actor.isAlive && actor.state.forced === "leap" && !!actor.character?.umbrellas;
      let follow = this.follows.get(actor.sessionId);
      if (!follow) {
        if (!glints && !sheltered && !soaring) continue;
        follow = this.followOf(actor);
      }
      follow.actor = actor;
      actor.character?.umbrellas?.setPose(sheltered ? "shelter" : soaring ? "soar" : null);
      this.updateGlints(follow, glints);
      this.updateWheel(follow, sheltered, dt);
      this.updateSoar(follow, soaring);
    }
    for (const id of this.follows.keys()) if (!this.seen.has(id)) this.follows.delete(id);
    this.away.update(dt);
    this.updateBursts(dt);
    this.updateDawns(dt);
    this.updatePetals(dt);
    this.sprites.flush(this.time);
  }

  lights(out: SpellLight[]) {
    this.away.lights(out, SUN);
    for (const follow of this.follows.values()) {
      if (!follow.glints && follow.open <= 0) continue;
      const p = follow.actor.root.getAbsolutePosition();
      if (follow.open > 0) {
        const flare = Math.max(0, 1 - (this.time - Math.max(...follow.stopped)) / WHEEL_FLARE);
        out.push({ x: p.x, y: p.y + WHEEL_AT.height, z: p.z, radius: WHEEL_LIGHT.radius, intensity: WHEEL_LIGHT.intensity * follow.open * (1 + flare), color: SUN });
      } else out.push({ x: p.x, y: p.y + ORBIT.height, z: p.z, radius: GLINT_LIGHT.radius, intensity: GLINT_LIGHT.intensity * follow.glints, color: SUN });
    }
    for (const { actor, count, age } of this.dawns) {
      const p = actor.root.getAbsolutePosition();
      // (The sunset goes out as the green comes in.)
      const sunset = 0.5 * smooth(age / DUSK.rise) * (1 - smooth((age - DUSK.rise) / (DUSK.healAfter + 0.15)));
      if (sunset > 0) out.push({ x: p.x, y: p.y + this.sunHeight(age), z: p.z, radius: SUN_LIGHT.radius, intensity: sunset, color: SUNSET });
      const healed = age - DUSK.rise - DUSK.healAfter;
      if (healed < 0) continue;
      const fade = smooth(healed / 0.15) * Math.max(0, 1 - healed / DAWN.life);
      out.push({ x: p.x, y: p.y + 1.4, z: p.z, radius: SUN_LIGHT.radius, intensity: (0.7 + 0.25 * count) * fade, color: this.bolts.colorOf(HEALING) ?? SUN });
    }
    for (const burst of this.bursts) {
      if (!burst.light) continue;
      const fade = 1 - burst.age / burst.life;
      out.push({ x: burst.x, y: burst.y, z: burst.z, radius: SUN_LIGHT.radius, intensity: SUN_LIGHT.intensity * burst.light * fade * fade, color: SUN });
    }
  }

  clear() {
    for (const follow of this.follows.values()) follow.actor.character?.umbrellas?.setPose(null);
    this.follows.clear();
    this.bursts = [];
    this.petals = [];
    this.dawns = [];
    this.delayed = [];
    this.away.clear();
    this.sprites.clear();
  }

  dispose() {
    this.clear();
    this.sprites.dispose();
  }

  // --- Her own ---

  private chest(actor: DawnActor): Vector3 {
    return actor.root.getAbsolutePosition().add(new Vector3(0, BODY_CENTER, 0));
  }

  private updateGlints(follow: Follow, glints: number) {
    if (glints < follow.glints) {
      follow.had = follow.glints;
      follow.hadAt = this.time;
    }
    while (follow.gained.length > glints) follow.gained.pop();
    while (follow.gained.length < glints) follow.gained.push(this.time);
    follow.glints = glints;
    const p = follow.actor.root.getAbsolutePosition();
    for (let i = 0; i < glints; i++) {
      const age = this.time - follow.gained[i];
      const angle = (this.time * ORBIT.turn + i / GLINTS_MAX) * Math.PI * 2;
      const born = smooth(age / 0.18);
      const flare = Math.max(0, 1 - age / SPLINTER_FLARE);
      const size = SPLINTER_SIZE * born * (1 + 0.7 * flare);
      const reach = ORBIT.radius * (1 + 0.4 * flare);
      const x = p.x + Math.cos(angle) * reach;
      const y = p.y + ORBIT.height + 0.1 * Math.sin(this.time * 2.4 + i * 2.1);
      const z = p.z + Math.sin(angle) * reach;
      this.sprites.facing(SPLINTER, x, y, z, size, size, 0.25 * Math.sin(this.time * 1.7 + i), 1, flare, i);
    }
  }

  private updateWheel(follow: Follow, sheltered: boolean, dt: number) {
    follow.open = Math.min(1, Math.max(0, follow.open + (sheltered ? dt : -dt) / WHEEL_OPEN));
    if (follow.open <= 0) return;
    const { root } = follow.actor;
    const p = root.getAbsolutePosition();
    const open = smooth(follow.open);
    for (const [i, stopped] of follow.stopped.entries()) {
      const way = root.rotation.y + i * Math.PI;
      const flare = Math.max(0, 1 - (this.time - stopped) / WHEEL_FLARE);
      this.sprites.flat(SECTOR, p.x, this.heightAt(p.x, p.z) + 0.05, p.z, SECTOR_RADIUS * 2 * (0.7 + 0.3 * open), -way, open, flare, SECTOR_HALF);
      // (Turned to the camera: across her way, it was often seen from its edge.)
      this.sprites.facing(
        WHEEL,
        p.x + Math.sin(way) * WHEEL_AT.front,
        p.y + WHEEL_AT.height,
        p.z + Math.cos(way) * WHEEL_AT.front,
        WHEEL_AT.size * open * (1 + 0.08 * flare),
        WHEEL_AT.size * open * (1 + 0.08 * flare),
        0,
        open,
        flare,
        this.time * WHEEL_AT.spin,
      );
    }
  }

  private updateSoar(follow: Follow, soaring: boolean) {
    const p = follow.actor.root.getAbsolutePosition();
    if (follow.soaring && !soaring && follow.actor.isAlive) {
      this.burst(RING, p.x, this.heightAt(p.x, p.z) + 0.06, p.z, LANDING_SIZE, LANDING_LIFE, 0.4);
    }
    follow.soaring = soaring;
    if (!soaring || this.time < follow.petalAt) return;
    follow.petalAt = this.time + PETAL_EVERY;
    // (Lifted by her flight: the body, not the root.)
    const bone = follow.actor.character?.bones.get("spine_03");
    const y = bone && !bone.isDisposed() ? bone.getAbsolutePosition().y : p.y + BODY_CENTER;
    this.petal(p.x, y + Math.random() * 0.9, p.z, 0.9);
  }

  // Within a square this wide (m).
  private petal(x: number, y: number, z: number, around: number) {
    if (this.petals.length < SPRITES_MAX / 3) this.petals.push({ x: x + (Math.random() - 0.5) * around, y, z: z + (Math.random() - 0.5) * around, age: 0, seed: Math.random() * 6.28 });
  }

  // --- Bursts and petals ---

  private updateBursts(dt: number) {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const burst = this.bursts[i];
      burst.age += dt;
      const share = burst.age / burst.life;
      if (share >= 1) {
        this.bursts.splice(i, 1);
        continue;
      }
      const alpha = 1 - smooth((share - 0.7) / 0.3);
      if (burst.shape === RING) this.sprites.flat(RING, burst.x, burst.y, burst.z, burst.size, 0, alpha, share, burst.seed);
      else this.sprites.facing(burst.shape, burst.x, burst.y, burst.z, burst.size, burst.size, 0, alpha, share, burst.shape === STAR ? 0 : burst.seed);
    }
  }

  // Of the sun over her feet, slowing as it gets there.
  private sunHeight(age: number): number {
    return DUSK.from + (DUSK.to - DUSK.from) * (1 - (1 - Math.min(1, age / DUSK.rise)) ** 2);
  }

  // The sun as it rises, then the streaks it bursts into, in the plane of the screen.
  private drawSun({ count, age, seed }: Dawn, p: Vector3) {
    const { right, up } = this.sprites;
    const y = p.y + this.sunHeight(age);
    if (age < DUSK.rise) {
      const size = (DUSK.one + DUSK.more * (count - 1)) * (0.35 + 0.65 * smooth(age / (DUSK.rise * 0.7)));
      this.sprites.facing(BALL, p.x, y, p.z, size, size, 0, smooth(age / 0.08), 0, 0);
      return;
    }
    const share = (age - DUSK.rise) / DUSK.life;
    if (share >= 1) return;
    const sparks = DUSK.sparks + DUSK.moreSparks * (count - 1);
    const flown = 1 - (1 - share) ** 2;
    for (let i = 0; i < sparks; i++) {
      const angle = seed + (i / sparks) * Math.PI * 2;
      const far = DUSK.fly * (0.75 + 0.25 * Math.sin(i * 2.4));
      const across = Math.cos(angle) * far * flown;
      const above = Math.sin(angle) * far * flown - DUSK.fall * share * share;
      // (Pointing the way it goes.)
      const speed = 2 * (1 - share) * far;
      const tilt = Math.atan2(-Math.cos(angle) * speed, Math.sin(angle) * speed - 2 * DUSK.fall * share);
      const length = DUSK.length * (1 - 0.4 * share);
      this.sprites.facing(SPARK, p.x + right.x * across + up.x * above, y + right.y * across + up.y * above, p.z + right.z * across + up.z * above, DUSK.width, length, tilt, 1 - smooth((share - 0.65) / 0.35), share, 0);
    }
  }

  // Around her wherever she goes meanwhile.
  private updateDawns(dt: number) {
    this.dawns = this.dawns.filter((dawn) => {
      dawn.age += dt;
      const { actor, count, seed } = dawn;
      const age = dawn.age - DUSK.rise - DUSK.healAfter;
      if (age >= DAWN.life + (DAWN.crosses * count * 0.05) || actor.root.isDisposed() || !actor.isAlive) return false;
      const p = actor.root.getAbsolutePosition();
      const { back } = this.sprites;
      this.drawSun(dawn, p);
      if (age <= 0) return true;
      const ground = this.heightAt(p.x, p.z);
      const share = Math.min(1, age / DAWN.life);
      const height = DAWN.height * smooth(age / 0.25);
      const width = DAWN.one + DAWN.more * (count - 1);
      this.sprites.facing(CURTAIN, p.x - back.x * DAWN.behind, ground + height * 0.42, p.z - back.z * DAWN.behind, width, height, 0, 1 - smooth((share - 0.55) / 0.45), 0, seed);
      for (let i = 0; i < count; i++) {
        const closing = (age - i * DAWN.ringEvery) / DAWN.ringLife;
        if (closing > 0 && closing < 1) this.sprites.flat(HEAL_RING, p.x, ground + 0.06, p.z, DAWN.ring, 0, smooth(closing / 0.25), (1 - closing) ** 1.5, 0);
      }
      const crosses = DAWN.crosses * count;
      for (let i = 0; i < crosses; i++) {
        const risen = (age - i * 0.05) / DAWN.crossLife;
        if (risen <= 0 || risen >= 1) continue;
        // (The golden angle: never two in a row on the same side.)
        const angle = seed + i * 2.4;
        const size = DAWN.cross * (0.75 + 0.25 * Math.sin(i * 1.7)) * smooth(risen / 0.2);
        this.sprites.facing(CROSS, p.x + Math.cos(angle) * DAWN.around, p.y + 0.25 + risen * DAWN.rise, p.z + Math.sin(angle) * DAWN.around, size, size, 0, 1 - smooth((risen - 0.6) / 0.4), 0, 0);
      }
      return true;
    });
  }

  private updatePetals(dt: number) {
    for (let i = this.petals.length - 1; i >= 0; i--) {
      const petal = this.petals[i];
      petal.age += dt;
      if (petal.age >= PETAL.life) {
        this.petals.splice(i, 1);
        continue;
      }
      const ground = this.heightAt(petal.x, petal.z) + 0.05;
      petal.y = Math.max(ground, petal.y - PETAL.fall * dt);
      const sway = Math.sin(petal.age * 5 + petal.seed);
      const size = PETAL.size * smooth(petal.age / 0.1);
      this.sprites.facing(PETAL_SHAPE, petal.x + sway * 0.12, petal.y, petal.z, size, size, petal.seed + sway * 0.8, 1 - smooth((petal.age - 0.6) / 0.4), 0, petal.seed);
    }
  }

  private followOf(actor: DawnActor): Follow {
    let follow = this.follows.get(actor.sessionId);
    if (!follow) {
      follow = { actor, glints: 0, gained: [], had: 0, hadAt: -10, open: 0, stopped: [-10, -10], soaring: false, petalAt: 0 };
      this.follows.set(actor.sessionId, follow);
    }
    return follow;
  }
}

// What a bolt thrown back is made of: the glass of the Mirage, the bolt of its class, the fire of an elemental.
const backPalette = (abilityId: string, { state, camp }: DawnActor) =>
  abilityId === "glassBead" || (abilityId === "auto" && state.classId === "tireur" && camp === 0) ? "ambre" : abilityId === "auto" ? state.classId : "flamme";
