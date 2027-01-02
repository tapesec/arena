import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FUNNEL_QUERY, funnelBy, funnelRow, funnelShares } from "./funnel";

const row = (source: string, phone: string, n: number[]) =>
  funnelRow({ source, phone, arrived: `${n[0]}`, clicked: `${n[1]}`, lobby: `${n[2]}`, started: `${n[3]}`, round2: `${n[4]}`, finished: `${n[5]}`, again: `${n[6]}` });

test("funnel: rows added up by source and by device, most visited first", () => {
  const rows = [row("itch", "0", [4, 3, 3, 2, 2, 1, 0]), row("direct", "1", [10, 6, 5, 4, 3, 2, 1]), row("itch", "1", [1, 0, 0, 0, 0, 0, 0])];
  assert.deepEqual(funnelBy(rows, (r) => r.source).map((g) => [g.key, g.arrived, g.clicked, g.again]), [["direct", 10, 6, 1], ["itch", 5, 3, 0]]);
  assert.deepEqual(funnelBy(rows, (r) => (r.phone ? "phone" : "computer")).map((g) => [g.key, g.arrived]), [["phone", 11], ["computer", 4]]);
});

test("funnel: shares of the step before and of the arrivals, none without anyone; missing cells count as 0", () => {
  const shares = funnelShares(row("direct", "1", [10, 5, 4, 0, 0, 0, 0]));
  assert.deepEqual(shares.slice(0, 5).map((s) => [s.step, s.visits, s.ofPrevious, s.ofArrivals]), [
    ["arrived", 10, null, 1], ["clicked", 5, 0.5, 0.5], ["lobby", 4, 0.8, 0.4], ["started", 0, 0, 0], ["round2", 0, null, 0],
  ]);
  assert.deepEqual(funnelRow({ arrived: "2" }), { source: "unknown", phone: false, arrived: 2, clicked: 0, lobby: 0, started: 0, round2: 0, finished: 0, again: 0 });
});

test("funnel: the CloudWatch dashboard counts the steps of a visit as npm run retention does", () => {
  const terraform = readFileSync(new URL("../../../infra/main/observability.tf", import.meta.url), "utf8");
  const steps = (query: string) => query.replace(/\s+/g, " ").trim().split(", if(phone")[0].split(" | stats count(*)")[0];
  assert.equal(steps(terraform.split("funnel_visits = <<-EOT")[1].split("EOT")[0]), steps(FUNNEL_QUERY));
});
