/** Chance: for a play in progress, from the system; for what the whole kingdom shares, from a key. */
import { createHash, randomInt } from "node:crypto";
import { createRng, type Rng } from "@naturalchimie/common/engine/rng.ts";

/** Identical randomness for all players: the same key, for example a day, always gives the same draws. */
export const seeded = (key: string): Rng => createRng(createHash("sha256").update(key).digest("hex").slice(0, 32));

/** A random element. With `rng`, the same for everyone. */
export const pick = <T>(list: readonly T[], rng: Rng = { next: (bound) => randomInt(bound) }): T => list[rng.next(list.length)];
