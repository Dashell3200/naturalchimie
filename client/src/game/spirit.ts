import { Container, Graphics } from "pixi.js";
import { elastic, out, pick } from "./motion.ts";
import { Clip } from "./swf.ts";

/** First and last frame of each mood in game.swf. */
const MOODS = {
  stand: [1, 45], combo0: [46, 89], combo0End: [90, 100], combo1: [101, 139], combo1End: [140, 150], combo2: [151, 196], combo3: [197, 240], bravo: [241, 310],
} as const;
type Mood = keyof typeof MOODS;

/** Position of the box on the screen, and of the pyramid in the box. */
const HOLD = { x: 201.5, y: 48.2 };
const HOME = { x: 46.8, y: 82.6 };

/** The pyramid that floats in its box and reacts to chain transmutations. Ported from Spirit.hx. */
export class Spirit extends Container {
  readonly #clip = new Clip("spirit");
  readonly #front = new Clip("spiritFront");
  readonly #queue: Mood[] = [];
  #mood: Mood = "stand";
  #after: Mood = "stand";
  /** True while a reaction is playing: the next one waits its turn. */
  #reacting = false;
  #frame = 1;
  #phase = Math.PI / 2;
  #swing = 2;
  #turned = true;
  #floats = true;
  #shake = 0;
  #trembling = false;
  #intro: number | null = null;

  /** `guest` takes the pyramid's place in its box, for special modes. */
  constructor(guest: Container | null = null) {
    super();
    const mask = new Graphics().rect(-8, -48, 98, 111).ellipse(46, 63, 40, 13.3).fill(0xffffff);
    const body: Container = new Container();
    body.addChild(this.#clip, mask);
    this.#clip.position.set(HOME.x, HOME.y + 70);
    this.#clip.scale.set(0.5);
    const shadow = new Clip("spiritShadow");
    shadow.position.set(45.8, 65.3);
    shadow.scale.y = 0.281;
    this.#clip.visible = !guest;
    if (guest) {
      // Its drawings are positioned relative to the screen.
      guest.position.set(-HOLD.x, -HOLD.y);
      body.addChild(guest);
    }
    this.#front.position.set(7.7, 42.2);
    this.addChild(new Clip("spiritBack"), shadow, body, this.#front);
    body.mask = mask;
    this.position.copyFrom(HOLD);
  }

  /** Comes out of its box at the start of the play. */
  start() {
    this.#intro ??= -12;
  }

  /** Reacts to the nth transmutation in a row within a single move, starting from 0. */
  cheer(combo: number) {
    if (combo > 4) return;
    this.#queue.push(combo === 4 ? "bravo" : (`combo${combo}` as Mood));
    this.#after = combo === 0 ? "combo0End" : combo === 1 ? "combo1End" : combo < 4 ? "bravo" : "stand";
    if (!this.#reacting) this.#next();
  }

  update(t: number) {
    this.#front.frame = 1 + pick(this.#front.length);
    this.#animate((t * 30) / 32);
    if (this.#intro === null) return;
    if (this.#intro < 100) {
      this.#intro = Math.min(this.#intro + t, 100);
      const at = Math.max(this.#intro / 100, 0);
      this.#clip.y = HOME.y + 70 * (1 - out(elastic(1))(at));
      this.#clip.scale.set(0.5 + 0.5 * out(elastic(1.2))(at));
      return;
    }
    if (this.#floats || Math.abs(HOME.y - this.#clip.y) > 2) {
      this.#phase -= 0.05 * t;
      this.#clip.y = HOME.y + Math.cos(this.#phase) * 6;
      this.#clip.angle = Math.sin(this.#phase) * this.#swing;
      if (Math.abs(this.#clip.angle) < 0.12 && this.#turned && pick(3) === 0) {
        this.#turned = false;
        this.#swing = Math.random() * 3 * (pick(2) * 2 - 1);
      } else this.#turned = true;
    }
    this.#clip.x = HOME.x;
    if (this.#trembling || this.#shake > 0) {
      this.#clip.x = HOME.x + (pick(Math.round(this.#shake * 6)) / 6) * (pick(2) * 2 - 1);
      this.#clip.y = HOME.y + (pick(Math.round(this.#shake * 3)) / 3) * (pick(2) * 2 - 1);
      if (!this.#trembling) this.#shake -= 0.2 * t;
    }
  }

  #animate(frames: number) {
    const last = MOODS[this.#mood][1];
    const before = this.#frame;
    this.#frame += frames;
    const passed = (n: number) => before < n && this.#frame >= n;
    if (passed(151)) this.#floats = false;
    if (passed(168)) [this.#trembling, this.#shake] = [true, 1];
    if (passed(196)) this.#trembling = false;
    if (passed(259)) this.#floats = true;
    if (this.#frame >= last + 1) this.#next();
    this.#clip.frame = Math.min(Math.floor(this.#frame), MOODS[this.#mood][1]);
  }

  #next() {
    const queued = this.#queue.shift();
    this.#reacting = queued !== undefined;
    this.#mood = queued ?? this.#after;
    if (!queued) this.#after = "stand";
    this.#frame = MOODS[this.#mood][0];
    if (this.#mood === "stand") this.#floats = true;
  }
}
