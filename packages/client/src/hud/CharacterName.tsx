// The name of a character, with something about them after it, much smaller: their class (« Bront, le Gardien ») or who
// plays them.
import { characterName, classTitle } from "../i18n";

export function CharacterName({ classId, camp }: { classId: string; camp: number }) {
  return (
    <>
      {characterName(classId, camp)}
      <small className="who-class">
        <span className="who-comma">, </span>
        {classTitle(classId)}
      </small>
    </>
  );
}

// "Bront Lionnel": who plays the character, after its name.
export function PlayedCharacter({ classId, camp, player }: { classId: string; camp: number; player: string }) {
  return (
    <>
      {characterName(classId, camp)}
      {player && <small className="who-player"> {player}</small>}
    </>
  );
}
