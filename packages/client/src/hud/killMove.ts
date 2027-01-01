// What finished a player off, in the announcements, the feed and the recap: its icon and its name.
import { abilityIcon } from "../abilityBar";
import { SWORDS } from "../classIcons";
import { abilityName, t } from "../i18n";

// The auto attack in the combat events.
export const AUTO_ATTACK_ID = "auto";
// Death outside the shrinking play zone: nobody's kill (see server CombatSystem.zoneDamage).
export const ZONE_DAMAGE_ID = "zone";

// The bolts of the elementals bear the name and the icon of the ability that summons them.
const STRIKES: Record<string, string> = { elementalBolt: "fireElementals", ballistaBolt: "ballista", minecartCrash: "minecart" };
export const strikeOf = (abilityId: string) => STRIKES[abilityId] ?? abilityId;

export function killIcon(abilityId: string): string {
  return (abilityId !== AUTO_ATTACK_ID && abilityIcon(abilityId)) || SWORDS;
}

export function killMove(abilityId: string): string {
  return abilityId === AUTO_ATTACK_ID ? t("kill.auto") : abilityId === ZONE_DAMAGE_ID ? t("kill.zone") : abilityName(abilityId);
}
