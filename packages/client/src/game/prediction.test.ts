import assert from "node:assert/strict";
import { test } from "node:test";
import { MOVE_SPEED, NO_INPUT, simulateMovement, type MoveInput, type MovementEffect } from "@arena/shared";
import { MovementPredictor, VelocityTracker, type ServerBody } from "./prediction";

// Serveur simulé : reçoit les commandes avec un délai, avance par tics de 50 ms avec le même calcul que le vrai.
class FakeServer {
  body: ServerBody = { x: 0, z: 0, facing: 0, lock: "", inputSeq: 0, inputTime: 0, effects: [] };
  private input: MoveInput = NO_INPUT;
  private inbox: { at: number; input: MoveInput; seq: number }[] = [];
  clock = 0;

  // step: time between two server steps (s). The real server aims at 50 ms and runs a little late (51 ms measured).
  constructor(
    private effects: MovementEffect[] = [],
    private step = 0.05,
  ) {
    this.body.effects = effects;
  }

  receive(at: number, input: MoveInput, seq: number) {
    this.inbox.push({ at, input, seq });
  }

  // Avance jusqu'à l'instant donné, tic par tic.
  runUntil(time: number) {
    while (this.clock + this.step <= time + 1e-9) {
      this.clock += this.step;
      for (const message of this.inbox.filter((m) => m.at <= this.clock)) {
        this.input = message.input;
        this.body = { ...this.body, inputSeq: message.seq, inputTime: 0 };
      }
      this.inbox = this.inbox.filter((m) => m.at > this.clock);
      const next = simulateMovement(this.body, this.input, this.step, { effects: this.effects, lock: "", target: null, confine: null });
      this.body = { ...this.body, x: next.x, z: next.z, facing: next.facing, inputTime: this.body.inputTime + this.step };
    }
  }
}

const FORWARD: MoveInput = { up: true, down: false, left: false, right: false };
const context = { target: null, targetVelocity: { x: 0, z: 0 }, targetAlive: false, confine: null, serverTime: 0 };

// Le client joue à 60 images par seconde ; ses commandes arrivent au serveur latency secondes plus tard, et il voit
// l'état du serveur latency secondes en retard.
function play(latency: number, commands: { at: number; input: MoveInput }[], duration: number, effects: MovementEffect[] = [], serverStep = 0.05) {
  const server = new FakeServer(effects, serverStep);
  // Distance covered on screen at each image.
  const steps: { at: number; length: number }[] = [];
  const predictor = new MovementPredictor();
  const snapshots: { at: number; body: ServerBody; time: number }[] = [];
  const frame = 1 / 60;
  let shown = { x: 0, z: 0, facing: 0 };
  let firstMoveAt: number | null = null;
  const pending = [...commands];
  for (let time = frame; time <= duration + 1e-9; time += frame) {
    while (pending.length && pending[0].at <= time) {
      const command = pending.shift()!;
      server.receive(time + latency, command.input, predictor.send(command.input));
    }
    server.runUntil(time);
    // The server sends its time rounded to the millisecond.
    snapshots.push({ at: time, body: server.body, time: Math.round(server.clock * 1000) });
    const seen = [...snapshots].reverse().find((s) => s.at <= time - latency) ?? snapshots[0];
    const before = shown;
    shown = predictor.update(frame, seen.body, { ...context, serverTime: seen.time }, true, shown) ?? shown;
    steps.push({ at: time, length: Math.hypot(shown.x - before.x, shown.z - before.z) });
    if (firstMoveAt === null && Math.hypot(shown.x, shown.z) > 1e-3) firstMoveAt = time;
  }
  server.runUntil(duration + latency + 1);
  return { shown, server: server.body, firstMoveAt, steps };
}

test("prédiction : fait bouger son personnage dès l'appui, sans attendre le serveur", () => {
  const { firstMoveAt } = play(0.12, [{ at: 0.1, input: FORWARD }], 1);
  assert.ok(firstMoveAt !== null && firstMoveAt < 0.15, `premier mouvement à ${firstMoveAt}`);
});

test("prédiction : finit là où le serveur l'a placé une fois les touches relâchées", () => {
  const commands = [
    { at: 0.1, input: FORWARD },
    { at: 0.7, input: { ...FORWARD, steer: true, yaw: Math.PI / 2 } },
    { at: 1.3, input: NO_INPUT },
  ];
  const { shown, server } = play(0.12, commands, 3);
  assert.ok(Math.hypot(shown.x - server.x, shown.z - server.z) < 0.05);
});

test("prédiction : tient compte d'un ralentissement", () => {
  const snare: MovementEffect = { kind: "snare", remaining: 10, duration: 10, value: 0.5 };
  const { shown, server } = play(0.12, [{ at: 0.1, input: FORWARD }, { at: 1.1, input: NO_INPUT }], 3, [snare]);
  assert.ok(Math.hypot(shown.x - server.x, shown.z - server.z) < 0.05);
  // One second at half speed.
  assert.ok(Math.abs(server.z - MOVE_SPEED / 2) < 0.5, `z = ${server.z}`);
});

// The server applies a command for a whole step as soon as it has it, even received at the very end of that step:
// on a fast connection it has then moved the character for longer than the player has held the key. Whenever the key
// is pressed, and however the server steps fall between the images, the character must run at an even pace.
test("prediction: runs at an even pace when the server is ahead of the time the key has been held", () => {
  const pace = MOVE_SPEED / 60;
  for (const latency of [0, 0.01, 0.03]) {
    for (const serverStep of [0.05, 0.051]) {
      for (const pressedAt of [0.101, 0.113, 0.127, 0.139, 0.148]) {
        const { steps } = play(latency, [{ at: pressedAt, input: FORWARD }], 3, [], serverStep);
        const running = steps.filter((step) => step.at > pressedAt + 0.6).map((step) => step.length);
        const shortest = Math.min(...running);
        const longest = Math.max(...running);
        assert.ok(
          shortest > 0.93 * pace && longest < 1.07 * pace,
          `latency ${latency}, server step ${serverStep}, key pressed at ${pressedAt}: steps from ${(shortest / pace).toFixed(2)} to ${(longest / pace).toFixed(2)} of the pace`,
        );
      }
    }
  }
});

