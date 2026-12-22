import { Application, Assets, Container, Graphics, Sprite, Texture } from "pixi.js";
import { maxCol, pieceCells, pieceOffsets, pieceWidth, type Drop, type Game, type Step } from "../../engine/game.ts";
import { HEIGHT, LIMIT, occupied, WIDTH, type Cell, type Pos } from "../../engine/grid.ts";
import { encodeChoice, encodeDrop, encodeUse, playAction, STOP } from "../../engine/replay.ts";
import { cellItem, itemBadge, itemImage } from "../items.tsx";

const SIZE = 64;
const HEADROOM = 3.4; // lignes au-dessus de la limite, où la pièce attend
export const BOARD_WIDTH = WIDTH * SIZE;
export const BOARD_HEIGHT = (LIMIT + HEADROOM) * SIZE;

const centerX = (x: number) => (x + 0.5) * SIZE;
/** Les deux lignes du haut de la grille sont celles où la pièce attend. */
const centerY = (y: number) => BOARD_HEIGHT - ((y >= HEIGHT - 2 ? y - (HEIGHT - 2) + LIMIT + 0.8 : y) + 0.5) * SIZE;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeFall = (t: number) => t * t;
const key = (p: Pos) => `${p.x},${p.y}`;

/** Dessine une partie et traduit les commandes en actions. Les règles restent dans le moteur. */
export class Board {
  readonly #app = new Application();
  readonly #game: Game;
  readonly #onAction: (action: string) => void;
  /** Reçoit vrai quand plus rien ne bouge. */
  readonly #onChange: (settled: boolean) => void;
  readonly #speed = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1;
  readonly #cells = new Map<string, Container>();
  readonly #layer = new Container();
  readonly #piece = new Container();
  readonly #guide = new Graphics();
  readonly #selection = new Graphics();
  #col = 2;
  #rotation = 0;
  #option = 0;
  #wanted: number | null = null;
  #busy = true;
  #destroyed = false;
  #ready = false;

  constructor(game: Game, onAction: (action: string) => void, onChange: (settled: boolean) => void) {
    this.#game = game;
    this.#onAction = onAction;
    this.#onChange = onChange;
  }

