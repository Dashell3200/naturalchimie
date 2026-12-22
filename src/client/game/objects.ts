/** Animation propre à chaque objet magique, portée de fla/game/src/artefact. Les règles restent dans le moteur. */
import { Container, Graphics } from "pixi.js";
import type { Step } from "../../engine/game.ts";
import { LIMIT, parseObject, WIDTH, type Cell, type Pos } from "../../engine/grid.ts";
import { clamp, cubic, distance, linear, out, Particle, pick, quart, quint, spray, Chase, type Point } from "./motion.ts";
import { CELL, type Item } from "./pieces.ts";
import type { Effect } from "./sound.ts";
import { Clip } from "./swf.ts";

export type Artefact = Extract<Step, { type: "artefact" }>;
export type Placed = { item: Item; at: Pos };

/** Ce que le tableau prête aux objets pour se montrer. */
export type Theatre<T extends Placed = Placed> = {
  /** Cases du tableau, puis effets par-dessus, puis repères du choix. */
  layer: Container;
  effects: Container;
  selection: Container;
  /** Cases répondues par le joueur aux questions de l'objet. */
  picks: number[];
  roulette: Roulette | null;
  tile(p: Pos): T | undefined;
  take(p: Pos): T | undefined;
  place(p: Pos, cell: Cell): T;
  until(run: (ticks: number) => boolean): Promise<void>;
  animate(duration: number, update: (k: number) => void, curve?: (t: number) => number): Promise<void>;
  add(p: Particle): Particle;
  /** Éclats blancs autour d'un point. */
  burst(center: Point): Particle[];
  flash(name: string, at: Point, scale?: number, blendMode?: Clip["blendMode"]): void;
  halo(center: Point, scale: number, growth: number, timer: number): void;
  /** Détruit une case dans les flammes, avec ou sans braises. */
  burn(tile: T, embers: boolean): void;
  /** Envoie une case vers la pyramide, qui la met de côté. */
  collect(tile: T): Promise<void>;
  shake(amount: number, limit?: number): void;
  sound(id: Effect): void;
};

type Actor = (t: Theatre, step: Artefact, at: Pos, arg: string) => Promise<void>;

export const LEFT = 10;
export const BOTTOM = 351;
export const cellX = (x: number) => LEFT + x * CELL;
export const cellY = (y: number) => BOTTOM - (y + 1) * CELL;
export const centerOf = ({ item }: Placed): Point => ({ x: item.x + CELL / 2, y: item.y + CELL / 2 });
const same = (a: Pos, b: Pos) => a.x === b.x && a.y === b.y;
/** Au-dessus et en dessous de toutes les cases. */
const FRONT = 1000;
const BACK = -1000;

export const whiten = (t: Theatre, tiles: Placed[], speed: number) => t.animate(100 / speed, (k) => tiles.forEach(({ item }) => (item.light = k)));
/** Clignote avant d'exploser. */
export function blink(t: Theatre, tiles: Placed[], duration = 10) {
  let time = 0;
  return t.until((ticks) => {
    time += ticks;
    for (const { item } of tiles) item.alpha = time < duration && Math.floor(time) % 2 ? 0.2 : 1;
    return time < duration;
  });
}
export const wait = (t: Theatre, ticks: number) => t.animate(ticks, () => {});

/** L'objet lâché s'efface avant d'agir. */
async function fade(t: Theatre, at: Pos) {
  const tile = t.take(at);
  if (!tile) return;
  await t.animate(10, (k) => (tile.item.alpha = 1 - k));
  tile.item.destroy({ children: true });
}

/** Un dessin du SWF posé dans le tableau. */
function put(parent: Container, name: string, { x, y }: Point, zIndex = 0, angle = 0) {
  const clip = new Clip(name);
  clip.position.set(x, y);
  clip.zIndex = zIndex;
  clip.angle = angle;
  parent.addChild(clip);
  return clip;
}

