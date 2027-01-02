import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { after, test } from "node:test";
import { homeEventsHandler } from "./homeEvents";
import { isRobot } from "./robots";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36";
const folder = mkdtempSync(path.join(tmpdir(), "robots-"));
// (Read at the first event written.)
process.env.TELEMETRY_FILE = path.join(folder, "events.log");
after(() => rmSync(folder, { recursive: true }));

test("robots: the link checkers' network, and those that say so", () => {
  assert.equal(isRobot("2001:860:de05:7::4", undefined, CHROME), true);
  assert.equal(isRobot("2001:0860:DE1c:6::5", undefined, CHROME), true);
  assert.equal(isRobot("66.102.8.73", undefined, "Google-Safety"), true);
  assert.equal(isRobot("66.249.64.1", undefined, "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"), true);
});

test("robots: players are not, neighbouring networks and odd phones included", () => {
  for (const address of ["2001:861:de05:7::4", "2001:860:df05:7::4", "2001:860:de:7::4", "2a01:e0a:12::1", "1.2.3.4"]) assert.equal(isRobot(address, undefined, CHROME), false, address);
  assert.equal(isRobot("1.2.3.4", undefined, "Mozilla/5.0 (Linux; Android 13; CUBOT P80) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Mobile Safari/537.36"), false);
  assert.equal(isRobot(undefined, undefined, undefined), false);
});

test("robots: their home screen events are written apart, without visit or visitor", async () => {
  const id = "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90";
  const send = (address: string) =>
    new Promise<void>((resolve) => {
      const req = Object.assign(new PassThrough(), { method: "POST", url: "/events", headers: { "x-forwarded-for": address, "user-agent": CHROME }, socket: {} });
      homeEventsHandler(req as never, { end: resolve } as never, () => assert.fail("not handled"));
      req.end(JSON.stringify({ event: "home_click", button: "play", session: id, src: "yt-link", visitor: { id, since: Math.floor(Date.now() / 86_400_000), src: "yt-link" } }));
    });
  await send("2001:860:de05:7::4");
  await send("1.2.3.4");
  const text = readFileSync(process.env.TELEMETRY_FILE!, "utf8");
  const [robot, player] = text.trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(robot.event, "robot");
  assert.equal(robot.was, "home_click");
  assert.equal(robot.src, "yt-link");
  for (const field of ["session", "visitor", "since"]) assert.equal(field in robot, false, field);
  assert.equal(player.event, "home_click");
  assert.equal(player.session, id);
  assert.equal(text.includes("2001:860"), false);
});
