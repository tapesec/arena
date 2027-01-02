import {
  AFFLICTIONS,
  SALTS_FREE,
  SHOP,
  SHOP_SLOTS,
  crowdReaches,
  SKIRMISH,
  shopSeconds,
  advisedItem,
  readBar,
  shopNotes,
  skirmishClass,
  type ClassId,
  EFFECTS,
  MELEE_RANGE,
  PERMANENT,
  SPELL_RANGE,
  distance,
  canSee,
  isInMeleeRange,
  isIncapacitated,
  positionRelativeTo,
  smokeBetween,
  ROUND_DRAW,
  ROUND_RUNNING,
  type EffectCategory,
  type EffectKind,
  type SmokeCloud,
  type WallLine,
  attackHeld,
} from "@arena/shared";
import { abilityName } from "../i18n";
import type { ItemUse, PurseFrame, CastFrame, EffectFrame, GroupMemberFrame, LoadingFrame, MatchFrame, PartyFrame, RoundFrame, SelfFrame, TargetFrame, TeammateFrame } from "../store";
import type { IceWallView, MatchStateView } from "./matchState";
import type { PlayerView, PlayerVisual } from "./PlayerVisual";

// Cadres du HUD (soi, cible, groupe, partie, équipe, chargement) construits à partir de l'état synchronisé : le jeu les
// compare au dernier envoi et ne prévient React que s'ils ont changé (voir Game.refreshHud).

type NameOf = (id: string) => string;

export function buildSelfFrame(self: PlayerVisual, target: PlayerVisual | undefined, nameOf: NameOf, players: Iterable<PlayerVisual> = [], walls?: Map<string, IceWallView>, traps?: Map<string, { owner: string }>): SelfFrame {
  // (One already falling is no longer to be struck.)
  const falling = new Set([...(walls?.values() ?? [])].filter((w) => w.kind === "shadow").map((w) => String(w.pillar)));
  const units = [...players];
  // (As the server picks it: the dead one targeted, else the nearest.)
  const dead = units.filter((p) => !p.isAlive && !p.state.owner);
  const gaps = (target && dead.includes(target) ? [target] : dead).map((p) => distance(self.state, p.state));
  const image = units.find((p) => p.isAlive && p.state.owner === self.sessionId && (p.state.classId as string) === "mirrorImage");
  return {
    ...unitFrame(self.state, nameOf),
    classId: self.state.classId,
    id: self.sessionId,
    attacking: self.state.attacking,
    attackHeld: attackHeld(self.state.effects, target?.state.effects ?? []),
    song: self.state.song,
    queuedAbility: self.state.queuedAbility,
    // Le combo ne part que sur la cible de son ouverture.
    comboAbility: target && self.state.comboTarget === target.sessionId ? self.state.comboAbility : "",
    blockOpen: self.state.blockOpen ?? 0,
    image: image ? image.bornAt : 0,
    charging: self.state.charging,
    mirror: units.some((p) => p.isAlive && p.state.owner === self.sessionId && (p.state.classId as string) === "mirror"),
    traps: [...(traps?.values() ?? [])].filter((t) => t.owner === self.sessionId).length,
    pillar: [...(walls ?? [])].some(([id, w]) => w.kind === "pillar" && !falling.has(id) && w.team === self.state.team && distance(self.state, { x: (w.x1 + w.x2) / 2, z: (w.z1 + w.z2) / 2 }) - w.half <= MELEE_RANGE),
    dead: gaps.length ? Math.ceil(Math.min(...gaps)) : -1,
  };
}

// Smoke hides the target from us. (Not our allies; and his prey, the Nightrunner always sees.)
export function hiddenBySmoke(self: PlayerVisual, target: PlayerVisual, clouds: Iterable<SmokeCloud> | undefined): boolean {
  if (target.state.team !== self.state.team && target.unseen) return true;
  if (!clouds || target.state.team === self.state.team || !smokeBetween(self.state, target.state, clouds)) return false;
  return ![...target.state.effects].some((e) => e.kind === "contract" && e.source === self.sessionId);
}