const dynamite: Actor = async (t, { destroyed }, at, arg) => {
  const self = t.tile(at);
  if (!self) return;
  await whiten(t, [self], 8);
  await blink(t, [self]);
  const center = centerOf(self);
  t.halo(center, 0.4, 1.3, 6);
  t.halo(center, 0.4, 2.3, 6);
  t.flash("explosion", center);
  t.shake(8);
  t.sound("transmutation_destructrice"); // le bruit de la dynamite manque dans l'archive
  for (const [vertical, wanted] of [[false, arg !== "1"], [true, arg !== "0"]]) {
    if (!wanted) continue;
    // Le mur de feu ne déborde pas du cadre.
    const window = new Graphics().rect(LEFT, 0, WIDTH * CELL, BOTTOM).fill(0xffffff);
    const box = new Container({ children: [window] });
    box.mask = window;
    const wall = put(box, "flameWall", center, 0, vertical ? 90 : 0);
    t.effects.addChild(box);
    void t.until((ticks) => wall.play(ticks)).then(() => box.destroy({ children: true }));
  }
  const mine = destroyed.filter((p) => (arg !== "1" && p.y === at.y) || (arg !== "0" && p.x === at.x)).flatMap((p) => t.take(p) ?? []);
  await Promise.all(mine.map(async (tile) => {
    await wait(t, (Math.abs(tile.at.x - at.x) + Math.abs(tile.at.y - at.y)) * 1.2 + 1 + Math.random());
    t.burn(tile, false);
  }));
};

const grenade: Actor = async (t, { destroyed }, at, arg) => {
  if (arg === "2") return chosenGrenade(t, destroyed);
  const near = (p: Pos) => (arg === "0" ? p.x === at.x && at.y - p.y <= 1 : Math.abs(p.x - at.x) <= 1 && Math.abs(p.y - at.y) <= 1);
  const self = t.tile(at);
  if (!self) return;
  await whiten(t, [self], 8);
  await blink(t, [self]);
  t.halo(centerOf(self), 0.4, 1.3, 6);
  t.halo(centerOf(self), 0.4, 2.3, 6);
  t.shake(8);
  for (const p of destroyed.filter(near)) {
    const tile = t.take(p);
    if (tile) t.burn(tile, true);
  }
};

async function chosenGrenade(t: Theatre, destroyed: Pos[]) {
  const tile = destroyed[0] && t.take(destroyed[0]);
  if (!tile) return;
  await whiten(t, [tile], 8);
  await blink(t, [tile]);
  t.burn(tile, true);
  t.shake(8);
}

/** Les cases visées éclatent et se jettent dans l'objet, qui explose à son tour. */
const absorb = (inner: boolean): Actor => async (t, { destroyed }, at) => {
  const self = t.take(at);
  if (!self) return;
  const below = t.tile({ x: at.x, y: at.y - 1 });
  const wanted = inner ? (tile: Placed) => tile.item.cell === below?.item.cell : () => true;
  const targets = destroyed.filter((p) => !same(p, at)).flatMap((p) => t.tile(p) ?? []).filter(wanted);
  for (const { at: p } of targets) t.take(p);
  const all = [self, ...targets];
  for (const { item } of all) item.glow = 0xffffff;
  await whiten(t, all, 10);
  if (targets.length) {
    t.sound("transmutation_destructrice");
    t.shake(2);
    const center = centerOf(self);
    const parts = targets.flatMap((tile) => t.burst(centerOf(tile)));
    for (const p of parts) p.chase = new Chase(center);
    void t.animate(5, (k) => targets.forEach(({ item }) => (item.alpha = 1 - k))).then(() => targets.forEach(({ item }) => item.destroy({ children: true })));
    let since = 0;
    let grains = 0;
    await t.until((ticks) => {
      for (grains += 2 * ticks; grains >= 1; grains--) t.add(resonance(center, inner));
      for (const p of parts) {
        if (p.timer !== null || distance(p, center) > 23) continue;
        p.chase = null;
        p.fade = "size";
        p.timer = 15 + pick(15);
      }
      const flying = parts.filter((p) => p.timer === null).length;
      if (flying < parts.length) since += ticks;
      return flying > 0 || since < 43;
    });
    t.halo(center, 0.4, 1.4, 8);
  }
  self.item.glow = null;
  await cool(t, self);
  await wait(t, 8);
  t.burn(self, true);
};

