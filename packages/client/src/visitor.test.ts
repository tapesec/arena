import assert from "node:assert/strict";
import { test } from "node:test";
import { currentVisitor, dayOf, expireVisitor, knownVisitor, markDevBrowser, measureRefused, refuseMeasure, sourceOf, VISITOR_LIFETIME_DAYS, type VisitorStore } from "./visitor";

test("source: the src parameter first, else the referring site, else a direct visit", () => {
  assert.equal(sourceOf("?src=Reddit", "https://www.google.com/search?q=x", "winorwipe.com"), "reddit");
  assert.equal(sourceOf("", "https://www.crazygames.com/game/win-or-wipe?ref=1", "winorwipe.com"), "crazygames.com");
  // The referrer's path and query are never kept.
  assert.equal(sourceOf("", "https://old.reddit.com/r/WebGames/comments/abc", "winorwipe.com"), "old.reddit.com");
  assert.equal(sourceOf("", "", "winorwipe.com"), "direct");
  // Coming from our own site (another page of the game) is not a source.
  assert.equal(sourceOf("", "https://winorwipe.com/", "winorwipe.com"), "direct");
  // Unexpected characters removed, length capped.
  assert.equal(sourceOf("?src=<script>alert(1)</script>", "", "winorwipe.com"), "scriptalert1script");
  assert.equal(sourceOf(`?src=${"a".repeat(200)}`, "", "winorwipe.com").length, 64);
});

test("source: an IP address or an internal network name is not kept", () => {
  assert.equal(sourceOf("", "http://192.168.1.12:5175/", "winorwipe.com"), "other");
  assert.equal(sourceOf("", "https://intranet/portal", "winorwipe.com"), "other");
});

test("visit day: in days since 1970 (UTC)", () => {
  assert.equal(dayOf(Date.UTC(2026, 11, 10, 23, 59)), dayOf(Date.UTC(2026, 11, 10, 0, 0)));
  assert.equal(dayOf(Date.UTC(2026, 11, 11)) - dayOf(Date.UTC(2026, 11, 10)), 1);
});

// Simulated browser storage; "broken": everything refused (strict private browsing).
function memory(broken = false): VisitorStore & { value: string | null } {
  return {
    value: null,
    read() {
      return broken ? "\u0000" : this.value;
    },
    write(value) {
      if (!broken) this.value = value;
    },
  };
}
const NOW = Date.UTC(2026, 11, 10, 12);
const page = (search = "") => ({ search, hostname: "winorwipe.com" });

test("visitor: the same across games, renewed after 13 months, erased on page load past that age", () => {
  const store = memory();
  const first = currentVisitor(NOW, page("?src=reddit"), "", store)!;
  assert.equal(first.src, "reddit");
  assert.deepEqual(currentVisitor(NOW + 3 * 86_400_000, page(), "", store), first);
  const later = currentVisitor(NOW + VISITOR_LIFETIME_DAYS * 86_400_000, page(), "", store)!;
  assert.notEqual(later.id, first.id);
  // Page opened 13 months later: erased, even without a new game.
  expireVisitor(NOW + 2 * VISITOR_LIFETIME_DAYS * 86_400_000, store);
  assert.equal(store.value, "");
});

test("visitor: none without storage, none after opting out, and ?src=dev also marks a known visitor", () => {
  assert.equal(currentVisitor(NOW, page(), "", memory(true)), null);
  const store = memory();
  const known = currentVisitor(NOW, page(), "", store)!;
  assert.equal(currentVisitor(NOW, page("?src=dev"), "", store)!.src, "dev");
  assert.equal(currentVisitor(NOW, page(), "", store)!.id, known.id);
  assert.equal(currentVisitor(NOW, page(), "", store)!.src, "dev");
  refuseMeasure(true, store);
  assert.ok(measureRefused(store));
  assert.equal(currentVisitor(NOW, page(), "", store), null);
  refuseMeasure(false, store);
  assert.notEqual(currentVisitor(NOW, page(), "", store), null);
});

test("?src=dev: opening the page marks the browser, known or not, without a click on Play", () => {
  const fresh = memory();
  markDevBrowser(NOW, page("?src=dev"), fresh);
  assert.equal(knownVisitor(NOW, fresh)!.src, "dev");
  // Still marked on a later visit without the parameter.
  assert.equal(currentVisitor(NOW, page(), "", fresh)!.src, "dev");

  const store = memory();
  const known = currentVisitor(NOW, page("?src=reddit"), "", store)!;
  markDevBrowser(NOW, page("?src=Dev"), store);
  assert.deepEqual(knownVisitor(NOW, store), { ...known, src: "dev" });
});

test("opening the page: no ID without the developer link, and opting out is kept", () => {
  const store = memory();
  markDevBrowser(NOW, page(), store);
  markDevBrowser(NOW, page("?src=reddit"), store);
  assert.equal(store.value, null);
  refuseMeasure(true, store);
  markDevBrowser(NOW, page("?src=dev"), store);
  assert.ok(measureRefused(store));
  refuseMeasure(false, store);
});
