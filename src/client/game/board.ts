import { Application, Assets, Container, Graphics, Sprite, Texture } from "pixi.js";
import { EMPTY, isVertical, LIMIT, maxCol, NEUTRAL, WIDTH, type Cell, type Drop, type Game, type Pos, type Step } from "../../engine/game.ts";
import { elementImage } from "../elements.ts";

const SIZE = 64;
const HEADROOM = 2.6; // lignes au-dessus de la limite, où la pièce attend
export const BOARD_WIDTH = WIDTH * SIZE;
export const BOARD_HEIGHT = (LIMIT + HEADROOM) * SIZE;

const centerX = (x: number) => (x + 0.5) * SIZE;
const centerY = (y: number) => BOARD_HEIGHT - (y + 0.5) * SIZE;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeFall = (t: number) => t * t;

/** Dessine une partie et traduit les commandes en coups. Les règles restent dans le moteur. */
export class Board {
  readonly #app = new Application();
  readonly #game: Game;
  readonly #onDrop: (drop: Drop) => void;
  readonly #onSettled: () => void;
  readonly #speed = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1;
  readonly #cells = new Map<string, Container>();
  readonly #layer = new Container();
  readonly #piece = new Container();
  readonly #guide = new Graphics();
  #textures: Texture[] = [];
  #col = 2;
  #rotation = 0;
  #busy = true;
  #destroyed = false;
  #ready = false;

  constructor(game: Game, onDrop: (drop: Drop) => void, onSettled: () => void) {
    this.#game = game;
    this.#onDrop = onDrop;
    this.#onSettled = onSettled;
  }

