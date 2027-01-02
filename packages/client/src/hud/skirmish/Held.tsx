// What was bought in the shop, during the fight: small pictures on the portraits, and one's own potion and crowd to use.
import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from "react";
import { shopItem } from "@arena/shared";
import { characterName, keyLabel, t } from "../../i18n";
import { useKeyBindings } from "../../keyBindings";
import { itemPicture } from "../../pictures";
import { useHudStore } from "../../store";
import { IS_TOUCH, whenNoFinger } from "../../touch";

// On a portrait.
export function Bought({ items }: { items: readonly string[] }) {
  const shown = items.map(shopItem).filter((item) => !!item);
  if (!shown.length) return null;
  return (
    <span className="ec-bought">
      {shown.map(({ id }) => (
        <img key={id} src={itemPicture(id)} alt={t(`item.${id}`)} title={t(`item.${id}`)} draggable={false} />
      ))}
    </span>
  );
}

// The potion and the crowd, each with its key (computer), or under the thumb. Their places stay once empty: nothing moves
// during the fight. dead: the crowd only.
export function HeldObjects({ dead = false }: { dead?: boolean }) {
  const purse = useHudStore((s) => s.match?.purse);
  const actions = useHudStore((s) => s.actions);
  const keys = useKeyBindings();
  const first = useHudStore((s) => s.match?.round?.number === 1);
  // (Nothing is bought before the first round.)
  if (!purse || first || (dead && !purse.crowd)) return null;
  const button = (slot: "potion" | "crowd") => {
    const item = shopItem(purse[slot]);
    if (!item) return <span key={slot} className={`slot held held-${slot} held-empty`} aria-hidden="true" />;
    // (Lit at the right moment, dull while it would be refused.)
    const use = purse[`${slot}Use`] && ` held-${purse[`${slot}Use`]}`;
    const key = IS_TOUCH ? "" : keyLabel(keys[slot]);
    const label = `${t(`item.${item.id}`)}. ${t(`held.${slot}`, { key: key && ` (${key})` })}`;
    const picture = <img src={itemPicture(item.id)} alt="" draggable={false} />;
    if (IS_TOUCH && slot === "crowd") {
      return (
        <ThrowButton key={slot} label={label} use={use}>
          {picture}
        </ThrowButton>
      );
    }
    return (
      <button
        key={slot}
        type="button"
        className={`slot held held-${slot}${use}`}
        aria-label={label}
        title={IS_TOUCH ? undefined : label}
        onMouseDown={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          if (slot === "potion") actions?.drink();
          else actions?.aimCrowd();
        }}
      >
        {picture}
        {key && <span className="slot-key">{key}</span>}
      </button>
    );
  };
  return <div className={`ec-held${dead ? " ec-held-dead" : ""}`}>{(dead ? (["crowd"] as const) : (["potion", "crowd"] as const)).map(button)}</div>;
}

// The crowd has just thrown something: whose side it is on.
export function CrowdSide() {
  const side = useHudStore((s) => s.crowdSide);
  if (!side) return null;
  const name = characterName(side.classId, side.camp);
  const said = side.mine ? t("crowd.mine") : t(/^[aeiouy]/i.test(name) ? "crowd.sideVowel" : "crowd.side", { name: "\n" }).split("\n");
  return (
    <div key={side.seq} className={`ec-crowd-side ${side.ally ? "ec-by-ally" : "ec-by-foe"}`} role="status">
      <img src={itemPicture(side.item)} alt={t(`item.${side.item}`)} draggable={false} />
      <span>{typeof said === "string" ? said : [said[0], <b key="name">{name}</b>, said[1]]}</span>
    </div>
  );
}

// Dragged by the thumb to aim, like an aimed ability (see TouchActionPad); a tap throws at the target.
function ThrowButton({ label, use, children }: { label: string; use: string; children: React.ReactNode }) {
  const actions = useHudStore((s) => s.actions);
  const held = useRef<{ id: number; x: number; y: number } | null>(null);
  const end = (event: ReactPointerEvent, thrown: boolean) => {
    if (held.current?.id !== event.pointerId) return;
    held.current = null;
    actions?.aimEnd("crowd", thrown);
  };
  // Gone under the thumb, or its release never told: given up.
  useEffect(() => {
    const drop = () => {
      if (!held.current) return;
      held.current = null;
      actions?.aimEnd("crowd", false);
    };
    const stop = whenNoFinger(drop);
    return () => {
      stop();
      drop();
    };
  }, [actions]);
  return (
    <button
      type="button"
      className={`slot held held-crowd${use}`}
      aria-label={label}
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (held.current) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        held.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        actions?.aimStart("crowd");
      }}
      onPointerMove={(event) => held.current?.id === event.pointerId && actions?.aimDrag("crowd", event.clientX - held.current.x, event.clientY - held.current.y)}
      onPointerUp={(event) => end(event, true)}
      onPointerCancel={(event) => end(event, false)}
      onLostPointerCapture={(event) => end(event, false)}
    >
      {children}
    </button>
  );
}
