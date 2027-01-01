// What an ability does, at the bottom of the sheet of one's class. It never leaves the sheet: a long text is written a
// little smaller, and scrolls, fading out, when that is not enough.
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { IS_TOUCH } from "../../touch";

// (On the stage: see Stage.tsx. Its usual size is in the styles.)
const SMALLEST = IS_TOUCH ? 22 : 15;

// of: what the room left or the length of the text depends on; another one starts again from the top.
export function AbilityText({ of, label, children }: { of: string; label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const [above, setAbove] = useState(false);
  const look = useCallback(() => {
    const text = box.current;
    if (!text) return;
    setMore(text.scrollHeight - text.clientHeight - text.scrollTop > 4);
    setAbove(text.scrollTop > 2);
  }, []);
  useLayoutEffect(() => {
    let gone = false;
    const fit = () => {
      const text = box.current;
      if (!text || gone) return;
      text.style.fontSize = "";
      for (let size = parseFloat(getComputedStyle(text).fontSize); text.scrollHeight > text.clientHeight && size > SMALLEST; ) text.style.fontSize = `${--size}px`;
      look();
    };
    box.current?.scrollTo(0, 0);
    fit();
    void document.fonts?.ready.then(fit);
    return () => void (gone = true);
  }, [of, look]);
  // (Scrolled with the keyboard too; on a phone, the button it holds is enough.)
  const reached = !IS_TOUCH && (more || above) ? { tabIndex: 0, role: "group", "aria-label": label } : {};
  return (
    <div ref={box} {...reached} className={`lb-ability-text${more ? " lb-text-more" : ""}${above ? " lb-text-above" : ""}`} onScroll={look}>
      {children}
    </div>
  );
}
