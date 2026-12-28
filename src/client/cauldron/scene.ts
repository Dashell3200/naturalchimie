import type { CauldronOutcome } from "../../contract.ts";
import type { Quantities } from "../../quantities.ts";
import { clamp, elastic, out, pick, quart, quint, random } from "../game/curves.ts";
import { byOrder } from "../items.tsx";
import type { Vessel } from "./pot.ts";
import { isBehind, placeAt, Ring, shadeAt } from "./ring.ts";
import { Drawings, loadImage } from "./sheet.ts";

/** Le chaudron et le puits de cauldron.swf, portés de Cauldron.hx, Inventory.hx et result/*.hx. Durées en trente-deuxièmes de seconde. */
export const WIDTH = 500;
export const HEIGHT = 300;
const SCALE = 2;
const TICKS_PER_SECOND = 32;
/** Le SWF joue ses propres animations à 30 images par seconde. */
const FRAMES_PER_TICK = 30 / TICKS_PER_SECOND;
const MAX_STEP = 3;

const SOUP_DRAINED = 90;
const SOUP_STEP = 1.5;
const ROPE_X = 30;
const ROPE = { hidden: -162, ready: 15, hover: 25, pulled: 120 };
const CANCEL = { hidden: -50, ready: 0, y: -2 };
const CARD = { x: 250, y: 100 };
const PRIZE = { x: 260, y: 90 };
const PICTURE = { x: 253, y: 114, width: 90, height: 72 };
/** Le smiley gagné se place après son nombre. */
const SMILEY_X = 253;
const HALF_ITEM = 15;
/** Part de la couleur du puits dans ses éclaboussures. */
const SPLASH_TINT = 0.75;
/** Au-delà, les ingrédients d'une grosse recette sont comptés sans tous voler. */
const MAX_FLYING = 40;
const SHADE_COLOR = "#2b2524";
const RANK_FRAMES = ["elem", "morph", "stupid", "cloth", "object"];
const ALARM = "255,51,0";
const COLIC = "51,153,0";

type Paint = (context: CanvasRenderingContext2D) => void;
type Art = { paint: Paint; ready: HTMLCanvasElement; lit: HTMLCanvasElement; empty: HTMLCanvasElement; dark: HTMLCanvasElement; soup: HTMLCanvasElement };
type Tween = { value: number; from: number; to: number; curve: (t: number) => number; speed: number; sleep: number; apply: (value: number, t: number) => void; end: () => void };
type Drop = { id: string; falling: boolean; timer: number; from: { x: number; y: number }; to: { x: number; y: number }; height: number; angle: number; spin: number; speed: number; back: number; sink: number; surface: number };
type Grain = { sprite: string; frame: number; x: number; y: number; vx: number; vy: number; weight: number; friction: number; angle: number; spin: number; scale: number; growth: number; timer: number; blend: GlobalCompositeOperation; layer: "pot" | "top" };
type Bubble = { kind: number; frame: number; x: number; y: number; scaleX: number; scaleY: number; layer: "soup" | "pot" };
type Card = { frame: number; number: string | null; rank: number; picture: HTMLImageElement | null; mask: number; until: number; alpha: number };
type Keeper = { dx: number; scale: number; alpha: number; skew: number; stretch: [number, number]; blur: number };

export type SceneState = { phase: "idle" | "brewing" | "result"; waiting: boolean; ready: boolean; left: Quantities };
type Options = {
  canvas: HTMLCanvasElement;
  vessel: Vessel;
  backdrop: string;
  still: boolean;
  onChange: (state: SceneState) => void;
  /** Le joueur tire sur la corde. */
  onPull: () => void;
};

const side = () => (Math.random() < 0.5 ? -1 : 1);

function newCanvas(width: number, height: number, scale: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const context = canvas.getContext("2d")!;
  context.scale(scale, scale);
  return { canvas, context };
}

/** Marge autour d'un objet pour sa lueur. */
const MARGIN = 14;
const ART_SCALE = 3;
const ART_SIZE = 2 * (MARGIN + HALF_ITEM);
/** Image d'un objet avec sa lueur, ou sa silhouette d'une seule couleur. */
function drawArt(paint: Paint, { glow, tint, strength = 1, shadow = false }: { glow?: string; tint?: string; strength?: number; shadow?: boolean }) {
  const { canvas, context } = newCanvas(ART_SIZE, ART_SIZE, ART_SCALE);
  context.translate(MARGIN, MARGIN);
  if (shadow) {
    context.shadowColor = "rgba(30,39,43,0.55)";
    context.shadowBlur = 5 * ART_SCALE;
    context.shadowOffsetY = 4.7 * ART_SCALE;
    context.shadowOffsetX = -1.7 * ART_SCALE;
    paint(context);
    context.shadowOffsetX = context.shadowOffsetY = 0;
  }
  if (glow) {
    context.shadowColor = glow;
    context.shadowBlur = 2 * ART_SCALE;
    for (let i = 0; i < 4; i++) paint(context);
  }
  context.shadowColor = "transparent";
  paint(context);
  if (tint) {
    context.globalCompositeOperation = "source-atop";
    context.globalAlpha = strength;
    context.fillStyle = tint;
    context.fillRect(-MARGIN, -MARGIN, ART_SIZE, ART_SIZE);
  }
  return canvas;
}

export class CauldronScene {
  readonly #options: Options;
  readonly #context: CanvasRenderingContext2D;
  readonly #vessel: Vessel;
  readonly #inside: Path2D;
  readonly #aboveRim: Path2D;
  #drawings!: Drawings;
  #backdrop!: HTMLImageElement;
  #swirls: HTMLCanvasElement | null = null;
  readonly #alarms = new Map<string, HTMLCanvasElement>();
  readonly #art = new Map<string, Art>();
  readonly #card = newCanvas(WIDTH, HEIGHT, SCALE);

