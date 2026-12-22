import { ColorMatrixFilter, Container } from "pixi.js";
import { parseObject, type Cell } from "../../engine/grid.ts";
import { cellItem } from "../items.tsx";
import { pick } from "./motion.ts";
import { Clip } from "./swf.ts";

export const CELL = 30;

/** Une case dessinée comme dans game.swf : son origine est le coin haut gauche, et `body` grossit depuis le centre. */
export class Item extends Container {
  readonly cell: Cell;
  readonly body = new Container();
  readonly #clip: Clip;
  readonly #eye: Clip | null = null;

  constructor(cell: Cell, chain: number[]) {
    super();
    this.cell = cell;
    const id = cellItem(cell, chain);
    const { kind, arg } = parseObject(id);
    const buried = kind === "DigReward";
    this.#clip = new Clip(clipName(buried ? arg : id));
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
  }

  /** L'œil regarde autour de lui, puis attend un moment avant de recommencer. */
  update(t: number) {
    if (!this.#eye) return;
    if (this.#eye.frame === 1 && Math.random() > t / 200) return;
    if (!this.#eye.play(t)) this.#eye.frame = 1;
  }
}

function clipName(id: string): string {
  const name = id.replace("CountBlock", "Block");
  if (name === "Neutral" || name === "NowelBall") {
    // Vingt têtes de skat et quatre boules différentes, tirées au hasard.
    const n = 1 + pick(name === "Neutral" ? 20 : 4);
    return n === 1 ? name : `${name}-${n}`;
  }
  return name;
}
