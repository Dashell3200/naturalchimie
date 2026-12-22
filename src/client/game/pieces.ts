import { ColorMatrixFilter, Container } from "pixi.js";
import { parseObject, type Cell } from "../../engine/grid.ts";
import { cellItem } from "../items.tsx";
import { pick } from "./motion.ts";
import { blur, Clip } from "./swf.ts";

export const CELL = 30;

/** Une case dessinée comme dans game.swf : son origine est le coin haut gauche, et `body` grossit depuis le centre. */
export class Item extends Container {
  readonly cell: Cell;
  readonly body = new Container();
  readonly #clip: Clip;
  readonly #eye: Clip | null = null;
  readonly #name: string;
  /** Dessin animé de certains objets une fois en jeu. */
  #alive: Clip | null = null;
  #glow: Clip | null = null;
  #pulse = 0;

  constructor(cell: Cell, chain: number[]) {
    super();
    this.cell = cell;
    const id = cellItem(cell, chain);
    const { kind, arg } = parseObject(id);
    const buried = kind === "DigReward";
    this.#name = clipName(buried ? arg : id);
    this.#clip = new Clip(this.#name);
    this.#clip.position.set(-CELL / 2);
    this.body.position.set(CELL / 2);
    this.body.addChild(this.#clip);
    this.addChild(this.body);
    if (buried) {
      // Une trouvaille des fouilles reste grise jusqu'à ce qu'on la dégage.
      const grey = new ColorMatrixFilter();
      grey.desaturate();
      this.#clip.filters = grey;
    } else if (id === "Elt(5)") {
      this.#clip.visible = false;
      this.#eye = new Clip("eye");
      const mirrored = pick(2) === 0;
      this.#eye.position.set(mirrored ? 16 : -14.4, -18.2);
      this.#eye.scale.x = mirrored ? -1 : 1;
      this.body.addChild(this.#eye);
    }
  }

  set light(amount: number) {
    this.#clip.light = amount;
    if (this.#eye) this.#eye.light = amount;
    if (this.#alive) this.#alive.light = amount;
  }

  /** Assombrit la case, de 0 à 1. */
  set shade(amount: number) {
    this.body.tint = Math.round(255 * (1 - Math.min(amount, 1))) * 0x010101;
  }

  /** Halo de couleur autour de la case. */
  set glow(color: number | null) {
    this.#glow?.destroy({ children: true });
    this.#glow = null;
    if (color === null) return;
    this.#glow = new Clip(this.#name, { white: true });
    this.#glow.position.set(-CELL / 2);
    this.#glow.tint = color;
    this.#glow.filters = blur(5);
    this.body.addChildAt(this.#glow, 0);
  }

  /** Une fois en jeu, la main du mentor, la bombe polarisée et le charcleur à retardement s'animent. */
  wake() {
    const alive = ALIVE[String(this.cell)];
    if (!alive || this.#alive) return;
    this.#show(alive.clip, alive.x, alive.y);
  }

  /** Main du mentor : 2 ouverte, 3 fermée. */
  pose(frame: 2 | 3) {
    this.#show("hand", 0, 0, frame);
  }

  #show(name: string, x: number, y: number, frame = 1) {
    this.#alive?.destroy({ children: true });
    this.#alive = new Clip(name, { frame });
    this.#alive.position.set(x, y);
    this.addChild(this.#alive);
    this.#clip.visible = false;
  }

  /** L'œil regarde autour de lui, puis attend un moment avant de recommencer. */
  update(t: number) {
    if (this.#alive && this.#alive.length > 3 && !this.#alive.play(t)) this.#alive.frame = 1;
    if (this.#name.startsWith("Destroyer")) this.#throb(t);
    if (!this.#eye) return;
    if (this.#eye.frame === 1 && Math.random() > t / 200) return;
    if (!this.#eye.play(t)) this.#eye.frame = 1;
  }

  /** Lueur rose qui bat autour des objets destructeurs. */
  #throb(t: number) {
    if (this.#pulse === 0) this.glow = 0xe61abd;
    this.#pulse = Math.max(this.#pulse + 0.06 * t, 0.5);
    if (Math.sin(this.#pulse) < 0.47) this.#pulse = 0.5;
    if (this.#glow) this.#glow.alpha = Math.sin(this.#pulse);
  }
}

const ALIVE: Record<string, { clip: string; x: number; y: number }> = {
  MentorHand: { clip: "hand2", x: -1.9, y: -17.4 },
  PolarBomb: { clip: "polar", x: 15, y: 15 },
  "Grenade(1)": { clip: "grenade", x: -4, y: -13 },
};

function clipName(id: string): string {
  const name = id.replace("CountBlock", "Block");
  if (name === "Neutral" || name === "NowelBall") {
    // Vingt têtes de skat et quatre boules différentes, tirées au hasard.
    const n = 1 + pick(name === "Neutral" ? 20 : 4);
    return n === 1 ? name : `${name}-${n}`;
  }
  return name;
}
