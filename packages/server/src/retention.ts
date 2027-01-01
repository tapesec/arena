// Player return (decided 2026-12-10): from the days each visitor (an ID drawn at random in the browser, see
// telemetry.ts, visitorOf) joined a game, the number of new players per arrival day, and the share who come back the
// next day (D1) and 7 days later (D7). Read by scripts/retention.ts.
//
// The arrival day is the one the server sees (first day the visitor joins a game), not the player's device day, whose
// clock may be off; the first-visit day sent by the browser only tells whether the player is new (within one day).

export interface VisitDay {
  visitor: string;
  // First-visit day according to the browser, and the day it joined a game, in days since 1970-01-01 (UTC).
  since: number;
  day: number;
  src: string;
  browser: string;
  // It finished a game that day.
  finished: boolean;
  // Whether the server was telling who finishes (the 3v3 did not before January 2027).
  measured: boolean;
}

export interface Cohort {
  // Arrival day, source or browser.
  key: string;
  newPlayers: number;
  // Came back the next day / 7 days later. null: too early to tell (that day is not over yet).
  day1: number | null;
  day7: number | null;
  // Share who finished a game on their arrival day. null: not measured then.
  finishedFirstDay: number | null;
}

// Source of developers' games ("?src=dev" links): never counted.
export const DEV_SOURCE = "dev";
// Automated browser (see browserFamily): a robot, never counted.
export const ROBOT_BROWSER = "HeadlessChrome";
// Allowed gap between the browser's first-visit day and the first day seen by the server.
const CLOCK_SLACK = 1;

interface Player {
  first: number;
  src: string;
  browser: string;
  days: Set<number>;
  finishedFirstDay: boolean;
  measured: boolean;
}

// New players of the period: arrived (first day seen) on or after firstDay, the first fully read day, and new
// according to their browser (an older visitor who came back during the period is not a new player).
function players(days: readonly VisitDay[], firstDay: number): Player[] {
  const byVisitor = new Map<string, { since: number; src: string; browser: string; days: Map<number, boolean>; measured: Set<number> }>();
  for (const visit of days) {
    if (visit.src === DEV_SOURCE || visit.browser === ROBOT_BROWSER) continue;
    let player = byVisitor.get(visit.visitor);
    if (!player) byVisitor.set(visit.visitor, (player = { since: visit.since, src: visit.src, browser: visit.browser, days: new Map(), measured: new Set() }));
    player.days.set(visit.day, (player.days.get(visit.day) ?? false) || visit.finished);
    if (visit.measured) player.measured.add(visit.day);
  }
  const result: Player[] = [];
  for (const player of byVisitor.values()) {
    const first = Math.min(...player.days.keys());
    if (first < firstDay || Math.abs(player.since - first) > CLOCK_SLACK) continue;
    result.push({ first, src: player.src, browser: player.browser, days: new Set(player.days.keys()), finishedFirstDay: player.days.get(first) ?? false, measured: player.measured.has(first) });
  }
  return result;
}

function cohort(key: string, group: Player[], today: number): Cohort {
  // D1 and D7 only count players for whom that day is already fully over.
  const share = (offset: number) => {
    const ripe = group.filter((p) => p.first + offset < today);
    return ripe.length ? ripe.filter((p) => p.days.has(p.first + offset)).length / ripe.length : null;
  };
  const measured = group.filter((p) => p.measured);
  return {
    key,
    newPlayers: group.length,
    day1: share(1),
    day7: share(7),
    finishedFirstDay: measured.length ? measured.filter((p) => p.finishedFirstDay).length / measured.length : null,
  };
}

// Per arrival day (most recent first), per source and per browser (most frequent first), and for the whole period.
// firstDay: first fully read day; today: the current day (not over yet).
export function retention(
  days: readonly VisitDay[],
  firstDay: number,
  today: number,
  dateOf: (day: number) => string,
): { byDay: Cohort[]; bySource: Cohort[]; byBrowser: Cohort[]; total: Cohort } {
  const all = players(days, firstDay);
  const group = (keyOf: (p: Player) => string) => {
    const groups = new Map<string, Player[]>();
    for (const p of all) groups.set(keyOf(p), [...(groups.get(keyOf(p)) ?? []), p]);
    return [...groups];
  };
  const byDay = group((p) => String(p.first))
    .sort(([a], [b]) => Number(b) - Number(a))
    .map(([day, list]) => cohort(dateOf(Number(day)), list, today));
  const byCount = (keyOf: (p: Player) => string) =>
    group(keyOf)
      .sort(([, a], [, b]) => b.length - a.length)
      .map(([key, list]) => cohort(key, list, today));
  return { byDay, bySource: byCount((p) => p.src), byBrowser: byCount((p) => p.browser), total: cohort("total", all, today) };
}
