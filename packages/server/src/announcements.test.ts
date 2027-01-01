import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PARTY_GRACE } from "@arena/shared";
import { ANNOUNCEMENT_PICTURES, Announcements, cleanWebhook } from "./announcements";
import { Party } from "./party";

const HOOK = "https://discord.com/api/webhooks/1/secret";
const settle = () => new Promise((done) => setTimeout(done, 5));

function setup(webhook: string | null = HOOK) {
  const calls: { method: string; path: string; body: any }[] = [];
  let status = 200;
  let hold: Promise<void> | null = null;
  const request = (async (url: string, init: RequestInit) => {
    calls.push({ method: init.method!, path: url.slice(HOOK.length), body: init.body ? JSON.parse(init.body as string) : null });
    await hold;
    return new Response(init.method === "DELETE" ? null : JSON.stringify({ id: "42" }), { status: init.method === "DELETE" && status === 200 ? 204 : status, headers: { "retry-after": "3" } });
  }) as typeof fetch;
  const party = new Party("ABCDEFGH", 0);
  const enter = (n: number, name = `P${n}`) => Object.assign(party.enter(`t${n}`, `s${n}`, "lobby"), { name, team: n % 2 });
  return { announcements: new Announcements(webhook, "https://game.test", request), calls, party, enter, setStatus: (s: number) => (status = s), setHold: (h: Promise<void> | null) => (hold = h) };
}

test("a room announced: one message, updated only when something changed, gone with the last player", async () => {
  const { announcements, calls, party, enter } = setup();
  enter(1, "@everyone");
  assert.equal(announcements.stateOf(party, 0), "ready");
  announcements.open(party, 0);
  assert.equal(announcements.stateOf(party, 0), "on");
  await settle();
  assert.deepEqual([calls.length, calls[0].method, calls[0].path], [1, "POST", "?wait=true&with_components=true"]);
  const text = JSON.stringify(calls[0].body);
  assert.match(text, /Room for 5 more/);
  assert.match(text, /🤖🤖🤖.*🟣🤖🤖/);
  assert.match(text, /https:\/\/game\.test\/\?party=ABCDEFGH&src=discord/);
  // The host is named, and cannot call everyone.
  assert.match(text, /everyone\*\* invites you/);
  assert.doesNotMatch(text, /@everyone/);
  assert.deepEqual(calls[0].body.allowed_mentions, { parse: [] });
  await announcements.refresh(1000);
  assert.equal(calls.length, 1);
  for (let n = 2; n <= 6; n++) enter(n);
  await announcements.refresh(2000);
  assert.deepEqual([calls[1].method, calls[1].path], ["PATCH", "/messages/42?with_components=true"]);
  // Full: nothing to click any more.
  assert.match(JSON.stringify(calls[1].body), /Full house/);
  assert.doesNotMatch(JSON.stringify(calls[1].body), /party=/);
  for (let n = 1; n <= 6; n++) party.leave(`t${n}`, `s${n}`, true, 3000);
  await announcements.refresh(4000);
  assert.equal(calls.some((c) => c.method === "DELETE"), false);
  await announcements.refresh(3000 + PARTY_GRACE * 1000);
  await settle();
  assert.deepEqual([calls.at(-1)!.method, calls.at(-1)!.path], ["DELETE", "/messages/42"]);
});

test("taken away while it is being sent: the message is deleted all the same", async () => {
  const { announcements, calls, party, enter, setHold } = setup();
  enter(1);
  let release = () => {};
  setHold(new Promise<void>((done) => (release = done)));
  announcements.open(party, 0);
  const closed = announcements.close(party, 10);
  release();
  await closed;
  assert.deepEqual(calls.map((c) => c.method), ["POST", "DELETE"]);
});

test("not again right away, nor too many rooms at once", async () => {
  const { announcements, party, enter } = setup();
  enter(1);
  announcements.open(party, 0);
  await settle();
  await announcements.close(party, 1000);
  assert.equal(announcements.stateOf(party, 2000), "wait");
  assert.equal(announcements.stateOf(party, 62_000), "ready");
  for (let i = 0; i < 9; i++) {
    const other = new Party(`ROOM${i}`, 0);
    announcements.open(other, 3000);
    await announcements.close(other, 3000);
  }
  assert.equal(announcements.stateOf(party, 62_000), "wait");
  assert.equal(announcements.stateOf(party, 700_000), "ready");
});

test("Discord says no: over for a refusal, tried again later when it is busy", async () => {
  const { announcements, calls, party, enter, setStatus } = setup();
  enter(1);
  setStatus(429);
  announcements.open(party, Date.now());
  await settle();
  assert.equal(announcements.stateOf(party), "on");
  await announcements.refresh(Date.now());
  assert.equal(calls.length, 1);
  setStatus(403);
  await announcements.refresh(Date.now() + 10_000);
  assert.equal(calls.length, 2);
  assert.notEqual(announcements.stateOf(party), "on");
});

test("without a webhook, or with a wrong one, no announcements", () => {
  const { announcements, calls, party } = setup(null);
  assert.equal(announcements.stateOf(party), "");
  announcements.open(party);
  assert.equal(calls.length, 0);
  assert.equal(cleanWebhook(undefined), null);
  assert.equal(cleanWebhook("https://example.com/api/webhooks/1/x"), null);
  assert.equal(cleanWebhook(HOOK), HOOK);
});

