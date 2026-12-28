import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { homePoster } from "../pictures";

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

const UPRIGHT = "(orientation: portrait) and (pointer: coarse)";

export function RotateHint() {
  const [upright, setUpright] = useState(() => matchMedia(UPRIGHT).matches);
  useEffect(() => {
    const query = matchMedia(UPRIGHT);
    const update = () => setUpright(query.matches);
    update();
    // (Both: some browsers only tell one of them.)
    query.addEventListener("change", update);
    window.addEventListener("resize", update);
    return () => {
      query.removeEventListener("change", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return upright ? <Upright /> : null;
}

// A phone that turns: the fight on its screen lies on its side until it does.
function Phone() {
  return (
    <svg className="rotate-hint-phone" viewBox="-110 -110 220 220" aria-hidden="true">
      <defs>
        <linearGradient id="rotate-metal" x1="0" x2="1">
          <stop offset="0" stopColor="#8d8f98" />
          <stop offset="0.08" stopColor="#e4e5ea" />
          <stop offset="0.2" stopColor="#5e6069" />
          <stop offset="0.8" stopColor="#4b4d55" />
          <stop offset="0.93" stopColor="#c9cad1" />
          <stop offset="1" stopColor="#74767f" />
        </linearGradient>
        <linearGradient id="rotate-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="0.38" stopColor="#fff" stopOpacity="0.05" />
          <stop offset="0.39" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id="rotate-screen">
          <rect x="-44" y="-95" width="88" height="190" rx="12" />
        </clipPath>
      </defs>
      <g className="rotate-hint-turn">
        <g fill="#7d7f88">
          <rect x="-52.5" y="-58" width="3" height="11" rx="1.2" />
          <rect x="-52.5" y="-38" width="3" height="20" rx="1.2" />
          <rect x="-52.5" y="-13" width="3" height="20" rx="1.2" />
          <rect x="49.5" y="-32" width="3" height="31" rx="1.2" />
        </g>
        <rect x="-50.5" y="-101.5" width="101" height="203" rx="18.5" fill="url(#rotate-metal)" />
        <rect x="-48.3" y="-99.3" width="96.6" height="198.6" rx="16.5" fill="#050507" />
        <g clipPath="url(#rotate-screen)">
          <rect x="-44" y="-95" width="88" height="190" fill="#2a2140" />
          <image href={homePoster()} x="-95" y="-54" width="190" height="108" preserveAspectRatio="xMidYMid slice" transform="rotate(-90)" />
          <rect x="-44" y="-95" width="88" height="190" fill="url(#rotate-glass)" />
        </g>
        <rect x="-13" y="-90" width="26" height="7.5" rx="3.75" fill="#000" />
        <circle cx="8.5" cy="-86.2" r="1.7" fill="#1b2440" />
      </g>
    </svg>
  );
}

function Upright() {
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

  return (
    <div className="rotate-hint">
      <Phone />
      <h1>{t("rotate.title")}</h1>
      <p>{t("rotate.stuck")}</p>
      {WAY_OUT && (
        <a className="rotate-hint-button rotate-hint-main" href={WAY_OUT.link(link)}>
          {t(WAY_OUT.text)}
        </a>
      )}
      {state === "byHand" ? (
        <input className="rotate-hint-button rotate-hint-link" readOnly autoFocus value={link} aria-label={t("party.link")} onFocus={(event) => event.target.select()} />
      ) : (
        <button type="button" className={`rotate-hint-button rotate-hint-copy${WAY_OUT ? "" : " rotate-hint-main"}`} onClick={() => void copy()}>
          <span role="status">{t(state === "copied" ? "party.copied" : "rotate.copy")}</span>
        </button>
      )}
    </div>
  );
}
