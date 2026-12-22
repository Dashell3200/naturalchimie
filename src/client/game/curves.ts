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
export const random = (max: number) => Math.random() * max;
export const pick = (n: number) => Math.floor(random(n));
