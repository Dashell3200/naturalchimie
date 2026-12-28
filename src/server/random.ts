/** Chance: for a play in progress, from the system; for what the whole kingdom shares, from a key. */
import { createHash, randomInt } from "node:crypto";
import { createRng, type Rng } from "../engine/rng.ts";

/** Hasard identique pour tous les joueurs : la même clé, par exemple un jour, donne toujours les mêmes tirages. */
export const seeded = (key: string): Rng => createRng(createHash("sha256").update(key).digest("hex").slice(0, 32));

/** Un élément au hasard. Avec `rng`, le même pour tous. */
export const pick = <T>(list: readonly T[], rng: Rng = { next: (bound) => randomInt(bound) }): T => list[rng.next(list.length)];
