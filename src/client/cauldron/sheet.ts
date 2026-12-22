/** Dessins du chaudron et des objets, tirés de cauldron.swf et de la planche des parties. */
import { itemImage } from "../items.tsx";

type Cut = [page: number, x: number, y: number, width: number, height: number, left: number, top: number];
type Sheet = { pages: number; sprites: Record<string, { k: number; f: (Cut | null)[] }> };

export const loadImage = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`image absente : ${url}`));
    image.src = url;
  });

async function readSheet(url: string): Promise<Sheet> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`planche absente : ${url}`);
  return (await response.json()) as Sheet;
}

/** Pages utiles dès l'ouverture : l'explosion et le trou noir se chargent quand ils servent. */
const FIRST_PAGES = 2;

export class Drawings {
  readonly #sheet: Sheet;
  readonly #items: Sheet;
  readonly #pages: (HTMLImageElement | undefined)[];
  readonly #itemPage: HTMLImageElement;
  readonly #tinted = new Map<string, HTMLCanvasElement[]>();

  private constructor(sheet: Sheet, items: Sheet, pages: HTMLImageElement[], itemPage: HTMLImageElement) {
    this.#sheet = sheet;
    this.#items = items;
    this.#pages = pages;
    this.#itemPage = itemPage;
  }

  static async load(): Promise<Drawings> {
    const [sheet, items, itemPage, pages] = await Promise.all([
      readSheet("/cauldron/sheet.json"),
      readSheet("/game/items.json"),
      loadImage("/game/items0.webp"),
      Promise.all(Array.from({ length: FIRST_PAGES }, (_, i) => loadImage(`/cauldron/${i}.webp`))),
    ]);
    return new Drawings(sheet, items, pages, itemPage);
  }

  /** Charge les pages d'un symbole qui n'est pas dessiné dès l'ouverture. */
  async prepare(name: string) {
    const pages = new Set(this.#sheet.sprites[name].f.flatMap((cut) => (cut ? [cut[0]] : [])));
    await Promise.all([...pages].filter((i) => !this.#pages[i]).map(async (i) => (this.#pages[i] = await loadImage(`/cauldron/${i}.webp`))));
  }

  /** Teinte toutes les images de ces symboles. */
  async tint(names: string[], color: string, strength: number) {
    for (const name of names) {
      await this.prepare(name);
      const { f } = this.#sheet.sprites[name];
      this.#tinted.set(name, f.map((cut) => {
        const canvas = document.createElement("canvas");
        if (!cut) return canvas;
        const [page, x, y, width, height] = cut;
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d")!;
        stamp(context, this.#pages[page]!, [page, x, y, width, height, 0, 0], 1);
        context.globalCompositeOperation = "source-atop";
        context.globalAlpha = strength;
        context.fillStyle = color;
        context.fillRect(0, 0, width, height);
        return canvas;
      }));
    }
  }

  has(name: string) {
    return name in this.#sheet.sprites;
  }

  frames(name: string) {
    return this.#sheet.sprites[name].f.length;
  }

  /** Dessine un symbole autour de l'origine qu'il avait dans Flash. Les images se comptent à partir de 1. */
  draw(context: CanvasRenderingContext2D, name: string, frame = 1) {
    const sprite = this.#sheet.sprites[name];
    const cut = sprite.f[frame - 1];
    const tinted = this.#tinted.get(name)?.[frame - 1];
    if (cut && tinted) return context.drawImage(tinted, cut[5], cut[6], cut[3] / sprite.k, cut[4] / sprite.k);
    const page = cut && this.#pages[cut[0]];
    if (page) stamp(context, page, cut, sprite.k);
  }

  /** Prépare le dessin d'un objet dans sa case de 30 pixels. */
  async itemPainter(id: string): Promise<(context: CanvasRenderingContext2D) => void> {
    const sprite = this.#items.sprites[id];
    const cut = sprite?.f[0];
    if (cut) return (context) => stamp(context, this.#itemPage, cut, sprite.k);
    const image = await loadImage(itemImage(id));
    return (context) => context.drawImage(image, -3, -3, 36, 36);
  }
}

function stamp(context: CanvasRenderingContext2D, page: HTMLImageElement, [, x, y, width, height, left, top]: Cut, k: number) {
  context.drawImage(page, x, y, width, height, left, top, width / k, height / k);
}
