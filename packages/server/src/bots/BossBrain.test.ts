import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { BOSS_RANGE_DEFAULT, BOSS_TEAM, BOSSES, CLASSES, CONTROL_RULES, DEFAULT_CONTROL_RULES, testArenaMap, useArena, type ClassDef, type ClassId } from "@arena/shared";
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

  it("ne bouge pas de son point, même quand sa cible est loin", () => {
    const a = spawn("a", "arcaniste", 0, 0, 20);
    brain.onDamaged(a, 100);
    run(2);
    assert.equal(kraken.state.x, OX);
    assert.equal(kraken.state.z, 0);
    assert.equal(kraken.targetId, "a");
  });

  it("tire son Jet des abysses sur sa cible jusqu'à sa portée : une salve de trois bolts, dégâts à l'impact puis poison", () => {
    brain = new BossBrain(combat, kraken, { x: OX, z: 0 }, { ...DEFAULT_CONTROL_RULES, bossSlamInterval: 60, bossBoltInterval: 8 });
    const a = spawn("a", "gardien", 0, 0, 25);
    brain.onDamaged(a, 100);
    let bolts = 0;
    const use = combat.useAbility.bind(combat);
    combat.useAbility = (id: string, abilityId: string) => {
      if (abilityId === "krakenBolt") bolts++;
      return use(id, abilityId);
    };
    // Première salve après un demi-intervalle (4 s), trois bolts à 0,6 s d'écart, plus leur vol ; la suivante à 12 s.
    run(7);
    assert.equal(bolts, 3);
    const lost = a.state.maxHp - a.state.hp;
    // Dégâts lus dans les règles du jeu (CONTROL_RULES, au chargement), pas dans celles données au cerveau.
    assert.ok(lost >= 3 * CONTROL_RULES.bossBoltDamage, `Gardien : ${lost} PV perdus`);
    assert.ok(a.has("poisoned"));
  });

  it("entre deux salves, il ne tire pas : plus de tir de base", () => {
    const a = spawn("a", "gardien", 0, 0, 25);
    brain.onDamaged(a, 100);
    // Salves toutes les 60 s dans ces essais (première à 30 s).
    run(10);
    assert.equal(a.state.hp, a.state.maxHp);
  });

  it("sa cible hors de portée : il passe au suivant de la table, et y revient quand elle revient", () => {
    const far = spawn("f", "arcaniste", 0, 0, BOSS_RANGE_DEFAULT + 5);
    const near = spawn("n", "lame", 1, 0, 10);
    brain.onDamaged(far, 2000);
    brain.onDamaged(near, 1000);
    run(0.1);
    assert.equal(kraken.targetId, "n");
    far.state.z = 20;
    run(0.1);
    assert.equal(kraken.targetId, "f");
  });

  it("personne à portée : il oublie sa table et se régénère", () => {
    const a = spawn("a", "lame", 0, 0, 5);
    brain.onDamaged(a, 3000);
    kraken.state.hp = 10000;
    run(0.1);
    a.state.z = BOSS_RANGE_DEFAULT + 10;
    run(2);
    assert.equal(brain.threat.size, 1);
    assert.equal(kraken.targetId, null);
    run(3);
    assert.equal(brain.threat.size, 0);
    assert.ok(kraken.state.hp > 10500, `PV ${kraken.state.hp}`);
  });

  it("Fracas des abysses : des colonnes d'eau sous ses cibles, qui blessent et projettent en l'air ceux restés dedans", () => {
    brain = new BossBrain(combat, kraken, { x: OX, z: 0 }, { ...DEFAULT_CONTROL_RULES, bossSlamInterval: 0.1, bossBoltInterval: 60 });
    const events: string[] = [];
    brain.onSpout = (event) => events.push(event.phase);
    const stay = spawn("s", "lame", 0, 0, 4);
    const leave = spawn("l", "arcaniste", 1, 0, -4);
    // Assez de PV pour encaisser la première salve du Jet des abysses puis la colonne.
    stay.state.maxHp = stay.state.hp = 5000;
    brain.onDamaged(stay, 100);
    run(0.5);
    assert.deepEqual(events, ["warn"]);
    assert.equal(kraken.state.castAbility, "krakenSlam");
    // L'un quitte son rond, l'autre reste.
    leave.state.z = -20;
    const hpStay = stay.state.hp;
    run(DEFAULT_CONTROL_RULES.bossSlamWarning + 0.1);
    assert.deepEqual(events.slice(0, 2), ["warn", "erupt"]);
    assert.ok(stay.state.hp < hpStay - 500, `Lame à ${stay.state.hp}`);
    assert.ok(stay.has("stun"));
    assert.equal(leave.state.hp, leave.state.maxHp);
  });

  it("Fracas des abysses : une colonne sous chaque ennemi assez proche, aucun Fracas sans personne d'assez près", () => {
    brain = new BossBrain(combat, kraken, { x: OX, z: 0 }, { ...DEFAULT_CONTROL_RULES, bossSlamInterval: 0.1, bossBoltInterval: 60 });
    const spots: { x: number; z: number }[][] = [];
    brain.onSpout = (event) => event.phase === "warn" && spots.push(event.spots);
    const far = spawn("f", "arcaniste", 0, 0, DEFAULT_CONTROL_RULES.bossSlamReach + 5);
    brain.onDamaged(far, 100);
    run(2);
    assert.equal(spots.length, 0);
    assert.equal(kraken.state.castAbility, "");
    // Deux s'approchent (et le lointain reste loin) : deux colonnes, sous eux seulement.
    const near = [spawn("n1", "lame", 1, 0, 3), spawn("n2", "gardien", 0, 2, -3)];
    run(1.2);
    assert.equal(spots.length, 1);
    assert.equal(spots[0].length, 2);
    for (const spot of spots[0]) assert.ok(near.some((p) => Math.hypot(p.state.x - spot.x, p.state.z - spot.z) < 0.5));
  });

  it("sans personne assez près pour son Fracas, il continue de tirer", () => {
    brain = new BossBrain(combat, kraken, { x: OX, z: 0 }, { ...DEFAULT_CONTROL_RULES, bossSlamInterval: 0.1, bossBoltInterval: 0.5 });
    const far = spawn("f", "arcaniste", 0, 0, DEFAULT_CONTROL_RULES.bossSlamReach + 5);
    brain.onDamaged(far, 100);
    const hp = far.state.hp;
    run(3);
    assert.ok(far.state.hp < hp, `PV ${far.state.hp}`);
  });

  it("frappé pendant son Fracas, il ne s'interrompt pas", () => {
    brain = new BossBrain(combat, kraken, { x: OX, z: 0 }, { ...DEFAULT_CONTROL_RULES, bossSlamInterval: 0.1, bossBoltInterval: 60 });
    const a = spawn("a", "lame", 0, 0, 1.5);
    brain.onDamaged(a, 100);
    run(0.5);
    assert.equal(kraken.state.castAbility, "krakenSlam");
    // Coup direct (pas un dot), comme une attaque automatique.
    (combat as unknown as { dealDamage(s: PlayerRuntime, t: PlayerRuntime, n: number, id: string, o: object): void }).dealDamage(a, kraken, 50, "auto", { melee: true });
    assert.equal(kraken.state.castAbility, "krakenSlam");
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

  it("ni Near sight ni silence ne le privent de ses tirs", () => {
    brain = new BossBrain(combat, kraken, { x: OX, z: 0 }, { ...DEFAULT_CONTROL_RULES, bossSlamInterval: 60, bossBoltInterval: 1 });
    const mage = spawn("m", "arcaniste", 0, 0, 20);
    const bard = spawn("b", "barde", 0, 0, 8);
    combat.setTarget("m", "kraken");
    combat.useAbility("m", "nearSight");
    combat.setTarget("b", "kraken");
    combat.useAbility("b", "silence");
    run(1);
    assert.ok(!kraken.has("nearSight"));
    assert.ok(!kraken.has("silenced"));
    brain.onDamaged(mage, 5000);
    const hp = mage.state.hp;
    run(1.5);
    assert.ok(mage.state.hp < hp, `Arcaniste à ${mage.state.hp}`);
  });

  it("ne se contrôle pas", () => {
    const bard = spawn("b", "barde", 0, 0, 5);
    combat.setTarget("b", "kraken");
    combat.useAbility("b", "mez");
    run(3);
    assert.ok(!kraken.has("mez"));
  });
});
