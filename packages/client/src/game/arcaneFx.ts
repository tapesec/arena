import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import { terrainHeight, TOAD, type CombatEvent } from "@arena/shared";
import { campPalette, type BoltFx } from "./boltFx";
import { BODY_CENTER } from "./codeVisuals";
import type { FxMark, FxMarks } from "./fxMarks";
import { CAMP_EDGES } from "./meleeFx";
import type { SpellLight } from "./spellLights";
import type { Rehearsal } from "./rehearsal";

// The Arcanist's Bubble, Mirror Image and Toad (2026-12-30), out of the bricks of the casters' bolt
// (direction-artistique-sorts.md) and a shell of its own for the Bubble.
//
// Bubble: a ball of arcane glass swells round the Arcanist (bright on its outline, ribbons of light flowing over it, clear
// in its middle), then draws into them: while it lasts, only two beads of light circle them, trailing light. It is back at
// each blow, flaring where it lands, and draws in again; it bursts when it breaks. Its time up, the beads go out.
//
// Mirror Image: a ring and a puff as the image is left; the way back is a ribbon of light, a burst at both ends. The image
// itself (PlayerVisual) goes up in a puff.
//
// Toad: the spell grows in the free hand, darts to its target, which goes up in a puff; another as it comes back.

const PALETTE = "arcaniste";
export const ARCANE_SPELLS = new Set(["bubble", "mirrorImage", "mirrorReturn", "toad"]);

// What it needs of a character (PlayerVisual).
export interface ArcaneActor {
  sessionId: string;
  root: { getAbsolutePosition(): Vector3; isEnabled(): boolean; isDisposed(): boolean };
  isAlive: boolean;
  camp: number;
  state: { classId: string; owner?: string; castAbility: string; castElapsed: number; castDuration: number };
  hasEffect(kind: "bubble" | "toad"): boolean;
  ownSpell(kind: "toad"): boolean;
  handPosition(out: Vector3, which?: "free" | "staff"): Vector3;
}

// grow: from 0 to 1 as it swells; hit, flare, ripple: where the last blow landed, its strength, how far its wave has run;
// gone: how far it has thinned out.
Effect.ShadersStore.arcaneBubbleFragmentShader = `
precision highp float;
varying vec3 vOn;
varying float vFacing;
uniform vec3 color;
uniform vec3 edge;
uniform vec3 hit;
uniform float time;
uniform float grow;
uniform float flare;
uniform float ripple;
uniform float gone;
void main() {
  vec3 p = normalize(vOn);
  float rim = 1.0 - vFacing;
  // Ribbons that flow over the glass, folded by two slow waves.
  float fold = p.y * 5.0 + sin(p.x * 3.0 + time * 1.1) * 0.8 + sin(p.z * 4.0 - time * 0.8) * 0.7 - time * 0.5;
  float band = abs(fract(fold) - 0.5) * 2.0;
  float ribbon = smoothstep(0.72, 0.86, band) * (0.35 + 0.65 * smoothstep(0.15, 0.7, rim));
  float away = acos(clamp(dot(p, hit), -1.0, 1.0));
  float wave = flare * (1.0 - smoothstep(0.0, 0.3, abs(away - ripple * 2.8)));
  float spot = flare * (1.0 - smoothstep(0.1, 0.7, away));
  float outline = smoothstep(0.62, 0.8, rim);
  float glass = smoothstep(0.25, 0.85, rim);
  // The glint of a bubble, high on one side.
  float glint = 1.0 - smoothstep(0.1, 0.2, length(p - normalize(vec3(-0.45, 0.75, 0.5))));
  float light = clamp(wave + spot + (1.0 - grow) * 0.6, 0.0, 1.0);
  // Thinning out: holes open along the folds.
  if (gone > 0.0 && band < gone * 1.05) discard;
  float alpha = 0.06 + glass * 0.3 + ribbon * 0.42 + outline * 0.5 + glint * 0.6 + light * 0.55;
  float pale = clamp(outline * 0.45 + ribbon * 0.3 + glint + light * 0.7, 0.0, 0.9);
  vec3 rgb = mix(mix(color, edge, smoothstep(0.7, 0.95, rim) * 0.7), vec3(1.0, 0.97, 1.0), pale);
  gl_FragColor = vec4(rgb, clamp(alpha, 0.0, 0.93));
}`;

