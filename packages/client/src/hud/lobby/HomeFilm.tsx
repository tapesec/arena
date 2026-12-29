// The film behind the home screen: the arena is drawn, then fights go on in a loop. The first time only: whoever comes
// back from a match finds the fights. Browsers keep a page silent until its first click: the drawing starts without a
// sound, and again from its beginning with the menu's music, which it was drawn on. Not downloaded when the device
// saves data or reduces motion, until its button is pressed.
import { useEffect, useRef, useState, type RefObject } from "react";
import { assetUrl } from "../../assets";
import { audio } from "../../audio/AudioManager";
import { HOME_VOICES } from "../../game/announcerLines";
import { MUSIC } from "../../game/commonSounds";
import { filmReady, savesData, setHomeOpening } from "../../game/homeWarmup";
import { t } from "../../i18n";
import { HOME_FIGHTS_AT, HOME_FIGHTS_END, homeFilm, homePoster } from "../../pictures";
import { useHudStore } from "../../store";

// The end card, the narrator who says the name of the game on it, and its end (seconds of the film).
const CARD_AT = 40.7;
const NAME_AT = 41.25;
const OPENING_END = 49.6;
// The sounds of the fights (HOME_VOICES.fights) begin here, just before the first of them.
const FIGHT_SOUNDS_AT = 20.72;
// The sheet of paper, before the film is there.
const PAPER = "#f3e9d9";
// Not shown again to whoever has seen this much of it (seconds).
const SEEN_AFTER = 2;
// A film that stands still this long is not waited for; a narrator later than this on the music does not speak.
const STALLED_MS = 6000;
// Shorter once it has its sounds, which would go on without it.
const STALLED_WITH_SOUND_MS = 1500;
const VOICE_LATE_MS = 700;
let opened = false;

interface Film {
  video: RefObject<HTMLVideoElement | null>;
  // Asked for (the browser may refuse to start it alone: battery saver on an iPhone).
  playing: boolean;
  setPlaying: (playing: boolean) => void;
  // The film is shown whole, from the drawing to its end card: the title of the page waits for the end.
  opening: boolean;
  // Its end card, which has the name of the game: nothing darkens it.
  card: boolean;
}

const loadVoice = (file: string): Promise<AudioBuffer | null> =>
  fetch(assetUrl(file))
    .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(String(response.status)))))
    .then((data) => audio.output.context.decodeAudioData(data))
    .catch(() => null);

const startsAlone = () =>
  !matchMedia("(prefers-reduced-motion: reduce)").matches && !savesData();

export function useHomeFilm(): Film {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(startsAlone);
  const [opening, setOpening] = useState(!opened && playing);
  const [card, setCard] = useState(false);
  useOpening(video, playing, opening, setOpening, setCard);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (!playing) {
      element.pause();
      filmReady();
      return;
    }
    if (!element.src) {
      element.src = homeFilm();
      if (!opening) toFights(element);
    }
    // The download had failed: again.
    else if (element.error) {
      element.load();
      toFights(element);
    }
    element.play().catch((error: unknown) => {
      // Unmounted, or paused meanwhile: not a refusal.
      if (error instanceof DOMException && error.name === "AbortError") return;
      setPlaying(false);
    });
    // (Whether the opening is shown only counts when the film is first asked for.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      // Gone to a match: no opening on the way back, however little of it was seen.
      if (useHudStore.getState().inGame) opened = true;
      if (!element) return;
      element.pause();
      element.removeAttribute("src");
      element.load();
    };
  }, []);
  return { video, playing, setPlaying, opening, card: opening && card };
}

// From the drawing to the fights (a film just asked for has no length yet: Safari would forget the jump).
function toFights(element: HTMLVideoElement) {
  const jump = () => void (element.currentTime = HOME_FIGHTS_AT);
  if (element.readyState >= HTMLMediaElement.HAVE_METADATA) jump();
  else element.addEventListener("loadedmetadata", jump, { once: true });
}

