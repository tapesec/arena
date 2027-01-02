import { addressOf } from "./address";
import { telemetry } from "./telemetry";

// Robots that open the game as a player would, kept out of the measurements (conversion funnel, new players). The address
// is only looked at here, never written.
//
// Each time a link to the game is posted on YouTube, Google's "Google-Safety" fetches it, and within seconds three desktop
// Chromes open it too: one clicks "Play" after 20 s, enters a lobby and plays nothing. They do not say they are
// robots and do not come from Google's published ranges, but all came from this block (Bouygues Telecom, "INFRA"),
// which nobody else used in ten days of logs (read on 2027-01-02). Should they move, look for the addresses next to
// "Google-Safety" in /var/log/nginx/access.log.
// Networks as addressOf writes them: 2001:860:de00::/40.
const ROBOT_NETWORKS = /^2001:860:de[0-9a-f]{2}:/;
// Robots that say so: by convention, the address of a page about them ("+http://www.google.com/bot.html").
const ROBOT_AGENT = /Google-Safety|\+https?:\/\//i;

type Header = string | string[] | null | undefined;

export function isRobot(forwarded: Header, direct: string | undefined, userAgent: string | null | undefined): boolean {
  return ROBOT_NETWORKS.test(addressOf(forwarded, direct)) || ROBOT_AGENT.test(userAgent ?? "");
}

// An event about one visitor. A robot's is written under another name ("robot", the real one in "was"), without its visit
// or visitor: no query, metric or script counts it, and the dashboard still shows how many were set aside.
export function visitorEvent(robot: boolean, event: string, fields: NonNullable<Parameters<typeof telemetry>[1]>): void {
  if (!robot) return telemetry(event, fields);
  const { session: _session, visitor: _visitor, since: _since, ...rest } = fields;
  telemetry("robot", { was: event, ...rest });
}