function cool(t: Theatre, { item }: Placed) {
  let heat = 0;
  return t.until((ticks) => {
    heat = Math.min(heat * 1.2 ** ticks + 2 * ticks, 100);
    item.light = 1 - heat / 100;
    return heat < 100;
  });
}

/** Grain qui rejoint l'objet, ou qui s'en échappe. */
function resonance(center: Point, inner: boolean) {
  const p = spray(new Clip("transformPart"), center, inner ? 30 + pick(20) : 5, (2 + Math.random() * 3) * (inner ? -1.5 : 1));
  p.growth = inner ? 0.7 : 0.9;
  p.timer = (inner ? 30 : 10) + Math.random() * 10;
  p.weight = Math.random() * 0.6 - 0.3;
  p.friction = 0.95;
  p.spin = Math.random() * 10;
  return p;
}

/** Les deux colonnes du bord coulent sous le tableau. */
const descale: Actor = async (t, { destroyed }, at) => {
  await fade(t, at);
  const falling = destroyed.flatMap((p) => t.take(p) ?? []);
  const from = falling.map(({ item }) => item.y);
  await t.animate(20, (k) => {
    falling.forEach(({ item }, i) => (item.y = from[i] + k * LIMIT * CELL));
    if (k > 0.004) t.shake(1, 1);
  }, quart);
  for (const { item } of falling) item.destroy({ children: true });
  await wait(t, 25);
  t.shake(6);
};

/** Une ligne d'éléments apparaît au-dessus du tableau, un par un. */
const plop: Actor = async (t, { added }, at) => {
  await fade(t, at);
  await plopIn(t, added);
};

export async function plopIn(t: Theatre, added: Artefact["added"]) {
  await Promise.all(added.map(async ({ cell, ...p }) => {
    await wait(t, Math.random() * 15);
    const { item } = t.place(p, cell);
    item.y -= Math.random() * 40;
    t.flash("transformExplosion", { x: item.x + CELL / 2, y: item.y + CELL / 2 }, 0.8, "max");
  }));
}

/** Chaque colonne se retourne : le bas passe devant en grossissant, le haut derrière, dans l'ombre. */
const pear: Actor = async (t, { moved }, at, arg) => {
  t.shake(Number(arg), 2);
  await fade(t, at);
  const curve = out(quint);
  const tiles = moved.flatMap(({ from }) => t.tile(from) ?? []).map((tile) => ({ item: tile.item, x: tile.item.x, y: tile.item.y, row: tile.at.y, late: arg === "1" ? 4 * (tile.at.x + 1) : 0 }));
  const last = Math.max(0, ...tiles.map(({ late }) => late));
  let time = 0;
  await t.until((ticks) => {
    time += ticks;
    if (time < 20) t.shake(1, 2);
    for (const { item, x, y, row, late } of tiles) {
      const delta = curve(clamp((time - late) / 50, 0, 1));
      const side = row < 3 ? 1 : -1;
      const far = Math.abs(row - 3);
      const swing = 2 * Math.min(delta, 1 - delta);
      item.y = y - far * 2 * CELL * (1.36 - row * 0.02) * delta * side - 55 * delta;
      item.x = x + side * far * 15 * swing;
      const size = side * far * 0.35 * swing;
      item.body.scale.set(1 + size);
      item.shade = Math.max(-size, 0);
    }
    return time < 50 + last;
  });
};

