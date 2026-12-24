// Sons d'ambiance de la carte (en jeu et dans le mode jeu de l'éditeur) : un fond par rive (l'Aube : prairie et oiseaux ;
// le Crépuscule : vent froid et grillons) qui passe de l'un à l'autre avec la nuit, des boucles proches (rivière,
// fontaine, braseros) dont le volume suit la distance, et des cris isolés de temps en temps (chouette et corbeau au
// Crépuscule ; cloche lointaine à l'Aube). Sons générés avec ElevenLabs (voir gdd.md, « Sons d'ambiance »),
// servis depuis public/ambience (hors du dépôt, comme les autres sons).
import { afterLoadingScreen } from "./game/loadGate";
import type { MapMusic, MapSoundMix } from "@arena/shared";
import { assetUrl } from "./assets";
import { MUSIC_LEVELS } from "./audio/AudioManager";
import { MUSIC } from "./game/commonSounds";

import { AMBIENCE_URL as URL, APPLAUSE_FILE, CALL_FILES, CHEER_FILE } from "./ambienceFiles";

// Volumes (sous le volume général du jeu).
const BED = 0.35;
const NEAR = 0.55;
const CALL = 0.4;
// Crowd of a sky arena: all around, steady.
const CROWD = 0.4;
// Its roar when a fighter falls, well above its murmur.
const CHEER = 0.8;
// The applause that follows the roar: its volume, and how long after the start of the roar it comes in (s).
const APPLAUSE = 0.7;
const APPLAUSE_DELAY = 1.6;
// Shortest time between two roars (s).
const CHEER_GAP = 1.5;
// Portée des boucles proches (m) : pleine à côté, muette au-delà.
const NEAR_RANGE = { river: 22, fountain: 16, brazier: 12 } as const;
// Fondu des volumes (s).
const SMOOTH = 0.6;

type Loop = "fond_aube" | "fond_crepuscule" | "riviere" | "fontaine" | "brasero" | "foule";
// A sky arena (the arena of the 3v3 format) has no banks: its spectators and its braziers are all there is to hear.
const MAP_LOOPS: Loop[] = ["fond_aube", "fond_crepuscule", "riviere", "fontaine", "brasero"];
const ARENA_LOOPS: Loop[] = ["foule", "brasero"];

// Cris isolés : fichiers, rive (0 : l'Aube, 1 : le Crépuscule), intervalle au hasard (s), volume.
const CALLS: { files: string[]; night: 0 | 1; every: [number, number]; volume: number }[] = [
  { files: CALL_FILES.chouette, night: 1, every: [14, 30], volume: CALL },
  { files: CALL_FILES.corbeau, night: 1, every: [12, 26], volume: CALL * 0.8 },
  { files: CALL_FILES.cloche, night: 0, every: [45, 90], volume: CALL * 0.7 },
];

export interface AmbienceHearing {
  // Part de nuit (0 : l'Aube, 1 : le Crépuscule).
  night: number;
  // Distance (m) à l'eau, à la fontaine et au brasero les plus proches (Infinity : aucun), et leur direction vue de
  // l'auditeur (-1 : à gauche, 1 : à droite).
  river: number;
  fountain: { distance: number; pan: number };
  brazier: { distance: number; pan: number };
  // Volume d'ensemble (0 : ambiance coupée dans l'éditeur).
  volume: number;
}

// Volume d'une catégorie de l'ambiance (réglette de l'éditeur, 1 : inchangé).
const mixOf = (mix: MapSoundMix, key: keyof MapSoundMix) => Math.max(0, mix[key] ?? 1);
// Changement d'une réglette : presque immédiat.
const MIX_SMOOTH = 0.03;

type MixGroup = "bed" | "river" | "fountain" | "brazier" | "calls" | "crowd";
const LOOP_GROUP: Record<Loop, MixGroup> = { fond_aube: "bed", fond_crepuscule: "bed", riviere: "river", fontaine: "fountain", brasero: "brazier", foule: "crowd" };

export class AmbienceAudio {
  private readonly context: AudioContext;
  private readonly out: GainNode;
  // Un volume par catégorie (réglettes de l'éditeur), entre les sons et la sortie.
  private readonly groups = new Map<MixGroup, GainNode>();
  private loops = new Map<Loop, { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode }>();
  private next: number[] = [];
  private time = 0;
  private stopped = false;
  private lastCheer = -Infinity;
  private applause: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

