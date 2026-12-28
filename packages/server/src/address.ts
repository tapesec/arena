// Address a visitor comes from, for the limits kept in memory (never logged). forwarded: "X-Forwarded-For", which nginx
// always writes itself from Cloudflare (deploy/nginx.conf); without nginx, the connection's own address. An IPv6 line has
// a whole block of addresses: only its network counts.
export function addressOf(forwarded: string | string[] | null | undefined, direct?: string): string {
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0].trim();
  const address = (first || direct || "").toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
  if (!address.includes(":")) return address;
  const [head, tail] = address.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const last = tail ? tail.split(":") : [];
    while (groups.length + last.length < 8) groups.push("0");
    groups.push(...last);
  }
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}