/** La main attrape l'élément du dessous et l'emporte hors de l'écran. */
const hand: Actor = async (t, { destroyed }, at) => {
  const self = t.take(at);
  if (!self) return;
  const under = { x: at.x, y: at.y - 1 };
  const prey = destroyed.some((p) => same(p, under)) ? t.take(under) : undefined;
  const { item } = self;
  item.pose(prey ? 2 : 3);
  if (!prey) {
    await whiten(t, [self], 10);
    await warp(t, self);
    return;
  }
  item.zIndex = FRONT;
  const ground = item.y;
  await t.animate(100 / 35, (k) => (item.y = ground + 27 * k));
  item.pose(3);
  t.halo(centerOf(prey), 0.4, 1.3, 8);
  const from = item.y;
  await t.animate(100 / 3, (k) => (prey.item.y = item.y = from + (-50 - from) * k), quint);
  t.burn(self, false);
  t.burn(prey, false);
};

/** Rétrécit et disparaît dans une étincelle. */
async function warp(t: Theatre, tile: Placed) {
  await t.animate(100 / 5.7, (k) => tile.item.body.scale.set(1 - k), quart);
  const clip = new Clip("vanish");
  const p = new Particle(clip);
  [p.x, p.y, p.timer] = [centerOf(tile).x, centerOf(tile).y, 20];
  t.add(p);
  void t.until((ticks) => !clip.destroyed && clip.play(ticks));
  tile.item.destroy({ children: true });
}

/** Efface le repère du choix en même temps que l'objet agit. */
const hideChoice = (t: Theatre, duration: number) => t.animate(duration, (k) => (t.selection.alpha = 1 - k));

/** Des lianes poussent sur la ligne, fleurissent, puis tout s'envole en feuilles. */
const vines: Actor = async (t, { destroyed }) => {
  if (!destroyed.length) return;
  const { y } = destroyed[0];
  void hideChoice(t, 10);
  const vine = put(t.layer, "hliane", { x: LEFT, y: cellY(y) }, FRONT);
  void t.until((ticks) => !vine.destroyed && vine.play(ticks));
  await t.animate(100 / 3.2, (k) => k > 0.7 && t.shake(1, 2));
  const tiles = destroyed.flatMap((p) => t.take(p) ?? []);
  await t.animate(100 / 3.2, (k) => {
    t.shake(1, 2);
    for (const { item } of tiles) item.light = k;
  });
  t.sound("transmutation_destructrice");
  for (let i = 0; i < 25; i++) t.add(leaf(LEFT + (i * WIDTH * CELL) / 25, vine.y, i));
  vine.destroy({ children: true });
  for (const tile of tiles) t.burn(tile, false);
};

function leaf(x: number, y: number, i: number) {
  const clip = new Clip("partWhiteleaf", { frame: 1 + pick(4) });
  // Du blanc au jaune d'or.
  clip.tint = [0xffdb4d, 0xffd633, 0xffd11a, 0xffcc00][pick(4)];
  const angle = -Math.random() * Math.PI;
  const speed = i % 2 ? Math.random() * 2 * (pick(2) * 2 - 1) : 5 + Math.random() * 7;
  const p = new Particle(clip);
  p.x = x + Math.cos(angle) * 4;
  p.y = y + Math.sin(angle) * 4;
  p.vx = Math.cos(angle) * speed;
  p.vy = Math.sin(angle) * speed;
  p.spin = (1.2 + Math.random() * 2) * (pick(2) * 2 - 1);
  p.setScale(1.1 + Math.random());
  p.friction = 0.77 + Math.random() * 0.16;
  p.timer = 30 + pick(50);
  p.weight = 0.1 + Math.random() * 0.2;
  return p;
}

