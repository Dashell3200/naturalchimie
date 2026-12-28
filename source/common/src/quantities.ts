/** Amounts of currencies, items or anything else, by id. */
export type Quantities = Record<string, number>;

export const addQuantities = (a: Quantities, b: Quantities): Quantities => {
  const sum = { ...a };
  for (const [item, n] of Object.entries(b)) sum[item] = (sum[item] ?? 0) + n;
  return sum;
};
/** The same amounts, taken away instead of given. */
export const negate = (quantities: Quantities): Quantities => Object.fromEntries(Object.entries(quantities).map(([item, n]) => [item, -n]));
