import { Application, ColorMatrixFilter, Container, Graphics, Sprite, Text, type Renderer } from "pixi.js";
import { maxCol, pieceCells, type Drop, type Game, type Piece, type Step } from "../../engine/game.ts";
import { cellPoints, HEIGHT, LIMIT, occupied, parseObject, WIDTH, type Cell, type Pos } from "../../engine/grid.ts";
import { numberedCell, type Choice } from "../../engine/artefacts.ts";
import { encodeChoice, encodeDrop, encodeUse, playAction, STOP } from "../../engine/replay.ts";
import { cellItem, itemInfo } from "../items.tsx";
import { bounce, clamp, distance, elastic, linear, out, Particle, Chase, pick, quart, spray, type Point } from "./motion.ts";
import { BOTTOM, cellX, cellY, centerOf, LEFT, playObjects, Roulette, type Artefact, type Theatre } from "./objects.ts";
import { CELL, Item } from "./pieces.ts";
import type { Sound } from "./sound.ts";
import { openCurtain } from "./intro.ts";
import { createModeView, type ModeView } from "./modeViews.ts";
import { Spirit } from "./spirit.ts";
import { backdrop, Clip, Digits, loadSheet, TICKS_PER_SECOND } from "./swf.ts";

/** Écran du jeu Flash, en pixels d'origine. Sans ses commandes, il ne reste que le tableau. */
export const SCREEN = { width: 300, height: 356, bare: 200 };
const LIMIT_Y = BOTTOM - LIMIT * CELL;
/** Hauteur où la pièce attend, et place de la suivante. */
const WAIT_Y = 60;
const NEXT = { x: 230, y: 181 };
const SPIRIT = { x: 247, y: 75 };
const HELP_HIDDEN = -91;
const POCKETS = [{ x: 202.8, y: 277.1 }, { x: 252.8, y: 277.1 }, { x: 204.8, y: 309.1 }, { x: 255.8, y: 319.1 }];
/** Objets ramassés par une transmutation voisine : ils partent vers la pyramide. */
const PICKED = new Set(["Catz", "QuestObj", "DigReward", "Pumpkin", "NowelBall", "Choco"]);

const key = (p: Pos) => `${p.x},${p.y}`;

/** Une case du tableau : sa place dans la grille, sa chute et son rebond. */
type Tile = {
  item: Item;
  at: Pos;
  speed: number;
  falling: boolean;
  /** Lignes traversées par la colonne, pour l'objet du haut qui la fait rebondir. */
  drop: number;
  bounce: { time: number; height: number; speed: number } | null;
};

/** Un groupe d'éléments qui attend, glisse et tourne comme dans Group.hx. */
type Group = { view: Container; piece: Piece; items: Item[]; col: number; rotation: number; angle: number };

type Tick = (ticks: number) => boolean;
export type BoardOptions = {
  /** Image du lieu et son cadrage. */
  scene?: { url: string; offset: readonly [number, number] } | null;
  goldScore?: number | null;
  /** Le tableau seul, sans score ni ceinture, pour la démonstration. */
  bare?: boolean;
  sound?: Sound;
  /** Montre l'écran de départ avant la première pièce. */
  intro?: boolean;
  /** Le jeu attend un geste pour commencer ; `null` une fois qu'il l'a reçu. */
  onWaiting?: (label: string | null) => void;
};

/** Dessine une partie et traduit les commandes en actions. Les règles restent dans le moteur. */
export class Board {
  readonly #app = new Application<Renderer>();
  readonly #game: Game;
  readonly #onAction: (action: string) => void;
  /** Reçoit vrai quand plus rien ne bouge. */
  readonly #onChange: (settled: boolean) => void;
  readonly #options: BoardOptions;
  readonly #still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  readonly #tiles = new Map<string, Tile>();
  readonly #ticks = new Set<Tick>();
  readonly #particles = new Set<Particle>();

  readonly #root = new Container();
  /** Tout ce qui tremble avec le tableau. */
  readonly #stage = new Container();
  readonly #layer = new Container({ sortableChildren: true });
  readonly #selection = new Container();
  readonly #groups = new Container();
  readonly #nextBox = new Container();
  readonly #belt = new Container();
  readonly #effects = new Container();

  #spirit: Spirit | null = null;
  #score: Digits | null = null;
  #goldLight: Clip | null = null;
  #help!: Help;
  #group: Group | null = null;
  #next: Group | null = null;
  #pockets: (Item | null)[] = [];
  #held: -1 | 0 | 1 = 0;
  #wantsDrop: (() => void) | null = null;
  #shake = 0;
  #option = 0;
  /** Colonne du dernier lâcher et réponses données depuis, pour les questions d'un objet. */
  #column = 0;
  #picks: number[] = [];
  #roulette: Roulette | null = null;
  #mode: ModeView | null = null;
  #press: (() => void) | null = null;
  #wanted: number | null = null;
  #busy = true;
  #destroyed = false;
  #ready = false;

  constructor(game: Game, onAction: (action: string) => void, onChange: (settled: boolean) => void, options: BoardOptions = {}) {
    this.#game = game;
    this.#onAction = onAction;
    this.#onChange = onChange;
    this.#options = options;
  }

