// Round portrait of a fighter, ringed by their life (Éclipse style of the 3v3 interface, see eclipse.css).
import type { CSSProperties } from "react";
import { classIcon } from "../../classIcons";
import { abilityPicture, attackPictureId, facePicture } from "../../pictures";
import { AUTO_ATTACK_ID, killIcon } from "../killMove";

export type Tone = "self" | "ally" | "foe";

// Life under which the ring turns red.
const LOW_LIFE = 0.25;

// Head of a character in the look of their camp; the emblem of the class if there is no picture of it.
export function Face({ classId, camp }: { classId: string; camp: number }) {
  const picture = classId ? facePicture(classId, camp) : undefined;
  if (picture) return <img className="ec-face" src={picture} alt="" draggable={false} />;
  return <span className="ec-face ec-face-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: classIcon(classId) }} />;
}

export function Portrait({ classId, camp, hp, maxHp, lostHp, tone }: { classId: string; camp: number; hp: number; maxHp: number; lostHp: number; tone: Tone }) {
  const ratio = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
  // (What was taken off its greatest life keeps its place on the ring, hatched.)
  const whole = maxHp + lostHp;
  const share = (life: number) => `${whole > 0 ? Math.max(0, Math.min(1, life / whole)) * 100 : 0}%`;
  const classes = ["ec-portrait", `ec-${tone}`, hp <= 0 ? "ec-dead" : ratio <= LOW_LIFE && "ec-low"];
  return (
    <span className={classes.filter(Boolean).join(" ")} style={{ "--life": share(hp), "--lost": share(lostHp) } as CSSProperties}>
      <Face classId={classId} camp={camp} />
      <span className="ec-ring" />
      {lostHp > 0 && <span className="ec-ring ec-lost" />}
    </span>
  );
}

// Portrait in a plain ring, without life: a name to remember (best player, killer, results).
export function Medallion({ classId, camp, ally }: { classId: string; camp: number; ally: boolean }) {
  return (
    <span className={`ec-medallion ec-${ally ? "ally" : "foe"}`} aria-hidden="true">
      <Face classId={classId} camp={camp} />
    </span>
  );
}

// Icon of what struck: painted if there is a picture, else the drawing of the other formats. classId: who struck.
export function MoveIcon({ abilityId, classId, camp }: { abilityId: string; classId: string; camp: number }) {
  const picture = abilityPicture(abilityId === AUTO_ATTACK_ID ? attackPictureId(classId, camp) : abilityId);
  if (picture) return <img className="ec-move" src={picture} alt="" draggable={false} />;
  return <span className="ec-move ec-move-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: killIcon(abilityId) }} />;
}
