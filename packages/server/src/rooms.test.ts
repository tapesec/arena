import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAT_MAX_LENGTH, MAX_WATCHERS, newPartyCode } from "@arena/shared";
import { addressOf } from "./address";
import { CLOSED_AFTER_MS, openParty, openRooms, partyToPlay } from "./party";
import { enterRoom, watchRoom } from "./rooms";
import { PartyRoom } from "./SkirmishRoom";

const MINUTE = 60_000;
const token = (n: number) => n.toString(16).padStart(32, "0");
// Each test at its own time, far from the others: the rooms of the one before are forgotten.
let day = 1;
const morning = () => ++day * 86_400_000;
let rooms = 0;

// The lobby of a party, without a server; the clock is that of the test.
function lobby(code: string, opener: number) {
  const room = new PartyRoom() as any;
  let update: (ms: number) => void = () => {};
  room.setSimulationInterval = (fn: (ms: number) => void) => (update = fn);
  room.setPatchRate = () => {};
  room.lock = async () => {};
  room.broadcast = () => {};
  room.clock = { setTimeout: () => {} };
  room.roomId = `lobby${++rooms}`;
  const clients: any[] = [];
  Object.defineProperty(room, "clients", { value: Object.assign(clients, { getById: (id: string) => clients.find((c) => c.sessionId === id) }) });
  room.onCreate({ code, token: token(opener) });
  const join = (n: number, address = `10.0.0.${n}`) => {
    const client: any = { sessionId: `${room.roomId}-${n}`, received: [] as string[], send: (type: string) => client.received.push(type) };
    client.leave = (reason: number) => {
      clients.splice(clients.indexOf(client), 1);
      room.onLeave(client, reason);
    };
    room.onAuth(client, {}, { headers: new Headers({ "x-forwarded-for": address }) });
    room.onJoin(client, { name: `P${n}`, code, token: token(n) });
    clients.push(client);
    return client;
  };
  const idOf = (client: any) => [...room.state.partyMembers].find(([, m]: any) => m.session === client.sessionId)?.[0];
  const host = () => room.state.partyMembers.get(room.state.partyHost)?.name;
  return { room, state: room.state, join, idOf, host, clients, tick: () => update(50) };
}
const fill = (code: string, players: number[], now: number, open = true) => {
  const party = openParty(code, now);
  if (open) party.password = "";
  for (const n of players) Object.assign(party.enter(token(n), `s${n}`, "x", `10.0.0.${n}`, now), { name: `P${n}`, team: n % 2 });
  return party;
};

test("Play: the fullest open room, then the oldest; full or locked ones never", () => {
  const now = morning();
  const small = fill(newPartyCode(), [1], now);
  const older = fill(newPartyCode(), [2, 3], now + 1);
  const newer = fill(newPartyCode(), [4, 5], now + 2);
  const full = fill(newPartyCode(), [6, 7, 8, 9, 10, 11], now + 3);
  const locked = fill(newPartyCode(), [12, 13, 14], now + 4, false);
  assert.equal(partyToPlay(token(50), "a", false, now + 5), older);
  assert.deepEqual(openRooms(now + 5).map((r) => r.id), [locked, older, newer, small, full].map((p) => p.id));
  assert.deepEqual(openRooms(now + 5)[0], { id: locked.id, host: "P12", camps: [2, 1], locked: true, match: null });
  assert.ok(!JSON.stringify(openRooms(now + 5)).includes(locked.code));
});

test("Play with no room: a new one open to all, shared by those who press it at the same moment", () => {
  const now = morning();
  const first = partyToPlay(token(1), "a", false, now);
  assert.equal(first.password, "");
  assert.equal(partyToPlay(token(2), "b", false, now + 1000), first);
  assert.equal(openRooms(now + 1000).length, 0);
  // Its first player never came.
  assert.notEqual(partyToPlay(token(3), "c", false, now + MINUTE), first);
  // Asked for: always a new one, that nobody else is sent to.
  const mine = partyToPlay(token(4), "d", true, now + 2 * MINUTE);
  assert.notEqual(partyToPlay(token(5), "e", false, now + 2 * MINUTE), mine);
});

