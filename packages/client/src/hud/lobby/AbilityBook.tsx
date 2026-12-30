// Choosing one's bar in the lobby (mockup B validated on 2026-12-29): every ability of the class side by side, over the
// left of the screen, while the bar stays in the sheet on the right. One picks an ability, then the place where it goes:
// the bar never has a hole, and it is the same with a mouse and with a finger.
import { useEffect } from "react";
import { idleAbilities } from "@arena/shared";
import { abilityLine } from "../../i18n/abilityLines";
import { abilityName, t } from "../../i18n";
import { IS_TOUCH } from "../../touch";
import { Hexagon, Plate, type Box } from "./Plate";

// The bar once an ability is put in a place: if it was already on it, both trade places.
export function placed(bar: readonly string[], ability: string, place: number): string[] {
  const next = [...bar];
  const from = next.indexOf(ability);
  if (from >= 0) next[from] = next[place];
  next[place] = ability;
  return next;
}

interface AbilityBookProps {
  camp: number;
  box: Box;
  catalogue: string[];
  bar: string[];
  picked: string | null;
  recharge: (id: string) => string;
  onPick: (id: string) => void;
  // Back to the starter bar; none: it is the one in place.
  onReset?: () => void;
  onClose: () => void;
}

export function AbilityBook({ camp, box, catalogue, bar, picked, recharge, onPick, onReset, onClose }: AbilityBookProps) {
  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === "Escape" && !(event.target instanceof HTMLInputElement) && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  // (Said, not forbidden.)
  const { bleed, glint } = idleAbilities(bar);
  const idle = bleed.length ? bleed : glint;
  return (
    <Plate kind="panel" camp={camp} box={box} className="lb-book">
      <div className="lb-book-head">
        <h2 className="lb-title">{t("skirmish.book")}</h2>
        {idle.length > 0 && (
          <p className="lb-book-idle" role="status">
            {t(bleed.length ? "skirmish.idleBleed" : "skirmish.idleGlint", { abilities: idle.map(abilityName).join(", ") })}
          </p>
        )}
        {onReset && (
          <button type="button" onClick={onReset}>
            {t("skirmish.starterBar")}
          </button>
        )}
      </div>
      <div className="lb-book-cards">
        {catalogue.map((id) => {
          const has = bar.includes(id);
          return (
            <button key={id} type="button" className={`lb-book-card${has ? " lb-book-has" : ""}`} aria-pressed={id === picked} onClick={() => onPick(id)}>
              <Hexagon abilityId={id} camp={camp} hot={id === picked} size={IS_TOUCH ? 104 : 96} />
              <span>
                <b>{abilityName(id)}</b>
                <small>
                  {recharge(id)}
                  {has && <i>{t("skirmish.inBar")}</i>}
                </small>
                <span className="lb-book-line">{abilityLine(id)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </Plate>
  );
}
