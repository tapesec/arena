// Sons d'ambiance de l'arène (en jeu et dans le mode jeu de l'éditeur) : la foule, tout autour, et le brasero le plus
// proche, dont le volume suit la distance. Sons générés avec ElevenLabs (voir gdd.md, « Sons d'ambiance »), servis depuis
// public/ambience (hors du dépôt, comme les autres sons).
import type { MapSoundMix } from "@arena/shared";
import { assetUrl } from "./assets";

import { AMBIENCE_URL as URL, APPLAUSE_FILE, CHEER_FILE, GASP_FILES } from "./ambienceFiles";

// Volumes (sous le volume général du jeu).
const NEAR = 0.55;
// The crowd: all around, steady.
const CROWD = 0.4;
// Its roar when a fighter falls, well above its murmur.
const CHEER = 0.8;
// The applause that follows the roar: its volume, and how long after the start of the roar it comes in (s).
const APPLAUSE = 0.7;
const APPLAUSE_DELAY = 1.6;
// Shortest time between two roars (s).
const CHEER_GAP = 1.5;
// The short "whoa!" for an ability used at the right moment: under the roar of a death, just after the announcer starts.
const GASP = 0.6;
const GASP_DELAY = 0.3;
// Shortest time between two of them (s), and after a roar: the crowd is busy with the death (its applause included).
const GASP_GAP = 4;
const GASP_AFTER_CHEER = 6;
// While the announcer speaks (s), the whole crowd lowers to this share of its volume.
const DUCK = 0.5;
const DUCK_TIME = 1.2;
// Portée du brasero (m) : plein à côté, muet au-delà.
const BRAZIER_RANGE = 12;
// Fondu des volumes (s).
const SMOOTH = 0.6;

type Loop = "brasero" | "foule";

export interface AmbienceHearing {
  // Distance (m) au brasero le plus proche (Infinity : aucun), et sa direction vue de l'auditeur (-1 : à gauche, 1 : à
  // droite).
  brazier: { distance: number; pan: number };
  // Volume d'ensemble (0 : ambiance coupée dans l'éditeur).
  volume: number;
}

// Volume d'une catégorie de l'ambiance (réglette de l'éditeur, 1 : inchangé).
const mixOf = (mix: MapSoundMix, key: keyof MapSoundMix) => Math.max(0, mix[key] ?? 1);
// Changement d'une réglette : presque immédiat.
const MIX_SMOOTH = 0.03;

type MixGroup = "brazier" | "crowd";
const LOOP_GROUP: Record<Loop, MixGroup> = { brasero: "brazier", foule: "crowd" };

export class AmbienceAudio {
  private readonly context: AudioContext;
  private readonly out: GainNode;
  // Un volume par catégorie (réglettes de l'éditeur), entre les sons et la sortie.
  private readonly groups = new Map<MixGroup, GainNode>();
  private loops = new Map<Loop, { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode }>();
  private stopped = false;
  private lastCheer = -Infinity;
  private lastGasp = -Infinity;
  private lastTake = -1;
  private gasping: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  // The crowd goes through here, lowered while the announcer speaks.
  private readonly crowdDuck: GainNode;
  private applause: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

  constructor(output: { context: AudioContext; node: AudioNode }) {
    this.context = output.context;
    this.out = this.context.createGain();
    this.out.gain.value = 0;
    this.out.connect(output.node);
    this.crowdDuck = this.context.createGain();
    this.crowdDuck.connect(this.out);
    for (const group of ["brazier", "crowd"] as const) {
      const gain = this.context.createGain();
      gain.connect(group === "crowd" ? this.crowdDuck : this.out);
      this.groups.set(group, gain);
    }
    // Entrée en fondu.
    this.out.gain.setTargetAtTime(1, this.context.currentTime, 0.8);
    void this.startLoop("foule");
    void this.startLoop("brasero");
    // Loaded ahead: the first roar must not come late.
    void this.load(CHEER_FILE);
    void this.load(APPLAUSE_FILE);
    for (const file of GASP_FILES) void this.load(file);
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

  // Une image : volumes selon la distance au brasero.
  update(hearing: AmbienceHearing) {
    if (this.stopped) return;
    const now = this.context.currentTime;
    this.out.gain.setTargetAtTime(hearing.volume, now, 0.3);
    const levels: Record<Loop, number> = {
      brasero: NEAR * Math.max(0, 1 - hearing.brazier.distance / BRAZIER_RANGE) ** 1.5,
      foule: CROWD,
    };
    for (const [name, loop] of this.loops) {
      loop.gain.gain.setTargetAtTime(levels[name], now, SMOOTH);
      loop.pan.pan.setTargetAtTime(name === "brasero" ? hearing.brazier.pan * 0.6 : 0, now, SMOOTH);
    }
  }

  // A fighter fell: the crowd roars for a few seconds.
  cheer() {
    if (this.stopped) return;
    // Several fall at once (an area hit): one roar, not as many stacked on each other.
    const at = this.context.currentTime;
    if (at - this.lastCheer < CHEER_GAP) return;
    this.lastCheer = at;
    this.hush();
    // A death counts more than the announcer's word: the crowd is back at full volume at once.
    this.crowdDuck.gain.cancelScheduledValues(at);
    this.crowdDuck.gain.setTargetAtTime(1, at, 0.05);
    void this.load(CHEER_FILE).then((buffer) => this.shout(buffer, CHEER, at));
    // The applause comes in as the roar dies down; a new roar cuts the applause of the one before.
    const roar = this.lastCheer;
    void this.load(APPLAUSE_FILE).then((buffer) => {
      if (roar === this.lastCheer) this.applause = this.shout(buffer, APPLAUSE, at + APPLAUSE_DELAY);
    });
  }

  // An ability used at the right moment: a short "whoa!", never the same take twice in a row. voiced: the announcer
  // speaks at the same time.
  gasp(voiced: boolean) {
    if (this.stopped) return;
    const now = this.context.currentTime;
    if (voiced) {
      const duck = this.crowdDuck.gain;
      duck.cancelScheduledValues(now);
      duck.setTargetAtTime(DUCK, now, 0.05);
      duck.setTargetAtTime(1, now + DUCK_TIME, 0.25);
    }
    if (now - this.lastGasp < GASP_GAP || now - this.lastCheer < GASP_AFTER_CHEER) return;
    this.lastGasp = now;
    let take = Math.floor(Math.random() * GASP_FILES.length);
    if (take === this.lastTake) take = (take + 1) % GASP_FILES.length;
    this.lastTake = take;
    void this.load(GASP_FILES[take]).then((buffer) => {
      // (A death in the meantime: its roar covers everything.)
      if (this.lastCheer < now) this.gasping = this.shout(buffer, GASP, now + GASP_DELAY);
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

  // Ends the applause and the "whoa!" under way, if any, in a short fade (a hard cut would click).
  private hush() {
    const now = this.context.currentTime;
    for (const sound of [this.applause, this.gasping]) {
      if (!sound) continue;
      sound.gain.gain.setTargetAtTime(0, now, 0.05);
      sound.source.stop(now + 0.3);
    }
    this.applause = null;
    this.gasping = null;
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
      this.gasping?.source.stop();
      this.gasping = null;
      this.out.disconnect();
    }, 1200);
  }
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

// Niveau moyen visé pour les sons d'ambiance (RMS, -23 dB), un peu sous celui des musiques : les prises ElevenLabs
// sortent vers -46 dB (brasero) à -34 dB, et la musique les couvrait ; à -20 dB, un peu trop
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