  // arena: the sounds of a sky arena in place of those of the banks.
  constructor(output: { context: AudioContext; node: AudioNode }, private readonly arena = false) {
    this.context = output.context;
    this.out = this.context.createGain();
    this.out.gain.value = 0;
    this.out.connect(output.node);
    for (const group of ["bed", "river", "fountain", "brazier", "calls", "crowd"] as const) {
      const gain = this.context.createGain();
      gain.connect(this.out);
      this.groups.set(group, gain);
    }
    // Entrée en fondu.
    this.out.gain.setTargetAtTime(1, this.context.currentTime, 0.8);
    for (const loop of arena ? ARENA_LOOPS : MAP_LOOPS) void this.startLoop(loop);
    // Loaded ahead: the first roar must not come late.
    if (arena) {
      void this.load(CHEER_FILE);
      void this.load(APPLAUSE_FILE);
    }
    this.next = CALLS.map((call) => rand(call.every[0] * 0.3, call.every[1]));
  }

  private load(name: string): Promise<AudioBuffer | null> {
    let buffer = BUFFERS.get(name);
    if (!buffer) {
      buffer = fetch(assetUrl(`${URL}${name}.mp3`))
        .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(String(response.status)))))
        .then((data) => this.context.decodeAudioData(data))
        .then(normalize)
        .catch((error: unknown) => {
          console.warn(`Son d'ambiance ${name} : chargement impossible`, error);
          return null;
        });
      BUFFERS.set(name, buffer);
    }
    return buffer;
  }

  private async startLoop(name: Loop) {
    const buffer = await this.load(name);
    if (!buffer || this.stopped) return;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = this.context.createGain();
    gain.gain.value = 0;
    const pan = this.context.createStereoPanner();
    source.connect(gain).connect(pan).connect(this.groups.get(LOOP_GROUP[name])!);
    // Départ à un endroit au hasard de la boucle : deux parties ne commencent pas pareil.
    source.start(0, Math.random() * buffer.duration);
    this.loops.set(name, { source, gain, pan });
  }

  // Une image : volumes selon la nuit et les distances, cris de temps en temps.
  update(dt: number, hearing: AmbienceHearing) {
    if (this.stopped) return;
    this.time += dt;
    const now = this.context.currentTime;
    const n = Math.min(1, Math.max(0, hearing.night));
    this.out.gain.setTargetAtTime(hearing.volume, now, 0.3);
    const near = (distance: number, range: number) => NEAR * Math.max(0, 1 - distance / range) ** 1.5;
    const levels: Record<Loop, number> = {
      fond_aube: BED * (1 - n),
      fond_crepuscule: BED * n,
      // Rivière : moitié moins forte que les autres sons proches (jugée trop forte à l'essai).
      riviere: near(hearing.river, NEAR_RANGE.river) * 0.5,
      fontaine: near(hearing.fountain.distance, NEAR_RANGE.fountain),
      brasero: near(hearing.brazier.distance, NEAR_RANGE.brazier),
      foule: CROWD,
    };
    for (const [name, loop] of this.loops) {
      loop.gain.gain.setTargetAtTime(levels[name], now, SMOOTH);
      const pan = name === "fontaine" ? hearing.fountain.pan : name === "brasero" ? hearing.brazier.pan : 0;
      loop.pan.pan.setTargetAtTime(pan * 0.6, now, SMOOTH);
    }
    CALLS.forEach((call, i) => {
      // No owl, crow nor bell above a sky arena.
      if (this.arena) return;
      if (this.time < this.next[i]) return;
      this.next[i] = this.time + rand(call.every[0], call.every[1]);
      // Sur sa rive seulement (au milieu de la rivière, les deux à moitié).
      const presence = call.night ? n : 1 - n;
      if (presence < 0.5 || !hearing.volume) return;
      void this.playCall(call.files[Math.floor(Math.random() * call.files.length)], call.volume * presence);
    });
  }

  private async playCall(name: string, volume: number) {
    const buffer = await this.load(name);
    if (!buffer || this.stopped) return;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rand(0.94, 1.06);
    const gain = this.context.createGain();
    gain.gain.value = volume;
    const pan = this.context.createStereoPanner();
    // Quelque part autour de soi.
    pan.pan.value = rand(-0.8, 0.8);
    source.connect(gain).connect(pan).connect(this.groups.get("calls")!);
    source.start();
  }

  // A fighter fell: the crowd of a sky arena roars for a few seconds (nothing on the other maps).
  cheer() {
    if (!this.arena || this.stopped) return;
    // Several fall at once (an area hit): one roar, not as many stacked on each other. Timed on the audio clock: this.time
    // only runs while the ambience is updated, which stops while one's own character is dead (no roar would come until
    // its return).
    const at = this.context.currentTime;
    if (at - this.lastCheer < CHEER_GAP) return;
    this.lastCheer = at;
    this.hush();
    void this.load(CHEER_FILE).then((buffer) => this.shout(buffer, CHEER, at));
    // The applause comes in as the roar dies down; a new roar cuts the applause of the one before.
    const roar = this.lastCheer;
    void this.load(APPLAUSE_FILE).then((buffer) => {
      if (roar === this.lastCheer) this.applause = this.shout(buffer, APPLAUSE, at + APPLAUSE_DELAY);
    });
  }

  // One sound of the crowd, played once from the given time of the audio clock.
  private shout(buffer: AudioBuffer | null, volume: number, at: number): { source: AudioBufferSourceNode; gain: GainNode } | null {
    if (!buffer || this.stopped) return null;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rand(0.95, 1.05);
    const gain = this.context.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(this.groups.get("crowd")!);
    source.start(Math.max(at, this.context.currentTime));
    return { source, gain };
  }

  // Ends the applause under way, if any, in a short fade (a hard cut would click).
  private hush() {
    if (!this.applause) return;
    const { source, gain } = this.applause;
    this.applause = null;
    const now = this.context.currentTime;
    gain.gain.setTargetAtTime(0, now, 0.05);
    source.stop(now + 0.3);
  }

  // Volumes des réglettes de l'éditeur, appliqués tout de suite.
  setMix(mix: MapSoundMix) {
    const now = this.context.currentTime;
    for (const [group, gain] of this.groups) gain.gain.setTargetAtTime(mixOf(mix, group), now, MIX_SMOOTH);
  }

  // Arrêt en fondu, puis tout est libéré.
  dispose() {
    if (this.stopped) return;
    this.stopped = true;
    const now = this.context.currentTime;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(0, now, 0.25);
    window.setTimeout(() => {
      for (const loop of this.loops.values()) loop.source.stop();
      this.applause?.source.stop();
      this.applause = null;
      this.out.disconnect();
    }, 1200);
  }
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

