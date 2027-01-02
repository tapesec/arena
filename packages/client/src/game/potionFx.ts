import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateLathe } from "@babylonjs/core/Meshes/Builders/latheBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { DRINK_LENGTH, DRINK_WORKS } from "./drinkGesture";
import type { GroundHits } from "./fxBits";
import { twin, type Rehearsal } from "./rehearsal";
import type { SpellLight } from "./spellLights";

// A potion drunk, in the spells' style (direction-artistique-sorts.md): flat tones and glow. The flask at the lips
// (drinkGesture.ts), then ribbons of its color wind around the body, which stays in sight in the middle:
// - life: wide red ribbons going up, twice;
// - antidote: green ribbons going down, the poison leaves by the feet;
// - salts: sharp white ones shooting up.

Effect.ShadersStore.potionVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vUV;
void main() {
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;
// way: 1 going up, -1 down; rounds: times they go by; wide: width of a ribbon.
Effect.ShadersStore.potionFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform vec3 color;
uniform float life;
uniform float way;
uniform float rounds;
uniform float wide;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  float y = way > 0.0 ? vUV.y : 1.0 - vUV.y;
  float turn = fract(vUV.x * 3.0 - y * 1.5 + life * 1.2);
  float off = abs(turn - 0.5) * 2.0;
  // The head of the ribbons goes past the top, their tail thins out behind it.
  float head = life * (rounds + 0.7);
  float behind = head - y;
  behind = behind > 1.1 && behind < rounds + 0.2 ? mod(behind, 1.1) : behind;
  float tail = step(0.0, behind) * (1.0 - smoothstep(0.1, 0.85, behind));
  float width = wide * (0.25 + 0.75 * tail);
  float ribbon = (1.0 - smoothstep(width * 0.75, width, off)) * tail;
  float core = (1.0 - smoothstep(width * 0.2, width * 0.45, off)) * tail;
  // Sparks between them.
  vec2 cell = vec2(vUV.x * 16.0, (y - life * 1.3) * 9.0);
  vec2 id = vec2(mod(floor(cell.x), 16.0), floor(cell.y));
  float spark = step(0.8, hash(id)) * (1.0 - smoothstep(0.16, 0.24, length(fract(cell) - 0.5)));
  spark *= 1.0 - smoothstep(0.5, 1.0, life);
  float shape = max(ribbon, spark) * smoothstep(0.0, 0.08, vUV.y) * (1.0 - smoothstep(0.8, 1.0, vUV.y));
  shape *= 1.0 - smoothstep(0.85, 1.0, life);
  if (shape < 0.02) discard;
  gl_FragColor = vec4(mix(color, vec3(1.0), max(core * 0.8, spark * 0.5)), shape);
}`;

interface Look {
  color: Color3;
  way: number;
  rounds: number;
  wide: number;
  // How long it lasts (s).
  lasts: number;
}
const LOOKS: Record<string, Look> = {
  lifePotion: { color: new Color3(1, 0.16, 0.24), way: 1, rounds: 2, wide: 0.5, lasts: 1.25 },
  antidote: { color: new Color3(0.36, 0.95, 0.2), way: -1, rounds: 1, wide: 0.42, lasts: 1 },
  salts: { color: new Color3(0.55, 0.85, 1), way: 1, rounds: 1, wide: 0.26, lasts: 0.7 },
};
const AROUND = { radius: 0.8, height: 2.5 };
// Height of the flask (m): larger than life, to be read from the camera.
const FLASK = 0.58;

export interface Drinker {
  root: TransformNode;
  isAlive: boolean;
  // Out of our sight: nothing may give it away.
  unseen: boolean;
  playDrink(flask: Mesh, sniffed: boolean): boolean;
}
interface Drunk {
  look: Look;
  drinker: Drinker;
  aura: Mesh;
  flask: Mesh;
  age: number;
  begun: boolean;
}

export class PotionFx {
  private readonly drunk: Drunk[] = [];
  private readonly free: Mesh[] = [];
  private readonly material: ShaderMaterial;
  private readonly auras: Mesh[] = [];
  private readonly flasks = new Map<string, Mesh>();

  constructor(private scene: Scene, private hits: GroundHits) {
    this.material = new ShaderMaterial("fx-potion", scene, { vertex: "potion", fragment: "potion" }, { attributes: ["position", "uv"], uniforms: ["worldViewProjection", "color", "life", "way", "rounds", "wide"], needAlphaBlending: true });
    this.material.alphaMode = Constants.ALPHA_COMBINE;
    this.material.disableDepthWrite = true;
    this.material.backFaceCulling = false;
    for (const [item, { color }] of Object.entries(LOOKS)) this.flasks.set(item, flaskOf(scene, item, color));
  }

  rehearse(): Rehearsal {
    const aura = this.takeAura(LOOKS.lifePotion);
    const flask = twin(this.flasks.get("lifePotion")!, "flask-rehearsal");
    for (const mesh of [aura, flask]) {
      mesh.position.y = -60;
      mesh.alwaysSelectAsActiveMesh = true;
    }
    return {
      meshes: [aura, flask],
      done: () => {
        this.giveAura(aura);
        flask.dispose();
      },
    };
  }

  drink(item: string, drinker: Drinker) {
    const look = LOOKS[item];
    if (!look) return;
    const flask = twin(this.flasks.get(item)!, `flask-${item}`);
    flask.scaling.setAll(FLASK);
    flask.setEnabled(false);
    drinker.playDrink(flask, item === "salts");
    const aura = this.takeAura(look);
    aura.setEnabled(false);
    this.drunk.push({ look, drinker, aura, flask, age: 0, begun: false });
  }

  update(dt: number) {
    for (let i = this.drunk.length - 1; i >= 0; i--) {
      const one = this.drunk[i];
      const { look, drinker, aura, flask } = one;
      one.age += dt;
      const life = (one.age - DRINK_WORKS) / look.lasts;
      if ((life >= 1 && one.age > DRINK_LENGTH) || !drinker.isAlive || drinker.unseen || drinker.root.isDisposed()) {
        // (Both are over, the gesture and what it does; dead, it has let go of it.)
        this.giveAura(aura);
        flask.dispose();
        this.drunk.splice(i, 1);
        continue;
      }
      if (life < 0) continue;
      const at = drinker.root.position;
      if (!one.begun) {
        one.begun = true;
        aura.setEnabled(true);
        this.hits.ring(at, 1.5, 0.5, look.color);
      }
      aura.position.set(at.x, at.y + AROUND.height / 2, at.z);
      (aura.material as ShaderMaterial).setFloat("life", Math.min(1, life));
    }
  }

  lights(out: SpellLight[]) {
    for (const { look, drinker, age } of this.drunk) {
      const life = (age - DRINK_WORKS) / look.lasts;
      if (life < 0 || life >= 1) continue;
      const { x, y, z } = drinker.root.position;
      out.push({ x, y: y + 1.1, z, radius: 3, intensity: 0.45 * Math.sin(Math.PI * Math.min(1, life + 0.15)), color: look.color });
    }
  }

  dispose() {
    for (const { flask } of this.drunk) flask.dispose();
    for (const aura of this.auras) {
      aura.material?.dispose();
      aura.dispose();
    }
    for (const flask of this.flasks.values()) flask.dispose(false, true);
    this.material.dispose();
  }

  private takeAura({ color, way, rounds, wide }: Look): Mesh {
    let aura = this.free.pop();
    if (!aura) {
      aura = CreateCylinder("fx-potion", { height: AROUND.height, diameter: AROUND.radius * 2, tessellation: 28, cap: 0 }, this.scene);
      aura.material = this.material.clone("fx-potion");
      aura.isPickable = false;
      this.auras.push(aura);
    }
    const material = aura.material as ShaderMaterial;
    material.setColor3("color", color);
    material.setFloat("life", 0);
    material.setFloat("way", way);
    material.setFloat("rounds", rounds);
    material.setFloat("wide", wide);
    aura.setEnabled(true);
    return aura;
  }

  private giveAura(aura: Mesh) {
    aura.setEnabled(false);
    this.free.push(aura);
  }
}

// A round flask full of its color, a pale neck and a cork left off. One unit high, its foot at the origin.
function flaskOf(scene: Scene, item: string, color: Color3): Mesh {
  const shape = [[0, 0], [0.17, 0.01], [0.27, 0.12], [0.3, 0.25], [0.26, 0.39], [0.13, 0.5], [0.09, 0.56], [0.09, 0.88], [0.15, 0.91], [0.15, 1], [0.07, 1]].map(([x, y]) => new Vector3(x, y, 0));
  const flask = CreateLathe(`flask-${item}`, { shape, tessellation: 14, closed: true }, scene);
  // Its color up to the shoulders, pale glass above.
  const at = flask.getVerticesData(VertexBuffer.PositionKind)!;
  flask.setVerticesData(VertexBuffer.ColorKind, Array.from({ length: at.length / 3 }, (_, i) => (at[i * 3 + 1] < 0.52 ? [color.r, color.g, color.b, 1] : [0.86, 0.94, 0.95, 1])).flat());
  const material = new StandardMaterial(`flask-${item}`, scene);
  material.emissiveColor = new Color3(0.5, 0.5, 0.5);
  material.specularColor = new Color3(0.9, 0.9, 0.9);
  material.specularPower = 40;
  material.backFaceCulling = false;
  flask.material = material;
  flask.isPickable = false;
  flask.scaling.setAll(FLASK);
  flask.setEnabled(false);
  return flask;
}
