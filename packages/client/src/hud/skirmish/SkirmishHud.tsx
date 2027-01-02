// Interface of the 3v3 fight, in the Éclipse style (mockup validated on 2026-12-27):
// teammates at the top left, the opposing team at the top right, the score of the rounds in the middle, one's own portrait and the target's on both sides of
// the bar. Everything is sized in --u (a pixel of the 1600 x 900 mockup, see eclipse.css), so it follows the screen.
import { SKIRMISH, isSummon } from "@arena/shared";
import { type ReactNode, useEffect } from "react";
import { KillBoard } from "../../KillBoard";
import { characterName, classTitle, t } from "../../i18n";
import { type EffectFrame, type GroupMemberFrame, type SelfFrame, type TargetFrame, useHudStore } from "../../store";
import { IS_TOUCH } from "../../touch";
import { Hotbar } from "../Hotbar";
import { FlashMessage, HintMessage, SoundControl } from "../HudWidgets";
import { RoundBanner } from "../RoundBanner";
import { TouchActionPad } from "../TouchActionPad";
import { Afflictions, Buffs, SelfCastBar } from "../UnitFrames";
import { WatchBand } from "../Watching";
import { DeathBand } from "./DeathBand";
import { EnteringBand } from "./EnteringBand";
import { formatNumber } from "./format";
import { Bought, HeldObjects } from "./Held";
import { Portrait } from "./Portrait";
import { Shop } from "./Shop";

// (As in shop.css, and a little to spare.)
const VEIL_SECONDS = 0.6;

export function SkirmishHud() {
  const camp = useHudStore((s) => s.match?.camp ?? 0);
  const fallen = useHudStore((s) => !!s.self && s.self.hp <= 0);
  const entering = useHudStore((s) => s.match?.entering);
  const watching = useHudStore((s) => !!s.match?.watching);
  const shopping = useHudStore((s) => !!s.match?.shop);
  // From the stands, each camp has its own colour (gold, violet) instead of allies and enemies.
  useEffect(() => {
    if (!watching) return;
    document.documentElement.classList.add("watching");
    return () => document.documentElement.classList.remove("watching");
  }, [watching]);
  // On <html>: what is not inside this layer (sound, ping, joystick) follows too.
  useEffect(() => {
    document.documentElement.classList.add("skirmish");
    return () => document.documentElement.classList.remove("skirmish");
  }, []);
  return (
    // (No browser menu on a long press: it would cancel the cast under the thumb.)
    <div className="eclipse" data-camp={camp} onContextMenu={(event) => event.preventDefault()}>
      <div className="ec-shade" />
      <RoundVeil />
      {shopping && <OpenShop camp={camp} />}
      <Team camp={camp} />
      {!shopping && <Foes camp={1 - camp} />}
      <RoundBanner />
      <KillBoard />
      <FlashMessage />
      <HintMessage />
      {shopping ? null : watching ? <WatchBand /> : entering ? <EnteringBand classId={entering.classId} camp={camp} /> : fallen ? <DeathBand camp={camp} /> : <Fighters camp={camp} />}
      {IS_TOUCH && !fallen && !entering && !watching && !shopping && <TouchActionPad />}
      {fallen && <HeldObjects dead />}
    </div>
  );
}

// From one round to the next, the arena goes dark behind the interface, and comes back with everyone in their pen.
function RoundVeil() {
  const number = useHudStore((s) => s.match?.round?.number ?? 0);
  const over = useHudStore((s) => s.match?.phase === "fighting" && !!s.match.round?.result);
  const back = useHudStore((s) => s.match?.phase === "preparation") && number > 1;
  if (!over && !back) return null;
  return <div key={over ? "over" : "back"} className={`ec-veil ${over ? "ec-veil-over" : "ec-veil-back"}`} style={over ? { animationDelay: `${SKIRMISH.roundEnd - VEIL_SECONDS}s` } : undefined} />;
}

function OpenShop({ camp }: { camp: number }) {
  const match = useHudStore((s) => s.match);
  return match?.shop && match.purse && match.round ? <Shop key={match.round.number} round={match.round} purse={match.purse} shop={match.shop} camp={camp} /> : null;
}

function Team({ camp }: { camp: number }) {
  const group = useHudStore((s) => s.group);
  const actions = useHudStore((s) => s.actions);
  const watching = useHudStore((s) => !!s.match?.watching);
  return (
    <div className="ec-team">
      {group.map((member, index) =>
        member.isSelf ? null : <Mate key={member.id} member={member} camp={camp} hotkey={watching ? undefined : `F${index + 1}`} onSelect={() => actions?.selectTarget(member.id)} />,
      )}
      {IS_TOUCH && <SoundControl place="ec-sound" />}
    </div>
  );
}

// The opposing team, as a mirror of one's own: a click or a tap targets.
function Foes({ camp }: { camp: number }) {
  const foes = useHudStore((s) => s.foes);
  const actions = useHudStore((s) => s.actions);
  return (
    <div className="ec-team ec-foes">
      {foes.map((foe) => (
        <Mate key={foe.id} member={foe} camp={camp} tone="foe" onSelect={() => actions?.selectTarget(foe.id)} />
      ))}
    </div>
  );
}