  #ring = new Ring([]);
  #stock: Quantities = {};
  #dropped: Quantities = {};
  #queue: string[] = [];
  #nextDrop = 0;
  #flying: Drop[] = [];
  #grains: Grain[] = [];
  #bubbles: Bubble[] = [];
  #nextBubble = 50;
  readonly #tweens = new Map<string, Tween>();

  #phase: SceneState["phase"] = "idle";
  #release: (() => void) | null = null;
  #ready = false;
  #hover: string | null = null;
  #keys = new Set<string>();
  #soup: number;
  #rope = ROPE.hidden;
  #cancel = CANCEL.hidden;
  #shake = 0;

  #keeperImage: HTMLImageElement | null = null;
  #keeperFace: string | null = null;
  #keeper: Keeper = { dx: 0, scale: 1, alpha: 1, skew: 0, stretch: [1, 1], blur: 0 };
  /** Verdict du puits : 1 si rien n'a servi, 2 sinon. */
  #verdict: 1 | 2 | null = null;
  #shown: Card | null = null;
  #prize: { id: string; x: number; y: number; scale: number; alpha: number; behind: boolean } | null = null;
  #explosion: number | null = null;
  #hole: number | null = null;
  #alarm: { color: string; alpha: number } | null = null;

  #frame = 0;
  #before = 0;
  #closed = false;

  constructor(options: Options) {
    this.#options = options;
    this.#vessel = options.vessel;
    this.#inside = new Path2D(options.vessel.inside);
    this.#aboveRim = new Path2D(options.vessel.aboveRim);
    this.#soup = options.vessel.start;
    options.canvas.width = WIDTH * SCALE;
    options.canvas.height = HEIGHT * SCALE;
    this.#context = options.canvas.getContext("2d")!;
  }