/** Un piston traverse la ligne et la monte en haut du tableau. */
const piston: Actor = async (t, { moved }) => {
  if (!moved.length) return;
  const { from, to } = moved[0];
  const tiles = moved.flatMap((m) => t.tile(m.from) ?? []);
  for (const { item, at } of tiles) item.zIndex = FRONT - at.x;
  const rod = put(t.layer, "piston", { x: LEFT, y: cellY(from.y) }, FRONT + 1);
  void t.until((ticks) => rod.play(ticks));
  await hideChoice(t, 100 / 6);
  t.shake(1, 1);
  const grow = (k: number) => tiles.forEach(({ item }) => item.body.scale.set(1 + k * 0.35));
  await t.animate(12.5, grow, out(quint));
  const [start, end] = [cellY(from.y), cellY(to.y)];
  await t.animate(100 / 3, (k) => {
    rod.y = start + (end - start) * k;
    for (const { item } of tiles) item.y = rod.y;
  }, out(quint));
  await t.animate(10, (k) => grow(1 - k), quint);
  await t.animate(4.5, (k) => {
    rod.frame = Math.max(1, Math.floor(10 * (1 - k)));
    if (k < 0.6) t.shake(1, 1);
  });
  rod.destroy({ children: true });
};

/** Des lianes tirent les deux colonnes, qui se croisent : l'une devant, l'autre derrière. */
const teleport: Actor = async (t, { moved }) => {
  const [a, b] = [Math.min(...t.picks), Math.max(...t.picks)];
  // Les repères des colonnes s'étirent vers le haut en s'effaçant.
  void t.animate(25, (k) => {
    t.selection.alpha = 1 - k;
    t.selection.scale.y = 1 + k;
    t.selection.y = -k * BOTTOM;
  });
  const columns = [{ from: a, to: b, front: true }, { from: b, to: a, front: false }].map(({ from, to, front }) => {
    const tiles = moved.filter((m) => m.from.x === from).flatMap((m) => t.tile(m.from) ?? []);
    for (const { item, at } of tiles) item.zIndex = (front ? FRONT : BACK) - at.y;
    const x = cellX(from) + CELL / 2;
    const up = put(t.layer, "vliane", { x, y: 350 }, front ? FRONT + 1 : BACK - 20);
    const down = put(t.layer, "vliane", { x, y: 0 }, front ? BACK - 20 : BACK + 1, 180);
    (front ? down : up).tint = 0x333333;
    return { from, to, front, tiles, vines: [up, down], near: front ? up : down };
  });
  const vines = columns.flatMap((c) => c.vines);
  for (const vine of vines) void t.until((ticks) => vine.play(ticks));
  await wait(t, 50);
  const width = (b - a) / 2;
  await t.animate(1 / 0.015, (k) => {
    if (k > 0.48) t.shake(1, 1);
    for (const { from, to, front, tiles, vines, near } of columns) {
      const x = cellX(from) + (cellX(to) - cellX(from)) * k;
      const size = 0.18 * width * Math.sin(Math.PI * k) * (front ? 1 : -1);
      for (const { item } of tiles) {
        item.x = x;
        item.body.scale.set(1 + size);
        if (!front) item.shade = -size * 3;
      }
      for (const vine of vines) [vine.x, vine.scale.x] = [x + CELL / 2, 1 + size];
      if (!front) near.tint = grey(-size * 3);
    }
  }, out(cubic));
  await t.animate(50, (k) => {
    if (k < 0.6) t.shake(1, 1);
    for (const vine of vines) vine.frame = Math.max(1, Math.floor(35 * (1 - k)));
  });
  for (const vine of vines) vine.destroy({ children: true });
};

const grey = (dark: number) => Math.round(255 * (1 - clamp(dark, 0, 1))) * 0x010101;