  async mount(host: HTMLElement) {
    const { config: { chain, pieces, belt }, grid } = this.#game.state;
    const objects = pieces.flatMap((p) => ("object" in p ? p.object : (p.mixed ?? [])));
    const images = new Set([...chain.map((id) => `Elt(${id})`), ...objects, ...belt, ...occupied(grid).map(({ cell }) => cellItem(cell, chain)), "Neutral"].map(itemImage));
    await Promise.all([
      this.#app.init({
        width: BOARD_WIDTH,
        height: BOARD_HEIGHT,
        backgroundAlpha: 0,
        antialias: true,
        resolution: Math.min(devicePixelRatio, 2),
      }),
      Assets.load([...images]),
    ]);
    this.#ready = true;
    if (this.#destroyed) return this.#app.destroy(true);
    host.append(this.#app.canvas);
    this.#app.stage.addChild(this.#background(), this.#guide, this.#layer, this.#selection, this.#piece);
    this.#app.canvas.addEventListener("pointerdown", this.#onPointer);
    for (const { cell, ...p } of occupied(this.#game.state.grid)) this.#place(p, cell);
    this.#next();
  }

  destroy() {
    this.#destroyed = true;
    if (this.#ready) this.#app.destroy(true);
  }

  /** Déplace la pièce, ou passe au choix voisin quand un objet pose une question. */
  move(direction: -1 | 1) {
    if (this.#busy) return;
    const { choice, current } = this.#game.state;
    if (choice) {
      this.#option = (this.#option + direction + choice.options.length) % choice.options.length;
      return this.#drawChoice();
    }
    this.#col = Math.max(0, Math.min(maxCol(current, this.#rotation), this.#col + direction));
    this.#drawPiece();
  }

  rotate() {
    const { choice, current } = this.#game.state;
    if (this.#busy || choice || current.length === 1) return;
    this.#rotation = (this.#rotation + 1) % 4;
    this.#col = Math.min(this.#col, maxCol(current, this.#rotation));
    this.#drawPiece();
  }

  /** Place la pièce d'un coup, pour la démonstration. */
  aim({ col, rotation }: Drop) {
    if (this.#busy) return;
    this.#col = col;
    this.#rotation = rotation;
    this.#drawPiece();
  }

  /** Lâche la pièce, ou valide le choix en cours. */
  async drop() {
    if (this.#busy) return;
    const { choice, current } = this.#game.state;
    if (choice) return this.#run(encodeChoice(choice.options[this.#option]));
    const drop = { col: this.#col, rotation: this.#rotation };
    const cells = pieceCells(current, drop)!;
    return this.#run(encodeDrop(drop), () => cells.forEach(({ cell, ...p }) => this.#place(p, cell)));
  }

  use(slot: number) {
    const { choice, belt } = this.#game.state;
    if (choice || !belt[slot]) return;
    if (this.#busy) {
      this.#wanted = slot; // servi dès la fin de l'animation
      return;
    }
    playAction(this.#game, encodeUse(slot));
    this.#onAction(encodeUse(slot));
    this.#onChange(false);
  }

  /** Termine la partie une fois l'objectif de la quête atteint. */
  stop() {
    if (this.#busy || !this.#game.canStop) return;
    this.#busy = true;
    playAction(this.#game, STOP);
    this.#onAction(STOP);
    this.#clearPiece();
    this.#onChange(true);
  }

  async #run(action: string, placePiece?: () => void) {
    this.#busy = true;
    const steps = playAction(this.#game, action);
    this.#onAction(action);
    this.#selection.clear();
    if (!this.#game.state.choice) {
      this.#clearPiece();
      placePiece?.();
      for (const step of steps) await this.#play(step);
      if (this.#destroyed) return;
      if (import.meta.env.DEV) this.#check();
    }
    this.#next();
  }

  /** Attend le joueur : prochaine pièce ou question d'un objet. */
  #next() {
    const { over, choice, current } = this.#game.state;
    if (choice) {
      this.#option = Math.floor(choice.options.length / 2);
      if (choice.kind === "shift") this.#option = 0;
      this.#drawPiece();
      this.#drawChoice();
    } else if (!over) {
      this.#rotation = 0;
      this.#col = Math.min(2, maxCol(current, 0));
      this.#drawPiece();
    }
    this.#busy = over;
    this.#onChange(true);
    const wanted = this.#wanted;
    this.#wanted = null;
    if (wanted !== null) this.use(wanted);
  }

  readonly #onPointer = (event: PointerEvent) => {
    const { choice } = this.#game.state;
    if (this.#busy || !choice || choice.kind === "shift") return;
    const bounds = this.#app.canvas.getBoundingClientRect();
    const x = Math.floor(((event.clientX - bounds.left) / bounds.width) * WIDTH);
    const y = Math.floor(((bounds.bottom - event.clientY) / bounds.height) * (LIMIT + HEADROOM));
    if (choice.kind === "cell" && x !== choice.column) return;
    const option = choice.options.indexOf(choice.kind === "column" ? x : y);
    if (option < 0) return;
    this.#option = option;
    void this.drop();
  };

  async #play(step: Step) {
    if (step.type === "fall") {
      const moves = step.falls.map((f) => {
        const view = this.#take({ x: f.x, y: f.from })!;
        this.#cells.set(key({ x: f.x, y: f.to }), view);
        return { view, from: view.y, to: centerY(f.to) };
      });
      return this.#tween(170, (t) => moves.forEach((m) => (m.view.y = m.from + (m.to - m.from) * easeFall(t))));
    }
    if (step.type === "artefact") return this.#playArtefact(step);

    const leaving = step.destroyed.map((p) => ({ view: this.#take(p)!, from: p, target: p }));
    for (const m of step.merges) {
      for (const p of m.cells) leaving.push({ view: this.#take(p)!, from: p, target: m.target });
    }
    const flashes = step.merges.map((m) => this.#flash(m.target));
    await this.#tween(230, (t) => {
      const k = easeOut(t);
      for (const { view, from, target } of leaving) {
        view.position.set(centerX(from.x + (target.x - from.x) * k), centerY(from.y + (target.y - from.y) * k));
        view.scale.set(1 - 0.75 * k);
        view.alpha = 1 - k * 0.8;
      }
      flashes.forEach((f) => ((f.alpha = Math.sin(Math.PI * t * 0.5)), f.scale.set(0.3 + k)));
    });
    if (this.#destroyed) return;
    leaving.forEach(({ view }) => view.destroy());
    this.#replace(step.changed);
    const created = step.merges.map((m) => this.#place(m.target, m.to));
    await this.#pop(created, (t) => flashes.forEach((f) => (f.alpha = 1 - t)));
    if (!this.#destroyed) flashes.forEach((f) => f.destroy());
  }

  async #playArtefact(step: Extract<Step, { type: "artefact" }>) {
    // Un objet qui agit au lâcher n'est pas dans la grille : son image s'efface ici.
    const waiting = step.by.filter((b) => b.y >= HEIGHT - 2).flatMap((b) => this.#take(b) ?? []);
    if (step.path.length) await this.#walk(step);
    if (this.#destroyed) return;

    const leaving = [...step.destroyed.flatMap((p) => this.#take(p) ?? []), ...waiting];
    const flashes = step.destroyed.map((p) => this.#flash(p));
    await this.#tween(260, (t) => {
      leaving.forEach((view) => (view.scale.set(1 + 0.25 * t), (view.alpha = 1 - t)));
      flashes.forEach((f) => ((f.alpha = Math.sin(Math.PI * t)), f.scale.set(0.4 + t)));
    });
    if (this.#destroyed) return;
    [...leaving, ...flashes].forEach((view) => view.destroy());

    // Part de la position affichée : le joueur a peut-être déjà fait glisser la rangée.
    const moves = step.moved.map(({ from, to }) => {
      const view = this.#take(from)!;
      return { view, to, x: view.x, y: view.y };
    });
    for (const { view, to } of moves) this.#cells.set(key(to), view);
    if (moves.length) {
      await this.#tween(320, (t) => {
        const k = easeOut(t);
        for (const { view, to, x, y } of moves) {
          view.position.set(x + (centerX(to.x) - x) * k, y + (centerY(to.y) - y) * k);
        }
      });
    }
    if (this.#destroyed) return;
    this.#replace(step.changed);
    if (step.added.length) await this.#pop(step.added.map(({ cell, ...p }) => this.#place(p, cell)));
  }

  /** Promène le wombat le long de son trajet ; chaque case disparaît à son passage. */
  async #walk({ path, destroyed }: Extract<Step, { type: "artefact" }>) {
    const walker = this.#view("Wombat");
    this.#layer.addChild(walker);
    const eaten = new Set(destroyed.map(key));
    let from = { x: -1, y: path[0].y };
    for (const to of [...path, { x: WIDTH, y: path.at(-1)!.y }]) {
      await this.#tween(110, (t) => walker.position.set(centerX(from.x + (to.x - from.x) * t), centerY(from.y + (to.y - from.y) * t)));
      if (this.#destroyed) return;
      if (eaten.has(key(to))) this.#take(to)?.destroy();
      from = to;
    }
    walker.destroy();
  }

  #replace(cells: (Pos & { cell: Cell })[]) {
    for (const { cell, ...p } of cells) {
      this.#take(p)?.destroy();
      this.#place(p, cell);
    }
  }

  #pop(views: Container[], also?: (t: number) => void) {
    return this.#tween(150, (t) => {
      views.forEach((view) => view.scale.set(0.6 + 0.4 * easeOut(t) + 0.12 * Math.sin(Math.PI * t)));
      also?.(t);
    });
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

  #clearPiece() {
    this.#piece.removeChildren().forEach((c) => c.destroy());
    this.#guide.clear();
  }

  #drawPiece() {
    this.#clearPiece();
    const { current, choice } = this.#game.state;
    for (const { dx, dy, cell } of pieceOffsets(current, this.#rotation)) {
      const view = this.#view(cell);
      view.position.set(centerX(this.#col + dx), centerY(HEIGHT - 2 + dy));
      this.#piece.addChild(view);
    }
    if (choice) return;
    this.#guide
      .rect(this.#col * SIZE, BOARD_HEIGHT - LIMIT * SIZE, pieceWidth(current, this.#rotation) * SIZE, LIMIT * SIZE)
      .fill({ color: 0xffe9b8, alpha: 0.09 });
  }

  #drawChoice() {
    const { kind, options, row, column } = this.#game.state.choice!;
    const value = options[this.#option];
    const area = { x: 0, y: 0, width: WIDTH, height: LIMIT };
    if (kind === "row") Object.assign(area, { y: value, height: 1 });
    if (kind === "column") Object.assign(area, { x: value, width: 1 });
    if (kind === "cell") Object.assign(area, { x: column, y: value, width: 1, height: 1 });
    if (kind === "shift") {
      // Montre tout de suite la ligne ou la colonne une fois glissée.
      if (row === undefined) Object.assign(area, { x: column, width: 1, height: options.length });
      else Object.assign(area, { y: row, height: 1 });
      for (const [position, view] of this.#cells) {
        const [x, y] = position.split(",").map(Number);
        if (row === y) view.x = centerX((x + value) % WIDTH);
        else if (row === undefined && column === x) view.y = centerY((y + value) % options.length);
      }
    }
    this.#selection
      .clear()
      .roundRect(area.x * SIZE + 2, BOARD_HEIGHT - (area.y + area.height) * SIZE + 2, area.width * SIZE - 4, area.height * SIZE - 4, 10)
      .fill({ color: 0xffc94a, alpha: 0.22 })
      .stroke({ color: 0xffc94a, width: 4 });
  }

  #place(p: Pos, cell: Cell) {
    const view = this.#view(cell);
    view.position.set(centerX(p.x), centerY(p.y));
    this.#layer.addChild(view);
    this.#cells.set(key(p), view);
    return view;
  }

  #take(p: Pos): Container | undefined {
    const view = this.#cells.get(key(p));
    this.#cells.delete(key(p));
    return view;
  }

  #view(cell: Cell): Container {
    const id = cellItem(cell, this.#game.state.config.chain);
    const holder = new Container({ label: String(cell) });
    holder.addChild(this.#sprite(itemImage(id), typeof cell === "number" ? SIZE : SIZE * 0.9));
    const badge = itemBadge(id);
    if (badge) holder.addChild(this.#sprite(badge, SIZE * 0.5));
    return holder;
  }

  #sprite(url: string, size: number) {
    const sprite = new Sprite({ texture: Texture.EMPTY, anchor: 0.5 });
    const show = (texture: Texture) => {
      if (sprite.destroyed) return;
      sprite.texture = texture;
      sprite.setSize(size);
    };
    // Certains objets, comme un bloc abîmé, n'apparaissent qu'en cours de partie.
    if (Assets.cache.has(url)) show(Assets.get(url));
    else void Assets.load<Texture>(url).then(show);
    return sprite;
  }

  #flash(p: Pos) {
    const flash = new Graphics().circle(0, 0, SIZE * 0.55).fill({ color: 0xfff6d8, alpha: 0.85 });
    flash.position.set(centerX(p.x), centerY(p.y));
    this.#layer.addChild(flash);
    return flash;
  }

  /** En développement : l'affichage doit correspondre exactement à la grille du moteur. */
  #check() {
    const describe = (cells: [string, string][]) => cells.map((c) => c.join("=")).sort().join(" ");
    const shown = describe([...this.#cells].map(([position, view]) => [position, view.label]));
    const real = describe(occupied(this.#game.state.grid).map((c) => [key(c), String(c.cell)]));
    if (shown !== real) console.error(`affichage différent du moteur\naffiché : ${shown}\nmoteur : ${real}`);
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
