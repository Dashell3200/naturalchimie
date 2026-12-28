import { readFileSync } from "node:fs";
import { join } from "node:path";

const readJson = <T>(folder: string, name: string): T => JSON.parse(readFileSync(join(import.meta.dirname, folder, `${name}.json`), "utf8"));
/** Data that only the server knows. */
export const readData = <T>(name: string): T => readJson("../data", name);
/** Data that the browser knows too. */
export const readSharedData = <T>(name: string): T => readJson("../../common/data", name);

type ItemInfo = { id: string; name: string; price: number | null; inventory: boolean; cauldron: boolean; playable: boolean; action: string | null };

export const elements = readSharedData<{ id: number; name: string; weight: number; price: number; action: string | null }[]>("elements");
const items = new Map<string, ItemInfo>(readSharedData<ItemInfo[]>("objects").map((o) => [o.id, o]));
for (const { id, name, price, action } of elements) items.set(`Elt(${id})`, { id: `Elt(${id})`, name, price, inventory: true, cauldron: true, playable: false, action });

export const itemInfo = (id: string): ItemInfo | undefined => items.get(id);
export const inventoryItems = [...items.values()].filter((i) => i.inventory).map((i) => i.id);
export const itemName = (id: string) => items.get(id)?.name ?? id;
/** Quest-specific items: skats, forms, amulets… */
export const isQuestObject = (id: string) => id.startsWith("QuestObj(");

/** Number of the element, or null for another item. */
export const elementOf = (item: string): number | null => {
  const id = /^Elt\((\d+)\)$/.exec(item)?.[1];
  return id === undefined ? null : Number(id);
};
/** « 2 pyrams », without separating thousands. */
export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