export function buildTargetFrame(self: PlayerVisual, target: PlayerVisual, nameOf: NameOf, clouds?: Iterable<SmokeCloud>, pillars: readonly WallLine[] = []): TargetFrame {
  return {
    ...unitFrame(target.state, nameOf),
    classId: target.state.classId,
    isSelf: target === self,
    isAlly: target.state.team === self.state.team,
    distance: Math.round(distance(self.state, target.state)),
    distanceUp: Math.ceil(distance(self.state, target.state)),
    inMeleeRange: isInMeleeRange(self.state, target.state),
    inLineOfSight: canSee(self.state, target.state, pillars),
    smoked: hiddenBySmoke(self, target, clouds),
    position: positionRelativeTo(target.state, self.state),
  };
}

type PlayerOf = (id: string) => { name: string; isBot: boolean; classId: string; team: number } | undefined;

// Soi en premier (F1), puis les coéquipiers dans l'ordre de leurs touches (F2 à F8).
export function buildGroup(self: PlayerVisual, members: PlayerVisual[], target: PlayerVisual | undefined, nameOf: NameOf, pillars: readonly WallLine[] = []): GroupMemberFrame[] {
  return [self, ...members].map((p) => memberFrame(self, p, target, nameOf, pillars));
}

// 3v3 format: the opposing team, in an order that does not move during the match.
export function buildFoes(self: PlayerVisual, players: Iterable<PlayerVisual>, target: PlayerVisual | undefined, nameOf: NameOf, pillars: readonly WallLine[] = []): GroupMemberFrame[] {
  return [...players].filter((p) => p.state.team !== self.state.team && !p.state.owner).map((p) => memberFrame(self, p, target, nameOf, pillars));
}

// From the stands: one camp, everyone alike.
export function buildWatched(players: Iterable<PlayerVisual>, team: number, nameOf: NameOf): GroupMemberFrame[] {
  return [...players].filter((p) => p.state.team === team && !p.state.owner).map((p) => memberFrame(undefined, p, undefined, nameOf));
}

function memberFrame(self: PlayerVisual | undefined, p: PlayerVisual, target: PlayerVisual | undefined, nameOf: NameOf, pillars: readonly WallLine[] = []): GroupMemberFrame {
  return {
    id: p.sessionId,
    isSelf: p === self,
    name: p.state.name,
    isBot: p.state.isBot,
    classId: p.state.classId,
    hp: p.state.hp,
    maxHp: p.state.maxHp,
    lostHp: lostLife(p.state),
    casting: castFrame(p.state)?.abilityName ?? null,
    effects: sortAfflictionsFirst(effectFrames(p.state, nameOf, true)),
    bought: [],
    inRange: !self || p === self || (!p.unseen && distance(self.state, p.state) <= SPELL_RANGE && canSee(self.state, p.state, pillars)),
    isTarget: p === target,
  };
}

type Purses = MatchStateView["purses"];

// The same, with what each has bought.
export function withPurses(members: GroupMemberFrame[], purses: Purses): GroupMemberFrame[] {
  return members.map((member) => {
    const purse = purses?.get(member.id);
    return purse ? { ...member, bought: SHOP_SLOTS.map((slot) => purse[slot]).filter(Boolean) } : member;
  });
}

// Life (share of the greatest) under which the life potion is worth drinking: nothing of it is lost.
const LIFE_WANTED = 1 - SHOP.life;

// The potion: it would be refused, or this is the moment.
export function potionUse(potion: string, self: Pick<PlayerVisual, "isAlive" | "state" | "hasEffect">): ItemUse {
  if (!potion || !self.isAlive) return "";
  // (Only the salts work on who can do nothing.)
  if (potion !== "salts" && isIncapacitated(self.state.effects)) return "useless";
  if (potion === "lifePotion") {
    const life = self.state.hp / self.state.maxHp;
    return life >= 1 ? "useless" : life <= LIFE_WANTED ? "now" : "";
  }
  const kinds = potion === "antidote" ? AFFLICTIONS : SALTS_FREE;
  if (!kinds.some((kind) => self.hasEffect(kind))) return "useless";
  // (Slowed only: the salts would work, but there is no need to hurry.)
  return potion === "salts" && !kinds.some((kind) => kind !== "snare" && self.hasEffect(kind)) ? "" : "now";
}

// The stone: an enemy in reach stands still for long enough, casting or held where it is. (The peel has no moment of its own.)
export function crowdUse(crowd: string, team: number, players: Iterable<Pick<PlayerVisual, "isAlive" | "state" | "hasEffect" | "unseen">>): ItemUse {
  if (crowd !== "stone") return "";
  for (const p of players) {
    const { state } = p;
    if (!p.isAlive || state.team === team || state.owner || p.unseen || p.hasEffect("immuneStun") || p.hasEffect("stun") || !crowdReaches(team, state)) continue;
    if (p.hasEffect("root") || (state.castAbility && state.castDuration - state.castElapsed > SHOP.stone.flight + 0.1)) return "now";
  }
  return "";
}

