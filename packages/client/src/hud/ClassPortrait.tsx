// Portrait of a class on its card, in the look of its camp. Images: public/cards/<class>-<camp>.webp (full body) and the
// same with -buste (head and shoulders, on phones and tablets).
import { IS_TOUCH } from "../touch";

export function ClassPortrait({ classId, camp }: { classId: string; camp: number }) {
  return <img className="lobby-card-portrait" src={`/cards/${classId}-${camp}${IS_TOUCH ? "-buste" : ""}.webp`} alt="" draggable={false} />;
}
