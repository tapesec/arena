// Chat of the lobby (gdd-3v3.md, "Chat du salon"; mockup validated on 2026-12-28). Computer: a field under the
// characters, the last messages above it for a moment, the whole thread while one writes. Phone: a button, and the thread
// over the lobby; the field is at the top of the screen as soon as the keyboard is there, which covers the rest.
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type FormEvent, type KeyboardEvent, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { CHAT_MAX_LENGTH, CHAT_PHRASES, cutChat } from "@arena/shared";
import { audio } from "../../audio/AudioManager";
import { UI_SOUNDS } from "../../game/commonSounds";
import { t } from "../../i18n";
import { useHudStore, type ChatLine, type PartyFrame } from "../../store";
import { IS_TOUCH } from "../../touch";

const EMOJIS = ["👋", "😄", "😂", "😎", "😅", "😮", "😢", "😡", "👍", "👎", "👏", "🙏", "💪", "❤️", "🔥", "⚔️", "🛡️", "✨", "☀️", "🌙", "💀", "🏆", "🎉", "🤝"];
// How long a message stays above the field (see .lb-chat-rest).
const SHOWN_MS = 12_000;
const click = () => audio.play(UI_SOUNDS.click);
// Pressed without taking the focus from the field.
const hold = (event: PointerEvent) => event.preventDefault();

function Line({ line, onName }: { line: ChatLine; onName?: (line: ChatLine) => void }) {
  const name = <b data-side={line.camp}>{line.name}</b>;
  // (Written from right to left, it does not turn the rest of the line around.)
  const text = <bdi>{line.phrase ? t(`chat.phrase.${line.phrase}`) : line.text}</bdi>;
  return (
    <>
      {line.team && <span className="lb-chat-team">{t("chat.team")}</span>}
      {onName ? (
        <button type="button" title={t("chat.muteName", { name: line.name })} aria-label={t("chat.muteName", { name: line.name })} onClick={() => onName(line)}>
          {name}
        </button>
      ) : (
        name
      )}{" "}
      {text}
    </>
  );
}

// One of the last messages, gone after a moment. (Its age when it is drawn: a lobby opened again does not show old ones.)
function Passing({ line }: { line: ChatLine }) {
  const [age] = useState(() => Date.now() - line.at);
  if (age >= SHOWN_MS) return null;
  return (
    <li style={{ animationDelay: `${SHOWN_MS - 1000 - age}ms` }}>
      <span>
        <Line line={line} />
      </span>
    </li>
  );
}

