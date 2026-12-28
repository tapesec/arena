import { PARTY_PARAM, SKIRMISH_TEAM_SIZE, type PartyAnnounce } from "@arena/shared";
import { PARTY_PLACES, type Party } from "./party";

// Private rooms open to the players of the Discord server, when their host asks for it: one message per room in the
// channel of the webhook, kept up to date, taken away when the room empties. No name is shown (names are free text).

const REFRESH_MS = 5_000;
const TIMEOUT_MS = 10_000;
const SHUTDOWN_MS = 10_000;
// The same room cannot be announced again right away, and the server announces only so many rooms at a time.
const AGAIN_AFTER_MS = 60_000;
const WINDOW_MS = 10 * 60_000;
const MAX_PER_WINDOW = 10;
const MAX_AT_ONCE = 5;
// A lobby forgotten in a tab does not stay announced for ever.
const LIFETIME_MS = 3 * 60 * 60_000;
const COLOUR = 0xe9b44c;

interface Post {
  since: number;
  messageId: string | null;
  // Last text sent.
  sent: string;
  gone: boolean;
  // Request under way.
  work: Promise<void> | null;
}

// (Never the address: it is secret.)
const warn = (error: unknown) => console.warn("Discord announcement failed:", error instanceof Error ? error.name : "error");

export class Announcements {
  private readonly posts = new Map<Party, Post>();
  // Taken away, their message not deleted yet.
  private readonly leaving = new Map<Post, Party>();
  // When each room was last announced or taken away.
  private readonly last = new WeakMap<Party, number>();
  private recent: number[] = [];
  // Discord asked to wait.
  private pausedUntil = 0;
  private stopping = false;

  constructor(
    // Secret: whoever has it can write in the channel. null: no announcements.
    private readonly webhook: string | null,
    private readonly site: string,
    private readonly request: typeof fetch = (...args) => fetch(...args),
  ) {}

  stateOf(party: Party, now = Date.now()): PartyAnnounce {
    if (!this.webhook) return "";
    if (this.posts.has(party)) return "on";
    if (this.stopping) return "wait";
    this.recent = this.recent.filter((at) => now - at < WINDOW_MS);
    return this.posts.size >= MAX_AT_ONCE || this.recent.length >= MAX_PER_WINDOW || now - (this.last.get(party) ?? -Infinity) < AGAIN_AFTER_MS ? "wait" : "ready";
  }

  open(party: Party, now = Date.now()) {
    if (this.stateOf(party, now) !== "ready") return;
    this.recent.push(now);
    this.last.set(party, now);
    this.posts.set(party, { since: now, messageId: null, sent: "", gone: false, work: null });
    void this.refresh(now);
  }

  async close(party: Party, now = Date.now()): Promise<void> {
    const post = this.posts.get(party);
    if (!post) return;
    this.posts.delete(party);
    this.last.set(party, now);
    this.leave(party, post);
    await post.work;
    await this.sync(party, post, now);
  }

  // Every message up to date with its room.
  async refresh(now = Date.now()) {
    for (const [party, post] of [...this.posts]) {
      party.sweep(now);
      if (party.members.size === 0 || now - post.since >= LIFETIME_MS) void this.close(party, now);
    }
    if (now < this.pausedUntil) return;
    await Promise.all([...[...this.posts].map(([party, post]) => this.sync(party, post, now)), ...[...this.leaving].map(([post, party]) => this.sync(party, post, now))]);
  }

  // The server stops, its rooms close with it: what is still shown goes, as far as Discord answers in time. (After a crash,
  // a message stays: its link opens the room again, empty.)
  async closeAll(patience = SHUTDOWN_MS) {
    this.stopping = true;
    const deadline = Date.now() + patience;
    const work = async () => {
      await Promise.all([...this.posts.keys()].map((party) => this.close(party)));
      while (this.leaving.size > 0 && Date.now() < deadline) {
        await new Promise((done) => setTimeout(done, Math.min(500, patience)));
        await this.refresh();
      }
    };
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([work(), new Promise((done) => (timer = setTimeout(done, patience)))]);
    clearTimeout(timer);
  }

