// Portrait of a class on its card, in the look of its camp or in the skin chosen for it (see SkinPicker).
// Images: public/cards/<class>-<camp>[-<skin>].webp (full body) and the same with -buste (head and shoulders, on phones
// and tablets).
import { chosenSkin } from "../game/gameAppearances";
import { IS_TOUCH } from "../touch";

// The skins with their own portrait; the others keep the class's usual one.
const SKIN_PORTRAITS = new Set(["gardien-0-moulin", "gardien-1-brasero", "arcaniste-1-phare", "pretre-1-bocal"]);

export function portraitPath(classId: string, camp: number, skin: string | undefined, bust: boolean): string {
  const usual = `${classId}-${camp}`;
  const own = `${usual}-${skin}`;
  return `/cards/${SKIN_PORTRAITS.has(own) ? own : usual}${bust ? "-buste" : ""}.webp`;
}

export function ClassPortrait({ classId, camp }: { classId: string; camp: number }) {
  return <img className="lobby-card-portrait" src={portraitPath(classId, camp, chosenSkin(classId, camp)?.id, IS_TOUCH)} alt="" draggable={false} />;
}