test("password: asked from the list, never from a member, and tries are limited", () => {
  const now = morning();
  const party = fill(newPartyCode(), [1], now, false);
  party.password = "ruby42";
  const enter = (n: number, password: unknown, address: string, at = now) => enterRoom({ id: party.id, password }, token(n), address, at);
  assert.deepEqual(enter(2, " Ruby 42 ", "a"), { code: party.code });
  assert.deepEqual(enter(1, "", "a"), { code: party.code });
  for (const wrong of ["ruby41", "", undefined, { $ne: "" }]) assert.deepEqual(enter(2, wrong, "b"), { error: "wrong" });
  enter(2, "x", "b");
  // Five from this address: even the right one waits, not for the others.
  assert.deepEqual(enter(3, "ruby42", "b"), { error: "wait" });
  assert.deepEqual(enter(3, "ruby42", "c"), { code: party.code });
  assert.deepEqual(enter(3, "ruby42", "b", now + MINUTE), { code: party.code });
  // Twenty on this room, from anywhere.
  for (let i = 0; i < 15; i++) enter(4, "x", `z${i}`);
  assert.deepEqual(enter(5, "ruby42", "new"), { error: "wait" });
  party.activeAt = now + 10 * MINUTE;
  party.touch([...party.members.values()][0], now + 10 * MINUTE);
  assert.deepEqual(enter(5, "ruby42", "new", now + 10 * MINUTE), { code: party.code });
  assert.deepEqual(enterRoom({ id: "r999999" }, token(5), "a", now), { error: "gone" });
});

test("the host alone sets the access and turns players out, who do not come back", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: morning() });
  const code = newPartyCode();
  const { room, state, join, idOf } = lobby(code, 1);
  const host = join(1);
  const guest = join(2);
  const roommate = join(3, "10.0.0.1");
  assert.match(state.partyPassword, /^[a-z]+\d\d$/);
  room.messages.access(guest, { locked: false });
  assert.notEqual(state.partyPassword, "");
  room.messages.access(host, { locked: false });
  assert.equal(state.partyPassword, "");
  room.messages.access(host, { locked: true, password: "Été 2026 !" });
  assert.equal(state.partyPassword, "ete2026");

  room.messages.kick(guest, { id: idOf(host) });
  room.messages.kick(host, { id: idOf(host) });
  assert.equal(state.partyMembers.size, 3);
  room.messages.kick(host, { id: idOf(guest) });
  assert.deepEqual(guest.received, ["kicked"]);
  assert.equal(state.partyMembers.size, 2);
  assert.equal(state.humans0 + state.humans1, 2);
  assert.throws(() => join(2), /kicked/);
  // Another tab, from the same address; and the same tab from another one.
  const ask = (n: number, address: string) => PartyRoom.onAuth("", { code, token: token(n) }, { headers: new Headers({ "x-forwarded-for": address }) } as any);
  await assert.rejects(ask(22, "10.0.0.2"), /kicked/);
  await assert.rejects(ask(2, "10.9.9.9"), /kicked/);
  assert.equal(await ask(4, "10.0.0.4"), true);
  // Same address as the host, who stays: only the tab is refused.
  room.messages.kick(host, { id: idOf(roommate) });
  assert.equal(await ask(5, "10.0.0.1"), true);
});

test("a host who does nothing for a minute while someone is ready gives way", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: morning() });
  const { room, join, host, tick } = lobby(newPartyCode(), 1);
  const wait = (seconds: number) => {
    for (let i = 0; i < seconds; i++) (t.mock.timers.tick(1000), tick());
  };
  const first = join(1);
  const second = join(2);
  join(3);
  // Nobody waits for them.
  wait(300);
  assert.equal(host(), "P1");
  room.messages.ready(second, { ready: true });
  wait(50);
  room.messages.active(first);
  wait(50);
  assert.equal(host(), "P1");
  wait(12);
  assert.equal(host(), "P2");
  wait(200);
  assert.equal(host(), "P2");
});

test("a new host has their own minute, even if someone was already waiting", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: morning() });
  const { room, join, host, tick } = lobby(newPartyCode(), 1);
  const wait = (seconds: number) => {
    for (let i = 0; i < seconds; i++) (t.mock.timers.tick(1000), tick());
  };
  const first = join(1);
  join(2);
  room.messages.ready(join(3), { ready: true });
  wait(55);
  first.leave(4000);
  wait(50);
  assert.equal(host(), "P2");
  wait(12);
  assert.equal(host(), "P3");
});

test("a removed player frees the place even if the connection does not close; acting in the lobby counts as being there", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: morning() });
  const { room, state, join, idOf, host, tick } = lobby(newPartyCode(), 1);
  const first = join(1);
  const stuck = join(2);
  room.messages.ready(join(3), { ready: true });
  stuck.leave = () => {};
  room.messages.kick(first, { id: idOf(stuck) });
  assert.equal(state.players.has(stuck.sessionId), false);
  assert.equal(state.humans0 + state.humans1, 2);
  assert.equal(state.players.size, 6);
  // An older tab, which never says "active".
  for (let i = 0; i < 90; i++) {
    t.mock.timers.tick(1000);
    if (i % 20 === 0) room.messages.selectClass(first, { classId: "mage" });
    if (i % 20 === 0) room.messages.access(first, { locked: true });
    tick();
  }
  assert.equal(host(), "P1");
});