// The messages, scrolled to the last one unless one reads further up.
function Thread({ lines, selfId, onName }: { lines: ChatLine[]; selfId?: string; onName: (line: ChatLine) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const [more, setMore] = useState(false);
  const last = lines.at(-1);
  const toEnd = () => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
    atEnd.current = true;
    setMore(false);
  };
  useLayoutEffect(() => {
    if (!last) return;
    if (atEnd.current || last.from === selfId) toEnd();
    else setMore(true);
  }, [last?.n]);
  // (The keyboard of a phone leaves less room.)
  useEffect(() => {
    const observer = new ResizeObserver(() => atEnd.current && toEnd());
    if (list.current) observer.observe(list.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="lb-chat-thread">
      <div
        ref={list}
        role="log"
        aria-label={t("chat.label")}
        tabIndex={-1}
        onScroll={({ currentTarget: e }) => {
          atEnd.current = e.scrollHeight - e.scrollTop - e.clientHeight < 12;
          if (atEnd.current) setMore(false);
        }}
      >
        {lines.length === 0 && <p>{t("chat.empty")}</p>}
        {lines.map((line) => (
          <p key={line.n}>
            <Line line={line} onName={line.from === selfId ? undefined : onName} />
          </p>
        ))}
      </div>
      {more && (
        <button type="button" className="lb-chat-newest" onPointerDown={hold} onClick={toEnd}>
          {t("chat.newest")} ↓
        </button>
      )}
    </div>
  );
}

export function LobbyChat({ party, camp }: { party: PartyFrame; camp: number }) {
  const actions = useHudStore((s) => s.actions);
  const all = useHudStore((s) => (s.chatParty === s.party ? s.chat : NONE));
  const muted = useHudStore((s) => (s.chatParty === s.party ? s.chatMuted : NOBODY));
  const toTeam = useHudStore((s) => s.chatToTeam);
  const seen = useHudStore((s) => s.chatSeen);
  const slow = useHudStore((s) => s.chatSlow);
  const [open, setOpen] = useState(false);
  // Phone: the keyboard is there.
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const [emojis, setEmojis] = useState(false);
  const [muting, setMuting] = useState<ChatLine | null>(null);
  const [warned, setWarned] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const sent = useRef("");

  const selfId = party.members.find((m) => m.isSelf)?.id;
  const lines = all.filter((line) => !muted.includes(line.from));
  const last = lines.at(-1);
  const unread = lines.filter((line) => line.n > seen && line.from !== selfId).length;
  const hidden = party.members.filter((m) => muted.includes(m.id));

  useEffect(() => {
    if (open && last) useHudStore.setState({ chatSeen: last.n });
  }, [open, last?.n]);

  // Refused, too soon after the others: the text comes back.
  const firstSlow = useRef(slow);
  useEffect(() => {
    if (slow === firstSlow.current) return;
    setDraft((now) => now || sent.current);
    setWarned(true);
    const timer = setTimeout(() => setWarned(false), 3000);
    return () => clearTimeout(timer);
  }, [slow]);

  // Computer: Enter goes to the field, except on a button reached with the keyboard. (One just clicked keeps the focus:
  // Enter would press it again.)
  useEffect(() => {
    if (IS_TOUCH) return;
    let byKeyboard = false;
    const pointer = () => (byKeyboard = false);
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Tab") byKeyboard = true;
      if (event.key !== "Enter" || event.repeat || event.isComposing) return;
      const active = document.activeElement;
      if (active instanceof HTMLInputElement || (active instanceof HTMLButtonElement && root.current?.contains(active)) || (byKeyboard && active !== document.body)) return;
      event.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("keydown", key, true);
    };
  }, []);

  const close = () => {
    setOpen(false);
    setTyping(false);
    setEmojis(false);
    setMuting(null);
    if (root.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  };
  const send = (event?: FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!text) return;
    sent.current = text;
    actions?.chat({ text, team: toTeam });
    setDraft("");
    setEmojis(false);
  };
  const setTeam = (team: boolean) => useHudStore.setState({ chatToTeam: team });
  const onKeyDown = (event: KeyboardEvent) => {
    // (Choosing among the words an input method proposes.)
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
    }
    // (With Shift, it leaves the field as anywhere else.)
    if (event.key === "Tab" && !event.shiftKey && event.target === input.current) {
      event.preventDefault();
      setTeam(!toTeam);
    }
  };
  const addEmoji = (emoji: string) => {
    const field = input.current;
    const at = typing || !IS_TOUCH ? (field?.selectionStart ?? draft.length) : draft.length;
    const next = draft.slice(0, at) + emoji + draft.slice(at);
    if ([...next].length > CHAT_MAX_LENGTH) return;
    flushSync(() => setDraft(next));
    field?.setSelectionRange(at + emoji.length, at + emoji.length);
  };
  // Phone: the field shows at the top, then takes the focus, in the same press: the keyboard only comes that way.
  const write = () => {
    flushSync(() => setTyping(true));
    input.current?.focus({ preventScroll: true });
  };
  const doneTyping = () => {
    setTyping(false);
    // (The iPhone leaves the page where it had slid.)
    window.scrollTo(0, 0);
  };
  // (Android closes the keyboard with its back button and leaves the focus in the field.)
  useEffect(() => {
    const view = window.visualViewport;
    if (!typing || !view) return;
    const full = view.height;
    let lowest = full;
    const resize = () => {
      lowest = Math.min(lowest, view.height);
      if (lowest < full * 0.8 && view.height > full * 0.9) input.current?.blur();
    };
    view.addEventListener("resize", resize);
    return () => view.removeEventListener("resize", resize);
  }, [typing]);
  const askMute = (line: ChatLine) => {
    click();
    setMuting(line);
  };

  const choice = (
    <div className="lb-chat-to" role="group" aria-label={t("chat.to")}>
      {[false, true].map((team) => (
        <button key={String(team)} type="button" aria-pressed={team === toTeam} onPointerDown={hold} onClick={() => (click(), setTeam(team))}>
          {t(team ? "chat.team" : "chat.all")}
        </button>
      ))}
    </div>
  );
  const emojiButton = (
    <button type="button" className="lb-chat-emoji" aria-label={t("chat.emojis")} aria-expanded={emojis} onPointerDown={hold} onClick={() => (click(), setEmojis(!emojis), setOpen(true), IS_TOUCH || input.current?.focus())}>
      🙂
    </button>
  );
  const field = (
    <input
      ref={input}
      value={draft}
      placeholder={t(IS_TOUCH ? "chat.writeTouch" : "chat.write")}
      aria-label={t("chat.write")}
      autoComplete="off"
      enterKeyHint="send"
      onChange={(event) => setDraft(cutChat(event.target.value))}
      onBlur={IS_TOUCH ? doneTyping : undefined}
    />
  );
  const tools = muting ? (
    <div className="lb-chat-ask">
      <span>{t("chat.muteAsk", { name: muting.name })}</span>
      <button
        type="button"
        onClick={() => {
          click();
          useHudStore.getState().muteChat(muting.from, true);
          setMuting(null);
          input.current?.focus();
        }}
      >
        {t("chat.mute")}
      </button>
      <button type="button" onClick={() => (click(), setMuting(null), input.current?.focus())}>
        {t("chat.keep")}
      </button>
    </div>
  ) : emojis ? (
    <div className="lb-chat-emojis">
      {EMOJIS.map((emoji) => (
        <button key={emoji} type="button" onPointerDown={hold} onClick={() => addEmoji(emoji)}>
          {emoji}
        </button>
      ))}
    </div>
  ) : (
    <div className="lb-chat-phrases">
      {CHAT_PHRASES.map(({ id, team }) => (
        <button key={id} type="button" className={team ? "lb-chat-to-team" : ""} title={t(team ? "chat.team" : "chat.all")} onPointerDown={hold} onClick={() => (click(), (sent.current = ""), actions?.chat({ phrase: id }))}>
          {t(`chat.phrase.${id}`)}
        </button>
      ))}
    </div>
  );
  const shownAgain = hidden.map((m) => (
    <div key={m.id} className="lb-chat-ask">
      <span>{t("chat.muted", { name: m.name })}</span>
      <button type="button" onClick={() => (click(), useHudStore.getState().muteChat(m.id, false), input.current?.focus())}>
        {t("chat.unmute")}
      </button>
    </div>
  ));
  const warning = warned && (
    <div className="lb-chat-slow" role="alert">
      {t("chat.slow")}
    </div>
  );
  const passing = !open && lines.length > 0 && (
    <ul className="lb-chat-rest" aria-live="polite">
      {lines.slice(IS_TOUCH ? -1 : -3).map((line) => (
        <Passing key={line.n} line={line} />
      ))}
    </ul>
  );

  if (IS_TOUCH) {
    return (
      <div ref={root} className="lb-chat" data-side={camp} onKeyDown={onKeyDown}>
        {!open && (
          <>
            {passing}
            <button type="button" className="lb-chat-button" aria-label={unread ? `${t("chat.open")}, ${t("chat.unread", { count: unread })}` : t("chat.open")} onClick={() => (click(), setOpen(true))}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 4h16v12H11l-5 4v-4H4z" />
              </svg>
              {unread > 0 && <i>{Math.min(unread, 9)}</i>}
            </button>
          </>
        )}
        {open && (
          <div className={`lb-chat-panel${typing ? " lb-chat-typing" : ""}`}>
            <button type="button" className="lb-chat-close" aria-label={t("chat.close")} onPointerDown={typing ? hold : undefined} onClick={() => (click(), close())}>
              ×
            </button>
            <Thread lines={lines} selfId={selfId} onName={askMute} />
            {!typing && shownAgain}
            {!typing && tools}
            {warning}
            <form className="lb-chat-row" onSubmit={send}>
              <div className="lb-chat-field">
                {choice}
                {typing ? (
                  field
                ) : (
                  <button type="button" className="lb-chat-write" onClick={write}>
                    {draft || t("chat.writeTouch")}
                  </button>
                )}
                {emojiButton}
              </div>
              <button type="submit" className="lb-chat-send" onPointerDown={hold}>
                {t("chat.send")}
              </button>
            </form>
            {typing && emojis && tools}
          </div>
        )}
      </div>
    );
  }

  // (Opened by the focus, closed when it leaves the chat.)
  const leave = (event: FocusEvent) => {
    // (Another window or tab: the field still has the focus here.)
    if (document.activeElement !== event.target && !event.currentTarget.contains(event.relatedTarget)) close();
  };
  return (
    <div ref={root} className="lb-chat" data-side={camp} onKeyDown={onKeyDown} onFocus={() => setOpen(true)} onBlur={leave}>
      {passing}
      {open && (
        <div className="lb-chat-panel" tabIndex={-1}>
          <Thread lines={lines} selfId={selfId} onName={askMute} />
          {shownAgain}
          {tools}
        </div>
      )}
      {warning}
      <form className="lb-chat-row lb-chat-field" onSubmit={send}>
        {choice}
        {field}
        {emojiButton}
      </form>
    </div>
  );
}
const NONE: ChatLine[] = [];
const NOBODY: string[] = [];