// Niveau moyen visé pour les sons d'ambiance (RMS, -23 dB), un peu sous celui des musiques : les prises ElevenLabs
// sortent vers -46 dB (fond, brasero, fontaine) à -34 dB (cris), et la musique les couvrait ; à -20 dB, un peu trop
// fort à l'essai.
const AMBIENCE_RMS = 0.07;
// Gain de normalisation au plus (×40, 32 dB).
const MAX_BOOST = 40;

// Monte un son d'ambiance au niveau visé, une fois au chargement (les crêtes restent sous 1).
function normalize(buffer: AudioBuffer): AudioBuffer {
  let sum = 0;
  let count = 0;
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      sum += data[i] * data[i];
      peak = Math.max(peak, Math.abs(data[i]));
    }
    count += data.length;
  }
  const rms = Math.sqrt(sum / Math.max(1, count));
  if (rms <= 0 || peak <= 0) return buffer;
  const gain = Math.min(MAX_BOOST, AMBIENCE_RMS / rms, 0.95 / peak);
  if (gain <= 1) return buffer;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) data[i] *= gain;
  }
  return buffer;
}

// Sons décodés, gardés d'une partie à l'autre (le contexte audio est celui du jeu, unique).
const BUFFERS = new Map<string, Promise<AudioBuffer | null>>();

// --- Musiques des rives (GameMap.music) ---

// Morceaux du jeu (menus et parties) : choix proposés dans l'éditeur.
export const MUSIC_TRACKS = [...new Set(Object.values(MUSIC).flat())].sort();

// Morceaux construits (public/music/index.json), ceux du jeu, et ceux essayés sur le poste sans être construits
// (public/ambience/music/index.json : liste d'identifiants, hors du dépôt).
export async function availableMusic(): Promise<string[]> {
  const [index, local] = await Promise.all([
    musicIndex(),
    fetch(assetUrl(`${URL}music/index.json`))
      .then((r) => (r.ok ? (r.json() as Promise<unknown>) : []))
      .then((list) => (Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : []))
      .catch(() => [] as string[]),
  ]);
  return [...new Set([...MUSIC_TRACKS, ...Object.keys(index), ...local])].sort();
}

let INDEX: Promise<Record<string, { duration: number }>> | null = null;
function musicIndex(): Promise<Record<string, { duration: number }>> {
  INDEX ??= fetch(assetUrl("music/index.json"))
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, { duration: number }>>) : {}))
    .catch(() => ({}));
  return INDEX;
}

