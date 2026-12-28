/** For what only decorates the page. The game itself never draws in the browser: see engine/rng.ts. */
export const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
