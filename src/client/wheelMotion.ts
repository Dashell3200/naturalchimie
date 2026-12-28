/** Mouvement de la Chouette Roue de la Chance, repris de Wheel.hx : des angles en radians, et 32 pas par seconde. */
import type { Prize } from "../contract.ts";

export const TICKS_PER_SECOND = 32;
const TAU = 2 * Math.PI;
/** Angle de la roue quand chaque case commence à passer devant l'aile. */
const SLICES: Record<Prize, number[]> = {
  elt_wind: [0.2], pa: [0.73, 3.87], pyram1: [1.26, 4.4], recipe: [1.78], elt_water: [2.31], pyram5: [2.83], elt_earth: [3.36], slot: [4.93], elt_fire: [5.45], pyram3: [5.95],
};
const PEGS = Object.values(SLICES).flat().sort((a, b) => a - b);
const START_SPEED = 0.015;
const MAX_SPEED = 0.2;
const FULL_TURNS = 10;
const LAST_TURNS = 26;
/** Taille de la roue, puis des quatre engrenages, attente avant leur départ et frottement. */
const WHEEL_SIZE = 257;
const WHEEL_WAIT = 31;
const GEARS = [
  { size: 130, wait: 9, friction: 0.975 },
  { size: 110, wait: 18, friction: 0.97 },
  { size: 190, wait: 27, friction: 0.975 },
  { size: 83, wait: 0, friction: 0.96 },
];

export type Motion = { angle: number; gears: number[]; /** Vitesse de 0 à 1, pour le flou. */ blur: number; wing: number };

const pick = (random: () => number, list: number[]) => list[Math.floor(random() * list.length)];
/** Un angle où la case reste devant l'aile, sans toucher ses clous. */
export const restAngle = (prize: Prize, random = Math.random) => pick(random, SLICES[prize]) + 0.16 + random() * 0.18;
/** Case montrée par l'aile. */
export function sliceAt(angle: number): Prize {
  const turned = ((angle % TAU) + TAU) % TAU;
  const start = PEGS.findLast((peg) => peg <= turned) ?? PEGS.at(-1)!;
  return (Object.keys(SLICES) as Prize[]).find((prize) => SLICES[prize].includes(start))!;
}

/** L'aile est poussée par le clou qui arrive, puis revient d'un coup sec. */
function pushedWing(angle: number): number {
  const turned = ((angle % TAU) + TAU) % TAU;
  const next = PEGS.find((peg) => peg > turned) ?? PEGS[0] + TAU;
  const gap = next - turned;
  return gap < 0.16 ? (-0.4 * (0.16 - gap)) / 0.16 : 0;
}

/** Lance la roue. Chaque appel avance d'autant de pas et rend la position, ou null une fois la roue arrêtée. */
export function startSpin(from: Motion, target: number): (ticks: number) => Motion | null {
  const motion = { ...from, gears: [...from.gears] };
  const launch = TAU - (from.angle % TAU) + TAU + target;
  let step = 0, clock = 0, timer = 0, speed = START_SPEED, turns = 0, blur = 0;
  let base = from.angle % TAU;
  const gearSpeeds = GEARS.map(() => 0);

  const tick = () => {
    clock++;
    if (step === 0) {
      if (clock <= WHEEL_WAIT) return;
      timer = Math.min(timer + speed, 1);
      motion.angle = base + timer ** 5 * launch;
      blur = timer ** 5 * speed;
      if (timer === 1) [step, timer, base] = [1, 0, target];
    } else if (step === 1) {
      speed = Math.min(speed + 0.002, MAX_SPEED);
      timer = Math.min(timer + speed, 1);
      motion.angle = base + timer * TAU;
      blur = speed / MAX_SPEED;
      if (timer === 1) [step, timer] = [++turns === FULL_TURNS ? 2 : 1, 0];
    } else {
      speed = Math.max(speed - 0.001, 0.01);
      timer = Math.min(timer + speed / LAST_TURNS, 1);
      motion.angle = base + (1 - (1 - timer) ** 2) * LAST_TURNS * TAU;
      blur *= 0.985;
      if (timer === 1) step = 3;
    }
  };

  return (ticks) => {
    if (step === 3) return null;
    for (let i = 0; i < ticks && step < 3; i++) {
      const before = motion.angle;
      tick();
      const turned = Math.max(0, motion.angle - before);
      GEARS.forEach(({ size, wait, friction }, g) => {
        if (step < 2) gearSpeeds[g] = clock > wait ? Math.max(turned, 0.02) : 0;
        else gearSpeeds[g] *= friction;
        motion.gears[g] -= (gearSpeeds[g] * WHEEL_SIZE) / size;
      });
    }
    motion.blur = blur;
    // Trop rapide pour suivre chaque clou : l'aile claque sans arrêt.
    motion.wing = step === 1 || (step === 2 && speed > MAX_SPEED * 0.1) ? -0.52 * Math.abs(Math.sin(clock * 0.9)) : pushedWing(motion.angle);
    return { ...motion, gears: [...motion.gears] };
  };
}
