/** Générateur sfc32 : uniquement des entiers 32 bits, donc identique partout. */
export type Rng = { next(bound: number): number };

export function createRng(seedHex: string): Rng {
  if (!/^[0-9a-f]{32}$/.test(seedHex)) throw new Error("graine invalide");
  let [a, b, c, d] = [0, 8, 16, 24].map((i) => parseInt(seedHex.slice(i, i + 8), 16) | 0);

  const uint32 = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 12; i++) uint32();

  return { next: (bound) => Math.floor((uint32() / 0x1_0000_0000) * bound) };
}

/** Tirage pondéré, équivalent de Const.randomProbs dans le jeu d'origine. */
export function pickWeighted(rng: Rng, weights: readonly number[]): number {
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (!(total > 0)) throw new Error("poids invalides");
  let n = rng.next(total);
  let i = 0;
  while (n >= weights[i]) n -= weights[i++];
  return i;
}
