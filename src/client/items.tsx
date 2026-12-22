import elements from "../data/elements.json" with { type: "json" };
import objects from "../data/objects.json" with { type: "json" };
import type { Cell } from "../engine/grid.ts";

type Item = { id: string; name: string; description: string; help: string | null; cauldron: boolean; playable: boolean; action?: string | null };
const items = new Map<string, Item>([
  ...elements.map((e): [string, Item] => {
    const id = `Elt(${e.id})`;
    return [id, { id, name: e.name, description: e.description, help: null, cauldron: true, playable: false }];
  }),
  ...objects.map((o): [string, Item] => [o.id, o]),
]);
const order = [...items.keys()];

export const itemInfo = (id: string): Item => items.get(id) ?? { id, name: id, description: "", help: null, cauldron: false, playable: false };
export const isElementItem = (id: string) => id.startsWith("Elt(");
export const byOrder = (a: string, b: string) => order.indexOf(a) - order.indexOf(b);
export const cellItem = (cell: Cell, chain: number[]) => (typeof cell === "number" ? `Elt(${chain[cell]})` : cell);

const argument = (id: string) => /\((\w+)\)/.exec(id)?.[1] ?? "";
/** Images d'origine retrouvées dans des pages du site. Les autres objets sont redessinés. */
const ORIGINAL: Record<string, string> = { "Surprise(0)": "surprise0", Gift: "gift", "QuestObj(geminishred)": "questobjgeminishred" };
/** Trouvaille des fouilles : « DigReward(Elt(3)) » contient un élément 3. */
const found = (id: string) => /^DigReward\((.+)\)$/.exec(id)?.[1];

export function itemImage(id: string): string {
  const inside = found(id);
  if (inside) return itemImage(inside);
  if (ORIGINAL[id]) return `/objects/${ORIGINAL[id]}.png`;
  if (isElementItem(id)) return `/elements/${argument(id)}.png`;
  const kind = id.replace(/\(.*/, "").toLowerCase();
  if (kind === "destroyer") return "/objects/destroyer.svg";
  if (kind === "questobj") return "/objects/quest.svg";
  if (kind === "countblock") return `/objects/block${argument(id)}.svg`;
  return `/objects/${kind}${argument(id)}.svg`;
}
/** Un crux à vide montre l'élément qu'il vise ; une trouvaille, la terre qui la recouvre. */
export const itemBadge = (id: string): string | null =>
  found(id) ? "/objects/block1.svg" : id.startsWith("Destroyer(") && argument(id) !== "null" ? `/elements/${argument(id)}.png` : null;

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
