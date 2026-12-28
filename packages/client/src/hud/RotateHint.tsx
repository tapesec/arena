import { useEffect, useRef, useState, type CSSProperties } from "react";
import { t } from "../i18n";
import { lobbyPicture } from "../pictures";
import { Plate, type Box } from "./lobby/Plate";

// Phone held upright: the game is played in landscape (shown only then, on a touch screen). Useful where the
// browser cannot lock the orientation (iPhone, iPad). An app that opens links in a window of its own, such as Discord, may
// never turn: the way out is the browser of the phone, with the link of the room if there is one.

const COPIED_MS = 2500;

// Android only: opens this page in Chrome, or in place if Chrome is missing.
export function chromeLink(href: string): string {
  const { host, pathname, search, protocol } = new URL(href);
  return `intent://${host}${pathname}${search}#Intent;scheme=${protocol.slice(0, -1)};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`;
}

// iPhone only: opens this page in Safari. Not documented by Apple, tried from Discord on an iPhone on 2026-12-28. (Safari
// rather than Chrome: always there, and the same engine.)
export function safariLink(href: string): string {
  return `x-safari-${href}`;
}

// The browser to go to, or null: the link is only copied. (Chrome and Firefox of the iPhone turn already.)
const UA = typeof navigator === "undefined" ? "" : navigator.userAgent;
const WAY_OUT = /Android/.test(UA) ? { text: "rotate.chrome", link: chromeLink } as const : /iPhone|iPod/.test(UA) && !/CriOS|FxiOS|EdgiOS/.test(UA) ? { text: "rotate.safari", link: safariLink } as const : null;

// Its own stage, held upright, scaled whole to the screen like the others (see lobby/Stage.tsx).
const WIDTH = 390;
const HEIGHT = 660;
const UPRIGHT = "(orientation: portrait) and (pointer: coarse)";
const measure = () => ({ upright: matchMedia(UPRIGHT).matches, scale: Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT, 1.6) });

export function RotateHint() {
  const [{ upright, scale }, setScreen] = useState(measure);
  useEffect(() => {
    const query = matchMedia(UPRIGHT);
    let later: ReturnType<typeof setTimeout>;
    // (Measured again a little later: some browsers tell before they have finished turning.)
    const update = () => {
      setScreen(measure());
      clearTimeout(later);
      later = setTimeout(() => setScreen(measure()), 300);
    };
    update();
    window.addEventListener("resize", update);
    query.addEventListener("change", update);
    return () => {
      clearTimeout(later);
      window.removeEventListener("resize", update);
      query.removeEventListener("change", update);
    };
  }, []);
  return upright ? <Upright scale={scale} /> : null;
}

const box = (top: number, width: number, height: number): Box => ({ left: (WIDTH - width) / 2, top, width, height });
const PANEL = box(278, 354, WAY_OUT ? 356 : 290);
const ACTION = box(414, 290, 66);
const SECOND = box(492, 290, 54);

function Upright({ scale }: { scale: number }) {
  const [state, setState] = useState<"idle" | "copied" | "byHand">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // (Read at each display: the address follows the room.)
  const link = location.href;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setState("copied");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setState("idle"), COPIED_MS);
    } catch {
      setState("byHand");
    }
  };

  const copyBox = WAY_OUT ? SECOND : ACTION;
  const materials = { "--nacre": `url("${lobbyPicture("nacre")}")`, "--obsidian": `url("${lobbyPicture("obsidian")}")` } as CSSProperties;
  return (
    <div className="lb lb-touch rotate-hint" data-camp={1} style={materials}>
      <div className="lb-backdrop" style={{ backgroundImage: `url("${lobbyPicture("dusk")}")` }} />
      <div className="lb-stage" style={{ width: WIDTH, height: HEIGHT, transform: `translate(-50%, -50%) scale(${scale})` }}>
        <svg className="rotate-hint-phone" viewBox="-80 -80 160 160" aria-hidden="true">
          <path className="rotate-hint-arrow" d="M52 -50 A72 72 0 0 1 72 6 M61 -4 L72 8 L82 -5" />
          <path className="rotate-hint-arrow" d="M-52 50 A72 72 0 0 1 -72 -6 M-61 4 L-72 -8 L-82 5" />
          <g className="rotate-hint-turn">
            <rect x="-29" y="-52" width="58" height="104" rx="10" />
            <path d="M-7 -44 H7" />
            <circle cx="0" cy="-15" r="9" className="rotate-hint-sun" />
            <path d="M5 7 A11 11 0 1 0 5 27 A9 9 0 1 1 5 7 Z" className="rotate-hint-moon" />
          </g>
        </svg>
        <h1 className="rotate-hint-title lb-title">{t("rotate.title")}</h1>
        <p className="rotate-hint-text">{t("rotate.text")}</p>
        <Plate kind="panel" camp={1} box={PANEL}>
          <div className="rotate-hint-stuck">
            <h2 className="lb-title">{t("rotate.stuck")}</h2>
            <p>{t("rotate.stuckText")}</p>
          </div>
        </Plate>
        {WAY_OUT && (
          <a className="rotate-hint-out" style={ACTION} href={WAY_OUT.link(link)}>
            <Plate kind="button" camp={1} hot box={{ ...ACTION, left: 0, top: 0 }} className="lb-title">
              {t(WAY_OUT.text)}
            </Plate>
          </a>
        )}
        {state === "byHand" ? (
          <input className="lb-party-link" style={copyBox} readOnly autoFocus value={link} aria-label={t("party.link")} onFocus={(event) => event.target.select()} />
        ) : (
          <Plate kind={WAY_OUT ? "bar" : "button"} camp={1} hot={!WAY_OUT} box={copyBox} className={`rotate-hint-copy${WAY_OUT ? "" : " lb-title"}`} button={{ onClick: () => void copy() }}>
            <span role="status">{t(state === "copied" ? "party.copied" : "rotate.copy")}</span>
          </Plate>
        )}
        <p className="rotate-hint-locked" style={{ top: copyBox.top + copyBox.height + 14 }}>
          {t("rotate.locked")}
        </p>
      </div>
    </div>
  );
}
