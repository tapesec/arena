import assert from "node:assert/strict";
import { describe, it } from "node:test";
import catalog from "./animationCatalog.json";
import { CAST_LOOP, relaxedAnimations } from "./game/CharacterAnimator";
import { CLASS_ANIMATIONS, classClips, usedAnimations } from "./game/characterAssets";
import { SHOT_CLIP } from "./game/shotGesture";
import { shootsBolts } from "./game/spellFx";
import { TUNING } from "./game/tuning";
import { MIXAMO_ANIMATIONS } from "./game/mixamo";

// The animation page (animations.html) lists only what this catalog holds: every clip the game can load must be in it.
describe("animation catalog", () => {
  const names = (catalog as { name: string }[]).map((a) => a.name);

  it("lists every clip loaded from a file (Mixamo, Tripo, Kevin Iglesias)", () => {
    const listed = new Set(names);
    const missing = Object.keys(MIXAMO_ANIMATIONS).filter((name) => !listed.has(name));
    assert.deepEqual(missing, [], "add them to animationCatalog.json");
  });

  it("lists every clip the classes and the tuning use", () => {
    const listed = new Set(names);
    assert.deepEqual([...usedAnimations()].filter((name) => !listed.has(name)), []);
  });

  // Death, roll, common cast, stun, and the hits taken (see CharacterAnimator).
  const COMMON = ["Death01", "Roll", CAST_LOOP, "Idle_No_Loop", "Zombie_Idle_Loop", "Hit_Chest", "Hit_Head", "Hit_Knockback", "Sword_Block"];
  const reactions = Object.values(TUNING).flatMap((entries) => Object.values(entries).flatMap((entry) => entry.impact?.reaction?.animation ?? []));

  it("gives the characters of a class every clip it plays", () => {
    for (const [classId, set] of Object.entries(CLASS_ANIMATIONS)) {
      // A gesture tuned in the editor replaces the one declared with the class.
      const played = (clips: Record<string, string> | undefined) => Object.entries(clips ?? {}).flatMap(([id, clip]) => (TUNING[classId]?.[id] ? [] : [clip]));
      const cast = Object.fromEntries(Object.entries(set.castGestures ?? {}).map(([id, gesture]) => [id, gesture.animation]));
      const tuned = Object.values(TUNING[classId] ?? {}).flatMap((entry) => entry.clips.map((clip) => clip.animation));
      const needed = [...set.attacks, ...played(set.abilities), ...played(cast), ...played(set.casts), ...Object.values(set.stances ?? {}), ...tuned];
      const given = classClips(classId);
      const missing = [...needed, ...relaxedAnimations(set.idle), ...COMMON, ...reactions, ...(shootsBolts(classId) ? [SHOT_CLIP] : [])].filter((name) => name && !given.has(name));
      assert.deepEqual(missing, [], classId);
    }
  });

  it("lists each clip once", () => {
    assert.equal(new Set(names).size, names.length);
  });
});
