import { readFileSync } from "node:fs";
import { join } from "node:path";

export const readData = <T>(name: string): T =>
  JSON.parse(readFileSync(join(import.meta.dirname, `../data/${name}.json`), "utf8"));

type ItemInfo = { id: string; name: string; price: number | null; inventory: boolean; cauldron: boolean; playable: boolean; action: string | null };

export const elements = readData<{ id: number; name: string; weight: number; price: number; action: string | null }[]>("elements");
const items = new Map<string, ItemInfo>(readData<ItemInfo[]>("objects").map((o) => [o.id, o]));
for (const { id, name, price, action } of elements) items.set(`Elt(${id})`, { id: `Elt(${id})`, name, price, inventory: true, cauldron: true, playable: false, action });

export const itemInfo = (id: string): ItemInfo | undefined => items.get(id);
export const inventoryItems = [...items.values()].filter((i) => i.inventory).map((i) => i.id);
export const itemName = (id: string) => items.get(id)?.name ?? id;
/** Objets propres aux quêtes : skats, formulaires, amulettes… */
export const isQuestObject = (id: string) => id.startsWith("QuestObj(");

/** Numéro de l'élément, ou null pour un autre objet. */
export const elementOf = (item: string): number | null => {
  const id = /^Elt\((\d+)\)$/.exec(item)?.[1];
  return id === undefined ? null : Number(id);
};
/** « 2 pyrams », sans séparer les milliers. */
export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
