import { TICKS_PER_SECOND } from "./swf.ts";

/** Volumes de SoundManager.hx, sur 100. */
const MUSIC = 75;
const MEDIUM = 65;
const LOW = 50;
/** Silence que l'encodeur MP3 a mis au début de chaque bruitage, d'après sound.swf : 1702 échantillons. */
const LEAD = 1702 / 44100;
/** Le jeu d'origine règle le volume de 0 à 50, et commence à 35. */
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
    return settings; // réglage illisible, ou stockage interdit par le navigateur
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

/** Musique et bruitages d'une partie. Porté de SoundManager.hx. */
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
    for (const id of Object.keys(EFFECTS) as Effect[]) load(id).catch(() => {}); // un son manquant se tait
    // Le navigateur refuse tout son avant un premier geste dans la page.
    for (const gesture of ["pointerdown", "keydown"]) addEventListener(gesture, this.#start);
    this.#start();
  }

  get settings() {
    return this.#settings;
  }

  /** Lance la musique, une fois l'écran de départ passé. */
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
      // Le réglage vaudra seulement pour cette partie.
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

  /** Quatre bruits de rotation, à tour de rôle. */
  rotate() {
    this.play(`rotation${(this.#rotation % 4) + 1}` as Effect);
    this.#rotation++;
  }

  /** Le bruit monte avec le nombre de transmutations à la suite. */
  transmuted(combo: number) {
    this.play(`transmutation_end${Math.min(combo + 1, 4)}` as Effect);
  }

  /** La musique arrive en fondu. */
  update(ticks: number) {
    if (this.#music.paused || this.#fade >= 1) return;
    this.#fade = Math.min(this.#fade + ticks / FADE_TICKS, 1);
    this.#music.volume = this.#level(MUSIC) * this.#fade ** 5;
  }

  /** La musique s'éteint à la fin de la partie. */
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
    if (this.#music.paused) this.#music.play().catch(() => {}); // refusé avant le premier geste, on réessaiera
  };

  #audible(wanted: boolean) {
    return wanted && !this.#settings.muted && this.#settings.volume > 0;
  }

  #level(volume: number) {
    return ((volume / 100) * this.#settings.volume) / MAX_VOLUME;
  }
}