  async mount(host: HTMLElement) {
    const [, textures] = await Promise.all([
      this.#app.init({
        width: BOARD_WIDTH,
        height: BOARD_HEIGHT,
        backgroundAlpha: 0,
        antialias: true,
        resolution: Math.min(devicePixelRatio, 2),
      }),
      Promise.all(this.#game.state.config.chain.map((id) => Assets.load<Texture>(elementImage(id)))),
    ]);
    this.#ready = true;
    if (this.#destroyed) return this.#app.destroy(true);
    this.#textures = textures;
    host.append(this.#app.canvas);
    this.#app.stage.addChild(this.#background(), this.#guide, this.#layer, this.#piece);
    this.#game.state.grid.forEach((column, x) =>
      column.forEach((cell, y) => cell !== EMPTY && this.#place(x, y, cell)),
    );
    this.#spawn();
  }

  destroy() {
    this.#destroyed = true;
    if (this.#ready) this.#app.destroy(true);
  }

  move(direction: -1 | 1) {
    if (this.#busy) return;
    this.#col = Math.max(0, Math.min(maxCol(this.#rotation), this.#col + direction));
    this.#drawPiece();
  }

  rotate() {
    if (this.#busy) return;
    this.#rotation = (this.#rotation + 1) % 4;
    this.#col = Math.min(this.#col, maxCol(this.#rotation));
    this.#drawPiece();
  }

  async drop() {
    if (this.#busy) return;
    this.#busy = true;
    const drop = { col: this.#col, rotation: this.#rotation };
    const piece = this.#pieceOffsets().map((o) => ({ ...o, x: drop.col + o.dx }));
    this.#piece.removeChildren().forEach((c) => c.destroy());
    this.#guide.clear();

    // La pièce part de sa position d'attente, juste au-dessus de la limite.
    const heights = this.#game.state.grid.map((column) => column.filter((c) => c !== EMPTY).length);
    const falling = piece
      .sort((a, b) => a.dy - b.dy)
      .map(({ x, dy, cell }) => {
        const y = heights[x]++;
        const view = this.#place(x, y, cell);
        const from = centerY(LIMIT + 0.8 + dy);
        view.y = from;
        return { view, from, to: centerY(y) };
      });

    const steps = this.#game.drop(drop);
    this.#onDrop(drop);
    await this.#tween(190, (t) => falling.forEach((f) => (f.view.y = f.from + (f.to - f.from) * easeFall(t))));
    // La première chute est celle de la pièce, déjà animée.
    for (const step of steps[0]?.type === "fall" ? steps.slice(1) : steps) await this.#play(step);
    if (this.#destroyed) return;
    this.#onSettled();
    if (!this.#game.state.over) this.#spawn();
  }

  async #play(step: Step) {
    if (step.type === "fall") {
      const moves = step.falls.map((f) => {
        const view = this.#take(f.x, f.from);
        this.#cells.set(`${f.x},${f.to}`, view);
        return { view, from: centerY(f.from), to: centerY(f.to) };
      });
      return this.#tween(150, (t) => moves.forEach((m) => (m.view.y = m.from + (m.to - m.from) * easeFall(t))));
    }

    const leaving = step.destroyed.map((p) => ({ view: this.#take(p.x, p.y), x: centerX(p.x), y: centerY(p.y), target: p }));
    for (const m of step.merges) {
      for (const p of m.cells) leaving.push({ view: this.#take(p.x, p.y), x: centerX(p.x), y: centerY(p.y), target: m.target });
    }
    const flashes = step.merges.map((m) => this.#flash(m.target));
    await this.#tween(230, (t) => {
      const k = easeOut(t);
      for (const { view, x, y, target } of leaving) {
        view.position.set(x + (centerX(target.x) - x) * k, y + (centerY(target.y) - y) * k);
        view.scale.set(1 - 0.75 * k);
        view.alpha = 1 - k * 0.8;
      }
      flashes.forEach((f) => ((f.alpha = Math.sin(Math.PI * t * 0.5)), f.scale.set(0.3 + k)));
    });
    if (this.#destroyed) return;
    leaving.forEach(({ view }) => view.destroy());
    const created = step.merges.map((m) => this.#place(m.target.x, m.target.y, m.to));
    await this.#tween(150, (t) => {
      created.forEach((view) => view.scale.set(0.6 + 0.4 * easeOut(t) + 0.12 * Math.sin(Math.PI * t)));
      flashes.forEach((f) => (f.alpha = 1 - t));
    });
    if (!this.#destroyed) flashes.forEach((f) => f.destroy());
  }

  #tween(duration: number, update: (t: number) => void): Promise<void> {
    return new Promise((resolve) => {
      const start = performance.now();
      const frame = () => {
        if (this.#destroyed) return resolve();
        const t = this.#speed ? Math.min(1, (performance.now() - start) / duration) : 1;
        update(t);
        if (t === 1) resolve();
        else requestAnimationFrame(frame);
      };
      frame();
    });
  }

  #spawn() {
    this.#col = 2;
    this.#rotation = 0;
    this.#drawPiece();
    this.#busy = this.#game.state.over;
  }

  #pieceOffsets(): { dx: number; dy: number; cell: Cell }[] {
    const [a, b] = this.#game.state.current;
    return [
      [{ dx: 0, dy: 0, cell: a }, { dx: 1, dy: 0, cell: b }],
      [{ dx: 0, dy: 1, cell: a }, { dx: 0, dy: 0, cell: b }],
      [{ dx: 1, dy: 0, cell: a }, { dx: 0, dy: 0, cell: b }],
      [{ dx: 0, dy: 0, cell: a }, { dx: 0, dy: 1, cell: b }],
    ][this.#rotation];
  }

  #drawPiece() {
    this.#piece.removeChildren().forEach((c) => c.destroy());
    for (const { dx, dy, cell } of this.#pieceOffsets()) {
      const view = this.#view(cell);
      view.position.set(centerX(this.#col + dx), centerY(LIMIT + 0.8 + dy));
      this.#piece.addChild(view);
    }
    const width = isVertical(this.#rotation) ? 1 : 2;
    this.#guide
      .clear()
      .rect(this.#col * SIZE, BOARD_HEIGHT - LIMIT * SIZE, width * SIZE, LIMIT * SIZE)
      .fill({ color: 0xffe9b8, alpha: 0.09 });
  }

  #place(x: number, y: number, cell: Cell) {
    const view = this.#view(cell);
    view.position.set(centerX(x), centerY(y));
    this.#layer.addChild(view);
    this.#cells.set(`${x},${y}`, view);
    return view;
  }

  #take(x: number, y: number) {
    const key = `${x},${y}`;
    const view = this.#cells.get(key)!;
    this.#cells.delete(key);
    return view;
  }

  #view(cell: Cell): Container {
    const holder = new Container();
    if (cell === NEUTRAL) {
      holder.addChild(
        new Graphics()
          .roundRect(-27, -27, 54, 54, 12).fill(0x6d6474).stroke({ color: 0x3a3142, width: 3 })
          .roundRect(-21, -22, 42, 10, 5).fill({ color: 0xffffff, alpha: 0.16 })
          .moveTo(-14, 4).lineTo(-3, 12).lineTo(4, 5).lineTo(15, 14).stroke({ color: 0x3a3142, width: 3, cap: "round", join: "round" }),
      );
    } else {
      const sprite = new Sprite({ texture: this.#textures[cell], anchor: 0.5 });
      sprite.width = sprite.height = SIZE;
      holder.addChild(sprite);
    }
    return holder;
  }

  #flash(p: Pos) {
    const flash = new Graphics().circle(0, 0, SIZE * 0.55).fill({ color: 0xfff6d8, alpha: 0.85 });
    flash.position.set(centerX(p.x), centerY(p.y));
    this.#layer.addChild(flash);
    return flash;
  }

  #background() {
    const g = new Graphics();
    for (let x = 1; x < WIDTH; x++) g.moveTo(x * SIZE, BOARD_HEIGHT - LIMIT * SIZE).lineTo(x * SIZE, BOARD_HEIGHT);
    g.stroke({ color: 0xffffff, alpha: 0.05, width: 2 });
    const y = BOARD_HEIGHT - LIMIT * SIZE;
    for (let x = 4; x < BOARD_WIDTH; x += 20) g.moveTo(x, y).lineTo(x + 12, y);
    return g.stroke({ color: 0xffffff, alpha: 0.75, width: 3, cap: "round" });
  }
}