  start() {
    if (this.webhook) setInterval(() => void this.refresh(), REFRESH_MS).unref();
  }

  private leave(party: Party, post: Post) {
    post.gone = true;
    this.leaving.set(post, party);
  }

  // One request at a time for a message; one taken away while it was being sent is deleted right after.
  private sync(party: Party, post: Post, now: number): Promise<void> {
    return (post.work ??= this.step(party, post, now).finally(() => (post.work = null)));
  }

  private async step(party: Party, post: Post, now: number) {
    if (!post.gone && now >= this.pausedUntil) await this.write(party, post);
    if (post.gone && post.messageId && now >= this.pausedUntil) await this.erase(post);
    if (post.gone && !post.messageId) this.leaving.delete(post);
  }

  private async write(party: Party, post: Post) {
    const text = JSON.stringify(this.message(party, post));
    if (text === post.sent) return;
    const first = !post.messageId;
    // (undefined: no answer.)
    let status: number | undefined;
    try {
      const answer = await this.send(first ? "POST" : "PATCH", first ? "?wait=true" : `/messages/${post.messageId}`, text);
      status = answer.status;
      if (status === 429) return this.pause(answer);
      if (answer.ok) {
        if (first) post.messageId = ((await answer.json()) as { id: string }).id;
        post.sent = text;
        return;
      }
    } catch (error) {
      warn(error);
    }
    // An update is tried again at the next refresh. Not the message itself: it may be there already.
    if (!first && (status === undefined || status >= 500)) return;
    // Refused, or deleted by a moderator: over for this room.
    if (status !== undefined) console.warn(`Discord announcement refused (${status}).`);
    if (status === 404) post.messageId = null;
    if (this.posts.get(party) === post) this.posts.delete(party);
    this.leave(party, post);
  }

  private async erase(post: Post) {
    try {
      const answer = await this.send("DELETE", `/messages/${post.messageId}`);
      // (Busy or broken: tried again at the next refresh.)
      if (answer.status === 429) this.pause(answer);
      else if (answer.status < 500) post.messageId = null;
    } catch (error) {
      warn(error);
    }
  }

  private pause(answer: Response) {
    this.pausedUntil = Date.now() + Math.min(60, Number(answer.headers.get("retry-after")) || 10) * 1000;
  }

  private send(method: string, path: string, body?: string) {
    return this.request(this.webhook + path, { method, body, headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  }

  private message(party: Party, post: Post) {
    const taken = party.members.size;
    const full = taken >= PARTY_PLACES;
    const url = `${this.site}/?${PARTY_PARAM}=${party.code}`;
    const score = party.match?.score();
    const camps = `Dawn ${party.count(0)}/${SKIRMISH_TEAM_SIZE} · Dusk ${party.count(1)}/${SKIRMISH_TEAM_SIZE}`;
    const status = score ? `Round ${Math.max(1, score.round)}, Dawn ${score.wins0} - ${score.wins1} Dusk.${full ? "" : " Come in and you're in next round."}` : "In the lobby, about to play.";
    return {
      allowed_mentions: { parse: [] },
      embeds: [
        {
          title: full ? `Room full · ${taken}/${PARTY_PLACES}` : `Looking for players · ${taken}/${PARTY_PLACES}`,
          ...(!full && { url }),
          description: [status, camps, ...(full ? [] : [`**[Join the room](${url})**`]), `-# Opened <t:${Math.floor(post.since / 1000)}:R>`].join("\n"),
          color: COLOUR,
        },
      ],
    };
  }
}

const WEBHOOK = /^https:\/\/discord\.com\/api\/webhooks\/\d+\/[\w-]+$/;
export function cleanWebhook(value: string | undefined): string | null {
  if (!value) return null;
  if (WEBHOOK.test(value)) return value;
  console.warn("DISCORD_ROOMS_WEBHOOK is not the address of a Discord webhook: no announcements.");
  return null;
}

export const announcements = new Announcements(cleanWebhook(process.env.DISCORD_ROOMS_WEBHOOK), process.env.PUBLIC_URL ?? "https://twilightrift.io");
