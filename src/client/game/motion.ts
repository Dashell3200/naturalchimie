import type { Container } from "pixi.js";
import { Clip } from "./swf.ts";

/** Courbes de TransitionFunctions.hx. `out` joue la courbe à l'envers, comme le paramètre -1 d'origine. */
export const cubic = (t: number) => t ** 3;
export const quart = (t: number) => t ** 4;
export const quint = (t: number) => t ** 5;
export const linear = (t: number) => t;
export const elastic = (strength: number) => (t: number) => 2 ** (10 * (t - 1)) * Math.cos((20 * (t - 1) * Math.PI * strength) / 3);
export const bounce = (t: number) => {
  let a = 0;
  let b = 1;
  while (t < (7 - 4 * a) / 11) {
    a += b;
    b /= 2;
  }
  return b * b - ((11 - 6 * a - 11 * t) / 4) ** 2;
};
export const out = (curve: (t: number) => number) => (t: number) => 1 - curve(1 - t);

export const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const random = (max: number) => Math.random() * max;
export const pick = (n: number) => Math.floor(random(n));

export type Point = { x: number; y: number };

/** Grain de lumière ou de poussière, porté de mt.bumdum.Phys. */
export class Particle implements Point {
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  /** Freinage, poids, rotation et agrandissement par trente-deuxième de seconde. */
  friction = 1;
  weight = 0;
  spin = 0;
  growth = 1;
  scale = 1;
  /** Temps qui reste ; sans limite tant qu'il est absent. */
  timer: number | null = null;
  fadeLimit = 10;
  /** À la fin, le grain devient transparent, rétrécit, ou s'aplatit. */
  fade: "alpha" | "size" | "height" = "alpha";
  alpha = 1;
  sleep = 0;
  /** Objet que le grain poursuit, comme PickPhys. */
  chase: Chase | null = null;

  readonly view: Container;

  constructor(view: Container) {
    this.view = view;
  }

  /** Renvoie faux quand le grain a disparu. */
  update(t: number): boolean {
    const { view } = this;
    if (this.sleep > 0) {
      this.sleep -= t;
      view.visible = this.sleep <= 0;
      return true;
    }
    if (this.chase) this.chase.update(this, t);
    this.vy += this.weight * t;
    const brake = this.friction ** t;
    this.vx *= brake;
    this.vy *= brake;
    this.x += this.vx * t;
    this.y += this.vy * t;
    view.angle += this.spin * t;
    view.scale.set(view.scale.x * this.growth ** t);
    if (this.timer !== null) {
      this.timer -= t;
      if (this.timer <= 0) return false;
      if (this.timer < this.fadeLimit) {
        const left = this.timer / this.fadeLimit;
        if (this.fade === "size") view.scale.set(left * this.scale);
        else if (this.fade === "height") view.scale.y = left * this.scale;
        else view.alpha = left * this.alpha;
      }
    }
    view.position.set(this.x, this.y);
    return true;
  }

  /** Accélère vers un point, d'au plus `limit` par axe. */
  attract(to: Point, rate: number, limit: number) {
    this.vx += clamp((to.x - this.x) * rate, -limit, limit);
    this.vy += clamp((to.y - this.y) * rate, -limit, limit);
  }

  setScale(scale: number) {
    this.scale = scale;
    this.view.scale.set(scale);
  }
}

const wrap = (angle: number) => {
  while (angle > Math.PI) angle -= 2 * Math.PI;
  while (angle < -Math.PI) angle += 2 * Math.PI;
  return angle;
};

/** Vol ondulant d'un grain vers la pyramide, porté de PickUp.hx. */
export class Chase {
  #angle = random(2 * Math.PI);
  #wave = random(2 * Math.PI);
  #follow = 0.1;
  #turn = 0.1;
  #speed = 0;

  readonly target: Point;

  constructor(target: Point) {
    this.target = target;
  }

  update(p: Particle, t: number) {
    const r = (t * 30) / 32;
    this.#wave = (this.#wave + 64 * r) % 628;
    this.#angle += Math.cos(this.#wave * 0.01) * 0.15 * r;
    const turn = wrap(Math.atan2(this.target.y - p.y, this.target.x - p.x) - this.#angle);
    this.#angle += clamp(turn * this.#follow, -this.#turn, this.#turn) * r;
    p.x += Math.cos(this.#angle) * this.#speed * r;
    p.y += Math.sin(this.#angle) * this.#speed * r;
    this.#speed = (this.#speed + 0.6 * r) * 0.95 ** r;
    this.#follow = Math.min(this.#follow + 0.01 * r, 1);
    this.#turn = Math.min(this.#turn + 0.01 * r, 1);
    const dx = this.target.x - p.x;
    const dy = this.target.y - p.y;
    const near = 1 - Math.hypot(dx, dy) / 25;
    if (near > 0) {
      p.x += near * dx * r;
      p.y += near * dy * r;
    }
  }
}

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Grain qui part de `from` dans une direction au hasard. */
export function spray(clip: Clip, from: Point, offset: number, speed: number): Particle {
  const angle = random(2 * Math.PI);
  const p = new Particle(clip);
  p.x = from.x + Math.cos(angle) * offset;
  p.y = from.y + Math.sin(angle) * offset;
  p.vx = Math.cos(angle) * speed;
  p.vy = Math.sin(angle) * speed;
  clip.position.set(p.x, p.y);
  return p;
}