function Mate({ member, camp, hotkey, tone = "ally", onSelect }: { member: GroupMemberFrame; camp: number; hotkey?: string; tone?: "ally" | "foe"; onSelect: () => void }) {
  const dead = member.hp <= 0;
  const character = characterName(member.classId, camp);
  const title = whoIs(member, camp);
  const classes = ["ec-mate", member.isTarget && "ec-targeted", !dead && !member.inRange && "ec-far"];
  return (
    <div
      role="button"
      aria-label={title}
      title={hotkey ? `${title} (${hotkey})` : title}
      className={classes.filter(Boolean).join(" ")}
      // The keyboard stays with the game; under a thumb, no wait for the click.
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        onSelect();
      }}
    >
      <span className="ec-self-portrait">
        <Portrait classId={member.classId} camp={camp} hp={member.hp} maxHp={member.maxHp} lostHp={member.lostHp} tone={tone} />
        <Bought items={member.bought} />
      </span>
      <div className="ec-words">
        <div>
          {character} {hotkey && !IS_TOUCH && <kbd className="ec-hotkey">{hotkey}</kbd>}
        </div>
        <Who unit={member} />
        <div className="ec-mate-life">{dead ? t("frame.dead") : member.casting || formatNumber(member.hp)}</div>
      </div>
      <Effects effects={member.effects} />
    </div>
  );
}

// All of it in one line, for the tooltip and the screen readers.
const whoIs = (unit: { name: string; isBot: boolean; classId: string }, camp: number) =>
  [characterName(unit.classId, camp), !unit.isBot && unit.name, unit.classId && classTitle(unit.classId)].filter(Boolean).join(", ");

// Under the name of a character, much smaller: its class, after the name of who plays it (a bot's says nothing).
function Who({ unit }: { unit: { name: string; isBot: boolean; classId: string } }) {
  // (A summoned unit has no name: what it is stands above already.)
  if (!unit.classId || isSummon(unit.classId)) return null;
  return (
    <div className="ec-who">
      {!unit.isBot && <span>{unit.name}, </span>}
      {classTitle(unit.classId)}
    </div>
  );
}

// Controls and weaknesses in large, the rest in small.
function Effects({ effects, immunities = true }: { effects: EffectFrame[]; immunities?: boolean }) {
  return (
    <div className="ec-effects">
      <Afflictions effects={effects} />
      <Buffs effects={effects} immunities={immunities} />
    </div>
  );
}

function Fighters({ camp }: { camp: number }) {
  const self = useHudStore((s) => s.self);
  const target = useHudStore((s) => s.target);
  if (!self) return null;
  return (
    <div className="ec-fighters">
      <Self self={self} camp={camp} />
      <div className="ec-middle">
        <SelfCastBar />
        {!IS_TOUCH && (
          <div className="ec-bar">
            <Hotbar />
            <HeldObjects />
          </div>
        )}
      </div>
      {target && <Target target={target} camp={camp} />}
    </div>
  );
}

function Self({ self, camp }: { self: SelfFrame; camp: number }) {
  const actions = useHudStore((s) => s.actions);
  const wellTimed = useHudStore((s) => s.wellTimed);
  const jewel = useHudStore((s) => s.match?.purse?.jewel ?? "");
  return (
    <Fighter
      className="ec-self"
      name={characterName(self.classId, camp)}
      who={<Who unit={self} />}
      life={self.hp <= 0 ? t("frame.dead") : formatNumber(self.hp)}
      title={`${whoIs(self, camp)} (F1)`}
      onSelect={() => actions?.selectSelf()}
      portrait={
        <span className="ec-self-portrait">
          <Portrait classId={self.classId} camp={camp} hp={self.hp} maxHp={self.maxHp} lostHp={self.lostHp} tone="self" />
          <Bought items={[jewel]} />
          {wellTimed && (
            <span key={wellTimed.seq} className={`ec-timely${wellTimed.word === "dodge" ? " ec-timely-long" : ""}`} role="status">
              {t(`timely.${wellTimed.word}`)}
            </span>
          )}
        </span>
      }
      // One's own immunities are not shown.
      effects={<Effects effects={self.effects} immunities={false} />}
    />
  );
}

function Target({ target, camp }: { target: TargetFrame; camp: number }) {
  const tone = target.isSelf ? "self" : target.isAlly ? "ally" : "foe";
  const blocked = !target.isSelf && !target.inLineOfSight;
  const where = target.isSelf ? t("frame.you") : !target.inLineOfSight ? t("frame.outOfSight") : target.inMeleeRange ? t("frame.inMelee") : `${target.distance} m`;
  return (
    <Fighter
      className={`ec-target ec-target-${tone}`}
      name={characterName(target.classId, target.isAlly ? camp : 1 - camp)}
      who={<Who unit={target} />}
      life={target.hp <= 0 ? t("frame.dead") : formatNumber(target.hp)}
      portrait={<Portrait classId={target.classId} camp={target.isAlly ? camp : 1 - camp} hp={target.hp} maxHp={target.maxHp} lostHp={target.lostHp} tone={tone} />}
      effects={<Effects effects={target.effects} />}
    >
      {target.cast ? (
        <div className="ec-cast">
          {target.cast.abilityName} <span className={blocked ? "ec-blocked" : "ec-where-cast"}>{where}</span>
          <span className="ec-cast-bar">
            <b style={{ width: `${target.cast.progress * 100}%` }} />
          </span>
        </div>
      ) : (
        <div className={`ec-where${blocked ? " ec-blocked" : ""}`}>{where}</div>
      )}
    </Fighter>
  );
}

function Fighter(props: { className: string; name: string; who: ReactNode; life: string; title?: string; onSelect?: () => void; portrait: ReactNode; effects: ReactNode; children?: ReactNode }) {
  return (
    <div className={`ec-fighter ${props.className}`} title={props.title} onClick={props.onSelect}>
      {props.portrait}
      <div className="ec-words">
        <div className="ec-name">{props.name}</div>
        {props.who}
        <div className="ec-life">{props.life}</div>
        {props.children}
      </div>
      {props.effects}
    </div>
  );
}