// The first update that names a command must not pull the character back: until then the command was replayed from
// the image before it left, and the first reading of how far the server has got has to start from there too.
test("prediction: at full pace from the first steps, on a slower connection too", () => {
  const pace = MOVE_SPEED / 60;
  for (const latency of [0.03, 0.08]) {
    for (const pressedAt of [0.101, 0.127, 0.148]) {
      const { steps } = play(latency, [{ at: pressedAt, input: FORWARD }], 1, [], 0.051);
      const starting = steps.filter((step) => step.at > pressedAt + 0.05 && step.at < pressedAt + 0.5).map((step) => step.length);
      const shortest = Math.min(...starting);
      const longest = Math.max(...starting);
      assert.ok(shortest > 0.97 * pace && longest < 1.03 * pace, `latency ${latency}, key pressed at ${pressedAt}: steps from ${(shortest / pace).toFixed(2)} to ${(longest / pace).toFixed(2)} of the pace`);
    }
  }
});

// Mouse or thumb stick: the direction keeps changing, and a command leaves every 67 ms or so. Each update then names
// another command, applied for one server step: taken one update at a time, that says too little about how far the
// server has got (see the top of prediction.ts), and the character ran in jerks of a quarter of its pace.
test("prediction: runs at an even pace while the direction keeps changing", () => {
  const pace = MOVE_SPEED / 60;
  for (const latency of [0, 0.02, 0.06]) {
    const commands: { at: number; input: MoveInput }[] = [];
    for (let at = 0.11; at < 3; at += 4 / 60) commands.push({ at, input: { ...FORWARD, steer: true, yaw: at * 0.05 } });
    const { steps } = play(latency, commands, 3, [], 0.051);
    const running = steps.filter((step) => step.at > 0.9).map((step) => step.length);
    const shortest = Math.min(...running);
    const longest = Math.max(...running);
    assert.ok(shortest > 0.93 * pace && longest < 1.07 * pace, `latency ${latency}: steps from ${(shortest / pace).toFixed(2)} to ${(longest / pace).toFixed(2)} of the pace`);
  }
});

// Poursuite au stick (C) d'une cible qui fuit en ligne droite, sur un réseau irrégulier (mises à jour qui arrivent
// avec jusqu'à 40 ms de retard en plus, parfois deux à la fois) : le personnage doit la suivre à vitesse constante.
test("prédiction : suit au stick une cible en fuite sans à-coups", () => {
  const latency = 0.1;
  const speed = 4;
  const target = (t: number) => ({ x: 0, z: 3 + speed * t });
  let server: ServerBody = { x: 0, z: 0, facing: 0, lock: "stick", inputSeq: 0, inputTime: 0, effects: [] };
  const predictor = new MovementPredictor();
  const tracker = new VelocityTracker();
  const seq = predictor.send(NO_INPUT);
  const snapshots: { tick: number; arrival: number; body: ServerBody; target: { x: number; z: number } }[] = [];
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let tick = 0;
  const frame = 1 / 60;
  let shown = { x: 0, z: 0, facing: 0 };
  const speeds: number[] = [];
  for (let time = frame; time <= 4; time += frame) {
    while ((tick + 1) * 0.05 <= time + 1e-9) {
      tick++;
      const clock = tick * 0.05;
      // Le serveur vise la cible là où elle était au début du tic.
      const next = simulateMovement(server, NO_INPUT, 0.05, { effects: [], lock: "stick", target: target(clock - 0.05), confine: null });
      const acked = clock >= latency;
      server = { ...server, x: next.x, z: next.z, facing: next.facing, inputSeq: acked ? seq : 0, inputTime: acked ? server.inputTime + 0.05 : 0 };
      const previous = snapshots[snapshots.length - 1]?.arrival ?? 0;
      snapshots.push({ tick, arrival: Math.max(previous, clock + latency + random() * 0.04), body: server, target: target(clock) });
    }
    const seen = [...snapshots].reverse().find((s) => s.arrival <= time);
    if (!seen) continue;
    const before = shown;
    const velocity = tracker.update("cible", seen.target, seen.tick * 50);
    shown = predictor.update(frame, seen.body, { target: seen.target, targetVelocity: velocity, targetAlive: true, confine: null, serverTime: seen.tick * 50 }, true, shown) ?? shown;
    if (time > 1) speeds.push((shown.z - before.z) / frame);
  }
  const slowest = Math.min(...speeds);
  const fastest = Math.max(...speeds);
  assert.ok(slowest > speed - 0.2 && fastest < speed + 0.2, `vitesse affichée entre ${slowest} et ${fastest}`);
});

test("stick : s'arrête net derrière une cible immobile (sinon il resterait « en mouvement » et ne pourrait plus incanter)", () => {
  const target = { x: 0.37, z: 7.913 };
  for (const start of [{ x: 0, z: 0 }, { x: -3.21, z: 1.7 }, { x: 5.5, z: -2.3 }]) {
    let body = { ...start, facing: 0 };
    let moving = true;
    for (let tick = 0; tick < 200; tick++) {
      const next = simulateMovement(body, NO_INPUT, 0.05, { effects: [], lock: "stick", target, confine: null });
      moving = next.stickMoving;
      body = next;
    }
    assert.equal(moving, false);
  }
});
