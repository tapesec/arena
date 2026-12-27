// Screens out of the fight (home, 3v3 lobby): drawn at the size of their mockup, then scaled as a whole to the screen.
// 1600 x 900 on a computer; 1688 x 780 on a phone, twice its size in CSS pixels, so 24 there is a text of 12 and 88 a
// button of 44 under the finger.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { lobbyPicture } from "../../pictures";
import { IS_TOUCH } from "../../touch";

export const STAGE = IS_TOUCH ? { width: 1688, height: 780 } : { width: 1600, height: 900 };

const fit = () => Math.min(window.innerWidth / STAGE.width, window.innerHeight / STAGE.height);

// Pixels of the screen for one of the stage.
export function useStageScale(): number {
  const [scale, setScale] = useState(fit);
  useEffect(() => {
    let width = window.innerWidth;
    const resize = () => {
      // The keyboard of a phone only takes height: the page keeps its size behind it.
      if (IS_TOUCH && document.activeElement instanceof HTMLInputElement && window.innerWidth === width) return;
      width = window.innerWidth;
      setScale(fit());
    };
    // Back to the whole height once the keyboard is gone.
    const later = () => setTimeout(resize, 300);
    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("focusout", later);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("focusout", later);
    };
  }, []);
  return scale;
}

// camp: the look, mother-of-pearl for the Dawn (0), obsidian for the Dusk (1); none: given by its parts (lb-side). backdrop: behind, over the whole screen.
export function Stage({ camp, className = "", backdrop, children }: { camp?: number; className?: string; backdrop: ReactNode; children: ReactNode }) {
  const scale = useStageScale();
  const materials = { "--nacre": `url("${lobbyPicture("nacre")}")`, "--obsidian": `url("${lobbyPicture("obsidian")}")` } as CSSProperties;
  return (
    <div className={`lb ${className}${IS_TOUCH ? " lb-touch" : ""}`} data-camp={camp} style={materials}>
      {backdrop}
      <div className="lb-stage" style={{ width: STAGE.width, height: STAGE.height, transform: `translate(-50%, -50%) scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}