test("a stand-in who does nothing gives way, and the host finds their role again", () => {
  const now = morning();
  const party = fill(newPartyCode(), [1], now);
  const [host] = [...party.members.values()];
  party.lobbyId = "lobby";
  const enter = (n: number) => party.enter(token(n), `s${n}`, "lobby", `10.0.0.${n}`, now);
  const second = enter(2);
  const third = enter(3);
  assert.equal(party.leader(), second);
  party.handOver(third, now);
  assert.equal(party.leader(), third);
  assert.equal(party.host, host);
  enter(1);
  assert.equal(party.leader(), host);
  party.leave(token(1), "s1", true, now);
  party.sweep(now);
  assert.notEqual(party.leader(), third);
});

test("a lobby nobody touches leaves the list, then closes", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: morning() });
  const { room, join, tick } = lobby(newPartyCode(), 1);
  const alone = join(1);
  tick();
  t.mock.timers.tick(9 * MINUTE);
  assert.equal(openRooms().length, 1);
  t.mock.timers.tick(MINUTE);
  tick();
  assert.equal(openRooms().length, 0);
  room.messages.active(alone);
  assert.equal(openRooms().length, 1);
  t.mock.timers.tick(CLOSED_AFTER_MS);
  tick();
  assert.deepEqual(alone.received, ["idle"]);
  assert.equal(room.party.members.size, 0);
});

test("addresses: the first one given by nginx, a whole network in IPv6", () => {
  assert.equal(addressOf("1.2.3.4, 5.6.7.8", "127.0.0.1"), "1.2.3.4");
  assert.equal(addressOf(undefined, "::ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(addressOf("2a01:0e0a:12::1"), addressOf("2A01:E0A:12:0:ffff:1:2:3"));
  assert.notEqual(addressOf("2a01:e0a:12:1::1"), addressOf("2a01:e0a:12:2::1"));
  assert.equal(addressOf(null, undefined), "");
});

test("watching: no password, a seat for each, nothing that lets one in, never for a removed player", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: morning() });
  const code = newPartyCode();
  const { room, state, join, idOf, clients } = lobby(code, 1);
  const host = join(1);
  const removed = join(2);
  const { id } = openRooms()[0];
  const ask = (n: number, request: Record<string, unknown> = { id }, address = `10.1.0.${n}`) => watchRoom({ name: `W${n}`, ...request }, token(n), address);
  assert.deepEqual(await ask(50), { id, error: "waiting" });
  assert.deepEqual(await ask(50, { id: "r999999" }), { error: "gone" });
  room.messages.kick(host, { id: idOf(removed) });
  room.messages.launch(host);
  const held: any[] = [];
  // (Without a server, no seat is held for real.)
  const match = room.party.match;
  match.watch = ({ token: who, name }: any) => room.holdWatcherSeat(who, name, async (options: any) => (held.push(options), { sessionId: "s" }));
  assert.deepEqual(await ask(2, { id }, "10.9.9.9"), { id, error: "kicked" });
  assert.deepEqual(await ask(51, { id }, "10.0.0.2"), { id, error: "kicked" });
  assert.equal(held.length, 0);
  // Nor with a seat given just before.
  assert.throws(() => room.onJoin({ sessionId: "late", send: () => {} }, { token: token(2), name: "P2", watch: true }), /kicked/);

  // The state of the match no longer says how to come in, nor when it is over.
  assert.ok(state.party && state.party !== code);
  assert.equal(state.partyPassword, "");
  assert.ok(!JSON.stringify(state.toJSON()).includes(code));

  const watch = async (n: number) => {
    const answer: any = await ask(n);
    if (!answer.seat) return answer.error;
    const client: any = { sessionId: `w${held.length}`, received: [] as string[], send: (type: string) => client.received.push(type) };
    client.leave = (reason: number) => {
      clients.splice(clients.indexOf(client), 1);
      room.onLeave(client, reason);
    };
    room.onJoin(client, held.at(-1));
    clients.push(client);
    return client;
  };
  const players = state.players.size;
  const first = await watch(60);
  const second = await watch(61);
  assert.deepEqual([...state.watchers.values()].map((w: any) => [w.name, w.place]), [["W60", 0], ["W61", 1]]);
  // Neither a player nor a member of the room.
  assert.equal(state.players.size, players);
  assert.equal(room.party.members.size, 1);
  for (const type of ["enterMatch", "kick", "access", "ready", "selectClass", "toggleAttack", "input"]) await room.messages[type](first, {});
  assert.equal(state.watchers.size, 2);
  // A second tab takes over; a seat left is given again.
  const again = await watch(60);
  assert.deepEqual(first.received, ["elsewhere"]);
  assert.equal(state.watchers.get(again.sessionId).place, 0);
  second.leave(4000);
  assert.equal(state.watchers.size, 1);
  assert.equal(state.watchers.get((await watch(62)).sessionId).place, 1);
  for (let n = 63; state.watchers.size < MAX_WATCHERS; n++) await watch(n);
  assert.equal(await watch(90), "full");
  // Seats held count: asking again gives the same one, and they are free again if nobody comes.
  clients.find((c) => c.sessionId === again.sessionId).leave(4000);
  const before = held.length;
  assert.ok(((await ask(92)) as any).seat && ((await ask(92)) as any).seat);
  assert.equal(held.length, before + 1);
  assert.equal(await watch(93), "full");
  t.mock.timers.tick(16_000);
  await watch(93);
  assert.equal(state.watchers.size, MAX_WATCHERS);
  // Removed by the host: out of the stands too.
  match.expel(token(93));
  assert.equal(state.watchers.size, MAX_WATCHERS - 1);


  room.endMatch(0);
  assert.equal(state.partyPassword, "");
  assert.deepEqual(await ask(91), { id, error: "waiting" });
});

