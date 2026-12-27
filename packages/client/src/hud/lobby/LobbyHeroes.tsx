// The characters of the lobby: in 3D as soon as they are loaded (see heroes.ts), their pictures until then (and for good
// without WebGL).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IS_TOUCH } from "../../touch";
import { lobbyReady } from "../../game/lobbyPriority";
import { Standing } from "./Fighter";
import { Heroes, keyOf, type Place } from "./heroes";
import type { Box } from "./Plate";

export type { Place };

// box: of the canvas on the stage; places: on the stage. salute: the class just picked, n growing at each pick.
export function LobbyHeroes({ camp, box, scale, places, salute }: { camp: number; box: Box; scale: number; places: Place[]; salute: { classId: string; n: number } | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const heroes = useRef<Heroes | null>(null);
  const [ready, setReady] = useState<string[]>([]);
  // A phone draws only the player's own: less memory.
  const drawn = IS_TOUCH ? places.filter((place) => !place.behind) : places;
  const shown = JSON.stringify(drawn);

  useLayoutEffect(() => {
    setReady([]);
    try {
      heroes.current = new Heroes(canvas.current!, camp, box.width, box.height, setReady);
    } catch (error) {
      console.warn("Lobby characters in pictures", error);
      lobbyReady();
    }
    return () => {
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
        .map((place) => (
          <Standing key={place.id} classId={place.classId} camp={camp} x={place.x} y={place.y} height={place.height} front={!place.behind} />
        ))}
      {/* (A canvas whose context is gone cannot be used again: a new one for each camp.) */}
      <canvas key={camp} ref={canvas} className="lb-heroes" style={{ ...box, visibility: ready.length ? undefined : "hidden" }} aria-hidden="true" />
    </>
  );
}
