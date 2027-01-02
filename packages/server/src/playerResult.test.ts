import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { SKIRMISH } from "@arena/shared";
import { SkirmishRoom } from "./SkirmishRoom";
import { snapshot } from "./telemetry";

// (The file is opened at the first event: see telemetry.ts.)
const folder = mkdtempSync(path.join(tmpdir(), "player-result-"));
process.env.TELEMETRY_FILE = path.join(folder, "events.log");
after(() => rmSync(folder, { recursive: true, force: true }));

const results = (room: string, event = "player_result") =>
  readFileSync(process.env.TELEMETRY_FILE!, "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter((e) => e.event === event && e.room === room);

const VISITOR = { id: "123e4567-e89b-42d3-a456-426614174000", since: Math.floor(Date.now() / 86_400_000), src: "yt-short-1" };
const VISIT = "0d3c2b7a-1f2e-4c5d-8a9b-0c1d2e3f4a5b";

// A match under way with one human, who has loaded the arena.
function play(roomId: string, address = "127.0.0.1") {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const room = new SkirmishRoom() as any;
  let update: (ms: number) => void = () => {};
  const client = { sessionId: "me", send: () => {}, leave: () => {} };
  Object.assign(room, {
    roomId, setPatchRate: () => {}, lock: async () => {}, broadcast: () => {}, disconnect: async () => {},
    setSimulationInterval: (fn: (ms: number) => void) => (update = fn),
    clock: { setTimeout: () => {}, setInterval: () => {}, clear: () => {} },
  });
  room.onCreate();
  room.clients.push(client);
  room.onAuth(client, { visitor: VISITOR, session: VISIT }, { headers: new Headers({ "user-agent": "Mozilla/5.0 Chrome/140.0", "x-forwarded-for": address }), ip: "127.0.0.1" });
  room.onJoin(client, { name: "Me", from: "again" });
  room.messages.loadProgress(client, { progress: 100 });
  for (let t = 0; t < SKIRMISH.lobby + 90 && room.state.phase !== "fighting"; t += 0.05) update(50);
  assert.equal(room.state.phase, "fighting");
  return { room, client };
}

test("player_result: a finished match, with its source, and nothing more when the player leaves the end screen", () => {
  const { room, client } = play("finished");
  for (let i = 0; i < 5; i++) room.messages.cast(client, { abilityId: "none" });
  room.endMatch(room.state.players.get("me").team);
  room.onLeave(client);
  const [result, ...others] = results("finished");
  assert.equal(others.length, 0);
  assert.deepEqual([result.left, result.won, result.active, result.visitor, result.src, result.browser], ["fin", true, 1, VISITOR.id, "yt-short-1", "Chrome"]);
  // The funnel: the visit from the lobby to the result, what led there, and the round reached.
  const [join] = results("finished", "join");
  assert.deepEqual([join.session, join.from], [VISIT, "again"]);
  assert.deepEqual([result.session, result.round], [VISIT, 1]);
});

test("robots: nothing they do in a room is counted, from the lobby to the end of the match", () => {
  // (The rooms of the other tests are never closed: only the difference counts.)
  const before = snapshot();
  const { room, client } = play("robot", "2001:860:de05:7::4");
  assert.equal(snapshot().online, before.online);
  assert.equal(snapshot().in_match, before.in_match);
  room.endMatch(0);
  room.onLeave(client);
  for (const event of ["join", "match_start", "player_result", "match_end"]) assert.equal(results("robot", event).length, 0, event);
  const robot = results("robot", "robot");
  assert.deepEqual(robot.map((e) => e.was), ["join", "match_start", "player_result", "match_end"]);
  assert.ok(robot.every((e) => !("session" in e) && !("visitor" in e)));
  const player = play("player");
  assert.equal(snapshot().online, (before.online as number) + 1);
  assert.equal(results("player", "match_start").length, 1);
  player.room.onLeave(player.client);
});

test("player_result: a player who leaves during the match, once, inactive if they did nothing", () => {
  const { room, client } = play("left");
  room.state.round = 2;
  room.onLeave(client);
  room.endMatch(0);
  const [result, ...others] = results("left");
  assert.equal(result.round, 2);
  assert.equal(others.length, 0);
  assert.deepEqual([result.left, result.won, result.active, result.src], ["parti", null, 0, "yt-short-1"]);
});

test("player_result: someone who comes in late is timed from their arrival; someone gone while loading is told apart", () => {
  const late = play("late");
  late.room.elapsedMs += 60_000;
  late.room.arrivedAt.set("me", late.room.elapsedMs - 2_000);
  late.room.onLeave(late.client);
  assert.equal(results("late")[0].seconds, 2);

  const { room, client } = play("loading");
  room.state.phase = "loading";
  room.matchStartedAt = null;
  room.onLeave(client);
  const [result, ...others] = results("loading");
  assert.equal(others.length, 0);
  assert.deepEqual([result.left, result.seconds, result.visitor], ["parti_chargement", 0, VISITOR.id]);
});
