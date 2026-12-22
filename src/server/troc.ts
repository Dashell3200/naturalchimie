/** Le Troc Trotteur : un lieu et quatre échanges d'éléments par jour, les mêmes pour tous. */
import { elements } from "./items.ts";
import { openPlaces } from "./places.ts";
import { parisToday } from "./race.ts";
import { rankOfElement } from "./raceRules.ts";
import { seeded } from "./seeded.ts";

const stops = openPlaces.filter((p) => p.event === 1 || p.event === 2);
export const trocPlace = (day = parisToday()) => stops[seeded(`troc:${day}`).next(stops.length)].id;

// L'archive nomme les échanges sans dire ce qu'ils contiennent : ceux-ci suivent le prix des éléments.
const DEALS = [
  { id: "troca", ranks: [4, 7], quantity: 5 },
  { id: "trocb", ranks: [8, 9], quantity: 3 },
  { id: "trocc", ranks: [9, 10], quantity: 2 },
  { id: "trocd", ranks: [11, 11], quantity: 1 },
];
const MAX_WANTED = 15;
const CHRONIUM = 28;

export type Deal = { id: string; item: string; quantity: number; wants: { item: string; quantity: number }[] };
/**
 * Pendant la fête des courgesprits, une chouette d'or contre un stock de courges, pour les maîtres des courges.
 * Ses dialogues le disent, sans donner la taille du stock : elle est de ce remake.
 */
export const PUMPKIN_DEAL: Deal = { id: "trocpk", item: "GodFather", quantity: 1, wants: [0, 1, 2].map((kind) => ({ item: `Pumpkin(${kind})`, quantity: 20 })) };

export function trocDeals(day = parisToday()): Deal[] {
  const rng = seeded(`deals:${day}`);
  const pool = elements.filter((e) => e.id !== CHRONIUM).map((e) => ({ item: `Elt(${e.id})`, price: e.price, rank: rankOfElement(`Elt(${e.id})`)! }));
  return DEALS.map(({ id, ranks: [low, high], quantity }) => {
    const offers = pool.filter((e) => e.rank >= low && e.rank <= high);
    const offer = offers[rng.next(offers.length)];
    // De 80 à 120 % de la valeur : certains jours sont de bonnes affaires.
    const value = offer.price * quantity * (0.8 + rng.next(41) / 100);
    const wanted = pool
      .map((e) => ({ ...e, quantity: Math.max(1, Math.round(value / e.price)) }))
      .filter((e) => e.item !== offer.item && e.quantity <= MAX_WANTED && e.price < value * 1.5);
    const want = wanted[rng.next(wanted.length)];
    return { id, item: offer.item, quantity, wants: [{ item: want.item, quantity: want.quantity }] };
  });
}
