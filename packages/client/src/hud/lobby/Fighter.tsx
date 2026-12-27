// The painted characters in the lobby: standing (their feet on a line), or their bust in a plate.
import { fighterPicture } from "../../pictures";
import fighters from "./fighters.json";

// In the pictures (1100 x 1120, see scripts/pack-interface.mjs), for each camp: middle of the face, width of the square
// around it, line of the feet; scale: to show every character at the same height.
type Fighter = { face: number[][]; size: number[]; feet: number[]; scale: number };
const PICTURE = { width: 1100, height: 1120 };
const STANDING = 1050;

const fighter = (classId: string): Fighter | undefined => (fighters as Record<string, Fighter>)[classId];

// x: middle of the character; y: line of the feet; height: of a character of the usual size.
export function Standing({ classId, camp, x, y, height, front = false }: { classId: string; camp: number; x: number; y: number; height: number; front?: boolean }) {
  const data = fighter(classId);
  if (!data) return null;
  const feet = data.feet[camp];
  return (
    <img
      className={`lb-fighter${front ? " lb-fighter-front" : ""}`}
      src={fighterPicture(classId, camp)}
      alt=""
      draggable={false}
      style={{ ...PICTURE, left: x - PICTURE.width / 2, top: y - feet, transformOrigin: `50% ${feet}px`, transform: `scale(${(height / STANDING) * data.scale})` }}
    />
  );
}

export function Bust({ classId, camp, width, height }: { classId: string; camp: number; width: number; height: number }) {
  const data = fighter(classId);
  if (!data) return null;
  const [x, y] = data.face[camp];
  const scale = width / (data.size[camp] * 1.25);
  return (
    <span
      className="lb-bust"
      style={{
        width,
        height,
        backgroundImage: `url("${fighterPicture(classId, camp)}")`,
        backgroundSize: `${PICTURE.width * scale}px auto`,
        backgroundPosition: `${width / 2 - x * scale}px ${height / 2 - y * scale}px`,
      }}
    />
  );
}
