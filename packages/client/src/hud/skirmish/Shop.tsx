// The shop between the rounds (mockup validated on 2027-01-02, rules in shared/shop.ts): everything on sale at once, in three
// groups, one object in each; the merchant of one's camp above the button that says one is ready. The teammates stay at
// the top left, with what they buy.
import { useEffect, useRef, useState } from "react";
import { SHOP_ITEMS, SHOP_SLOTS, SKIRMISH, canBuy, shopItem, shopSeconds, skirmishClass, type ShopItem } from "@arena/shared";
import { audio } from "../../audio/AudioManager";
import { merchantSpeaks } from "../../game/announcer";
import { UI_SOUNDS } from "../../game/commonSounds";
import { shopKey } from "../../game/KeyboardInput";
import { t } from "../../i18n";
import { itemPicture } from "../../pictures";
import { useHudStore, type PurseFrame, type RoundFrame } from "../../store";
import { IS_TOUCH } from "../../touch";
import { Coin } from "./Coin";
import { showMerchant } from "./merchant";

// The last seconds: red, and the merchant hurries.
const LATE = 3;
// The bubble of the merchant shows (s, see shop.css): he speaks then.
const SPEAKS = 0.7;
type Said = "hello" | "sold" | "short";

export function Shop({ round, purse, shop, camp }: { round: RoundFrame; purse: PurseFrame; shop: { left: number; advised: string | null }; camp: number }) {
  const actions = useHudStore((s) => s.actions);
  // The object looked at: under the mouse, or the last one touched.
  const [seen, setSeen] = useState<ShopItem | null>(null);
  const [said, setSaid] = useState<Said>("hello");

  const first = round.number === 2;
  // (The gloves: in numbers, for one's own weapon.)
  const classId = useHudStore((s) => s.self?.classId);
  const hit = classId ? skirmishClass(classId, camp).autoAttack.damage : 0;

  const buy = (item: ShopItem) => {
    setSeen(item);
    if (canBuy(purse, item)) return actions?.buy(item.id);
    audio.play(UI_SOUNDS.click);
    if (purse[item.slot] !== item.id) setSaid("short");
  };
  // Bought once the server says so: the coins fall on the counter, and the merchant is pleased.
  const { crowd, potion, jewel } = purse;
  const before = useRef({ crowd, potion, jewel });
  useEffect(() => {
    const now = { crowd, potion, jewel };
    if (SHOP_SLOTS.some((slot) => now[slot] && now[slot] !== before.current[slot])) {
      audio.play(UI_SOUNDS.coins);
      setSaid("sold");
    }
    before.current = now;
  }, [crowd, potion, jewel]);
  const ready = () => {
    audio.play(UI_SOUNDS.click);
    actions?.shopReady(!purse.ready);
  };

  // Keys 1 to 8, and Enter.
  const onKey = useRef<(key: number) => void>(() => {});
  onKey.current = (key) => (key < 0 ? ready() : buy(SHOP_ITEMS[key]));
  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      const key = shopKey(event.code);
      if (key === null || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      onKey.current(key);
    };
    window.addEventListener("keydown", pressed);
    return () => window.removeEventListener("keydown", pressed);
  }, []);
  // (Cut short when the shop closes.)
  useEffect(() => (first ? merchantSpeaks(camp, SPEAKS) : undefined), [camp, first]);
  // On <html>: what is not inside the interface (names, joystick, sound) gives way.
  useEffect(() => {
    document.documentElement.classList.add("shopping");
    return () => document.documentElement.classList.remove("shopping");
  }, []);

  const late = shop.left <= LATE;
  const words = purse.ready ? "ready" : late ? "late" : said === "hello" ? greeting(round) : said;
  // (Only his first words wait for him to come in.)
  const told = useRef(false);
  if (!words.startsWith("hello")) told.current = true;
  return (
    <div className={`shop${told.current ? " shop-told" : ""}`}>
      <div className="shop-shade" />
      <div className={`shop-clock${late ? " shop-late" : ""}`} style={{ "--turn": `${(Math.max(0, shop.left - 1) / shopSeconds(round.number)) * 360}deg` } as React.CSSProperties}>
        <b className="ec-mine">{round.mine}</b>
        <div className="shop-ring">
          <div>
            {t("skirmish.round", { round: round.number })}
            <b>{shop.left}</b>
          </div>
        </div>
        <b className="ec-theirs">{round.theirs}</b>
      </div>

      <div className="shop-info" aria-live="polite">
        <b>{seen ? t(`item.${seen.id}`) : t("shop.title")}</b>
        <span>{seen ? t(`item.${seen.id}.text`, { hit, double: 2 * hit }) : t(IS_TOUCH ? "shop.helpTouch" : "shop.help")}</span>
        <span className="shop-status">{seen && statusOf(purse, seen)}</span>
      </div>
      <div className="shop-purse" role="status" aria-label={t("shop.purse", { n: purse.money })}>
        <Coin />
        {purse.money}
      </div>

      <div className="shop-counter">
        <Merchant camp={camp} />
        <div key={words} className="shop-bubble">{t(`shop.say.${words}.${camp === 1 ? 1 : 0}`)}</div>
        <button type="button" className={`shop-ready${purse.ready ? " shop-waiting" : ""}`} aria-pressed={purse.ready} onMouseDown={keepKeys} onClick={ready}>
          {t(purse.ready ? "shop.waiting" : "shop.ready")}
        </button>
      </div>

      <div className="shop-row">
        {SHOP_SLOTS.map((slot) => (
          <div key={slot} className="shop-group">
            <span>{t(`shop.${slot}`)}</span>
            <div>
              {SHOP_ITEMS.map((item, index) => {
                if (item.slot !== slot) return null;
                const mine = purse[slot] === item.id;
                const open = canBuy(purse, item);
                const state = mine ? "shop-mine" : open ? "" : "shop-poor";
                return (
                  <div
                    key={item.id}
                    className={`shop-item ${state}${seen === item ? " shop-seen" : ""}`}
                    onMouseDown={keepKeys}
                    onClick={() => setSeen(item)}
                    onPointerEnter={(event) => event.pointerType === "mouse" && setSeen(item)}
                  >
                    <span className="shop-medal">
                      <img src={itemPicture(item.id)} alt="" draggable={false} />
                      {!IS_TOUCH && <kbd>{index + 1}</kbd>}
                      {shop.advised === item.id && <em>{t("shop.advised")}</em>}
                    </span>
                    <span className="shop-name">{t(`item.${item.id}`)}</span>
                    <span className="shop-price">
                      <Coin />
                      {item.price}
                    </span>
                    <span className="shop-short">{t(`item.${item.id}.short`)}</span>
                    {/* (No button: too dear. "Replace": what the slot holds is lost.) */}
                    {open && (
                      <button type="button" className={`shop-buy${purse[slot] ? " shop-over" : ""}`} aria-label={`${t(purse[slot] ? "shop.replace" : "shop.buy")} ${t(`item.${item.id}`)}`} onFocus={() => setSeen(item)} onClick={() => buy(item)}>
                        {t(purse[slot] ? "shop.replace" : "shop.buy")}
                      </button>
                    )}
                    {mine && <span className="shop-bought">{t("shop.bought")}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// His first words, another each round: an invitation in the first shop of the match (the only one said aloud), and the last
// round is the one that both camps can win the match with. (Draws can make a match longer than the lines: the sixth again.)
function greeting({ number, mine, theirs }: RoundFrame) {
  if (number <= 2) return "hello";
  if (mine === SKIRMISH.rounds - 1 && theirs === mine) return "helloLast";
  return `hello${Math.min(number, 6) as 3 | 4 | 5 | 6}` as const;
}

// The keyboard stays with the game: a button clicked does not take it.
const keepKeys = (event: React.MouseEvent) => event.preventDefault();

function statusOf(purse: PurseFrame, item: ShopItem): string {
  const held = shopItem(purse[item.slot]);
  if (held === item) return t("shop.bought");
  if (!canBuy(purse, item)) return t("shop.missing", { n: item.price - purse.money });
  return held ? t("shop.replaces", { name: t(`item.${held.id}`) }) : "";
}

function Merchant({ camp }: { camp: number }) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => showMerchant(holder.current!, camp, window.matchMedia("(prefers-reduced-motion: reduce)").matches), [camp]);
  return <div ref={holder} className="shop-merchant" role="img" aria-label={t(camp === 1 ? "shop.merchant1" : "shop.merchant0")} />;
}
