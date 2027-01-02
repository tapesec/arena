// Player return (decided 2026-12-10): reads, from the game's CloudWatch logs (/arena/events), the events that carry a
// visitor (an ID drawn at random in the browser), and prints, per arrival day, per source and per browser, the number
// of new players, the share who came back the next day (D1) and 7 days later (D7), and the share who finished a game
// on their arrival day. Then the funnel before the match, per source of the visit: home pages opened, "Play" and
// Discord clicks. Then the whole funnel, to a second match, in total, per device and per source. Developers' games ("?src=dev" links) and robots are not counted. Computation:
// packages/server/src/retention.ts.
//
// Usage: npm run retention [-- <days> [file.json]]   (default: the last 30 days, the log retention period)
//   file.json: also writes the figures there (no visitor ID), to keep them longer than the logs.
//   AWS_PROFILE (default lionnel-perso; without AWS_PROFILE, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY are taken from
//   the environment if set), AWS_REGION (default eu-west-3). Requires the AWS CLI, signed in.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { FUNNEL_LABELS, FUNNEL_QUERY, funnelBy, funnelRow, funnelShares } from "../packages/server/src/funnel";
import { DEV_SOURCE, retention, ROBOT_BROWSER, type Cohort, type VisitDay } from "../packages/server/src/retention";

const LOG_GROUP = "/arena/events";
// Row cap of a Logs Insights query.
const MAX_ROWS = 10_000;
const DAY_MS = 86_400_000;

