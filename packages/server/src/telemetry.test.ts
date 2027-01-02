import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { browserFamily, entryOf, sanitizeHomeEvent, snapshot, trackRoom, untrackRoom, visitOf, visitorOf } from "./telemetry";

describe("télémétrie", () => {
  it("reconnaît la famille de navigateur, sans garder le User-Agent", () => {
    const chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const headless = chrome.replace("Chrome/", "HeadlessChrome/");
    const edge = `${chrome} Edg/131.0.0.0`;
    const firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";
    const safariIphone =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
    assert.deepEqual(browserFamily(chrome), { browser: "Chrome", mobile: false });
    assert.deepEqual(browserFamily(headless), { browser: "HeadlessChrome", mobile: false });
    assert.deepEqual(browserFamily(edge), { browser: "Edge", mobile: false });
    assert.deepEqual(browserFamily(firefox), { browser: "Firefox", mobile: false });
    assert.deepEqual(browserFamily(safariIphone), { browser: "Safari", mobile: true });
    assert.deepEqual(browserFamily("curl/8.7.1"), { browser: "Autre", mobile: false });
    assert.deepEqual(browserFamily(undefined), { browser: "Inconnu", mobile: false });
  });

  it("relève les joueurs connectés et ceux en partie, toutes salles confondues", () => {
    trackRoom("salon", () => ({ humans: 3, inMatch: false }));
    trackRoom("partie", () => ({ humans: 2, inMatch: true }));
    assert.deepEqual(snapshot(), { online: 5, in_match: 2, matches: 1, rooms: 2 });
    untrackRoom("salon");
    untrackRoom("partie");
    assert.deepEqual(snapshot(), { online: 0, in_match: 0, matches: 0, rooms: 0 });
  });
});

describe("visitor ID (player return measurement)", () => {
  const today = 20797; // 2026-12-10
  const id = "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90";
  it("keeps a well-formed visitor, and only that", () => {
    assert.deepEqual(visitorOf({ name: "x", visitor: { id, since: today - 3, src: "reddit" } }, today), { visitor: id, since: today - 3, src: "reddit" });
    // Missing or corrupted source: the visitor counts, its source is unknown.
    assert.deepEqual(visitorOf({ visitor: { id, since: today, src: "<b>" } }, today), { visitor: id, since: today, src: "unknown" });
  });
  it("keeps the visit and what led into the room only if they are expected", () => {
    assert.deepEqual(visitOf({ session: id }), { session: id });
    assert.deepEqual(visitOf({ session: "x" }), {});
    assert.deepEqual(visitOf(undefined), {});
    assert.equal(entryOf({ from: "again" }), "again");
    assert.equal(entryOf({ from: "<b>" }), "unknown");
    assert.equal(entryOf(undefined), "unknown");
  });
  it("rejects an unexpected ID, day or shape", () => {
    assert.deepEqual(visitorOf({ name: "x" }, today), {});
    assert.deepEqual(visitorOf(null, today), {});
    assert.deepEqual(visitorOf({ visitor: "abc" }, today), {});
    assert.deepEqual(visitorOf({ visitor: { id: "not-a-uuid", since: today, src: "direct" } }, today), {});
    assert.deepEqual(visitorOf({ visitor: { id, since: today + 5, src: "direct" } }, today), {});
    assert.deepEqual(visitorOf({ visitor: { id, since: 100, src: "direct" } }, today), {});
    assert.deepEqual(visitorOf({ visitor: { id, since: "20797", src: "direct" } }, today), {});
  });
  it("garde des événements de l'accueil seulement les événements, boutons et champs prévus", () => {
    const session = "0d3c2b7a-1f2e-4c5d-8a9b-0c1d2e3f4a5b";
    const today = 20800;
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
    const visitor = { id: "11111111-2222-4333-8444-555555555555", since: 20799, src: "reddit" };
    assert.deepEqual(
      sanitizeHomeEvent({ event: "home_click", session, button: "play", seconds: 12.6, lang: "fr", src: "direct", visitor, name: "Lionel", ip: "1.2.3.4" }, iphone, today),
      // src : la source de cette visite, pas celle de la première visite du visiteur (reddit).
      { event: "home_click", session, browser: "Safari", mobile: true, seconds: 13, lang: "fr", button: "play", visitor: visitor.id, since: 20799, src: "direct" },
    );
    // Un événement ou un bouton inconnu, une session qui n'est pas un UUID : rien.
    assert.equal(sanitizeHomeEvent({ event: "join", session }, iphone, today), null);
    assert.equal(sanitizeHomeEvent({ event: "home_click", session, button: "admin" }, iphone, today), null);
    assert.equal(sanitizeHomeEvent({ event: "home_view", session: "x" }, iphone, today), null);
    // Valeurs hors bornes ignorées, l'événement gardé.
    assert.deepEqual(sanitizeHomeEvent({ event: "home_view", session, seconds: -1, auto: "hack", src: "a b", first: true, linked: true }, undefined, today), {
      event: "home_view",
      session,
      browser: "Inconnu",
      mobile: false,
      linked: 1,
      first: true,
    });
  });
});
