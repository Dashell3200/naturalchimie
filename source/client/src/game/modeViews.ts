/** Display of the four special modes, ported from fla/game/src/mode. The rules are in source/common/src/engine/modes.ts. */
import { Container } from "pixi.js";
import type { Step } from "@naturalchimie/common/engine/game.ts";
import { melt, type ModeState, ICE_LIMIT, ICE_START } from "@naturalchimie/common/engine/modes.ts";
import { elastic, out, Particle, pick, quart, quint } from "./motion.ts";
import { whiten, blink, wait, plopIn, type Artefact, type Placed, type Theatre } from "./objects.ts";
import { Item } from "./pieces.ts";
import { Clip, Digits } from "./swf.ts";

export type ModeView = {
  /** Drawings laid on the board, then in place of the pyramid, in its box or on top. */
  screen?: Container;
  box?: Container;
  panel?: Container;
  /** A piece of this size has just been dropped, then has just landed. */
  dropped?(size: number): void;
  landed?(size: number): void;
  merged?(step: Extract<Step, { type: "merge" }>): void;
  /** The turn is over: here is the exact state of the mode. */
  settled?(mode: ModeState): void;
  /** Plays a step that the mode triggered itself. */
  play?(step: Artefact): Promise<void>;
};

export function createModeView(mode: ModeState, theatre: () => Theatre, current: () => ModeState, chain: number[]): ModeView {
  switch (mode.mode) {
    case "ice": return iceView(mode.ice, theatre);
    case "wind": return windView(mode, theatre);
    case "dig": return digView(theatre);
    case "mission": return missionView(mode, theatre, current, chain);
  }
}

/** Frost spreads over the board and ice cubes pile up; a transmutation shatters them. */
function iceView(start: number, theatre: () => Theatre): ModeView {
  const frost = new Clip("iceScreen");
  frost.position.set(8, 5);
  frost.alpha = 0.9;
  const panel = new Container();
  const cubes = Array.from({ length: ICE_LIMIT }, (_, i) => {
    const cube = new Clip("iceStep");
    cube.position.set(i < ICE_START ? 222 : 239, i < ICE_START ? 118 - 15 * i : 115 - 20 * (i - ICE_START));
    cube.scale.set(i < ICE_START ? 1 : 1.25);
    return cube;
  });
  panel.addChild(...cubes.slice(ICE_START), ...cubes.slice(0, ICE_START));
  let level = start;
  let shown = start;
  let work = Promise.resolve();
  const frame = (n: number) => (frost.frame = Math.min(Math.max(n, 1), ICE_LIMIT));
  frame(start);
  cubes.forEach((cube, i) => (cube.alpha = i < start ? 1 : 0.4));

  const flash = (clip: Clip, speed: number) => {
    let heat = 0;
    return theatre().until((t) => {
      if (clip.destroyed) return false;
      heat = Math.min(heat * speed ** t + 2 * t, 100);
      clip.light = 1 - heat / 100;
      return heat < 100;
    });
  };
  const shatter = ({ x, y }: Clip) => {
    for (const side of [-1, 1]) {
      const p = new Particle(new Clip("icePart", { frame: side < 0 ? 1 : 2 }));
      [p.x, p.y, p.friction, p.weight] = [x, y, 0.55, 0.2];
      p.spin = (0.2 + Math.random() * 4.5) * side;
      p.vx = Math.random() * 7 + 7 * side;
      p.vy = -3 - Math.random() * 7;
      p.timer = 14 + pick(7);
      theatre().add(p);
    }
  };
  const show = (to: number) => {
    const from = shown;
    shown = to;
    for (let i = from; i < to; i++) {
      const cube = cubes[i];
      if (!cube) continue; // everything is frozen
      work = work.then(() => {
        if (cube.destroyed) return;
        cube.alpha = 1;
        frame(to);
        return flash(cube, 1.2);
      });
    }
    for (let i = from - 1; i >= to; i--) {
      const cube = cubes[i];
      if (!cube) continue;
      work = work.then(async () => {
        await flash(frost, 1.3);
        if (cube.destroyed) return;
        shatter(cube);
        cube.alpha = 0.4;
        frame(i);
      });
    }
  };
  return {
    screen: frost,
    panel,
    dropped: (size) => void (size > 1 && level++),
    merged: () => show((level = melt(level))),
    settled: () => {
      if (level > shown) theatre().shake(2, 2);
      show(level);
    },
  };
}