// Our purse, and the shop while it is open.
export function buildShop(state: MatchStateView, visual: PlayerVisual, selfId: string, players: Iterable<PlayerVisual>): { purse?: PurseFrame; shop?: MatchFrame["shop"] } {
  const self = visual.state;
  const held = state.purses?.get(selfId);
  if (!held) return {};
  const { money, crowd, potion, jewel, ready, earned } = held;
  const everyone = [...players].filter((p) => !p.state.owner);
  const fighting = state.phase === "fighting" && (state.roundWinner ?? ROUND_RUNNING) === ROUND_RUNNING;
  const purse = { money, crowd, potion, jewel, ready, earned, potionUse: fighting ? potionUse(potion, visual) : ("" as const), crowdUse: fighting ? crowdUse(crowd, self.team, everyone) : ("" as const) };
  if (!state.shop) return { purse };
  const enemies = everyone.filter((p) => p.state.team !== self.team && p.state.classId).map((p) => skirmishClass(p.state.classId as ClassId, p.state.team, readBar(p.state.bar)).abilities);
  const notes = shopNotes({ classId: self.classId as ClassId, enemies });
  return { purse, shop: { left: Math.max(0, Math.min(shopSeconds(state.round ?? 2), Math.ceil(state.phaseTimeLeft - SKIRMISH.countdown))), advised: advisedItem(purse, notes)?.id ?? null } };
}

// playerOf: the player of that id (best player of a 3v3 round).
export function buildMatchFrame(state: MatchStateView, myTeam: number, playerOf?: PlayerOf, selfId = ""): MatchFrame {
  const entrant = state.entrants?.get(selfId);
  return {
    phase: state.phase,
    timeLeft: Math.ceil(state.phaseTimeLeft),
    team: myTeam,
    camp: myTeam,
    winner: state.winner,
    ...(state.watchers?.has(selfId) && { watching: true }),
    botsAuto: state.botsAuto ?? true,
    ...(entrant && { entering: { classId: entrant.classId } }),
    humans: [state.humans0 ?? 0, state.humans1 ?? 0],
    ...(state.round ? { round: buildRoundFrame(state, myTeam, playerOf) } : {}),
    ...(state.party ? { party: buildPartyFrame(state, state.party, selfId) } : {}),
  };
}

// Private room, in the lobby: names of the members who ask this player to trade places.
export function askingUs(state: Pick<MatchStateView, "phase" | "party" | "partyMembers">, selfId: string): string[] {
  if (!state.party || state.phase !== "classSelect") return [];
  const members = [...(state.partyMembers ?? [])];
  const self = members.find(([, m]) => m.session === selfId)?.[0];
  return self ? members.filter(([, m]) => m.asks === self).map(([, m]) => m.name) : [];
}

function buildPartyFrame(state: MatchStateView, code: string, selfId: string): PartyFrame {
  const members = [...(state.partyMembers ?? [])].map(([id, m]) => ({
    id,
    name: m.name,
    team: m.team,
    ready: m.ready,
    leader: m.leader,
    isSelf: m.session !== "" && m.session === selfId,
    place: m.place,
    session: m.session,
    asks: m.asks,
    refusedBy: m.refusedBy,
  }));
  return {
    code,
    members,
    announce: state.partyAnnounce ?? "",
    password: state.partyPassword ?? "",
    hosting: members.some((m) => m.isSelf && m.id === state.partyHost),
    leading: members.some((m) => m.isSelf && m.leader),
    wins: [state.partyWins0 ?? 0, state.partyWins1 ?? 0],
    running: state.partyRound ? { round: state.partyRound, wins: [state.partyRoundWins0 ?? 0, state.partyRoundWins1 ?? 0] } : null,
  };
}