test("watching: a match its last player has left does not go on, and an idle lobby is still there for who waits", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: morning() });
  const { room, join, clients, tick } = lobby(newPartyCode(), 1);
  const host = join(1);
  const { id } = openRooms()[0];
  t.mock.timers.tick(11 * 60_000);
  assert.ok(!openRooms().some((r) => r.id === id));
  assert.deepEqual(await watchRoom({ id }, token(50), "10.1.0.50"), { id, error: "waiting" });

  room.messages.launch(host);
  let closed = 0;
  const told: string[] = [];
  room.disconnect = async () => closed++;
  room.broadcast = (type: string) => told.push(type);
  const client: any = { sessionId: "w", send: () => {}, leave: () => {} };
  room.onJoin(client, { token: token(50), name: "W", watch: true });
  clients.push(client);
  tick();
  assert.equal(closed, 0);
  host.leave(4000);
  tick();
  tick();
  assert.equal(closed, 1);
  assert.deepEqual(told.filter((type) => type === "abandoned"), ["abandoned"]);
  assert.equal(room.party.match, null);
  assert.deepEqual(await watchRoom({ id }, token(50), "10.1.0.50"), { error: "gone" });
});

test("chat: to all or to one's camp, whose sentences never reach the other one; cut, masked and slowed down", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: morning() });
  const { room, state, join } = lobby(newPartyCode(), 1);
  const [a, b, c] = [join(1), join(2), join(3)];
  const inbox = new Map<any, any[]>([[a, []], [b, []], [c, []]]);
  for (const [client, got] of inbox) client.send = (type: string, message: unknown) => (type === "chat" || type === "chatSlow") && got.push(message ?? type);
  const team = (client: any) => state.players.get(client.sessionId).team;
  const mates = [a, b, c].filter((x) => team(x) === team(a));
  const [foe] = [a, b, c].filter((x) => team(x) !== team(a));
  assert.ok(foe && mates.length > 0);
  const say = (message: unknown, from = a) => {
    t.mock.timers.tick(10_000);
    for (const got of inbox.values()) got.length = 0;
    room.messages.chat(from, message);
  };

  say({ text: " Salut  connard ", team: false });
  for (const got of inbox.values()) assert.deepEqual(got.map((m) => [m.name, m.camp, m.team, m.text]), [["P1", team(a), false, "Salut ***"]]);
  say({ text: "Je prends le Gardien", team: true });
  assert.equal(inbox.get(foe)!.length, 0);
  for (const mate of mates) assert.equal(inbox.get(mate)!.length, 1);
  // Its list says where a sentence goes, not who sends it.
  say({ phrase: "iHeal", team: false, text: "x" });
  assert.equal(inbox.get(foe)!.length, 0);
  assert.deepEqual([inbox.get(a)![0].phrase, inbox.get(a)![0].team, inbox.get(a)![0].text], ["iHeal", true, undefined]);
  for (const nothing of [null, {}, { text: "  " }, { text: 3 }, { phrase: "nope" }]) {
    say(nothing);
    assert.equal(inbox.get(a)!.length, 0);
  }
  say({ text: "a".repeat(5000) });
  assert.equal(inbox.get(foe)![0].text.length, CHAT_MAX_LENGTH);

  // Four in a row, then one every two seconds.
  say({ text: "1" });
  for (let i = 0; i < 5; i++) room.messages.chat(a, { text: "again" });
  assert.equal(inbox.get(foe)!.length, 4);
  assert.deepEqual(inbox.get(a)!.slice(4), ["chatSlow", "chatSlow"]);
  t.mock.timers.tick(2000);
  room.messages.chat(a, { text: "later" });
  assert.equal(inbox.get(foe)!.length, 5);

  // Nothing is kept, and nothing passes once the match has begun.
  assert.ok(!JSON.stringify(state.toJSON()).includes("later"));
  room.messages.launch(a);
  say({ text: "too late" });
  assert.equal(inbox.get(foe)!.length, 0);
});
