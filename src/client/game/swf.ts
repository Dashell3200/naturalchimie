import { Assets, BlurFilter, Container, Rectangle, Sprite, Texture } from "pixi.js";

/** Le jeu d'origine compte le temps en trente-deuxièmes de seconde : ses durées et ses vitesses sont reprises telles quelles. */
export const TICKS_PER_SECOND = 32;

/** Page, place et taille dans la planche, puis décalage par rapport à l'origine du dessin. */
type Cut = [page: number, x: number, y: number, width: number, height: number, left: number, top: number];
type Sheet = { pages: number; sprites: Record<string, { k: number; f: (Cut | null)[] }> };
type Frame = { page: Texture; cut: Cut; scale: number };

const frames = new Map<string, (Frame | null)[]>();
const loading = new Map<string, Promise<void>>();

/** Charge une planche tirée des fichiers SWF : public/game/<nom>.json et ses images. */
export function loadSheet(name: string): Promise<void> {
  let load = loading.get(name);
  if (!load) {
    load = (async () => {
      const response = await fetch(`/game/${name}.json`);
      if (!response.ok) throw new Error(`planche absente : ${name}`);
      const { pages, sprites } = (await response.json()) as Sheet;
      const images = await Promise.all(Array.from({ length: pages }, (_, i) => Assets.load<Texture>(`/game/${name}${i}.webp`)));
      for (const [id, { k, f }] of Object.entries(sprites)) frames.set(id, f.map((cut) => cut && { page: images[cut[0]], cut, scale: 1 / k }));
    })();
    loading.set(name, load);
    load.catch(() => loading.delete(name));
  }
  return load;
}

const whitened = new WeakMap<Texture, Texture>();
/** La même planche en silhouettes blanches, pour les éclairs de lumière. */
function whiten(page: Texture): Texture {
  let white = whitened.get(page);
  if (!white) {
    const canvas = document.createElement("canvas");
    canvas.width = page.width;
    canvas.height = page.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(page.source.resource as CanvasImageSource, 0, 0);
    context.globalCompositeOperation = "source-in";
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    white = Texture.from(canvas);
    whitened.set(page, white);
  }
  return white;
}

const cuts = new Map<string, Texture>();
function cutTexture({ page, cut: [, x, y, width, height] }: Frame, white: boolean) {
  const { source } = white ? whiten(page) : page;
  const key = `${source.uid},${x},${y}`;
  let texture = cuts.get(key);
  if (!texture) cuts.set(key, (texture = new Texture({ source, frame: new Rectangle(x, y, width, height) })));
  return texture;
}

/** Un dessin du SWF, avec ses images successives numérotées à partir de 1 et la même origine que dans Flash. */
export class Clip extends Container {
  readonly #frames: (Frame | null)[];
  readonly #picture = new Sprite(Texture.EMPTY);
  readonly #white: boolean;
  #light: Sprite | null = null;
  #frame = 0;
  /** Images restantes à compter quand le dessin s'anime tout seul. */
  #elapsed = 0;

  constructor(name: string, { frame = 1, white = false } = {}) {
    super();
    const found = frames.get(name);
    if (!found) throw new Error(`dessin absent : ${name}`);
    this.#frames = found;
    this.#white = white;
    this.addChild(this.#picture);
    this.frame = frame;
  }

  get length() {
    return this.#frames.length;
  }

  get frame() {
    return this.#frame;
  }

  set frame(frame: number) {
    if (frame === this.#frame) return;
    this.#frame = frame;
    this.#show(this.#picture, this.#white);
    if (this.#light) this.#show(this.#light, true);
  }

  /** Fond l'image vers le blanc, de 0 à 1. */
  set light(amount: number) {
    if (amount > 0 && !this.#light) {
      this.#light = new Sprite(Texture.EMPTY);
      this.addChild(this.#light);
      this.#show(this.#light, true);
    }
    if (this.#light) this.#light.alpha = amount;
  }

  /** Avance au rythme du SWF, 30 images par seconde. Renvoie faux une fois la dernière image passée. */
  play(ticks: number): boolean {
    this.#elapsed += (ticks * 30) / TICKS_PER_SECOND;
    const steps = Math.floor(this.#elapsed);
    this.#elapsed -= steps;
    if (this.#frame + steps > this.length) return false;
    this.frame = this.#frame + steps;
    return true;
  }

  #show(sprite: Sprite, white: boolean) {
    const frame = this.#frames[this.#frame - 1];
    sprite.visible = !!frame;
    if (!frame) return;
    sprite.texture = cutTexture(frame, white);
    sprite.scale.set(frame.scale);
    sprite.position.set(frame.cut[5], frame.cut[6]);
  }
}

/** Nombre écrit avec les chiffres du jeu. `x` est le bord gauche, le milieu ou le bord droit selon `align`. */
export class Digits extends Container {
  readonly #name: string;
  readonly #align: number;
  #text = "";

  constructor(name: string, align: "left" | "center" | "right") {
    super();
    this.#name = name;
    this.#align = { left: 0, center: 0.5, right: 1 }[align];
  }

  set value(value: number) {
    const text = String(value);
    if (text === this.#text) return;
    this.#text = text;
    this.removeChildren().forEach((c) => c.destroy({ children: true }));
    let width = 0;
    for (const digit of text) {
      const clip = new Clip(this.#name, { frame: Number(digit) + 1 });
      const bounds = clip.getLocalBounds();
      clip.x = width - bounds.x;
      width += bounds.width - 0.6;
      this.addChild(clip);
    }
    for (const clip of this.children) clip.x -= width * this.#align;
  }
}

/** Décor flouté de la partie, avec le voile que Flash posait dessus en mode « overlay ». */
export async function backdrop(url: string, [left, top]: readonly [number, number], width: number, height: number): Promise<Texture> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const context = canvas.getContext("2d")!;
  context.scale(scale, scale);
  context.filter = `blur(${1.3 * scale * 0.5}px)`;
  context.drawImage(image, left, top);
  context.filter = "none";
  const fader = frames.get("fader")?.[0];
  if (fader) {
    const { page, cut: [, x, y, w, h, l, t], scale: k } = fader;
    context.globalCompositeOperation = "overlay";
    context.drawImage(page.source.resource as CanvasImageSource, x, y, w, h, l, t, w * k, h * k);
  }
  return Texture.from(canvas);
}

export const blur = (strength: number) => new BlurFilter({ strength, quality: 2 });
