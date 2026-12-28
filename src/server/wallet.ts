/** What a player owns in numbers. Every amount goes through `change`, which also writes it to the ledger. */
import { count, reach } from "./counters.ts";
import type { Player } from "./player.ts";
import type { Quantities } from "../quantities.ts";
import type { Tx } from "./db.ts";
import { HttpError } from "./errors.ts";
import { itemInfo, itemName } from "./items.ts";

/** Monnaies et expérience, rangées dans `players` ; le reste est dans `inventory_items`. */
const CURRENCIES = { gold: "kubors", tokens: "pyrams", xp: "points d'expérience" };
type Currency = keyof typeof CURRENCIES;
const CHRONIUM = "Elt(28)";
const isCurrency = (item: string): item is Currency => Object.hasOwn(CURRENCIES, item);

/**
 * Ajoute (ou retire, si négatif) des quantités et écrit une ligne de journal pour chacune.
 * Échoue sans rien changer si le joueur n'a pas assez : la transaction est annulée.
 */
export async function change(tx: Tx, userId: number, deltas: Quantities, cause: string): Promise<void> {
  // Ordre fixe pour que deux transactions ne se bloquent jamais l'une l'autre.
  for (const [item, delta] of Object.entries(deltas).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (delta === 0) continue;
    if (!Number.isInteger(delta)) throw new Error(`quantité invalide : ${item} ${delta}`);
    if (!isCurrency(item) && !itemInfo(item)?.inventory) throw new Error(`objet hors inventaire : ${item}`);

    let done;
    if (isCurrency(item)) {
      done = await tx.query<{ gold: number }>(`UPDATE players SET ${item} = ${item} + $2 WHERE user_id = $1 AND ${item} + $2 >= 0 RETURNING gold`, [userId, delta]);
      if (item === "gold" && delta > 0) await reach(tx, userId, "kubor", done.rows[0].gold);
    } else if (delta > 0) {
      done = await tx.query(
        `INSERT INTO inventory_items (user_id, item, quantity) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, item) DO UPDATE SET quantity = inventory_items.quantity + excluded.quantity`,
        [userId, item, delta],
      );
    } else {
      done = await tx.query(
        "UPDATE inventory_items SET quantity = quantity + $3 WHERE user_id = $1 AND item = $2 AND quantity + $3 >= 0",
        [userId, item, delta],
      );
    }
    if (!done.rowCount) throw new HttpError(409, `Vous n'avez pas assez de ${isCurrency(item) ? CURRENCIES[item] : `« ${itemName(item)} »`}.`);
    if (item === CHRONIUM && delta > 0) await count(tx, userId, { echro: delta });
    await tx.query("INSERT INTO ledger (user_id, item, delta, cause) VALUES ($1, $2, $3, $4)", [userId, item, delta, cause]);
  }
}

export async function readInventory(tx: Tx, userId: number): Promise<Quantities> {
  const { rows } = await tx.query<{ item: string; quantity: number }>(
    "SELECT item, quantity FROM inventory_items WHERE user_id = $1 AND quantity > 0 ORDER BY item",
    [userId],
  );
  return Object.fromEntries(rows.map((r) => [r.item, r.quantity]));
}

export async function readBelt(tx: Tx, player: Player): Promise<(string | null)[]> {
  const { rows } = await tx.query<{ position: number; item: string }>("SELECT position, item FROM belt_slots WHERE user_id = $1", [player.user_id]);
  return Array.from({ length: player.belt_size }, (_, i) => rows.find((r) => r.position === i)?.item ?? null);
}

export const MAX_POCKETS = 4;
/** Coud une poche de plus à la ceinture. Faux si elle les a déjà toutes. */
export const addPocket = async (tx: Tx, userId: number): Promise<boolean> =>
  Boolean((await tx.query("UPDATE players SET belt_size = belt_size + 1 WHERE user_id = $1 AND belt_size < $2", [userId, MAX_POCKETS])).rowCount);