/** The weathervane spins several times before settling. */
function windView(start: Extract<ModeState, { mode: "wind" }>, theatre: () => Theatre): ModeView {
  const ANGLES = { bottomLeft: 225, bottomRight: 135, topLeft: 315, topRight: 45 };
  const arrow = new Clip("windArrow");
  arrow.position.set(247, 78);
  let corner = start.corner;
  let from = 0;
  let turn = 0;
  const blow = async () => {
    const mine = ++turn;
    const side = pick(2) * 2 - 1;
    const to = ANGLES[corner];
    const way = (((side * (to - from)) % 360) + 360) % 360 + 3 * 360;
    const begin = from;
    from = to;
    const turning = (update: (k: number) => void, curve: (t: number) => number) =>
      theatre().animate(40, (k) => mine === turn && !arrow.destroyed && update(k), curve);
    await turning((k) => (arrow.angle = begin + side * way * k), (t) => t ** 3);
    await turning((k) => (arrow.angle = to + side * 360 * k), out(elastic(0.8)));
  };
  void blow();
  return {
    panel: arrow,
    settled: (mode) => {
      if (mode.mode !== "wind" || mode.corner === corner) return;
      corner = mode.corner;
      void blow();
    },
  };
}

/** A cleared floor explodes, then the next one rises from the bottom. */
const digView = (theatre: () => Theatre): ModeView => ({
  async play({ destroyed, added }) {
    const t = theatre();
    const old = destroyed.flatMap((p) => t.take(p) ?? []);
    if (old.length) {
      await whiten(t, old, 8);
      await blink(t, old);
      await Promise.all(old.map(async (tile) => {
        await wait(t, pick(4) * 0.2);
        t.burn(tile, true);
      }));
    }
    if (!added.length) return;
    const DEPTH = 220;
    const rising = added.map(({ cell, ...p }) => t.place(p, cell).item);
    const homes = rising.map((item) => item.y);
    const move = (k: number) => rising.forEach((item, i) => (item.y = homes[i] + DEPTH * (1 - k)));
    move(0);
    await t.animate(100 / 3, () => t.shake(1, 1));
    await t.animate(100 / 1.2, move, out(quart));
  },
});

/** The three requested elements take the pyramid's place, with the moves left. */
function missionView(start: Extract<ModeState, { mode: "mission" }>, theatre: () => Theatre, current: () => ModeState, chain: number[]): ModeView {
  const PLACES = [{ x: 248, y: 98 }, { x: 218, y: 98 }, { x: 218, y: 68 }];
  const box = new Container();
  const panel = new Container();
  const left = new Digits("countDigits", "left");
  left.position.set(9.6, 0);
  panel.position.set(257, 34);
  panel.addChild(new Clip("questTurn"), left);
  let pieces: Placed[] = [];
  let turns = 0;
  let flushed = false;

  const show = (mission: typeof start) => {
    for (const { item } of pieces) if (!item.destroyed) item.destroy({ children: true });
    box.alpha = 1;
    turns = mission.turns;
    left.value = Math.max(turns, 0);
    pieces = mission.wanted.map((cell, i) => ({ item: new Item(cell, chain), at: PLACES[i] }));
    // The first one is drawn in front of the others.
    for (const { item } of pieces.toReversed()) box.addChild(item);
    for (const { item, at } of pieces) {
      item.alpha = 0.65;
      item.position.set(at.x, at.y + 70);
      void theatre().animate(100, (k) => !item.destroyed && (item.y = at.y + 70 * (1 - k)), out(elastic(1)));
    }
  };
  const appear = () => theatre().animate(100, (k) => !panel.destroyed && (panel.alpha = k), out(quint));
  show(start);
  panel.alpha = 0;
  void appear();
  const next = () => current() as typeof start;
  return {
    box,
    panel,
    landed(size) {
      flushed = false;
      if (size < 2) return;
      left.value = Math.max(--turns, 0);
    },
    merged({ merges }) {
      if (flushed || !merges.some(({ to }) => typeof to === "string" && to.startsWith("Block("))) return;
      flushed = true;
      void theatre().animate(1 / 0.035, (k) => !box.destroyed && (box.alpha = panel.alpha = 1 - k), quint).then(() => {
        if (box.destroyed) return;
        show(next());
        return appear();
      });
    },
    async play({ added }) {
      const t = theatre();
      for (const piece of pieces) t.burn(piece, true);
      t.shake(3);
      await wait(t, 14);
      await plopIn(t, added);
      show(next());
    },
  };
}
