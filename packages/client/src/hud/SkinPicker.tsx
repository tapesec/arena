// Choice of a class's look in one camp, on the class cards (see skinsOf): shown only when the class has skins there.
// The choice stays on this device and shows every character of that class and camp with it (see gameCharacter).
import { useState } from "react";
import { chooseSkin, chosenSkin, skinsOf } from "../game/gameAppearances";
import { t } from "../i18n";

// Its name in the current language (skin.<class>.<id>), else the name of appearances.json.
function skinLabel(classId: string, id: string, name: string): string {
  const key = `skin.${classId}.${id}`;
  const text = t(key as Parameters<typeof t>[0]);
  return text === key ? name : text;
}

// onChoose: tells the card, whose portrait follows the choice (see ClassPortrait).
export function SkinPicker({ classId, camp, onChoose }: { classId: string; camp: number; onChoose: () => void }) {
  const skins = skinsOf(classId, camp);
  const [chosen, setChosen] = useState(() => chosenSkin(classId, camp)?.id ?? "");
  if (!skins.length) return null;
  const options = [{ id: "", label: t("lobby.skinDefault") }, ...skins.map((skin) => ({ id: skin.id, label: skinLabel(classId, skin.id, skin.name) }))];
  return (
    <div className="lobby-skins" role="radiogroup" aria-label={t("lobby.skin")}>
      <span className="lobby-skins-label">{t("lobby.skin")}</span>
      {options.map((option) => (
        <button
          key={option.id || "default"}
          type="button"
          role="radio"
          aria-checked={chosen === option.id}
          className={`lobby-skin ${chosen === option.id ? "lobby-skin-chosen" : ""}`}
          onClick={() => {
            chooseSkin(classId, camp, option.id || undefined);
            setChosen(option.id);
            onChoose();
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
