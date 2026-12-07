import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { BOSS_TEAM, BOSSES, CLASSES, DEFAULT_CONTROL_RULES, testArenaMap, useArena, type ClassDef, type ClassId } from "@arena/shared";
import { CombatSystem } from "../CombatSystem";
import { PlayerRuntime, initVitals } from "../PlayerRuntime";
import { PlayerState } from "../state";
import { BossBrain } from "./BossBrain";

useArena(testArenaMap());

// Zone ouverte de l'arène de test (sans obstacle).
const OX = 28;
const DT = 0.05;

let combat: CombatSystem;
let brain: BossBrain;
let kraken: PlayerRuntime;

function spawn(id: string, classId: ClassId, team: number, x: number, z: number): PlayerRuntime {
  const state = new PlayerState();
  state.team = team;
  state.classId = classId;
  state.x = OX + x;
  state.z = z;
  initVitals(state, CLASSES[classId]);
  const runtime = new PlayerRuntime(id, state, CLASSES[classId]);
  combat.add(runtime);
  return runtime;
}

function run(seconds: number) {
  for (let t = 0; t < seconds - 1e-9; t += DT) {
    brain.update(DT);
    combat.tick(DT);
  }
}

beforeEach(() => {
  combat = new CombatSystem({ broadcast: () => {}, sendTo: () => {} }, () => 0.99);
  combat.lastStandRule = false;
  const def = BOSSES.kraken as unknown as ClassDef;
  const state = new PlayerState();
  state.team = BOSS_TEAM;
  state.classId = "kraken";
  state.x = OX;
  state.z = 0;
  initVitals(state, def);
  state.maxHp = state.hp = 15000;
  kraken = new PlayerRuntime("kraken", state, def);
  combat.add(kraken);
  // Pas de Fracas ni de bolts pendant ces essais, sauf quand un test les veut.
  brain = new BossBrain(combat, kraken, { x: OX, z: 0 }, { ...DEFAULT_CONTROL_RULES, bossSlamInterval: 60, bossBoltInterval: 60 });
  combat.onDamage = (source, target, amount) => {
    if (target === kraken) brain.onDamaged(source, amount);
  };
  combat.onHeal = (source, target, amount) => brain.onHealed(source, target, amount);
});

