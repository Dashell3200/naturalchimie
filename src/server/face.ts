import { randomInt } from "node:crypto";
import type { FaceChange } from "./recipes.ts";

/**
 * Nombre de variantes de départ pour chaque partie du portrait (Data.DEFAULT_FACE).
 * L'apparence est enregistrée dès maintenant ; son dessin attend la conversion des images Flash.
 */
const VARIANTS = [6, 4, 0, 0, 4, 0, 0, 3, 3, 4, 4, 2, 2, 2, 0, 0, 8, 6, 5, 4, 4, 4, 27, 27, 27, 0, 27];
export const randomFace = () => VARIANTS.map((n) => (n ? randomInt(n) : 0));

// Codes spéciaux des recettes : échange de genre, puis changement de personnage.
const SWAP_GENDER = -1;
const SWAP_FAMILY = -2;

export function changeFace(face: number[], changes: FaceChange[], jokerValue: (part: number) => number): number[] {
  const next = [...face];
  for (const c of changes) {
    if (c.type === "step") {
      next[c.part] = next[c.part] + c.by < 0 ? 99 : next[c.part] + c.by;
    } else if (c.type === "random") {
      const others = Array.from({ length: c.count }, (_, i) => c.from + i).filter((v) => v !== next[c.part]);
      if (others.length) next[c.part] = others[randomInt(others.length)];
    } else if (c.part === SWAP_GENDER) {
      if (next[0] < 6) next[0] ^= 1;
    } else if (c.part === SWAP_FAMILY) {
      if (next[0] < 6) next[0] = (next[0] + 2 * (1 + randomInt(2))) % 6;
    } else {
      next[c.part] = c.value + jokerValue(c.part);
    }
  }
  return next;
}