// The beads that circle the Arcanist, on a card: two heads, a tail of light behind each; turn: where they are.
Effect.ShadersStore.arcaneOrbitFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform vec3 edge;
uniform float turn;
uniform float alpha;
void main() {
  vec2 p = vUV * 2.0 - 1.0;
  float r = length(p);
  const float ON = 0.82;
  // Behind the nearest head, from 0 to 1 half a turn away.
  float behind = fract((turn - atan(p.y, p.x)) / 3.14159265);
  float tail = 1.0 - smoothstep(0.0, 0.8, behind);
  float off = abs(r - ON);
  float core = (1.0 - smoothstep(0.03, 0.055, off / max(tail, 0.05))) * tail;
  float glow = (1.0 - smoothstep(0.0, 0.17, off)) * tail;
  vec2 head = ON * vec2(cos(turn), sin(turn));
  float d = min(length(p - head), length(p + head));
  float bead = 1.0 - smoothstep(0.085, 0.1, d);
  float halo = 1.0 - smoothstep(0.0, 0.2, d);
  float a = clamp(core * 0.95 + glow * 0.65 + bead + halo * halo * 0.6, 0.0, 1.0);
  if (a < 0.01) discard;
  vec3 rgb = mix(mix(edge, color, clamp(core + bead + halo, 0.0, 1.0)), vec3(1.0, 0.97, 1.0), clamp(bead * 0.9 + core * tail * 0.45, 0.0, 0.95));
  gl_FragColor = vec4(rgb, a * alpha);
}`;

const SHELL = { width: 2.5, height: 2.75, grow: 0.22, blow: 0.4, burst: 0.22, out: 0.45 };
// It stays whole this long after the cast, after a blow, then draws in over `enter`; a blow brings it back over `back` (s).
const SHOWN = { cast: 0.6, blow: 0.4, enter: 0.3, back: 0.06 };
// The beads: the card their trails are drawn on (m), how high and how tilted it is, turns (rad/s).
const ORBIT = { size: 2.5, height: 1.05, tilt: 0.3, speed: 4.2, light: 0.35 };
const SHELL_LIGHT = { radius: 3.2, intensity: 0.45, blow: 0.6 };
const FLASH = { radius: 4.5, intensity: 0.9, time: 0.35 };
const RING = { size: 3.2, life: 0.5, lift: 0.04 };
const RETURN = { run: 0.12, width: 0.8, tail: 1, hold: 0.08, fade: 0.35 };
const DART = { run: 0.12, width: 0.5, tail: 0.7, hold: 0.04, fade: 0.25, arc: 0.8 };
const HAND = { size: 0.3, halo: 1.1, light: 0.7, radius: 3 };
const UP = new Vector3(0, 1, 0);
// Seconds since the last blow, before any (finite: it goes through a sine).
const NO_BLOW = 100;

interface Shell {
  actor: ArcaneActor;
  mesh: Mesh;
  orbit: Mesh;
  // How much of the ball is out (0: drawn into the Arcanist).
  shown: number;
  age: number;
  hit: Vector3;
  blow: number;
  // Seconds since it went (null: it holds), and whether a blow broke it.
  left: number | null;
  broken: boolean;
}

export class ArcaneFx {
  private shells = new Map<string, Shell>();
  private free: Mesh[] = [];
  private freeOrbits: Mesh[] = [];
  private made: Mesh[] = [];
  private charges = new Map<string, { flame: Mesh; halo: Mesh | null; at: Vector3; size: number; camp: number }>();
  // The image of each Arcanist, where it stands or last stood (over: its Arcanist came back to it); and who is a toad.
  private images = new Map<string, { unit: string; at: Vector3; over: boolean }>();
  // (With the camp of whoever cast it.)
  private toads = new Map<string, { actor: ArcaneActor; camp: number }>();
  // Metamorphoses on their way back to their caster, from when.
  private returns: { at: number; blade: ArcaneActor; caster: ArcaneActor }[] = [];
  private rings: { mark: FxMark; age: number }[] = [];
  private flashes: { at: Vector3; age: number }[] = [];
  private time = 0;

  constructor(
    private scene: Scene,
    private bolts: BoltFx,
    private marks: FxMarks,
  ) {}

  update(dt: number, actors: Iterable<ArcaneActor>) {
    this.time += dt;
    this.returns = this.returns.filter(({ at, blade, caster }) => {
      if (this.time < at) return true;
      if (!blade.root.isDisposed() && blade.isAlive && !caster.root.isDisposed()) this.dart(this.chest(blade.root.getAbsolutePosition()), caster, caster.camp);
      return false;
    });
    const casting = new Set<string>();
    for (const actor of actors) {
      const { state } = actor;
      if (state.classId === "mirrorImage" && state.owner) {
        const known = this.images.get(state.owner);
        const at = actor.root.getAbsolutePosition();
        if (known?.unit === actor.sessionId) {
          if (actor.isAlive) known.at.copyFrom(at);
          else if (!known.over) {
            // Struck, or its time is up.
            known.over = true;
            this.puff(at, actor.camp, 0.8);
          }
        } else if (actor.isAlive) this.images.set(state.owner, { unit: actor.sessionId, at: at.clone(), over: false });
      }
      const shell = this.shells.get(actor.sessionId);
      if (actor.isAlive && actor.root.isEnabled() && actor.hasEffect("bubble") && shell?.left !== null) {
        // (Cast again while the last one goes.)
        if (shell) this.drop(shell);
        this.shells.set(actor.sessionId, { actor, mesh: this.take(actor.camp), orbit: this.takeOrbit(actor.camp), shown: 1, age: 0, hit: UP.clone(), blow: NO_BLOW, left: null, broken: false });
      }
      const toad = actor.isAlive && actor.hasEffect("toad");
      if (toad !== this.toads.has(actor.sessionId)) {
        const camp = this.toads.get(actor.sessionId)?.camp ?? (actor.ownSpell("toad") ? actor.camp : 1 - actor.camp);
        if (toad) this.toads.set(actor.sessionId, { actor, camp });
        else this.toads.delete(actor.sessionId);
        this.puff(actor.root.getAbsolutePosition(), camp);
      }
      if (actor.isAlive && state.castAbility === "toad" && state.castDuration > 0) {
        casting.add(actor.sessionId);
        this.charge(actor, Math.min(1, state.castElapsed / state.castDuration));
      }
    }
    for (const [id, charge] of this.charges) {
      if (casting.has(id)) continue;
      this.bolts.givePiece(charge.flame);
      if (charge.halo) this.bolts.givePiece(charge.halo);
      this.charges.delete(id);
    }
    for (const [id, { actor }] of this.toads) if (actor.root.isDisposed()) this.toads.delete(id);
    for (const [id, shell] of this.shells) if (!this.updateShell(shell, dt)) this.shells.delete(id);
    for (const ring of this.rings) {
      ring.age += dt;
      if (ring.age >= RING.life) this.marks.give(ring.mark);
      else ring.mark.material.setFloat("life", ring.age / RING.life);
    }
    this.rings = this.rings.filter((ring) => ring.age < RING.life);
    for (const flash of this.flashes) flash.age += dt;
    this.flashes = this.flashes.filter((flash) => flash.age < FLASH.time);
  }

  // A spell went off (the server's "ability" event).
  onAbility(abilityId: string, caster: ArcaneActor | undefined, target: ArcaneActor | undefined) {
    if (!caster) return;
    const feet = caster.root.getAbsolutePosition();
    if (abilityId === "bubble") {
      this.ring(feet, caster.camp);
      // (Cast again while the last one holds: the ball is seen again.)
      const shell = this.shells.get(caster.sessionId);
      if (shell?.left === null) shell.age = 0;
    } else if (abilityId === "mirrorImage") {
      this.puff(feet, caster.camp, 0.7);
    } else if (abilityId === "mirrorReturn") {
      const image = this.images.get(caster.sessionId);
      if (!image) return;
      image.over = true;
      const to = image.at;
      const from = feet.clone();
      if (Vector3.Distance(from, to) > 0.5) {
        this.bolts.streak(campPalette(PALETTE, caster.camp), this.chest(from), this.chest(to), RETURN.run, RETURN);
        this.puff(from, caster.camp, 0.8);
      }
      this.puff(to, caster.camp);
    } else if (abilityId === "toad" && target) {
      this.dart(caster.handPosition(new Vector3()), target, caster.camp);
    }
  }

  private dart(from: Vector3, target: ArcaneActor, camp: number) {
    const palette = campPalette(PALETTE, camp);
    const to = this.chest(target.root.getAbsolutePosition());
    this.bolts.tonguesAt(palette, from, to.subtract(from).normalize());
    this.bolts.streak(palette, from, to, DART.run, { ...DART, follow: () => (target.root.isDisposed() ? null : this.chest(target.root.getAbsolutePosition())) });
  }

  onCombat(event: CombatEvent, source: ArcaneActor | undefined, target: ArcaneActor | undefined) {
    // Stopped by the umbrellas: it turns round, and is on its caster as the server changes it.
    if (target && source && event.kind === "parried" && event.abilityId === "toad") this.returns.push({ at: this.time + TOAD.back - DART.run, blade: target, caster: source });
    if (!target || event.kind !== "absorbed" || !event.detail?.startsWith("bubble")) return;
    const shell = this.shells.get(target.sessionId);
    if (!shell) return;
    if (event.detail === "bubbleBroken") shell.broken = true;
    // (A bleed wears it down without a flare at each tick.)
    if (event.dot || shell.left !== null) return;
    shell.blow = 0;
    shell.hit.copyFrom(UP);
    if (!source || source === target) return;
    source.root.getAbsolutePosition().subtractToRef(target.root.getAbsolutePosition(), shell.hit);
    shell.hit.y = 0;
    if (shell.hit.lengthSquared() < 1e-4) shell.hit.set(0, 0, 1);
    shell.hit.normalize();
    shell.hit.y = 0.25;
    shell.hit.normalize();
  }

  lights(out: SpellLight[]) {
    const color = this.bolts.colorOf(PALETTE);
    if (!color) return;
    for (const shell of this.shells.values()) {
      const p = shell.mesh.position;
      const fade = shell.left === null ? Math.min(1, shell.age / SHELL.grow) : 1 - shell.left / leaving(shell);
      if (fade > 0.01) out.push({ x: p.x, y: p.y, z: p.z, radius: SHELL_LIGHT.radius, intensity: (ORBIT.light + (SHELL_LIGHT.intensity - ORBIT.light) * shell.shown + SHELL_LIGHT.blow * Math.max(0, 1 - shell.blow / SHELL.blow)) * fade, color });
    }
    for (const { at, size } of this.charges.values()) out.push({ x: at.x, y: at.y, z: at.z, radius: HAND.radius, intensity: HAND.light * size, color });
    for (const { at, age } of this.flashes) out.push({ x: at.x, y: at.y, z: at.z, radius: FLASH.radius, intensity: FLASH.intensity * (1 - age / FLASH.time) ** 2, color });
  }

  clear() {
    for (const shell of this.shells.values()) this.drop(shell);
    this.shells.clear();
    for (const { flame, halo } of this.charges.values()) {
      this.bolts.givePiece(flame);
      if (halo) this.bolts.givePiece(halo);
    }
    this.charges.clear();
    for (const ring of this.rings) this.marks.give(ring.mark);
    this.rings = [];
    this.flashes = [];
    this.images.clear();
    this.toads.clear();
    this.returns = [];
  }

  dispose() {
    this.clear();
    for (const mesh of this.made) {
      mesh.material?.dispose();
      mesh.dispose();
    }
    this.made = [];
    this.free = [];
    this.freeOrbits = [];
  }

  private chest(feet: Vector3): Vector3 {
    return feet.add(new Vector3(0, BODY_CENTER, 0));
  }

  // Someone appears, leaves or changes there.
  private puff(feet: Vector3, camp: number, scale = 1) {
    const palette = campPalette(PALETTE, camp);
    this.bolts.burst(palette, this.chest(feet), UP, 1.5 * scale);
    this.bolts.burst(palette, feet.add(new Vector3(0, 0.4, 0)), UP, 0.9 * scale);
    this.ring(feet, camp);
    this.flashes.push({ at: this.chest(feet), age: 0 });
  }

  private ring(at: Vector3, camp: number) {
    const mark = this.marks.take("fxRing", this.bolts.colorOf(PALETTE)!, CAMP_EDGES[camp]);
    mark.mesh.position.set(at.x, terrainHeight(at.x, at.z) + RING.lift, at.z);
    mark.mesh.scaling.set(RING.size, 1, RING.size);
    this.rings.push({ mark, age: 0 });
  }

  // The spell growing in the free hand.
  private charge(actor: ArcaneActor, share: number) {
    let charge = this.charges.get(actor.sessionId);
    if (!charge) {
      const palette = campPalette(PALETTE, actor.camp);
      const flame = this.bolts.takePiece("flame", palette);
      if (!flame) return;
      charge = { flame, halo: this.bolts.takePiece("halo", palette), at: new Vector3(), size: 0, camp: actor.camp };
      this.charges.set(actor.sessionId, charge);
    }
    actor.handPosition(charge.at);
    charge.size = share * (2 - share) * (1 + 0.08 * Math.sin(this.time * 20));
    this.bolts.placeFlame(charge.flame, charge.halo, charge.at, HAND.size * charge.size, 1.2);
  }

  // False once it is gone.
  private updateShell(shell: Shell, dt: number): boolean {
    const { actor, mesh } = shell;
    const gone = actor.root.isDisposed();
    shell.age += dt;
    shell.blow += dt;
    if (shell.left !== null) shell.left += dt;
    else if (gone || !actor.isAlive || !actor.hasEffect("bubble")) {
      shell.left = 0;
      shell.broken ||= !actor.isAlive;
      if (shell.broken) {
        this.bolts.burst(campPalette(PALETTE, actor.camp), mesh.position, shell.hit.scale(-1), 1.4);
        this.flashes.push({ at: mesh.position.clone(), age: 0 });
      }
    }
    const share = shell.left === null ? 0 : shell.left / leaving(shell);
    if (share >= 1) {
      this.drop(shell);
      return false;
    }
    if (!gone) mesh.position.copyFrom(actor.root.getAbsolutePosition()).addInPlaceFromFloats(0, SHELL.height * 0.44, 0);
    const visible = gone || actor.root.isEnabled();
    this.updateOrbit(shell, share, visible);
    // Out for the cast and for each blow, then into the Arcanist; as it goes, it stays as it was.
    if (shell.left === null) {
      const out = shell.age < SHOWN.cast || shell.blow < SHOWN.blow;
      shell.shown = Math.min(1, Math.max(0, shell.shown + (out ? dt / SHOWN.back : -dt / SHOWN.enter)));
    } else if (shell.broken) shell.shown = 1;
    mesh.setEnabled(visible && shell.shown > 0);
    // (It gathers speed as it draws in.)
    const drawn = 1 - (1 - shell.shown) ** 2;
    // It swells past its size and settles, wobbles as it floats and at each blow; broken, it is blown outwards.
    const s = Math.min(1, shell.age / SHELL.grow) - 1;
    const swell = Math.max(0.05, 1 + 2.7 * s * s * s + 1.7 * s * s);
    const wobble = 0.018 * Math.sin(this.time * 3.2) + 0.07 * Math.max(0, 1 - shell.blow / SHELL.blow) * Math.sin(shell.blow * 40);
    const size = swell * (0.12 + 0.88 * drawn) * (shell.broken ? 1 + 0.4 * (1 - (1 - share) ** 2) : 1);
    mesh.scaling.set(SHELL.width * size * (1 + wobble), SHELL.height * size * (1 - wobble), SHELL.width * size * (1 + wobble));
    const material = mesh.material as ShaderMaterial;
    material.setFloat("time", this.time);
    // (Brighter as it draws in.)
    material.setFloat("grow", (1 + s) * drawn);
    material.setVector3("hit", shell.hit);
    material.setFloat("ripple", Math.min(1, shell.blow / SHELL.blow));
    material.setFloat("flare", shell.broken && shell.left !== null ? 1 : Math.max(0, 1 - shell.blow / SHELL.blow));
    material.setFloat("gone", share);
    return true;
  }

  // The beads turn round the Arcanist, in and out with the ball: they come out as it draws in.
  private updateOrbit(shell: Shell, share: number, visible: boolean) {
    const { orbit } = shell;
    const out = Math.min(1, Math.max(0, (shell.age - SHOWN.cast) / SHOWN.enter));
    orbit.setEnabled(visible && out > 0 && share < 1 && !(shell.broken && shell.left !== null));
    if (!shell.actor.root.isDisposed()) orbit.position.copyFrom(shell.actor.root.getAbsolutePosition()).addInPlaceFromFloats(0, ORBIT.height + 0.12 * Math.sin(this.time * 2.1), 0);
    // The tilt itself turns slowly: seen from above, the ring breathes.
    orbit.rotation.set(Math.PI / 2 + ORBIT.tilt * Math.sin(this.time * 0.9), 0, ORBIT.tilt * Math.cos(this.time * 0.9));
    orbit.scaling.setAll(ORBIT.size * (0.35 + 0.65 * out) * (1 + 0.5 * share));
    const material = orbit.material as ShaderMaterial;
    material.setFloat("turn", (this.time * ORBIT.speed) % (Math.PI * 2));
    material.setFloat("alpha", out * (1 - share));
  }

  rehearse(): Rehearsal {
    const [bubble, orbit] = [this.take(0), this.takeOrbit(0)];
    return {
      meshes: [bubble, orbit],
      done: () => {
        this.give(bubble);
        orbit.setEnabled(false);
        this.freeOrbits.push(orbit);
      },
    };
  }

  private takeOrbit(camp: number): Mesh {
    let mesh = this.freeOrbits.pop();
    if (!mesh) {
      mesh = CreatePlane("arcane-orbit", { size: 1 }, this.scene);
      const material = new ShaderMaterial("arcane-orbit", this.scene, { vertex: "boltCard", fragment: "arcaneOrbit" }, {
        attributes: ["position", "uv"],
        uniforms: ["world", "viewProjection", "color", "edge", "turn", "alpha"],
        needAlphaBlending: true,
      });
      material.alphaMode = Constants.ALPHA_COMBINE;
      material.disableDepthWrite = true;
      material.backFaceCulling = false;
      material.setColor3("color", this.bolts.colorOf(PALETTE)!);
      mesh.material = material;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      this.made.push(mesh);
    }
    (mesh.material as ShaderMaterial).setColor3("edge", CAMP_EDGES[camp] ?? CAMP_EDGES[0]);
    mesh.setEnabled(false);
    return mesh;
  }

  private drop(shell: Shell) {
    this.give(shell.mesh);
    shell.orbit.setEnabled(false);
    if (!this.freeOrbits.includes(shell.orbit)) this.freeOrbits.push(shell.orbit);
  }

  private take(camp: number): Mesh {
    let mesh = this.free.pop();
    if (!mesh) {
      mesh = CreateSphere("arcane-bubble", { diameter: 1, segments: 20 }, this.scene);
      // (Named so that it does not glow on a computer, see spellGlow.ts: it stays for a while.)
      const material = new ShaderMaterial("arcane-bubble", this.scene, { vertex: "divineSolid", fragment: "arcaneBubble" }, {
        attributes: ["position", "normal"],
        uniforms: ["world", "viewProjection", "cameraPosition", "color", "edge", "time", "hit", "grow", "flare", "ripple", "gone"],
        needAlphaBlending: true,
      });
      material.alphaMode = Constants.ALPHA_COMBINE;
      material.disableDepthWrite = true;
      material.setColor3("color", this.bolts.colorOf(PALETTE)!);
      mesh.material = material;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.rotationQuaternion = Quaternion.Identity();
      this.made.push(mesh);
    }
    (mesh.material as ShaderMaterial).setColor3("edge", CAMP_EDGES[camp] ?? CAMP_EDGES[0]);
    mesh.setEnabled(true);
    return mesh;
  }

  private give(mesh: Mesh) {
    mesh.setEnabled(false);
    if (!this.free.includes(mesh)) this.free.push(mesh);
  }
}

const leaving = (shell: Shell) => (shell.broken ? SHELL.burst : SHELL.out);