// Un morceau : construit (music/<id>.m4a), sinon sa version de travail pas encore construite (ambience/music/<id>.mp3,
// hors du dépôt, sur le poste seulement).
// « built » : version construite (sa durée utile est dans l'index), sinon version de travail (jouée en entier).
const MUSIC_BUFFERS = new Map<string, Promise<{ buffer: AudioBuffer; built: boolean } | null>>();
function loadMusic(context: AudioContext, id: string): Promise<{ buffer: AudioBuffer; built: boolean } | null> {
  let loaded = MUSIC_BUFFERS.get(id);
  if (!loaded) {
    const decode = (path: string) =>
      fetch(assetUrl(path)).then((r) => (r.ok ? r.arrayBuffer().then((data) => context.decodeAudioData(data)) : Promise.reject(new Error(`${r.status}`))));
    // Not while the game is loading: the music of a bank weighs several megabytes (see game/loadGate.ts).
    loaded = afterLoadingScreen()
      .then(() => decode(`music/${id}.m4a`))
      .then((buffer) => ({ buffer, built: true }))
      .catch(() => decode(`${URL}music/${id}.mp3`).then((buffer) => ({ buffer, built: false })))
      .catch((error: unknown) => {
        console.warn(`Musique ${id} : introuvable`, error);
        // Pas gardé : un morceau construit entre-temps se chargera à la prochaine partie.
        MUSIC_BUFFERS.delete(id);
        return null;
      });
    MUSIC_BUFFERS.set(id, loaded);
  }
  return loaded;
}

// Volume de la musique : un peu moins des deux tiers de celui de la préparation (voir MUSIC_LEVELS), sous l'ambiance ;
// plus fort, elle la couvrait (essais du 2026-11-28 : 0,5 puis 0,18 encore trop forts) ; 0,5 × soft trop faible en
// partie (2026-11-29), relevé de 30 %.
const MUSIC_LEVEL = MUSIC_LEVELS.soft * 0.65;
// En combat, les coups et les sorts couvrent la musique : elle monte d'autant (2026-11-29 : 2,5 encore un peu faible), en fondu.
const COMBAT_BOOST = 3.2;
const COMBAT_FADE = 0.7;
// Fondu d'une rive à l'autre (constante de temps, s) : quelques secondes en tout.
const MUSIC_CROSSFADE = 1.5;

// Les deux musiques jouent ensemble, chacune au volume de sa rive : traverser la rivière fait passer de l'une à
// l'autre en fondu. Une même musique pour les deux rives ne joue qu'une fois.
export class BankMusic {
  private readonly context: AudioContext;
  private readonly out: GainNode;
  // Volume de la réglette « Musique des rives ».
  private readonly mix: GainNode;
  private tracks: { bank: "aube" | "crepuscule" | "both"; source: AudioBufferSourceNode; gain: GainNode }[] = [];
  private stopped = false;

  constructor(output: { context: AudioContext; node: AudioNode }, music: MapMusic) {
    this.context = output.context;
    this.out = this.context.createGain();
    this.out.connect(output.node);
    this.mix = this.context.createGain();
    this.mix.connect(this.out);
    if (music.aube && music.aube === music.crepuscule) void this.start(music.aube, "both");
    else {
      if (music.aube) void this.start(music.aube, "aube");
      if (music.crepuscule) void this.start(music.crepuscule, "crepuscule");
    }
  }

  private async start(id: string, bank: "aube" | "crepuscule" | "both") {
    const [loaded, index] = await Promise.all([loadMusic(this.context, id), musicIndex()]);
    if (!loaded || this.stopped) return;
    const { buffer, built } = loaded;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopEnd = Math.min((built ? index[id]?.duration : undefined) ?? buffer.duration, buffer.duration);
    const gain = this.context.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(this.mix);
    source.start();
    this.tracks.push({ bank, source, gain });
  }

  setMix(mix: MapSoundMix) {
    this.mix.gain.setTargetAtTime(mixOf(mix, "music"), this.context.currentTime, MIX_SMOOTH);
  }

  // Combat en cours : la musique monte (voir COMBAT_BOOST) ; hors combat (préparation, fin), son niveau calme.
  setCombat(combat: boolean) {
    if (this.stopped || combat === this.combat) return;
    this.combat = combat;
    this.out.gain.setTargetAtTime(combat ? COMBAT_BOOST : 1, this.context.currentTime, COMBAT_FADE);
  }
  private combat = false;

  // « night » : part de nuit entendue (0 : l'Aube, 1 : le Crépuscule).
  update(night: number) {
    if (this.stopped) return;
    const now = this.context.currentTime;
    const n = Math.min(1, Math.max(0, night));
    for (const track of this.tracks) {
      const share = track.bank === "both" ? 1 : track.bank === "aube" ? 1 - n : n;
      track.gain.gain.setTargetAtTime(MUSIC_LEVEL * share, now, MUSIC_CROSSFADE);
    }
  }

  dispose() {
    if (this.stopped) return;
    this.stopped = true;
    const now = this.context.currentTime;
    this.out.gain.setTargetAtTime(0, now, 0.4);
    window.setTimeout(() => {
      for (const track of this.tracks) track.source.stop();
      this.out.disconnect();
    }, 2000);
  }
}
