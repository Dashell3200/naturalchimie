import elements from "../data/elements.json" with { type: "json" };
import objects from "../data/objects.json" with { type: "json" };
import type { Cell } from "../engine/grid.ts";

type Item = { id: string; name: string; description: string; help: string | null; cauldron: boolean; playable: boolean; action?: string | null };
const items = new Map<string, Item>([
  ...elements.map((e): [string, Item] => {
    const id = `Elt(${e.id})`;
    return [id, { id, name: e.name, description: e.description, help: null, cauldron: true, playable: false, action: e.action }];
  }),
  ...objects.map((o): [string, Item] => [o.id, o]),
]);
const order = [...items.keys()];

export const itemInfo = (id: string): Item => items.get(id) ?? { id, name: id, description: "", help: null, cauldron: false, playable: false };
const isElementItem = (id: string) => id.startsWith("Elt(");
export const byOrder = (a: string, b: string) => order.indexOf(a) - order.indexOf(b);
export const cellItem = (cell: Cell, chain: number[]) => (typeof cell === "number" ? `Elt(${chain[cell]})` : cell);

const argument = (id: string) => /\((\w+)\)/.exec(id)?.[1] ?? "";
/** Trouvaille des fouilles : « DigReward(Elt(3)) » contient un élément 3. */
const found = (id: string) => /^DigReward\((.+)\)$/.exec(id)?.[1];

export function itemImage(id: string): string {
  const inside = found(id);
  if (inside) return itemImage(inside);
  if (isElementItem(id)) return `/elements/${argument(id)}.png`;
  if (id === "Destroyer(null)") return "/objects/destroyer.svg"; // crux à vide, sans dessin d'origine
  return `/objects/${id.replace("CountBlock", "Block").replace(/[()]/g, "").toLowerCase()}.png`;
}
/** Une trouvaille est montrée avec la terre qui la recouvre. */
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

/** Icônes suivies de leur quantité. */
export function ItemList({ items: list }: { items: Record<string, number> }) {
  return (
    <ul className="item-list">
      {Object.entries(list).sort(([a], [b]) => byOrder(a, b)).map(([id, quantity]) => (
        <li key={id}><ItemIcon id={id} /> <span>× {quantity}</span></li>
      ))}
    </ul>
  );
}

export const formatNumber = (n: number) => n.toLocaleString("fr-FR");
export const plural = (n: number, word: string) => `${formatNumber(n)} ${word}${n > 1 ? "s" : ""}`;

/** Ingrédients utilisables au chaudron : l'inventaire, et ce que la quête suivie prête à sa recette. */
export function ownedIngredients(bag: { items: Record<string, number>; questIngredients: Record<string, number> }): Record<string, number> {
  const owned = { ...bag.items };
  for (const [id, n] of Object.entries(bag.questIngredients)) owned[id] = (owned[id] ?? 0) + n;
  return owned;
}

/** The rare elements of a place; those the player has not found yet stay hidden. */
export const RareElements = ({ ids }: { ids: (string | null)[] }) =>
  ids.map((id, i) => (id ? <ItemIcon key={i} id={id} /> : <span key={i} className="item-icon"><img src="/elements/unknown.png" alt="Élément rare à découvrir" /></span>));