  async mount(host: HTMLElement) {
    const { bare, scene, goldScore } = this.#options;
    const width = bare ? SCREEN.bare : SCREEN.width;
    const scale = 1.5;
    await Promise.all([
      this.#app.init({
        width: width * scale,
        height: SCREEN.height * scale,
        backgroundAlpha: 0,
        antialias: true,
        preference: "webgl",
        resolution: Math.min(devicePixelRatio, 2),
      }),
      loadSheet("client"),
      loadSheet("items"),
      !bare && loadSheet("objects"),
      !bare && loadSheet("modes"),
    ]);
    const place = scene && (await backdrop(scene.url, scene.offset, SCREEN.bare, SCREEN.height).catch(() => null));
    this.#ready = true;
    if (this.#destroyed) return this.#app.destroy(true);
    addGlow(this.#app.renderer);
    this.#root.scale.set(scale);
    this.#app.stage.addChild(this.#root);
    this.#draw(place ? new Sprite(place) : null, goldScore ?? null);
    host.append(this.#app.canvas);
    this.#app.canvas.addEventListener("pointerdown", this.#onPointer);

    for (const { cell, ...p } of occupied(this.#game.state.grid)) this.#place(p, cell);
    this.#showScore(this.#game.state.score);
    const { over, current } = this.#game.state;
    this.#app.ticker.add(({ deltaMS }) => this.#tick((Math.min(deltaMS, 100) / 1000) * TICKS_PER_SECOND));
    if (this.#options.intro && !over) await openCurtain(this.#root, this.#theatre(), goldScore ?? null, this.#pressed);
    if (this.#destroyed) return;
    this.#spirit?.start();
    this.#options.sound?.begin();
    if (!over) {
      this.#next = this.#newGroup(current);
      this.#setBox(this.#next);
    }
    if (over) return this.#settle();
    await this.#turn();
  }

  destroy() {
    this.#destroyed = true;
    if (!this.#ready) return;
    this.#app.ticker?.stop();
    this.#app.destroy(true, { children: true });
  }

  /** Répond à l'écran de départ. */
  begin() {
    this.#press?.();
    this.#press = null;
  }

  readonly #pressed = (label: string) => {
    this.#options.onWaiting?.(label);
    return new Promise<void>((resolve) => {
      this.#press = () => {
        this.#options.onWaiting?.(null);
        resolve();
      };
    });
  };

  /** Fige la partie. */
  set paused(paused: boolean) {
    if (!this.#ready || this.#destroyed) return;
    if (paused) this.#app.ticker.stop();
    else this.#app.ticker.start();
  }

  /** Déplace la pièce d'une colonne, ou passe au choix voisin quand un objet pose une question. */
  move(direction: -1 | 1) {
    if (this.#busy) return;
    const { choice } = this.#game.state;
    if (choice) {
      if (choice.kind === "roll") return;
      if (choice.kind === "cell") return this.aimAt(direction, 0);
      this.#option = (this.#option + direction + choice.options.length) % choice.options.length;
      return this.#drawChoice();
    }
    const group = this.#group!;
    group.col = clamp(group.col + direction, 0, maxCol(group.piece, group.rotation));
  }

  /** Passe à la case occupée la plus proche dans une direction, pour l'objet qui en vise une. */
  aimAt(dx: number, dy: number) {
    const { choice } = this.#game.state;
    if (this.#busy || choice?.kind !== "cell") return;
    let { x, y } = numberedCell(choice.options[this.#option]);
    do {
      [x, y] = [x + dx, y + dy];
      const option = choice.options.indexOf(y * WIDTH + x);
      if (option < 0) continue;
      this.#option = option;
      return this.#drawChoice();
    } while (x >= 0 && x < WIDTH && y >= 0 && y < LIMIT);
  }

  /** La pièce glisse tant que la direction reste appuyée. */
  hold(direction: -1 | 0 | 1) {
    this.#held = direction;
  }

  rotate() {
    const group = this.#group;
    if (this.#busy || !group || this.#game.state.choice || group.piece.length === 1 || this.#isTurning(group)) return;
    group.rotation = (group.rotation + 1) % 4;
    this.#options.sound?.rotate();
  }

  /** Vise un coup, pour la démonstration. */
  aim({ col, rotation }: Drop) {
    if (this.#busy || !this.#group) return;
    this.#group.rotation = rotation;
    this.#group.col = col;
  }

  /** Lâche la pièce dès qu'elle est en place, ou valide le choix en cours. */
  async drop() {
    if (this.#busy) return;
    const { choice, current } = this.#game.state;
    if (choice) {
      if (this.#roulette) {
        this.#roulette.stop();
        this.#option = this.#roulette.index;
      }
      const option = choice.options[this.#option];
      this.#picks.push(option);
      return this.#run(encodeChoice(option));
    }
    if (this.#wantsDrop) return;
    this.#held = 0;
    if (!this.#still) await new Promise<void>((resolve) => (this.#wantsDrop = resolve));
    this.#wantsDrop = null;
    if (this.#destroyed || this.#busy) return;
    const { col, rotation } = this.#group!;
    const cells = pieceCells(current, { col, rotation })!;
    this.#column = col;
    this.#picks = [];
    return this.#run(encodeDrop({ col, rotation }), () => {
      const group = this.#group!;
      cells.forEach(({ x, y }, i) => this.#addTile({ x, y }, group.items[i], cellX(x), group.view.y + this.#itemOffset(group, i).y));
      group.items = [];
    });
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
    this.#usePocket(slot);
  }

  /** L'objet d'une poche grossit sous le pointeur. */
  hover(slot: number, over: boolean) {
    const item = this.#pockets[slot];
    if (!item) return;
    const [from, to] = [item.body.scale.x, over ? 1 : 0.6];
    const curve = out(elastic(1));
    this.#animate(1 / 0.06, (k) => !item.destroyed && item.body.scale.set(from + (to - from) * curve(k)));
  }

  /** Termine la partie une fois l'objectif de la quête atteint. */
  stop() {
    if (this.#busy || !this.#game.canStop) return;
    this.#busy = true;
    playAction(this.#game, STOP);
    this.#onAction(STOP);
    this.#onChange(false);
    this.#removeGroup();
    void this.#gameOver();
  }

  // ---- Décor ----

  #draw(place: Sprite | null, goldScore: number | null) {
    const at = (view: Container, x: number, y: number) => (view.position.set(x, y), view);
    this.#help = new Help(this.#stage, this.#layer);
    if (place) this.#stage.addChildAt(place, 0);
    this.#stage.addChild(at(new Clip("limit"), 0, LIMIT_Y), this.#layer, this.#selection);
    const clip = new Graphics().rect(0, 0, SCREEN.bare, SCREEN.height).fill(0xffffff);
    const area = new Container({ children: [this.#stage, clip] });
    this.#stage.mask = clip;
    this.#root.addChild(new Clip("panel"), area, at(new Clip("limitBorder"), 7, LIMIT_Y), this.#groups);

    this.#root.addChild(new Clip("frame0"));
    if (!this.#options.bare) {
      const box = at(new Container({ children: [new Clip("nextBack"), this.#nextBox, new Clip("nextFront")] }), 203.9, 144.4);
      const window = new Graphics().poly([5, 10, 89, 7, 91, 82, 6, 84]).fill(0xffffff);
      this.#nextBox.addChild(window);
      this.#nextBox.mask = window;
      const slots = new Clip("slots", { frame: this.#game.state.belt.length + 1 });
      const { mode, config } = this.#game.state;
      this.#mode = mode && createModeView(mode, () => this.#theatre(), () => this.#game.state.mode!, config.chain);
      if (this.#mode?.screen) this.#stage.addChild(this.#mode.screen);
      this.#spirit = new Spirit(mode && mode.mode !== "dig" ? (this.#mode?.box ?? new Container()) : null);
      this.#score = new Digits("digits", "center");
      const score = at(new Container({ children: [this.#score] }), 252.2, 2.4);
      this.#root.addChild(new Clip("frame1"), box, at(slots, 202.8, 253.1), new Clip("frame2"), this.#spirit, new Clip("frame3"), score);
      if (this.#mode?.panel) this.#root.addChild(this.#mode.panel);
      if (goldScore !== null) {
        const digits = new Digits("goldDigits", "right");
        digits.value = goldScore;
        this.#goldLight = new Clip("goldLight");
        this.#root.addChild(at(new Container({ children: [new Clip("goldBack"), at(this.#goldLight, -36.5, 1.5), at(new Container({ children: [digits] }), 27, -4.7)] }), 266, 28));
      }
      this.#pockets = this.#game.state.belt.map((id, i) => {
        if (!id) return null;
        const item = new Item(id, this.#game.state.config.chain);
        item.body.scale.set(0.6);
        item.position.set(POCKETS[i].x, POCKETS[i].y - 15);
        this.#belt.addChild(item);
        return item;
      });
      this.#root.addChild(this.#belt);
    }
    this.#root.addChild(this.#effects);
  }

  #showScore(score: number) {
    if (this.#score) this.#score.value = score;
    if (this.#goldLight) this.#goldLight.frame = score >= this.#options.goldScore! ? 2 : 1;
  }

  // ---- Horloge ----

  #tick(t: number) {
    this.#spirit?.update(this.#still ? 0 : t);
    this.#options.sound?.update(t);
    this.#help.update(t);
    for (const p of [...this.#particles]) {
      if (p.update(t)) continue;
      this.#particles.delete(p);
      p.view.destroy({ children: true });
    }
    for (const tile of this.#tiles.values()) {
      tile.item.update(t);
      if (tile.bounce) this.#bounce(tile, t);
    }
    for (const run of [...this.#ticks]) if (!run(t)) this.#ticks.delete(run);
    for (const group of [this.#group, this.#next]) for (const item of group?.items ?? []) item.update(t);
    if (this.#group) this.#moveGroup(this.#group, t);
    if (this.#shake > 0) {
      this.#shake -= 0.3 * t;
      const shift = () => (pick(Math.round(Math.max(this.#shake, 0) * 5)) / 5) * (pick(2) * 2 - 1);
      this.#stage.position.set(shift(), shift());
    }
  }

  /** Répète `run` à chaque image, tant qu'il renvoie vrai. */
  #until(run: Tick): Promise<void> {
    if (this.#destroyed) return new Promise(() => {}); // plus rien à montrer : la suite n'a pas lieu
    if (this.#still) {
      while (run(1));
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.#ticks.add((t) => {
        if (run(t)) return true;
        resolve();
        return false;
      });
    });
  }

  #animate(duration: number, update: (k: number) => void, curve = linear, sleep = 0): Promise<void> {
    let time = -sleep;
    return this.#until((t) => {
      time += t;
      if (time < 0) return true;
      const k = Math.min(time / duration, 1);
      update(curve(k));
      return k < 1;
    });
  }

  // ---- Groupes ----

  #newGroup(piece: Piece): Group {
    const view = new Container({ sortableChildren: true });
    const middle = piece.length === 2 ? 0.5 : 1;
    const items = piece.map((cell, i) => {
      const item = new Item(cell, this.#game.state.config.chain);
      item.position.set(((i % 2) - middle) * CELL, -Math.floor(i / 2) * CELL);
      return item;
    });
    view.addChild(...items);
    const group = { view, piece, items, col: 2, rotation: 0, angle: 0 };
    this.#sortGroup(group);
    return group;
  }

  /** Les cases du bas et de gauche passent devant, quel que soit le sens de la pièce. */
  #sortGroup(group: Group) {
    group.items.forEach((item, i) => {
      const { x, y } = this.#itemOffset(group, i);
      item.zIndex = y - x / 100;
    });
  }

  #itemOffset(group: Group, i: number): Point {
    const { x, y } = group.items[i];
    const [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][group.rotation];
    return { x: x * cos - y * sin, y: x * sin + y * cos };
  }

  #boxPosition(piece: Piece): Point {
    return { x: NEXT.x + (piece.length > 2 ? 15 : piece.length === 1 ? 30 : 0) - 203.9, y: NEXT.y + (piece.length > 2 ? 15 : 0) - 144.4 };
  }

  #setBox(group: Group) {
    const { x, y } = this.#boxPosition(group.piece);
    group.view.position.set(x, y);
    this.#nextBox.addChild(group.view);
  }

  /** Fait glisser une pièce dans sa boîte, ou hors d'elle. */
  #slide(group: Group, from: number, to: number, duration: number, curve: (t: number) => number) {
    return this.#animate(duration, (k) => !group.view.destroyed && (group.view.y = from + (to - from) * k), curve);
  }

  #removeGroup() {
    this.#group?.view.destroy({ children: true });
    this.#group = null;
  }

  /** Abscisse de la pièce quand sa colonne est `col`. */
  #groupX({ piece, rotation }: Group, col: number) {
    if (piece.length === 2) return cellX(col) + (rotation % 2 ? 0 : CELL / 2);
    return cellX(col) + (rotation === 0 || rotation === 3 ? CELL : 0);
  }

  #isTurning(group: Group) {
    return Math.abs(turnLeft(group)) > 8;
  }

  /** Suit les touches, tourne et recale la pièce sur sa colonne. */
  #moveGroup(group: Group, t: number) {
    const { view, piece } = group;
    if (this.#busy) return;
    const last = maxCol(piece, group.rotation);
    const ease = 0.7 ** t;
    view.y = view.y * ease + (WAIT_Y - (piece.length > 2 && group.rotation >= 2 ? 25 : 0)) * (1 - ease);
    const turn = turnLeft(group);
    if (turn) {
      group.angle += Math.abs(turn) < 0.2 ? turn : turn * Math.min(0.48 * t, 1);
      view.angle = group.angle;
      for (const item of group.items) item.angle = -group.angle;
      this.#sortGroup(group);
    }

    group.col = clamp(group.col, 0, last);
    const zero = this.#groupX(group, 0);
    const near = (view.x - zero) / CELL;
    const step = Math.min(7 * t, 20);
    if (this.#held < 0 && Math.round(near) > 0) {
      group.col = Math.round(near) - 1;
      view.x -= step;
    } else if (this.#held > 0 && Math.floor(near) < last) {
      group.col = Math.floor(near) + 1;
      view.x += step;
    } else {
      const x = this.#groupX(group, group.col);
      view.x = view.x * ease + x * (1 - ease);
      if (this.#wantsDrop && Math.abs(view.x - x) <= 6 && Math.abs(turnLeft(group)) <= 7) this.#wantsDrop();
    }
  }

  /** Amène la pièce suivante au-dessus du tableau, puis en montre une nouvelle dans la boîte. */
  async #turn() {
    const { current, queue } = this.#game.state;
    let group = this.#next;
    if (!group || group.piece !== current) {
      group?.view.destroy({ children: true });
      group = this.#newGroup(current);
      this.#setBox(group);
    }
    this.#next = null;
    const start = group.view.y;
    await this.#slide(group, start, start + 100, 1 / 0.12, linear);
    if (this.#destroyed) return;
    this.#groups.addChild(group.view);
    this.#group = group;
    if (!this.#options.bare) for (const item of group.items) item.wake();
    group.col = 2;
    group.view.x = this.#groupX(group, 2);
    this.#showHelp(current);
    await this.#slide(group, -100, WAIT_Y - 30, 1 / 0.1, linear);
    if (this.#destroyed) return;
    group.col = Math.min(2, maxCol(current, 0));
    this.#fillBox(queue[0]);
    this.#wait();
  }

  #fillBox(piece: Piece) {
    this.#next?.view.destroy({ children: true });
    const next = this.#newGroup(piece);
    this.#next = next;
    this.#setBox(next);
    void this.#slide(next, -194.4, next.view.y, 1 / 0.05, out(quart));
  }

  /** L'objet choisi s'éclaire, disparaît dans un halo, et prend la place de la pièce suivante. */
  #usePocket(slot: number) {
    const item = this.#pockets[slot];
    this.#pockets[slot] = null;
    const old = this.#next;
    const next = this.#game.state.queue[0];
    this.#next = this.#newGroup(next);
    this.#setBox(this.#next);
    const { y } = this.#next.view;
    if (old) void this.#slide(old, old.view.y, old.view.y - 100, 1 / 0.05, out(quart)).then(() => old.view.destroy({ children: true }));
    if (item?.cell === "RazKroll") {
      // La pièce changée jaillit de sa boîte au lieu d'y monter.
      const { view } = this.#next;
      void this.#animate(100, (k) => !view.destroyed && view.scale.set(k), out(elastic(0.8))).then(() => !view.destroyed && view.scale.set(1));
    } else void this.#slide(this.#next, y + 100, y, 1 / 0.05, out(quart));
    if (!item) return;
    const from = item.body.scale.x;
    void this.#animate(1 / 0.155, (k) => {
      item.body.scale.set(from + (0.15 - from) * k);
      item.light = k;
    }).then(() => {
      this.#halo({ x: item.x + CELL / 2, y: item.y + CELL / 2 }, 0.3, 1.3, 7);
      item.destroy({ children: true });
    });
  }

  #showHelp(piece: Piece) {
    const { effect, config } = this.#game.state;
    const [cell] = piece;
    const help = typeof cell === "string" ? itemInfo(cell).help : null;
    if (help) this.#help.show(cell, help, null, config.chain);
    else if (effect) this.#help.show(effect.by, itemInfo(effect.by).help ?? "", effect.left + (effect.kind === "same" ? 0 : 1), config.chain);
    else this.#help.hide();
  }

  // ---- Déroulement d'un coup ----

  async #run(action: string, placePiece?: () => void) {
    this.#busy = true;
    const before = this.#game.state.bonus;
    const steps = playAction(this.#game, action);
    this.#onAction(action);
    const { choice, over } = this.#game.state;
    if (!choice) {
      const size = this.#group!.piece.length;
      placePiece?.();
      this.#removeGroup();
      this.#mode?.dropped?.(size);
      let combo = 0;
      let landed = false;
      for (const step of steps) {
        await this.#play(step, combo, before);
        if (this.#destroyed) return;
        if (!landed && step.type === "fall") this.#mode?.landed?.(size);
        landed = true;
        if (step.type !== "fall") combo++;
      }
      this.#clearChoice();
      this.#mode?.settled?.(this.#game.state.mode!);
      this.#showScore(this.#game.state.score);
      if (import.meta.env.DEV) this.#check();
      if (over) return this.#gameOver();
      return this.#turn();
    }
    // L'objet s'efface, puis pose sa question.
    const { view } = this.#group!;
    if (placePiece) await this.#animate(10, (k) => (view.alpha = 1 - k));
    if (!this.#destroyed) this.#wait();
  }

  #clearChoice() {
    this.#roulette = null;
    this.#selection.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.#selection.alpha = this.#selection.scale.y = 1;
    this.#selection.y = 0;
    for (const { item } of this.#tiles.values()) item.glow = null;
  }

  /** Attend le joueur : prochaine pièce ou question d'un objet. */
  #wait() {
    const { choice } = this.#game.state;
    if (choice) {
      this.#option = this.#firstOption(choice);
      this.#drawChoice();
    }
    this.#busy = false;
    this.#onChange(true);
    const wanted = this.#wanted;
    this.#wanted = null;
    if (wanted !== null) this.use(wanted);
  }

  /** Le choix commence sous l'objet lâché, ou au milieu des lignes, comme dans LineSelector.hx. */
  #firstOption({ kind, options }: Choice): number {
    if (kind === "shift" || kind === "roll") return 0;
    if (kind === "row") return Math.floor(options.length / 2);
    if (kind === "cell") {
      const top = options.findLastIndex((n) => numberedCell(n).x === this.#column);
      return top < 0 ? pick(options.length) : top;
    }
    const [first] = this.#picks;
    const near = first === undefined ? this.#column : first + (first + 1 < WIDTH ? 1 : -1);
    return Math.max(0, options.indexOf(near));
  }

  #settle() {
    this.#busy = true;
    this.#onChange(true);
  }

  /** Le grand panneau noir « Fin de partie » tombe devant le tableau. */
  async #gameOver() {
    this.#busy = true;
    for (const combo of [1, 2]) this.#spirit?.cheer(combo);
    this.#options.sound?.end();
    this.#shake = 0;
    let hit = false;
    await this.#help.fall((duration, update, sleep) => this.#animate(duration, (k) => {
      update(k);
      // Les bruitages d'origine de la fin (« shake » et « interface_endgame ») sont perdus : le choc d'une pièce les remplace.
      if (!hit && k > 0.98) { hit = true; this.#options.sound?.play("chute_choc"); }
    }, out(bounce), sleep));
    if (!this.#destroyed) await this.#gather();
    if (!this.#destroyed) this.#settle();
  }

  /** Les éléments créés pour une quête quittent le tableau et rejoignent la pyramide. */
  async #gather() {
    const { goal, chain } = this.#game.state.config;
    if (goal?.type !== "create") return;
    const missing = { ...goal.items };
    const found = [...this.#tiles.values()].sort((a, b) => b.at.x - a.at.x || b.at.y - a.at.y).filter(({ item }) => {
      const id = cellItem(item.cell, chain);
      return missing[id] > 0 && missing[id]--;
    });
    if (!found.length || this.#still) return;
    for (const { item } of found) this.#effects.addChild(item);
    this.#options.sound?.play("transmutation_destructrice");
    await Promise.all(found.map((tile) => this.#clear(this.#take(tile.at)!, true)));
    await this.#animate(80, () => {});
  }

  async #play(step: Step, combo: number, bonus: number) {
    if (step.type === "fall") {
      await this.#fall(step);
      if (this.#game.state.mode?.mode !== "dig") this.#showScore(bonus + step.grid.flat().reduce<number>((sum, cell) => sum + cellPoints(cell), 0));
      return;
    }
    if (step.type === "artefact") return this.#playArtefact(step);
    this.#spirit?.cheer(combo);
    this.#mode?.merged?.(step);
    await this.#transmute(step, combo);
  }

  async #fall(step: Extract<Step, { type: "fall" }>) {
    const falling = new Set<Tile>();
    if (step.falls.length) this.#options.sound?.play("chute");
    const top = new Map<number, { tile: Tile; drop: number }>();
    for (const { x, from, to } of step.falls) {
      const tile = this.#take({ x, y: from })!;
      this.#put({ x, y: to }, tile);
      tile.speed = 1.4;
      tile.falling = true;
      tile.bounce = null;
      falling.add(tile);
      top.set(x, { tile, drop: from - to });
    }
    for (const { tile, drop } of top.values()) tile.drop = drop;
    await this.#until((t) => {
      for (const tile of falling) {
        const { item, at } = tile;
        const y = cellY(at.y);
        item.y = Math.min(item.y + (10 + tile.speed) * t, y);
        tile.speed = Math.min(tile.speed ** (2 ** ((t * 30) / 32)), 25);
        if (y - item.y >= 4) continue;
        item.position.set(cellX(at.x), y);
        tile.falling = false;
        falling.delete(tile);
        if (!tile.drop) continue;
        this.#startBounce(tile);
        this.#options.sound?.play("chute_choc");
      }
      return falling.size > 0;
    });
  }

  /** La colonne entière s'écrase un peu sous le choc, de moins en moins vers le bas. */
  #startBounce(top: Tile) {
    const speed = ((pick(2) * 2 - 1) * pick(10)) / 1000;
    let deep = 3;
    for (let i = 0; i <= top.at.y && deep > 0; i++) {
      const y = top.at.y - i;
      const tile = this.#tiles.get(key({ x: top.at.x, y }));
      if (!tile) continue;
      const moved = tile === top || tile.speed > 0;
      let height = clamp(top.drop + Math.max(0, (4 - i) * 2), 3, 13) * 1.8;
      if (!moved) {
        deep--;
        height /= y === 0 ? 2.5 : 1.8;
      } else if (y === 0) height = 4;
      tile.bounce = { time: 0, height, speed };
    }
    top.drop = 0;
  }

  #bounce(tile: Tile, t: number) {
    const b = tile.bounce!;
    b.time = Math.min(b.time + (0.04 + b.speed) * t, 1);
    tile.item.y = cellY(tile.at.y) - b.height * 2 ** (-10 * b.time) * Math.cos((20 * b.time * Math.PI) / 3);
    if (b.time < 1) return;
    tile.bounce = null;
    tile.speed = 0;
    tile.item.y = cellY(tile.at.y);
  }

  /** Les éléments blanchissent, éclatent, et leurs éclats se rassemblent pour former le nouveau. Porté d'Element.hx. */
  async #transmute(step: Extract<Step, { type: "merge" }>, combo: number) {
    this.#options.sound?.play("transmutation_start");
    if (step.destroyed.length) this.#options.sound?.play("transmutation_destructrice");
    const work = step.merges.flatMap((m) => {
      const parts: Particle[] = [];
      const others = m.cells.filter((p) => key(p) !== key(m.target)).map((p) => this.#take(p)!);
      const target = this.#take(m.target)!;
      return [...others.map((tile) => this.#vanish(tile, parts)), this.#reform(target, m.target, m.to, parts, combo)];
    });
    for (const p of step.destroyed) work.push(this.#clear(this.#take(p)!));
    for (const { cell, ...p } of step.changed) work.push(this.#wear(p, cell));
    await Promise.all(work);
  }

  /** Blanchit une case. */
  #warm({ item }: Tile) {
    return this.#animate(5, (k) => (item.light = k));
  }

  #fade({ item }: Tile) {
    return this.#animate(5, (k) => (item.alpha = 1 - k)).then(() => item.destroy({ children: true }));
  }

  /** Disparaît dans des éclats, confiés à `parts` quand ils doivent former un nouvel élément. */
  async #vanish(tile: Tile, parts?: Particle[]) {
    await this.#warm(tile);
    const burst = this.#burst(centerOf(tile));
    if (parts) parts.push(...burst);
    else scatter(burst);
    await this.#fade(tile);
  }

  async #reform(tile: Tile, at: Pos, to: Cell, parts: Particle[], combo: number) {
    await this.#warm(tile);
    const center = centerOf(tile);
    parts.push(...this.#burst(center));
    let time = 24;
    let heard = false;
    const once = () => {
      if (!heard) this.#options.sound?.transmuted(combo);
      heard = true;
    };
    await this.#until((t) => {
      tile.item.alpha = Math.max(tile.item.alpha - 0.2 * t, 0);
      time -= 1.2 * t;
      if (time < 10) once();
      if (time < 20) for (const p of parts) p.attract(center, 0.15 * t, 1.62 * t);
      return time > 0;
    });
    if (this.#destroyed) return;
    this.#halo(center, 0.4, 1.3, 8);
    for (const p of parts) {
      const angle = Math.atan2(center.y - p.y, center.x - p.x);
      const speed = Math.max(1.68, 16 - distance(p, center));
      p.view.rotation = angle;
      p.vx = -Math.cos(angle) * speed;
      p.vy = -Math.sin(angle) * speed;
      p.growth = 1.05;
      p.fade = "height";
      p.timer = 8 + Math.random() * 10;
    }
    tile.item.destroy({ children: true });
    await this.#cool(this.#place(at, to));
  }

  /** Revient du blanc à sa couleur. */
  #cool({ item }: Tile) {
    let heat = 0;
    item.light = 1;
    return this.#until((t) => {
      heat = Math.min(heat * 1.2 ** t + 2 * t, 100);
      if (!item.destroyed) item.light = 1 - heat / 100;
      return heat < 100;
    });
  }

  /** Un voisin de la transmutation disparaît, ou part vers la pyramide s'il se ramasse. */
  async #clear(tile: Tile, wanted = false) {
    await this.#warm(tile);
    const parts = this.#burst(centerOf(tile));
    const { cell } = tile.item;
    if ((wanted || (typeof cell === "string" && PICKED.has(parseObject(cell).kind))) && this.#spirit) this.#collect(parts, cell);
    else scatter(parts);
    await this.#fade(tile);
  }

  /** Un bloc s'abîme d'un cran. */
  async #wear(at: Pos, cell: Cell) {
    const tile = this.#take(at)!;
    await this.#warm(tile);
    scatter(this.#burst(centerOf(tile)));
    tile.item.destroy({ children: true });
    await this.#cool(this.#place(at, cell));
  }

  /** Les éclats volent vers la pyramide, d'où sort l'objet gagné. Porté de PickUp.hx. */
  #collect(parts: Particle[], cell: Cell) {
    for (const p of parts) p.chase = new Chase(SPIRIT);
    void this.#until(() => {
      for (const p of parts) {
        if (p.timer !== null || distance(p, SPIRIT) > 23) continue;
        p.chase = null;
        p.fade = "size";
        p.timer = 15 + pick(15);
      }
      return parts.some((p) => p.timer === null);
    }).then(() => {
      if (this.#destroyed || this.#still) return;
      const item = new Item(cell, this.#game.state.config.chain);
      const p = this.#addParticle(new Particle(item));
      [p.x, p.y, p.vy, p.weight, p.timer] = [SPIRIT.x - 15, SPIRIT.y - 15, 2, -0.25, 30];
      item.light = 1;
      let heat = 0;
      void this.#until((t) => {
        heat = Math.min(heat * 1.1 ** t + t, 100);
        if (!item.destroyed) item.light = 1 - heat / 100;
        return heat < 100;
      });
      this.#halo(SPIRIT, 0.3, 1.3, 8);
      scatter(this.#burst(SPIRIT));
    });
  }

  // ---- Effets ----

  #addParticle(p: Particle) {
    p.view.position.set(p.x, p.y);
    if (this.#still) return p;
    this.#effects.addChild(p.view);
    this.#particles.add(p);
    return p;
  }

  /** Un éclat blanc et six étincelles autour d'une case qui se transforme. */
  #burst(center: Point): Particle[] {
    if (this.#still) return [];
    this.#flash("transformExplosion", center, 0.6 + Math.random() * 0.3, "max");
    return Array.from({ length: 6 }, () => {
      const clip = new Clip("transformPart", { white: true });
      if (pick(3) === 0) clip.blendMode = "max";
      const p = spray(clip, center, 4, 4 + Math.random() * 8);
      p.friction = 0.9;
      p.scale = 0.5 + Math.random() * 0.5;
      return this.#addParticle(p);
    });
  }

  /** Joue une fois une animation du SWF. */
  #flash(name: string, { x, y }: Point, scale = 1, blendMode: Clip["blendMode"] = "normal") {
    if (this.#still) return;
    const clip = new Clip(name);
    clip.position.set(x, y);
    clip.scale.set(scale);
    clip.angle = Math.random() * 360;
    clip.blendMode = blendMode;
    this.#effects.addChild(clip);
    void this.#until((t) => clip.play(t)).then(() => clip.destroy({ children: true }));
  }

  #halo(center: Point, scale: number, growth: number, timer: number) {
    const clip = new Clip("transformCircle");
    const p = new Particle(clip);
    [p.x, p.y, p.growth, p.timer, p.alpha] = [center.x, center.y, growth, timer, 1];
    p.setScale(scale);
    this.#addParticle(p);
  }

  /** Une case disparaît dans les flammes, avec ou sans braises. */
  #burn(tile: Tile, embers: boolean) {
    const center = centerOf(tile);
    tile.item.destroy({ children: true });
    if (embers) this.#options.sound?.play("transmutation_destructrice");
    if (this.#still) return;
    this.#flash("explosion", center);
    if (!embers) return;
    for (let i = 0; i < 8; i++) {
      const clip = new Clip("parts");
      clip.blendMode = "add";
      clip.scale.set(0.4 + pick(30) / 100);
      const p = spray(clip, center, 4, 12 + Math.random() * 12);
      [p.friction, p.timer, p.weight] = [0.85, 10 + pick(30), 0.35];
      this.#addParticle(p);
    }
  }

  // ---- Objets magiques ----

  async #playArtefact(step: Artefact) {
    if (!this.#still && !step.by.length && this.#mode?.play) await this.#mode.play(step);
    const arrived = !this.#still && (await playObjects(this.#theatre(), step));
    if (this.#destroyed) return;
    // Ce que l'animation n'a pas fait elle-même : l'objet s'efface, les cases détruites brûlent.
    const work = step.by.filter((b) => b.y >= HEIGHT - 2).flatMap((b) => this.#take(b) ?? []).map((tile) => this.#vanish(tile));
    const burning = step.destroyed.flatMap((p) => this.#take(p) ?? []);
    for (const tile of burning) this.#burn(tile, true);
    if (burning.length) {
      this.#shake = 3;
      work.push(this.#animate(12, () => {}));
    }
    await Promise.all(work);
    if (this.#destroyed) return;

    // Part de la position affichée : le joueur a peut-être déjà fait glisser la rangée.
    const moves = step.moved.map(({ from, to }) => {
      const tile = this.#take(from)!;
      return { tile, to, x: tile.item.x, y: tile.item.y };
    });
    for (const { tile, to } of moves) this.#put(to, tile);
    if (moves.length && !arrived) {
      await this.#animate(12, (k) => {
        for (const { tile, to, x, y } of moves) tile.item.position.set(x + (cellX(to.x) - x) * k, y + (cellY(to.y) - y) * k);
      }, out(quart));
    }
    if (this.#destroyed) return;
    for (const { cell, ...p } of step.changed) this.#take(p)?.item.destroy({ children: true });
    const added = step.added.filter((p) => !this.#tiles.has(key(p)));
    await Promise.all([...step.changed, ...added].map(({ cell, ...p }) => this.#cool(this.#place(p, cell))));
  }

  /** Ce dont les objets ont besoin pour jouer leur animation. */
  #theatre(): Theatre<Tile> {
    return {
      layer: this.#layer,
      effects: this.#effects,
      selection: this.#selection,
      picks: this.#picks,
      roulette: this.#roulette,
      tile: (p) => this.#tiles.get(key(p)),
      take: (p) => this.#take(p),
      place: (p, cell) => this.#place(p, cell),
      until: (run) => this.#until(run),
      animate: (duration, update, curve) => this.#animate(duration, update, curve),
      add: (p) => this.#addParticle(p),
      burst: (center) => this.#burst(center),
      flash: (name, at, scale, blendMode) => this.#flash(name, at, scale, blendMode),
      halo: (center, scale, growth, timer) => this.#halo(center, scale, growth, timer),
      burn: (tile, embers) => this.#burn(tile, embers),
      collect: (tile) => this.#clear(tile, true),
      shake: (amount, limit = 5) => (this.#shake = Math.min(limit, Math.max(this.#shake, 0) + amount)),
      sound: (id) => this.#options.sound?.play(id),
    };
  }

  readonly #onPointer = (event: PointerEvent) => {
    const { choice } = this.#game.state;
    if (this.#busy || !choice || choice.kind === "shift") return;
    const bounds = this.#app.canvas.getBoundingClientRect();
    const px = ((event.clientX - bounds.left) / bounds.width) * SCREEN.width;
    const py = ((event.clientY - bounds.top) / bounds.height) * SCREEN.height;
    const x = Math.floor((px - LEFT) / CELL);
    const y = Math.floor((BOTTOM - py) / CELL);
    if (choice.kind === "roll") return void this.drop();
    if (x < 0 || x >= WIDTH || y < 0) return;
    const option = choice.options.indexOf(choice.kind === "column" ? x : choice.kind === "row" ? y : y * WIDTH + x);
    if (option < 0) return;
    this.#option = option;
    void this.drop();
  };

  #drawChoice() {
    const { kind, options, row, column } = this.#game.state.choice!;
    const value = options[this.#option];
    if (kind === "roll") return this.#roll(options);
    this.#clearChoice();
    const mark = (name: string, x: number, y: number) => {
      const clip = new Clip(name);
      clip.position.set(x, y);
      this.#selection.addChild(clip);
    };
    if (kind === "row") mark("lineSelector", LEFT, cellY(value));
    if (kind === "column") mark("columnSelector", cellX(value), BOTTOM - 210);
    if (kind === "column" && this.#picks.length) mark("selectedLine", cellX(this.#picks[0]), BOTTOM - 210);
    if (kind === "cell") this.#tiles.get(key(numberedCell(value)))!.item.glow = 0xffffff;
    if (kind !== "shift") return;
    // Montre tout de suite la ligne ou la colonne une fois glissée.
    if (row === undefined) mark("columnSelector", cellX(column!), BOTTOM - 210);
    else mark("lineSelector", LEFT, cellY(row));
    for (const { item, at } of this.#tiles.values()) {
      if (row === at.y) item.x = cellX((at.x + value) % WIDTH);
      else if (row === undefined && column === at.x) item.y = cellY((at.y + value) % options.length);
    }
  }

  /** Lance la lumière du patchinkrop, qui court jusqu'à ce que le joueur l'arrête. */
  #roll(options: number[]) {
    const tiles = options.map((n) => this.#tiles.get(key(numberedCell(n)))!);
    const roulette = new Roulette(tiles, (id) => this.#options.sound?.play(id));
    this.#roulette = roulette;
    this.#ticks.add((t) => this.#roulette === roulette && !this.#busy && roulette.update(t));
  }

  // ---- Grille affichée ----

  #place(p: Pos, cell: Cell) {
    return this.#addTile(p, new Item(cell, this.#game.state.config.chain), cellX(p.x), cellY(p.y));
  }

  #addTile(p: Pos, item: Item, x: number, y: number): Tile {
    item.position.set(x, y);
    item.angle = 0;
    this.#layer.addChild(item);
    if (!this.#options.bare) item.wake();
    const tile: Tile = { item, at: p, speed: 0, falling: false, drop: 0, bounce: null };
    this.#put(p, tile);
    return tile;
  }

  #put(p: Pos, tile: Tile) {
    tile.at = { x: p.x, y: p.y };
    tile.item.zIndex = (HEIGHT - p.y) * WIDTH - p.x;
    this.#tiles.set(key(p), tile);
  }

  #take(p: Pos): Tile | undefined {
    const tile = this.#tiles.get(key(p));
    this.#tiles.delete(key(p));
    return tile;
  }

  /** En développement : l'affichage doit correspondre exactement à la grille du moteur. */
  #check() {
    const describe = (cells: [string, string][]) => cells.map((c) => c.join("=")).sort().join(" ");
    const shown = describe([...this.#tiles].map(([position, { item }]) => [position, String(item.cell)]));
    const real = describe(occupied(this.#game.state.grid).map((c) => [key(c), String(c.cell)]));
    if (shown !== real) console.error(`affichage différent du moteur\naffiché : ${shown}\nmoteur : ${real}`);
  }
}

/** Degrés qui restent à tourner, par le plus court chemin. */
function turnLeft({ angle, rotation }: Group) {
  const turn = (((rotation * 90 - angle) % 360) + 360) % 360;
  return turn > 180 ? turn - 360 : turn;
}

function scatter(parts: Particle[]) {
  for (const p of parts) {
    p.growth = 1.05;
    p.fade = "size";
    p.timer = 10 + Math.random() * 20;
  }
}

/** Le mode « overlay » de Flash avec du blanc double la lumière du fond. Pixi ne le propose qu'en filtre, très lent : on détourne « max », inutilisé ici. */
function addGlow(renderer: Renderer) {
  const { gl, state } = renderer as unknown as { gl?: WebGLRenderingContext; state: { blendModesMap: Record<string, number[]> } };
  if (gl) state.blendModesMap.max = [gl.DST_COLOR, gl.ONE, gl.ZERO, gl.ONE];
}

/** Panneau à rouages qui descend du haut du tableau pour expliquer un objet, puis annonce la fin de la partie. */
class Help {
  readonly #view = new Container();
  #panel = new Clip("help");
  readonly #text = new Text({ style: { fontFamily: "Trebuchet MS, Verdana, sans-serif", fontSize: 11, lineHeight: 12, fill: 0x6f88a2, wordWrap: true, wordWrapWidth: 110 }, resolution: 4 });
  readonly #left = new Digits("countDigits", "left");
  readonly #icon = new Container();
  readonly #wheels: { clip: Clip; steps: number[]; step: number; wait: number }[];
  #y = HELP_HIDDEN;
  #from = HELP_HIDDEN;
  #to = HELP_HIDDEN;
  #time = 1;
  #ended = false;

  readonly #tiles: Container;

  constructor(stage: Container, tiles: Container) {
    this.#tiles = tiles;
    const wheel = (x: number, y: number, scale: number, steps: number[]) => {
      const clip = new Clip("wheel");
      clip.position.set(x, y);
      clip.scale.set(scale);
      this.#view.addChild(clip);
      return { clip, steps, step: 0, wait: 10 };
    };
    this.#wheels = [wheel(40, 80.5, 1.2, [16, 3, 4]), wheel(190.2, 124.3, 0.5, [6, 2, 2]), wheel(161.3, 71.3, 0.75, [8, 3, 3]), wheel(108.4, 85.7, 0.5, [7, 2, 2])];
    // Un peu plus bas que dans Flash, où le cadre rognait la première ligne.
    this.#text.position.set(70.6, 21);
    this.#left.position.set(25, 89);
    this.#icon.position.set(24, 56);
    this.#view.addChild(this.#panel, this.#left, this.#text, this.#icon);
    this.#view.y = this.#y;
    stage.addChild(this.#view);
  }

  show(cell: Cell, text: string, left: number | null, chain: number[]) {
    this.#panel.frame = left === null ? 1 : 2;
    this.#left.visible = left !== null;
    if (left !== null) this.#left.value = left;
    this.#text.text = text;
    this.#icon.removeChildren().forEach((c) => c.destroy({ children: true }));
    const item = new Item(cell, chain);
    const grey = new ColorMatrixFilter();
    grey.saturate(-0.7);
    item.filters = grey;
    item.scale.set(0.75);
    this.#icon.addChild(item);
    this.#go(-10);
  }

  hide() {
    this.#go(HELP_HIDDEN);
  }

  #go(to: number) {
    if (this.#to === to) return;
    [this.#from, this.#to, this.#time] = [this.#y, to, 0];
  }

  update(t: number) {
    if (this.#time < 1 && !this.#ended) {
      this.#time = Math.min(this.#time + 0.026 * t, 1);
      const curve = this.#to === HELP_HIDDEN ? elastic(0.3) : out(elastic(0.27));
      this.#view.y = this.#y = this.#from + (this.#to - this.#from) * curve(this.#time);
    }
    const speed = t * (this.#ended ? 15 : 1);
    for (const w of this.#wheels) {
      if (this.#ended) w.step = 0;
      if (w.step === 0) w.clip.angle += speed;
      if (w.step === 1) w.clip.angle -= speed;
      w.wait -= w.step === 2 ? 0.1 * t : speed;
      if (w.wait > 0) continue;
      w.step = (w.step + 1) % 3;
      w.wait = w.steps[w.step];
    }
  }

  fall(animate: (duration: number, update: (k: number) => void, sleep: number) => Promise<void>) {
    this.#ended = true;
    this.#panel.frame = 3;
    for (const part of [this.#left, this.#text, this.#icon]) part.visible = false;
    this.#view.parent!.setChildIndex(this.#view, this.#view.parent!.getChildIndex(this.#tiles));
    const from = this.#view.y;
    return animate(1 / 0.02, (k) => (this.#view.y = from + (285 - from) * k), 35);
  }
}
