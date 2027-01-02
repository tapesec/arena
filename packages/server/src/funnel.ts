// Conversion funnel: from the home page to a second match, counted in visits (one opening of the page, see telemetry.ts,
// visitOf). The CloudWatch query is the one of the dashboard (infra/main/observability.tf, funnel_visits): change both.
// Read by scripts/retention.ts.
import { DEV_SOURCE, ROBOT_BROWSER } from "./retention";

export const FUNNEL_STEPS = ["arrived", "clicked", "lobby", "started", "round2", "finished", "again"] as const;
export type FunnelStep = (typeof FUNNEL_STEPS)[number];
export const FUNNEL_LABELS: Record<FunnelStep, string> = {
  arrived: "opened the home page",
  clicked: "clicked Play",
  lobby: "entered a lobby",
  started: "began a match",
  round2: "reached round 2",
  finished: "finished a match",
  again: "then played again",
};
export type Counts = Record<FunnelStep, number>;
export type FunnelRow = Counts & { source: string; phone: boolean };

// One row per source and device. Only the visits whose page also sends its visit with the games (linked): an older page
// would look like someone who never got into a lobby. (coalesce: a test on a field the event does not have empties the
// whole condition.) A match begun implies the
// steps before it, whose events may be older than the period read. Played again: back in a lobby after a finished match.
export const FUNNEL_QUERY = `filter ispresent(session)
| fields if(event = "home_view" and coalesce(linked, 0) = 1 and coalesce(src, "") != "${DEV_SOURCE}" and coalesce(browser, "") != "${ROBOT_BROWSER}", 1, 0) as is_view,
  if(event = "join" or (event = "player_result" and coalesce(round, 0) >= 1 and coalesce(left, "") in ["fin", "parti", "arret"]) or (event = "home_click" and coalesce(button, "") in ["play", "create", "join", "friends"]) or (event = "home_view" and coalesce(auto, "") = "play"), 1, 0) as is_click,
  if(event = "join" or (event = "player_result" and coalesce(round, 0) >= 1 and coalesce(left, "") in ["fin", "parti", "arret"]), 1, 0) as is_lobby, if(event = "join", toMillis(@timestamp), 0) as join_at,
  if((event = "player_result" and coalesce(round, 0) >= 1 and coalesce(left, "") in ["fin", "parti", "arret"]), 1, 0) as is_start,
  if(event = "player_result" and coalesce(round, 0) >= 2, 1, 0) as is_round2, if(event = "player_result" and coalesce(left, "") = "fin", 1, 0) as is_end,
  if(event = "player_result" and coalesce(left, "") = "fin", toMillis(@timestamp), 9999999999999) as end_at
| stats coalesce(max(is_view), 0) as viewed, coalesce(max(is_click), 0) as click, coalesce(max(is_lobby), 0) as lob, max(join_at) as last_join, min(end_at) as first_end,
  coalesce(max(is_start), 0) as begun, coalesce(max(is_round2), 0) as r2, coalesce(max(is_end), 0) as done, earliest(src) as source, earliest(mobile) as phone by session
| filter viewed = 1
| fields if(done = 1 and last_join > first_end, 1, 0) as more
| stats count(*) as arrived, sum(click) as clicked, sum(lob) as lobby, sum(begun) as started, sum(r2) as round2, sum(done) as finished, sum(more) as again by source, phone`;

export function funnelRow(row: Record<string, string>): FunnelRow {
  const counts = Object.fromEntries(FUNNEL_STEPS.map((step) => [step, Number(row[step] ?? 0)])) as Counts;
  return { ...counts, source: row.source || "unknown", phone: row.phone === "1" || row.phone === "true" };
}

// Rows added up by key, the most visited first.
export function funnelBy(rows: readonly FunnelRow[], keyOf: (row: FunnelRow) => string): (Counts & { key: string })[] {
  const groups = new Map<string, Counts & { key: string }>();
  for (const row of rows) {
    const key = keyOf(row);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { key, arrived: 0, clicked: 0, lobby: 0, started: 0, round2: 0, finished: 0, again: 0 }));
    for (const step of FUNNEL_STEPS) group[step] += row[step];
  }
  return [...groups.values()].sort((a, b) => b.arrived - a.arrived);
}

// Each step: visits, share of the step before, share of the arrivals. null: nobody to take a share of.
export function funnelShares(counts: Counts): { step: FunnelStep; visits: number; ofPrevious: number | null; ofArrivals: number | null }[] {
  const share = (n: number, of: number) => (of ? n / of : null);
  return FUNNEL_STEPS.map((step, i) => ({
    step,
    visits: counts[step],
    ofPrevious: i ? share(counts[step], counts[FUNNEL_STEPS[i - 1]]) : null,
    ofArrivals: share(counts[step], counts.arrived),
  }));
}
