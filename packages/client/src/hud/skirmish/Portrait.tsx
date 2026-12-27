// Round portrait of a fighter, ringed by their life (Éclipse style of the 3v3 interface, see eclipse.css).
import type { CSSProperties } from "react";
import { classIcon } from "../../classIcons";
import { facePicture } from "../../pictures";

export type Tone = "self" | "ally" | "foe";

// Life under which the ring turns red.
const LOW_LIFE = 0.25;

// Head of a character in the look of their camp; the emblem of the class if there is no picture of it.
export function Face({ classId, camp }: { classId: string; camp: number }) {
  const picture = classId ? facePicture(classId, camp) : undefined;
  if (picture) return <img className="ec-face" src={picture} alt="" draggable={false} />;
  return <span className="ec-face ec-face-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: classIcon(classId) }} />;
}

export function Portrait({ classId, camp, hp, maxHp, tone }: { classId: string; camp: number; hp: number; maxHp: number; tone: Tone }) {
  const ratio = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
  const classes = ["ec-portrait", `ec-${tone}`, hp <= 0 ? "ec-dead" : ratio <= LOW_LIFE && "ec-low"];
  return (
    <span className={classes.filter(Boolean).join(" ")} style={{ "--life": `${ratio * 100}%` } as CSSProperties}>
      <Face classId={classId} camp={camp} />
      <span className="ec-ring" />
    </span>
  );
}