process.on("uncaughtException", (error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

const days = Number(process.argv[2] ?? 30);
if (!Number.isInteger(days) || days < 1 || days > 30) throw new Error("Expected a number of days from 1 to 30 (log retention period).");

const KEYS = !process.env.AWS_PROFILE && !!process.env.AWS_ACCESS_KEY_ID;
const PROFILE = KEYS ? null : (process.env.AWS_PROFILE ?? "lionnel-perso");
const REGION = process.env.AWS_REGION ?? "eu-west-3";
function aws(args: string[]): unknown {
  try {
    const out = execFileSync("aws", [...(PROFILE ? ["--profile", PROFILE] : []), "--region", REGION, "--output", "json", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return JSON.parse(out);
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") throw new Error("AWS CLI not found: install it (aws --version must answer).");
    const detail = (error as { stderr?: string }).stderr?.trim() ?? String(error);
    throw new Error(`AWS call refused (${PROFILE ? `expired session? aws login --profile ${PROFILE}` : "invalid access keys?"}): ${detail}`);
  }
}

// Starts a Logs Insights query, waits for it, and returns its rows as field => value.
type Row = Record<string, string>;
function run(query: string, start: number, end: number): Row[] {
  const { queryId } = aws(["logs", "start-query", "--log-group-name", LOG_GROUP, "--start-time", String(start / 1000), "--end-time", String(Math.floor(end / 1000)), "--query-string", query]) as { queryId: string };
  for (;;) {
    const answer = aws(["logs", "get-query-results", "--query-id", queryId]) as { status: string; results: { field: string; value: string }[][] };
    if (answer.status === "Complete") {
      if (answer.results.length >= MAX_ROWS) console.warn(`Warning: ${MAX_ROWS} rows read, a query's cap; figures are incomplete. Shorten the period.`);
      return answer.results.map((cells) => Object.fromEntries(cells.map((cell) => [cell.field, cell.value])));
    }
    if (answer.status !== "Running" && answer.status !== "Scheduled") throw new Error(`CloudWatch query: ${answer.status}`);
    execFileSync("sleep", ["1"]);
  }
}

// Period read: whole days (UTC), from the midnight after "now minus the period" until now; the current day is not over
// (D1 and D7 are not counted on it).
const now = Date.now();
const today = Math.floor(now / DAY_MS);
const firstDay = today - days + 1;
const start = firstDay * DAY_MS;
// "2026-12-10 00:00:00.000" (UTC), the day bucket given by bin(1d): day since 1970.
const dayOfBin = (value: string) => Math.floor(Date.parse(`${value.replace(" ", "T")}Z`) / DAY_MS);

// One row per visitor and day they joined a game, then per visitor and day they finished one.
const joined = run(`filter event = "join" and ispresent(visitor)
| stats count(*) as games, max(results) as measured by visitor, since, src, browser, bin(1d)
| limit ${MAX_ROWS}`, start, now);
const finished = new Set(
  run(`filter event = "player_result" and ispresent(visitor) and left = "fin"
| stats count(*) as finished by visitor, bin(1d)
| limit ${MAX_ROWS}`, start, now).map((row) => `${row.visitor}|${dayOfBin(row["bin(1d)"])}`),
);
const playDays = new Set(joined.map((row) => `${row.visitor}|${dayOfBin(row["bin(1d)"])}`));
const visits: VisitDay[] = joined.map((row) => {
  const day = dayOfBin(row["bin(1d)"]);
  return { visitor: row.visitor, since: Number(row.since), day, src: row.src || "unknown", browser: row.browser || "unknown", // (A game begun before midnight and finished after it, with no other one that next day, counts for the day it began.)
    finished: finished.has(`${row.visitor}|${day}`) || (finished.has(`${row.visitor}|${day + 1}`) && !playDays.has(`${row.visitor}|${day + 1}`)), measured: Number(row.measured) === 1 };
});

const date = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
const { byDay, bySource, byBrowser, total } = retention(visits, firstDay, today, date);
const percent = (value: number | null) => (value === null ? "—" : `${Math.round(value * 100)} %`);
const table = (title: string, rows: Cohort[]) => {
  console.log(`\n${title}`);
  console.table(rows.map((c) => ({ "": c.key, "new players": c.newPlayers, "D1 return": percent(c.day1), "D7 return": percent(c.day7), "finished a game on day 1": percent(c.finishedFirstDay) })));
};
console.log(`Player return, arrivals from ${date(firstDay)} to today (${visits.length} play days read; "—": too early to tell, or not measured).`);
table("Per arrival day", byDay);
table("Per source", bySource);
table("Per browser (Safari erases storage after 7 days without a visit: its D7 may be underestimated)", byBrowser);
table("Whole period", [total]);

// Before the match: one session per opening of the home page. Its source is that of this visit; the tables above use the
// one of the player's very first visit.
const funnel = run(`filter event in ["home_view", "home_click"] and browser != "${ROBOT_BROWSER}" and (not ispresent(src) or src != "${DEV_SOURCE}")
| fields if(event = "home_view", if(auto = "play", "auto", "view"), button) as step, coalesce(src, "unknown") as source
| filter step in ["view", "auto", "play", "discord"]
| stats count_distinct(session) as sessions by source, step
| limit ${MAX_ROWS}`, start, now);
const sources = new Map<string, { view: number; auto: number; play: number; discord: number }>();
for (const row of funnel) {
  const counts = sources.get(row.source) ?? { view: 0, auto: 0, play: 0, discord: 0 };
  counts[row.step as keyof typeof counts] = Number(row.sessions);
  sources.set(row.source, counts);
}
const visitsBySource = [...sources].sort(([, a], [, b]) => b.view - a.view).map(([source, counts]) => ({ source, ...counts }));
console.log("\nHome page, sessions per source of the visit");
console.table(visitsBySource.map(({ source, view, auto, play, discord }) => ({ "": source, opened: view, "clicked Play": play, "Play / opened": percent(view ? play / view : null), "clicked Discord": discord, "started by the link": auto })));

// From the home page to a second match, in visits (see packages/server/src/funnel.ts).
const visitRows = run(FUNNEL_QUERY, start, now).map(funnelRow);
const conversion = { total: funnelBy(visitRows, () => "total"), bySource: funnelBy(visitRows, (r) => r.source), byDevice: funnelBy(visitRows, (r) => (r.phone ? "phone" : "computer")) };
console.log("\nConversion funnel, in visits (pages opened since the visit follows the player into the game)");
if (!conversion.total.length) console.log("No such visit yet.");
for (const counts of [...conversion.total, ...conversion.byDevice]) {
  console.log(`\n${counts.key}`);
  console.table(funnelShares(counts).map((s) => ({ "": FUNNEL_LABELS[s.step], visits: s.visits, "of the step before": percent(s.ofPrevious), "of the arrivals": percent(s.ofArrivals) })));
}
if (conversion.bySource.length) {
  console.log("\nPer source of the visit (share of the arrivals)");
  console.table(conversion.bySource.map((c) => ({ "": c.key, visits: c.arrived, ...Object.fromEntries(funnelShares(c).slice(1).map((s) => [FUNNEL_LABELS[s.step], percent(s.ofArrivals)])) })));
}

const file = process.argv[3];
if (file) {
  mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ from: date(firstDay), to: date(today), total, byDay, bySource, byBrowser, home: visitsBySource, conversion }, null, 1)}\n`);
  console.log(`Written: ${file}`);
}
