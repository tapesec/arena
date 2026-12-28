import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";

// Phone held upright: the game is played in landscape (shown only then, on a touch screen, see styles.css). Useful where the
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

export function RotateHint() {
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
      <div className="rotate-hint-icon" aria-hidden="true">
        📱
      </div>
      <div aria-live="polite">
        <p className="rotate-hint-title">{t("rotate.title")}</p>
        <p>{t("rotate.text")}</p>
      </div>
      <div className="rotate-hint-stuck">
        <p>
          <b>{t("rotate.stuck")}</b>
        </p>
        <p>{t("rotate.stuckText")}</p>
        {WAY_OUT && (
          <a className="rotate-hint-button" href={WAY_OUT.link(link)}>
            {t(WAY_OUT.text)}
          </a>
        )}
        {state === "byHand" ? (
          <input className="rotate-hint-link" readOnly autoFocus value={link} aria-label={t("party.link")} onFocus={(event) => event.target.select()} />
        ) : (
          <button type="button" className="rotate-hint-button" onClick={() => void copy()}>
            <span role="status">{t(state === "copied" ? "party.copied" : "rotate.copy")}</span>
          </button>
        )}
      </div>
    </div>
  );
}
