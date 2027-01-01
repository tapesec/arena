// The name of a character, with something about them after it, much smaller: their class (« Bront, le Gardien ») or who
// plays them.
import { characterName, classTitle } from "../i18n";

export function CharacterName({ classId, camp }: { classId: string; camp: number }) {
  const title = classTitle(classId);
  return (
    <>
      {characterName(classId, camp)}
      {/* (Too long for the small plates of the lobby: "la Nécromancienne".) */}
      <small className={`who-class${title.length > 15 ? " who-long" : ""}`}>
        <span className="who-comma">, </span>
        {title}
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
