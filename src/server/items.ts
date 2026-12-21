import { readFileSync } from "node:fs";
import { join } from "node:path";

export const readData = <T>(name: string): T =>
  JSON.parse(readFileSync(join(import.meta.dirname, `../data/${name}.json`), "utf8"));

type ItemInfo = { id: string; name: string; inventory: boolean; cauldron: boolean; playable: boolean };

export const elements = readData<{ id: number; name: string; weight: number }[]>("elements");
const items = new Map<string, ItemInfo>(readData<ItemInfo[]>("objects").map((o) => [o.id, o]));
for (const { id, name } of elements) items.set(`Elt(${id})`, { id: `Elt(${id})`, name, inventory: true, cauldron: true, playable: false });

export const itemInfo = (id: string): ItemInfo | undefined => items.get(id);
export const itemName = (id: string) => items.get(id)?.name ?? id;