  async start(stock: Quantities, keeper: string | null) {
    const [drawings, backdrop] = await Promise.all([Drawings.load(), loadImage(this.#options.backdrop), this.setKeeper(keeper)]);
    await Promise.all([drawings.prepare(this.#vessel.sprite), this.#vessel.splash && drawings.tint(["part", "bub2"], this.#vessel.splash, SPLASH_TINT)]);
    this.#drawings = drawings;
    this.#backdrop = backdrop;
    if (this.#vessel.boils) this.#swirls = this.#drawSwirls();
    this.#ring = new Ring(Object.keys(stock).filter((id) => stock[id] > 0).sort(byOrder));
    this.#stock = { ...stock };
    await Promise.all(this.#ring.ids.map((id) => this.#prepare(id)));
    if (this.#closed) return;
    this.#listen();
    this.#before = performance.now();
    this.#frame = requestAnimationFrame(this.#loop);
    this.#tell();
  }

  close() {
    this.#closed = true;
    cancelAnimationFrame(this.#frame);
    const { canvas } = this.#options;
    canvas.removeEventListener("pointerdown", this.#onDown);
    canvas.removeEventListener("pointermove", this.#onMove);
    canvas.removeEventListener("pointerleave", this.#onLeave);
    removeEventListener("pointerup", this.#onUp);
    removeEventListener("pointercancel", this.#onUp);
    removeEventListener("keydown", this.#onKey);
    removeEventListener("keyup", this.#onKeyUp);
  }

  get drops(): Quantities {
    return { ...this.#dropped };
  }

  async setKeeper(face: string | null) {
    if (face === this.#keeperFace) return;
    this.#keeperFace = face;
    const image = face ? await loadImage(`/people/${face}.webp`) : null;
    if (this.#keeperFace !== face) return;
    this.#keeperImage = image;
  }

  /** Remet les quantités à jour ; un ingrédient épuisé reste à sa place, grisé. */
  async setStock(stock: Quantities) {
    const added = Object.keys(stock).filter((id) => stock[id] > 0 && this.#ring.angleOf(id) === null).sort(byOrder);
    await Promise.all(added.map((id) => this.#prepare(id)));
    for (const id of added) if (this.#ring.angleOf(id) === null) this.#ring.add(id);
    this.#stock = Object.fromEntries(this.#ring.ids.map((id) => [id, stock[id] ?? 0]));
    this.#tell();
  }

  drop(id: string) {
    if (this.#phase !== "idle" || this.#left(id) < 1) return;
    this.#count(id);
    this.#throw(id);
  }

  /** Jette d'un coup tous les ingrédients d'une recette, après avoir repris ceux du chaudron. */
  dropAll(needs: { item: string; quantity: number }[]) {
    if (this.#phase !== "idle") return;
    this.#dropped = {};
    const all = needs.flatMap(({ item, quantity }) => Array.from({ length: quantity }, () => item));
    for (const id of all) this.#count(id);
    const step = Math.max(1, all.length / MAX_FLYING);
    this.#queue = Array.from({ length: Math.min(all.length, MAX_FLYING) }, (_, i) => all[Math.floor(i * step)]);
    this.#nextDrop = 0;
  }

  takeBack() {
    if (this.#phase !== "idle" || !this.#ready) return;
    this.#dropped = {};
    this.#queue = [];
    this.#ready = false;
    this.#hideCancel();
    this.#raiseRope();
    this.#tell();
  }

  pull() {
    if (this.#phase === "idle" && this.#ready) this.#options.onPull();
  }

  /** Met un ingrédient en évidence pour qui joue au clavier. */
  highlight(id: string | null) {
    if (id) this.#ring.bring(id);
    this.#hover = id && `item:${id}`;
  }

  dismiss() {
    this.#release?.();
  }

  /** Tire la corde et vide le chaudron. La soupe et la corde reviennent avec `settle`. */
  async brew() {
    this.#phase = "brewing";
    this.#ready = false;
    this.#queue = [];
    this.#ring.stop();
    this.#hover = null;
    this.#hideCancel();
    this.#tell();
    const rope = this.#animate("rope", this.#rope, ROPE.pulled, out(elastic(0.7)), 0.02, (y) => (this.#rope = y));
    await this.#wait(0.1 / 0.02);
    await Promise.all([rope, this.#animate("soup", this.#soup, SOUP_DRAINED, quint, 0.03, (y) => (this.#soup = y))]);
  }

  settle(fast = false) {
    void this.#animate("soup", this.#soup, this.#vessel.start, out(elastic(fast ? 0.8 : 0.5)), fast ? 0.01 : 0.015, (y) => (this.#soup = y));
    this.#raiseRope();
  }

  /** Les ingrédients jetés sont perdus, ou seulement ceux que le puits a pris. */
  spend(used = this.#dropped) {
    for (const [id, n] of Object.entries(used)) this.#stock[id] = Math.max(0, (this.#stock[id] ?? 0) - n);
    this.#dropped = {};
    this.#tell();
  }

  finish() {
    this.#phase = "idle";
    this.#dropped = {};
    this.#tell();
  }

  /** Montre ce que donne la recette et attend, s'il le faut, que le joueur ait fini de regarder. */
  async reveal(outcome: CauldronOutcome, picture: HTMLImageElement | null) {
    this.#phase = "result";
    this.#tell();
    if (!outcome.success) return this.#explode();
    if (outcome.confiscated) return this.#soundAlarm();
    const { type, detail } = outcome.result;
    if (type === "kaboom") return this.settle();
    if (type === "keeper") return this.#keeperImage ? this.#chaseKeeper(detail ?? "coliq") : this.settle();
    return this.#showCard(outcome, picture);
  }

  /** Le puits dit si les ingrédients ont servi, et attend que le joueur l'ait lu. */
  async judge(useful: boolean) {
    this.#phase = "result";
    this.#tell();
    this.#verdict = useful ? 2 : 1;
    await this.#showResult({ frame: this.#verdict, number: null, rank: 0, picture: null, mask: 1, until: 12, alpha: 1 });
    void this.#animate("soup", this.#soup, this.#vessel.start, out(elastic(0.3)), 0.015, (y) => (this.#soup = y));
    this.#raiseRope();
    await this.#hideResult();
    this.#shown = null;
    this.#verdict = null;
  }

  /** Attend un temps compté comme dans le jeu, sans avancer quand la page est cachée. */
  #wait(ticks: number) {
    return this.#over(1 / ticks, () => {});
  }

  #waits = 0;
  #over(speed: number, apply: (t: number) => void) {
    return this.#animate(`wait${this.#waits++}`, 0, 1, (t) => t, speed, apply);
  }

  /** Lance un mouvement ; un nouveau mouvement de même nom prend la place de l'ancien. */
  #animate(name: string, from: number, to: number, curve: (t: number) => number, speed: number, apply: (value: number, t: number) => void, sleep = 0) {
    return new Promise<void>((resolve) => this.#tweens.set(name, { value: 0, from, to, curve, speed, sleep, apply, end: resolve }));
  }

  #click() {
    return new Promise<void>((resolve) => {
      this.#release = () => {
        this.#release = null;
        this.#tell();
        resolve();
      };
      this.#tell();
    });
  }

  #left(id: string) {
    return (this.#stock[id] ?? 0) - (this.#dropped[id] ?? 0);
  }

  #tell() {
    if (this.#closed) return;
    this.#options.onChange({ phase: this.#phase, waiting: this.#release !== null, ready: this.#ready, left: Object.fromEntries(this.#ring.ids.map((id) => [id, this.#left(id)])) });
  }

  #count(id: string) {
    this.#dropped[id] = (this.#dropped[id] ?? 0) + 1;
    if (!this.#ready) {
      this.#ready = true;
      void this.#animate("rope", this.#rope, ROPE.ready, out(elastic(0.8)), 0.01, (y) => (this.#rope = y), 15);
      void this.#animate("cancel", this.#cancel, CANCEL.ready, out(quint), 0.02, (x) => (this.#cancel = x), 15);
    }
    this.#tell();
  }

  #throw(id: string) {
    const from = placeAt(this.#ring.angleOf(id) ?? 0);
    const { drop, soup, ...vessel } = this.#vessel;
    const y = vessel.y + soup.y + this.#soup + drop.y - pick(drop.height);
    const depth = pick(25);
    const sink = 6 + (3 / 25) * depth;
    this.#flying.push({
      id, falling: true, timer: 0, from, sink,
      to: { x: vessel.x + soup.x + drop.x + side() * pick(drop.width), y: y + sink },
      height: 90 + pick(80), angle: 0, spin: side() * random(10), speed: 0.038, back: 0.1 + (1.7 / 25) * depth,
      surface: y + 8,
    });
  }

  #raiseRope() {
    void this.#animate("rope", this.#rope, ROPE.hidden, out(elastic(0.3)), 0.03, (y) => (this.#rope = y));
  }

  #hideCancel() {
    void this.#animate("cancel", this.#cancel, CANCEL.hidden, quint, 0.035, (x) => (this.#cancel = x));
  }

  #quake(amount: number, limit: number) {
    if (!this.#options.still) this.#shake = Math.min(limit, this.#shake + amount);
  }

  // --- Résultats ---

  async #explode() {
    const loaded = this.#drawings.prepare("fail").catch(() => {});
    await this.#over(0.027, () => this.#quake(1, 1));
    await loaded;
    this.#quake(3, 4);
    this.#explosion = 1;
    let settled = false;
    await this.#over(0.02, (t) => {
      if (t < 0.8) this.#quake(1, 4);
      if (t > 0.2 && !settled) {
        settled = true;
        this.settle(true);
      }
    });
    this.#explosion = null;
  }

  async #soundAlarm() {
    const alarm = (this.#alarm = { color: ALARM, alpha: 0 });
    const click = this.#click();
    let clicked = false;
    void click.then(() => (clicked = true));
    await this.#over(0.02, (t) => {
      this.#quake(1, 1);
      alarm.alpha = t * (2 - t);
    });
    for (let rising = false; !clicked; rising = !rising) await this.#pulse(rising);
    this.settle();
    await this.#fadeAlarm();
  }

  #pulse(rising: boolean) {
    return this.#over(0.04, (t) => {
      if (this.#alarm?.color === ALARM) this.#quake(1, 1);
      if (this.#alarm) this.#alarm.alpha = 0.65 + 0.35 * (rising ? t * (2 - t) : 1 - t * t);
    });
  }

  async #fadeAlarm() {
    const alarm = this.#alarm!;
    const { alpha } = alarm;
    await this.#over(0.02, (t) => (alarm.alpha = alpha * (1 - t) ** 2));
    this.#alarm = null;
  }

  /** Les trois façons de faire partir le gardien, de result/Fx.hx. */
  async #chaseKeeper(effect: string) {
    const keeper = this.#keeper;
    if (effect === "redux") {
      this.#quake(3, 4);
      let size = 1;
      for (const [i, loss] of [0.05, 0.15, 0.3, 0.5].entries()) {
        if (i) {
          await this.#wait(2);
          this.#quake(i + 4, i + 5);
        }
        const from = size;
        await this.#over(0.025, (t) => (keeper.scale = Math.max(0, from - loss * (1 - elastic(1.5)(1 - t)))));
        size = from - loss;
      }
    } else if (effect === "umbra") {
      const loaded = this.#drawings.prepare("van").catch(() => {});
      const shaken = (speed: number, apply: (t: number) => void) => this.#over(speed, (t) => { this.#quake(1, 2); apply(t); });
      await shaken(0.03, () => {});
      await loaded;
      this.#hole = 1;
      keeper.skew = -0.08;
      await shaken(0.07, () => {});
      await shaken(0.055, (t) => (keeper.skew = -0.13 + 0.13 * t));
      await shaken(0.31, (t) => (keeper.skew = 0.48 * t));
      await shaken(0.22, (t) => { keeper.skew = 0.48 + 0.4 * t; keeper.stretch = [1 - 0.4 * t, 1 + 0.7 * t]; });
      await shaken(0.22, (t) => { keeper.blur = 26 * t; keeper.dx = -177 * t; keeper.alpha = 1 - 0.4 * t; });
      await shaken(0.1, (t) => (keeper.alpha = 0.6 * (1 - t)));
      await shaken(0.01, () => {});
      this.#hole = null;
    } else {
      const alarm = (this.#alarm = { color: COLIC, alpha: 0 });
      await this.#over(0.02, (t) => (alarm.alpha = t * (2 - t)));
      for (let i = 0; i < 12; i++) {
        if (i === 6) void this.#animate("keeper", 0, 200, quart, 0.12, (x, t) => { keeper.dx = x; keeper.blur = t > 0.4 ? 20 : 0; });
        await this.#pulse(i % 2 === 1);
      }
      this.settle();
      await this.#fadeAlarm();
    }
    if (effect !== "coliq") this.settle();
    this.#keeperImage = null;
    this.#keeperFace = null;
    this.#keeper = { dx: 0, scale: 1, alpha: 1, skew: 0, stretch: [1, 1], blur: 0 };
  }

  async #showCard(outcome: Extract<CauldronOutcome, { success: true }>, picture: HTMLImageElement | null) {
    const { type, items, detail, text } = outcome.result;
    const [item, amount] = Object.entries(items)[0] ?? [null, 0];
    const numbered = { gold: "gold", tokens: "token" }[item ?? ""] ?? (type === "smiley" ? "smile" : type === "add" ? "item" : null);
    const quantity = type === "smiley" ? Number.parseInt(text, 10) : amount;
    if (type === "add" && item) {
      await this.#prepare(item);
      this.#prize = { id: item, ...PRIZE, scale: 2, alpha: 1, behind: false };
    }
    await this.#showResult({
      frame: type === "color" ? (detail === "1" ? 6 : 3) : { gold: 1, token: 2, smile: 4, item: 5 }[numbered ?? "item"]!,
      number: numbered && `n${numbered}_${quantity}`,
      rank: RANK_FRAMES.indexOf(outcome.rankPoint ?? "") + 1,
      picture, mask: 1, until: 12, alpha: 1,
    });
    this.settle();
    const faded = this.#hideResult();
    await (item && this.#prize ? this.#storePrize(item, quantity, outcome.forQuest) : faded);
    this.#shown = null;
    this.#prize = null;
  }

  async #showResult(card: Card) {
    this.#shown = card;
    for (let i = 0; i < 15; i++) this.#puff();
    await this.#click();
  }

  #hideResult() {
    const card = this.#shown!;
    card.until = 21;
    card.mask = 13;
    return this.#animate("card", 1, 0, out(quint), 0.05, (alpha) => (card.alpha = alpha));
  }

  /** L'objet créé rejoint sa place autour du chaudron, sauf s'il part avec la quête. */
  async #storePrize(id: string, quantity: number, forQuest: boolean) {
    const prize = this.#prize!;
    if (forQuest) return this.#animate("prize", 1, 0, out(quint), 0.05, (alpha) => (prize.alpha = alpha));
    const known = this.#ring.angleOf(id);
    const angle = known ?? this.#ring.add(id);
    const to = placeAt(angle);
    if (known === null) this.#stock[id] = 0;
    prize.behind = isBehind(angle);
    await this.#over(0.08, (t) => {
      prize.x = PRIZE.x + (to.x - PRIZE.x) * t;
      prize.y = PRIZE.y + (to.y - PRIZE.y) * t - Math.sin(Math.PI * t) * 160;
      prize.scale = 2 - t;
    });
    this.#stock[id] = (this.#stock[id] ?? 0) + quantity;
    this.#tell();
    for (let i = 0; i < 20; i++) {
      const [dx, dy] = [random(20) - 8, random(20) - 8];
      this.#grains.push({ sprite: "spark", frame: 1, x: to.x + HALF_ITEM + dx, y: to.y + HALF_ITEM + dy, vx: dx / 1.5, vy: dy / 1.5, weight: 0.1, friction: 0.95, angle: 0, spin: 0, scale: 1.2 + random(0.5), growth: 1, timer: 15 + pick(6), blend: "lighter", layer: "top" });
    }
  }

  #puff() {
    const angle = random(2 * Math.PI);
    const speed = 2 + random(4);
    this.#grains.push({
      sprite: "cloud", frame: 1 + pick(4), x: CARD.x + Math.cos(angle) * 30, y: CARD.y + Math.sin(angle) * 30, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      weight: -0.3 - random(0.35), friction: 0.98, angle: 0, spin: random(10), scale: 1, growth: 0.9, timer: 20 + random(10), blend: "source-over", layer: "top",
    });
  }

  // --- Temps ---

  readonly #loop = (now: number) => {
    this.#frame = requestAnimationFrame(this.#loop);
    const ticks = Math.min(((now - this.#before) / 1000) * TICKS_PER_SECOND, MAX_STEP);
    this.#before = now;
    this.#update(ticks);
    this.#draw();
  };

  #update(ticks: number) {
    for (const [name, tween] of [...this.#tweens]) {
      if (this.#tweens.get(name) !== tween) continue;
      if (tween.sleep > 0) {
        tween.sleep -= ticks;
        continue;
      }
      tween.value = Math.min(1, tween.value + tween.speed * ticks);
      const t = tween.value === 1 ? 1 : tween.curve(tween.value);
      tween.apply(tween.from * (1 - t) + tween.to * t, tween.value);
      if (tween.value < 1 || this.#tweens.get(name) !== tween) continue;
      this.#tweens.delete(name);
      tween.end();
    }
    this.#shake = Math.max(0, this.#shake - 0.3 * ticks);
    if (this.#phase === "idle") this.#ring.update(ticks);
    if (this.#queue.length && (this.#nextDrop -= ticks) <= 0) {
      this.#throw(this.#queue.shift()!);
      this.#nextDrop = 2;
    }
    this.#flying = this.#flying.filter((drop) => this.#fall(drop, ticks));

    const frames = ticks * FRAMES_PER_TICK;
    this.#nextBubble -= 2 * ticks;
    if (this.#nextBubble <= 0 && this.#vessel.boils && this.#phase === "idle") {
      this.#nextBubble = 10 + pick(90);
      const x = side() * pick(80);
      this.#bubbles.push({
        kind: 1 + pick(3), frame: 1, x, y: side() * pick((80 - Math.abs(x)) / 5) - 20 * (1 - Math.abs(x) / 100),
        scaleX: side() * (0.75 + random(0.4)), scaleY: 0.75 + random(0.4), layer: "soup",
      });
    }
    for (const bubble of this.#bubbles) bubble.frame += frames;
    this.#bubbles = this.#bubbles.filter((b) => b.frame < this.#drawings.frames(`bub${b.kind}`) + 1);
    this.#grains = this.#grains.filter((grain) => {
      const brake = grain.friction ** ticks;
      grain.vy = (grain.vy + grain.weight * ticks) * brake;
      grain.vx *= brake;
      grain.x += grain.vx * ticks;
      grain.y += grain.vy * ticks;
      grain.angle += grain.spin * ticks;
      grain.scale *= grain.growth ** ticks;
      return (grain.timer -= ticks) > 0;
    });
    if (this.#shown) this.#shown.mask = Math.min(this.#shown.until, this.#shown.mask + frames);
    if (this.#explosion !== null) this.#explosion = Math.min(this.#drawings.frames("fail"), this.#explosion + frames);
    if (this.#hole !== null) this.#hole = Math.min(this.#drawings.frames("van"), this.#hole + frames);
  }

  /** Avance un ingrédient qui tombe puis s'enfonce. Renvoie faux quand la soupe l'a avalé. */
  #fall(drop: Drop, ticks: number) {
    drop.speed = (drop.speed + (drop.falling ? 0.002 : 0.002 / 1.1) * ticks) * 0.96 ** ticks;
    drop.timer = Math.min(1, drop.timer + (drop.falling ? drop.speed : drop.speed / 2) * ticks);
    drop.angle += (drop.falling ? drop.spin : drop.spin / 6) * ticks;
    if (drop.timer < 1) return true;
    if (!drop.falling) return false;
    this.#splash(drop);
    const { from, to } = drop;
    drop.falling = false;
    drop.timer = 0;
    drop.from = to;
    drop.to = { x: to.x + (to.x - from.x) / 30, y: to.y + 80 };
    if (this.#phase === "idle" && this.#soup > 0 && !this.#tweens.has("soup")) {
      void this.#animate("soup", this.#soup, Math.max(0, this.#soup - SOUP_STEP), out(quint), 0.05, (y) => (this.#soup = y));
    }
    return true;
  }

  #splash({ to }: Drop) {
    const scale = 1.2 + random(0.3);
    this.#bubbles.push({ kind: 2, frame: 18 + pick(3), x: to.x + HALF_ITEM, y: to.y + 5, scaleX: scale, scaleY: scale, layer: "pot" });
    for (let i = 0; i < 15; i++) {
      const angle = -random(Math.PI);
      this.#grains.push({
        sprite: "part", frame: 1, x: to.x + HALF_ITEM + side() * 10, y: to.y, vx: Math.cos(angle) * 2, vy: Math.sin(angle) * 5, weight: 0.3 + random(0.5), friction: 1,
        angle: 0, spin: side() * random(2), scale: 0.8 + random(1), growth: 1, timer: 20, blend: "overlay", layer: "pot",
      });
    }
  }

  // --- Dessin ---

  async #prepare(id: string) {
    if (this.#art.has(id)) return;
    const paint = await this.#drawings.itemPainter(id);
    this.#art.set(id, {
      paint,
      ready: drawArt(paint, { glow: "#7a97ad", shadow: true }),
      lit: drawArt(paint, { glow: "#d9efff", shadow: true }),
      empty: drawArt(paint, { glow: "#7a97ad", shadow: true, tint: "#cccccc", strength: 0.7 }),
      dark: drawArt(paint, { glow: SHADE_COLOR, tint: SHADE_COLOR }),
      soup: drawArt(paint, { tint: this.#vessel.color, strength: this.#vessel.opacity }),
    });
  }

  /** Deux remous posés sur la soupe, dans un sens tiré au hasard. */
  #drawSwirls() {
    const { canvas, context } = newCanvas(260, 80, SCALE);
    context.shadowColor = "#ffff33";
    context.shadowBlur = 10 * SCALE;
    for (const frame of [1, 2]) {
      const layer = newCanvas(260, 80, SCALE);
      layer.context.translate(130, 40);
      layer.context.scale(1, 0.25);
      layer.context.rotate(random(2 * Math.PI));
      this.#drawings.draw(layer.context, "rot", frame);
      // Seule l'ombre portée est gardée : c'est le dessin, flouté.
      context.shadowOffsetX = 260 * SCALE;
      context.drawImage(layer.canvas, -260, 0, 260, 80);
    }
    return canvas;
  }

  /** Halo de couleur qui part des bords, posé sur toute la salle. */
  #drawAlarm(color: string) {
    let canvas = this.#alarms.get(color);
    if (canvas) return canvas;
    const [red, green, blue] = color.split(",").map(Number);
    const [width, height] = [WIDTH / 4, HEIGHT / 4];
    canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    const image = context.createImageData(width, height);
    const cover = (position: number, size: number) => clamp(0.5 + (position * 4) / 250, 0, 1) - clamp(0.5 - ((size - position) * 4) / 250, 0, 0.5);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const glow = clamp(6 * (1 - cover(x, width) * cover(y, height)), 0, 1);
        image.data.set([red, green, blue].map((c) => 0x77 + (c - 0x77) * glow).concat(255), (y * width + x) * 4);
      }
    }
    context.putImageData(image, 0, 0);
    this.#alarms.set(color, canvas);
    return canvas;
  }

  #draw() {
    const context = this.#context;
    const jolt = () => (this.#shake > 0 ? (side() * pick(Math.round(this.#shake * 5))) / 5 : 0);
    context.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    context.fillStyle = "#1a1612";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.translate(jolt(), jolt());
    const [bx, by] = [jolt(), jolt()];
    context.drawImage(this.#backdrop, this.#vessel.backdrop.x + bx, this.#vessel.backdrop.y + by, 510, 350);
    if (this.#hole !== null) this.#at(500, 300, () => this.#drawings.draw(context, "van", Math.floor(this.#hole!)));
    if (this.#keeperImage) this.#drawKeeper(bx, by);

    const slots = [...this.#ring.slots].sort((a, b) => shadeAt(b.angle) - shadeAt(a.angle));
    for (const { id, angle } of slots) if (isBehind(angle)) this.#drawItem(id, angle);
    if (this.#prize?.behind) this.#drawPrize();
    this.#at(this.#vessel.x + jolt(), this.#vessel.y + jolt(), () => this.#drawPot());
    this.#at(ROPE_X, this.#rope, () => this.#drawings.draw(context, "rope"));
    for (const { id, angle } of slots) if (!isBehind(angle)) this.#drawItem(id, angle);
    this.#at(0, HEIGHT, () => this.#drawings.draw(context, "arrow"));
    this.#at(WIDTH, HEIGHT, () => { context.scale(-1, 1); this.#drawings.draw(context, "arrow"); });
    for (const drop of this.#flying) if (drop.falling && drop.timer < 0.5) this.#drawTumbling(drop, this.#position(drop));
    this.#at(this.#cancel, CANCEL.y, () => this.#drawings.draw(context, "cancel", this.#hover === "cancel" ? 2 : 1));

    if (this.#alarm) {
      context.globalAlpha = clamp(this.#alarm.alpha, 0, 1);
      context.globalCompositeOperation = "overlay";
      context.drawImage(this.#drawAlarm(this.#alarm.color), 0, 0, WIDTH, HEIGHT);
      context.globalAlpha = 1;
      context.globalCompositeOperation = "source-over";
    }
    if (this.#explosion !== null) this.#at(9, 3, () => this.#drawings.draw(context, "fail", Math.floor(this.#explosion!)));
    if (this.#shown) this.#drawCard();
    if (this.#prize && !this.#prize.behind) this.#drawPrize();
    this.#drawGrains("top");
    this.#drawings.draw(context, "frame");
  }

  #at(x: number, y: number, draw: () => void) {
    this.#context.save();
    this.#context.translate(x, y);
    draw();
    this.#context.restore();
  }

  #drawKeeper(bx: number, by: number) {
    const context = this.#context;
    const { dx, scale, alpha, skew, stretch, blur } = this.#keeper;
    this.#at(WIDTH + dx + bx, HEIGHT + by, () => {
      context.globalAlpha = clamp(alpha, 0, 1);
      if (blur) context.filter = `blur(${blur}px)`;
      context.transform(scale * stretch[0], 0, Math.tan(skew), scale * stretch[1], 0, 0);
      context.drawImage(this.#keeperImage!, -WIDTH, -HEIGHT, WIDTH, HEIGHT);
    });
  }

  #drawItem(id: string, angle: number) {
    const context = this.#context;
    const art = this.#art.get(id);
    if (!art) return;
    const left = this.#left(id);
    const lit = this.#hover === `item:${id}`;
    const { x, y } = placeAt(angle);
    this.#at(x, y, () => {
      const image = left < 1 ? art.empty : lit ? art.lit : art.ready;
      if (left < 1) context.globalAlpha = 0.9;
      context.drawImage(image, -MARGIN, -MARGIN, ART_SIZE, ART_SIZE);
      context.globalAlpha = shadeAt(angle);
      context.drawImage(art.dark, -MARGIN, -MARGIN, ART_SIZE, ART_SIZE);
      context.globalAlpha = 1 - shadeAt(angle);
      context.font = `${lit ? 16 : 14}px Tahoma, Verdana, sans-serif`;
      context.textAlign = "right";
      context.lineWidth = 3;
      context.lineJoin = "round";
      context.strokeStyle = "#1a1612";
      context.fillStyle = "#fff";
      context.strokeText(String(left), 35, 33);
      context.fillText(String(left), 35, 33);
    });
  }

  /** La soupe, ses remous et ses bulles, puis ce qui tombe dedans, le tout caché par le bord du chaudron. */
  #drawPot() {
    const context = this.#context;
    const { sprite, soupSprite, soup, x, y } = this.#vessel;
    this.#drawings.draw(context, sprite);
    context.save();
    context.clip(this.#inside);
    context.translate(0, this.#soup);
    this.#drawings.draw(context, soupSprite);
    context.translate(soup.x, soup.y);
    context.globalCompositeOperation = "overlay";
    context.globalAlpha = 0.6;
    if (this.#swirls) context.drawImage(this.#swirls, -130, -40, 260, 80);
    context.globalAlpha = 1;
    this.#drawBubbles("soup");
    context.restore();
    context.save();
    context.clip(this.#aboveRim);
    context.translate(-x, -y);
    for (const drop of this.#flying) this.#drawInSoup(drop);
    context.globalCompositeOperation = "overlay";
    this.#drawBubbles("pot");
    this.#drawGrains("pot");
    context.restore();
  }

  #drawBubbles(layer: Bubble["layer"]) {
    for (const b of this.#bubbles) {
      if (b.layer === layer) this.#at(b.x, b.y, () => { this.#context.scale(b.scaleX, b.scaleY); this.#drawings.draw(this.#context, `bub${b.kind}`, Math.floor(b.frame)); });
    }
  }

  #drawGrains(layer: Grain["layer"]) {
    const context = this.#context;
    for (const g of this.#grains) {
      if (g.layer !== layer) continue;
      this.#at(g.x, g.y, () => {
        context.globalCompositeOperation = g.blend;
        context.globalAlpha = clamp(g.timer / 10, 0, 1);
        context.rotate((g.angle * Math.PI) / 180);
        context.scale(g.scale, g.scale);
        if (g.sprite !== "spark") return this.#drawings.draw(context, g.sprite, g.frame);
        const light = context.createRadialGradient(0, 0, 0, 0, 0, 4);
        light.addColorStop(0, "#fff");
        light.addColorStop(0.35, "rgba(255,238,150,0.8)");
        light.addColorStop(1, "rgba(255,200,80,0)");
        context.fillStyle = light;
        context.fillRect(-4, -4, 8, 8);
      });
    }
  }

  #position({ falling, timer, from, to, height, back }: Drop) {
    const t = falling ? timer : timer ** 2 * ((back + 1) * timer - back);
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t - (falling ? Math.sin(Math.PI * timer) * height : 0) };
  }

  #drawTumbling(drop: Drop, { x, y }: { x: number; y: number }, image?: HTMLCanvasElement, flipped = false) {
    const context = this.#context;
    this.#at(x + HALF_ITEM, flipped ? y - 1.15 * HALF_ITEM : y + HALF_ITEM, () => {
      if (flipped) context.scale(1, -1.15);
      context.rotate((drop.angle * Math.PI) / 180);
      if (image) return context.drawImage(image, -HALF_ITEM - MARGIN, -HALF_ITEM - MARGIN, ART_SIZE, ART_SIZE);
      context.translate(-HALF_ITEM, -HALF_ITEM);
      this.#art.get(drop.id)?.paint(context);
    });
  }

  /** Au-dessus de la surface l'ingrédient se voit tel quel ; dessous, il prend la couleur de la soupe et son reflet s'y ajoute. */
  #drawInSoup(drop: Drop) {
    const context = this.#context;
    const { falling, timer, from, to, surface, sink } = drop;
    const place = this.#position(drop);
    const under = (draw: () => void) => {
      context.save();
      context.beginPath();
      context.rect(0, surface, WIDTH, HEIGHT);
      context.clip();
      draw();
      context.restore();
    };
    if (!falling || timer >= 0.5) {
      under(() => { context.globalAlpha = 0.8; this.#drawTumbling(drop, place, this.#art.get(drop.id)?.soup); });
    }
    const gap = falling ? Math.abs(to.y - place.y) : from.y - place.y;
    under(() => {
      context.globalAlpha = falling ? Math.min(0.3, timer * 0.4) : 0.3;
      this.#drawTumbling(drop, { x: place.x, y: place.y + gap * 2 + sink / 2 }, undefined, true);
    });
    if (falling && timer < 0.5) return;
    context.save();
    context.beginPath();
    context.rect(0, -HEIGHT, WIDTH, HEIGHT + surface);
    context.clip();
    this.#drawTumbling(drop, place);
    context.restore();
  }

  #drawCard() {
    const { canvas, context } = this.#card;
    const { frame, number, rank, picture, mask, alpha } = this.#shown!;
    context.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, WIDTH, HEIGHT);
    context.translate(CARD.x, CARD.y);
    this.#drawings.draw(context, this.#verdict ? "verdict" : "card", frame);
    if (number && this.#drawings.has(number)) this.#drawings.draw(context, number);
    if (rank) {
      // `_lvlup` est placé à (106,2 ; 112,75) dans la carte.
      context.save();
      context.translate(2.85, 55.9);
      this.#drawings.draw(context, "rank", rank);
      context.restore();
    }
    if (picture) {
      const size = Math.min(PICTURE.width / picture.width, PICTURE.height / picture.height, 1.5);
      const left = number ? SMILEY_X : PICTURE.x - (picture.width * size) / 2;
      context.drawImage(picture, left - CARD.x, PICTURE.y - CARD.y - (picture.height * size) / 2, picture.width * size, picture.height * size);
    }
    context.globalCompositeOperation = "destination-in";
    this.#drawings.draw(context, "mask", Math.floor(mask));
    this.#context.globalAlpha = clamp(alpha, 0, 1);
    this.#context.drawImage(canvas, 0, 0, WIDTH, HEIGHT);
    this.#context.globalAlpha = 1;
  }

  #drawPrize() {
    const { id, x, y, scale, alpha } = this.#prize!;
    this.#at(x + HALF_ITEM, y + HALF_ITEM, () => {
      this.#context.globalAlpha = clamp(alpha, 0, 1);
      this.#context.scale(scale, scale);
      this.#context.translate(-HALF_ITEM, -HALF_ITEM);
      this.#art.get(id)?.paint(this.#context);
    });
  }

  // --- Souris, doigt et clavier ---

  #listen() {
    const { canvas } = this.#options;
    canvas.addEventListener("pointerdown", this.#onDown);
    canvas.addEventListener("pointermove", this.#onMove);
    canvas.addEventListener("pointerleave", this.#onLeave);
    addEventListener("pointerup", this.#onUp);
    addEventListener("pointercancel", this.#onUp);
    addEventListener("keydown", this.#onKey);
    addEventListener("keyup", this.#onKeyUp);
  }

  #target(event: PointerEvent): string | null {
    if (this.#release) return "result";
    if (this.#phase !== "idle") return null;
    const box = this.#options.canvas.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * WIDTH;
    const y = ((event.clientY - box.top) / box.height) * HEIGHT;
    if (this.#ready && x < this.#cancel + 46 && y < 28) return "cancel";
    if (y > HEIGHT - 52 && (x < 66 || x > WIDTH - 66)) return x < 66 ? "left" : "right";
    const near = this.#ring.slots
      .filter((s) => !isBehind(s.angle))
      .map((s) => ({ id: s.id, distance: Math.hypot(placeAt(s.angle).x + HALF_ITEM - x, placeAt(s.angle).y + HALF_ITEM - y) }))
      .sort((a, b) => a.distance - b.distance)[0];
    if (near && near.distance < 23) return `item:${near.id}`;
    return this.#ready && Math.abs(x - ROPE_X) < 22 && y < this.#rope + 150 ? "rope" : null;
  }

  readonly #onDown = (event: PointerEvent) => {
    const target = this.#target(event);
    if (!target) return;
    if (target === "result") this.dismiss();
    else if (target === "left") this.#ring.push(-1);
    else if (target === "right") this.#ring.push(1);
    else if (target === "cancel") this.takeBack();
    else if (target === "rope") this.pull();
    else this.drop(target.slice(5));
  };

  readonly #onUp = () => {
    if (!this.#keys.size) this.#ring.brake();
  };

  readonly #onMove = (event: PointerEvent) => {
    const target = event.pointerType === "mouse" ? this.#target(event) : null;
    this.#options.canvas.style.cursor = target ? "pointer" : "";
    if (target === this.#hover) return;
    this.#swingRope(target === "rope");
    this.#hover = target;
  };

  readonly #onLeave = () => {
    this.#swingRope(false);
    this.#hover = null;
  };

  /** La corde descend un peu quand on passe dessus. */
  #swingRope(over: boolean) {
    if (!this.#ready || over === (this.#hover === "rope")) return;
    void this.#animate("rope", this.#rope, over ? ROPE.hover : ROPE.ready, out(elastic(over ? 0.8 : 0.3)), over ? 0.02 : 0.03, (y) => (this.#rope = y));
  }

  readonly #onKey = (event: KeyboardEvent) => {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key] as -1 | 1 | undefined;
    const elsewhere = document.activeElement && document.activeElement !== document.body && !this.#options.canvas.parentElement?.contains(document.activeElement);
    if (!direction || elsewhere || event.repeat || event.ctrlKey || event.altKey || event.metaKey || this.#phase !== "idle") return;
    this.#keys.add(event.key);
    if (this.#keys.size === 1) this.#ring.push(direction);
    else this.#ring.brake();
  };

  readonly #onKeyUp = (event: KeyboardEvent) => {
    if (this.#keys.delete(event.key) && !this.#keys.size) this.#ring.brake();
  };
}
