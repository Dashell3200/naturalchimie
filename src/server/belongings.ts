import { readData } from "./items.ts";

type Belonging = { id: string; name: string; description: string };
/** Objets qu'on garde pour toujours : collection et téléporteurs. Les autres possessions sont des marques invisibles. */
export const belongings = [...readData<Belonging[]>("collections"), ...readData<Belonging[]>("teleporters")];
export const belongingInfo = new Map(belongings.map((b) => [b.id, b]));
export const belongingImage = (id: string) => `/shop/${id}.png`;
