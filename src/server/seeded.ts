import { createHash } from "node:crypto";
import { createRng, type Rng } from "../engine/rng.ts";

/** Hasard identique pour tous les joueurs : la même clé, par exemple un jour, donne toujours les mêmes tirages. */
export const seeded = (key: string): Rng => createRng(createHash("sha256").update(key).digest("hex").slice(0, 32));
