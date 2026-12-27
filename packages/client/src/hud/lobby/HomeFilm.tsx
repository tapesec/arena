// The fight behind the home screen: a silent loop, on top of its poster (its own first image, so nothing jumps). Not
// downloaded when the device saves data or reduces motion, until its button is pressed.
import { useEffect, useRef, useState, type RefObject } from "react";
import { filmReady, savesData } from "../../game/homeWarmup";
import { t } from "../../i18n";
import { homeFilm, homePoster } from "../../pictures";

interface Film {
  video: RefObject<HTMLVideoElement | null>;
  // Asked for (the browser may refuse to start it alone: battery saver on an iPhone).
  playing: boolean;
  setPlaying: (playing: boolean) => void;
}

const startsAlone = () =>
  !matchMedia("(prefers-reduced-motion: reduce)").matches && !savesData();

export function useHomeFilm(): Film {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(startsAlone);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (!playing) {
      element.pause();
      filmReady();
      return;
    }
    if (!element.src) element.src = homeFilm();
    // The download had failed: again.
    else if (element.error) element.load();
    element.play().catch((error: unknown) => {
      // Unmounted, or paused meanwhile: not a refusal.
      if (error instanceof DOMException && error.name === "AbortError") return;
      setPlaying(false);
    });
  }, [playing]);
  // A phone stops the film when its browser goes to the background: it goes on at the return.
  useEffect(() => {
    const back = () => {
      if (!document.hidden && playing) video.current?.play().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [playing]);
  // Leaving the home: its decoder and its memory go back to the game at once.
  useEffect(() => {
    const element = video.current;
    return () => {
      if (!element) return;
      element.pause();
      element.removeAttribute("src");
      element.load();
    };
  }, []);
  return { video, playing, setPlaying };
}

export function HomeFilm({ film }: { film: Film }) {
  return (
    <div className="lb-film" style={{ backgroundImage: `url("${homePoster()}")` }} aria-hidden="true">
      <video
        ref={(element) => {
          film.video.current = element;
          // React does not write the attribute, which some browsers want for a film that starts alone.
          if (element) element.defaultMuted = element.muted = true;
        }}
        loop
        playsInline
        preload="none"
        tabIndex={-1}
        onCanPlayThrough={filmReady}
        onError={filmReady}
      />
    </div>
  );
}

export function FilmButton({ film }: { film: Film }) {
  return (
    <button type="button" className="lb-film-button" aria-label={t(film.playing ? "home.filmPause" : "home.filmPlay")} onClick={() => film.setPlaying(!film.playing)}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={film.playing ? "M5 3h5v18H5zM14 3h5v18h-5z" : "M6 3l15 9-15 9z"} />
      </svg>
    </button>
  );
}