/** Un éclair relie les bombes, puis tout saute entre elles. */
const polar: Actor = async (t, { destroyed }, at) => {
  const tiles = destroyed.filter((p) => p.x === at.x || p.y === at.y).flatMap((p) => t.take(p) ?? []);
  const self = tiles.find((tile) => same(tile.at, at));
  if (!self) return;
  const bombs = tiles.filter(({ item }) => item.cell === "PolarBomb");
  const targets = tiles.filter((tile) => !bombs.includes(tile));
  t.sound("clic");
  for (const bomb of bombs) t.halo(centerOf(bomb), 0.4, 1.3, 8);
  await wait(t, 12.5);

  const bolt = new Graphics();
  t.effects.addChild(bolt);
  const to = centerOf(self);
  const jitter = () => 6 * Math.random() * (pick(2) * 2 - 1);
  const draw = (k: number, glow: number) => {
    bolt.clear();
    const lines = bombs.filter((bomb) => bomb !== self).map((bomb) => {
      const from = centerOf(bomb);
      const count = k === 1 ? 0 : Math.round(distance(from, to) / CELL);
      const bends = Array.from({ length: count }, (_, i) => ({ x: from.x + ((to.x - from.x) * i) / count + jitter(), y: from.y + ((to.y - from.y) * i) / count + jitter() }));
      return [from, ...bends, to];
    });
    const color = mix(0x14a4d9, 0xffffff, k);
    for (const [width, paint, alpha] of [[5 + glow, 0xffffff, 0.2], [5 + glow / 2, 0xffffff, 0.3], [5, color, 0.6]]) {
      for (const [first, ...rest] of lines) {
        bolt.moveTo(first.x, first.y);
        for (const p of rest) bolt.lineTo(p.x, p.y);
      }
      bolt.stroke({ width, color: paint, alpha });
    }
  };
  await t.animate(100 / 1.7, (k) => {
    draw(k, 4);
    for (const { item } of bombs) item.light = k;
  });
  await t.animate(40, (k) => {
    if (k > 0.4) t.shake(1, 1);
    draw(1, 4 + 20 * (1 - (1 - k) ** 5));
    for (const { item } of targets) item.light = k;
  });
  const far = (p: Pos) => Math.min(...bombs.filter((b) => b.at.x === p.x || b.at.y === p.y).map((b) => Math.abs(b.at.x - p.x) + Math.abs(b.at.y - p.y)));
  let left = targets.length;
  await Promise.all([
    ...targets.map(async (tile) => {
      const steps = far(tile.at);
      await wait(t, steps * steps * 2 + steps * 1.2);
      t.burn(tile, false);
      left--;
    }),
    t.until(() => {
      t.shake(1, 2);
      if (left <= 2) for (const { item } of bombs) bolt.alpha = item.alpha = item.alpha < 0.5 ? 1 : 0.2;
      return left > 0;
    }),
  ]);
  bolt.destroy();
  for (const bomb of bombs) t.burn(bomb, true);
  t.shake(6);
};

const mix = (a: number, b: number, k: number) =>
  [16, 8, 0].reduce((color, shift) => color | (Math.round(((a >> shift) & 255) * (1 - k) + ((b >> shift) & 255) * k) << shift), 0);

/** Le wombat court le long de la ligne, creuse dans tous les sens et croque ce qu'il trouve. */
const wombat: Actor = async (t, { path, destroyed }) => {
  if (!path.length) return;
  void hideChoice(t, 12.5);
  const beast = new Container();
  beast.zIndex = FRONT;
  const body = put(beast, "wombatAnim", { x: 20, y: 20 });
  t.layer.addChild(beast);
  void t.until((ticks) => {
    if (beast.destroyed) return false;
    if (!body.play(ticks)) body.frame = 1;
    return true;
  });
  let from = { x: -1, y: path[0].y };
  for (const to of [...path, { x: WIDTH, y: path.at(-1)!.y }]) {
    const prey = destroyed.some((p) => same(p, to));
    const falls = to.y < from.y && !prey;
    body.angle = to.y > from.y ? -90 : to.y < from.y && !falls ? 90 : 0;
    const [x, y] = [cellX(from.x), cellY(from.y)];
    const length = CELL * (Math.abs(to.x - from.x) + Math.abs(to.y - from.y));
    await t.animate(length / (falls ? 9.8 : 2), (k) => beast.position.set(x + (cellX(to.x) - x) * k, y + (cellY(to.y) - y) * k), linear);
    const tile = prey ? t.take(to) : undefined;
    if (tile) {
      t.burn(tile, true);
      t.shake(2);
    }
    from = to;
  }
  beast.destroy({ children: true });
};

