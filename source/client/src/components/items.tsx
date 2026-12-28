import elements from "@naturalchimie/common/data/elements.json" with { type: "json" };
import objects from "@naturalchimie/common/data/objects.json" with { type: "json" };
import type { Cell } from "@naturalchimie/common/engine/grid.ts";
import { itemName } from "@naturalchimie/common/names.ts";
import { t, textOf, told } from "../core/i18n.tsx";

type ItemData = { id: string; cauldron: boolean; playable: boolean; action?: string | null };
const items = new Map<string, ItemData>([
  ...elements.map((e): [string, ItemData] => {
    const id = `Elt(${e.id})`;
    return [id, { id, cauldron: true, playable: false, action: e.action }];
  }),
  ...objects.map((o): [string, ItemData] => [o.id, o]),
]);
const order = [...items.keys()];

/** An item with its texts. An unknown one has none. */
export function itemInfo(id: string) {
  const { cauldron, playable, action } = items.get(id) ?? { cauldron: false, playable: false, action: null };
  return { id, cauldron, playable, action, name: told(itemName(id)), description: textOf(`items.${id}.description`) ?? "", help: textOf(`items.${id}.help`) };
}
const isElementItem = (id: string) => id.startsWith("Elt(");
export const byOrder = (a: string, b: string) => order.indexOf(a) - order.indexOf(b);
export const cellItem = (cell: Cell, chain: number[]) => (typeof cell === "number" ? `Elt(${chain[cell]})` : cell);

const argument = (id: string) => /\((\w+)\)/.exec(id)?.[1] ?? "";
/** Dig find: « DigReward(Elt(3)) » contains an element 3. */
const found = (id: string) => /^DigReward\((.+)\)$/.exec(id)?.[1];

export function itemImage(id: string): string {
  const inside = found(id);
  if (inside) return itemImage(inside);
  if (isElementItem(id)) return `/elements/${argument(id)}.png`;
  if (id === "Destroyer(null)") return "/objects/destroyer.svg"; // empty crux, with no original drawing
  return `/objects/${id.replace("CountBlock", "Block").replace(/[()]/g, "").toLowerCase()}.png`;
}
/** A find is shown with the soil covering it. */
const itemBadge = (id: string): string | null => (found(id) ? "/objects/block1.png" : null);

export function ItemIcon({ id, label = true }: { id: string; label?: boolean }) {
  const badge = itemBadge(id);
  const name = itemInfo(id).name;
  return (
    <span className="item-icon" title={name}>
      <img src={itemImage(id)} alt={label ? name : ""} />
      {badge && <img className="badge" src={badge} alt="" />}
    </span>
  );
}

/** Icons followed by their quantity. */
export function ItemList({ items: list }: { items: Record<string, number> }) {
  return (
    <ul className="item-list">
      {Object.entries(list).sort(([a], [b]) => byOrder(a, b)).map(([id, quantity]) => (
        <li key={id}><ItemIcon id={id} /> <span>× {quantity}</span></li>
      ))}
    </ul>
  );
}

/** Ingredients usable at the cauldron: the inventory, and what the followed quest lends to its recipe. */
export function ownedIngredients(bag: { items: Record<string, number>; questIngredients: Record<string, number> }): Record<string, number> {
  const owned = { ...bag.items };
  for (const [id, n] of Object.entries(bag.questIngredients)) owned[id] = (owned[id] ?? 0) + n;
  return owned;
}

/** The rare elements of a place; those the player has not found yet stay hidden. */
export const RareElements = ({ ids }: { ids: (string | null)[] }) =>
  ids.map((id, i) => (id ? <ItemIcon key={i} id={id} /> : <span key={i} className="item-icon"><img src="/elements/unknown.png" alt={t("common.unknownRare")} /></span>));
