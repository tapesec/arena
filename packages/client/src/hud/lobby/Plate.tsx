// A plate of mother-of-pearl or obsidian in its cut frame, and the hexagon of an ability (see frames.ts).
import { useId, useLayoutEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import { abilityPicture } from "../../pictures";
import { IS_TOUCH } from "../../touch";
import { hexagonFrame, plateFrame, type PlateKind } from "./frames";

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const METAL = IS_TOUCH ? 1.35 : 1;
const useSvgId = () => `f${useId().replace(/\W/g, "")}`;

interface PlateProps {
  kind: PlateKind;
  camp: number;
  box: Box;
  // Chosen, or to be noticed: brighter metal, a glow.
  hot?: boolean;
  className?: string;
  // Under the metal, cut to the shape of the plate.
  picture?: ReactNode;
  children?: ReactNode;
  // Given: the plate is a button.
  button?: ButtonHTMLAttributes<HTMLButtonElement>;
}

export function Plate({ kind, camp, box, hot = false, className = "", picture, children, button }: PlateProps) {
  const id = useSvgId();
  const { left, top, width: w, height: h } = box;
  // Width of the text of a cartouche: its diamonds stand on both sides.
  const text = useRef<HTMLSpanElement>(null);
  const [label, setLabel] = useState<number>();
  const cartouche = kind === "button";
  useLayoutEffect(() => {
    if (!cartouche) return;
    const measure = () => setLabel(text.current?.offsetWidth);
    measure();
    void document.fonts?.ready.then(measure);
  }, [cartouche, children]);
  const frame = useMemo(() => plateFrame({ id, kind, hot, camp, w, h, k: METAL, label }), [id, kind, hot, camp, w, h, label]);
  const style = {
    ...box,
    "--clip": frame.clip,
    // Each plate shows another part of the same block.
    "--part": `${-((left * 1.7) % 700)}px ${-((top * 2.3) % 420)}px`,
  } as CSSProperties;
  const classes = `lb-plate lb-plate-${kind}${hot ? " lb-hot" : ""} ${className}`;
  const content = (
    <>
      {picture && <span className="lb-plate-picture">{picture}</span>}
      <svg className="lb-frame" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" dangerouslySetInnerHTML={{ __html: frame.svg }} />
      {cartouche ? (
        <span className="lb-label">
          <span ref={text}>{children}</span>
        </span>
      ) : (
        children
      )}
    </>
  );
  if (!button) return <div className={classes} style={style}>{content}</div>;
  return (
    <button type="button" {...button} className={classes} style={style}>
      {content}
    </button>
  );
}

export function Hexagon({ abilityId, camp, hot, size }: { abilityId: string; camp: number; hot: boolean; size: number }) {
  const id = useSvgId();
  const svg = useMemo(() => hexagonFrame({ id, size, hot, camp, k: METAL }), [id, size, hot, camp]);
  return (
    <span className={`lb-hexagon${hot ? " lb-hexagon-hot" : ""}`} style={{ width: size, height: size }} aria-hidden="true">
      <span style={{ backgroundImage: `url("${abilityPicture(abilityId)}")` }} />
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} dangerouslySetInnerHTML={{ __html: svg }} />
    </span>
  );
}
