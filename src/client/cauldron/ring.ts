import { quart } from "../game/curves.ts";

/** Les ingrédients tournent autour du chaudron, comme dans Inventory.hx. Les angles partent du devant. */
export const TURN = 2 * Math.PI;
export const RING_SIZE = 22;
const CENTER = { x: 230, y: 220 };
const RADIUS = { x: 170, y: 35 };
const SPEED = 0.052;
const BRAKING = 0.055;
/** Obscurité, de 0 à 1, d'un ingrédient passé derrière le chaudron. */
const SHADE = 0.8;

export type Slot = { id: string; angle: number };
const wrap = (angle: number) => ((angle % TURN) + TURN) % TURN;

export const isBehind = (angle: number) => angle >= TURN / 4 && angle <= (3 * TURN) / 4;
export const shadeAt = (angle: number) => SHADE * (1 - Math.abs(TURN / 2 - angle) / Math.PI);
export const placeAt = (angle: number) => ({ x: CENTER.x + Math.sin(angle) * RADIUS.x, y: CENTER.y + Math.cos(angle) * RADIUS.y });

export class Ring {
  slots: Slot[] = [];
  /** Ingrédients en trop : ils remplacent un autre quand il passe tout au fond. */
  waiting: string[] = [];
  #direction = 0;
  #speed = 0;
  #braking: { timer: number; from: number } | null = null;

  constructor(ids: string[]) {
    const shown = ids.slice(0, RING_SIZE);
    this.slots = shown.map((id, i) => ({ id, angle: wrap(((i - (shown.length - 1) / 2) * TURN) / RING_SIZE) }));
    this.waiting = ids.slice(RING_SIZE);
  }

  get ids() {
    return [...this.slots.map((s) => s.id), ...this.waiting];
  }

  push(direction: -1 | 1) {
    this.#direction = direction;
    this.#speed = SPEED;
    this.#braking = null;
  }

  brake() {
    if (this.#speed && !this.#braking) this.#braking = { timer: 0, from: this.#speed };
  }

  stop() {
    this.#speed = 0;
    this.#braking = null;
  }

  update(ticks: number) {
    if (!this.#speed) return;
    this.turn(this.#direction * this.#speed * ticks);
    const braking = this.#braking;
    if (!braking) return;
    braking.timer += BRAKING * ticks;
    if (braking.timer >= 1) this.stop();
    else this.#speed = braking.from * quart(1 - braking.timer);
  }

  turn(by: number) {
    for (const slot of this.slots) {
      const before = slot.angle;
      slot.angle = wrap(before + by);
      if (!this.waiting.length || !isBehind(before) || !isBehind(slot.angle)) continue;
      if (before < TURN / 2 && slot.angle >= TURN / 2) {
        this.waiting.unshift(slot.id);
        slot.id = this.waiting.pop()!;
      } else if (before >= TURN / 2 && slot.angle < TURN / 2) {
        this.waiting.push(slot.id);
        slot.id = this.waiting.shift()!;
      }
    }
  }

  /** Amène un ingrédient devant s'il est caché, pour qui joue au clavier. */
  bring(id: string) {
    this.stop();
    if (this.waiting.includes(id)) {
      const back = this.slots.reduce((a, b) => (Math.abs(a.angle - TURN / 2) < Math.abs(b.angle - TURN / 2) ? a : b));
      this.waiting[this.waiting.indexOf(id)] = back.id;
      back.id = id;
    }
    const { angle } = this.slots.find((s) => s.id === id)!;
    if (isBehind(angle)) for (const slot of this.slots) slot.angle = wrap(slot.angle - angle);
  }

  /** Place libre pour un nouvel objet : au bout de la rangée, ou au fond si le tour est complet. */
  add(id: string): number {
    if (this.slots.length >= RING_SIZE) {
      this.waiting.push(id);
      return TURN / 2;
    }
    const last = this.slots.at(-1);
    const angle = last ? wrap(last.angle + TURN / RING_SIZE) : 0;
    this.slots.push({ id, angle });
    return angle;
  }

  /** Angle d'un ingrédient, le fond pour ceux qui attendent, ou null s'il n'y est pas. */
  angleOf(id: string): number | null {
    return this.slots.find((s) => s.id === id)?.angle ?? (this.waiting.includes(id) ? TURN / 2 : null);
  }
}