describe("Kraken", () => {
  it("prend pour cible celui qui lui a fait le plus de dégâts, et n'en change qu'au-delà de 10 % de plus au contact", () => {
    const a = spawn("a", "lame", 0, 0, 1.5);
    const b = spawn("b", "lame", 1, 0, -1.5);
    brain.onDamaged(a, 1000);
    run(0.1);
    assert.equal(kraken.targetId, "a");
    brain.onDamaged(b, 1050);
    run(0.1);
    assert.equal(kraken.targetId, "a");
    brain.onDamaged(b, 100);
    run(0.1);
    assert.equal(kraken.targetId, "b");
  });

  it("à distance, il faut 30 % de menace en plus pour lui prendre sa cible", () => {
    const tank = spawn("t", "gardien", 0, 0, 1.5);
    const mage = spawn("m", "arcaniste", 1, 0, 10);
    brain.onDamaged(tank, 1000);
    run(0.1);
    brain.onDamaged(mage, 1250);
    run(0.1);
    assert.equal(kraken.targetId, "t");
    brain.onDamaged(mage, 100);
    run(0.1);
    assert.equal(kraken.targetId, "m");
  });

  it("un soin donné à quelqu'un de sa table donne la moitié en menace au soigneur", () => {
    const a = spawn("a", "gardien", 0, 0, 1.5);
    const healer = spawn("h", "pretre", 0, 0, 8);
    brain.onDamaged(a, 100);
    brain.onHealed(healer, a, 400);
    assert.equal(brain.threat.get("h"), 200);
    // Soin sur quelqu'un qu'il ne connaît pas : rien.
    const other = spawn("o", "lame", 0, 20, 0);
    brain.onHealed(healer, other, 400);
    assert.equal(brain.threat.get("h"), 200);
  });

  it("si sa cible reste hors de son cercle, il replonge (insensible), rentre, oublie sa table et se régénère", () => {
    // Le Kraken est à 10 m de chez lui, sa cible à côté de lui ; puis sa cible s'éloigne hors de son cercle.
    kraken.state.z = 10;
    const a = spawn("a", "lame", 0, 0, 11.5);
    brain.onDamaged(a, 3000);
    kraken.state.hp = 10000;
    run(0.1);
    a.state.z = 30;
    run(2);
    // Pas tout de suite : il la poursuit jusqu'au bord de son cercle.
    assert.ok(!kraken.has("submerged"));
    run(2.5);
    assert.ok(kraken.has("submerged"));
    assert.equal(brain.threat.size, 0);
    const hp = kraken.state.hp;
    run(1);
    assert.ok(kraken.state.hp > hp + 500, `PV ${kraken.state.hp}`);
    // Revenu chez lui : plus replongé.
    run(8);
    assert.ok(!kraken.has("submerged"));
  });

  it("le Fracas des abysses blesse les ennemis autour de lui à la fin de l'incantation", () => {
    brain = new BossBrain(combat, kraken, { x: OX, z: 0 }, { ...DEFAULT_CONTROL_RULES, bossSlamInterval: 0.1, bossBoltInterval: 60 });
    const a = spawn("a", "lame", 0, 0, 1.5);
    const far = spawn("f", "arcaniste", 1, 0, 12);
    brain.onDamaged(a, 100);
    run(0.2);
    assert.equal(kraken.state.castAbility, "krakenSlam");
    const hpA = a.state.hp;
    run(DEFAULT_CONTROL_RULES.bossSlamWarning + 0.1);
    assert.ok(a.state.hp < hpA - 500, `Lame à ${a.state.hp}`);
    assert.equal(far.state.hp, far.state.maxHp);
  });

  it("frappé pendant son Fracas, il ne s'interrompt pas", () => {
    brain = new BossBrain(combat, kraken, { x: OX, z: 0 }, { ...DEFAULT_CONTROL_RULES, bossSlamInterval: 0.1, bossBoltInterval: 60 });
    const a = spawn("a", "lame", 0, 0, 1.5);
    brain.onDamaged(a, 100);
    run(0.2);
    assert.equal(kraken.state.castAbility, "krakenSlam");
    // Coup direct (pas un dot), comme une attaque automatique.
    (combat as unknown as { dealDamage(s: PlayerRuntime, t: PlayerRuntime, n: number, id: string, o: object): void }).dealDamage(a, kraken, 50, "auto", { melee: true });
    assert.equal(kraken.state.castAbility, "krakenSlam");
  });

  it("de loin, hors de son cercle, on ne lui prend pas sa cible", () => {
    const tank = spawn("t", "gardien", 0, 0, 1.5);
    const mage = spawn("m", "arcaniste", 1, 0, 25);
    brain.onDamaged(tank, 1000);
    run(0.1);
    brain.onDamaged(mage, 5000);
    run(0.1);
    assert.equal(kraken.targetId, "t");
    assert.ok(!kraken.has("submerged"));
  });

  it("sans cible, il prend celui qui a le plus de menace", () => {
    const x = spawn("x", "arcaniste", 0, 0, 8);
    const y = spawn("y", "lame", 1, 0, 1.5);
    brain.onDamaged(x, 1000);
    brain.onDamaged(y, 1050);
    run(0.1);
    assert.equal(kraken.targetId, "y");
  });

  it("une seconde Provocation, d'un autre Gardien, le met en tête de la table", () => {
    const g1 = spawn("g1", "gardien", 0, 0, 1.5);
    const g2 = spawn("g2", "gardien", 1, 0, -1.5);
    brain.onDamaged(g1, 1000);
    combat.setTarget("g1", "kraken");
    combat.useAbility("g1", "taunt");
    run(0.2);
    assert.equal(kraken.targetId, "g1");
    combat.setTarget("g2", "kraken");
    combat.useAbility("g2", "taunt");
    run(0.2);
    assert.equal(kraken.targetId, "g2");
    assert.ok((brain.threat.get("g2") ?? 0) > (brain.threat.get("g1") ?? 0));
  });

  it("ne se contrôle pas", () => {
    const bard = spawn("b", "barde", 0, 0, 5);
    combat.setTarget("b", "kraken");
    combat.useAbility("b", "mez");
    run(3);
    assert.ok(!kraken.has("mez"));
  });
});