// 3v3 format: the round, seen by one's team.
function buildRoundFrame(state: MatchStateView, myTeam: number, playerOf?: PlayerOf): RoundFrame {
  const best = state.roundBest ? playerOf?.(state.roundBest) : undefined;
  const wins = [state.wins0 ?? 0, state.wins1 ?? 0];
  const winner = state.roundWinner ?? ROUND_RUNNING;
  return {
    number: state.round ?? 0,
    mine: wins[myTeam] ?? 0,
    theirs: wins[1 - myTeam] ?? 0,
    result: winner === ROUND_RUNNING ? null : winner === ROUND_DRAW ? "draw" : winner === myTeam ? "won" : "lost",
    best: best ? { name: best.isBot ? "" : best.name, classId: best.classId, ally: best.team === myTeam } : null,
    intro: !!state.intro,
    shrinking: (state.shrinkRadius ?? 0) > 0,
    gatesOpen: !!state.gatesOpen,
  };
}

// Le serveur ne nous envoie que nos coéquipiers pendant le choix des classes.
export function buildTeammates(self: PlayerVisual, players: Iterable<PlayerVisual>): TeammateFrame[] {
  return (
    [...players]
      .filter((p) => p.state.team === self.state.team && !p.state.owner)
      .map((p) => ({
        id: p.sessionId,
        name: p.state.name,
        classId: p.state.classId,
        isSelf: p === self,
        isBot: p.state.isBot,
        ready: !!p.state.ready,
        bar: readBar(p.state.bar),
      }))
      // Soi-même, puis les autres joueurs, puis les bots.
      .sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || Number(a.isBot) - Number(b.isBot))
  );
}

// Écran de chargement : tous les joueurs de la partie (le serveur les envoie tous, sans leur classe). Le sien est pris
// du suivi local (selfPercent), plus à jour.
export function buildLoading(loadingState: MatchStateView["loading"], selfId: string, selfPercent: number): LoadingFrame[] {
  return loadingState
    ? [...loadingState.entries()].map(([id, entry]) => ({
        id,
        name: entry.name,
        team: entry.team,
        isBot: entry.isBot,
        isSelf: id === selfId,
        progress: id === selfId ? selfPercent : entry.progress,
      }))
    : [];
}

// What Consumption has taken off its greatest life, until it comes back (hatched on its life).
export function lostLife(state: { effects: Iterable<{ kind: string; value: number }> }): number {
  for (const effect of state.effects) if (effect.kind === "withered") return Math.max(0, effect.value);
  return 0;
}

function unitFrame(state: PlayerView, nameOf: (id: string) => string) {
  return {
    name: state.name,
    isBot: state.isBot,
    hp: state.hp,
    maxHp: state.maxHp,
    lostHp: lostLife(state),
    cast: castFrame(state),
    effects: effectFrames(state, nameOf),
  };
}

// Les afflictions d'abord (ce qu'il faut purifier), puis les buffs, puis les immunités.
const CATEGORY_ORDER: Record<EffectCategory, number> = { control: 0, debuff: 1, buff: 2, immunity: 3 };

function sortAfflictionsFirst(effects: EffectFrame[]): EffectFrame[] {
  return effects.sort((a, b) => CATEGORY_ORDER[EFFECTS[a.kind].category] - CATEGORY_ORDER[EFFECTS[b.kind].category]);
}

function castFrame(state: PlayerView): CastFrame | null {
  if (!state.castAbility || state.castDuration <= 0) return null;
  return {
    abilityName: abilityName(state.castAbility),
    progress: Math.min(1, state.castElapsed / state.castDuration),
    seq: state.castSeq,
  };
}

// Durée restante à la seconde, au dixième dans les dernières secondes (compte à rebours) : le HUD n'est pas redessiné
// à chaque rafraîchissement. coarse : toujours à la seconde (fenêtre de groupe, sans chiffre).
const FINE_COUNTDOWN = 3;
export function roundRemaining(remaining: number, coarse: boolean): number {
  if (coarse || remaining >= FINE_COUNTDOWN) return Math.ceil(remaining);
  return Math.max(0.1, Math.ceil(remaining * 10) / 10);
}

export function effectFrames(state: PlayerView, nameOf: (id: string) => string, coarse = false): EffectFrame[] {
  return [...state.effects].map((e) => ({
    kind: e.kind as EffectKind,
    remaining: e.remaining === PERMANENT ? null : roundRemaining(e.remaining, coarse),
    duration: e.remaining === PERMANENT || !(e.duration > 0) ? null : e.duration,
    sourceId: e.source,
    source: nameOf(e.source),
    ...((e.kind === "bleeding" || e.kind === "glint") && { count: e.value }),
  }));
}
