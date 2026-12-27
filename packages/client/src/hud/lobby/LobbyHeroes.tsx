// The characters of the lobby, in 3D (see heroes.ts): a word while they load, their pictures only where the 3D does not
// come (they do not stand exactly alike: one turning into the other is a jump).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { IS_TOUCH } from "../../touch";
import { lobbyReady } from "../../game/lobbyPriority";
import { t } from "../../i18n";
import { Standing } from "./Fighter";
import { Heroes, keyOf, type Place } from "./heroes";
import type { Box } from "./Plate";

export type { Place };

// box: of the canvas on the stage; places: on the stage. salute: the class just picked, n growing at each pick.
export function LobbyHeroes({ camp, box, scale, places, salute }: { camp: number; box: Box; scale: number; places: Place[]; salute: { classId: string; n: number } | null }) {
  const frame = useRef<HTMLDivElement>(null);
  const heroes = useRef<Heroes | null>(null);
  const [{ ready, missing }, setHeroes] = useState<{ ready: string[]; missing: string[] | "all" }>({ ready: [], missing: [] });
  // A phone draws only the player's own: less memory.
  const drawn = IS_TOUCH ? places.filter((place) => !place.behind) : places;
  const shown = JSON.stringify(drawn);

  useLayoutEffect(() => {
    setHeroes({ ready: [], missing: [] });
    // Its own canvas each time: a canvas keeps its context, which the engine before closes a little later. (Shared, the
    // table of the materials came out empty in development, where React mounts everything twice.)
    const canvas = document.createElement("canvas");
    frame.current!.append(canvas);
    try {
      heroes.current = new Heroes(canvas, camp, box.width, box.height, (ready, missing) => setHeroes({ ready, missing }));
    } catch (error) {
      console.warn("Lobby characters in pictures", error);
      setHeroes({ ready: [], missing: "all" });
      lobbyReady();
    }
    return () => {
      canvas.remove();
      heroes.current?.dispose();
      heroes.current = null;
    };
  }, [camp, box]);
  useEffect(() => heroes.current?.resize(scale), [camp, box, scale]);
  useEffect(() => {
    const there = (JSON.parse(shown) as Place[]).map((place) => ({ ...place, x: place.x - box.left, y: place.y - box.top }));
    heroes.current?.show(there);
  }, [camp, box, shown]);
  useEffect(() => {
    if (salute && !matchMedia("(prefers-reduced-motion: reduce)").matches) heroes.current?.salute(keyOf({ id: "self", classId: salute.classId }));
  }, [salute]);

  // The player's own is there: the game may load the rest (see lobbyPriority; it does not wait for long).
  const own = ready.some((key) => key.startsWith("self-"));
  useEffect(() => {
    if (own) lobbyReady();
  }, [own]);

  return (
    <>
      {places
        .filter((place) => !ready.includes(keyOf(place)))
        .map((place) => {
          const key = keyOf(place);
          const picture = <Standing key={key} classId={place.classId} camp={camp} x={place.x} y={place.y} height={place.height} front={!place.behind} />;
          return missing === "all" || missing.includes(key) || !drawn.includes(place) ? picture : <Awaited key={`${camp}-${key}`} place={place} picture={picture} />;
        })}
      <div key={camp} ref={frame} className={`lb-heroes${ready.length ? " lb-heroes-on" : ""}`} style={{ ...box, visibility: ready.length ? undefined : "hidden" }} aria-hidden="true" />
    </>
  );
}

// Longest wait for a character in 3D before its picture (slow connection), in milliseconds.
const PATIENCE = 8000;

// (The word shows a little late, see lobby.css: a character already in the cache is there before.)
function Awaited({ place, picture }: { place: Place; picture: ReactNode }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), PATIENCE);
    return () => clearTimeout(timer);
  }, []);
  if (late) return picture;
  return (
    <div className={`lb-awaited${place.behind ? "" : " lb-awaited-front"}`} style={{ left: place.x, top: place.y - place.height * 0.45 }}>
      {t("skirmish.loadingCharacter")}
    </div>
  );
}
