import { TICKS_PER_SECOND } from "./swf.ts";

/** Volumes from SoundManager.hx, out of 100. */
const MUSIC = 75;
const MEDIUM = 65;
const LOW = 50;
/** Silence the MP3 encoder put at the start of each sound effect, according to sound.swf: 1702 samples. */
const LEAD = 1702 / 44100;
/** The original game sets the volume from 0 to 50, and starts at 35. */
export const MAX_VOLUME = 50;
const STORED = "sons";
const FADE_TICKS = 100;

const EFFECTS = {
  clic: MEDIUM, activation: MEDIUM, tigidy1: MEDIUM, tigidy2: MEDIUM,
  rotation1: MEDIUM, rotation2: MEDIUM, rotation3: MEDIUM, rotation4: MEDIUM,
  chute: MEDIUM, chute_choc: MEDIUM,
  transmutation_start: LOW, transmutation_destructrice: LOW,
  transmutation_end1: LOW, transmutation_end2: LOW, transmutation_end3: LOW, transmutation_end4: LOW,
};
export type Effect = keyof typeof EFFECTS;
export type SoundSettings = { music: boolean; effects: boolean; muted: boolean; volume: number };

export function readSettings(): SoundSettings {
  const settings = { music: true, effects: true, muted: false, volume: 35 };
  try {
    return { ...settings, ...JSON.parse(localStorage.getItem(STORED) ?? "{}") };
  } catch {
    return settings; // unreadable setting, or storage forbidden by the browser
  }
}

let context: AudioContext | null = null;
const buffers = new Map<Effect, Promise<AudioBuffer>>();
function load(id: Effect) {
  let buffer = buffers.get(id);
  if (!buffer) {
    buffer = fetch(`/sounds/${id}.mp3`).then((r) => r.arrayBuffer()).then((data) => context!.decodeAudioData(data));
    buffers.set(id, buffer);
    buffer.catch(() => buffers.delete(id));
  }
  return buffer;
}

/** Music and sound effects of a play. Ported from SoundManager.hx. */
export class Sound {
  readonly #music: HTMLAudioElement;
  readonly #playing = new Map<Effect, AudioBufferSourceNode | null>();
  #settings: SoundSettings;
  #fade = 0;
  #rotation = 0;
  #closed = false;
  #ended = false;
  #begun = false;

  constructor(music: string, settings: SoundSettings) {
    this.#settings = settings;
    this.#music = new Audio(`/music/${music}.webm`);
    this.#music.loop = true;
    this.#music.preload = "none";
    context ??= new AudioContext();
    for (const id of Object.keys(EFFECTS) as Effect[]) load(id).catch(() => {}); // a missing sound stays silent
    // The browser refuses all sound before a first gesture on the page.
    for (const gesture of ["pointerdown", "keydown"]) addEventListener(gesture, this.#start);
    this.#start();
  }

  get settings() {
    return this.#settings;
  }

  /** Starts the music, once past the start screen. */
  begin() {
    this.#begun = true;
    this.#start();
  }

  change(changes: Partial<SoundSettings>) {
    const before = this.#settings;
    this.#settings = { ...before, ...changes };
    try {
      localStorage.setItem(STORED, JSON.stringify(this.#settings));
    } catch {
      // The setting will only apply to this play.
    }
    if (!this.#audible(this.#settings.effects)) for (const id of this.#playing.keys()) this.stop(id);
    this.#start();
  }

  play(id: Effect) {
    if (!context || context.state !== "running" || !this.#audible(this.#settings.effects) || this.#playing.has(id)) return;
    this.#playing.set(id, null);
    void load(id).then((buffer) => {
      if (this.#closed || !this.#playing.has(id)) return;
      const source = new AudioBufferSourceNode(context!, { buffer });
      const gain = new GainNode(context!, { gain: this.#level(EFFECTS[id]) });
      source.connect(gain).connect(context!.destination);
      source.onended = () => this.#playing.get(id) === source && this.#playing.delete(id);
      this.#playing.set(id, source);
      source.start(0, LEAD);
    }).catch(() => this.#playing.delete(id));
  }

  stop(id: Effect) {
    this.#playing.get(id)?.stop();
    this.#playing.delete(id);
  }

  /** Four rotation sounds, in turn. */
  rotate() {
    this.play(`rotation${(this.#rotation % 4) + 1}` as Effect);
    this.#rotation++;
  }

  /** The sound rises with the number of transmutations in a row. */
  transmuted(combo: number) {
    this.play(`transmutation_end${Math.min(combo + 1, 4)}` as Effect);
  }

  /** The music fades in. */
  update(ticks: number) {
    if (this.#music.paused || this.#fade >= 1) return;
    this.#fade = Math.min(this.#fade + ticks / FADE_TICKS, 1);
    this.#music.volume = this.#level(MUSIC) * this.#fade ** 5;
  }

  /** The music fades out at the end of the play. */
  end() {
    const seconds = FADE_TICKS / TICKS_PER_SECOND;
    const from = this.#music.volume;
    const start = performance.now();
    const lower = () => {
      const k = Math.min((performance.now() - start) / 1000 / seconds, 1);
      this.#music.volume = from * (1 - k) ** 5;
      if (k < 1 && !this.#closed) requestAnimationFrame(lower);
      else this.#music.pause();
    };
    this.#ended = true;
    this.#removeGestures();
    lower();
  }

  close() {
    this.#closed = true;
    this.#removeGestures();
    this.#music.pause();
    this.#music.removeAttribute("src");
    for (const id of this.#playing.keys()) this.stop(id);
  }

  #removeGestures() {
    for (const gesture of ["pointerdown", "keydown"]) removeEventListener(gesture, this.#start);
  }

  readonly #start = () => {
    if (context?.state === "suspended") void context.resume();
    if (this.#ended || !this.#begun) return;
    if (!this.#audible(this.#settings.music)) return this.#music.pause();
    this.#music.volume = this.#level(MUSIC) * this.#fade ** 5;
    if (this.#music.paused) this.#music.play().catch(() => {}); // refused before the first gesture, we will try again
  };

  #audible(wanted: boolean) {
    return wanted && !this.#settings.muted && this.#settings.volume > 0;
  }

  #level(volume: number) {
    return ((volume / 100) * this.#settings.volume) / MAX_VOLUME;
  }
}