/** La lumière du patchinkrop court d'un élément à l'autre, puis ralentit jusqu'à celui que le joueur a arrêté. */
export class Roulette {
  readonly #tiles: Placed[];
  readonly #trail = new Map<Item, number>();
  readonly #grow: number;
  readonly #sound: (id: Effect) => void;
  #index = 0;
  #time = 0;
  #wait = 2.4;
  #turns = 0;
  #chosen: number | null = null;

  constructor(tiles: Placed[], sound: (id: Effect) => void) {
    this.#tiles = tiles;
    this.#sound = sound;
    this.#grow = Math.max(1.6 - tiles.length * 0.08, 1.25);
  }

  get index() {
    return this.#index;
  }

  stop() {
    this.#chosen = this.#index;
  }

  /** Renvoie faux une fois arrêtée. */
  update(ticks: number): boolean {
    for (const [item, heat] of this.#trail) {
      const next = Math.min(heat * this.#grow ** ticks + 2 * ticks, 60);
      item.light = (60 - next) / 100;
      if (next === 60) this.#trail.delete(item);
      else this.#trail.set(item, next);
    }
    this.#time += ticks;
    if (this.#time <= this.#wait) return true;
    this.#time = 0;
    this.#tiles[this.#index].item.glow = null;
    this.#index = (this.#index + 1) % this.#tiles.length;
    if (this.#chosen !== null && ++this.#turns > 6) {
      this.#turns = 0;
      this.#wait = Math.min(this.#wait * 1.5, 8.2);
    }
    const { item } = this.#tiles[this.#index];
    this.#trail.set(item, 0);
    item.glow = 0xffffff;
    this.#sound(this.#index % 2 ? "tigidy1" : "tigidy2");
    if (this.#index !== this.#chosen || this.#wait <= 8) return true;
    item.glow = null;
    for (const lit of this.#trail.keys()) lit.light = 0;
    return false;
  }
}

const patchinko: Actor = async (t, { destroyed }, at) => {
  await fade(t, at);
  if (!destroyed.length) return;
  const { roulette } = t;
  if (roulette) await t.until((ticks) => roulette.update(ticks));
  const tile = t.take(destroyed[0]);
  if (!tile) return;
  t.halo(centerOf(tile), 0.4, 1.3, 8);
  t.shake(2, 2);
  t.sound("transmutation_destructrice");
  await t.collect(tile);
};

const ACTORS: Record<string, Actor> = {
  Dynamit: dynamite,
  Grenade: grenade,
  Alchimoth: absorb(true),
  Destroyer: absorb(false),
  Detartrage: descale,
  Protoplop: plop,
  PearGrain: pear,
  MentorHand: hand,
  Tejerkatum: vines,
  Pistonide: piston,
  Teleport: teleport,
  PolarBomb: polar,
  Wombat: wombat,
  Patchinko: patchinko,
  Dalton: (t, _, at) => fade(t, at),
  Jeseleet: (t, _, at) => fade(t, at),
  Delorean: (t, _, at) => fade(t, at),
  Dollyxir: (t, _, at) => fade(t, at),
};

/** Joue l'animation de chaque objet de l'étape. Renvoie vrai si les cases déplacées sont déjà arrivées. */
export async function playObjects(t: Theatre, step: Artefact): Promise<boolean> {
  let moved = false;
  await Promise.all(step.by.map(({ cell, ...at }) => {
    const { kind, arg } = parseObject(String(cell));
    const act = ACTORS[kind];
    if (["PearGrain", "Pistonide", "Teleport"].includes(kind)) moved = true;
    return act?.(t, step, at, arg);
  }));
  return moved;
}