// The opening: its sound, with the music, and its end. Whatever disturbs it (pause, hidden tab, slow or broken download)
// ends it at once: the title shows, over the fights.
function useOpening(
  video: RefObject<HTMLVideoElement | null>,
  playing: boolean,
  opening: boolean,
  setOpening: (opening: boolean) => void,
  setCard: (card: boolean) => void,
) {
  const active = playing && opening;
  const lines = useRef<({ stop(): void } | null)[]>([]);
  const hush = () => {
    for (const line of lines.current) line?.stop();
    lines.current = [];
  };
  useEffect(() => {
    const element = video.current;
    if (!active || !element) return;
    let gone = false;
    let sounding = false;
    let movedAt = performance.now();
    let title: AudioBuffer | null = null;
    setHomeOpening(true);
    const voices = Promise.all([loadVoice(HOME_VOICES.intro), loadVoice(HOME_VOICES.title), loadVoice(HOME_VOICES.fights)]);
    const say = (buffer: AudioBuffer | null, options?: { delay: number; overMusic: boolean }) => {
      const line = buffer && audio.playVoice(buffer, 1, options);
      lines.current.push(line);
      return line;
    };
    const end = () => {
      gone = true;
      opened = true;
      setOpening(false);
    };
    const giveUp = () => {
      if (gone) return;
      hush();
      end();
      toFights(element);
    };
    const unsubscribe = audio.onMusicStarted((id) => {
      if (id !== MUSIC.menu) return;
      const started = performance.now();
      void voices.then(([intro, name, fights]) => {
        // Too late for the music, or no picture to go with it: the drawing goes on without a sound.
        if (gone || sounding || performance.now() - started > VOICE_LATE_MS || element.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return;
        if (!say(intro)) return;
        say(fights, { delay: FIGHT_SOUNDS_AT, overMusic: true });
        sounding = true;
        title = name;
        movedAt = performance.now();
        element.currentTime = 0;
      });
    });
    const watch = () => {
      movedAt = performance.now();
      // Seen, even if the page is left before the end.
      if (element.currentTime > SEEN_AFTER) opened = true;
      if (gone) return;
      setCard(element.currentTime >= CARD_AT);
      if (sounding && title && element.currentTime >= NAME_AT) {
        say(title);
        title = null;
      }
      if (element.currentTime < OPENING_END) return;
      end();
      toFights(element);
    };
    const hidden = () => document.hidden && giveUp();
    const stalled = setInterval(() => performance.now() - movedAt > (sounding ? STALLED_WITH_SOUND_MS : STALLED_MS) && giveUp(), 500);
    element.addEventListener("timeupdate", watch);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      gone = true;
      setHomeOpening(false);
      unsubscribe();
      clearInterval(stalled);
      element.removeEventListener("timeupdate", watch);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [active, video, setOpening, setCard]);
  // Stopped by its button, by an error, or refused by the browser: asked for again, it shows the fights.
  useEffect(() => {
    if (playing || !opening) return;
    hush();
    opened = true;
    setOpening(false);
    if (video.current?.src) toFights(video.current);
  }, [playing, opening, video, setOpening]);
  // Leaving the home: the narrator does not go on over the lobby.
  useEffect(() => hush, []);
}

export function HomeFilm({ film }: { film: Film }) {
  return (
    <div className="lb-film" style={film.opening ? { backgroundColor: PAPER } : { backgroundImage: `url("${homePoster()}")` }} aria-hidden="true">
      <video
        ref={(element) => {
          film.video.current = element;
          // React does not write the attribute, which some browsers want for a film that starts alone.
          if (element) element.defaultMuted = element.muted = true;
        }}
        onTimeUpdate={({ currentTarget }) => {
          if (!film.opening && currentTarget.currentTime >= HOME_FIGHTS_END) currentTarget.currentTime = HOME_FIGHTS_AT;
        }}
        // (A page that was not given the time soon enough.)
        onEnded={({ currentTarget }) => {
          currentTarget.currentTime = HOME_FIGHTS_AT;
          currentTarget.play().catch(() => undefined);
        }}
        playsInline
        preload="none"
        tabIndex={-1}
        onCanPlayThrough={filmReady}
        // (Its button asks for it again.)
        onError={({ currentTarget }) => {
          filmReady();
          if (currentTarget.src) film.setPlaying(false);
        }}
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