test("Discord out of reach when the room closes: the message is deleted later", async () => {
  const { announcements, calls, party, enter, setStatus } = setup();
  enter(1);
  announcements.open(party, 0);
  await settle();
  setStatus(503);
  await announcements.close(party, 1000);
  setStatus(200);
  await announcements.refresh(Date.now());
  await announcements.refresh(Date.now());
  assert.deepEqual(calls.map((c) => c.method), ["POST", "DELETE", "DELETE"]);
});

test("an update that fails is tried again; a first message without an answer is not (it may be there already)", async () => {
  const { announcements, calls, party, enter, setStatus } = setup();
  enter(1);
  announcements.open(party, Date.now());
  await settle();
  enter(2);
  setStatus(503);
  await announcements.refresh();
  assert.equal(announcements.stateOf(party), "on");
  setStatus(200);
  await announcements.refresh();
  assert.deepEqual(calls.map((c) => c.method), ["POST", "PATCH", "PATCH"]);
  const lost = setup();
  lost.enter(1);
  lost.setHold(Promise.reject(new Error("timeout")));
  lost.announcements.open(lost.party, Date.now());
  await settle();
  await lost.announcements.refresh();
  assert.equal(lost.calls.length, 1);
  assert.notEqual(lost.announcements.stateOf(lost.party), "on");
});

test("the server stops during a request, and Discord fails once: nothing is left behind", async () => {
  const { announcements, calls, party, enter, setStatus, setHold } = setup();
  enter(1);
  let release = () => {};
  setHold(new Promise<void>((done) => (release = done)));
  announcements.open(party, Date.now());
  const stopped = announcements.closeAll(2000);
  release();
  setStatus(200);
  await stopped;
  assert.deepEqual(calls.map((c) => c.method), ["POST", "DELETE"]);
});

test("five rooms announced at once at most", () => {
  const { announcements } = setup();
  const rooms = [1, 2, 3, 4, 5, 6].map((i) => new Party(`ROOM${i}`, 0));
  rooms.forEach((room, i) => (Object.assign(room.enter(`t${i}`, `s${i}`, "lobby"), { team: 0 }), announcements.open(room, 0)));
  assert.deepEqual(rooms.map((room) => announcements.stateOf(room, 0)), ["on", "on", "on", "on", "on", "wait"]);
});

test("Discord asks to wait: nothing is sent meanwhile, not even to take a message away", async () => {
  const { announcements, calls, party, enter, setStatus } = setup();
  enter(1);
  announcements.open(party, Date.now());
  await settle();
  enter(2);
  setStatus(429);
  await announcements.refresh();
  setStatus(200);
  await announcements.close(party);
  assert.deepEqual(calls.map((c) => c.method), ["POST", "PATCH"]);
  await announcements.refresh(Date.now() + 10_000);
  assert.deepEqual(calls.map((c) => c.method), ["POST", "PATCH", "DELETE"]);
});

test("the server stops: no new announcement, and no endless wait when Discord does not answer", async () => {
  const { announcements, calls, party, enter, setHold } = setup();
  enter(1);
  announcements.open(party, Date.now());
  await settle();
  let release = () => {};
  setHold(new Promise<void>((done) => (release = done)));
  const start = Date.now();
  const stopped = announcements.closeAll(100);
  const late = new Party("LATEROOM", 0);
  announcements.open(late);
  assert.equal(announcements.stateOf(late), "wait");
  await stopped;
  assert.ok(Date.now() - start < 1000);
  release();
  await settle();
  assert.deepEqual(calls.map((c) => c.method), ["POST", "DELETE"]);
});

test("the banners are published, and each room keeps its own, other than the last one", async () => {
  const manifest = JSON.parse(readFileSync(new URL("../../client/src/assets-manifest.json", import.meta.url), "utf8")) as Record<string, string>;
  const published = Object.entries(manifest).filter(([file]) => file.startsWith("pictures/announcements/"));
  assert.deepEqual(ANNOUNCEMENT_PICTURES, published.map(([, name]) => `https://assets.winorwipe.com/${name}`).sort());
  const { announcements, calls, party, enter } = setup();
  enter(1);
  const banner = (call: number) => calls[call].body.components[0].components[0].items[0].media.url as string;
  announcements.open(party, 0);
  await settle();
  enter(2);
  await announcements.refresh(1000);
  assert.equal(banner(1), banner(0));
  await announcements.close(party, 2000);
  announcements.open(party, 70_000);
  await settle();
  assert.notEqual(banner(3), banner(0));
});

test("the one who announced the room leaves: the next host is not named in their place", async () => {
  const { announcements, calls, party, enter } = setup();
  enter(1, "Vesna");
  enter(2, "Orrin");
  announcements.open(party, 0);
  await settle();
  party.leave("t1", "s1", false, 1000);
  assert.equal(party.host?.name, "Orrin");
  await announcements.refresh(2000);
  assert.match(JSON.stringify(calls[0].body), /Vesna/);
  assert.equal(calls.length, 2);
  assert.doesNotMatch(JSON.stringify(calls[1].body), /Vesna|Orrin|invites you/);
});
