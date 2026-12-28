/** The Troc Trotteur: one place and four element trades per day, the same for everyone. */
import { elements } from "./items.ts";
import { openPlaces } from "./places.ts";
import { parisDay } from "../../core/calendar.ts";
import { rankOfElement } from "../classes/raceRules.ts";
import { seeded, pick } from "../../core/random.ts";

const stops = openPlaces.filter((p) => p.event === 1 || p.event === 2);
export const barterPlace = (day = parisDay()) => pick(stops, seeded(`troc:${day}`)).id;

// The archive names the trades without saying what they contain: these follow the price of the elements.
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
 * During the courgesprit festival, a golden owl for a stock of pumpkins, for the pumpkin masters.
 * Its dialogues say so, without giving the size of the stock: it is this remake's.
 */
export const PUMPKIN_DEAL: Deal = { id: "trocpk", item: "GodFather", quantity: 1, wants: [0, 1, 2].map((kind) => ({ item: `Pumpkin(${kind})`, quantity: 20 })) };

export function barterDeals(day = parisDay()): Deal[] {
  const rng = seeded(`deals:${day}`);
  const pool = elements.filter((e) => e.id !== CHRONIUM).map((e) => ({ item: `Elt(${e.id})`, price: e.price, rank: rankOfElement(`Elt(${e.id})`)! }));
  return DEALS.map(({ id, ranks: [low, high], quantity }) => {
    const offers = pool.filter((e) => e.rank >= low && e.rank <= high);
    const offer = offers[rng.next(offers.length)];
    // From 80 to 120% of the value: some days are good deals.
    const value = offer.price * quantity * (0.8 + rng.next(41) / 100);
    const wanted = pool
      .map((e) => ({ ...e, quantity: Math.max(1, Math.round(value / e.price)) }))
      .filter((e) => e.item !== offer.item && e.quantity <= MAX_WANTED && e.price < value * 1.5);
    const want = wanted[rng.next(wanted.length)];
    return { id, item: offer.item, quantity, wants: [{ item: want.item, quantity: want.quantity }] };
  });
}
