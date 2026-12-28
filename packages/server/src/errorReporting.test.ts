import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import * as Sentry from "@sentry/node";
import { PRIVACY } from "./errorReporting";

test("an error reported after a request does not carry its address (a Discord webhook is a secret)", async () => {
  const server = createServer((_req, res) => res.end("{}"));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const events: Sentry.Event[] = [];
  Sentry.init({ ...PRIVACY, dsn: "https://key@example.invalid/1", beforeSend: (event) => (events.push(event), null) });
  const { port } = server.address() as AddressInfo;
  // (Random: the report quotes the lines of code around the error.)
  const secret = randomUUID();
  await (await fetch(`http://127.0.0.1:${port}/api/webhooks/1/${secret}/messages/42`)).text();
  Sentry.captureException(new Error("unrelated"));
  await Sentry.flush(1000);
  server.close();
  server.closeAllConnections();
  await Sentry.close(100);
  assert.equal(events.length, 1);
  assert.equal(JSON.stringify(events).includes(secret), false);
});
