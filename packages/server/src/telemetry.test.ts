import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NO_INPUT } from "@arena/shared";
import { ActionCounter, browserFamily, sanitizeBench, sanitizeHomeEvent, sanitizePerf, snapshot, trackRoom, untrackRoom, visitorOf } from "./telemetry";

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

  it("compte le début d'un déplacement, pas chaque entrée reçue pendant qu'il dure", () => {
    const actions = new ActionCounter();
    const forward = { ...NO_INPUT, up: true };
    for (let i = 0; i < 30; i++) actions.move("a", forward);
    assert.equal(actions.get("a"), 1);
    actions.move("a", NO_INPUT);
    actions.move("a", { ...NO_INPUT, left: true });
    assert.equal(actions.get("a"), 2);
    // Tourner la caméra sans bouger n'est pas une action.
    actions.move("a", NO_INPUT);
    actions.move("a", { ...NO_INPUT, yaw: 1.2 });
    assert.equal(actions.get("a"), 2);
  });

  it("additionne les autres actions et oublie un joueur parti", () => {
    const actions = new ActionCounter();
    for (let i = 0; i < 4; i++) actions.add("b");
    assert.equal(actions.get("b"), 4);
    actions.forget("b");
    assert.equal(actions.get("b"), 0);
  });

  it("relève les joueurs connectés et ceux en partie, toutes salles confondues", () => {
    trackRoom("salon", () => ({ humans: 3, inMatch: false }));
    trackRoom("partie", () => ({ humans: 2, inMatch: true }));
    assert.deepEqual(snapshot(), { online: 5, in_match: 2, matches: 1, rooms: 2 });
    untrackRoom("salon");
    untrackRoom("partie");
    assert.deepEqual(snapshot(), { online: 0, in_match: 0, matches: 0, rooms: 0 });
  });

  it("garde les performances d'affichage envoyées par le client, bornées et arrondies", () => {
    assert.deepEqual(sanitizePerf({ dpr: 2, scale: 1.5, fps: 57.4, fpsLow: 41.6, drops: 1, reverted: 1, extra: "x" }), {
      dpr: 2,
      scale: 1.5,
      fps: 57,
      fps_low: 42,
      drops: 1,
      reverted: 1,
    });
    // Vitesse de calcul de l'appareil : gardée si plausible, ignorée sinon (le reste du relevé compte toujours).
    assert.equal(sanitizePerf({ dpr: 2, scale: 1.5, fps: 30, fpsLow: 20, drops: 0, reverted: 0, cpuMs: 7.46 })?.cpu_ms, 7.5);
    assert.equal(sanitizePerf({ dpr: 2, scale: 1.5, fps: 30, fpsLow: 20, drops: 0, reverted: 0, cpuMs: -3 })?.cpu_ms, undefined);
    assert.equal(sanitizePerf({ dpr: 2, scale: 1.5, fps: 30, fpsLow: 20, drops: 0, reverted: 0, webgpu: 1 })?.webgpu, 1);
    assert.equal(sanitizePerf({ dpr: 2, scale: 1.5, fps: 30, fpsLow: 20, drops: 0, reverted: 0, webgpu: 0 })?.webgpu, 0);
    assert.equal(sanitizePerf({ dpr: 2, scale: 1.5, fps: 30, fpsLow: 20, drops: 0, reverted: 0, webgpu: "yes" })?.webgpu, undefined);
    assert.equal(sanitizePerf({ dpr: 2, scale: 1.5, fps: 1e9, fpsLow: 40, drops: 0, reverted: 0 }), null);
    assert.equal(sanitizePerf({ dpr: "2", scale: 1.5, fps: 60, fpsLow: 40, drops: 0, reverted: 0 }), null);
    assert.equal(sanitizePerf(null), null);
  });
});

describe("banc de mesure", () => {
  it("garde les étapes connues, aplaties et bornées", () => {
    const fields = sanitizeBench({
      results: [
        { step: "complet", fps: 18, ms: 55.4, msHigh: 80.2 },
        { step: "sans interface", fps: 41, ms: 24.1, msHigh: 30 },
        { step: "inconnue", fps: 99, ms: 1, msHigh: 1 },
        { step: "sans ombres", fps: -1, ms: "x", msHigh: 20 },
      ],
    });
    assert.deepEqual(fields, { full_fps: 18, full_ms: 55.4, full_ms_high: 80.2, no_hud_fps: 41, no_hud_ms: 24.1, no_hud_ms_high: 30, no_shadows_ms_high: 20 });
  });

  it("refuse un message sans résultats", () => {
    assert.equal(sanitizeBench({}), null);
    assert.equal(sanitizeBench({ results: [{ step: "inconnue", fps: 1 }] }), null);
  });
});

describe("détail des images", () => {
  it("garde les parties bien nommées, bornées et arrondies", () => {
    const perf = sanitizePerf({
      dpr: 3, scale: 1, fps: 21, fpsLow: 18, drops: 1, reverted: 0,
      breakdown: { ms_babylon: 12.34, ms_rives_particules: 1.26, draws: 412.4, "ms_<script>": 1, ms_rest: -2, autre: 5 },
    });
    assert.deepEqual(perf, { dpr: 3, scale: 1, fps: 21, fps_low: 18, drops: 1, reverted: 0, ms_babylon: 12.3, ms_rives_particules: 1.3, draws: 412 });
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
    assert.deepEqual(sanitizeHomeEvent({ event: "home_view", session, seconds: -1, auto: "hack", src: "a b", first: true }, undefined, today), {
      event: "home_view",
      session,
      browser: "Inconnu",
      mobile: false,
      first: true,
    });
  });
});
